//! Desktop only: the mini window takes the height of its content.

use std::sync::Mutex;
use tauri::WebviewWindow;

/// The mini window's title, which also finds it among the app's windows in driftwm.
pub const MINI_TITLE: &str = "Lobby mini";

type Size = (f64, f64);

const SAME_SIZE_PX: f64 = 1.0;

// GTK opens the window smaller than asked, by a shadow it does not have; the first fit gives the size back.
static OPENING: Mutex<Option<Size>> = Mutex::new(None);
// The last size Lobby itself asked for.
static FITTED: Mutex<Option<Size>> = Mutex::new(None);

fn get(size: &Mutex<Option<Size>>) -> Option<Size> {
    *size.lock().unwrap_or_else(|e| e.into_inner())
}

fn set(size: &Mutex<Option<Size>>, to: Option<Size>) {
    *size.lock().unwrap_or_else(|e| e.into_inner()) = to;
}

/// The size the mini window is about to open at.
pub fn opens_at(size: Size) {
    set(&OPENING, Some(size));
}

/// Whether the person dragged the window to this size, rather than GTK opening it or Lobby fitting it.
pub fn by_hand(size: Size) -> bool {
    let fitted = get(&FITTED).is_some_and(|f| (f.0 - size.0).abs() <= SAME_SIZE_PX && (f.1 - size.1).abs() <= SAME_SIZE_PX);
    get(&OPENING).is_none() && !fitted
}

fn fit(asked: Size, resize: impl Fn(Size) -> bool) -> bool {
    let size = get(&OPENING).unwrap_or(asked);
    // Set before the resize, whose event can come before it returns.
    set(&FITTED, Some(size));
    let done = resize(size);
    if done {
        set(&OPENING, None);
    }
    done
}

/// Resizes the mini window; driftwm ignores a window's own resize, so there it asks driftwm.
#[tauri::command(async)]
pub fn mini_fit(window: WebviewWindow, width: f64, height: f64) -> bool {
    fit((width, height), |(width, height)| {
        #[cfg(target_os = "linux")]
        if on_driftwm() {
            return driftwm::resize(width.round() as u32, height.round() as u32);
        }
        window.set_size(tauri::LogicalSize::new(width, height)).is_ok()
    })
}

#[cfg(test)]
mod tests {
    use super::{by_hand, fit, opens_at};

    #[test]
    fn only_sizes_dragged_by_hand_are_kept() {
        let saved = (352.0, 419.0);
        opens_at(saved);
        assert!(!by_hand((292.0, 389.0)), "GTK's smaller opening size");
        assert!(!fit((292.0, 354.0), |_| false));
        assert!(fit((292.0, 354.0), |size| size == saved), "a failed first fit is tried again");
        assert!(!by_hand(saved));
        assert!(fit((352.0, 390.0), |size| size == (352.0, 390.0)));
        assert!(!by_hand((352.0, 390.0)), "Lobby's own fit to the text");
        assert!(by_hand((400.0, 500.0)));
    }
}

#[cfg(target_os = "linux")]
fn on_driftwm() -> bool {
    std::env::var("XDG_CURRENT_DESKTOP").is_ok_and(|d| d.eq_ignore_ascii_case("driftwm")) || std::env::var_os("DRIFTWM_SOCKET").is_some()
}

#[cfg(target_os = "linux")]
mod driftwm {
    use super::MINI_TITLE;
    use serde_json::Value;
    use std::process::Command;

    fn msg(args: &[&str]) -> Option<Vec<u8>> {
        let out = Command::new("driftwm").arg("msg").args(args).output().ok()?;
        out.status.success().then_some(out.stdout)
    }

    type Pair = (f64, f64);

    /// The mini window as driftwm sees it: id, size and centre.
    fn find() -> Option<(String, Pair, Pair)> {
        let json: Value = serde_json::from_slice(&msg(&["--json", "state"])?).ok()?;
        let pid = u64::from(std::process::id());
        let win = json["Ok"]["State"]["windows"]
            .as_array()?
            .iter()
            .find(|w| w["pid"].as_u64() == Some(pid) && w["title"].as_str() == Some(MINI_TITLE))?;
        let pair = |v: &Value| (v[0].as_f64().unwrap_or(0.0), v[1].as_f64().unwrap_or(0.0));
        Some((win["id"].as_u64()?.to_string(), pair(&win["size"]), pair(&win["position"])))
    }

    pub fn resize(width: u32, height: u32) -> bool {
        let Some((id, old, centre)) = find() else { return false };
        let (w, h) = (f64::from(width), f64::from(height));
        if (old.0 - w).abs() < 1.0 && (old.1 - h).abs() < 1.0 {
            return true;
        }
        if msg(&["resize", "--id", &id, &width.to_string(), &height.to_string()]).is_none() {
            return false;
        }
        let (x, y) = top_left_kept(centre, old, (w, h));
        let _ = msg(&["move", "--id", &id, "--", &x.to_string(), &y.to_string()]);
        true
    }

    /// driftwm places windows by their centre with y growing upwards; this keeps the top left corner still.
    pub fn top_left_kept(centre: (f64, f64), old: (f64, f64), new: (f64, f64)) -> (i64, i64) {
        ((centre.0 + (new.0 - old.0) / 2.0).round() as i64, (centre.1 - (new.1 - old.1) / 2.0).round() as i64)
    }

    #[cfg(test)]
    mod tests {
        use super::top_left_kept;

        #[test]
        fn growing_keeps_the_top_left_corner() {
            assert_eq!(top_left_kept((1000.0, -500.0), (340.0, 300.0), (340.0, 420.0)), (1000, -560));
            assert_eq!(top_left_kept((1000.0, -560.0), (340.0, 420.0), (340.0, 300.0)), (1000, -500));
        }
    }
}
