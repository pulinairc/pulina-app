//! AI features through the user's own OpenRouter key. Only the summary model can be changed in Settings.

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::io::Write;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const API: &str = "https://openrouter.ai/api/v1";
// Picked on 13.11.2026 from the cheapest models: right on every case of the reply test set, three runs in a row.
const MODEL: &str = "google/gemini-2.5-flash-lite";
const TIMEOUT: Duration = Duration::from_secs(15);
const ANSWER_TOKENS: u32 = 8;
const REPLY_SYSTEM: &str = "You match IRC replies to the earlier message they answer. Reply with a single number.";
// The default when the user has not chosen a model in Settings.
const SUMMARY_MODEL: &str = "google/gemini-3.8-flash";
const SUMMARY_TIMEOUT: Duration = Duration::from_secs(90);
// Room for the link markup; the app cuts the text itself at 500 shown characters.
const SUMMARY_TOKENS: u32 = 8000;
#[cfg(desktop)]
const BRIEF_TOKENS: u32 = 600;
// Added after the user's own prompt, which can be edited, so an edit never breaks the links.
const SUMMARY_FORMAT: &str = "Answer with one JSON object and nothing else, in this shape: \
{\"overview\": \"two or three sentences on the whole span\", \"parts\": [{\"label\": \"the part of the day, like Last night\", \
\"topics\": [{\"title\": \"a few words\", \"from\": 12, \"to\": 40, \"people\": [\"nick\"], \"summary\": \"two to four sentences\", \
\"points\": [{\"text\": \"a decision, plan or open question\", \"at\": 31}], \"quotes\": [17], \"heated\": false}]}]}. \
The numbers are message numbers: from is the topic's first message, to its last, and quotes are one or two messages that show the topic best, \
said well or funny. people are the nicks who carried the topic, most active first. Each point's at is the message it comes from. points may be empty. heated is true only for a real argument. \
Never write a message number inside the texts. \
Speak to the reader directly with the word for you in the summary's own language, never by their nick and never with the English word in another language.";

#[derive(Deserialize)]
pub struct ChatLine {
    pub nick: String,
    pub text: String,
}

/// A message to summarize, with its time as the reader would say it.
#[derive(Deserialize)]
pub struct SummaryLine {
    pub at: String,
    pub nick: String,
    pub text: String,
}

/// What a working key may still spend, in US dollars of OpenRouter credit.
#[derive(Serialize)]
pub struct KeyInfo {
    pub usage: f64,
    pub limit: Option<f64>,
    pub limit_remaining: Option<f64>,
    pub limit_reset: Option<String>,
}

/// The error for a key OpenRouter turned down, told apart from a network failure.
pub const KEY_REJECTED: &str = "rejected";

/// Whether OpenRouter accepts the key, and its spending limit.
pub async fn check_key(key: &str) -> Result<KeyInfo, String> {
    let res = client(TIMEOUT)?.get(format!("{API}/key")).bearer_auth(key).send().await.map_err(|e| format!("OpenRouter: {e}"))?;
    let status = res.status();
    if status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN {
        return Err(KEY_REJECTED.into());
    }
    if !status.is_success() {
        return Err(format!("OpenRouter: {status}"));
    }
    let json: Value = res.json().await.map_err(|e| format!("OpenRouter: {e}"))?;
    Ok(key_info(&json))
}

fn key_info(json: &Value) -> KeyInfo {
    let data = &json["data"];
    KeyInfo {
        usage: data["usage"].as_f64().unwrap_or(0.0),
        limit: data["limit"].as_f64(),
        limit_remaining: data["limit_remaining"].as_f64(),
        limit_reset: data["limit_reset"].as_str().map(str::to_owned),
    }
}

/// Which of `lines` (oldest first) by `to` the message from `from` answers, as an index into `lines`.
pub async fn reply_target(key: &str, lines: &[ChatLine], from: &str, to: &str, text: &str) -> Result<Option<usize>, String> {
    let choices = choices(lines, to);
    if choices.len() < 2 {
        return Ok(choices.first().copied());
    }
    let body = json!({
        "model": MODEL,
        "messages": [{ "role": "system", "content": REPLY_SYSTEM }, { "role": "user", "content": reply_prompt(lines, &choices, from, to, text) }],
        "max_tokens": ANSWER_TOKENS,
        "temperature": 0,
    });
    let answer = complete(key, &body, TIMEOUT, "reply").await?;
    Ok(picked(&answer, &choices))
}

/// What the unread `lines` (oldest first) said, as text with `[phrase](N)` links to line N, counted from 1.
pub async fn summary(key: &str, model: &str, lines: &[SummaryLine], prompt: &str, now: &str) -> Result<String, String> {
    let model = model.trim();
    let body = json!({
        "model": if model.is_empty() { SUMMARY_MODEL } else { model },
        "messages": [{ "role": "user", "content": summary_prompt(lines, prompt, now) }],
        "max_tokens": SUMMARY_TOKENS,
        "temperature": 0.3,
        // A little thinking, to sort a long backlog by time and topic; none of it is shown.
        "reasoning": { "effort": "low", "exclude": true },
    });
    complete(key, &body, SUMMARY_TIMEOUT, "summary").await
}

