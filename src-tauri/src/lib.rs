//! GlassDesk — always-on desktop widget (Tauri v2).

mod backup;
mod events;
mod market;
mod placement;
mod state;
mod stocks;
mod storage;
mod tray;
mod weather;
mod win32;
mod window;

use std::sync::atomic::Ordering;
use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager, Runtime, WindowEvent};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use tauri_plugin_window_state::{AppHandleExt, StateFlags, WindowExt};

use state::{AppState, ShortcutStatus};

pub const SHORTCUT_LABEL: &str = "Alt+Shift+U";
const POSITION_SAVE_DELAY: Duration = Duration::from_millis(600);
const READY_FALLBACK: Duration = Duration::from_secs(5);
const QUIT_FALLBACK: Duration = Duration::from_millis(1500);

fn summon_shortcut() -> Shortcut {
    Shortcut::new(Some(Modifiers::ALT | Modifiers::SHIFT), Code::KeyU)
}

/// Ask the frontend to flush unsaved data, then exit. Exits anyway if it does not answer.
pub fn request_quit<R: Runtime>(app: &AppHandle<R>) {
    let state = app.state::<AppState>();
    if state.quitting.swap(true, Ordering::SeqCst) {
        return;
    }
    let _ = app.save_window_state(StateFlags::POSITION);
    let _ = app.emit(events::QUIT_REQUESTED, ());
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(QUIT_FALLBACK).await;
        handle.exit(0);
    });
}

fn schedule_position_save<R: Runtime>(app: &AppHandle<R>) {
    let generation = app.state::<AppState>().move_generation.fetch_add(1, Ordering::SeqCst) + 1;
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(POSITION_SAVE_DELAY).await;
        if handle.state::<AppState>().move_generation.load(Ordering::SeqCst) == generation {
            let _ = handle.save_window_state(StateFlags::POSITION);
        }
    });
}

// ───────────────────────────── commands ─────────────────────────────

#[tauri::command]
fn widget_ready<R: Runtime>(app: AppHandle<R>) {
    let state = app.state::<AppState>();
    if state.ready.swap(true, Ordering::SeqCst) {
        return;
    }
    window::reveal_passive(&app);
}

#[tauri::command]
fn resize_widget<R: Runtime>(app: AppHandle<R>, height: f64) -> Result<(), String> {
    let w = window::main_window(&app).ok_or("위젯 창을 찾지 못했어요.")?;
    window::resize(&w, height).map_err(|_| "위젯 크기를 조정하지 못했어요.".to_string())
}

#[tauri::command]
fn set_always_on_top<R: Runtime>(app: AppHandle<R>, enabled: bool) -> Result<(), String> {
    window::set_always_on_top(&app, enabled).map_err(|_| "항상 위 고정 설정을 바꾸지 못했어요.".to_string())
}

#[tauri::command]
fn get_autostart<R: Runtime>(app: AppHandle<R>) -> bool {
    use tauri_plugin_autostart::ManagerExt;
    app.autolaunch().is_enabled().unwrap_or(false)
}

#[tauri::command]
fn set_autostart<R: Runtime>(app: AppHandle<R>, enabled: bool) -> Result<bool, String> {
    tray::set_autostart(&app, enabled)
}

#[tauri::command]
fn reset_position<R: Runtime>(app: AppHandle<R>) {
    if let Some(w) = window::main_window(&app) {
        window::reset_position(&w);
        schedule_position_save(&app);
    }
}

#[tauri::command]
fn hide_widget<R: Runtime>(app: AppHandle<R>) {
    window::hide(&app);
}

#[tauri::command]
fn release_focus() {
    win32::release_focus();
}

#[tauri::command]
fn set_native_backdrop<R: Runtime>(app: AppHandle<R>, enabled: bool) -> Result<window::BackdropState, String> {
    let w = window::main_window(&app).ok_or("위젯 창을 찾지 못했어요.")?;
    Ok(window::apply_backdrop(&w, enabled))
}

#[tauri::command]
fn get_shortcut_status<R: Runtime>(app: AppHandle<R>) -> ShortcutStatus {
    app.state::<AppState>()
        .shortcut
        .lock()
        .map(|s| s.clone())
        .unwrap_or(ShortcutStatus { registered: false, accelerator: SHORTCUT_LABEL, error: None })
}

#[tauri::command]
async fn fetch_tickers<R: Runtime>(
    app: AppHandle<R>,
    exchange: String,
    codes: Vec<String>,
) -> Result<Vec<market::Ticker>, String> {
    let client = app.state::<AppState>().http.clone();
    market::fetch(&client, &exchange, &codes).await
}

#[tauri::command]
async fn fetch_quotes<R: Runtime>(app: AppHandle<R>, symbols: Vec<String>) -> Result<Vec<stocks::QuoteOutcome>, String> {
    let client = app.state::<AppState>().http.clone();
    stocks::fetch(&client, &symbols).await
}

