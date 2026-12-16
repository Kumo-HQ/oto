use super::{Server, Session};
use reqwest::{Client, Url};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{sync::Arc, time::Duration};

#[derive(Serialize, Deserialize)]
pub struct Config {
    url: String,
    key: String,
    prefix: String,
}

fn session(state: &Server) -> Result<Arc<Session>, String> {
    state
        .current
        .lock()
        .unwrap()
        .clone()
        .ok_or("Connect to Navidrome first.".into())
}
fn entry(app: &tauri::AppHandle, s: &Session) -> Result<keyring::Entry, String> {
    let profile = format!("{:x}", md5::compute(format!("{}:{}", s.base, s.login.user)));
    keyring::Entry::new(&app.config().identifier, &format!("OtoBridge-{profile}"))
        .map_err(|_| "Windows Credential Manager unavailable.".into())
}
fn read(entry: &keyring::Entry) -> Result<Config, String> {
    let data = entry
        .get_password()
        .map_err(|_| "Connect Oto Bridge in Settings first.")?;
    serde_json::from_str(&data).map_err(|_| "Reconnect Oto Bridge in Settings.".into())
}
async fn request(c: &Config, payload: Option<Value>) -> Result<Value, String> {
    let url = Url::parse(&c.url).map_err(|_| "Enter the bridge URL.")?;
    let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    if !(url.scheme() == "https" || local && url.scheme() == "http")
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err("Use HTTPS or a local loopback HTTP address.".into());
    }
    let client = Client::builder()
        .timeout(Duration::from_secs(12))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| "Could not initialize HTTP.")?;
    let base = url.as_str().trim_end_matches('/');
    let req = match payload {
        None => client.get(format!("{base}/health")),
        Some(body) => client.post(format!("{base}/v1/lyrics")).json(&body),
    };
    let response = req
        .bearer_auth(&c.key)
        .send()
        .await
        .map_err(|_| "Cannot reach Oto Bridge. Check its URL and TLS certificate.")?;
    match response.status().as_u16() {
        200 => response
            .json()
            .await
            .map_err(|_| "Unexpected bridge response.".into()),
        401 | 403 => Err("Bridge key rejected.".into()),
        409 => Err("File changed or unsupported. Preview again before saving.".into()),
        400 | 422 => Err("Check the relative audio path and synced lyrics.".into()),
        413 => Err("Lyrics are too large.".into()),
        _ => Err("Bridge request failed. Check the mounted folders and permissions.".into()),
    }
}

#[tauri::command]
pub async fn bridge_config(
    app: tauri::AppHandle,
    state: tauri::State<'_, Server>,
    config: Option<Config>,
    forget: bool,
) -> Result<Value, String> {
    let s = session(&state)?;
    let vault = entry(&app, &s)?;
    if forget {
        match vault.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => return Ok(Value::Null),
            _ => return Err("Could not forget bridge credentials.".into()),
        }
    }
    let c = if let Some(mut c) = config {
        c.url = c.url.trim().trim_end_matches('/').to_owned();
        c.prefix = c.prefix.trim().replace('\\', "/");
        if c.key.is_empty() {
            let saved = read(&vault)?;
            if c.url != saved.url {
                return Err("Enter a new key when changing servers.".into());
            }
            c.key = saved.key;
        }
        if request(&c, None).await?["bridge"] != 1 {
            return Err("Incompatible bridge version.".into());
        }
        vault
            .set_password(&serde_json::to_string(&c).unwrap())
            .map_err(|_| "Could not save bridge credentials.")?;
        c
    } else {
        match read(&vault) {
            Ok(c) => c,
            Err(_) => return Ok(Value::Null),
        }
    };
    Ok(json!({"url":c.url,"prefix":c.prefix}))
}

#[tauri::command]
pub async fn bridge_path(
    app: tauri::AppHandle,
    state: tauri::State<'_, Server>,
    id: String,
) -> Result<String, String> {
    let s = session(&state)?;
    let c = read(&entry(&app, &s)?)?;
    let song = s.api("getSong", &[("id", &id)]).await?;
    let path = song["song"]["path"]
        .as_str()
        .unwrap_or("")
        .replace('\\', "/");
    if c.prefix.is_empty() {
        return Ok(String::new());
    }
    let prefix = format!("{}/", c.prefix.trim_end_matches('/'));
    Ok(path.strip_prefix(&prefix).unwrap_or("").to_owned())
}

#[tauri::command]
pub async fn bridge_sync(
    app: tauri::AppHandle,
    state: tauri::State<'_, Server>,
    path: String,
    version: Option<String>,
    lyrics: Option<String>,
    restore: Option<String>,
) -> Result<Value, String> {
    let s = session(&state)?;
    let c = read(&entry(&app, &s)?)?;
    request(
        &c,
        Some(json!({"path":path,"version":version,"lyrics":lyrics,"restore":restore})),
    )
    .await
}
