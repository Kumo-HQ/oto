#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod audio_name;
mod media_keys;
mod audio_cache;
mod download_idle;
mod offline_art;
mod offline_sync;
mod bridge;
mod controller;
mod desktop;
mod emotions;
mod lyric_files;
mod storage;
mod updates;
use axum::{
    body::Body,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    response::Response,
    routing::get,
    Router,
};
use reqwest::{Client, Url};
use serde_json::{json, Value};
use std::{
    collections::HashSet,
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::{
    menu::MenuBuilder,
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Manager,
};
use uuid::Uuid;

#[derive(serde::Serialize, serde::Deserialize)]
struct Login {
    url: String,
    user: String,
    secret: String,
    api_key: bool,
}
struct Session {
    client: Client,
    base: Url,
    login: Login,
    key: String,
    offline: std::sync::atomic::AtomicBool,
    versions: Mutex<std::collections::HashMap<String,String>>,
}
fn vault(app: &tauri::AppHandle) -> Result<keyring::Entry, String> {
    keyring::Entry::new(&app.config().identifier, "Navidrome")
        .map_err(|_| "The system credential store is unavailable.".into())
}
fn forget(app: &tauri::AppHandle) -> Result<(), String> {
    match vault(app)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(_) => Err("Could not remove the saved login from the system credential store.".into()),
    }
}
#[derive(Clone, Default)]
struct Server {
    // Keep range requests on the open file across a catalog version change.
    playback_file: Arc<Mutex<Option<(String, String, audio_cache::Target)>>>,
    cache: Arc<Mutex<audio_cache::Cache>>,
    current: Arc<Mutex<Option<Arc<Session>>>>,
    port: u16,
}
impl Session {
    fn request(&self, method: &str) -> reqwest::RequestBuilder {
        let request = self.client.get(self.base.join(method).unwrap()).query(&[
            ("v", "1.16.1"),
            ("c", "Oto"),
            ("f", "json"),
        ]);
        if self.login.api_key {
            return request.query(&[("apiKey", &self.login.secret)]);
        }
        let salt = Uuid::new_v4().simple().to_string();
        let token = format!(
            "{:x}",
            md5::compute(format!("{}{}", self.login.secret, salt))
        );
        request.query(&[("u", &self.login.user), ("t", &token), ("s", &salt)])
    }
    async fn api(&self, method: &str, params: &[(&str, &str)]) -> Result<Value, String> {
        let response = self
            .request(method)
            .query(params)
            .timeout(Duration::from_secs(35))
            .send()
            .await
            .map_err(|_| "Cannot reach Navidrome. Check the address and TLS certificate.")?;
        if !response.status().is_success() {
            return Err(format!("Navidrome returned HTTP {}", response.status()));
        }
        let mut data: Value = response
            .json()
            .await
            .map_err(|_| "Expected a Navidrome response. Check the server base URL.")?;
        let root = data["subsonic-response"].take();
        if root["status"] != "ok" {
            return Err(match root["error"]["code"].as_i64() {
                Some(40 | 41 | 44) => {
                    "Login rejected. Check your credentials or enter a new API key."
                }
                Some(43) => "This server rejected the authentication method. Try password login.",
                _ => "Navidrome request failed. Check server compatibility and library access.",
            }
            .into());
        }
        Ok(root)
    }
}
async fn library_songs(s: &Session) -> Result<Vec<Value>, String> {
    let mut songs = vec![];
    let mut seen = HashSet::new();
    let mut offset = 0;
    loop {
        let mut data = s
            .api(
                "search3",
                &[
                    ("query", ""),
                    ("artistCount", "0"),
                    ("albumCount", "0"),
                    ("songCount", "500"),
                    ("songOffset", &offset.to_string()),
                ],
            )
            .await?;
        let result = data.get_mut("searchResult3")
            .and_then(Value::as_object_mut)
            .ok_or("Incomplete library response. Try syncing again.")?;
        let Some(rows) = result.get_mut("song") else {
            break;
        };
        if rows.is_null() {
            break;
        }
        let page = rows.as_array_mut().ok_or("Invalid library page.")?;
        if page.is_empty() {
            break;
        }
        offset += page.len();
        let before = songs.len();
        for song in page {
            let id = song["id"].as_str().ok_or("Song identifier missing from library page.")?;
            if seen.insert(id.to_string()) {
                songs.push(json!({"id":id,"size":song["size"],"modified":song["modified"],"bitRate":song["bitRate"],"created":song["created"],"title":song["title"],"artist":song["artist"],"album":song["album"],"duration":song["duration"],"cover":song["coverArt"],"genre":song["genre"],"genres":song["genres"],"moods":song["moods"],"artists":song["artists"],"artistId":song["artistId"],"albumId":song["albumId"],"albumArtist":song["albumArtist"],"discNumber":song["discNumber"],"track":song["track"]}));
            }
        }
        if songs.len() == before {
            return Err("Server repeated a page. Full library sync stopped.".into());
        }
    }
    if songs.is_empty() {
        return Err("No songs returned by search3. Check your library access.".into());
    }
    index_versions(s, &songs);
    Ok(songs)
}

