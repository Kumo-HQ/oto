use tauri::{
    AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};

// Fullscreen is temporary. Leave tray preferences and overlay placements intact.
static LYRICS_FULLSCREEN: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

pub fn refresh_layers(app: &AppHandle, restore: bool) {
    sync_layers(app, restore, None);
}

fn suppress_layer(label: &str, fullscreen: bool, same: bool, focused: bool) -> bool {
    fullscreen && same && (label != "island" || focused)
}

pub fn sync_layers(app: &AppHandle, restore: bool, focus_change: Option<bool>) {
    use std::sync::atomic::Ordering;
    let fullscreen = !restore && LYRICS_FULLSCREEN.load(Ordering::Relaxed);
    if focus_change.is_none() && !restore && !fullscreen {
        return;
    }
    let Some(main) = app.get_webview_window("main") else {
        return;
    };
    let screen = main.current_monitor().ok().flatten();
    let hide = fullscreen && !main.is_minimized().unwrap_or(false);
    for label in ["lyrics", "wave", "mini", "island"] {
        if focus_change.is_some() && label != "island" {
            continue;
        }
        let Some(layer) = app.get_webview_window(label) else {
            continue;
        };
        let same = screen
            .as_ref()
            .zip(layer.current_monitor().ok().flatten().as_ref())
            .is_some_and(|(a, b)| a.position() == b.position());
        let focused =
            label != "island" || focus_change.unwrap_or_else(|| main.is_focused().unwrap_or(false));
        let suppressed = suppress_layer(label, hide, same, focused);
        #[cfg(target_os = "macos")]
        if label == "island" {
            let _ = layer.run_on_main_thread(move || set_panel_visible(!suppressed));
            continue;
        }
        if suppressed {
            let _ = layer.hide();
            continue;
        }
        if !layer.is_visible().unwrap_or(true) {
            let _ = layer.show();
        }
    }
}

pub fn leave_fullscreen(app: &AppHandle) {
    if LYRICS_FULLSCREEN.swap(false, std::sync::atomic::Ordering::Relaxed) {
        if let Some(main) = app.get_webview_window("main") {
            let _ = main.set_fullscreen(false);
            let _ = main.eval("window.dispatchEvent(new Event('oto-leave-fullscreen'))");
        }
        refresh_layers(app, true);
    }
}

#[tauri::command]
pub async fn lyrics_fullscreen(window: WebviewWindow, enabled: bool) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Invalid window".into());
    }
    // Tauri enters borderless fullscreen on the window's current display.
    window.set_fullscreen(enabled).map_err(|e| e.to_string())?;
    LYRICS_FULLSCREEN.store(enabled, std::sync::atomic::Ordering::Relaxed);
    refresh_layers(window.app_handle(), !enabled);
    Ok(())
}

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
    let island = cfg!(target_os = "macos") && view == "island";
    if window.label() != "main" || !(island || matches!(view.as_str(), "mini" | "lyrics" | "wave"))
    {
        return Err("Invalid desktop view".into());
    }
    configure(&app, &window, &view, enabled, editing, rect, moving).map_err(|e| e.to_string())?;
    if enabled && !moving {
        refresh_layers(&app, false);
    }
    Ok(())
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
            #[cfg(target_os = "macos")]
            if label == "island" {
                let layer = w.clone();
                return w.run_on_main_thread(move || {
                    if let Ok(ptr) = layer.ns_window() {
                        // SAFETY: the host is still live on AppKit's main thread.
                        if let Some(host) =
                            unsafe { ptr.cast::<objc2_app_kit::NSWindow>().as_ref() }
                        {
                            detach_island(host);
                        }
                    }
                    let _ = layer.destroy();
                });
            }
            w.destroy()?;
        }
        return Ok(());
    }
    let mini = label == "mini";
    let island = label == "island";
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
        w.set_ignore_cursor_events(island || !editing)?;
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
        let (x, y, width, height) = if island {
            let width = px(620.).min(aw);
            ((aw - width) / 2, px(4.), width, px(72.))
        } else if let Some(r) = rect {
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
    if !moving {
        #[cfg(target_os = "macos")]
        if island {
            return present_island(&w);
        }
        w.show()?;
    }
    Ok(())
}

#[cfg(target_os = "macos")]
fn present_island(w: &WebviewWindow) -> tauri::Result<()> {
    let layer = w.clone();
    w.run_on_main_thread(move || {
        let Ok(ptr) = layer.ns_window() else { return };
        // SAFETY: Tauri supplies the NSWindow for this live layer on AppKit's main thread.
        if let Some(native) = unsafe { ptr.cast::<objc2_app_kit::NSWindow>().as_ref() } {
            configure_island(native);
        }
    })
}

#[cfg(target_os = "macos")]
thread_local! {
    // Only accessed on AppKit's main thread. The hidden Tauri window owns
    // the webview lifecycle, while the panel hosts its view during playback.
    static ISLAND_PANEL: std::cell::RefCell<Option<objc2::rc::Retained<objc2_app_kit::NSPanel>>> =
        const { std::cell::RefCell::new(None) };
}

#[cfg(target_os = "macos")]
fn set_panel_visible(visible: bool) {
    if let Some(panel) = ISLAND_PANEL.with_borrow(Clone::clone) {
        if visible {
            panel.orderFrontRegardless();
        } else {
            panel.orderOut(None);
        }
    }
}

