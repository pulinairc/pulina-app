//! Linux with NVIDIA: WebKit keeps up to 256 MB of drawing data on the card per window and hands it back too late.
//! Drawn by the processor, the card only holds the finished page.

use crate::video::nvidia;

const CPU_DRAWING: &str = "WEBKIT_SKIA_ENABLE_CPU_RENDERING";

/// Before any thread or window exists. A value set by the person wins; 0 draws on the card again.
pub fn apply() {
    if nvidia() && std::env::var_os(CPU_DRAWING).is_none() {
        // SAFETY: called first thing in run(), with no other threads yet.
        unsafe { std::env::set_var(CPU_DRAWING, "1") };
    }
}
