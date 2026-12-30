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

#[tauri::command]
pub async fn navidrome_moods(
    state: tauri::State<'_, Server>,
    id: String,
) -> Result<Vec<String>, String> {
    let s = session(&state)?;
    let data = s.api("getSong", &[("id", &id)]).await?;
    let song = &data["song"];
    if song["id"].as_str() != Some(id.as_str()) {
        return Err("Song lookup failed".into());
    }
    match song.get("moods") {
        None | Some(Value::Null) => Ok(vec![]),
        Some(v) => serde_json::from_value(v.clone()).map_err(|_| "Invalid moods".into()),
    }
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
fn bridge_url(raw: &str) -> Result<Url, String> {
    let url =
        Url::parse(raw).map_err(|_| "Enter a full bridge URL including http:// or https://.")?;
    let local = match url.host_str() {
        Some("localhost") => true,
        Some(host) => match host.trim_matches(['[', ']']).parse::<std::net::IpAddr>() {
            Ok(std::net::IpAddr::V4(ip)) => ip.is_loopback() || ip.is_private(),
            Ok(std::net::IpAddr::V6(ip)) => ip.is_loopback() || ip.is_unique_local(),
            Err(_) => false,
        },
        None => false,
    };
    if !(url.scheme() == "https" || url.scheme() == "http" && local)
        || url.host().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err("Use HTTPS or an HTTP URL with a private LAN IP or localhost.".into());
    }
    Ok(url)
}
async fn request(c: &Config, payload: Option<Value>) -> Result<Value, String> {
    send(c, payload, false).await
}

fn emotion_conflict(body: &str) -> String {
    match body.trim() {
        "Use a writable single-link song owned by the bridge UID and GID" =>
            "MP3 permissions conflict. The file must have one hard link, writable mode bits and the same owner and group as the bridge's replacement file.",
        "Song or backup changed. Preview again" =>
            "Song or backup verification failed. Preview the current version again. If it repeats, check the bridge backup.",
        _ => "The bridge rejected the edit (HTTP 409). Check its logs before retrying.",
    }.into()
}

async fn send(c: &Config, payload: Option<Value>, emotions: bool) -> Result<Value, String> {
    let metadata = payload
        .as_ref()
        .is_some_and(|body| body.get("feature").is_some());
    let audio = payload
        .as_ref()
        .is_some_and(|body| body.get("action").is_some());
    let url = bridge_url(&c.url)?;
    let builder = Client::builder();
    // Plain HTTP is only for direct connections to trusted local destinations.
    let builder = if url.scheme() == "http" {
        builder.no_proxy()
    } else {
        builder
    };
    let client = builder
        .timeout(Duration::from_secs(if audio { 120 } else { 12 }))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| "Could not initialize HTTP.")?;
    let base = url.as_str().trim_end_matches('/');
    let req = match payload {
        None => client.get(format!("{base}/health")),
        Some(body) if metadata => client.post(format!("{base}/v1/metadata")).json(&body),
        Some(body) if audio => client.post(format!("{base}/v1/audio")).json(&body),
        Some(body) if emotions => client.post(format!("{base}/v1/emotions")).json(&body),
        Some(body) if body.get("sha256").is_some() => {
            client.post(format!("{base}/v1/resolve")).json(&body)
        }
        Some(body) => client.post(format!("{base}/v1/lyrics")).json(&body),
    };
    let response = req.bearer_auth(&c.key).send().await.map_err(|_| {
        "Cannot reach Oto Bridge. Check the address, published port and network access."
    })?;
    match response.status().as_u16() {
        200 => response
            .json()
            .await
            .map_err(|_| "Unexpected bridge response.".into()),
        404 if metadata => Err("Update Oto Bridge to 0.6.0 or later.".into()),
        413 if metadata => Err("Reading data is too large to sync.".into()),
        404 if audio => Err("Update Oto Bridge to a build with Audio Studio.".into()),
        403 if audio => Err("Enable OTO_ENABLE_AUDIO=true in Oto Bridge.".into()),
        400 | 409 | 422 if audio => Err(response
            .text()
            .await
            .unwrap_or_else(|_| "Check the song and try again.".into())
            .chars()
            .take(240)
            .collect()),
        404 if emotions => Err("Install Oto Bridge 0.4.0 or later.".into()),
        403 if emotions => {
            Err("Enable OTO_ENABLE_EMOTIONS=true in the bridge container and recreate it.".into())
        }
        409 if emotions => Err(emotion_conflict(&response.text().await.unwrap_or_default())),
        400 | 422 if emotions => {
            Err("Use a supported ID3v2.4 MP3 up to 128 MiB with simple emotion names.".into())
        }
        404 => Err("Update Oto Bridge to 0.3.0 for automatic file matching.".into()),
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
    let prefix = format!("{}/", c.prefix.trim_end_matches('/'));
    if c.prefix.starts_with('/') || c.prefix.as_bytes().get(1..3) == Some(b":/") {
        if let Some(relative) = path.strip_prefix(&prefix) {
            return Ok(relative.to_owned());
        }
    }
    Ok(String::new())
}