fn index_versions(s: &Session, songs: &[Value]) {
    *s.versions.lock().unwrap() = songs.iter().map(|song| (
        song["id"].as_str().unwrap().to_owned(),
        offline_sync::version(song)
    )).collect();
}

fn local_tracks(app: &tauri::AppHandle, state: &Server, s: &Session) -> Result<Vec<Value>, String> {
    let profile = format!("{}:", json!([s.login.url, s.login.user]));
    let mut songs = storage::local_songs(app, &profile, s, state)?;
    index_versions(s, &songs);
    audio_cache::retain_available(state, s, &mut songs);
    if songs.is_empty() {
        return Err("No cached audio for this account. Connect to Navidrome and play songs with audio caching enabled first.".into());
    }
    s.offline.store(true, std::sync::atomic::Ordering::Release);
    Ok(songs)
}

#[tauri::command]
fn offline_library(app: tauri::AppHandle, state: tauri::State<Server>) -> Result<Vec<Value>, String> {
    let session = state.current.lock().unwrap().clone().ok_or("Sign in first.")?;
    local_tracks(&app, &state, &session)
}

// Refresh metadata without replacing the session used by active media streams.
#[tauri::command]
async fn refresh_library(
    active: Option<String>,
    app: tauri::AppHandle,
    state: tauri::State<'_, Server>,
) -> Result<Value, String> {
    let session = state.current.lock().unwrap().clone().ok_or("Sign in to Navidrome first.")?;
    let songs = library_songs(&session).await?;
    if !state.current.lock().unwrap().as_ref().is_some_and(|s| Arc::ptr_eq(s, &session)) {
        return Err("Navidrome session changed.".into());
    }
    session.offline.store(false, std::sync::atomic::Ordering::Release);
    let profile = format!("{}:", json!([session.login.url, session.login.user]));
    let cache_failed = storage::cache(&app, &profile, &songs, &session, &state, active.as_deref()).is_err();
    Ok(json!({"songs": songs, "cacheFailed": cache_failed}))
}