/// A few sentences for the mini window, from text that already holds the prompt and the lines.
#[cfg(desktop)]
pub async fn brief(key: &str, model: &str, text: &str) -> Result<String, String> {
    let model = model.trim();
    let body = json!({
        "model": if model.is_empty() { SUMMARY_MODEL } else { model },
        "messages": [{ "role": "user", "content": text }],
        "max_tokens": BRIEF_TOKENS,
        "temperature": 0.3,
    });
    complete(key, &body, SUMMARY_TIMEOUT, "brief").await
}

fn summary_prompt(lines: &[SummaryLine], prompt: &str, now: &str) -> String {
    let rows: Vec<String> = lines.iter().enumerate().map(|(i, l)| format!("[{}] {} {}: {}", i + 1, l.at, l.nick, l.text)).collect();
    let span = match (lines.first(), lines.last()) {
        (Some(first), Some(last)) => format!(" They run from {} to {}.", first.at, last.at),
        _ => String::new(),
    };
    format!("{prompt}\n\n{SUMMARY_FORMAT}\n\nIt is now {now}.{span}\n\nMessages, oldest first:\n{}", rows.join("\n"))
}

/// The model's answer text, or OpenRouter's own error.
async fn complete(key: &str, body: &Value, timeout: Duration, job: &str) -> Result<String, String> {
    let res = client(timeout)?
        .post(format!("{API}/chat/completions"))
        .bearer_auth(key)
        .json(body)
        .send()
        .await
        .map_err(|e| format!("OpenRouter: {e}"))?;
    let status = res.status();
    let json: Value = res.json().await.map_err(|e| format!("OpenRouter: {e}"))?;
    if !status.is_success() {
        return Err(format!("OpenRouter: {}", json["error"]["message"].as_str().unwrap_or(status.as_str())));
    }
    record_usage(&json, job, body["model"].as_str().unwrap_or(""));
    Ok(json["choices"][0]["message"]["content"].as_str().unwrap_or("").trim().to_owned())
}

fn usage_line(json: &Value, job: &str, requested_model: &str, ts_ms: i64) -> Option<String> {
    let usage = &json["usage"];
    let prompt = usage["prompt_tokens"].as_i64().unwrap_or(0).max(0);
    let output = usage["completion_tokens"].as_i64().unwrap_or(0).max(0);
    let cache_read = usage["prompt_tokens_details"]["cached_tokens"].as_i64().unwrap_or(0).max(0);
    if prompt == 0 && output == 0 && cache_read == 0 {
        return None;
    }
    let input = (prompt - cache_read).max(0);
    let usd = usage["cost"].as_f64().unwrap_or(0.0).max(0.0);
    let model = json["model"].as_str().filter(|s| !s.is_empty()).unwrap_or(requested_model);
    let id = json["id"].as_str().filter(|s| !s.is_empty()).map(str::to_owned).unwrap_or_else(|| format!("{job}-{ts_ms}"));
    serde_json::to_string(&json!({
        "ts": ts_ms,
        "id": id,
        "provider": "openrouter",
        "model": model,
        "input": input,
        "output": output,
        "cache_read": cache_read,
        "cache_write": 0,
        "usd": usd,
        "job": job,
        "project": "lobby",
        "who": "you",
    }))
    .ok()
}

fn record_usage(json: &Value, job: &str, requested_model: &str) {
    let ts_ms = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0);
    let Some(line) = usage_line(json, job, requested_model, ts_ms) else {
        return;
    };
    let dir = crate::config::dir();
    let _ = std::fs::create_dir_all(&dir);
    if let Ok(mut file) = std::fs::OpenOptions::new().create(true).append(true).open(dir.join("ai-usage.jsonl")) {
        let _ = writeln!(file, "{line}");
    }
}

fn client(timeout: Duration) -> Result<reqwest::Client, String> {
    lobby_core::http().timeout(timeout).build().map_err(|e| e.to_string())
}

/// The lines `to` wrote, as indexes.
fn choices(lines: &[ChatLine], to: &str) -> Vec<usize> {
    lines.iter().enumerate().filter(|(_, l)| l.nick.eq_ignore_ascii_case(to)).map(|(i, _)| i).collect()
}

fn reply_prompt(lines: &[ChatLine], choices: &[usize], from: &str, to: &str, text: &str) -> String {
    let rows: Vec<String> = lines.iter().enumerate().map(|(i, l)| format!("[{}] {}: {}", i + 1, l.nick, l.text)).collect();
    let options: Vec<String> = choices.iter().map(|i| (i + 1).to_string()).collect();
    format!(
        "IRC chat, oldest first:\n{}\n\nNew message from {from} to {to}: \"{text}\"\n\nWhich message by {to} is {from} answering? Choose from: {}. Reply with the number only.",
        rows.join("\n"),
        options.join(", ")
    )
}

