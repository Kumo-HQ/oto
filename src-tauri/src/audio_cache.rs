use super::*;
use axum::http::Request;
use sha2::{Digest, Sha256};
use std::{fs, io, path::PathBuf, time::SystemTime};
use tower_http::services::ServeFile;

const GB: u64 = 1_000_000_000;
const MAX_TRACK: usize = 64 * 1024 * 1024;
static PREFETCH: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(1);
static WRITERS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(2);
#[derive(Default)]
pub struct Cache {
    jobs: std::collections::HashMap<(u64, PathBuf), tokio::sync::watch::Receiver<bool>>,
    events: std::collections::VecDeque<Value>,
    dir: PathBuf,
    limit: u64,
    generation: u64,
}
impl Cache {
    pub fn open(dir: PathBuf) -> Self {
        let limit = fs::read_to_string(dir.join("limit"))
            .ok()
            .and_then(|s| s.parse::<u64>().ok())
            .unwrap_or(5)
            .min(100);
        Self {
            dir,
            limit: limit * GB,
            ..Default::default()
        }
    }
    pub fn record(&mut self, message: String) {
        self.events.truncate(29);
        self.events.push_front(json!({"at":SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).unwrap_or_default().as_millis(),"message":message}));
    }
    fn prune(&self, budget: u64) -> io::Result<(u64, usize)> {
        fs::create_dir_all(&self.dir)?;
        let mut files = vec![];
        let mut total = 0;
        for item in fs::read_dir(&self.dir)? {
            let item = item?;
            if !item.file_type()?.is_file() {
                continue;
            }
            let path = item.path();
            if path.extension().is_none_or(|x| x != "mp3") {
                continue;
            }
            let info = item.metadata()?;
            total += info.len();
            files.push((info.modified()?, path, info.len()));
        }
        let mut count = files.len();
        if total > budget {
            files.sort_unstable();
            for (_, path, len) in files {
                if fs::remove_file(path).is_ok() {
                    total -= len;
                    count -= 1;
                }
                if total <= budget {
                    break;
                }
            }
        }
        Ok((total, count))
    }
    fn save(&self, path: PathBuf, generation: u64, data: &[u8]) -> io::Result<()> {
        let size = data.len() as u64;
        if generation != self.generation || size > self.limit || path.exists() || !valid_mp3(data) {
            return Ok(());
        }
        let budget = self.limit - size;
        if self.prune(budget)?.0 > budget {
            return Ok(());
        }
        let tmp = path.with_extension("part");
        let result = fs::write(&tmp, data).and_then(|_| fs::rename(&tmp, path));
        if result.is_err() {
            let _ = fs::remove_file(tmp);
        }
        result
    }
    fn settings(&mut self, limit: Option<u64>, clear: bool) -> io::Result<Value> {
        fs::create_dir_all(&self.dir)?;
        if let Some(gb) = limit {
            let gb = gb.min(100);
            fs::write(self.dir.join("limit"), gb.to_string())?;
            self.limit = gb * GB;
        }
        if clear || self.limit == 0 {
            self.generation += 1;
        }
        let budget = if clear { 0 } else { self.limit };
        let (bytes, count) = self.prune(budget)?;
        Ok(
            json!({"bytes":bytes,"count":count,"limit":self.limit/GB,"events":self.events,"pending":self.jobs.len()}),
        )
    }
}
fn valid_mp3(data: &[u8]) -> bool {
    data.len() > 1024 && (data.starts_with(b"ID3") || (data[0] == 255 && data[1] & 0xe0 == 0xe0))
}

#[tauri::command]
pub async fn audio_storage(
    state: tauri::State<'_, Server>,
    limit: Option<u64>,
    clear: bool,
) -> Result<Value, String> {
    let cache = state.cache.clone();
    tokio::task::spawn_blocking(move || cache.lock().unwrap().settings(limit, clear))
        .await
        .ok()
        .and_then(Result::ok)
        .ok_or_else(|| "Could not access the audio cache. Check storage permissions.".into())
}

