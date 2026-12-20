//! The AI service: answers a built-in plugin's request (a prompt, images and a JSON Schema) through
//! the user's own subscription CLI (Claude Code, Codex) or an API key kept in the OS credential store.

pub mod api;
pub mod cli;
pub mod keys;
pub mod run;

use std::collections::HashMap;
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
}

fn find(tool: &str) -> Option<PathBuf> {
    which::which(tool).ok()
}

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

fn run_error(e: RunError, missing: &str, name: &str) -> String {
    match e {
        RunError::NotFound => missing.into(),
        RunError::Timeout => format!("{name} took longer than 3 minutes and was stopped."),
        RunError::Cancelled => "Cancelled.".into(),
        RunError::Spawn(m) => format!("{name} could not be started: {m}"),
    }
}

fn last_lines(text: &str) -> String {
    let lines: Vec<&str> = text.lines().filter(|l| !l.trim().is_empty()).collect();
    lines[lines.len().saturating_sub(3)..].join(" ")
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

fn claude_prompt(prompt: &str, count: usize) -> String {
    if count == 0 {
        return prompt.to_string();
    }
    let names: Vec<String> = (1..=count).map(|i| format!("image-{i}.png")).collect();
    format!("{prompt}\n\nThe images are the files {} in the current folder, in that order. Read each of them with the Read tool.", names.join(", "))
}

/// The Claude Code route, with `program` the tool to run (found on PATH in the app, a stand-in in tests).
pub async fn run_claude_cli(program: &Path, model: Option<&str>, prompt: &str, images: &[Vec<u8>], schema: &Value, cancel: Arc<Notify>) -> Result<Value, String> {
    let (dir, _) = workspace(images, schema)?;
    let args = cli::claude_args(&schema.to_string(), model);
    let out = run_with_timeout(program, &args, Some(dir.path()), &claude_prompt(prompt, images.len()), RUN_TIMEOUT, cancel)
        .await
        .map_err(|e| run_error(e, CLAUDE_MISSING, "Claude Code"))?;
    match cli::parse_claude_output(&out.stdout) {
        Ok(v) => Ok(v),
        Err(_) if out.status != 0 && !out.stderr.trim().is_empty() => Err(format!("Claude Code failed: {}", last_lines(&out.stderr))),
        Err(e) => Err(e),
    }
}

async fn run_codex_cli(program: &Path, model: Option<&str>, prompt: &str, images: &[Vec<u8>], schema: &Value, cancel: Arc<Notify>) -> Result<Value, String> {
    if !codex_signed_in(program).await {
        return Err(CODEX_SIGNED_OUT.into());
    }
    let (dir, paths) = workspace(images, schema)?;
    let args = cli::codex_args(dir.path(), &paths, model);
    let out = run_with_timeout(program, &args, Some(dir.path()), prompt, RUN_TIMEOUT, cancel)
        .await
        .map_err(|e| run_error(e, CODEX_MISSING, "Codex"))?;
    match std::fs::read_to_string(dir.path().join("answer.json")) {
        Ok(text) => cli::parse_codex_answer(&text),
        Err(_) if !out.stderr.trim().is_empty() => Err(format!("Codex failed: {}", last_lines(&out.stderr))),
        Err(_) => Err("Codex gave no answer.".into()),
    }
}

async fn dispatch(args: &AiRunArgs, images: &[Vec<u8>], cancel: Arc<Notify>) -> Result<Value, String> {
    let model = args.config.model.as_deref().filter(|m| !m.trim().is_empty());
    match (args.config.provider.as_str(), args.config.mode.as_str()) {
        ("claude", "cli") => {
            let program = find("claude").ok_or_else(|| CLAUDE_MISSING.to_string())?;
            run_claude_cli(&program, model, &args.prompt, images, &args.schema, cancel).await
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
    let images = decode_images(&args.images)?;
    let cancel = Arc::new(Notify::new());
    {
        let mut running = state.running.lock().map_err(|_| "The AI service is not available.".to_string())?;
        if !running.is_empty() {
            return Err("Another AI request is still running.".into());
        }
        running.insert(args.id.clone(), cancel.clone());
    }
    let result = dispatch(&args, &images, cancel).await;
    if let Ok(mut running) = state.running.lock() {
        running.remove(&args.id);
    }
    result
}

pub fn cancel(state: &AiState, id: &str) {
    if let Some(n) = state.running.lock().ok().and_then(|r| r.get(id).cloned()) {
        n.notify_one();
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

    #[tokio::test]
    async fn the_temp_folder_is_removed_after_success_and_after_failure() {
        let tools = tempfile::tempdir().unwrap();
        let schema = serde_json::json!({ "type": "object" });
        let ok = fake_claude(tools.path(), r#"{"type":"result","is_error":false,"structured_output":{"ok":true}}"#);
        let v = run_claude_cli(&ok, None, "read", &[vec![1, 2, 3]], &schema, Arc::new(Notify::new())).await.unwrap();
        assert_eq!(v, serde_json::json!({ "ok": true }));
        let ran_in = std::fs::read_to_string(tools.path().join("ran-in.txt")).unwrap();
        let ran_in = PathBuf::from(ran_in.trim());
        assert!(ran_in.file_name().unwrap().to_string_lossy().starts_with("tab-editor-ai-"));
        assert!(!ran_in.exists(), "the workspace is gone after success");

        let bad = fake_claude(tools.path(), r#"{"type":"result","is_error":true,"result":"Not logged in"}"#);
        let e = run_claude_cli(&bad, None, "read", &[vec![1]], &schema, Arc::new(Notify::new())).await.unwrap_err();
        assert_eq!(e, "Claude Code: Not logged in");
        let ran_in = PathBuf::from(std::fs::read_to_string(tools.path().join("ran-in.txt")).unwrap().trim());
        assert!(!ran_in.exists(), "the workspace is gone after failure");
    }
}