/// The answer's number, when it is one of the choices.
fn picked(answer: &str, choices: &[usize]) -> Option<usize> {
    let digits: String = answer.chars().skip_while(|c| !c.is_ascii_digit()).take_while(char::is_ascii_digit).collect();
    let n: usize = digits.parse().ok()?;
    choices.iter().copied().find(|&i| i + 1 == n)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(nick: &str, text: &str) -> ChatLine {
        ChatLine { nick: nick.into(), text: text.into() }
    }

    #[test]
    fn offers_only_the_addressed_nicks_lines() {
        let lines = [line("otso", "levy"), line("kaisla", "mikä?"), line("Otso", "palaveri")];
        assert_eq!(choices(&lines, "otso"), vec![0, 2]);
        let p = reply_prompt(&lines, &[0, 2], "kaisla", "otso", "hyvä levy");
        assert!(p.contains("[2] kaisla: mikä?") && p.contains("Choose from: 1, 3."));
    }

    #[test]
    fn reads_the_number_and_refuses_other_lines() {
        assert_eq!(picked("3", &[0, 2]), Some(2));
        assert_eq!(picked(" [1]\n", &[0, 2]), Some(0));
        assert_eq!(picked("2", &[0, 2]), None);
        assert_eq!(picked("none", &[0, 2]), None);
    }

    #[test]
    fn numbers_the_lines_after_the_users_prompt() {
        let lines = [SummaryLine { at: "14.32".into(), nick: "sumu".into(), text: "saunaa?".into() }];
        let p = summary_prompt(&lines, "Summarize for rolle.", "Tue 16.05");
        assert!(p.starts_with("Summarize for rolle.\n\n"));
        assert!(p.contains("\"topics\"") && p.contains("It is now Tue 16.05.") && p.ends_with("[1] 14.32 sumu: saunaa?"));
        assert!(p.contains("They run from 14.32 to 14.32."));
    }

    #[test]
    fn reads_the_keys_spending_limit() {
        let info = key_info(&json!({ "data": { "usage": 0.25, "limit": 10, "limit_remaining": 9.75, "limit_reset": "monthly" } }));
        assert_eq!(
            (info.usage, info.limit, info.limit_remaining, info.limit_reset.as_deref()),
            (0.25, Some(10.0), Some(9.75), Some("monthly"))
        );
        let open = key_info(&json!({ "data": { "usage": 1.5, "limit": null, "limit_remaining": null } }));
        assert_eq!((open.limit, open.limit_remaining), (None, None));
    }

    #[test]
    fn formats_openrouter_usage_jsonl_line() {
        let resp = json!({
            "id": "gen-123",
            "model": "google/gemini-3.8-flash",
            "usage": {
                "prompt_tokens": 1200,
                "completion_tokens": 300,
                "prompt_tokens_details": { "cached_tokens": 200 },
                "cost": 0.0012
            }
        });
        let raw = usage_line(&resp, "summary", "fallback", 1_796_499_000_000).unwrap();
        let v: Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(v["id"], "gen-123");
        assert_eq!(v["provider"], "openrouter");
        assert_eq!(v["model"], "google/gemini-3.8-flash");
        assert_eq!(v["input"], 1000);
        assert_eq!(v["output"], 300);
        assert_eq!(v["cache_read"], 200);
        assert_eq!(v["job"], "summary");
        assert_eq!(v["project"], "lobby");
        assert_eq!(v["who"], "you");
    }

    /// Asks OpenRouter for real, with the key in OPENROUTER_KEY_FILE: `cargo test -p lobby -- --ignored live`.
    #[tokio::test]
    #[ignore]
    async fn live_reply_target() {
        let key = std::fs::read_to_string(std::env::var("OPENROUTER_KEY_FILE").unwrap()).unwrap();
        let lines = [
            line("otso", "kuuntelin eilen sen vanhan levyn, kunnon nostatus"),
            line("kaisla", "mikä levy?"),
            line("otso", "pitää lähteä palaveriin 10 min päästä"),
        ];
        let got = reply_target(key.trim(), &lines, "kaisla", "otso", "no on kyl hyvä levy").await.unwrap();
        assert_eq!(got, Some(0));
        check_key(key.trim()).await.unwrap();
        let unread = [
            SummaryLine { at: "Tue 14.32".into(), nick: "sumu".into(), text: "kukkuu".into() },
            SummaryLine { at: "Tue 14.33".into(), nick: "sumu".into(), text: "lauantaina saunaa mun luona kuudelta, kuka tulee?".into() },
            SummaryLine { at: "Tue 14.34".into(), nick: "otso".into(), text: "mä! tuon makkarat".into() },
            SummaryLine { at: "Tue 15.47".into(), nick: "veera".into(), text: "rolle: voisitko taas pyörittää kuvalatauksia?".into() },
        ];
        let text = summary(
            key.trim(),
            "",
            &unread,
            "Summarize these unread IRC messages for rolle in English, at most 500 characters.",
            "Tue 16.05",
        )
        .await
        .unwrap();
        println!("{text}");
        assert!(text.contains("](") && !text.is_empty());
        assert!(check_key("sk-or-v1-wrong").await.is_err());
    }
}
