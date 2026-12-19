//! A request body that reports how many of its bytes have gone out, for an upload's progress bar.

use std::sync::Arc;

/// Called with the bytes handed to the connection so far.
pub type Progress = Arc<dyn Fn(u64) + Send + Sync>;

/// Small enough for a smooth bar, big enough to cost nothing.
const PIECE: usize = 64 * 1024;

/// No one is watching.
pub fn unwatched() -> Progress {
    Arc::new(|_| {})
}

/// The bytes as a stream of pieces; each piece is counted as the connection takes it.
pub fn body(bytes: Vec<u8>, progress: Progress) -> reqwest::Body {
    let total = bytes.len();
    let pieces = (0..total).step_by(PIECE).map(move |start| {
        let end = (start + PIECE).min(total);
        progress(end as u64);
        Ok::<_, std::io::Error>(bytes[start..end].to_vec())
    });
    reqwest::Body::wrap_stream(futures_util::stream::iter(pieces))
}
