//! Runs a command-line tool with a time limit and a cancel signal. The tool (and, on Windows,
//! everything it started) is killed when either fires, so nothing is left running.

use std::path::Path;
use std::process::Stdio;
use std::sync::Arc;
use std::time::Duration;

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::process::Command;
use tokio::sync::Notify;

#[derive(Debug)]
pub struct Output {
    pub status: i32,
    pub stdout: String,
    pub stderr: String,
}

#[derive(Debug, PartialEq)]
pub enum RunError {
    NotFound,
    Spawn(String),
    Timeout,
    Cancelled,
}

/// A command with no console window on Windows.
pub fn command(program: &Path) -> Command {
    let mut cmd = Command::new(program);
    #[cfg(windows)]
    cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    // its own process group, so a kill reaches what it starts (an npm wrapper starts the real tool)
    #[cfg(unix)]
    cmd.process_group(0);
    cmd
}

/// A program of Windows itself, by its full path.
#[cfg(windows)]
fn system32(name: &str) -> std::path::PathBuf {
    std::path::PathBuf::from(std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into())).join("System32").join(name)
}

async fn kill_tree(child: &mut tokio::process::Child) {
    #[cfg(windows)]
    if let Some(pid) = child.id() {
        // a .cmd shim starts node, which starts the tool: end the whole tree
        let _ = command(&system32("taskkill.exe"))
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .await;
    }
    #[cfg(unix)]
    if let Some(pid) = child.id() {
        // the system call itself, for the group that `command` made: the `kill` program of some Linux systems
        // (procps 3.3.17, Ubuntu 22.04) takes "-<pid>" for its own group, which is the app's
        if let Some(group) = i32::try_from(pid).ok().filter(|g| *g > 1) {
            // SAFETY: killpg only takes two numbers
            unsafe { libc::killpg(group, libc::SIGKILL) };
        }
    }
    let _ = child.kill().await;
}

/// Runs `program args` in `cwd`, writing `stdin` to it, until it exits, the time runs out or
/// `cancel` is notified.
pub async fn run_with_timeout(
    program: &Path,
    args: &[String],
    cwd: Option<&Path>,
    stdin: &str,
    timeout: Duration,
    cancel: Arc<Notify>,
) -> Result<Output, RunError> {
    let mut cmd = command(program);
    cmd.args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    if let Some(dir) = cwd {
        cmd.current_dir(dir);
    }
    let mut child = cmd.spawn().map_err(|e| {
        if e.kind() == std::io::ErrorKind::NotFound { RunError::NotFound } else { RunError::Spawn(e.to_string()) }
    })?;

    if let Some(mut input) = child.stdin.take() {
        let text = stdin.to_owned();
        tokio::spawn(async move {
            let _ = input.write_all(text.as_bytes()).await;
            let _ = input.shutdown().await;
        });
    }
    let mut out = child.stdout.take().expect("stdout is piped");
    let mut err = child.stderr.take().expect("stderr is piped");
    let read_out = tokio::spawn(async move {
        let mut s = String::new();
        let _ = out.read_to_string(&mut s).await;
        s
    });
    let read_err = tokio::spawn(async move {
        let mut s = String::new();
        let _ = err.read_to_string(&mut s).await;
        s
    });

    let status = tokio::select! {
        status = child.wait() => status.map_err(|e| RunError::Spawn(e.to_string()))?,
        _ = tokio::time::sleep(timeout) => { kill_tree(&mut child).await; return Err(RunError::Timeout) }
        _ = cancel.notified() => { kill_tree(&mut child).await; return Err(RunError::Cancelled) }
    };
    Ok(Output {
        status: status.code().unwrap_or(-1),
        stdout: read_out.await.unwrap_or_default(),
        stderr: read_err.await.unwrap_or_default(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Instant;

    fn sleeper() -> (std::path::PathBuf, Vec<String>) {
        if cfg!(windows) {
            ("ping".into(), vec!["-n".into(), "30".into(), "127.0.0.1".into()])
        } else {
            ("sleep".into(), vec!["30".into()])
        }
    }

    #[tokio::test]
    async fn a_run_past_the_timeout_is_killed_and_reported() {
        let (p, a) = sleeper();
        let start = Instant::now();
        let r = run_with_timeout(&p, &a, None, "", Duration::from_millis(300), Arc::new(Notify::new())).await;
        assert_eq!(r.unwrap_err(), RunError::Timeout);
        assert!(start.elapsed() < Duration::from_secs(10));
    }

    #[tokio::test]
    async fn cancel_kills_the_running_child() {
        let (p, a) = sleeper();
        let cancel = Arc::new(Notify::new());
        let c = cancel.clone();
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(200)).await;
            c.notify_one();
        });
        let start = Instant::now();
        let r = run_with_timeout(&p, &a, None, "", Duration::from_secs(60), cancel).await;
        assert_eq!(r.unwrap_err(), RunError::Cancelled);
        assert!(start.elapsed() < Duration::from_secs(10));
    }

    /// The tool behind a wrapper script is stopped too, and nothing else is: this very test goes on.
    #[cfg(unix)]
    #[tokio::test]
    async fn what_the_tool_started_is_killed_with_it() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("pid");
        let script = format!("sleep 30 & echo $! > '{}'; wait", file.display());
        let r = run_with_timeout(Path::new("sh"), &["-c".into(), script], None, "", Duration::from_millis(700), Arc::new(Notify::new())).await;
        assert_eq!(r.unwrap_err(), RunError::Timeout);
        let pid: i32 = std::fs::read_to_string(&file).unwrap().trim().parse().unwrap();
        for _ in 0..50 {
            // gone, or only waiting to be collected
            let state = std::process::Command::new("ps").args(["-o", "stat=", "-p", &pid.to_string()]).output().unwrap();
            let state = String::from_utf8_lossy(&state.stdout).trim().to_string();
            if state.is_empty() || state.starts_with('Z') {
                return;
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        panic!("the inner program is still running");
    }

    #[tokio::test]
    async fn a_missing_program_is_reported_as_not_found() {
        let r = run_with_timeout(Path::new("tab-editor-no-such-tool-xyz"), &[], None, "", Duration::from_secs(5), Arc::new(Notify::new())).await;
        assert_eq!(r.unwrap_err(), RunError::NotFound);
    }
}