#[tauri::command]
pub async fn bridge_resolve(
    app: tauri::AppHandle,
    state: tauri::State<'_, Server>,
    id: String,
    expected_seconds: Option<f64>,
) -> Result<String, String> {
    use sha2::{Digest, Sha256};
    let s = session(&state)?;
    let c = read(&entry(&app, &s)?)?;
    let song = s.api("getSong", &[("id", &id)]).await?;
    // Navidrome reports whole seconds. Reject a stale editor before
    // resolving a second cut against an already shortened recording.
    if let (Some(expected), Some(actual)) = (expected_seconds, song["song"]["duration"].as_f64()) {
        if actual > 0.0 && (expected - actual).abs() > 1.5 {
            return Err(format!(
                "Navidrome reports {:.0} seconds but the editor shows {:.0}. This recording may already have been trimmed. Sync the library and reopen the song before cutting again.",
                actual, expected
            ));
        }
    }
    let size = song["song"]["size"]
        .as_u64()
        .filter(|n| *n > 0)
        .ok_or("Missing recording size.")?;
    let len = size.min(65536);
    let start = (size - len) / 2;
    let end = start + len - 1;
    let mut res = s
        .request("download")
        .query(&[("id", &id)])
        .header("Range", format!("bytes={start}-{end}"))
        .send()
        .await
        .map_err(|_| "Cannot read original recording.")?;
    if res.status() != 206
        || res
            .headers()
            .get("content-range")
            .and_then(|v| v.to_str().ok())
            != Some(format!("bytes {start}-{end}/{size}").as_str())
        || res.content_length() != Some(len)
    {
        return Err("Navidrome did not provide the requested original audio sample.".into());
    }
    let mut hash = Sha256::new();
    while let Some(chunk) = res
        .chunk()
        .await
        .map_err(|_| "Incomplete recording sample.")?
    {
        hash.update(chunk);
    }
    let payload = json!({"size":size,"sha256":hash.finalize().iter().map(|b|format!("{b:02x}")).collect::<String>()});
    let result = request(&c, Some(payload)).await?;
    Ok(result["path"].as_str().unwrap_or("").to_owned())
}

