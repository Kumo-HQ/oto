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

#[cfg(any(target_os = "macos", test))]
fn check_mac_location(exe: &std::path::Path) -> Result<(), String> {
    let temporary = exe.iter().any(|part| part == "AppTranslocation");
    let image = exe.strip_prefix("/Volumes").ok().is_some_and(|relative| {
        let mut parts = relative.iter();
        let volume = parts.next().and_then(|s| s.to_str()).unwrap_or_default();
        let oto_image = volume == "Oto"
            || volume
                .strip_prefix("Oto ")
                .is_some_and(|suffix| suffix.parse::<u32>().is_ok());
        oto_image && parts.next() == Some(std::ffi::OsStr::new("Oto.app"))
    });
    if temporary || image {
        return Err("Oto is running from a temporary location or disk image. Quit Oto from the menu bar, copy Oto.app into Applications, eject the disk image, then launch Oto from Applications and retry.".into());
    }
    Ok(())
}

fn install_error(error: tauri_plugin_updater::Error) -> String {
    let advice = match &error {
        tauri_plugin_updater::Error::Io(e) if e.kind() == std::io::ErrorKind::PermissionDenied => {
            "Oto could not replace the app. Check write access to its installation folder."
        }
        tauri_plugin_updater::Error::Io(e) if e.kind() == std::io::ErrorKind::StorageFull => {
            "Free some disk space, then try again."
        }
        _ => "Installation failed.",
    };
    format!("{advice} {error}")
}

#[tauri::command]
pub async fn download_update(
    app: AppHandle,
    pending: State<'_, Pending>,
    version: String,
    progress: tauri::ipc::Channel<u64>,
) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    check_mac_location(&std::env::current_exe().map_err(|e| e.to_string())?)?;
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
    update.install(bytes).map_err(install_error)?;
    app.restart()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn mac_update_location() {
        for path in [
            "/Volumes/Oto/Oto.app",
            "/Volumes/Oto 1/Oto.app",
            "/private/var/folders/a/AppTranslocation/id/d/Oto.app",
        ] {
            assert!(
                check_mac_location(&std::path::Path::new(path).join("Contents/MacOS/oto")).is_err()
            );
        }
        for path in [
            "/Applications/Oto.app",
            "/Users/test/Applications/Oto.app",
            "/Volumes/External/Applications/Oto.app",
        ] {
            assert!(
                check_mac_location(&std::path::Path::new(path).join("Contents/MacOS/oto")).is_ok()
            );
        }
    }

    #[test]
    fn install_failure_keeps_original_detail() {
        let error = std::io::Error::new(std::io::ErrorKind::PermissionDenied, "denied by system");
        assert!(install_error(error.into()).contains("denied by system"));
    }
}
