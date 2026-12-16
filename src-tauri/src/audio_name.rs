#[tauri::command]
pub async fn name_audio(window: tauri::WebviewWindow) {
    #[cfg(windows)]
    {
        // WebView2 may create its audio process shortly after playback starts.
        let _ = window.with_webview(|view| {
            use windows::core::Interface;
            if let Ok(env) = view.environment().cast() {
                let _ = label(env);
            }
        });
    }
}

#[cfg(windows)]
fn label(
    env: webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Environment8,
) -> windows::core::Result<()> {
    use windows::{
        core::{w, Interface},
        Win32::{
            Media::Audio::*,
            System::Com::{CoCreateInstance, CLSCTX_ALL},
        },
    };
    // Run on the WebView's COM thread. Only match processes in this environment.
    unsafe {
        let processes = env.GetProcessInfos()?;
        let mut count = 0;
        processes.Count(&mut count)?;
        let mut ids = vec![std::process::id()];
        for i in 0..count {
            let mut id = 0;
            if processes
                .GetValueAtIndex(i)
                .and_then(|p| p.ProcessId(&mut id))
                .is_ok()
                && id > 0
            {
                ids.push(id as u32);
            }
        }
        let enumerator: IMMDeviceEnumerator =
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        let devices = enumerator.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE)?;
        for i in 0..devices.GetCount()? {
            let Ok(manager) = devices
                .Item(i)
                .and_then(|d| d.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None))
            else {
                continue;
            };
            let Ok(sessions) = manager.GetSessionEnumerator() else {
                continue;
            };
            for j in 0..sessions.GetCount().unwrap_or(0) {
                let Ok(session) = sessions
                    .GetSession(j)
                    .and_then(|s| s.cast::<IAudioSessionControl2>())
                else {
                    continue;
                };
                if session.GetProcessId().is_ok_and(|pid| ids.contains(&pid)) {
                    session.SetDisplayName(w!("Oto"), std::ptr::null())?;
                }
            }
        }
    }
    Ok(())
}