#[cfg(target_os = "macos")]
fn detach_island(host: &objc2_app_kit::NSWindow) {
    if let Some(panel) = ISLAND_PANEL.take() {
        panel.orderOut(None);
        let content = panel.contentView();
        panel.setContentView(None);
        host.setContentView(content.as_deref());
    }
}

#[cfg(target_os = "macos")]
fn configure_island(host: &objc2_app_kit::NSWindow) {
    use objc2::MainThreadOnly;
    use objc2_app_kit::{NSBackingStoreType, NSColor, NSPanel, NSWindowStyleMask};
    island_frame(host);
    if let Some(panel) = ISLAND_PANEL.with_borrow(Clone::clone) {
        panel.setFrame_display(host.frame(), true);
        panel.orderFrontRegardless();
        return;
    }
    let Some(content) = host.contentView() else {
        return;
    };
    // NonactivatingPanel must be set at creation for foreign fullscreen Spaces.
    let panel = NSPanel::initWithContentRect_styleMask_backing_defer(
        NSPanel::alloc(host.mtm()),
        host.frame(),
        NSWindowStyleMask::Borderless | NSWindowStyleMask::NonactivatingPanel,
        NSBackingStoreType::Buffered,
        false,
    );
    // SAFETY: the retained panel is released by detach_island, never by AppKit.
    unsafe { panel.setReleasedWhenClosed(false) };
    panel.setFloatingPanel(true);
    panel.setBecomesKeyOnlyIfNeeded(true);
    panel.setIgnoresMouseEvents(true);
    panel.setOpaque(false);
    panel.setHasShadow(false);
    panel.setBackgroundColor(Some(&NSColor::clearColor()));
    host.setContentView(None);
    panel.setContentView(Some(&content));
    configure_panel(&panel);
    ISLAND_PANEL.set(Some(panel));
}

#[cfg(target_os = "macos")]
fn configure_panel(window: &objc2_app_kit::NSWindow) {
    use objc2_app_kit::{NSStatusWindowLevel, NSWindowCollectionBehavior as Behavior};
    let mut behavior = Behavior::CanJoinAllSpaces
        | Behavior::FullScreenAuxiliary
        | Behavior::Stationary
        | Behavior::IgnoresCycle;
    if objc2::available!(macos = 13.0) {
        behavior |= Behavior::CanJoinAllApplications;
    }
    window.setCollectionBehavior(behavior);
    window.setHidesOnDeactivate(false);
    window.setCanHide(false);
    // Draw in the menu bar band, above its background but below pop-up menus.
    window.setLevel(NSStatusWindowLevel + 1);
    island_frame(window);
    // Show the overlay without activating Oto or taking keyboard focus.
    window.orderFrontRegardless();
}

#[cfg(target_os = "macos")]
fn island_frame(window: &objc2_app_kit::NSWindow) -> Option<(f64, bool)> {
    let screen = window.screen()?;
    let bounds = screen.frame();
    let left = screen.auxiliaryTopLeftArea();
    let right = screen.auxiliaryTopRightArea();
    let top = bounds.origin.y + bounds.size.height;
    let notch = screen.safeAreaInsets().top;
    let start = left.origin.x + left.size.width;
    let end = right.origin.x;
    let (center, gap, height) =
        if notch > 0.0 && end > start && left.size.width > 0.0 && right.size.width > 0.0 {
            ((start + end) / 2.0, end - start, notch)
        } else {
            let visible = screen.visibleFrame();
            (
                bounds.origin.x + bounds.size.width / 2.0,
                0.0,
                (top - visible.origin.y - visible.size.height).clamp(24.0, 38.0),
            )
        };
    let mut frame = window.frame();
    // Reserve a single uninterrupted lyric row below the camera.
    let row = if gap > 0.0 { 46.0 } else { 50.0 };
    frame.size.width = (gap + 320.0).max(480.0).min(bounds.size.width);
    frame.size.height = if gap > 0.0 { height + row } else { row };
    frame.origin.x = center - frame.size.width / 2.0;
    frame.origin.y = top - frame.size.height;
    if window.frame() != frame {
        window.setFrame_display(frame, true);
    }
    let pointer = window.mouseLocationOutsideOfEventStream();
    let near = (-12.0..=frame.size.width + 12.0).contains(&pointer.x)
        && (frame.size.height - height..=frame.size.height + 2.0).contains(&pointer.y);
    Some((gap, near))
}

#[tauri::command]
pub async fn island_state(window: WebviewWindow) -> Option<(f64, bool)> {
    if window.label() != "island" {
        return None;
    }
    #[cfg(target_os = "macos")]
    {
        let (send, receive) = tokio::sync::oneshot::channel();
        window
            .run_on_main_thread(move || {
                let panel = ISLAND_PANEL.with_borrow(Clone::clone);
                let _ = send.send(panel.as_deref().and_then(|p| island_frame(p)));
            })
            .ok()?;
        receive.await.ok().flatten()
    }
    #[cfg(not(target_os = "macos"))]
    None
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

#[test]
fn island_only_yields_to_focused_fullscreen_lyrics_on_its_display() {
    assert!(suppress_layer("island", true, true, true));
    assert!(!suppress_layer("island", true, true, false));
    assert!(!suppress_layer("island", true, false, true));
    assert!(!suppress_layer("island", false, true, true));
    assert!(suppress_layer("wave", true, true, false));
}
