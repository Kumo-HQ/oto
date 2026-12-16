use super::{Server, Value};
use std::{
    io::Write,
    path::PathBuf,
    process::{Command, Stdio},
    time::Duration,
};
use tauri::Manager;

fn root(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_local_data_dir()
        .map_err(|_| "No local data directory")?
        .join("Analyzer");
    if !dir.join("env/Scripts/python.exe").is_file()
        || !dir.join("Music2Emotion/mert95/pytorch_model.bin").is_file()
    {
        return Err("Local Music2Emo analyzer is not installed.".into());
    }
    Ok(dir)
}
#[tauri::command]
pub fn emotion_available(app: tauri::AppHandle) -> bool {
    root(&app).is_ok()
}

fn quiet(command: &mut Command) -> &mut Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000 | 0x00004000);
    }
    command
}
fn gpu_busy() -> bool {
    let Some(win) = std::env::var_os("SystemRoot") else {
        return false;
    };
    let exe = PathBuf::from(win).join("System32/nvidia-smi.exe");
    let Ok(res) = quiet(&mut Command::new(exe))
        .args([
            "--query-gpu=utilization.gpu",
            "--format=csv,noheader,nounits",
        ])
        .output()
    else {
        return false;
    };
    String::from_utf8_lossy(&res.stdout)
        .lines()
        .any(|n| n.trim().parse::<u32>().is_ok_and(|p| p >= 70))
}
#[tauri::command]
pub async fn analyze_emotion(
    app: tauri::AppHandle,
    state: tauri::State<'_, Server>,
    id: String,
    guard: bool,
) -> Result<Value, String> {
    static SLOT: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(1);
    let slot = SLOT.try_acquire().map_err(|_| "Analyzer busy")?;
    let dir = root(&app)?;
    let session = state
        .current
        .lock()
        .unwrap()
        .clone()
        .ok_or("Connect to Navidrome first.")?;
    if guard && tokio::task::spawn_blocking(gpu_busy).await.unwrap_or(false) {
        return Err("GPU busy".into());
    }
    let mut response = session
        .request("download")
        .query(&[("id", id)])
        .timeout(Duration::from_secs(90))
        .send()
        .await
        .map_err(|_| "Cannot download recording.")?;
    if !response.status().is_success() {
        return Err("Navidrome blocked the original recording.".into());
    }
    let mut data = Vec::new();
    while let Some(bytes) = response
        .chunk()
        .await
        .map_err(|_| "Recording download interrupted.")?
    {
        if data.len() + bytes.len() > 128 * 1024 * 1024 {
            return Err("Recording exceeds 128 MiB.".into());
        }
        data.extend_from_slice(&bytes);
    }
    if data.len() < 1024 {
        return Err("No audio returned by Navidrome.".into());
    }
    tokio::task::spawn_blocking(move || {
        let _slot = slot;
        let mut child = quiet(&mut Command::new(dir.join("env/Scripts/python.exe")))
            .args(["-I", "-X", "utf8", "-c", include_str!("emotion_worker.py")])
            .current_dir(dir)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|_| "Cannot start Music2Emo.")?;
        let sent = child.stdin.take().unwrap().write_all(&data);
        drop(data);
        let output = child.wait_with_output().map_err(|_| "Music2Emo stopped.")?;
        if sent.is_err() || !output.status.success() {
            return Err("Analysis failed. Check the audio format and local analyzer.".to_string());
        }
        serde_json::from_slice(&output.stdout).map_err(|_| "Invalid Music2Emo result.".into())
    })
    .await
    .map_err(|_| "Analyzer unavailable.")?
}
