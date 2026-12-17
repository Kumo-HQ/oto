use super::*;
use axum::{routing::post, Json};

#[derive(Default)]
pub struct Snapshot(Mutex<Value>);

#[derive(Default)]
pub struct Presets(Mutex<Vec<Value>>);

#[tauri::command]
pub fn publish_presets(state: tauri::State<Presets>, items: Vec<Value>) {
    *state.0.lock().unwrap() = items;
}

fn search(items: &[Value], query: &str) -> Vec<Value> {
    let q = query.trim().to_lowercase();
    items
        .iter()
        .filter(|item| {
            ["name", "keywords"].iter().any(|field| {
                item[*field]
                    .as_str()
                    .unwrap_or_default()
                    .to_lowercase()
                    .contains(&q)
            })
        })
        .cloned()
        .collect()
}

#[tauri::command]
pub fn publish_player(state: tauri::State<Snapshot>, mut player: Value) {
    let mut previous = state.0.lock().unwrap();
    if player.get("image").is_none()
        && player["artId"].is_string()
        && player["artId"] == previous["artId"]
    {
        player["image"] = previous["image"].take();
    }
    *previous = player;
}

// The controller secret is independent of the media relay and never sent to a browser.
pub fn routes(app: tauri::AppHandle, port: u16) -> Router {
    let token = Uuid::new_v4().simple().to_string();
    if let Ok(dir) = app.path().app_local_data_dir() {
        let _ = std::fs::create_dir_all(&dir);
        let _ = std::fs::write(
            dir.join("controller.json"),
            json!({"port":port,"token":token}).to_string(),
        );
    }
    Router::new().route(
        "/controller",
        post(
            move |headers: HeaderMap, Json(body): Json<Value>| async move {
                if headers.contains_key("origin")
                    || headers.get("x-oto-key").and_then(|h| h.to_str().ok())
                        != Some(token.as_str())
                {
                    return Err(StatusCode::FORBIDDEN);
                }
                match body["action"].as_str() {
                    Some("status") => (),
                    Some("presets") => {
                        let state = app.state::<Presets>();
                        let items = state.0.lock().unwrap();
                        return Ok(Json(json!({"presets": search(&items, body["query"].as_str().unwrap_or(""))})));
                    }
                    Some("playPreset") => {
                        let id = body["id"].as_str().ok_or(StatusCode::BAD_REQUEST)?;
                        let state = app.state::<Presets>();
                        let items = state.0.lock().unwrap();
                        let item = items.iter().find(|v| v["id"] == id).ok_or(StatusCode::NOT_FOUND)?;
                        if item["count"].as_u64().unwrap_or(0) == 0 { return Err(StatusCode::CONFLICT); }
                        app.state::<Transport>().0.lock().unwrap().push(format!("preset:{id}"));
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.eval("window.dispatchEvent(new Event('oto-control'))");
                        }
                        return Ok(Json(json!({"queued": id})));
                    }
                    Some(
                        action @ ("toggle" | "previous" | "next" | "mute" | "volume" | "seek"),
                    ) => {
                        let cmd = if action == "seek" {
                            let ms = body["value"].as_u64().ok_or(StatusCode::BAD_REQUEST)?;
                            let revision =
                                body["revision"].as_u64().ok_or(StatusCode::BAD_REQUEST)?;
                            let state = app.state::<Snapshot>();
                            let data = state.0.lock().unwrap();
                            if data["revision"].as_u64() != Some(revision)
                                || ms > data["duration"].as_u64().unwrap_or(0).saturating_mul(1000)
                            {
                                return Err(StatusCode::CONFLICT);
                            }
                            format!("seek:{revision}:{ms}")
                        } else if action == "volume" {
                            let level = body["value"]
                                .as_u64()
                                .filter(|v| *v <= 100)
                                .ok_or(StatusCode::BAD_REQUEST)?;
                            format!("volume:{level}")
                        } else {
                            action.to_string()
                        };
                        app.state::<Transport>().0.lock().unwrap().push(cmd);
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.eval("window.dispatchEvent(new Event('oto-control'))");
                        }
                    }
                    _ => return Err(StatusCode::BAD_REQUEST),
                }
                let mut data = app.state::<Snapshot>().0.lock().unwrap().clone();
                if data["artId"].is_string() && data["artId"] == body["artId"] {
                    data.as_object_mut().unwrap().remove("image");
                }
                Ok(Json(data))
            },
        ),
    )
}

#[test]
fn find_presets_by_name_or_mood() {
    let items = [
        json!({"name":"Night","keywords":"relaxing calm"}),
        json!({"name":"Day"}),
    ];
    assert_eq!(search(&items, "RELAX"), vec![items[0].clone()]);
    assert_eq!(search(&items, "day"), vec![items[1].clone()]);
    assert_eq!(search(&items, "").len(), 2);
}
