//! Small Windows-only helpers that Tauri does not expose:
//! - remembering which window was in front before the widget took focus, so `Esc`
//!   can hand focus straight back to it
//! - the OS build number (Windows 11 detection for native corners / backdrop)

use std::sync::atomic::{AtomicIsize, Ordering};

use windows_sys::Win32::Foundation::{HWND, RECT};
use windows_sys::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
use windows_sys::Win32::UI::Accessibility::{SetWinEventHook, HWINEVENTHOOK};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    GetAncestor, GetForegroundWindow, GetWindow, GetWindowLongPtrW, GetWindowRect, IsIconic,
    IsWindow, IsWindowVisible, SetForegroundWindow, ShowWindow, SW_HIDE, SW_SHOWNOACTIVATE, EVENT_SYSTEM_FOREGROUND, GA_ROOT,
    GWL_EXSTYLE, GW_HWNDNEXT, OBJID_WINDOW, WINEVENT_OUTOFCONTEXT, WINEVENT_SKIPOWNPROCESS,
    WS_EX_TOOLWINDOW,
};

static OWN_HWND: AtomicIsize = AtomicIsize::new(0);
static PREVIOUS_HWND: AtomicIsize = AtomicIsize::new(0);

fn to_hwnd(v: isize) -> HWND {
    v as HWND
}

/// A window worth giving focus back to: a visible, non-minimised, top-level app window.
unsafe fn is_focus_target(hwnd: HWND) -> bool {
    if hwnd.is_null() || IsWindow(hwnd) == 0 || IsWindowVisible(hwnd) == 0 || IsIconic(hwnd) != 0 {
        return false;
    }
    if GetAncestor(hwnd, GA_ROOT) != hwnd {
        return false;
    }
    let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as u32;
    if ex_style & WS_EX_TOOLWINDOW != 0 {
        return false;
    }
    let mut cloaked: u32 = 0;
    let hr = DwmGetWindowAttribute(
        hwnd,
        DWMWA_CLOAKED as u32,
        &mut cloaked as *mut u32 as *mut _,
        std::mem::size_of::<u32>() as u32,
    );
    if hr == 0 && cloaked != 0 {
        return false;
    }
    let mut rect: RECT = std::mem::zeroed();
    if GetWindowRect(hwnd, &mut rect) == 0 || rect.right <= rect.left || rect.bottom <= rect.top {
        return false;
    }
    true
}

unsafe extern "system" fn on_foreground_changed(
    _hook: HWINEVENTHOOK,
    _event: u32,
    hwnd: HWND,
    id_object: i32,
    _id_child: i32,
    _thread: u32,
    _time: u32,
) {
    if id_object != OBJID_WINDOW || hwnd.is_null() {
        return;
    }
    if hwnd as isize == OWN_HWND.load(Ordering::Relaxed) {
        return;
    }
    PREVIOUS_HWND.store(hwnd as isize, Ordering::Relaxed);
}

/// Start tracking the foreground window. Must be called on the UI (event loop) thread.
pub fn install_focus_tracking(own: HWND) {
    OWN_HWND.store(own as isize, Ordering::Relaxed);
    unsafe {
        let current = GetForegroundWindow();
        if !current.is_null() && current != own {
            PREVIOUS_HWND.store(current as isize, Ordering::Relaxed);
        }
        // Out-of-context hooks are delivered through this thread's message loop
        // (Tauri's event loop), so no extra thread is needed. The hook lives for
        // the lifetime of the process.
        SetWinEventHook(
            EVENT_SYSTEM_FOREGROUND,
            EVENT_SYSTEM_FOREGROUND,
            std::ptr::null_mut(),
            Some(on_foreground_changed),
            0,
            0,
            WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS,
        );
    }
}

