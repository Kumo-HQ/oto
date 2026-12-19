use super::*;
use sha2::{Digest, Sha256};
use std::path::PathBuf;

const MAX_IMAGE: usize = 5 * 1024 * 1024;

fn path(state: &Server, s: &Session, id: &str) -> PathBuf {
    let name = Sha256::digest(json!([s.login.url, s.login.user, id]).to_string());
    state
        .cache
        .lock()
        .unwrap()
        .dir
        .join("covers")
        .join(name.iter().map(|b| format!("{b:02x}")).collect::<String>())
}

fn mime(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[255, 216, 255]) {
        Some("image/jpeg")
    } else if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some("image/png")
    } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        Some("image/webp")
    } else if bytes.starts_with(b"GIF8") {
        Some("image/gif")
    } else {
        None
    }
}

pub async fn read(state: &Server, s: &Session, id: &str) -> Option<Response> {
    let file = path(state, s, id);
    let data = tokio::task::spawn_blocking(move || std::fs::read(file))
        .await
        .ok()?
        .ok()?;
    Response::builder()
        .header("content-type", mime(&data)?)
        .header("access-control-allow-origin", "*")
        .header("x-content-type-options", "nosniff")
        .body(Body::from(data))
        .ok()
}

#[tauri::command]
pub async fn queue_cover(
    state: tauri::State<'_, Server>,
    media: String,
    id: String,
    generation: u64,
    refresh: Option<bool>,
) -> Result<bool, String> {
    let s = state.current.lock().unwrap().clone().ok_or("Signed out")?;
    if media != format!("http://127.0.0.1:{}/{}", state.port, s.key)
        || s.offline.load(std::sync::atomic::Ordering::Acquire)
    {
        return Err("Session changed".into());
    }
    save(&state, &s, &id, generation, refresh.unwrap_or(false)).await
}

async fn save(
    state: &Server,
    s: &Session,
    id: &str,
    generation: u64,
    refresh: bool,
) -> Result<bool, String> {
    let file = path(state, s, id);
    if !refresh && file.is_file() {
        return Ok(true);
    }
    let mut res = s
        .request("getCoverArt")
        .query(&[("id", id), ("size", "640")])
        .timeout(Duration::from_secs(15))
        .send()
        .await
        .map_err(|_| "Artwork unavailable")?;
    if res.status() != StatusCode::OK || res.content_length().is_some_and(|n| n > MAX_IMAGE as u64)
    {
        return Ok(false);
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = res.chunk().await.map_err(|_| "Artwork interrupted")? {
        if bytes.len() + chunk.len() > MAX_IMAGE {
            return Ok(false);
        }
        bytes.extend_from_slice(&chunk);
    }
    if mime(&bytes).is_none() {
        return Ok(false);
    }
    let cache = state.cache.clone();
    tokio::task::spawn_blocking(move || {
        let cache = cache.lock().unwrap();
        if cache.generation != generation || cache.limit == 0 {
            return Ok(false);
        }
        std::fs::create_dir_all(file.parent().unwrap())
            .map_err(|_| "Cannot create artwork folder")?;
        let tmp = file.with_extension("part");
        std::fs::write(&tmp, bytes)
            .and_then(|_| std::fs::rename(&tmp, &file))
            .map_err(|_| "Cannot save artwork")?;
        Ok(true)
    })
    .await
    .map_err(|_| "Artwork worker stopped")?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reject_error_pages_and_support_navidrome_images() {
        assert_eq!(mime(b"<html>error</html>"), None);
        assert_eq!(mime(b"\xff\xd8\xff\xe0"), Some("image/jpeg"));
        assert_eq!(mime(b"RIFF1234WEBP"), Some("image/webp"));
        assert_eq!(mime(b"\x89PNG\r\n\x1a\n"), Some("image/png"));
    }
    #[test]
    fn one_fetch_serves_cover_and_thumbnail_without_the_server() {
        tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap()
            .block_on(async {
                use std::sync::atomic::Ordering;
                let dir = std::env::temp_dir().join(Uuid::new_v4().to_string());
                let state = Server {
                    cache: Arc::new(Mutex::new(audio_cache::Cache::open(dir.clone()))),
                    ..Default::default()
                };
                let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
                let base = format!("http://{}/", listener.local_addr().unwrap());
                let session = Arc::new(Session {
                    client: Client::new(),
                    base: Url::parse(&base).unwrap(),
                    login: Login {
                        url: base,
                        user: "test".into(),
                        secret: String::new(),
                        api_key: false,
                    },
                    offline: false.into(),
                    versions: Default::default(),
                    key: "local".into(),
                });
                *state.current.lock().unwrap() = Some(session.clone());
                let router = Router::new().route(
                    "/getCoverArt",
                    get(|| async { b"\xff\xd8\xff\xe0".to_vec() }),
                );
                let task =
                    tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
                assert!(save(&state, &session, "album", 0, false).await.unwrap());
                task.abort();
                let _ = task.await;
                assert!(save(&state, &session, "album", 0, false).await.unwrap());
                session.offline.store(true, Ordering::Release);
                for kind in ["cover", "thumb"] {
                    let response = media(
                        State(state.clone()),
                        Path(("local".into(), kind.into(), "album".into())),
                        HeaderMap::new(),
                    )
                    .await
                    .unwrap();
                    assert_eq!(response.headers()["content-type"], "image/jpeg");
                }
                std::fs::remove_dir_all(dir).unwrap();
            });
    }
}
