//! Desktop only: the tray icon, closing to the tray and the mini window.

use std::sync::Mutex;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder, Window, WindowEvent};

const TRAY_ID: &str = "lobby";
const MINI: &str = "mini";
const MAIN: &str = "main";
const MINI_SIZE: (f64, f64) = (340.0, 470.0);
const MINI_MARGIN: f64 = 16.0;
// See-through room around the card for its glow; mini.css pads the page by the same.
#[cfg(not(target_os = "macos"))]
const MINI_PAD: f64 = 24.0;
#[cfg(target_os = "macos")]
const MINI_PAD: f64 = 0.0;
// The tray icon's dot while something is for you: the mention colour.
const DOT_RGB: [u8; 3] = [0x5f, 0xe0, 0xb3];

const MENU_SHOW: &str = "tray-show";
const MENU_MINI: &str = "tray-mini";
const MENU_READ: &str = "tray-read";
const MENU_QUIT: &str = "tray-quit";

/// What the window's Settings decided; the page sends it at start and on each change.
#[derive(Clone, Copy, Default, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Prefs {
    tray: bool,
    close_to_tray: bool,
    mini_on_close: bool,
    mini_on_top: bool,
}

static PREFS: Mutex<Prefs> = Mutex::new(Prefs { tray: false, close_to_tray: false, mini_on_close: false, mini_on_top: true });
static ALERT: Mutex<bool> = Mutex::new(false);

fn prefs() -> Prefs {
    *PREFS.lock().unwrap_or_else(|e| e.into_inner())
}

#[tauri::command]
pub fn desk_prefs(app: AppHandle, prefs: Prefs) -> Result<(), String> {
    *PREFS.lock().unwrap_or_else(|e| e.into_inner()) = prefs;
    if !prefs.tray {
        app.remove_tray_by_id(TRAY_ID);
        return Ok(());
    }
    if app.tray_by_id(TRAY_ID).is_none() && tray_library() {
        build_tray(&app).map_err(|e| e.to_string())?;
    }
    if let Some(mini) = app.get_webview_window(MINI) {
        let _ = mini.set_always_on_top(prefs.mini_on_top);
    }
    Ok(())
}

/// The tray icon gets a dot while a highlight waits.
#[tauri::command]
pub fn tray_alert(app: AppHandle, on: bool) {
    *ALERT.lock().unwrap_or_else(|e| e.into_inner()) = on;
    refresh_tray(&app);
}

#[tauri::command]
pub fn show_main(app: AppHandle) {
    if let Some(w) = app.get_webview_window(MAIN) {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

#[tauri::command]
pub fn mini_toggle(app: AppHandle) -> Result<bool, String> {
    if let Some(mini) = app.get_webview_window(MINI) {
        mini.close().map_err(|e| e.to_string())?;
        set_mini_check(&app, false);
        let _ = app.emit("mini-wanted", false);
        return Ok(false);
    }
    open_mini(&app).map_err(|e| e.to_string())?;
    Ok(true)
}

#[tauri::command]
pub fn mini_open(app: AppHandle) -> Result<(), String> {
    if app.get_webview_window(MINI).is_some() {
        return Ok(());
    }
    open_mini(&app).map_err(|e| e.to_string())
}

fn open_mini(app: &AppHandle) -> tauri::Result<()> {
    let (width, height) = crate::geometry::mini_size(app).unwrap_or((MINI_SIZE.0 + 2.0 * MINI_PAD, MINI_SIZE.1 + 2.0 * MINI_PAD));
    crate::mini_fit::opens_at((width, height));
    let mini = WebviewWindowBuilder::new(app, MINI, WebviewUrl::App("mini.html".into()))
        .title(crate::mini_fit::MINI_TITLE)
        .inner_size(width, height)
        .decorations(false)
        .resizable(true)
        .skip_taskbar(true)
        .always_on_top(prefs().mini_on_top)
        .background_color(tauri::window::Color(0x16, 0x16, 0x18, 0))
        .transparent(true)
        // macOS draws its shadow around the rounded card; elsewhere the card's own glow room is see-through.
        .shadow(cfg!(target_os = "macos"));
    let mini = mini.build()?;
    // GTK keeps the first size as the least it accepts, which stops the window from shrinking to its content.
    #[cfg(target_os = "linux")]
    if let Ok(gtk_win) = mini.gtk_window() {
        use gtk::prelude::WidgetExt;
        gtk_win.set_size_request(1, 1);
    }
    // Bottom right of the screen, where minitokens sits; Wayland ignores it and places it itself.
    if let Ok(Some(monitor)) = mini.current_monitor() {
        let scale = monitor.scale_factor();
        let area = monitor.work_area();
        let x = area.position.x as f64 / scale + area.size.width as f64 / scale - width - MINI_MARGIN;
        let y = area.position.y as f64 / scale + area.size.height as f64 / scale - height - MINI_MARGIN;
        let _ = mini.set_position(tauri::LogicalPosition::new(x, y));
    }
    set_mini_check(app, true);
    // Only these two say what the person wants; a quit also destroys the window.
    let _ = app.emit("mini-wanted", true);
    Ok(())
}

fn set_mini_check(app: &AppHandle, on: bool) {
    let _ = app.emit("mini-shown", on);
    let Some(tray) = app.tray_by_id(TRAY_ID) else { return };
    let _ = tray.set_menu(tray_menu(app, on).ok());
}

/// The main window's close button: to the tray when that is on, else the app quits with it.
pub fn on_window_event(window: &Window, event: &WindowEvent) {
    let app = window.app_handle();
    if window.label() == MINI {
        if let WindowEvent::Destroyed = event {
            set_mini_check(app, false);
        }
        return;
    }
    if let WindowEvent::ThemeChanged(_) = event {
        refresh_tray(app);
        return;
    }
    let WindowEvent::CloseRequested { api, .. } = event else { return };
    let p = prefs();
    if p.tray && p.close_to_tray && app.tray_by_id(TRAY_ID).is_some() {
        api.prevent_close();
        let _ = window.hide();
        if p.mini_on_close {
            let _ = mini_open(app.clone());
        }
        return;
    }
    // The mini window alone would keep the app running with nothing behind it.
    if let Some(mini) = app.get_webview_window(MINI) {
        let _ = mini.destroy();
    }
}

// Linux loads the tray library at run time and panics without it, so it stays optional.
#[cfg(target_os = "linux")]
fn tray_library() -> bool {
    const DIRS: [&str; 4] = ["/usr/lib", "/usr/lib64", "/usr/lib/x86_64-linux-gnu", "/usr/lib/aarch64-linux-gnu"];
    const NAMES: [&str; 2] = ["libayatana-appindicator3.so.1", "libappindicator3.so.1"];
    DIRS.iter().any(|d| NAMES.iter().any(|n| std::path::Path::new(d).join(n).exists()))
}

#[cfg(not(target_os = "linux"))]
fn tray_library() -> bool {
    true
}

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let alert = *ALERT.lock().unwrap_or_else(|e| e.into_inner());
    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip(&app.package_info().name)
        .menu(&tray_menu(app, app.get_webview_window(MINI).is_some())?)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().0.as_str() {
            MENU_SHOW => show_main(app.clone()),
            MENU_MINI => {
                let _ = mini_toggle(app.clone());
            }
            MENU_READ => {
                let _ = app.emit_to(MAIN, "mark-all-read", ());
            }
            MENU_QUIT => {
                crate::quit(app);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                toggle_main(tray.app_handle());
            }
        });
    if let Some(icon) = tray_icon(app, alert) {
        builder = builder.icon(icon).icon_as_template(cfg!(target_os = "macos"));
    }
    builder.build(app)?;
    Ok(())
}

