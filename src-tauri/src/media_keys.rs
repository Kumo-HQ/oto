#[cfg(windows)]
mod native {
    use crate::Transport;
    use std::sync::Mutex;
    use tauri::{Manager, WebviewWindow};
    use windows::{
        core::{factory, HSTRING},
        Foundation::TypedEventHandler,
        Media::{
            MediaPlaybackStatus, MediaPlaybackType, SystemMediaTransportControls as Controls,
            SystemMediaTransportControlsButton as Button,
            SystemMediaTransportControlsButtonPressedEventArgs as Args,
        },
        Win32::System::WinRT::ISystemMediaTransportControlsInterop,
    };

    #[derive(Default)]
    pub struct Session(Mutex<Option<Controls>>);

    fn attach(window: &WebviewWindow) -> Result<Controls, String> {
        let hwnd = window.hwnd().map_err(|e| e.to_string())?;
        let interop = factory::<Controls, ISystemMediaTransportControlsInterop>()
            .map_err(|e| e.to_string())?;
        // SAFETY: this HWND belongs to the live main Tauri window.
        let controls: Controls =
            unsafe { interop.GetForWindow(hwnd) }.map_err(|e| e.to_string())?;
        let app = window.app_handle().clone();
        let configure = || -> windows::core::Result<()> {
            controls.SetIsPlayEnabled(true)?;
            controls.SetIsPauseEnabled(true)?;
            controls.SetIsStopEnabled(true)?;
            controls.SetIsNextEnabled(true)?;
            controls.SetIsPreviousEnabled(true)?;
            controls.ButtonPressed(&TypedEventHandler::<Controls, Args>::new(move |_, args| {
                let action = match args.ok()?.Button()? {
                    Button::Play => "play",
                    Button::Pause => "pause",
                    Button::Stop => "stop",
                    Button::Next => "next",
                    Button::Previous => "previous",
                    _ => return Ok(()),
                };
                if let Some(w) = app.get_webview_window("main") {
                    app.state::<Transport>()
                        .0
                        .lock()
                        .unwrap()
                        .push(action.into());
                    let _ = w.eval("window.dispatchEvent(new Event('oto-control'))");
                }
                Ok(())
            }))?;
            controls.SetIsEnabled(true)
        };
        configure().map_err(|e| e.to_string())?;
        Ok(controls)
    }

    pub fn update(
        window: WebviewWindow,
        title: String,
        artist: String,
        album: String,
        playing: bool,
    ) -> Result<(), String> {
        let state = window.state::<Session>();
        let mut guard = state.0.lock().unwrap();
        if guard.is_none() {
            *guard = Some(attach(&window)?);
        }
        let controls = guard.as_ref().unwrap();
        controls
            .SetPlaybackStatus(if playing {
                MediaPlaybackStatus::Playing
            } else {
                MediaPlaybackStatus::Paused
            })
            .map_err(|e| e.to_string())?;
        // A metadata error should not disable transport controls.
        if let Ok(display) = controls.DisplayUpdater() {
            let _ = display.SetType(MediaPlaybackType::Music);
            if let Ok(props) = display.MusicProperties() {
                let _ = props.SetTitle(&HSTRING::from(title));
                let _ = props.SetArtist(&HSTRING::from(artist));
                let _ = props.SetAlbumTitle(&HSTRING::from(album));
                let _ = display.Update();
            }
        }
        Ok(())
    }
}
#[cfg(windows)]
pub use native::Session;

#[tauri::command]
pub fn media_keys(
    window: tauri::WebviewWindow,
    title: String,
    artist: String,
    album: String,
    playing: bool,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Invalid player".into());
    }
    #[cfg(windows)]
    {
        native::update(window, title, artist, album, playing)
    }
    #[cfg(not(windows))]
    {
        let _ = (title, artist, album, playing);
        Err("Use the system media session".into())
    }
}

#[tauri::command]
pub async fn direct_keys(
    window: tauri::WebviewWindow,
    enabled: Option<bool>,
) -> Result<(bool, Vec<String>), String> {
    if window.label() != "main" {
        return Err("Invalid player".into());
    }
    #[cfg(windows)]
    {
        use tauri::Manager;
        use tauri_plugin_global_shortcut::{
            Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState,
        };
        let dir = window
            .path()
            .app_local_data_dir()
            .map_err(|e| e.to_string())?;
        let flag = dir.join("direct-media-keys");
        if let Some(value) = enabled {
            std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
            std::fs::write(&flag, if value { "on" } else { "off" }).map_err(|e| e.to_string())?;
        }
        let enabled = std::fs::read_to_string(flag).unwrap_or_default().trim() == "on";
        let keys = window.global_shortcut();
        keys.unregister_all().map_err(|e| e.to_string())?;
        let mut unavailable = Vec::new();
        if enabled {
            for (media, fallback, action, label) in [
                (Code::MediaTrackPrevious, Code::F5, "previous", "Previous"),
                (Code::MediaPlayPause, Code::F6, "toggle", "Play/Pause"),
                (Code::MediaTrackNext, Code::F7, "next", "Next"),
                (Code::MediaStop, Code::F8, "stop", "Stop"),
            ] {
                for (shortcut, name) in [
                    (Shortcut::new(None, media), label.to_string()),
                    (
                        Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), fallback),
                        format!("Ctrl + Shift + {fallback:?}"),
                    ),
                ] {
                    if keys
                        .on_shortcut(shortcut, move |app, _, event| {
                            if event.state != ShortcutState::Pressed {
                                return;
                            }
                            if let Some(main) = app.get_webview_window("main") {
                                app.state::<crate::Transport>()
                                    .0
                                    .lock()
                                    .unwrap()
                                    .push(action.into());
                                let _ = main.eval("window.dispatchEvent(new Event('oto-control'))");
                            }
                        })
                        .is_err()
                    {
                        unavailable.push(name);
                    }
                }
            }
        }
        Ok((enabled, unavailable))
    }
    #[cfg(not(windows))]
    {
        let _ = enabled;
        Ok((false, Vec::new()))
    }
}