#[tauri::command]
pub async fn bridge_emotions(
    app: tauri::AppHandle,
    state: tauri::State<'_, Server>,
    path: String,
    version: Option<String>,
    emotions: Option<Vec<String>>,
    target: String,
) -> Result<Value, String> {
    let s = session(&state)?;
    let c = read(&entry(&app, &s)?)?;
    if serde_json::to_string(&[&c.url, &c.prefix]).unwrap() != target
        || version.is_some() != emotions.is_some()
    {
        return Err("Bridge configuration changed. Preview again.".into());
    }
    send(
        &c,
        Some(json!({"path":path,"version":version,"emotions":emotions})),
        true,
    )
    .await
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

#[tauri::command]
pub async fn bridge_undo(
    app: tauri::AppHandle,
    state: tauri::State<'_, Server>,
    path: String,
    version: String,
    target: String,
    restore: Option<String>,
) -> Result<Value, String> {
    let s = session(&state)?;
    let c = read(&entry(&app, &s)?)?;
    if serde_json::to_string(&[&c.url, &c.prefix]).unwrap() != target {
        return Err(
            "Reconnect the original bridge and music root before undoing this upload.".into(),
        );
    }
    let mut payload = json!({"path":path,"version":version});
    if let Some(hash) = restore {
        payload["restore"] = json!(hash);
    } else {
        payload["archive"] = json!(true);
    }
    let result = request(&c, Some(payload)).await.map_err(|err| {
        if err.starts_with("Check the relative") {
            String::from("Use Oto Bridge 0.3.0 or later for archiving. Check the audio file path.")
        } else {
            err
        }
    })?;
    if result["changed"] != true {
        return Err("Bridge did not change the server file.".into());
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    #[test]
    fn distinguishes_emotion_conflicts() {
        assert!(super::emotion_conflict(
            "Use a writable single-link song owned by the bridge UID and GID"
        )
        .starts_with("MP3 permissions conflict"));
        assert!(
            super::emotion_conflict("Song or backup changed. Preview again")
                .contains("verification failed")
        );
        assert!(!super::emotion_conflict("unexpected upstream output").contains("unexpected"));
    }

    use super::*;
    #[test]
    fn accepts_private_addresses_and_https() {
        for url in [
            "http://192.168.2.20:4534",
            "http://10.0.0.9:4450",
            "http://172.16.0.1",
            "http://172.31.255.254:4534",
            "http://[fd00::5]:4534",
            "http://localhost",
            "http://127.0.0.1",
            "http://[::1]",
            "https://bridge.example.com",
        ] {
            assert!(bridge_url(url).is_ok(), "{url}");
        }
    }
    #[test]
    fn rejects_nonlocal_http_and_ambiguous_urls() {
        for url in [
            "http://example.com",
            "http://8.8.8.8",
            "http://172.32.0.1",
            "http://172.15.0.1",
            "http://169.254.169.254",
            "http://192.168.1.5.example.com",
            "http://localhost@public.example",
            "http://user@192.168.0.1",
            "http://192.168.0.1?token=abc",
            "ftp://localhost",
            "http://[2001:db8::1]",
        ] {
            assert!(bridge_url(url).is_err(), "{url}");
        }
    }
}

#[tauri::command]
pub async fn bridge_audio(
    app: tauri::AppHandle,
    state: tauri::State<'_, Server>,
    target: String,
    edit: Value,
) -> Result<Value, String> {
    let s = session(&state)?;
    let c = read(&entry(&app, &s)?)?;
    if serde_json::to_string(&[&c.url, &c.prefix]).unwrap() != target
        || !matches!(
            edit["action"].as_str(),
            Some("inspect" | "trim" | "restore")
        )
    {
        return Err("Bridge configuration changed. Preview again.".into());
    }
    request(&c, Some(edit)).await
}

#[tauri::command]
pub async fn bridge_metadata(
    app: tauri::AppHandle,
    state: tauri::State<'_, Server>,
    target: String,
    metadata: Value,
) -> Result<Value, String> {
    let s = session(&state)?;
    let c = read(&entry(&app, &s)?)?;
    if serde_json::to_string(&[&c.url, &c.prefix]).unwrap() != target
        || !metadata["feature"].is_string()
        || metadata.get("action").is_some()
    {
        return Err("Bridge configuration changed. Retry metadata sync.".into());
    }
    request(&c, Some(metadata)).await
}
