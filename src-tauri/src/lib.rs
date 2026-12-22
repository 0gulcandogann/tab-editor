//! The desktop shell of tab.editor. The editor itself is the web app in ../src;
//! this side only reads and writes files and tells the app which file it was started with.

mod ai;
mod fetch;

use std::fs;
use std::sync::Mutex;
use tauri::{Emitter, Manager};

/// A file macOS asked the app to open before the page could listen for it.
#[derive(Default)]
struct PendingOpen(Mutex<Option<String>>);

/// The first argument that is a `.tabe` file (Explorer passes the double-clicked file's path).
fn pick_tabe<I: IntoIterator<Item = String>>(args: I) -> Option<String> {
    args.into_iter()
        .skip(1)
        .find(|a| a.to_lowercase().ends_with(".tabe"))
}

#[tauri::command]
fn read_text(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|e| e.to_string())
}

#[tauri::command]
fn write_text(path: String, text: String) -> Result<(), String> {
    fs::write(&path, text).map_err(|e| e.to_string())
}

#[tauri::command]
fn write_bytes(path: String, bytes: Vec<u8>) -> Result<(), String> {
    fs::write(&path, bytes).map_err(|e| e.to_string())
}

/// The file the app was started with: on Windows and Linux the first `.tabe` argument,
/// on macOS the file Finder asked it to open.
#[tauri::command]
async fn ai_status() -> ai::AiStatusOut {
    ai::status().await
}

#[tauri::command]
async fn ai_run(state: tauri::State<'_, ai::AiState>, args: ai::AiRunArgs) -> Result<serde_json::Value, String> {
    ai::run_request(&state, args).await
}

#[tauri::command]
fn ai_cancel(state: tauri::State<'_, ai::AiState>, id: String) {
    ai::cancel(&state, &id)
}

#[tauri::command]
fn ai_set_key(provider: String, key: String) -> Result<(), String> {
    ai::keys::set(&provider, &key)
}

#[tauri::command]
fn ai_clear_key(provider: String) -> Result<(), String> {
    ai::keys::clear(&provider)
}

/// Whether the app can replace itself. On Linux only the AppImage can; a .deb belongs to the system.
#[tauri::command]
fn can_update() -> bool {
    !cfg!(target_os = "linux") || std::env::var_os("APPIMAGE").is_some()
}

/// One page or file from a link, as raw bytes.
#[tauri::command]
async fn fetch_page(url: String) -> Result<tauri::ipc::Response, String> {
    fetch::page(url).await.map(tauri::ipc::Response::new)
}

#[tauri::command]
fn initial_file(pending: tauri::State<PendingOpen>) -> Option<String> {
    let opened = pending.0.lock().ok().and_then(|mut p| p.take());
    opened.or_else(|| pick_tabe(std::env::args()))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    ai::adopt_login_shell_path();
    let app = tauri::Builder::default()
        .manage(PendingOpen::default())
        .manage(ai::AiState::default())
        // one window: a .tabe double-clicked while the app is open goes to it instead of a second copy,
        // which would share (and overwrite) the same autosave
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if let Some(path) = pick_tabe(args) {
                let _ = app.emit("open-file", path);
            }
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.unminimize();
                let _ = win.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .invoke_handler(tauri::generate_handler![
            read_text, write_text, write_bytes, initial_file, ai_status, ai_run, ai_cancel, ai_set_key, ai_clear_key, fetch_page, can_update
        ])
        .build(tauri::generate_context!())
        .expect("error while starting tab.editor");
    app.run(|_app, _event| {
        // macOS hands double-clicked files to a running app as an event, not as arguments
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Opened { urls } = &_event {
            let path = urls
                .iter()
                .filter_map(|u| u.to_file_path().ok())
                .map(|p| p.to_string_lossy().into_owned())
                .find(|p| p.to_lowercase().ends_with(".tabe"));
            if let Some(path) = path {
                if let Ok(mut pending) = _app.state::<PendingOpen>().0.lock() {
                    *pending = Some(path.clone());
                }
                let _ = _app.emit("open-file", path);
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::pick_tabe;

    fn args(a: &[&str]) -> Vec<String> {
        a.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn picks_the_tabe_path_in_any_case() {
        assert_eq!(pick_tabe(args(&["app.exe", "C:\\a\\Song.TABE"])), Some("C:\\a\\Song.TABE".to_string()));
        assert_eq!(pick_tabe(args(&["app.exe", "--flag", "riff.tabe"])), Some("riff.tabe".to_string()));
    }

    #[test]
    fn no_tabe_argument_gives_none() {
        assert_eq!(pick_tabe(args(&["app.exe", "--flag"])), None);
        assert_eq!(pick_tabe(args(&["app.exe"])), None);
        // the program's own path never counts, even if it ends in .tabe
        assert_eq!(pick_tabe(args(&["x.tabe"])), None);
    }
}