#[tauri::command]
async fn connect(
    app: tauri::AppHandle,
    state: tauri::State<'_, Server>,
    login: Option<Login>,
    remember: bool,
) -> Result<Value, String> {
    let restoring = login.is_none();
    let login = if let Some(l) = login {
        l
    } else {
        match vault(&app)?.get_secret() {
            Ok(bytes) => serde_json::from_slice(&bytes)
                .map_err(|_| "Saved login is unreadable. Sign in again.")?,
            Err(keyring::Error::NoEntry) => return Ok(Value::Null),
            Err(_) => {
                return Err(
                    "Cannot read the system credential store. Retry or sign in again.".into(),
                )
            }
        }
    };
    if login.secret.is_empty() || (!login.api_key && login.user.is_empty()) {
        return Err("Enter your credentials.".into());
    }
    let url = &login.url;
    let base = Url::parse(&format!("{}/rest/", url.trim().trim_end_matches('/')))
        .map_err(|_| "Invalid server URL")?;
    if !matches!(base.scheme(), "http" | "https")
        || base.host().is_none()
        || base.query().is_some()
        || base.fragment().is_some()
        || !base.username().is_empty()
        || base.password().is_some()
    {
        return Err("Enter the HTTP(S) base URL without credentials or query parameters".into());
    }
    let mut s = Session {
        client: Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(10))
            .build()
            .map_err(|_| "HTTP initialization failed")?,
        base,
        login,
        offline: Default::default(),
        versions: Default::default(),
        key: Uuid::new_v4().simple().to_string(),
    };
    let online: Result<Vec<Value>, String> = async {
        if s.login.api_key {
            let info = s.api("tokenInfo", &[]).await?;
            s.login.user = info["tokenInfo"]["username"]
                .as_str()
                .filter(|v| !v.is_empty())
                .ok_or("API key login requires tokenInfo support. Try username and password.")?
                .to_owned();
        } else {
            s.api("ping", &[]).await?;
        }
        library_songs(&s).await
    }.await;
    let songs = match online {
        Ok(songs) => songs,
        Err(e) if restoring && (e.starts_with("Cannot reach Navidrome") || e.starts_with("Navidrome returned HTTP 5")) => {
            local_tracks(&app, &state, &s).map_err(|msg| format!("{e} {msg}"))?
        }
        Err(e) => return Err(e),
    };
    let offline = s.offline.load(std::sync::atomic::Ordering::Acquire);
    let media = format!("http://127.0.0.1:{}/{}", state.port, s.key);

    let mut warning = None;
    if !restoring {
        if remember {
            let bytes = serde_json::to_vec(&s.login).map_err(|_| "Could not encode login")?;
            if vault(&app)
                .and_then(|v| {
                    v.set_secret(&bytes)
                        .map_err(|_| String::from("save failed"))
                })
                .is_err()
            {
                warning = Some(if forget(&app).is_ok() {
                    "Connected for this session only. Oto could not save the login."
                } else {
                    "Oto could not update the login. A previous account may reconnect on restart."
                });
            }
        } else {
            forget(&app)?;
        }
    }
    let profile = format!("{}:", json!([s.login.url, s.login.user]));
    let cache_failed = !offline && storage::cache(&app, &profile, &songs, &s, &state, None).is_err();
    let result = json!({"offline":offline,"media":media,"songs":songs,"user":s.login.user,"url":s.login.url,"apiKey":s.login.api_key,"warning":warning,"cacheFailed":cache_failed});
    *state.current.lock().unwrap() = Some(Arc::new(s));
    Ok(result)
}
#[tauri::command]
fn disconnect(app: tauri::AppHandle, state: tauri::State<Server>) -> Result<(), String> {
    forget(&app)?;
    *state.current.lock().unwrap() = None;
    Ok(())
}
#[tauri::command]
async fn lyrics(state: tauri::State<'_, Server>, id: String) -> Result<Value, String> {
    let s = state
        .current
        .lock()
        .unwrap()
        .clone()
        .ok_or("Disconnected")?;
    let data = s.api("getLyricsBySongId", &[("id", &id)]).await?;
    Ok(data["lyricsList"]["structuredLyrics"].clone())
}
async fn media(
    State(state): State<Server>,
    Path((key, kind, id)): Path<(String, String, String)>,
    headers: HeaderMap,
) -> Result<Response, StatusCode> {
    let s = state
        .current
        .lock()
        .unwrap()
        .clone()
        .filter(|s| s.key == key)
        .ok_or(StatusCode::NOT_FOUND)?;
    if matches!(kind.as_str(), "thumb" | "cover") {
        if let Some(response) = offline_art::read(&state, &s, &id).await {
            return Ok(response);
        }
    }
    if kind == "audio" {
        let continuing = headers.get("range").and_then(|h| h.to_str().ok())
            .is_some_and(|v| !v.starts_with("bytes=0-"));
        let prior = {
            let mut last = state.playback_file.lock().unwrap();
            if continuing && last.as_ref().is_some_and(|(token,track,_)| token==&key && track==&id) {
                last.as_ref().map(|(_,_,cache)| cache.clone())
            } else {
                *last = audio_cache::Target::new(&state,&s,&id).map(|target| (key.clone(),id.clone(),target));
                None
            }
        };
        if let Some(previous)=prior {
            if let Some(response)=previous.read(&headers).await {return Ok(response);}
        }
    }
    if s.offline.load(std::sync::atomic::Ordering::Acquire) {
        if kind == "audio" {
            if let Some(cache) = audio_cache::Target::new(&state, &s, &id) {
                return cache.read(&headers).await.ok_or(StatusCode::NOT_FOUND);
            }
        }
        return Err(StatusCode::NOT_FOUND);
    }
    if kind == "audio" {
        if let Some(cache) = audio_cache::Target::new(&state, &s, &id) {
            if let Some(response) = cache.playback(audio_cache::stream(&s, &id), &headers).await {
                return Ok(response);
            }
        }
    }
    let mut req = match kind.as_str() {
        "audio" => s.request("stream").query(&[("format", "mp3")]),
        "thumb" => s.request("getCoverArt").query(&[("size", "96")]),
        "cover" => s.request("getCoverArt").query(&[("size", "640")]),
        _ => return Err(StatusCode::NOT_FOUND),
    }
    .query(&[("id", id)]);
    if let Some(range) = headers.get("range") {
        req = req.header("range", range)
    }
    let res = req.send().await.map_err(|e| {
        if kind == "audio" {
            state.cache.lock().unwrap().record(audio_cache::network_error(e));
        }
        StatusCode::BAD_GATEWAY
    })?;
    if !res.status().is_success() {
        if kind == "audio" {
            state.cache.lock().unwrap().record(format!("Direct stream · HTTP {}", res.status().as_u16()));
        }
        return Err(StatusCode::BAD_GATEWAY);
    }
    let mut out = Response::builder()
        .status(res.status())
        .header("access-control-allow-origin", "*")
        .header("cache-control", "no-store")
        .header("x-content-type-options", "nosniff");
    for name in [
        "content-range",
        "accept-ranges",
        "content-length",
        "content-type",
    ] {
        if let Some(value) = res.headers().get(name) {
            out = out.header(name, value)
        }
    }
    use futures_util::TryStreamExt;
    let body = Body::from_stream(res.bytes_stream().inspect_err(move |_| {
        if kind == "audio" {
            state.cache.lock().unwrap().record("Direct stream interrupted".into());
        }
    }));
    Ok(out.body(body).unwrap())
}
fn show(app: &tauri::AppHandle) {
    #[cfg(target_os = "macos")]
    let _ = app.show();
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}
#[derive(Default)]
struct Transport(Mutex<Vec<String>>);

