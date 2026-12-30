use super::{Server, Value};
use std::{
    io::Write,
    path::PathBuf,
    process::{Command, Stdio},
    time::Duration,
};
use tauri::Manager;

const PYTHON: &str = if cfg!(target_os = "macos") {
    "env/bin/python"
} else {
    "env/Scripts/python.exe"
};

fn root(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_local_data_dir()
        .map_err(|_| "No local data directory")?;
    let setup = base.join("AnalyzerSetup");
    let dir = if setup.join("ready").is_file() {
        setup
    } else {
        base.join("Analyzer")
    };
    if !dir.join(PYTHON).is_file() || !dir.join("Music2Emotion/mert95/pytorch_model.bin").is_file()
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
#[cfg(target_os = "macos")]
fn system_busy() -> bool {
    let Ok(res) = Command::new("/usr/sbin/sysctl")
        .args(["-n", "vm.loadavg"])
        .output()
    else {
        return false;
    };
    let cpus = std::thread::available_parallelism().map_or(1, |n| n.get());
    String::from_utf8_lossy(&res.stdout)
        .split_whitespace()
        .find_map(|s| s.parse::<f64>().ok())
        .is_some_and(|load| load >= cpus as f64 * 0.8)
}

#[cfg(not(target_os = "macos"))]
fn system_busy() -> bool {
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
    cached_only: Option<bool>,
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
    if guard
        && tokio::task::spawn_blocking(system_busy)
            .await
            .unwrap_or(false)
    {
        return Err("System busy".into());
    }
    let data = if cached_only.unwrap_or(false)
        || session.offline.load(std::sync::atomic::Ordering::Acquire)
    {
        super::audio_cache::Target::new(&state, &session, &id)
            .ok_or("Enable audio caching first")?.recording().await?
    } else {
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
        data
    };
    tokio::task::spawn_blocking(move || {
        let _slot = slot;
        let bootstrap = if cfg!(target_os = "macos") {
            include_str!("analyzer.sh").replace("\r\n", "\n")
        } else {
            include_str!("analyzer.ps1").to_owned()
        };
        let status = quiet(Command::new(dir.join(PYTHON))
            .args(["-I", "-c", include_str!("analyzer_check.py"),
                   include_str!("analyzer-requirements.txt"), &bootstrap])
            .current_dir(&dir)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null()))
            .status().map_err(|_| "Cannot run analyzer dependency check.")?;
        if !status.success() {
            return Err("Analyzer repair failed. Check your connection and retry in five minutes. See repair/repair.log in the analyzer folder.".to_owned());
        }
        let mut child = quiet(&mut Command::new(dir.join(PYTHON)))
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

#[tauri::command]
pub async fn install_analyzer(
    app: tauri::AppHandle,
    progress: tauri::ipc::Channel<String>,
) -> Result<(), String> {
    static INSTALL: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(1);
    if !cfg!(any(
        all(windows, target_arch = "x86_64"),
        target_os = "macos"
    )) {
        return Err("Requires Windows x64 or macOS.".into());
    }
    let guard = INSTALL
        .try_acquire()
        .map_err(|_| "Installation already running")?;
    if root(&app).is_ok() {
        return Ok(());
    }
    let dir = app
        .path()
        .app_local_data_dir()
        .map_err(|_| "No data folder")?
        .join("AnalyzerSetup");
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = guard;
        setup_analyzer(dir, progress)
    })
    .await
    .map_err(|_| "Setup stopped")?
}

fn setup_analyzer(dir: PathBuf, progress: tauri::ipc::Channel<String>) -> Result<(), String> {
    use std::{
        fs,
        io::{BufRead, BufReader},
    };
    let disk = |_: std::io::Error| {
        "Cannot write analyzer files. Check free space and permissions.".to_string()
    };
    fs::create_dir_all(&dir).map_err(disk)?;
    for (name, source) in [
        ("analyzer-files.json", include_str!("analyzer-files.json")),
        (
            "requirements.txt",
            include_str!("analyzer-requirements.txt"),
        ),
        ("fetch_models.py", include_str!("fetch_models.py")),
    ] {
        fs::write(dir.join(name), source).map_err(disk)?;
    }
    #[cfg(target_os = "macos")]
    let mut installer = {
        let mut cmd = Command::new("/bin/sh");
        cmd.arg("-c")
            .arg(include_str!("analyzer.sh").replace("\r\n", "\n"));
        cmd
    };
    #[cfg(not(target_os = "macos"))]
    let mut installer = {
        let shell =
            PathBuf::from(std::env::var_os("SystemRoot").ok_or("Windows folder unavailable")?)
                .join("System32/WindowsPowerShell/v1.0/powershell.exe");
        let mut cmd = Command::new(shell);
        cmd.args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            include_str!("analyzer.ps1"),
        ]);
        cmd
    };
    let mut child = quiet(
        installer
            .current_dir(&dir)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(fs::File::create(dir.join("setup.log")).map_err(disk)?),
    )
    .spawn()
    .map_err(|_| "Cannot start the analyzer installer")?;
    let mut stage = String::from("Starting setup");
    for line in BufReader::new(child.stdout.take().unwrap())
        .lines()
        .map_while(Result::ok)
    {
        if line.starts_with("Downloading ")
            || line.starts_with("Installing ")
            || line.starts_with("Checking ")
        {
            stage = line;
            let _ = progress.send(stage.clone());
        }
    }
    if !child.wait().map_err(|_| "Setup stopped")?.success() {
        return Err(format!("{stage} failed. Check your connection and free space, then retry. See AnalyzerSetup/setup.log."));
    }
    fs::write(dir.join("ready"), "1").map_err(disk)?;
    Ok(())
}
