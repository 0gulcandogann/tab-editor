//! The desktop shell of tab.editor. The editor itself is the web app in ../src;
//! this side only reads and writes files and tells the app which file it was started with.

use std::fs;
use tauri::{Emitter, Manager};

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

#[tauri::command]
fn initial_file() -> Option<String> {
    pick_tabe(std::env::args())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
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
        .invoke_handler(tauri::generate_handler![read_text, write_text, write_bytes, initial_file])
        .run(tauri::generate_context!())
        .expect("error while running tab.editor");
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