fn key(s: &Session, id: &str) -> String {
    let versions = s.versions.lock().unwrap();
    format!(
        "{}.mp3",
        Sha256::digest(json!([s.login.url, s.login.user, id, versions.get(id), "mp3"]).to_string())
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect::<String>()
    )
}

#[tauri::command]
pub async fn invalidate_audio(state: tauri::State<'_, Server>, id: String) -> Result<(), String> {
    let session = state
        .current
        .lock()
        .unwrap()
        .clone()
        .ok_or("Disconnected")?;
    let name = key(&session, &id);
    let mut cache = state.cache.lock().unwrap();
    cache.generation += 1;
    let path = cache.dir.join(name);
    if path.exists() {
        fs::remove_file(path).map_err(|_| "Couldn't clear the previous audio.")?;
    }
    Ok(())
}

#[derive(Clone)]
pub struct Target {
    cache: Arc<Mutex<Cache>>,
    path: PathBuf,
    generation: u64,
}
impl Target {
    pub fn new(state: &Server, s: &Session, id: &str) -> Option<Self> {
        let cache = state.cache.lock().unwrap();
        if cache.limit == 0 {
            return None;
        }
        Some(Self {
            cache: state.cache.clone(),
            path: cache.dir.join(key(s, id)),
            generation: cache.generation,
        })
    }
    pub async fn read(&self, headers: &HeaderMap) -> Option<Response> {
        let mut request = Request::new(Body::empty());
        if let Some(range) = headers.get("range") {
            request.headers_mut().insert("range", range.clone());
        }
        let mut file = ServeFile::new(&self.path);
        let mut response = file.try_call(request).await.ok()?;
        if !response.status().is_success() {
            return None;
        }
        if let Ok(file) = fs::File::options().write(true).open(&self.path) {
            let _ = file.set_modified(SystemTime::now());
        }
        response
            .headers_mut()
            .insert("access-control-allow-origin", "*".parse().unwrap());
        response
            .headers_mut()
            .insert("cache-control", "no-store".parse().unwrap());
        Some(response.map(Body::new))
    }
    // A dropped HTTP client only drops its waiter. The worker owns the entire
    // Navidrome request, including when WebKit only asks for bytes 0-1.
    async fn fetch(&self, request: reqwest::RequestBuilder, background: bool) -> bool {
        let job = (self.generation, self.path.clone());
        let mut rx = {
            let mut cache = self.cache.lock().unwrap();
            if cache.generation != self.generation || cache.limit == 0 {
                return false;
            }
            if self.path.is_file() {
                return true;
            }
            if let Some(existing) = cache.jobs.get(&job) {
                existing.clone()
            } else {
                let (tx, rx) = tokio::sync::watch::channel(false);
                cache.jobs.insert(job.clone(), rx.clone());
                let target = self.clone();
                tokio::spawn(async move {
                    let result = target.download(request, background).await;
                    let mut cache = target.cache.lock().unwrap();
                    cache.jobs.remove(&job);
                    let ok = result.is_ok();
                    let source = if background { "Prefetch" } else { "Playback" };
                    cache.record(format!("{source} · {}", result.unwrap_or_else(|e| e)));
                    tx.send_replace(ok);
                });
                rx
            }
        };
        rx.changed().await.is_ok() && *rx.borrow()
    }

