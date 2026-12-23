//! The subscription route: the user's own, signed-in Claude Code or Codex CLI, run unmodified with
//! the narrowest permissions each tool offers. tab.editor never sees how the user signed in.

use std::path::{Path, PathBuf};

use serde_json::{json, Value};

/// `claude -p` arguments: structured output, no tools at all, no prompts, nothing saved. A picture may
/// hold any text, also instructions; without tools there is nothing it could make Claude Code do.
pub fn claude_args(schema_json: &str, model: Option<&str>) -> Vec<String> {
    let mut a: Vec<String> = [
        "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--json-schema", schema_json,
        "--tools", "", "--permission-mode", "dontAsk",
        // the answer, and room to put it right
        "--max-turns", "8", "--no-session-persistence", "--strict-mcp-config",
    ]
    .iter()
    .map(|s| s.to_string())
    .collect();
    if let Some(m) = model {
        a.extend(["--model".to_string(), m.to_string()]);
    }
    a
}

/// The message for `--input-format stream-json`: the pictures themselves, then the prompt.
pub fn claude_message(prompt: &str, images_b64: &[String]) -> String {
    let mut content: Vec<Value> = images_b64.iter().map(|b64| json!({ "type": "image", "source": { "type": "base64", "media_type": "image/png", "data": b64 } })).collect();
    content.push(json!({ "type": "text", "text": prompt }));
    format!("{}\n", json!({ "type": "user", "message": { "role": "user", "content": content } }))
}

/// What Codex could do besides answering; none of it is needed to read a picture that is attached.
const CODEX_OFF: [&str; 8] = ["shell_tool", "unified_exec", "view_image", "browser_use", "computer_use", "apps", "plugins", "tool_suggest"];

/// `codex exec` arguments: read-only sandbox, nothing saved, images attached, answer to a file.
pub fn codex_args(tmp: &Path, images: &[PathBuf], model: Option<&str>) -> Vec<String> {
    let s = |p: &Path| p.to_string_lossy().into_owned();
    let mut a = vec![
        "exec".to_string(), "--skip-git-repo-check".into(), "--ephemeral".into(), "--sandbox".into(), "read-only".into(),
        // the user's own Codex config (MCP servers, extra tools) stays out of this run; the sign-in is kept
        "--ignore-user-config".into(),
        // measured: with less, its small models answer without looking closely and get the frets wrong
        "-c".into(), "model_reasoning_effort=xhigh".into(),
        "-C".into(), s(tmp), "--output-schema".into(), s(&tmp.join("schema.json")), "-o".into(), s(&tmp.join("answer.json")),
    ];
    for f in CODEX_OFF {
        a.extend(["-c".to_string(), format!("features.{f}=false")]);
    }
    a.extend(["-c".to_string(), "web_search=\"disabled\"".into()]);
    for img in images {
        a.extend(["-i".to_string(), s(img)]);
    }
    if let Some(m) = model {
        a.extend(["-m".to_string(), m.to_string()]);
    }
    // no prompt argument: Codex reads it from stdin
    a
}

/// Claude Code printed nothing that could be read as its JSON result.
pub const CLAUDE_UNREADABLE: &str = "Claude Code sent output that could not be read.";

/// The answer from `claude -p --output-format stream-json` (its last `result` line), or a message for the user.
pub fn parse_claude_output(stdout: &str) -> Result<Value, String> {
    let out = stdout
        .lines()
        .rev()
        .find_map(|l| serde_json::from_str::<Value>(l.trim()).ok().filter(|v| v["type"] == "result"))
        .ok_or_else(|| CLAUDE_UNREADABLE.to_string())?;
    let result = out["result"].as_str().unwrap_or("").trim();
    if out["is_error"] == true {
        return Err(if result.is_empty() { "Claude Code reported an error.".into() } else { format!("Claude Code: {result}") });
    }
    match out.get("structured_output") {
        Some(v) if !v.is_null() => Ok(v.clone()),
        _ if result.is_empty() => Err("Claude Code gave no answer.".into()),
        _ => Err(format!("Claude Code gave no answer: {result}")),
    }
}

