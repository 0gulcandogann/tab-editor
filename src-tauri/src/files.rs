//! Files. The page can only read and write a file that the user chose: in a dialog that is opened here,
//! by starting the app with it, or in an earlier session. Any other path it names is refused, so that
//! code which should ever get into the page cannot reach the rest of the disk.

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Deserialize;

/// Kept in step with NOT_CHOSEN in src/io/desktop.ts, which then asks with a dialog.
const NOT_CHOSEN: &str = "not-chosen";
/// No song is this large.
const MAX_BYTES: u64 = 50 * 1024 * 1024;
const REMEMBERED: usize = 20;

#[derive(Deserialize)]
pub struct Filter {
    pub name: String,
    pub extensions: Vec<String>,
}

/// The files the user chose.
#[derive(Default)]
pub struct Files {
    chosen: Mutex<HashSet<PathBuf>>,
    /// where the songs among them are remembered for the next start, newest last
    list: Mutex<Option<PathBuf>>,
}

pub fn is_song(path: &Path) -> bool {
    path.extension().is_some_and(|e| e.eq_ignore_ascii_case("tabe"))
}

fn read_list(file: &Path) -> Vec<PathBuf> {
    let list: Vec<PathBuf> = fs::read_to_string(file).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
    list.into_iter().filter(|p| p.is_absolute() && is_song(p)).collect()
}

impl Files {
    /// Takes up the songs of earlier sessions; `file` holds their list and is written only here.
    pub fn remember_in(&self, file: PathBuf) {
        if let Ok(mut chosen) = self.chosen.lock() {
            chosen.extend(read_list(&file));
        }
        if let Ok(mut list) = self.list.lock() {
            *list = Some(file);
        }
    }

    pub fn choose(&self, path: &Path) {
        if let Ok(mut chosen) = self.chosen.lock() {
            chosen.insert(path.to_path_buf());
        }
        let Ok(list) = self.list.lock() else { return };
        if let (Some(file), true) = (list.as_ref(), is_song(path)) {
            let mut songs = read_list(file);
            songs.retain(|p| p != path);
            songs.push(path.to_path_buf());
            let from = songs.len().saturating_sub(REMEMBERED);
            if let Some(dir) = file.parent() {
                let _ = fs::create_dir_all(dir);
            }
            // only the next start is less comfortable when this fails
            let _ = fs::write(file, serde_json::to_string(&songs[from..]).unwrap_or_default());
        }
    }

    fn check(&self, path: &str) -> Result<PathBuf, String> {
        let path = PathBuf::from(path);
        match self.chosen.lock() {
            Ok(chosen) if chosen.contains(&path) => Ok(path),
            _ => Err(NOT_CHOSEN.into()),
        }
    }

    pub fn read(&self, path: &str) -> Result<String, String> {
        let path = self.check(path)?;
        let about = fs::metadata(&path).map_err(|e| e.to_string())?;
        if !about.is_file() || about.len() > MAX_BYTES {
            return Err("This file is too large to be a song.".into());
        }
        fs::read_to_string(&path).map_err(|e| e.to_string())
    }

    pub fn write(&self, path: &str, bytes: &[u8]) -> Result<(), String> {
        fs::write(self.check(path)?, bytes).map_err(|e| e.to_string())
    }
}

fn dialog(window: &tauri::WebviewWindow, filters: Vec<Filter>) -> tauri_plugin_dialog::FileDialogBuilder<tauri::Wry> {
    use tauri_plugin_dialog::DialogExt;
    let mut d = window.dialog().file().set_parent(window);
    for f in filters {
        let ext: Vec<&str> = f.extensions.iter().map(String::as_str).collect();
        d = d.add_filter(f.name, &ext);
    }
    d
}

fn chosen(files: &Files, picked: Option<tauri_plugin_dialog::FilePath>) -> Result<Option<String>, String> {
    let Some(picked) = picked else { return Ok(None) };
    let path = picked.into_path().map_err(|e| e.to_string())?;
    files.choose(&path);
    path.into_os_string().into_string().map(Some).map_err(|_| "The name of this file cannot be used.".into())
}

