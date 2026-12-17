use serde_json::Value;
use tauri::Manager;

use std::time::{Duration, SystemTime, UNIX_EPOCH};

const GAP: Duration = Duration::from_millis(350);
static SEARCH: tokio::sync::Mutex<Limiter> = tokio::sync::Mutex::const_new(Limiter {
    finished: None,
    until: None,
});

struct Limiter {
    finished: Option<tokio::time::Instant>,
    until: Option<u64>,
}

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

fn retry_until(value: Option<&str>, now: u64) -> u64 {
    let value = value.unwrap_or("").trim();
    if let Ok(seconds) = value.parse::<u64>() {
        // Round up because the current second is already partially elapsed.
        return now.saturating_add(seconds.max(1)).saturating_add(1);
    }
    httpdate::parse_http_date(value)
        .ok()
        .and_then(|date| date.duration_since(UNIX_EPOCH).ok())
        .map(|date| date.as_secs())
        .filter(|deadline| *deadline > now)
        .unwrap_or_else(|| now.saturating_add(61))
}

#[tauri::command]
pub async fn search_lyrics(
    app: tauri::AppHandle,
    title: String,
    artist: String,
    general: bool,
) -> Result<Vec<Value>, String> {
    let path = app
        .path()
        .app_local_data_dir()
        .map_err(|_| "Local storage unavailable")?
        .join("lrclib-retry-until");
    let mut gate = SEARCH.lock().await;
    let until = *gate.until.get_or_insert_with(|| {
        std::fs::read_to_string(&path)
            .ok()
            .and_then(|s| s.trim().parse().ok())
            .unwrap_or(0)
    });
    if until > now_secs() {
        return Err(format!("LRCLIB cooldown {until}"));
    }
    if let Some(last) = gate.finished {
        tokio::time::sleep_until(last + GAP).await;
    }
    let result = request_lyrics(title, artist, general, &mut gate).await;
    gate.finished = Some(tokio::time::Instant::now());
    if let Some(deadline) = gate.until.filter(|v| *v > now_secs()) {
        let _ = std::fs::write(path, deadline.to_string());
    }
    result
}

async fn request_lyrics(
    title: String,
    artist: String,
    general: bool,
    gate: &mut Limiter,
) -> Result<Vec<Value>, String> {
    if title.trim().is_empty() || title.len() > 1024 || artist.len() > 1024 {
        return Err("Invalid search".into());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .user_agent("Oto/0.1 (https://github.com/kumo-hq/oto)")
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| "Network unavailable")?;
    let mut request = client
        .get("https://lrclib.net/api/search")
        .query(&[(if general { "q" } else { "track_name" }, title)]);
    if !artist.is_empty() {
        request = request.query(&[("artist_name", artist)]);
    }
    let mut response = request.send().await.map_err(|_| "Connection failed")?;
    if response.status() == reqwest::StatusCode::TOO_MANY_REQUESTS {
        let header = response
            .headers()
            .get(reqwest::header::RETRY_AFTER)
            .and_then(|value| value.to_str().ok());
        let until = retry_until(header, now_secs());
        gate.until = Some(until);
        return Err(format!("LRCLIB cooldown {until}"));
    }
    response = response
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

#[cfg(test)]
mod rate_tests {
    use super::*;
    #[test]
    fn respects_seconds_dates_and_missing_retry_headers() {
        assert_eq!(retry_until(Some("30"), 100), 131);
        assert_eq!(retry_until(Some("Thu, 01 Jan 1970 00:05:00 GMT"), 100), 300);
        assert_eq!(retry_until(None, 100), 161);
        assert_eq!(retry_until(Some("invalid"), 100), 161);
    }
}
