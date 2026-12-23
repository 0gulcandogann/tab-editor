//! The AI service: answers a built-in plugin's request (a prompt, images and a JSON Schema) through
//! the user's own subscription CLI (Claude Code, Codex) or an API key kept in the OS credential store.

pub mod api;
pub mod cli;
pub mod keys;
pub mod run;

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use base64::Engine as _;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::sync::Notify;

use run::{run_with_timeout, RunError};

pub const MAX_IMAGES: usize = 4;
pub const MAX_IMAGE_BYTES: usize = 5 * 1024 * 1024;
const RUN_TIMEOUT: Duration = Duration::from_secs(180);
/// Codex thinks for about two minutes over one picture.
const CODEX_TIMEOUT: Duration = Duration::from_secs(360);
/// Requests at the same time: a video is read in several at once.
const MAX_RUNNING: usize = 5;
const PROBE_TIMEOUT: Duration = Duration::from_secs(5);

const CLAUDE_MISSING: &str = "Claude Code is not installed: install it from claude.com/claude-code, then run `claude` once to sign in.";
const CODEX_MISSING: &str = "Codex CLI is not installed: install it from developers.openai.com/codex, then run `codex` once to sign in.";
const CODEX_SIGNED_OUT: &str = "Codex CLI is not signed in: run `codex` once and sign in with your ChatGPT account.";

#[derive(Deserialize)]
pub struct AiConfig {
    pub provider: String,
    pub mode: String,
    pub model: Option<String>,
}

#[derive(Deserialize)]
pub struct AiRunArgs {
    pub id: String,
    pub config: AiConfig,
    pub prompt: String,
    /// PNG images, base64
    pub images: Vec<String>,
    pub schema: Value,
}

/// What the settings screen needs to know. Never a key.
#[derive(Serialize, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct AiStatusOut {
    pub claude_cli: Option<String>,
    pub codex_cli: Option<String>,
    pub codex_signed_in: Option<bool>,
    pub claude_key_set: bool,
    pub openai_key_set: bool,
}

/// Running requests by id, so Cancel can stop them; one at a time.
#[derive(Default)]
pub struct AiState {
    running: Mutex<HashMap<String, Arc<Notify>>>,
    /// Cancels that came before their run was registered
    cancelled_early: Mutex<HashSet<String>>,
}

/// Where the tools are often installed, for apps that start with a short PATH (macOS from Finder).
fn known_folders() -> Vec<PathBuf> {
    let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from);
    let mut dirs: Vec<PathBuf> = Vec::new();
    if let Some(h) = &home {
        for d in [".local/bin", ".claude/local", ".npm-global/bin", ".bun/bin", ".volta/bin"] {
            dirs.push(h.join(d));
        }
    }
    if cfg!(windows) {
        if let Some(appdata) = std::env::var_os("APPDATA") {
            dirs.push(PathBuf::from(appdata).join("npm"));
        }
    } else {
        dirs.extend(["/opt/homebrew/bin", "/usr/local/bin"].map(PathBuf::from));
    }
    dirs
}

/// The tool on PATH, or else in one of `extra`. Folders named relative to the current one do not count:
/// that can be the folder of a song someone sent, with a program of the same name beside it.
fn find_with(tool: &str, extra: &[PathBuf]) -> Option<PathBuf> {
    let path = std::env::var_os("PATH").unwrap_or_default();
    find_in(tool, std::env::split_paths(&path).chain(extra.iter().cloned()))
}

fn find_in(tool: &str, dirs: impl Iterator<Item = PathBuf>) -> Option<PathBuf> {
    let dirs: Vec<PathBuf> = dirs.filter(|d| d.is_absolute() && d.is_dir()).collect();
    let root = dirs.first()?.clone();
    which::which_in(tool, Some(std::env::join_paths(&dirs).ok()?), root).ok()
}

fn find(tool: &str) -> Option<PathBuf> {
    find_with(tool, &known_folders())
}