/// Give focus back to the window the user was working in before the widget.
/// Falls back to the next app window below the widget in Z-order.
/// Returns whether focus was handed to another window.
pub fn release_focus() -> bool {
    unsafe {
        let own = to_hwnd(OWN_HWND.load(Ordering::Relaxed));
        let previous = to_hwnd(PREVIOUS_HWND.load(Ordering::Relaxed));
        if previous != own && is_focus_target(previous) && SetForegroundWindow(previous) != 0 {
            return true;
        }
        if own.is_null() {
            return false;
        }
        let mut next = GetWindow(own, GW_HWNDNEXT);
        let mut guard = 0;
        while !next.is_null() && guard < 512 {
            if next != own && is_focus_target(next) {
                return SetForegroundWindow(next) != 0;
            }
            next = GetWindow(next, GW_HWNDNEXT);
            guard += 1;
        }
        false
    }
}

/// Windows build number (e.g. 22631), or 0 if it could not be read.
pub fn os_build() -> u32 {
    use windows_sys::Wdk::System::SystemServices::RtlGetVersion;
    use windows_sys::Win32::System::SystemInformation::OSVERSIONINFOW;
    unsafe {
        let mut info: OSVERSIONINFOW = std::mem::zeroed();
        info.dwOSVersionInfoSize = std::mem::size_of::<OSVERSIONINFOW>() as u32;
        if RtlGetVersion(&mut info) == 0 {
            info.dwBuildNumber
        } else {
            0
        }
    }
}

pub fn is_windows_11() -> bool {
    os_build() >= 22000
}

/// Show a window without activating it, so a launch at login never steals focus.
pub fn show_no_activate(hwnd: HWND) {
    unsafe {
        ShowWindow(hwnd, SW_SHOWNOACTIVATE);
    }
}

/// Hide a window at the OS level. Needed because `show_no_activate` bypasses tao's own
/// visibility bookkeeping: after it, tao believes the window is hidden and `hide()` is a no-op.
pub fn hide_window(hwnd: HWND) {
    unsafe {
        ShowWindow(hwnd, SW_HIDE);
    }
}

// ───────── keep the system backdrop "active" ─────────
//
// Windows 11 system backdrops (acrylic/mica) fall back to a flat opaque colour whenever
// the window is inactive. A desktop widget is inactive almost all the time, so while the
// backdrop is on we tell DefWindowProc the non-client area is always active. This only
// affects how DWM paints the frame/backdrop; keyboard focus and activation are untouched.

use std::sync::atomic::AtomicBool;
use windows_sys::Win32::Foundation::{LPARAM, LRESULT, WPARAM};
use windows_sys::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
use windows_sys::Win32::UI::WindowsAndMessaging::{SendMessageW, WM_NCACTIVATE};

static KEEP_BACKDROP_ACTIVE: AtomicBool = AtomicBool::new(false);
static SUBCLASSED: AtomicBool = AtomicBool::new(false);
const SUBCLASS_ID: usize = 0x6C61_7373; // "lass"

unsafe extern "system" fn backdrop_subclass_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
    _id: usize,
    _data: usize,
) -> LRESULT {
    if msg == WM_NCACTIVATE && KEEP_BACKDROP_ACTIVE.load(Ordering::Relaxed) {
        return DefSubclassProc(hwnd, msg, 1, lparam);
    }
    DefSubclassProc(hwnd, msg, wparam, lparam)
}

/// Turn the "always active" backdrop on or off. Must be called on the UI thread.
pub fn keep_backdrop_active(hwnd: HWND, enabled: bool) {
    KEEP_BACKDROP_ACTIVE.store(enabled, Ordering::Relaxed);
    unsafe {
        if enabled && !SUBCLASSED.swap(true, Ordering::SeqCst) {
            if SetWindowSubclass(hwnd, Some(backdrop_subclass_proc), SUBCLASS_ID, 0) == 0 {
                SUBCLASSED.store(false, Ordering::SeqCst);
            }
        }
        // Repaint now with the right state instead of waiting for the next focus change.
        let active = enabled || GetForegroundWindow() == hwnd;
        SendMessageW(hwnd, WM_NCACTIVATE, active as WPARAM, 0);
    }
}
