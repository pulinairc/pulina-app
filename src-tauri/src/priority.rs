//! Linux shares processor time between process groups first, so a raised priority alone does nothing against
//! other programs. Lobby asks systemd for a group of its own with a larger share, WebKit's processes included.

use gtk::gio::{BusType, Cancellable, DBusCallFlags, bus_get_sync};
use gtk::glib::{ToVariant, Variant};
use std::time::Duration;

/// Other programs have 100.
const CPU_WEIGHT: u64 = 300;
const CALL_TIMEOUT_MS: i32 = 1000;
const MOVE_CHECKS: u32 = 50;
const MOVE_CHECK_EVERY: Duration = Duration::from_millis(10);

fn scope_name(pid: u32) -> String {
    format!("app-lobby-{pid}.scope")
}

fn request(pid: u32) -> Variant {
    let properties = vec![
        ("Description", "Lobby".to_variant()),
        ("Slice", "app.slice".to_variant()),
        ("CPUWeight", CPU_WEIGHT.to_variant()),
        ("PIDs", vec![pid].to_variant()),
    ];
    let extra_units: Vec<(String, Vec<(String, Variant)>)> = Vec::new();
    (scope_name(pid), "fail", properties, extra_units).to_variant()
}

fn moved(pid: u32) -> bool {
    std::fs::read_to_string("/proc/self/cgroup").is_ok_and(|group| group.trim_end().ends_with(&scope_name(pid)))
}

/// Before the window opens, so WebKit's processes start in the same group. Without systemd nothing changes.
pub fn apply() {
    let pid = std::process::id();
    let Ok(bus) = bus_get_sync(BusType::Session, Cancellable::NONE) else { return };
    let asked = bus.call_sync(
        Some("org.freedesktop.systemd1"),
        "/org/freedesktop/systemd1",
        "org.freedesktop.systemd1.Manager",
        "StartTransientUnit",
        Some(&request(pid)),
        None,
        DBusCallFlags::NONE,
        CALL_TIMEOUT_MS,
        Cancellable::NONE,
    );
    if asked.is_err() {
        return;
    }

    for _ in 0..MOVE_CHECKS {
        if moved(pid) {
            return;
        }
        std::thread::sleep(MOVE_CHECK_EVERY);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn request_has_the_shape_systemd_takes() {
        assert_eq!(request(42).type_().as_str(), "(ssa(sv)a(sa(sv)))");
    }
}