/// On macOS and Linux an app started from the desktop may not have the PATH a terminal has, where
/// the tools and `node` live. Take it from the user's login shell, once, at start-up.
#[cfg(unix)]
pub fn adopt_login_shell_path() {
    use std::sync::mpsc;
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".into());
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let out = std::process::Command::new(shell).args(["-ilc", "printf %s \"$PATH\""]).output();
        let _ = tx.send(out);
    });
    if let Ok(Ok(out)) = rx.recv_timeout(Duration::from_secs(3)) {
        let path = String::from_utf8_lossy(&out.stdout).trim().to_string();
        if out.status.success() && !path.is_empty() {
            std::env::set_var("PATH", path);
        }
    }
}

#[cfg(not(unix))]
pub fn adopt_login_shell_path() {}

async fn version(program: &Path) -> Option<String> {
    let out = run_with_timeout(program, &["--version".into()], None, "", PROBE_TIMEOUT, Arc::new(Notify::new())).await.ok()?;
    let line = out.stdout.lines().next().unwrap_or("").trim().to_string();
    (out.status == 0 && !line.is_empty()).then_some(line)
}

async fn codex_signed_in(program: &Path) -> bool {
    let args = ["login".to_string(), "status".into()];
    matches!(run_with_timeout(program, &args, None, "", PROBE_TIMEOUT, Arc::new(Notify::new())).await, Ok(o) if o.status == 0)
}

pub async fn status() -> AiStatusOut {
    let claude = find("claude");
    let codex = find("codex");
    let claude_cli = match &claude { Some(p) => version(p).await, None => None };
    let codex_cli = match &codex { Some(p) => version(p).await, None => None };
    let codex_signed_in = match (&codex, &codex_cli) { (Some(p), Some(_)) => Some(codex_signed_in(p).await), _ => None };
    AiStatusOut { claude_cli, codex_cli, codex_signed_in, claude_key_set: keys::is_set("claude"), openai_key_set: keys::is_set("openai") }
}

fn decode_images(images: &[String]) -> Result<Vec<Vec<u8>>, String> {
    if images.len() > MAX_IMAGES {
        return Err(format!("At most {MAX_IMAGES} images can be read at once."));
    }
    images
        .iter()
        .map(|b64| {
            let bytes = base64::engine::general_purpose::STANDARD.decode(b64).map_err(|_| "An image could not be read.".to_string())?;
            if bytes.len() > MAX_IMAGE_BYTES { Err("An image is larger than 5 MB.".to_string()) } else { Ok(bytes) }
        })
        .collect()
}

fn run_error(e: RunError, missing: &str, name: &str, limit: Duration) -> String {
    match e {
        RunError::NotFound => missing.into(),
        RunError::Timeout => format!("{name} took longer than {} minutes and was stopped.", limit.as_secs() / 60),
        RunError::Cancelled => "Cancelled.".into(),
        RunError::Spawn(m) => format!("{name} could not be started: {m}"),
    }
}

fn last_lines(text: &str) -> String {
    let lines: Vec<&str> = text.lines().filter(|l| !l.trim().is_empty()).collect();
    lines[lines.len().saturating_sub(3)..].join(" ")
}

