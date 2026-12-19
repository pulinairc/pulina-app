//! A file sent to lobby-server in pieces, and the progress the window shows while it goes.

use crate::remote::Remote;
use base64::Engine;
use lobby_core::counted::Progress;
use lobby_core::protocol::ClientMsg;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;
use tauri::{AppHandle, Emitter};

/// 1 MB a piece: the bar moves often, and a slow line still sends each well within the wait.
const PIECE: usize = 1024 * 1024;
const PIECE_WAIT: Duration = Duration::from_secs(60);
const EVENT: &str = "upload-progress";
const PERCENT: u64 = 100;

/// Each piece counts once lobby-server has it.
pub async fn send(remote: &Remote, bytes: &[u8], progress: &Progress) -> Result<(), String> {
    for piece in bytes.chunks(PIECE) {
        let data = base64::engine::general_purpose::STANDARD.encode(piece);
        let got = remote.request_within(PIECE_WAIT, |id| ClientMsg::UploadPart { id, data }).await?;
        progress(got.as_u64().unwrap_or_default());
    }
    Ok(())
}

/// Tells the window the bytes sent, once per percent so a big file does not flood it.
pub fn reporter(app: &AppHandle, total: usize) -> Progress {
    let app = app.clone();
    let total = total.max(1) as u64;
    let shown = AtomicU64::new(u64::MAX);
    Arc::new(move |sent| {
        let percent = sent.min(total) * PERCENT / total;
        if shown.swap(percent, Ordering::Relaxed) != percent {
            let _ = app.emit(EVENT, serde_json::json!({ "sent": sent, "total": total }));
        }
    })
}