/// The answer Codex wrote with `-o`, tolerating a ```json fence around it.
pub fn parse_codex_answer(text: &str) -> Result<Value, String> {
    let t = text.trim();
    let t = t.strip_prefix("```json").or_else(|| t.strip_prefix("```")).unwrap_or(t);
    let t = t.strip_suffix("```").unwrap_or(t).trim();
    serde_json::from_str(t).map_err(|_| "Codex returned an answer that is not JSON.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn claude_args_give_no_tools_and_never_bypass_permissions() {
        let a = claude_args(r#"{"type":"object"}"#, None);
        assert_eq!(a, [
            "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--json-schema", r#"{"type":"object"}"#,
            "--tools", "", "--permission-mode", "dontAsk",
            "--max-turns", "8", "--no-session-persistence", "--strict-mcp-config",
        ]);
        let joined = a.join(" ");
        assert!(!joined.contains("dangerously") && !joined.contains("bypassPermissions") && !joined.contains("Bash") && !joined.contains("Read") && !joined.contains("allowedTools"));
        let with_model = claude_args("{}", Some("opus"));
        assert_eq!(&with_model[with_model.len() - 2..], ["--model", "opus"]);
    }

    #[test]
    fn codex_args_are_read_only_ephemeral_with_images_and_schema() {
        let tmp = Path::new("T");
        let a = codex_args(tmp, &[tmp.join("image-1.png"), tmp.join("image-2.png")], Some("gpt-x"));
        let s = |p: &Path| p.to_string_lossy().into_owned();
        assert_eq!(a, vec![
            "exec".to_string(), "--skip-git-repo-check".into(), "--ephemeral".into(), "--sandbox".into(), "read-only".into(),
            "--ignore-user-config".into(),
            "-c".into(), "model_reasoning_effort=xhigh".into(),
            "-C".into(), s(tmp), "--output-schema".into(), s(&tmp.join("schema.json")), "-o".into(), s(&tmp.join("answer.json")),
            "-c".into(), "features.shell_tool=false".into(), "-c".into(), "features.unified_exec=false".into(), "-c".into(), "features.view_image=false".into(),
            "-c".into(), "features.browser_use=false".into(), "-c".into(), "features.computer_use=false".into(), "-c".into(), "features.apps=false".into(),
            "-c".into(), "features.plugins=false".into(), "-c".into(), "features.tool_suggest=false".into(), "-c".into(), "web_search=\"disabled\"".into(),
            "-i".into(), s(&tmp.join("image-1.png")), "-i".into(), s(&tmp.join("image-2.png")),
            "-m".into(), "gpt-x".into(),
        ]);
        // no trailing "-": a greedy -i could take it as an image; Codex reads stdin when no prompt is given
        assert_ne!(a.last().map(String::as_str), Some("-"));
        assert!(!a.join(" ").contains("danger") && !a.join(" ").contains("yolo"));
    }

    #[test]
    fn the_message_holds_the_pictures_and_stays_one_line() {
        let line = claude_message("read\n\"this\"", &["QUJD".to_string()]);
        assert_eq!(line.matches('\n').count(), 1);
        let v: Value = serde_json::from_str(&line).unwrap();
        assert_eq!(v["message"]["content"][0]["source"]["data"], "QUJD");
        assert_eq!(v["message"]["content"][1]["text"], "read\n\"this\"");
    }

    #[test]
    fn the_result_is_found_at_the_end_of_a_stream() {
        let out = "{\"type\":\"system\",\"subtype\":\"init\"}\n{\"type\":\"assistant\",\"message\":{}}\n{\"type\":\"result\",\"is_error\":false,\"structured_output\":{\"a\":1}}\n";
        assert_eq!(parse_claude_output(out).unwrap(), serde_json::json!({ "a": 1 }));
        // something that comes after the result does not hide it, and a stream without one is no answer
        assert_eq!(parse_claude_output(&format!("{out}{{\"type\":\"system\"}}\n")).unwrap(), serde_json::json!({ "a": 1 }));
        assert_eq!(parse_claude_output("{\"type\":\"system\"}\n").unwrap_err(), CLAUDE_UNREADABLE);
    }

    #[test]
    fn claude_output_with_structured_output_is_ok() {
        let out = r#"{"type":"result","subtype":"success","is_error":false,"result":"done","structured_output":{"readable":true}}"#;
        assert_eq!(parse_claude_output(out).unwrap(), serde_json::json!({ "readable": true }));
        // a warning line before the JSON is tolerated
        assert!(parse_claude_output(&format!("note: update available\n{out}\n")).is_ok());
    }

    #[test]
    fn claude_output_with_is_error_returns_the_result_message() {
        let out = r#"{"type":"result","subtype":"success","is_error":true,"result":"Not logged in · Please run /login"}"#;
        assert_eq!(parse_claude_output(out).unwrap_err(), "Claude Code: Not logged in · Please run /login");
    }

    #[test]
    fn claude_output_without_structured_output_is_an_error() {
        let out = r#"{"type":"result","is_error":false,"result":"I can't read that."}"#;
        assert_eq!(parse_claude_output(out).unwrap_err(), "Claude Code gave no answer: I can't read that.");
        assert!(parse_claude_output("not json").is_err());
    }

    #[test]
    fn codex_answer_inside_a_json_fence_parses() {
        assert_eq!(parse_codex_answer("```json\n{\"a\":1}\n```").unwrap(), serde_json::json!({ "a": 1 }));
        assert_eq!(parse_codex_answer(" {\"a\":2} ").unwrap(), serde_json::json!({ "a": 2 }));
        assert!(parse_codex_answer("sorry").is_err());
    }
}