    async fn download(
        &self,
        request: reqwest::RequestBuilder,
        background: bool,
    ) -> Result<String, String> {
        // Leave one of the two transfer slots available for current playback.
        let _background = if background {
            Some(PREFETCH.try_acquire().map_err(|_| "Prefetch busy")?)
        } else {
            None
        };
        // Do not build an unbounded backlog when the user skips rapidly.
        let _slot = tokio::time::timeout(Duration::from_secs(3), WRITERS.acquire())
            .await
            .map_err(|_| "Download slots busy")?
            .unwrap();
        if self.cache.lock().unwrap().generation != self.generation {
            return Err("Canceled".into());
        }
        let mut res = request
            .timeout(Duration::from_secs(90))
            .send()
            .await
            .map_err(network_error)?;
        if res.status() != StatusCode::OK || res.headers().contains_key("content-range") {
            return Err(format!(
                "Expected full audio, HTTP {}",
                res.status().as_u16()
            ));
        }
        let length = res.content_length();
        if length.is_some_and(|n| n > MAX_TRACK as u64) {
            return Err("Over 64 MiB, streaming only".into());
        }
        let mut data = Vec::with_capacity(length.unwrap_or(0) as usize);
        while let Some(chunk) = res.chunk().await.map_err(network_error)? {
            if data.len() + chunk.len() > MAX_TRACK {
                return Err("Over 64 MiB, streaming only".into());
            }
            data.extend_from_slice(&chunk);
        }
        if length.is_some_and(|n| n != data.len() as u64) {
            return Err("Incomplete download".into());
        }
        if !valid_mp3(&data) {
            return Err("Response was not an MP3".into());
        }
        let target = self.clone();
        tokio::task::spawn_blocking(move || {
            let cache = target.cache.lock().unwrap();
            cache
                .save(target.path.clone(), target.generation, &data)
                .map_err(|e| format!("Cache write failed ({:?})", e.kind()))?;
            if !target.path.is_file() {
                return Err("Cache cleared or full".into());
            }
            Ok(format!("Saved {:.1} MB", data.len() as f64 / 1e6))
        })
        .await
        .map_err(|_| "Cache worker stopped")?
    }
    pub async fn playback(
        &self,
        request: reqwest::RequestBuilder,
        headers: &HeaderMap,
    ) -> Option<Response> {
        if let Some(hit) = self.read(headers).await {
            self.cache
                .lock()
                .unwrap()
                .record("Playback · Local cache hit".into());
            return Some(hit);
        }
        // On slow connections allow the original range stream to start while
        // the independent full download finishes in the background.
        if matches!(
            tokio::time::timeout(Duration::from_secs(4), self.fetch(request, false)).await,
            Ok(true)
        ) {
            if let Some(hit) = self.read(headers).await {
                return Some(hit);
            }
        }
        self.cache
            .lock()
            .unwrap()
            .record("Playback · Direct stream fallback".into());
        None
    }
}

pub fn network_error(e: reqwest::Error) -> String {
    if e.is_timeout() {
        "Download timed out"
    } else if e.is_connect() {
        "Connection failed"
    } else if e.is_body() || e.is_decode() {
        "Interrupted response"
    } else {
        "Request failed"
    }
    .into()
}

pub fn stream(s: &Session, id: &str) -> reqwest::RequestBuilder {
    s.request("stream").query(&[("format", "mp3"), ("id", id)])
}

#[tauri::command]
pub async fn prefetch_audio(
    state: tauri::State<'_, Server>,
    id: String,
    media: String,
) -> Result<bool, String> {
    let Some(session) = state.current.lock().unwrap().clone() else {
        return Ok(false);
    };
    if media != format!("http://127.0.0.1:{}/{}", state.port, session.key)
        || !session.versions.lock().unwrap().contains_key(&id)
    {
        return Ok(false);
    }
    let Some(target) = Target::new(&state, &session, &id) else {
        return Ok(false);
    };
    Ok(target.fetch(stream(&session, &id), true).await)
}

