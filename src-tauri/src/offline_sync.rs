use super::{audio_cache::Cache, storage, Server, Session};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::time::{SystemTime, UNIX_EPOCH};

const WEEK: u64 = 7 * 86400;

#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
struct State {
    scanned: u64,
    removed: u64,
    reclaimed: u64,
    missing: HashMap<String, u64>,
    previous: HashMap<String, Value>,
    details: HashSet<String>,
}

fn load(db: &Connection, profile: &str) -> rusqlite::Result<State> {
    use rusqlite::OptionalExtension;
    let raw: Option<String> = db
        .query_row(
            "SELECT body FROM offline_state WHERE profile=?1",
            [profile],
            |r| r.get(0),
        )
        .optional()?;
    Ok(raw
        .and_then(|v| serde_json::from_str(&v).ok())
        .unwrap_or_default())
}

fn save(db: &Connection, profile: &str, state: &State) -> rusqlite::Result<()> {
    db.execute(
        "INSERT OR REPLACE INTO offline_state(profile,body) VALUES(?1,?2)",
        params![profile, serde_json::to_string(state).unwrap()],
    )?;
    Ok(())
}

pub fn version(song: &Value) -> String {
    json!([
        song["size"],
        song["duration"],
        song["created"],
        song["modified"]
    ])
    .to_string()
}

fn name(s: &Session, song: &Value) -> String {
    super::audio_cache::version_key(s, song["id"].as_str().unwrap(), Some(&version(song)))
}

fn catalog(db: &Connection, profile: &str) -> rusqlite::Result<HashMap<String, Value>> {
    let mut stmt = db.prepare("SELECT id,metadata FROM songs WHERE profile=?1")?;
    let rows = stmt.query_map([profile], |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
    })?;
    let mut out = HashMap::new();
    for row in rows {
        let (id, raw) = row?;
        if let Ok(song) = serde_json::from_str::<Value>(&raw) {
            if song["id"].as_str() == Some(&id) {
                out.insert(id, song);
            }
        }
    }
    Ok(out)
}

// Called inside the same transaction as the complete, successful library snapshot.
pub fn scan(
    db: &Connection,
    profile: &str,
    s: &Session,
    cache: &mut Cache,
    songs: &[Value],
    active: Option<&str>,
) -> rusqlite::Result<()> {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    let remove = db
        .query_row(
            "SELECT body FROM documents WHERE profile=?1 AND name='offline:automatic'",
            [profile],
            |r| r.get::<_, String>(0),
        )
        .ok()
        .and_then(|v| serde_json::from_str::<Value>(&v).ok())
        .is_some_and(|v| v["removeDeleted"] == true);
    reconcile(db, profile, s, cache, songs, active, now, remove)
}

fn reconcile(
    db: &Connection,
    profile: &str,
    s: &Session,
    cache: &mut Cache,
    songs: &[Value],
    active: Option<&str>,
    now: u64,
    remove: bool,
) -> rusqlite::Result<()> {
    if songs.is_empty() {
        return Ok(());
    }
    let mut state = load(db, profile)?;
    let mut old = catalog(db, profile)?;
    state.scanned = now;
    if !remove {
        state.missing.clear();
    }
    for song in songs {
        let id = song["id"].as_str().unwrap();
        state.missing.remove(id);
        if let Some(before) = old.remove(id) {
            if before != *song {
                let prior = name(s, &before);
                if cache.protected(&prior) || state.previous.contains_key(id) {
                    state.details.insert(id.to_string());
                }
                if version(&before) != version(song) && cache.protected(&prior) {
                    state.previous.entry(id.to_string()).or_insert(before);
                }
                if state
                    .previous
                    .get(id)
                    .is_some_and(|prev| version(prev) == version(song))
                {
                    state.previous.remove(id);
                }
            }
        }
    }
    if remove {
        for (id, song) in old {
            let since = *state.missing.entry(id.clone()).or_insert(now);
            if now.saturating_sub(since) < WEEK || active == Some(id.as_str()) {
                continue;
            }
            let mut files = vec![name(s, &song)];
            if let Some(prev) = state.previous.get(&id) {
                files.push(name(s, prev));
            }
            let mut done = true;
            for file in files {
                match cache.retire(&file) {
                    Ok(size) => state.reclaimed += size,
                    Err(_) => done = false,
                }
            }
            if !done {
                continue;
            }
            db.execute(
                "DELETE FROM songs WHERE profile=?1 AND id=?2",
                params![profile, id],
            )?;
            state.missing.remove(&id);
            state.previous.remove(&id);
            state.details.remove(&id);
            state.removed += 1;
        }
    }
    save(db, profile, &state)
}