#[tauri::command]
async fn fetch_weather<R: Runtime>(app: AppHandle<R>, lat: f64, lon: f64) -> Result<weather::Weather, String> {
    let client = app.state::<AppState>().http.clone();
    weather::fetch(&client, lat, lon).await
}

#[tauri::command]
fn store_load<R: Runtime>(app: AppHandle<R>, key: String) -> Result<Option<String>, String> {
    let dir = storage::data_dir(&app)?;
    storage::load_from(&dir, &key)
}

#[tauri::command]
fn store_save<R: Runtime>(app: AppHandle<R>, key: String, value: String) -> Result<(), String> {
    let dir = storage::data_dir(&app)?;
    let state = app.state::<AppState>();
    let _guard = state.store_lock.lock().map_err(|_| "저장 기능에 일시적인 문제가 생겼어요.".to_string())?;
    storage::save_to(&dir, &key, &value)
}

#[tauri::command]
async fn export_backup<R: Runtime>(app: AppHandle<R>, contents: String, file_name: String) -> Result<Option<String>, String> {
    backup::export(&app, &contents, &file_name)
}

#[tauri::command]
async fn import_backup<R: Runtime>(app: AppHandle<R>) -> Result<Option<String>, String> {
    backup::import(&app)
}

#[tauri::command]
fn quit_app<R: Runtime>(app: AppHandle<R>) {
    let _ = app.save_window_state(StateFlags::POSITION);
    app.exit(0);
}

#[tauri::command]
fn app_version<R: Runtime>(app: AppHandle<R>) -> String {
    app.package_info().version.to_string()
}

// ───────────────────────────── setup ─────────────────────────────

fn register_shortcut<R: Runtime>(app: &AppHandle<R>) {
    let result = app.global_shortcut().register(summon_shortcut());
    let status = match result {
        Ok(()) => ShortcutStatus { registered: true, accelerator: SHORTCUT_LABEL, error: None },
        Err(_) => ShortcutStatus {
            registered: false,
            accelerator: SHORTCUT_LABEL,
            error: Some(format!(
                "{SHORTCUT_LABEL} 단축키를 다른 프로그램이 사용 중이라 등록하지 못했어요. 트레이 아이콘으로 위젯을 열 수 있어요."
            )),
        },
    };
    if let Ok(mut s) = app.state::<AppState>().shortcut.lock() {
        *s = status;
    }
}

pub fn run() {
    tauri::Builder::default()
        // Must be first: a second launch just brings the running widget forward.
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            window::summon(app, false);
        }))
        .plugin(
            tauri_plugin_window_state::Builder::new()
                .with_state_flags(StateFlags::POSITION)
                .skip_initial_state(window::MAIN)
                .build(),
        )
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--autostart"]),
        ))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state == ShortcutState::Pressed && *shortcut == summon_shortcut() {
                        window::summon(app, true);
                    }
                })
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState::new())
        .setup(|app| {
            let handle = app.handle().clone();
            let w = window::main_window(&handle).ok_or("main window missing")?;

            let win11 = win32::is_windows_11();
            // Windows 11 rounds and shadows undecorated windows natively when shadow is on.
            let _ = w.set_shadow(win11);

            // Restore the last position. The plugin leaves the window where the OS put it when
            // there is no saved position or its monitor is gone; both cases start top-right.
            let before = w.outer_position().ok();
            let restored = w.restore_state(StateFlags::POSITION).is_ok() && w.outer_position().ok() != before;
            if !restored {
                window::reset_position(&w);
            }
            window::ensure_reachable(&w);

            if let Ok(hwnd) = w.hwnd() {
                win32::install_focus_tracking(hwnd.0 as _);
            }

            tray::create(&handle)?;
            register_shortcut(&handle);

            // If the UI never reports ready (e.g. a script failed), show the window anyway.
            let fallback = handle.clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(READY_FALLBACK).await;
                if !fallback.state::<AppState>().ready.load(Ordering::SeqCst) {
                    window::reveal_passive(&fallback);
                }
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() != window::MAIN {
                return;
            }
            let app = window.app_handle();
            match event {
                WindowEvent::CloseRequested { api, .. } => {
                    // Alt+F4 hides the widget instead of quitting; use the tray to quit.
                    if !app.state::<AppState>().quitting.load(Ordering::SeqCst) {
                        api.prevent_close();
                        window::hide(app);
                    }
                }
                WindowEvent::Moved(_) => schedule_position_save(app),
                WindowEvent::Focused(false) => window::record_blur(app),
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            widget_ready,
            resize_widget,
            set_always_on_top,
            get_autostart,
            set_autostart,
            reset_position,
            hide_widget,
            release_focus,
            set_native_backdrop,
            get_shortcut_status,
            fetch_tickers,
            fetch_quotes,
            fetch_weather,
            store_load,
            store_save,
            export_backup,
            import_backup,
            quit_app,
            app_version,
        ])
        .run(tauri::generate_context!())
        .expect("GlassDesk failed to start");
}
