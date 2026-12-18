use super::*;
use axum::http::Request;
use sha2::{Digest, Sha256};
use std::{fs, io, path::PathBuf, time::SystemTime};
use tower_http::services::ServeFile;

const GB: u64 = 1_000_000_000;
const MAX_TRACK: usize = 64 * 1024 * 1024;
static WRITERS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(2);
#[derive(Default)]
pub struct Cache {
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
            generation: 0,
        }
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
        Ok(json!({"bytes":bytes,"count":count,"limit":self.limit/GB}))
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
    pub fn stream(self, res: reqwest::Response) -> Body {
        let length = res.content_length();
        let whole = res.status() == StatusCode::OK
            || length.is_some_and(|n| {
                n > 0
                    && res
                        .headers()
                        .get("content-range")
                        .and_then(|h| h.to_str().ok())
                        == Some(format!("bytes 0-{}/{n}", n - 1).as_str())
            });
        if !whole || length.is_some_and(|n| n > MAX_TRACK as u64) {
            return Body::from_stream(res.bytes_stream());
        }
        let Ok(permit) = WRITERS.try_acquire() else {
            return Body::from_stream(res.bytes_stream());
        };
        // Pass each chunk through immediately. Aborted requests drop the buffer.
        let capture = Some((self, Vec::new(), permit));
        Body::from_stream(futures_util::stream::unfold(
            (res, capture),
            move |(mut res, mut capture)| async move {
                let item = res.chunk().await;
                if let Ok(Some(chunk)) = &item {
                    if let Some((_, data, _)) = &mut capture {
                        if data.len() + chunk.len() > MAX_TRACK {
                            capture = None;
                        } else {
                            data.extend_from_slice(chunk);
                        }
                    }
                }
                if let Some((target, data, permit)) = capture.take() {
                    if matches!(item, Ok(None)) || length == Some(data.len() as u64) {
                        if length.is_none_or(|n| n == data.len() as u64) {
                            tokio::task::spawn_blocking(move || {
                                let _permit = permit;
                                let _ = target.cache.lock().unwrap().save(
                                    target.path,
                                    target.generation,
                                    &data,
                                );
                            });
                        }
                    } else {
                        capture = Some((target, data, permit));
                    }
                }
                item.transpose().map(|chunk| (chunk, (res, capture)))
            },
        ))
    }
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
                let (cache, data) = fixture();
                let dir = cache.dir.clone();
                let cache = Arc::new(Mutex::new(cache));
                let target = |name: &str| Target {
                    cache: cache.clone(),
                    path: dir.join(name),
                    generation: 0,
                };
                for (status, name) in [(206, "part.mp3"), (200, "whole.mp3")] {
                    let res = reqwest::Response::from(
                        axum::http::Response::builder()
                            .status(status)
                            .header("content-length", 2048)
                            .header("content-range", "bytes 30-2077/3000")
                            .body(data.clone())
                            .unwrap(),
                    );
                    let body = target(name).stream(res);
                    assert_eq!(
                        axum::body::to_bytes(body, 4096).await.unwrap().as_ref(),
                        data.as_slice()
                    );
                }
                for _ in 0..100 {
                    if dir.join("whole.mp3").exists() {
                        break;
                    }
                    tokio::time::sleep(Duration::from_millis(10)).await;
                }
                assert!(!dir.join("part.mp3").exists());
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