pub fn fallback(
    db: &Connection,
    profile: &str,
    s: &Session,
    cache: &Cache,
    songs: &mut [Value],
) -> rusqlite::Result<()> {
    let state = load(db, profile)?;
    for song in songs {
        if let Some(prev) = state.previous.get(song["id"].as_str().unwrap()) {
            if !cache.protected(&name(s, song)) && cache.protected(&name(s, prev)) {
                *song = prev.clone();
            }
        }
    }
    Ok(())
}

fn report(
    db: &Connection,
    profile: &str,
    s: &Session,
    cache: &mut Cache,
    active: Option<&str>,
    completed: &[String],
    stamp: Option<u64>,
    reset: bool,
) -> rusqlite::Result<Value> {
    let mut state = load(db, profile)?;
    let songs = catalog(db, profile)?;
    if reset {
        state.missing.clear();
    }
    if stamp == Some(state.scanned) {
        for id in completed {
            state.details.remove(id);
        }
    }
    let mut deferred = false;
    let mut downloaded = 0;
    let mut updates = Vec::new();
    for (id, song) in &songs {
        let current = name(s, song);
        let protected = cache.protected(&current);
        if protected {
            downloaded += 1;
        }
        if let Some(prev) = state.previous.get(id) {
            let prior = name(s, prev);
            if !cache.protected(&prior) || current == prior {
                state.previous.remove(id);
            } else if protected {
                if active == Some(id.as_str()) {
                    deferred = true;
                } else {
                    if let Ok(size) = cache.retire(&prior) {
                        state.reclaimed += size;
                        state.previous.remove(id);
                    }
                }
            } else {
                downloaded += 1;
                updates.push(id.clone());
            }
        }
        if !protected && !state.previous.contains_key(id) {
            state.details.remove(id);
        }
    }
    save(db, profile, &state)?;
    Ok(
        json!({"deferred":deferred,"scanned":state.scanned,"downloaded":downloaded,"updates":updates,"details":state.details,
        "waiting":state.missing.len(),"removed":state.removed,"reclaimed":state.reclaimed}),
    )
}

#[tauri::command]
pub async fn offline_status(
    app: tauri::AppHandle,
    state: tauri::State<'_, Server>,
    media: String,
    active: Option<String>,
    completed: Vec<String>,
    stamp: Option<u64>,
    reset: bool,
) -> Result<Value, String> {
    let s = state
        .current
        .lock()
        .unwrap()
        .clone()
        .ok_or("Sign in first.")?;
    if media != format!("http://127.0.0.1:{}/{}", state.port, s.key) {
        return Err("Session changed".into());
    }
    let cache = state.cache.clone();
    let profile = format!("{}:", json!([s.login.url, s.login.user]));
    tokio::task::spawn_blocking(move || {
        storage::access(&app, |db| {
            report(
                db,
                &profile,
                &s,
                &mut cache.lock().unwrap(),
                active.as_deref(),
                &completed,
                stamp,
                reset,
            )
        })
    })
    .await
    .map_err(|_| "Offline status unavailable")?
}