/// Asks the user for a file to open.
#[tauri::command]
pub async fn pick_open(window: tauri::WebviewWindow, files: tauri::State<'_, Files>, filters: Vec<Filter>) -> Result<Option<String>, String> {
    let picked = tauri::async_runtime::spawn_blocking(move || dialog(&window, filters).blocking_pick_file()).await.map_err(|e| e.to_string())?;
    chosen(&files, picked)
}

/// Asks the user where to save; `name` is only a suggestion.
#[tauri::command]
pub async fn pick_save(window: tauri::WebviewWindow, files: tauri::State<'_, Files>, name: String, filters: Vec<Filter>) -> Result<Option<String>, String> {
    let picked = tauri::async_runtime::spawn_blocking(move || {
        let mut d = dialog(&window, filters);
        let path = Path::new(&name);
        if let Some(dir) = path.parent().filter(|p| p.is_absolute() && p.is_dir()) {
            d = d.set_directory(dir);
        }
        if let Some(file) = path.file_name() {
            d = d.set_file_name(file.to_string_lossy());
        }
        d.blocking_save_file()
    })
    .await
    .map_err(|e| e.to_string())?;
    chosen(&files, picked)
}

#[tauri::command]
pub fn read_text(files: tauri::State<Files>, path: String) -> Result<String, String> {
    files.read(&path)
}

#[tauri::command]
pub fn write_text(files: tauri::State<Files>, path: String, text: String) -> Result<(), String> {
    files.write(&path, text.as_bytes())
}

#[tauri::command]
pub fn write_bytes(files: tauri::State<Files>, path: String, bytes: Vec<u8>) -> Result<(), String> {
    files.write(&path, &bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_chosen_file_can_be_read_or_written() {
        let dir = tempfile::tempdir().unwrap();
        let (mine, other) = (dir.path().join("mine.tabe"), dir.path().join("private.txt"));
        fs::write(&mine, "song").unwrap();
        fs::write(&other, "secret").unwrap();
        let files = Files::default();
        let s = |p: &Path| p.to_string_lossy().into_owned();
        assert_eq!(files.read(&s(&mine)).unwrap_err(), NOT_CHOSEN);
        files.choose(&mine);
        assert_eq!(files.read(&s(&mine)).unwrap(), "song");
        files.write(&s(&mine), b"new").unwrap();
        assert_eq!(files.read(&s(&other)).unwrap_err(), NOT_CHOSEN);
        assert_eq!(files.write(&s(&other), b"x").unwrap_err(), NOT_CHOSEN);
        // nor by way of the chosen one
        let around = format!("{}{sep}..{sep}private.txt", s(&mine), sep = std::path::MAIN_SEPARATOR);
        assert_eq!(files.read(&around).unwrap_err(), NOT_CHOSEN);
        assert_eq!(fs::read_to_string(&other).unwrap(), "secret");
    }

    #[test]
    fn songs_are_remembered_for_the_next_start_other_files_are_not() {
        let dir = tempfile::tempdir().unwrap();
        let list = dir.path().join("config").join("songs.json");
        let song = |n: usize| dir.path().join(format!("{n}.tabe"));
        let first = Files::default();
        first.remember_in(list.clone());
        for n in 0..25 {
            first.choose(&song(n));
        }
        first.choose(&dir.path().join("picture.png"));
        let next = Files::default();
        next.remember_in(list.clone());
        assert!(next.check(&song(24).to_string_lossy()).is_ok());
        assert!(next.check(&song(3).to_string_lossy()).is_err(), "only the last ones");
        assert!(next.check(&dir.path().join("picture.png").to_string_lossy()).is_err());
        // a list that was changed by hand gives no other kind of file, and a broken one nothing
        fs::write(&list, serde_json::to_string(&[dir.path().join("private.txt"), PathBuf::from("near.tabe")]).unwrap()).unwrap();
        assert!(read_list(&list).is_empty());
        fs::write(&list, "{").unwrap();
        assert!(read_list(&list).is_empty());
    }

    #[test]
    fn a_folder_or_a_file_that_is_too_large_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let big = dir.path().join("big.tabe");
        fs::File::create(&big).unwrap().set_len(MAX_BYTES + 1).unwrap();
        let files = Files::default();
        files.choose(&big);
        files.choose(dir.path());
        assert!(files.read(&big.to_string_lossy()).unwrap_err().contains("too large"));
        assert!(files.read(&dir.path().to_string_lossy()).is_err());
    }
}
