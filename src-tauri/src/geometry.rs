//! Desktop only: window sizes, saved soon after each change.
//! The window-state plugin saves only on a clean exit, which closing to the tray, logging out or a kill never reach.

use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;
use tauri::{AppHandle, LogicalSize, Manager, Runtime, Window, WindowEvent};
use tauri_plugin_window_state::{AppHandleExt, StateFlags};

const FLAGS: StateFlags = StateFlags::SIZE.union(StateFlags::POSITION).union(StateFlags::MAXIMIZED);
const SETTLE: Duration = Duration::from_millis(500);
const MAIN: &str = "main";
const MINI: &str = "mini";
const MINI_FILE: &str = "mini-size.json";

static MAIN_CHANGES: AtomicU64 = AtomicU64::new(0);
static MINI_CHANGES: AtomicU64 = AtomicU64::new(0);

/// The mini window keeps its own size file: the plugin would also restore its place, which belongs bottom right.
pub fn plugin<R: Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri_plugin_window_state::Builder::default().with_state_flags(FLAGS).with_denylist(&[MINI]).build()
}

pub fn on_window_event<R: Runtime>(window: &Window<R>, event: &WindowEvent) {
    if !matches!(event, WindowEvent::Resized(_) | WindowEvent::Moved(_)) {
        return;
    }
    let app = window.app_handle().clone();
    match window.label() {
        MAIN => after_settle(&MAIN_CHANGES, move || {
            let _ = app.save_window_state(FLAGS);
        }),
        MINI => {
            let (WindowEvent::Resized(size), Ok(scale)) = (event, window.scale_factor()) else { return };
            let size = size.to_logical::<f64>(scale);
            if crate::mini_fit::by_hand((size.width, size.height)) {
                after_settle(&MINI_CHANGES, move || save_mini(&app, size));
            }
        }
        _ => {}
    }
}

/// The mini window's last size in logical pixels, if it has one.
pub fn mini_size<R: Runtime>(app: &AppHandle<R>) -> Option<(f64, f64)> {
    let path = app.path().app_config_dir().ok()?.join(MINI_FILE);
    let (w, h): (f64, f64) = serde_json::from_slice(&std::fs::read(path).ok()?).ok()?;
    (w > 0.0 && h > 0.0).then_some((w, h))
}

fn save_mini<R: Runtime>(app: &AppHandle<R>, size: LogicalSize<f64>) {
    let Ok(dir) = app.path().app_config_dir() else { return };
    if size.width < 1.0 || size.height < 1.0 {
        return;
    }
    let _ = std::fs::create_dir_all(&dir);
    let _ = std::fs::write(dir.join(MINI_FILE), serde_json::to_vec(&(size.width, size.height)).unwrap_or_default());
}

/// Runs `save` once the window has been still for SETTLE, so a drag writes the file once.
fn after_settle(changes: &'static AtomicU64, save: impl FnOnce() + Send + 'static) {
    let change = changes.fetch_add(1, Ordering::Relaxed) + 1;
    std::thread::spawn(move || {
        std::thread::sleep(SETTLE);
        if changes.load(Ordering::Relaxed) == change {
            save();
        }
    });
}
