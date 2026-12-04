#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{
    fs::{self, File},
    net::{Ipv4Addr, SocketAddr, TcpStream},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::Mutex,
    thread,
    time::{Duration, Instant},
};
use tauri::{AppHandle, Manager};

fn uninstaller_path() -> Option<PathBuf> {
    if !cfg!(windows) || tauri::is_dev() {
        return None;
    }
    let path = std::env::current_exe()
        .ok()?
        .with_file_name("uninstall.exe");
    path.is_file().then_some(path)
}

#[tauri::command]
fn can_uninstall() -> bool {
    uninstaller_path().is_some()
}

#[tauri::command]
async fn open_uninstaller() -> Result<(), String> {
    let path = uninstaller_path()
        .ok_or_else(|| std::io::Error::from(std::io::ErrorKind::NotFound).to_string())?;
    let mut child = Command::new(path)
        .spawn()
        .map_err(|error| error.to_string())?;
    tauri::async_runtime::spawn_blocking(move || child.wait())
        .await
        .map_err(|error| error.to_string())?
        .map_err(|error| error.to_string())?;
    Ok(())
}

#[derive(Default)]
struct DirectMultiplayer(Mutex<Option<Child>>);

impl Drop for DirectMultiplayer {
    fn drop(&mut self) {
        if let Ok(Some(child)) = self.0.get_mut() {
            drop(child.stdin.take());
        }
    }
}

#[tauri::command]
async fn start_direct_multiplayer(app: AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || ensure_multiplayer_running(&app))
        .await
        .map_err(|error| format!("Could not start direct multiplayer. {error}"))?
}

fn ensure_multiplayer_running(app: &AppHandle) -> Result<(), String> {
    const PORT: u16 = 3001;
    let address = SocketAddr::from((Ipv4Addr::LOCALHOST, PORT));
    let listening = || TcpStream::connect_timeout(&address, Duration::from_millis(100)).is_ok();
    let multiplayer = app.state::<DirectMultiplayer>();
    let mut process = multiplayer
        .0
        .lock()
        .map_err(|_| "Could not start direct multiplayer.")?;
    if let Some(child) = process.as_mut() {
        if matches!(child.try_wait(), Ok(None)) {
            return Ok(());
        }
    }
    if listening() {
        return Err(format!(
            "Multiplayer port {PORT} is already in use. Close the other service and try again."
        ));
    }
    let (runtime, entry) = if tauri::is_dev() {
        let workspace = Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .ok_or("Project directory is unavailable.")?;
        (
            Path::new("node").to_path_buf(),
            workspace.join("dist-ssr/server.js"),
        )
    } else {
        let resources = app
            .path()
            .resource_dir()
            .map_err(|error| error.to_string())?
            .join("multiplayer");
        (resources.join("node.exe"), resources.join("server.mjs"))
    };
    if !entry.is_file() {
        return Err(
            "The multiplayer server build is missing. Rebuild or reinstall Project Entity.".into(),
        );
    }
    let (Some(directory), Some(script)) = (entry.parent(), entry.file_name()) else {
        return Err("The multiplayer server path is invalid.".into());
    };
    let log_dir = app
        .path()
        .app_log_dir()
        .map_err(|error| error.to_string())?;
    let log_path = log_dir.join("multiplayer.log");
    let open_log = || -> std::io::Result<(File, File)> {
        fs::create_dir_all(&log_dir)?;
        let log = File::create(&log_path)?;
        Ok((log.try_clone()?, log))
    };
    let (stdout, stderr) =
        open_log().map_err(|error| format!("Could not open {}. {error}", log_path.display()))?;
    let mut command = Command::new(runtime);
    // Node resolves a relative entry from its working directory using its own Windows path handling.
    command
        .current_dir(directory)
        .arg(script)
        .env("PORT", PORT.to_string())
        .env("ENTITY_PEER_PORT", "3002")
        .env("ENTITY_DESKTOP", "1")
        .env_remove("NODE_OPTIONS")
        .stdin(Stdio::piped())
        .stdout(stdout)
        .stderr(stderr);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    let mut child = command
        .spawn()
        .map_err(|error| format!("Could not start direct multiplayer. {error}"))?;
    let deadline = Instant::now() + Duration::from_secs(5);
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                return Err(format!(
                    "The multiplayer service exited ({status}). See {}.",
                    log_path.display()
                ))
            }
            Ok(None) => {}
            Err(error) => {
                drop(child.stdin.take());
                return Err(format!("Could not check multiplayer startup. {error}"));
            }
        }
        if listening() {
            *process = Some(child);
            return Ok(());
        }
        if Instant::now() >= deadline {
            drop(child.stdin.take());
            return Err(format!(
                "The multiplayer service did not start on port {PORT}. See {}.",
                log_path.display()
            ));
        }
        thread::sleep(Duration::from_millis(50));
    }
}

fn main() {
    tauri::Builder::default()
        .manage(DirectMultiplayer::default())
        .invoke_handler(tauri::generate_handler![
            start_direct_multiplayer,
            can_uninstall,
            open_uninstaller
        ])
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .setup(|app| {
            let config = app.config().app.windows[0].clone();
            let window = tauri::WebviewWindowBuilder::from_config(app, &config)?
                .on_navigation(|url| {
                    url.scheme() == "tauri"
                        || url.host_str() == Some("tauri.localhost")
                        || cfg!(debug_assertions)
                            && url.host_str() == Some("127.0.0.1")
                            && url.port() == Some(3000)
                })
                .build()?;
            // Tauri disables the maximize button when creating a fixed-size window.
            // Re-enable it after creation so the normal window remains non-resizable.
            window.set_maximizable(true)?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Project Entity could not start");
}
