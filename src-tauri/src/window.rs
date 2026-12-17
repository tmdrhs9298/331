//! Widget window behaviour: placement across monitors, auto height, summoning,
//! focus hand-back and the native backdrop.

use std::sync::atomic::Ordering;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, Runtime, WebviewWindow};

use crate::events;
use crate::placement::{self, Rect};
use crate::state::AppState;

pub const MAIN: &str = "main";
pub const WIDTH: f64 = 320.0;
pub const MIN_HEIGHT: f64 = 240.0;
pub const MAX_HEIGHT: f64 = 640.0;
pub const EDGE_MARGIN: f64 = 24.0;
/// Height of the header strip used to drag the widget (logical px).
const GRAB_HEIGHT: f64 = 48.0;
/// A tray click steals focus from the widget a few ms before the click arrives.
const TRAY_FOCUS_GRACE: Duration = Duration::from_millis(400);

pub fn main_window<R: Runtime>(app: &AppHandle<R>) -> Option<WebviewWindow<R>> {
    app.get_webview_window(MAIN)
}

fn monitor_rect(m: &tauri::Monitor) -> Rect {
    let wa = m.work_area();
    Rect::new(wa.position.x, wa.position.y, wa.size.width as i32, wa.size.height as i32)
}

/// The part of the window the user actually sees. On Windows 11 with the native shadow
/// the outer rect also includes invisible resize borders, so placement uses the inner rect.
fn visible_rect<R: Runtime>(w: &WebviewWindow<R>) -> Option<Rect> {
    let pos = w.inner_position().ok()?;
    let size = w.inner_size().ok()?;
    Some(Rect::new(pos.x, pos.y, size.width as i32, size.height as i32))
}

/// Move so the visible area's top-left lands on (x, y).
fn move_visible_to<R: Runtime>(w: &WebviewWindow<R>, x: i32, y: i32) -> tauri::Result<()> {
    let (dx, dy) = match (w.inner_position(), w.outer_position()) {
        (Ok(inner), Ok(outer)) => (inner.x - outer.x, inner.y - outer.y),
        _ => (0, 0),
    };
    w.set_position(PhysicalPosition::new(x - dx, y - dy))
}

fn primary_work_area<R: Runtime>(w: &WebviewWindow<R>) -> Option<(Rect, f64)> {
    let monitor = w
        .primary_monitor()
        .ok()
        .flatten()
        .or_else(|| w.available_monitors().ok().and_then(|ms| ms.into_iter().next()))?;
    Some((monitor_rect(&monitor), monitor.scale_factor()))
}

/// Put the widget in the top-right corner of the primary monitor's work area.
pub fn reset_position<R: Runtime>(w: &WebviewWindow<R>) {
    let Some((work, scale)) = primary_work_area(w) else { return };
    // The widget's width is fixed; use it rather than the current size, which can still be
    // the pre-layout size right after startup.
    let width = (WIDTH * scale).round() as i32;
    let (x, y) = placement::top_right(work, width, (EDGE_MARGIN * scale).round() as i32);
    let _ = move_visible_to(w, x, y);
}

/// If the saved/current position is on a monitor that is gone (or off-screen), move the
/// widget back to the primary monitor. Returns true when it had to move.
pub fn ensure_reachable<R: Runtime>(w: &WebviewWindow<R>) -> bool {
    let Ok(monitors) = w.available_monitors() else { return false };
    let areas: Vec<Rect> = monitors.iter().map(monitor_rect).collect();
    let scale = w.scale_factor().unwrap_or(1.0);
    let Some(rect) = visible_rect(w) else { return false };
    if placement::is_reachable(rect, &areas, (GRAB_HEIGHT * scale).round() as i32) {
        return false;
    }
    reset_position(w);
    true
}

/// Apply the content-driven height (logical px), keeping the widget on its monitor.
pub fn resize<R: Runtime>(w: &WebviewWindow<R>, logical_height: f64) -> tauri::Result<()> {
    let height = if logical_height.is_finite() {
        logical_height.clamp(MIN_HEIGHT, MAX_HEIGHT)
    } else {
        MIN_HEIGHT
    };
    let scale = w.scale_factor()?;
    let target = PhysicalSize::new((WIDTH * scale).round() as u32, (height * scale).round() as u32);
    if w.inner_size()? == target {
        return Ok(());
    }
    w.set_size(target)?;

    // Growing near the bottom edge would push content off-screen: nudge it up.
    if let (Some(rect), Ok(monitors)) = (visible_rect(w), w.available_monitors()) {
        let rect = Rect::new(rect.x, rect.y, target.width as i32, target.height as i32);
        let areas: Vec<Rect> = monitors.iter().map(monitor_rect).collect();
        if let Some(i) = placement::best_area(rect, &areas) {
            let (x, y) = placement::clamp_into(rect, areas[i]);
            if (x, y) != (rect.x, rect.y) {
                move_visible_to(w, x, y)?;
            }
        }
    }
    Ok(())
}