#[cfg(test)]
mod tests {
    use super::*;
    const P: &str = "listener";
    fn setup() -> (Connection, Session, Cache, Value) {
        let db = Connection::open_in_memory().unwrap();
        storage::setup(&db).unwrap();
        let s = Session {
            login: crate::Login {
                user: "user".into(),
                url: "test".into(),
                secret: String::new(),
                api_key: false,
            },
            client: reqwest::Client::new(),
            base: reqwest::Url::parse("http://127.0.0.1:1/").unwrap(),
            offline: false.into(),
            key: "test".into(),
            versions: Default::default(),
        };
        let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        std::fs::create_dir_all(&dir).unwrap();
        let mut cache = Cache::open(dir);
        let song = json!({"id":"one","title":"original","size":41,"duration":99});
        put(&db, &song);
        pin(&mut cache, &s, &song);
        (db, s, cache, song)
    }
    fn put(db: &Connection, song: &Value) {
        db.execute(
            "INSERT OR REPLACE INTO songs VALUES(?1,?2,?3)",
            params![P, song["id"].as_str().unwrap(), song.to_string()],
        )
        .unwrap();
    }
    fn pin(cache: &mut Cache, s: &Session, song: &Value) {
        let path = cache.dir.join(name(s, song));
        std::fs::write(&path, vec![1u8; 2048]).unwrap();
        cache.pin(&path).unwrap();
    }
    #[test]
    fn deletion_requires_opt_in_and_two_successful_scans_a_week_apart() {
        let (db, s, mut cache, song) = setup();
        db.execute(
            "INSERT INTO documents VALUES(?1,'lyrics:one','my edit')",
            [P],
        )
        .unwrap();
        db.execute(
            "INSERT INTO play_history VALUES(?1,'listen','one',1,1000,4000,'paused',1)",
            [P],
        )
        .unwrap();
        let other = [json!({"id":"two"})];
        reconcile(&db, P, &s, &mut cache, &other, None, 1, false).unwrap();
        assert!(load(&db, P).unwrap().missing.is_empty());
        reconcile(&db, P, &s, &mut cache, &other, None, 100, true).unwrap();
        reconcile(&db, P, &s, &mut cache, &other, None, 99 + WEEK, true).unwrap();
        assert!(cache.protected(&name(&s, &song)));
        reconcile(&db, P, &s, &mut cache, &[], None, 100 + WEEK, true).unwrap();
        assert!(cache.protected(&name(&s, &song)));
        reconcile(
            &db,
            P,
            &s,
            &mut cache,
            &other,
            Some("one"),
            100 + WEEK,
            true,
        )
        .unwrap();
        assert!(cache.protected(&name(&s, &song)));
        reconcile(&db, P, &s, &mut cache, &other, None, 101 + WEEK, true).unwrap();
        assert!(!cache.protected(&name(&s, &song)));
        assert!(catalog(&db, P).unwrap().is_empty());
        let status = load(&db, P).unwrap();
        assert_eq!((status.removed, status.reclaimed), (1, 2048));
        for table in ["documents", "play_history"] {
            assert_eq!(
                db.query_row(&format!("SELECT count(*) FROM {table}"), [], |r| r
                    .get::<_, usize>(0))
                    .unwrap(),
                1
            );
        }
        std::fs::remove_dir_all(cache.dir).unwrap();
    }
    #[test]
    fn return_or_disabling_cleanup_resets_grace() {
        let (db, s, mut cache, song) = setup();
        let other = [json!({"id":"two"})];
        reconcile(&db, P, &s, &mut cache, &other, None, 100, true).unwrap();
        reconcile(
            &db,
            P,
            &s,
            &mut cache,
            std::slice::from_ref(&song),
            None,
            200,
            true,
        )
        .unwrap();
        assert!(load(&db, P).unwrap().missing.is_empty());
        reconcile(&db, P, &s, &mut cache, &other, None, 300, true).unwrap();
        reconcile(&db, P, &s, &mut cache, &other, None, WEEK + 500, false).unwrap();
        reconcile(&db, P, &s, &mut cache, &other, None, WEEK + 600, true).unwrap();
        assert_eq!(load(&db, P).unwrap().missing["one"], WEEK + 600);
        assert!(cache.protected(&name(&s, &song)));
        std::fs::remove_dir_all(cache.dir).unwrap();
    }
    #[test]
    fn metadata_is_independent_and_audio_swap_waits_for_protected_replacement() {
        let (db, s, mut cache, song) = setup();
        let mut changed = song.clone();
        changed["title"] = json!("new title");
        reconcile(&db, P, &s, &mut cache, &[changed.clone()], None, 1, false).unwrap();
        let status = load(&db, P).unwrap();
        assert!(status.details.contains("one") && status.previous.is_empty());
        put(&db, &changed);
        changed["size"] = json!(81);
        reconcile(&db, P, &s, &mut cache, &[changed.clone()], None, 2, false).unwrap();
        put(&db, &changed);
        let mut offline = vec![changed.clone()];
        fallback(&db, P, &s, &cache, &mut offline).unwrap();
        assert_eq!(offline[0]["size"], 41);
        let pending = report(&db, P, &s, &mut cache, None, &[], None, false).unwrap();
        assert_eq!(pending["updates"], json!(["one"]));
        pin(&mut cache, &s, &changed);
        report(&db, P, &s, &mut cache, Some("one"), &[], None, false).unwrap();
        assert!(cache.protected(&name(&s, &song)));
        let done = report(
            &db,
            P,
            &s,
            &mut cache,
            None,
            &["one".into()],
            Some(2),
            false,
        )
        .unwrap();
        assert_eq!(done["reclaimed"], 2048);
        assert_eq!(done["details"], json!([]));
        assert!(!cache.protected(&name(&s, &song)));
        assert!(cache.protected(&name(&s, &changed)));
        std::fs::remove_dir_all(cache.dir).unwrap();
    }
}
