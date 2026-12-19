use rusqlite::{params, Connection};
use serde_json::{json, Value};
use std::{collections::HashMap, sync::Mutex};
use tauri::Manager;

#[derive(Default)]
pub struct Store(Mutex<Option<Connection>>);

pub(super) fn setup(db: &Connection) -> rusqlite::Result<()> {
    db.execute_batch("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;
    CREATE TABLE IF NOT EXISTS offline_state(profile TEXT PRIMARY KEY, body TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS songs(profile TEXT, id TEXT, metadata TEXT NOT NULL, PRIMARY KEY(profile,id));
    CREATE TABLE IF NOT EXISTS documents(profile TEXT, name TEXT, body TEXT NOT NULL, PRIMARY KEY(profile,name));
    CREATE TABLE IF NOT EXISTS play_history(
      profile TEXT, event TEXT, song TEXT NOT NULL, started INTEGER NOT NULL,
      listened_ms INTEGER NOT NULL, duration_ms INTEGER NOT NULL,
      outcome TEXT NOT NULL, qualified INTEGER NOT NULL, PRIMARY KEY(profile,event));
    CREATE INDEX IF NOT EXISTS history_by_song ON play_history(profile,song,started);")
}

pub(super) fn access<T>(
    app: &tauri::AppHandle,
    task: impl FnOnce(&mut Connection) -> rusqlite::Result<T>,
) -> Result<T, String> {
    let store = app.state::<Store>();
    let mut guard = store.0.lock().map_err(|_| "Storage unavailable")?;
    if guard.is_none() {
        let dir = app
            .path()
            .app_local_data_dir()
            .map_err(|_| "Missing data folder")?;
        std::fs::create_dir_all(&dir).map_err(|_| "Cannot create data folder")?;
        let db =
            Connection::open(dir.join("oto.sqlite3")).map_err(|_| "Cannot open local database")?;
        setup(&db).map_err(|_| "Cannot prepare local database")?;
        *guard = Some(db);
    }
    task(guard.as_mut().unwrap()).map_err(|_| "Could not update local database".into())
}

pub fn local_songs(app: &tauri::AppHandle, profile: &str, s:&super::Session, state:&super::Server) -> Result<Vec<Value>, String> {
    access(app, |db| {
        let mut stmt = db.prepare("SELECT metadata FROM songs WHERE profile=?1 ORDER BY rowid")?;
        let rows = stmt.query_map([profile], |row| row.get::<_, String>(0))?;
        let mut songs = Vec::new();
        for row in rows {
            if let Ok(song) = serde_json::from_str::<Value>(&row?) {
                if song["id"].is_string() {
                    songs.push(song);
                }
            }
        }
        super::offline_sync::fallback(db,profile,s,&state.cache.lock().unwrap(),&mut songs)?;
        Ok(songs)
    })
}

pub fn cache(app: &tauri::AppHandle, profile: &str, songs: &[Value],s:&super::Session,state:&super::Server,active:Option<&str>) -> Result<(), String> {
    access(app, |db| {
        let tx = db.transaction()?;
        super::offline_sync::scan(&tx,profile,s,&mut state.cache.lock().unwrap(),songs,active)?;
        {
            let mut stmt=tx.prepare("INSERT INTO songs VALUES(?1,?2,?3) ON CONFLICT(profile,id) DO UPDATE SET metadata=excluded.metadata WHERE metadata!=excluded.metadata")?;
            for song in songs {
                stmt.execute(params![profile, song["id"].as_str(), song.to_string()])?;
            }
        }
        tx.commit()
    })
}

fn read(
    db: &mut Connection,
    profile: &str,
    legacy: HashMap<String, String>,
) -> rusqlite::Result<Value> {
    let tx = db.transaction()?;
    tx.execute(
        "UPDATE play_history SET outcome='interrupted' WHERE profile=?1 AND outcome='playing'",
        [profile],
    )?;
    for (name, body) in legacy {
        tx.execute(
            "INSERT OR IGNORE INTO documents VALUES(?1,?2,?3)",
            params![profile, name, body],
        )?;
    }
    tx.commit()?;
    let mut documents = HashMap::<String, String>::new();
    let mut recent = HashMap::<String, i64>::new();
    let mut statement = db.prepare("SELECT name,body FROM documents WHERE profile=?1")?;
    let mut rows = statement.query([profile])?;
    while let Some(row) = rows.next()? {
        documents.insert(row.get(0)?, row.get(1)?);
    }
    let mut statement = db.prepare(
        "SELECT song,MAX(started) FROM play_history WHERE profile=?1 AND qualified=1 GROUP BY song",
    )?;
    let mut rows = statement.query([profile])?;
    while let Some(row) = rows.next()? {
        recent.insert(row.get(0)?, row.get(1)?);
    }
    Ok(json!({"documents":documents,"recent":recent}))
}

#[tauri::command]
pub fn local_profile(
    app: tauri::AppHandle,
    profile: String,
    legacy: HashMap<String, String>,
) -> Result<Value, String> {
    access(&app, |db| read(db, &profile, legacy))
}

#[derive(serde::Deserialize)]
pub struct Listen {
    event: String,
    song: String,
    started: i64,
    listened: i64,
    duration: i64,
    outcome: String,
    qualified: bool,
}

fn write(
    db: &mut Connection,
    profile: &str,
    changes: HashMap<String, String>,
    listen: Option<Listen>,
) -> rusqlite::Result<()> {
    let tx = db.transaction()?;
    for (name, body) in changes {
        tx.execute(
            "INSERT OR REPLACE INTO documents VALUES(?1,?2,?3)",
            params![profile, name, body],
        )?;
    }
    if let Some(l) = listen {
        tx.execute("INSERT INTO play_history VALUES(?1,?2,?3,?4,?5,?6,?7,?8)
        ON CONFLICT(profile,event) DO UPDATE SET listened_ms=excluded.listened_ms,duration_ms=excluded.duration_ms,
        outcome=excluded.outcome,qualified=excluded.qualified",
        params![profile,l.event,l.song,l.started,l.listened,l.duration,l.outcome,l.qualified])?;
    }
    tx.commit()
}

#[tauri::command]
pub fn save_local(
    app: tauri::AppHandle,
    profile: String,
    changes: HashMap<String, String>,
    listen: Option<Listen>,
) -> Result<(), String> {
    access(&app, |db| write(db, &profile, changes, listen))
}

fn history(db: &Connection, profile: &str) -> rusqlite::Result<Vec<(String, i64, i64, bool)>> {
    let mut stmt = db.prepare("SELECT song, started, listened_ms, qualified FROM play_history WHERE profile=?1 AND listened_ms>0")?;
    let rows = stmt.query_map([profile], |row| {
        Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?))
    })?;
    rows.collect()
}