fn command(args: impl IntoIterator<Item = String>) -> Option<String> {
    let mut args = args.into_iter().skip(1);
    if args.next()?.as_str() != "--control" {
        return None;
    }
    let action = args.next()?;
    if args.next().is_some() {
        return None;
    }
    match action.as_str() {
        "toggle" | "play" | "pause" | "previous" | "next" | "mute" | "volume-up"
        | "volume-down" => Some(action),
        _ => None,
    }
}

#[tauri::command]
fn take_controls(state: tauri::State<Transport>) -> Vec<String> {
    std::mem::take(&mut *state.0.lock().unwrap())
}

fn main() {
    // WebView2 otherwise publishes a second, play/pause-only session that
    // can take the media keys away from the native transport controls.
    #[cfg(windows)]
    {
        let mut args = std::env::var_os("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").unwrap_or_default();
        args.push(" --disable-features=HardwareMediaKeyHandling,MediaSessionService");
        std::env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", args);
    }
    let builder = tauri::Builder::default();
    #[cfg(windows)]
    let builder = builder.plugin(tauri_plugin_global_shortcut::Builder::new().build());
    builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(updates::Pending::default())
        .manage(storage::Store::default())
        .manage(Transport(Mutex::new(
            command(std::env::args()).into_iter().collect(),
        )))
        .plugin(tauri_plugin_single_instance::init(|app, args, _| {
            if let Some(action) = command(args) {
                app.state::<Transport>().0.lock().unwrap().push(action);
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.eval("window.dispatchEvent(new Event('oto-control'))");
                }
            } else {
                show(app);
            }
        }))
        .setup(|app| {
            let listener = std::net::TcpListener::bind("127.0.0.1:0")?;
            listener.set_nonblocking(true)?;
            let state = Server {
                cache: Arc::new(Mutex::new(audio_cache::Cache::open(app.path().app_cache_dir()?.join("audio-v1")))),
                port: listener.local_addr()?.port(),
                ..Default::default()
            };
            #[cfg(windows)]
            app.manage(media_keys::Session::default());
            app.manage(state.clone());
            app.manage(controller::Presets::default());
            app.manage(controller::LibraryRequests::default());
            app.manage(controller::Snapshot::default());
            let controller = controller::routes(app.handle().clone(), state.port);
            tauri::async_runtime::spawn(async move {
                let routes = Router::new()
                    .route("/{key}/{kind}/{id}", get(media))
                    .with_state(state)
                    .merge(controller);
                let _ =
                    axum::serve(tokio::net::TcpListener::from_std(listener).unwrap(), routes).await;
            });
            let menu = MenuBuilder::new(app)
                .text("show", "Open Oto")
                .text("toggle", "Play / Pause")
                .separator()
                .text("mini", "Toggle mini player")
                .text("lyrics", "Toggle desktop lyrics")
                .text("wave", "Toggle desktop waveform")
                .text("edit", "Edit / lock overlays");
            #[cfg(target_os = "macos")]
            let menu = menu.text("island", "Toggle Lyric Island");
            let menu = menu.separator()
                .text("quit", "Quit Oto")
                .build()?;
            TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("Oto")
                .menu(&menu)
                .show_menu_on_left_click(cfg!(target_os = "macos"))
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "quit" => app.exit(0),
                    part @ ("mini" | "lyrics" | "wave" | "edit" | "island") => desktop::toggle(app, part),
                    "show" => show(app),
                    "toggle" => {
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.eval("window.dispatchEvent(new Event('oto-toggle'))");
                        }
                    }
                    _ => (),
                })
                .on_tray_icon_event(|tray, event| {
                    if !cfg!(target_os = "macos") && matches!(
                        event,
                        TrayIconEvent::Click {
                            button: MouseButton::Left,
                            button_state: MouseButtonState::Up,
                            ..
                        }
                    ) {
                        show(tray.app_handle())
                    }
                })
                .build(app)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            #[cfg(target_os = "macos")]
            if let ("main", tauri::WindowEvent::Focused(focused)) = (window.label(), event) {
                desktop::sync_layers(window.app_handle(), false, Some(*focused));
            }
            if window.label() == "main" && matches!(event, tauri::WindowEvent::Moved(_) | tauri::WindowEvent::Resized(_)) {
                desktop::refresh_layers(window.app_handle(), false);
            }
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "mini" {
                    api.prevent_close();
                    desktop::toggle(window.app_handle(), "mini");
                } else if window.label() == "main" {
                    desktop::leave_fullscreen(window.app_handle());
                    if window.hide().is_ok() {
                        api.prevent_close()
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            updates::installed_version,
            updates::check_update,
            updates::download_update,
            updates::install_update,
            connect,
            refresh_library,
            offline_library,
            audio_cache::audio_storage,
            audio_cache::prefetch_audio,
            audio_cache::queue_download,
            download_idle::download_idle,
            offline_art::queue_cover,
            offline_sync::offline_status,
            audio_cache::playback_event,
            audio_cache::invalidate_audio,
            disconnect,
            lyrics,
            lyric_files::search_lyrics,
            lyric_files::export_lrc,
            emotions::emotion_available,
            emotions::install_analyzer,
            emotions::analyze_emotion,
            bridge::bridge_config,
            bridge::bridge_metadata,
            bridge::bridge_path,
            bridge::bridge_resolve,
            bridge::bridge_sync,
            bridge::bridge_audio,
            bridge::bridge_emotions,
            bridge::navidrome_moods,
            bridge::bridge_undo,
            desktop::desktop_window,
            desktop::island_state,
            desktop::lyrics_fullscreen,
            desktop::desktop_monitors,
            desktop::mini_action,
            desktop::mini_height,
            controller::publish_presets,
            controller::library_reply,
            controller::publish_player,
            storage::listening_history,
            storage::local_profile,
            storage::save_local,
            take_controls,
            media_keys::media_keys,
            media_keys::direct_keys,
            audio_name::name_audio
        ])
        .build(tauri::generate_context!())
        .expect("Cannot start Oto")
        .run(|_app, _event| {
            // Lyric Island or the mini player can make has_visible_windows true
            // even when the main player is hidden. Always target the player.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = _event {
                show(_app);
            }
        });
}
