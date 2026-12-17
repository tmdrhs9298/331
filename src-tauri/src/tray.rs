//! System tray icon and its context menu.

use std::sync::atomic::Ordering;

use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Runtime};
use tauri_plugin_autostart::ManagerExt;

use crate::events;
use crate::state::AppState;
use crate::window;

struct TrayHandles<R: Runtime> {
    toggle: MenuItem<R>,
    pin: CheckMenuItem<R>,
    autostart: CheckMenuItem<R>,
}

pub fn create<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    let toggle = MenuItem::with_id(app, "toggle", "위젯 숨기기", true, None::<&str>)?;
    let pin = CheckMenuItem::with_id(app, "pin", "항상 위에 고정", true, false, None::<&str>)?;
    let reset = MenuItem::with_id(app, "reset", "위치 초기화 (주 모니터 우측 상단)", true, None::<&str>)?;
    let autostart_on = app.autolaunch().is_enabled().unwrap_or(false);
    let autostart =
        CheckMenuItem::with_id(app, "autostart", "Windows 시작 시 자동 실행", true, autostart_on, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "종료", true, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[
            &toggle,
            &PredefinedMenuItem::separator(app)?,
            &pin,
            &reset,
            &autostart,
            &PredefinedMenuItem::separator(app)?,
            &quit,
        ],
    )?;

    let mut builder = TrayIconBuilder::with_id("glassdesk-tray")
        .tooltip("GlassDesk · Alt+Shift+U")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "toggle" => window::toggle_visibility(app),
            "pin" => {
                let next = !app.state::<AppState>().always_on_top.load(Ordering::Relaxed);
                let _ = window::set_always_on_top(app, next);
            }
            "reset" => {
                if let Some(w) = window::main_window(app) {
                    window::reset_position(&w);
                }
                window::summon(app, false);
            }
            "autostart" => {
                let next = !app.autolaunch().is_enabled().unwrap_or(false);
                let _ = set_autostart(app, next);
            }
            "quit" => crate::request_quit(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                window::toggle_from_tray(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;

    app.manage(TrayHandles { toggle, pin, autostart });
    Ok(())
}

pub fn set_pin_checked<R: Runtime>(app: &AppHandle<R>, checked: bool) {
    if let Some(h) = app.try_state::<TrayHandles<R>>() {
        let _ = h.pin.set_checked(checked);
    }
}

pub fn refresh_visibility_label<R: Runtime>(app: &AppHandle<R>) {
    let visible = window::main_window(app).and_then(|w| w.is_visible().ok()).unwrap_or(false);
    if let Some(h) = app.try_state::<TrayHandles<R>>() {
        let _ = h.toggle.set_text(if visible { "위젯 숨기기" } else { "위젯 보이기" });
    }
}

/// Register or remove the login item and keep tray + UI in sync. Returns the real state.
pub fn set_autostart<R: Runtime>(app: &AppHandle<R>, enabled: bool) -> Result<bool, String> {
    let manager = app.autolaunch();
    let result = if enabled { manager.enable() } else { manager.disable() };
    let actual = manager.is_enabled().unwrap_or(!enabled);
    if let Some(h) = app.try_state::<TrayHandles<R>>() {
        let _ = h.autostart.set_checked(actual);
    }
    let _ = app.emit(events::AUTOSTART_CHANGED, actual);
    match result {
        Ok(()) => Ok(actual),
        Err(_) => Err(if enabled {
            "자동 실행을 등록하지 못했어요. 보안 프로그램이 시작 프로그램 등록을 막고 있는지 확인해 주세요.".into()
        } else {
            "자동 실행을 해제하지 못했어요. 작업 관리자 > 시작 프로그램에서 직접 해제할 수 있어요.".into()
        }),
    }
}
