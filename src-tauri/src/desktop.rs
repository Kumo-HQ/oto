use tauri::{
    AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};

pub fn toggle(app: &AppHandle, part: &str) {
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.eval(format!(
            "window.dispatchEvent(new CustomEvent('oto-desktop',{{detail:'{part}'}}))"
        ));
    }
}

#[tauri::command]
pub fn desktop_monitors(window: WebviewWindow) -> tauri::Result<Vec<serde_json::Value>> {
    let current = window.current_monitor()?.or(window.primary_monitor()?);
    Ok(window
        .available_monitors()?
        .iter()
        .enumerate()
        .map(|(i, m)| {
            let a = m.work_area();
            let scale = m.scale_factor();
            serde_json::json!({"id":m.name().map(|n|n.to_string()).unwrap_or_else(||i.to_string()),
 "current":current.as_ref().map(|c|c.position())==Some(m.position()),
 "width":(a.size.width as f64/scale).floor(),"height":(a.size.height as f64/scale).floor(),
 "resolution":format!("{} × {}",m.size().width,m.size().height)})
        })
        .collect())
}
#[derive(serde::Deserialize)]
pub struct Placement {
    monitor: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

#[tauri::command]
pub async fn desktop_window(
    app: AppHandle,
    window: WebviewWindow,
    view: String,
    enabled: bool,
    editing: bool,
    rect: Option<Placement>,
    moving: bool,
) -> Result<(), String> {
    if window.label() != "main" || !matches!(view.as_str(), "mini" | "lyrics" | "wave") {
        return Err("Invalid desktop view".into());
    }
    configure(&app, &window, &view, enabled, editing, rect, moving).map_err(|e| e.to_string())
}
fn configure(
    app: &AppHandle,
    main: &WebviewWindow,
    label: &str,
    enabled: bool,
    editing: bool,
    rect: Option<Placement>,
    moving: bool,
) -> tauri::Result<()> {
    let existing = app.get_webview_window(label);
    if moving && existing.is_none() {
        return Ok(());
    }
    if !enabled {
        if let Some(w) = existing {
            w.destroy()?;
        }
        return Ok(());
    }
    let mini = label == "mini";
    let w = match existing {
        Some(w) if mini => return w.show(),
        Some(w) => w,
        None => WebviewWindowBuilder::new(app, label, WebviewUrl::App("index.html".into()))
            .title(if mini { "Oto Mini" } else { "Oto Overlay" })
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .inner_size(
                if mini { 368. } else { 720. },
                if mini { 248. } else { 154. },
            )
            .resizable(false)
            .maximizable(false)
            .minimizable(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .visible(false)
            .focused(false)
            .focusable(mini)
            .disable_drag_drop_handler()
            .build()?,
    };
    if !mini && !moving {
        w.set_ignore_cursor_events(!editing)?;
    }
    let monitors = main.available_monitors()?;
    let chosen = rect.as_ref().and_then(|r| {
        monitors
            .iter()
            .enumerate()
            .find(|(i, m)| {
                m.name()
                    .map(|n| n.to_string())
                    .unwrap_or_else(|| i.to_string())
                    == r.monitor
            })
            .map(|(_, m)| m.clone())
    });
    if let Some(m) = chosen
        .or(main.current_monitor()?)
        .or(main.primary_monitor()?)
    {
        let area = m.work_area();
        let px = |v: f64| (v * m.scale_factor()).round() as i32;
        let (aw, ah) = (area.size.width as i32, area.size.height as i32);
        let (x, y, width, height) = if let Some(r) = rect {
            (px(r.x), px(r.y), px(r.width), px(r.height))
        } else {
            (aw - px(392.), px(24.), px(368.), px(248.))
        };
        let width = width.clamp(1, aw);
        let height = height.clamp(1, ah);
        let pos = PhysicalPosition::new(
            area.position.x + x.clamp(0, aw - width),
            area.position.y + y.clamp(0, ah - height),
        );
        let size = PhysicalSize::new(width as u32, height as u32);
        if w.outer_position()? != pos {
            w.set_position(pos)?;
        }
        if !moving || w.outer_size()? != size {
            w.set_size(size)?;
        }
    }
    if moving {
        Ok(())
    } else {
        w.show()
    }
}

#[tauri::command]
pub async fn mini_action(window: WebviewWindow, action: String) -> Result<(), String> {
    if window.label() != "mini" {
        return Err("Invalid view".into());
    }
    match action.as_str() {
        "drag" => window.start_dragging().map_err(|e| e.to_string())?,
        "open" => super::show(window.app_handle()),
        "close" => toggle(window.app_handle(), "mini"),
        _ => return Err("Invalid action".into()),
    }
    Ok(())
}

#[tauri::command]
pub fn mini_height(window: WebviewWindow, height: u32) -> tauri::Result<()> {
    if window.label() != "mini" {
        return Ok(());
    }
    let size = window.outer_size()?;
    let h = (height.clamp(60, 360) as f64 * window.scale_factor()?).round() as u32;
    if h != size.height {
        if let Some(m) = window.current_monitor()? {
            let area = m.work_area();
            let pos = window.outer_position()?;
            let bottom = area.position.y + area.size.height as i32;
            let y = pos.y.min(bottom - h as i32).max(area.position.y);
            if y != pos.y {
                window.set_position(PhysicalPosition::new(pos.x, y))?;
            }
        }
        window.set_size(PhysicalSize::new(size.width, h))?;
    }
    Ok(())
}