#[tauri::command]
pub fn playback_event(state: tauri::State<Server>, reason: String, seconds: u64, attempt: u8) {
    let reason = match reason.as_str() {
        "pause" => "Unexpected pause",
        "stall" => "Buffer stalled",
        "network" => "Player network error",
        "decode" => "Audio decode failed",
        "source" => "Unsupported or unavailable source",
        "abort" => "Playback aborted",
        "resumed" => "Playback resumed",
        "failed" => "Retries exhausted",
        _ => "Player error",
    };
    state.cache.lock().unwrap().record(format!(
        "{reason} at {}:{:02} · attempt {attempt}",
        seconds / 60,
        seconds % 60
    ));
}
#[cfg(test)]
mod tests {
    use super::*;
    fn fixture() -> (Cache, Vec<u8>) {
        let mut cache = Cache::open(std::env::temp_dir().join(Uuid::new_v4().to_string()));
        cache.limit = 4096;
        let mut data = vec![0; 2048];
        data[..3].copy_from_slice(b"ID3");
        (cache, data)
    }
    #[test]
    fn limit_lru_clear_and_late_writers() {
        let (mut cache, data) = fixture();
        let dir = cache.dir.clone();
        for name in ["a", "b"] {
            cache
                .save(dir.join(format!("{name}.mp3")), 0, &data)
                .unwrap();
        }
        fs::File::options()
            .write(true)
            .open(dir.join("b.mp3"))
            .unwrap()
            .set_modified(SystemTime::now() - Duration::from_secs(50))
            .unwrap();
        cache.save(dir.join("c.mp3"), 0, &data).unwrap();
        assert!(!dir.join("b.mp3").exists());
        assert_eq!(cache.prune(4096).unwrap(), (4096, 2));
        cache.settings(Some(0), false).unwrap();
        assert_eq!(Cache::open(dir.clone()).limit, 0);
        cache.settings(Some(8), false).unwrap();
        cache.save(dir.join("late.mp3"), 0, &data).unwrap();
        cache
            .save(dir.join("error.mp3"), 1, &vec![0; 2048])
            .unwrap();
        assert_eq!(cache.prune(4096).unwrap(), (0, 0));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn full_download_replays_ranges_and_partial_downloads_are_ignored() {
        tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap()
            .block_on(async {
                let (mut cache, data) = fixture();
                cache.limit = 8192;
                let dir = cache.dir.clone();
                let cache = Arc::new(Mutex::new(cache));
                let target = |name: &str| Target {
                    cache: cache.clone(),
                    path: dir.join(name),
                    generation: 0,
                };
                use std::sync::atomic::{AtomicUsize, Ordering};
                let hits = Arc::new(AtomicUsize::new(0));
                let calls = hits.clone();
                let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
                let url = format!("http://{}", listener.local_addr().unwrap());
                let router = Router::new()
                    .route(
                        "/part",
                        get(|| async { (StatusCode::PARTIAL_CONTENT, vec![1u8; 2048]) }),
                    )
                    .route(
                        "/whole",
                        get(move || {
                            calls.fetch_add(1, Ordering::Relaxed);
                            let bytes = data.clone();
                            async move {
                                tokio::time::sleep(Duration::from_millis(80)).await;
                                bytes
                            }
                        }),
                    );
                let server =
                    tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
                let client = Client::new();
                let req = || client.get(format!("{url}/whole"));
                assert!(
                    !target("part.mp3")
                        .fetch(client.get(format!("{url}/part")), false)
                        .await
                );
                assert!(!dir.join("part.mp3").exists());
                let first = target("whole.mp3");
                assert!(
                    tokio::time::timeout(Duration::from_millis(15), first.fetch(req(), false))
                        .await
                        .is_err()
                );
                for _ in 0..100 {
                    if dir.join("whole.mp3").exists() {
                        break;
                    }
                    tokio::time::sleep(Duration::from_millis(10)).await;
                }
                assert!(dir.join("whole.mp3").exists());
                let other = target("other.mp3");
                let (a, b) = tokio::join!(other.fetch(req(), true), other.fetch(req(), false));
                assert!(a && b);
                assert_eq!(hits.load(Ordering::Relaxed), 2);
                server.abort();
                let mut headers = HeaderMap::new();
                headers.insert("range", "bytes=1-2".parse().unwrap());
                let res = target("whole.mp3").read(&headers).await.unwrap();
                assert_eq!(res.status(), 206);
                assert_eq!(
                    axum::body::to_bytes(res.into_body(), 4)
                        .await
                        .unwrap()
                        .as_ref(),
                    b"D3"
                );
                fs::remove_dir_all(dir).unwrap();
            });
    }
}
