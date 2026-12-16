use serde_json::Value;
use tauri::Manager;

#[tauri::command]
pub async fn search_lyrics(title: String, artist: String) -> Result<Vec<Value>, String> {
    if title.trim().is_empty() || title.len() > 1024 || artist.len() > 1024 {
        return Err("Invalid search".into());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .user_agent("Oto/0.1 (https://github.com/Walter0697/oto)")
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| "Network unavailable")?;
    let mut request = client
        .get("https://lrclib.net/api/search")
        .query(&[("track_name", title)]);
    if !artist.is_empty() {
        request = request.query(&[("artist_name", artist)]);
    }
    let mut response = request
        .send()
        .await
        .map_err(|_| "Connection failed")?
        .error_for_status()
        .map_err(|_| "Search unavailable")?;
    let mut bytes = vec![];
    while let Some(chunk) = response.chunk().await.map_err(|_| "Incomplete results")? {
        if bytes.len() + chunk.len() > 4_000_000 {
            return Err("Response too large".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    let mut rows: Vec<Value> = serde_json::from_slice(&bytes).map_err(|_| "Invalid response")?;
    rows.retain(|r| {
        r["trackName"].is_string()
            && r["artistName"].is_string()
            && r["duration"].is_number()
            && r["id"].is_number()
    });
    for row in &mut rows {
        row.as_object_mut().unwrap().retain(|key, v| {
            matches!(key.as_str(), "duration" | "id")
                || matches!(
                    key.as_str(),
                    "albumName" | "artistName" | "trackName" | "plainLyrics" | "syncedLyrics"
                ) && v.is_string()
        });
    }
    Ok(rows)
}

#[tauri::command]
pub fn export_lrc(app: tauri::AppHandle, title: String, body: String) -> Result<String, String> {
    use std::io::Write;
    let dir = app
        .path()
        .download_dir()
        .map_err(|_| "Downloads unavailable")?;
    let safe: String = title
        .chars()
        .filter(|c| !c.is_control() && !r#"<>:"/\|?*"#.contains(*c))
        .take(75)
        .collect();
    for n in 0..1000 {
        let suffix = if n == 0 {
            String::new()
        } else {
            format!(" ({n})")
        };
        let name = format!("Oto - {safe}{suffix}.lrc");
        match std::fs::File::create_new(dir.join(&name)) {
            Ok(mut file) => {
                file.write_all(body.as_bytes())
                    .map_err(|_| "Write failed")?;
                return Ok(name);
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(_) => return Err("Cannot save to Downloads".into()),
        }
    }
    Err("Too many copies".into())
}