/// Bring the widget to the front from anywhere (shortcut, tray, second launch).
pub fn summon<R: Runtime>(app: &AppHandle<R>, focus_calculator: bool) {
    let Some(w) = main_window(app) else { return };
    ensure_reachable(&w);
    let _ = w.unminimize();
    let _ = w.show();
    let _ = w.set_focus();
    if focus_calculator {
        let _ = w.emit(events::FOCUS_CALCULATOR, ());
    }
    let _ = app.emit(events::WIDGET_VISIBILITY, true);
    crate::tray::refresh_visibility_label(app);
}

/// Make the widget visible without taking focus (startup, autostart at login).
pub fn reveal_passive<R: Runtime>(app: &AppHandle<R>) {
    let Some(w) = main_window(app) else { return };
    ensure_reachable(&w);
    match w.hwnd() {
        Ok(hwnd) => crate::win32::show_no_activate(hwnd.0 as _),
        Err(_) => {
            let _ = w.show();
        }
    }
    let _ = app.emit(events::WIDGET_VISIBILITY, true);
    crate::tray::refresh_visibility_label(app);
}

pub fn hide<R: Runtime>(app: &AppHandle<R>) {
    if let Some(w) = main_window(app) {
        let _ = w.hide();
        // A window revealed with `show_no_activate` is visible to Windows but not to tao, so
        // tao's hide above does nothing in that case: hide it directly as well.
        if let Ok(hwnd) = w.hwnd() {
            crate::win32::hide_window(hwnd.0 as _);
        }
    }
    // Live modules stop polling while nobody can see them.
    let _ = app.emit(events::WIDGET_VISIBILITY, false);
    crate::tray::refresh_visibility_label(app);
}

/// Tray icon click: show + focus, or hide when the widget already had focus.
pub fn toggle_from_tray<R: Runtime>(app: &AppHandle<R>) {
    let Some(w) = main_window(app) else { return };
    let visible = w.is_visible().unwrap_or(false);
    let focused = w.is_focused().unwrap_or(false);
    let recently_focused = app
        .state::<AppState>()
        .last_blur
        .lock()
        .ok()
        .and_then(|t| *t)
        .is_some_and(|t| t.elapsed() < TRAY_FOCUS_GRACE);
    if visible && (focused || recently_focused) {
        hide(app);
    } else {
        summon(app, false);
    }
}

pub fn toggle_visibility<R: Runtime>(app: &AppHandle<R>) {
    let Some(w) = main_window(app) else { return };
    if w.is_visible().unwrap_or(false) {
        hide(app);
    } else {
        summon(app, false);
    }
}

pub fn record_blur<R: Runtime>(app: &AppHandle<R>) {
    if let Ok(mut t) = app.state::<AppState>().last_blur.lock() {
        *t = Some(Instant::now());
    }
}

pub fn set_always_on_top<R: Runtime>(app: &AppHandle<R>, enabled: bool) -> tauri::Result<()> {
    if let Some(w) = main_window(app) {
        w.set_always_on_top(enabled)?;
    }
    app.state::<AppState>().always_on_top.store(enabled, Ordering::Relaxed);
    crate::tray::set_pin_checked(app, enabled);
    let _ = app.emit(events::ALWAYS_ON_TOP_CHANGED, enabled);
    Ok(())
}

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackdropState {
    /// "acrylic" when the native blur is active, "none" otherwise.
    pub kind: &'static str,
    /// Corner radius the OS draws for this window (logical px), 0 = square corners.
    pub os_corner_radius: u32,
}

/// Turn the native blur behind the widget on or off.
///
/// Uses the DWM acrylic backdrop (`window_vibrancy::apply_acrylic`). On Windows 11 it would
/// turn into a flat grey slab whenever the widget is inactive, so the window is told to keep
/// its backdrop in the active state (see `win32::keep_backdrop_active`). The older
/// SetWindowCompositionAttribute blur is not used: under WebView2 on current Windows 11
/// builds it renders solid black.
pub fn apply_backdrop<R: Runtime>(w: &WebviewWindow<R>, enabled: bool) -> BackdropState {
    let win11 = crate::win32::is_windows_11();
    let os_corner_radius = if win11 { 8 } else { 0 };
    let hwnd = w.hwnd().ok().map(|h| h.0 as windows_sys::Win32::Foundation::HWND);
    if !enabled {
        let _ = window_vibrancy::clear_acrylic(w);
        if let Some(h) = hwnd {
            crate::win32::keep_backdrop_active(h, false);
        }
        return BackdropState { kind: "none", os_corner_radius };
    }
    match window_vibrancy::apply_acrylic(w, Some((15, 23, 42, 160))) {
        Ok(()) => {
            if let Some(h) = hwnd {
                crate::win32::keep_backdrop_active(h, true);
            }
            BackdropState { kind: "acrylic", os_corner_radius }
        }
        Err(_) => BackdropState { kind: "none", os_corner_radius },
    }
}