fn toggle_main(app: &AppHandle) {
    let Some(w) = app.get_webview_window(MAIN) else { return };
    if w.is_visible().unwrap_or(false) && w.is_focused().unwrap_or(false) {
        let _ = w.hide();
    } else {
        show_main(app.clone());
    }
}

fn tray_menu(app: &AppHandle, mini: bool) -> tauri::Result<Menu<tauri::Wry>> {
    let name = &app.package_info().name;
    Menu::with_items(
        app,
        &[
            &MenuItem::with_id(app, MENU_SHOW, format!("Show {name}"), true, None::<&str>)?,
            &CheckMenuItem::with_id(app, MENU_MINI, "Mini window", true, mini, None::<&str>)?,
            &MenuItem::with_id(app, MENU_READ, "Mark all read", true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, MENU_QUIT, "Quit", true, None::<&str>)?,
        ],
    )
}

// A one-colour lamp, as menu bars expect: black on light bars, white on dark ones.
const TRAY_BLACK: &[u8] = include_bytes!("../icons/tray-black.png");
const TRAY_WHITE: &[u8] = include_bytes!("../icons/tray-white.png");

/// macOS tints a template image itself; elsewhere the glyph follows the system theme.
fn tray_glyph(app: &AppHandle) -> &'static [u8] {
    if cfg!(target_os = "macos") {
        return TRAY_BLACK;
    }
    let dark = app.get_webview_window(MAIN).and_then(|w| w.theme().ok()).is_none_or(|t| t == tauri::Theme::Dark);
    if dark { TRAY_WHITE } else { TRAY_BLACK }
}

/// The tray glyph, with a dot in its corner when `alert`.
fn tray_icon(app: &AppHandle, alert: bool) -> Option<tauri::image::Image<'static>> {
    let icon = tauri::image::Image::from_bytes(tray_glyph(app)).ok()?.to_owned();
    if !alert {
        return Some(icon);
    }
    let (w, h) = (icon.width(), icon.height());
    Some(tauri::image::Image::new_owned(with_dot(icon.rgba(), w, h), w, h))
}

/// Redraws the tray glyph, as after a theme change.
fn refresh_tray(app: &AppHandle) {
    let alert = *ALERT.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let _ = tray.set_icon(tray_icon(app, alert));
        let _ = tray.set_icon_as_template(cfg!(target_os = "macos"));
    }
}

/// `rgba` with a filled circle in the top right, a third of the icon wide.
fn with_dot(rgba: &[u8], w: u32, h: u32) -> Vec<u8> {
    let mut out = rgba.to_vec();
    let r = w.min(h) as f64 / 6.0;
    let (cx, cy) = (w as f64 - r, r);
    for y in 0..h {
        for x in 0..w {
            let (dx, dy) = (x as f64 + 0.5 - cx, y as f64 + 0.5 - cy);
            if dx * dx + dy * dy > r * r {
                continue;
            }
            let i = ((y * w + x) * 4) as usize;
            out[i..i + 3].copy_from_slice(&DOT_RGB);
            out[i + 3] = 0xff;
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dot_lands_in_the_top_right_corner() {
        let (w, h) = (12, 12);
        let out = with_dot(&vec![0; (w * h * 4) as usize], w, h);
        let px = |x: u32, y: u32| &out[((y * w + x) * 4) as usize..((y * w + x) * 4 + 4) as usize];
        assert_eq!(px(10, 1), &[0x5f, 0xe0, 0xb3, 0xff]);
        assert_eq!(px(1, 10), &[0, 0, 0, 0]);
    }
}
