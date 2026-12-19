//! The mini window's short summary, written by OpenRouter, a local model or Claude Code on this computer.

use crate::ai::{self, SummaryLine};
use serde_json::{Value, json};
use std::time::Duration;
use tokio::io::AsyncWriteExt;

const TIMEOUT: Duration = Duration::from_secs(120);
const LOCAL_ADDRESS: &str = "http://localhost:11434";
const LOCAL_MODEL: &str = "llama3.2";
const CLAUDE_MODEL: &str = "haiku";
const CLAUDE_EXE: &str = if cfg!(windows) { "claude.exe" } else { "claude" };

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Source {
    Openrouter,
    Local,
    Claude,
}

#[tauri::command]
pub async fn mini_summary(
    source: Source,
    key: String,
    model: String,
    address: String,
    lines: Vec<SummaryLine>,
    prompt: String,
) -> Result<String, String> {
    let text = brief_prompt(&lines, &prompt);
    let model = model.trim();
    match source {
        Source::Openrouter => ai::brief(&key, model, &text).await,
        Source::Local => local(address.trim(), model, &text).await,
        Source::Claude => claude(model, &text).await,
    }
}

fn brief_prompt(lines: &[SummaryLine], prompt: &str) -> String {
    let rows: Vec<String> = lines.iter().map(|l| format!("{} {}: {}", l.at, l.nick, l.text)).collect();
    format!("{prompt}\n\nMessages, oldest first:\n{}", rows.join("\n"))
}

/// Ollama, LM Studio, llama.cpp and the like all answer the OpenAI chat route.
async fn local(address: &str, model: &str, text: &str) -> Result<String, String> {
    let base = if address.is_empty() { LOCAL_ADDRESS } else { address }.trim_end_matches('/');
    let body = json!({
        "model": if model.is_empty() { LOCAL_MODEL } else { model },
        "messages": [{ "role": "user", "content": text }],
        "stream": false,
    });
    let client = lobby_core::http().timeout(TIMEOUT).build().map_err(|e| e.to_string())?;
    let res = client.post(format!("{base}/v1/chat/completions")).json(&body).send().await.map_err(|e| format!("{base}: {e}"))?;
    let status = res.status();
    let json: Value = res.json().await.map_err(|e| format!("{base}: {e}"))?;
    if !status.is_success() {
        return Err(format!("{base}: {}", json["error"]["message"].as_str().or(json["error"].as_str()).unwrap_or(status.as_str())));
    }
    Ok(json["choices"][0]["message"]["content"].as_str().unwrap_or("").trim().to_owned())
}

/// `claude -p` with its existing login; safe mode leaves out the user's hooks, MCP servers and CLAUDE.md.
async fn claude(model: &str, text: &str) -> Result<String, String> {
    let bin = claude_bin().ok_or("Claude Code is not installed on this computer")?;
    let mut child = tokio::process::Command::new(bin)
        .args(["-p", "--safe-mode", "--no-session-persistence", "--model", if model.is_empty() { CLAUDE_MODEL } else { model }])
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| format!("Claude Code: {e}"))?;
    if let Some(mut stdin) = child.stdin.take() {
        stdin.write_all(text.as_bytes()).await.map_err(|e| format!("Claude Code: {e}"))?;
    }
    let out = tokio::time::timeout(TIMEOUT, child.wait_with_output())
        .await
        .map_err(|_| "Claude Code took too long".to_owned())?
        .map_err(|e| format!("Claude Code: {e}"))?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr);
        let said = String::from_utf8_lossy(&out.stdout);
        return Err(format!("Claude Code: {}", if err.trim().is_empty() { said.trim() } else { err.trim() }));
    }
    Ok(String::from_utf8_lossy(&out.stdout).trim().to_owned())
}

/// Apps started from a desktop often lack the shell's PATH, so the usual install places are tried too.
fn claude_bin() -> Option<std::path::PathBuf> {
    let home = dirs::home_dir().unwrap_or_default();
    let usual = [home.join(".local/bin"), home.join(".claude/local"), "/opt/homebrew/bin".into(), "/usr/local/bin".into()];
    let path = std::env::var_os("PATH").unwrap_or_default();
    std::env::split_paths(&path).chain(usual).map(|d| d.join(CLAUDE_EXE)).find(|p| p.is_file())
}