#[tauri::command]
pub async fn listening_history(
    app: tauri::AppHandle,
    profile: String,
) -> Result<Vec<(String, i64, i64, bool)>, String> {
    access(&app, |db| history(db, &profile))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn migration_is_idempotent_and_scoped() {
        let mut db = Connection::open_in_memory().unwrap();
        setup(&db).unwrap();
        let legacy = HashMap::from([("tags".into(), "old".into())]);
        assert_eq!(
            read(&mut db, "a", legacy.clone()).unwrap()["documents"]["tags"],
            "old"
        );
        for (ms, done) in [(1000, false), (32000, true)] {
            write(
                &mut db,
                "a",
                HashMap::from([("tags".into(), "new".into())]),
                Some(Listen {
                    event: "one".into(),
                    song: "x".into(),
                    started: 123,
                    listened: ms,
                    duration: 60000,
                    outcome: "completed".into(),
                    qualified: done,
                }),
            )
            .unwrap();
            let state = read(&mut db, "a", legacy.clone()).unwrap();
            assert_eq!(
                history(&db, "a").unwrap(),
                vec![("x".into(), 123, ms, done)]
            );
            assert!(history(&db, "b").unwrap().is_empty());
            assert_eq!(state["documents"]["tags"], "new");
            assert_eq!(state["recent"]["x"].as_i64(), done.then_some(123));
        }
        assert_eq!(
            db.query_row("SELECT count(*) FROM play_history", [], |r| r
                .get::<_, i64>(0))
                .unwrap(),
            1
        );
        assert_eq!(
            read(&mut db, "b", HashMap::new()).unwrap(),
            json!({"documents":{},"recent":{}})
        );
    }
}
