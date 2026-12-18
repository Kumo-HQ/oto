use std::{sync::Mutex, time::Duration};
use tauri::{AppHandle, State};
use tauri_plugin_updater::{Update, UpdaterExt};

#[derive(Default)]
pub struct Pending(Mutex<Option<(Update, Vec<u8>)>>);

async fn latest(app: &AppHandle) -> Result<Option<Update>, String> {
    let updater = app
        .updater_builder()
        .timeout(Duration::from_secs(25))
        .build()
        .map_err(|_| "Could not initialize the updater.")?;
    let update = updater
        .check()
        .await
        .map_err(|_| "Could not check GitHub. Try again later.")?;
    if let Some(u) = &update {
        let filename = if cfg!(target_os = "macos") {
            "Oto-macOS-universal.app.tar.gz"
        } else {
            "Oto-Windows-x64.exe"
        };
        let expected = format!(
            "https://github.com/Kumo-HQ/oto/releases/download/v{}/{filename}",
            u.version
        );
        if u.download_url.as_str() != expected {
            return Err("Unexpected update source.".into());
        }
    }
    Ok(update)
}

#[tauri::command]
pub fn installed_version(app: AppHandle) -> String {
    app.package_info().version.to_string()
}

#[tauri::command]
pub async fn check_update(app: AppHandle) -> Result<Option<String>, String> {
    Ok(latest(&app).await?.map(|u| u.version))
}

#[tauri::command]
pub async fn download_update(
    app: AppHandle,
    pending: State<'_, Pending>,
    version: String,
    progress: tauri::ipc::Channel<u64>,
) -> Result<(), String> {
    let mut update = latest(&app)
        .await?
        .filter(|u| u.version == version)
        .ok_or("The release changed. Check for updates again.")?;
    update.timeout = Some(Duration::from_secs(300));
    let mut received = 0u64;
    let mut percent = 0;
    let bytes = update
        .download(
            |count, total| {
                received += count as u64;
                if let Some(size) = total.filter(|s| *s > 0) {
                    let next = (received * 100 / size).min(99);
                    if next > percent {
                        percent = next;
                        let _ = progress.send(next);
                    }
                }
            },
            || {},
        )
        .await
        .map_err(|_| "Download or signature verification failed. Nothing was installed.")?;
    *pending.0.lock().unwrap() = Some((update, bytes));
    Ok(())
}

#[tauri::command]
pub async fn install_update(app: AppHandle, pending: State<'_, Pending>) -> Result<(), String> {
    let (update, bytes) = pending
        .0
        .lock()
        .unwrap()
        .take()
        .ok_or("Download the update first.")?;
    update.install(bytes).map_err(|_| {
        "Installation failed. Close other copies of Oto and check installation permissions."
    })?;
    app.restart()
}