/// Removes the workspace, retrying while a killed tool still holds it (Windows keeps it busy briefly).
async fn remove_workspace(dir: tempfile::TempDir) {
    let path = dir.keep();
    for _ in 0..15 {
        if std::fs::remove_dir_all(&path).is_ok() || !path.exists() {
            return;
        }
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
}

/// Writes the images (and the schema) into a fresh folder that is removed when the result is dropped.
fn workspace(images: &[Vec<u8>], schema: &Value) -> Result<(tempfile::TempDir, Vec<PathBuf>), String> {
    let dir = tempfile::Builder::new().prefix("tab-editor-ai-").tempdir().map_err(|e| format!("Could not make a temporary folder: {e}"))?;
    let mut paths = Vec::new();
    for (i, bytes) in images.iter().enumerate() {
        let p = dir.path().join(format!("image-{}.png", i + 1));
        std::fs::write(&p, bytes).map_err(|e| format!("Could not write an image: {e}"))?;
        paths.push(p);
    }
    std::fs::write(dir.path().join("schema.json"), schema.to_string()).map_err(|e| format!("Could not write the schema: {e}"))?;
    Ok((dir, paths))
}

/// The Claude Code route, with `program` the tool to run (found on PATH in the app, a stand-in in tests).
pub async fn run_claude_cli(program: &Path, model: Option<&str>, prompt: &str, images_b64: &[String], schema: &Value, cancel: Arc<Notify>) -> Result<Value, String> {
    // an empty folder to run in: the pictures are in the message
    let (dir, _) = workspace(&[], schema)?;
    let args = cli::claude_args(&schema.to_string(), model);
    let result = match run_with_timeout(program, &args, Some(dir.path()), &cli::claude_message(prompt, images_b64), RUN_TIMEOUT, cancel).await {
        Err(e) => Err(run_error(e, CLAUDE_MISSING, "Claude Code", RUN_TIMEOUT)),
        // Claude Code's own message (e.g. "Not logged in") wins; stderr only when stdout says nothing
        Ok(out) => match cli::parse_claude_output(&out.stdout) {
            Err(e) if e == cli::CLAUDE_UNREADABLE && !out.stderr.trim().is_empty() => Err(format!("Claude Code failed: {}", last_lines(&out.stderr))),
            other => other,
        },
    };
    remove_workspace(dir).await;
    result
}

async fn run_codex_cli(program: &Path, model: Option<&str>, prompt: &str, images: &[Vec<u8>], schema: &Value, cancel: Arc<Notify>) -> Result<Value, String> {
    if !codex_signed_in(program).await {
        return Err(CODEX_SIGNED_OUT.into());
    }
    let (dir, paths) = workspace(images, schema)?;
    let args = cli::codex_args(dir.path(), &paths, model);
    let result = match run_with_timeout(program, &args, Some(dir.path()), prompt, CODEX_TIMEOUT, cancel).await {
        Err(e) => Err(run_error(e, CODEX_MISSING, "Codex", CODEX_TIMEOUT)),
        Ok(out) => match std::fs::read_to_string(dir.path().join("answer.json")) {
            Ok(text) => cli::parse_codex_answer(&text),
            Err(_) if !out.stderr.trim().is_empty() => Err(format!("Codex failed: {}", last_lines(&out.stderr))),
            Err(_) => Err("Codex gave no answer.".into()),
        },
    };
    remove_workspace(dir).await;
    result
}

async fn dispatch(args: &AiRunArgs, images: &[Vec<u8>], cancel: Arc<Notify>) -> Result<Value, String> {
    let model = args.config.model.as_deref().filter(|m| !m.trim().is_empty());
    match (args.config.provider.as_str(), args.config.mode.as_str()) {
        ("claude", "cli") => {
            let program = find("claude").ok_or_else(|| CLAUDE_MISSING.to_string())?;
            run_claude_cli(&program, model, &args.prompt, &args.images, &args.schema, cancel).await
        }
        ("openai", "cli") => {
            let program = find("codex").ok_or_else(|| CODEX_MISSING.to_string())?;
            run_codex_cli(&program, model, &args.prompt, images, &args.schema, cancel).await
        }
        (provider @ ("claude" | "openai"), "api") => {
            let key = keys::get(provider).ok_or_else(|| "No API key is set: add one in AI settings.".to_string())?;
            let b64: Vec<String> = args.images.clone();
            let call = async {
                if provider == "claude" {
                    api::claude(&key, model, &args.prompt, &b64, &args.schema).await
                } else {
                    api::openai(&key, model, &args.prompt, &b64, &args.schema).await
                }
            };
            tokio::select! {
                r = call => r,
                _ = tokio::time::sleep(RUN_TIMEOUT) => Err("The request took longer than 3 minutes and was stopped.".into()),
                _ = cancel.notified() => Err("Cancelled.".into()),
            }
        }
        _ => Err("Choose a provider in AI settings.".into()),
    }
}

pub async fn run_request(state: &AiState, args: AiRunArgs) -> Result<Value, String> {
    let cancel = Arc::new(Notify::new());
    {
        // registered first, so a Cancel that comes while the images are decoded still reaches it
        let mut running = state.running.lock().map_err(|_| "The AI service is not available.".to_string())?;
        if running.len() >= MAX_RUNNING {
            return Err("Too many AI requests are running. Wait for them to finish.".into());
        }
        if state.cancelled_early.lock().map(|mut c| c.remove(&args.id)).unwrap_or(false) {
            return Err("Cancelled.".into());
        }
        running.insert(args.id.clone(), cancel.clone());
    }
    let result = match decode_images(&args.images) {
        Ok(images) => dispatch(&args, &images, cancel).await,
        Err(e) => Err(e),
    };
    if let Ok(mut running) = state.running.lock() {
        running.remove(&args.id);
    }
    result
}

pub fn cancel(state: &AiState, id: &str) {
    let Ok(running) = state.running.lock() else { return };
    match running.get(id) {
        Some(n) => n.notify_one(),
        None => {
            if let Ok(mut early) = state.cancelled_early.lock() {
                if early.len() > 32 {
                    early.clear();
                }
                early.insert(id.to_string());
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn status_never_contains_a_key() {
        let s = AiStatusOut { claude_cli: Some("3.1.0".into()), codex_cli: None, codex_signed_in: None, claude_key_set: true, openai_key_set: true };
        let json = serde_json::to_value(&s).unwrap();
        let keys: Vec<&String> = json.as_object().unwrap().keys().collect();
        assert_eq!(keys, ["claudeCli", "codexCli", "codexSignedIn", "claudeKeySet", "openaiKeySet"]);
        assert_eq!(json["claudeKeySet"], true);
    }

    #[test]
    fn more_than_four_images_or_a_huge_one_is_refused() {
        let five = vec!["AAAA".to_string(); 5];
        assert!(decode_images(&five).unwrap_err().contains("At most 4"));
        let big = base64::engine::general_purpose::STANDARD.encode(vec![0u8; MAX_IMAGE_BYTES + 1]);
        assert_eq!(decode_images(&[big]).unwrap_err(), "An image is larger than 5 MB.");
    }

    /// A stand-in for `claude` that prints a fixed answer and records where it ran.
    fn fake_claude(dir: &Path, body: &str) -> PathBuf {
        if cfg!(windows) {
            let p = dir.join("fake-claude.cmd");
            std::fs::write(&p, format!("@echo off\r\necho %CD%> \"{}\"\r\necho {}\r\n", dir.join("ran-in.txt").display(), body)).unwrap();
            p
        } else {
            let p = dir.join("fake-claude.sh");
            std::fs::write(&p, format!("#!/bin/sh\npwd > '{}'\necho '{}'\n", dir.join("ran-in.txt").display(), body)).unwrap();
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o755)).unwrap();
            }
            p
        }
    }

    /// A stand-in for `claude` that records where it ran and then waits, until it is killed.
    fn slow_claude(dir: &Path) -> PathBuf {
        if cfg!(windows) {
            let p = dir.join("slow-claude.cmd");
            std::fs::write(&p, format!("@echo off\r\necho %CD%> \"{}\"\r\nping -n 30 127.0.0.1 >nul\r\n", dir.join("ran-in.txt").display())).unwrap();
            p
        } else {
            let p = dir.join("slow-claude.sh");
            std::fs::write(&p, format!("#!/bin/sh\npwd > '{}'\nsleep 30\n", dir.join("ran-in.txt").display())).unwrap();
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o755)).unwrap();
            }
            p
        }
    }

    #[tokio::test]
    async fn cancel_removes_the_temp_folder_too() {
        let tools = tempfile::tempdir().unwrap();
        let slow = slow_claude(tools.path());
        let cancel = Arc::new(Notify::new());
        let c = cancel.clone();
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(1500)).await;
            c.notify_one();
        });
        let e = run_claude_cli(&slow, None, "read", &["AQ==".into()], &serde_json::json!({}), cancel).await.unwrap_err();
        assert_eq!(e, "Cancelled.");
        let ran_in = PathBuf::from(std::fs::read_to_string(tools.path().join("ran-in.txt")).unwrap().trim());
        assert!(ran_in.file_name().unwrap().to_string_lossy().starts_with("tab-editor-ai-"));
        assert!(!ran_in.exists(), "the workspace is gone after Cancel");
    }

    #[tokio::test]
    async fn a_cancel_that_arrives_before_the_run_starts_still_cancels_it() {
        let state = AiState::default();
        cancel(&state, "early");
        let args = AiRunArgs {
            id: "early".into(),
            config: AiConfig { provider: "claude".into(), mode: "cli".into(), model: None },
            prompt: "x".into(),
            images: vec![],
            schema: serde_json::json!({}),
        };
        assert_eq!(run_request(&state, args).await.unwrap_err(), "Cancelled.");
    }

    #[tokio::test]
    async fn claude_codes_own_error_message_wins_over_stderr_noise() {
        let tools = tempfile::tempdir().unwrap();
        let p = if cfg!(windows) {
            let p = tools.path().join("err-claude.cmd");
            std::fs::write(&p, "@echo off\r\necho {\"type\":\"result\",\"is_error\":true,\"result\":\"Not logged in\"}\r\necho warning: something 1>&2\r\nexit /b 1\r\n").unwrap();
            p
        } else {
            let p = tools.path().join("err-claude.sh");
            std::fs::write(&p, "#!/bin/sh\necho '{\"type\":\"result\",\"is_error\":true,\"result\":\"Not logged in\"}'\necho 'warning: something' >&2\nexit 1\n").unwrap();
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o755)).unwrap();
            }
            p
        };
        let e = run_claude_cli(&p, None, "x", &[], &serde_json::json!({}), Arc::new(Notify::new())).await.unwrap_err();
        assert_eq!(e, "Claude Code: Not logged in");
    }

    #[test]
    fn a_tool_outside_path_is_found_in_the_known_install_folders() {
        let dir = tempfile::tempdir().unwrap();
        let name = "tab-editor-fake-tool-xyz";
        let file = if cfg!(windows) { dir.path().join(format!("{name}.cmd")) } else { dir.path().join(name) };
        std::fs::write(&file, "").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
        assert_eq!(find_with(name, &[dir.path().to_path_buf()]).map(|p| p.canonicalize().unwrap()), Some(file.canonicalize().unwrap()));
        assert_eq!(find_with(name, &[]), None);
        // a relative folder on the search path is passed over, even when the tool is in it
        let here = std::env::current_dir().unwrap();
        let near = tempfile::Builder::new().prefix("near-").tempdir_in(&here).unwrap();
        std::fs::copy(&file, near.path().join(file.file_name().unwrap())).unwrap();
        let relative = PathBuf::from(near.path().file_name().unwrap());
        assert!(relative.is_dir());
        assert_eq!(find_in(name, [relative, PathBuf::from(".")].into_iter()), None);
    }

    #[tokio::test]
    async fn the_temp_folder_is_removed_after_success_and_after_failure() {
        let tools = tempfile::tempdir().unwrap();
        let schema = serde_json::json!({ "type": "object" });
        let ok = fake_claude(tools.path(), r#"{"type":"result","is_error":false,"structured_output":{"ok":true}}"#);
        let v = run_claude_cli(&ok, None, "read", &["AQID".into()], &schema, Arc::new(Notify::new())).await.unwrap();
        assert_eq!(v, serde_json::json!({ "ok": true }));
        let ran_in = std::fs::read_to_string(tools.path().join("ran-in.txt")).unwrap();
        let ran_in = PathBuf::from(ran_in.trim());
        assert!(ran_in.file_name().unwrap().to_string_lossy().starts_with("tab-editor-ai-"));
        assert!(!ran_in.exists(), "the workspace is gone after success");

        let bad = fake_claude(tools.path(), r#"{"type":"result","is_error":true,"result":"Not logged in"}"#);
        let e = run_claude_cli(&bad, None, "read", &["AQ==".into()], &schema, Arc::new(Notify::new())).await.unwrap_err();
        assert_eq!(e, "Claude Code: Not logged in");
        let ran_in = PathBuf::from(std::fs::read_to_string(tools.path().join("ran-in.txt")).unwrap().trim());
        assert!(!ran_in.exists(), "the workspace is gone after failure");
    }
}
