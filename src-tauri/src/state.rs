use std::sync::atomic::{AtomicBool, AtomicU64};
use std::sync::Mutex;
use std::time::Instant;

use serde::Serialize;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShortcutStatus {
    pub registered: bool,
    pub accelerator: &'static str,
    pub error: Option<String>,
}

pub struct AppState {
    pub always_on_top: AtomicBool,
    /// Frontend finished hydrating and sized the window.
    pub ready: AtomicBool,
    pub quitting: AtomicBool,
    /// Incremented on every move; a delayed save only runs if nothing moved since.
    pub move_generation: AtomicU64,
    pub last_blur: Mutex<Option<Instant>>,
    pub shortcut: Mutex<ShortcutStatus>,
    /// Serialises writes to the data directory.
    pub store_lock: Mutex<()>,
    pub http: reqwest::Client,
}

impl AppState {
    pub fn new() -> Self {
        let http = reqwest::Client::builder()
            .user_agent(concat!("GlassDesk/", env!("CARGO_PKG_VERSION")))
            .timeout(std::time::Duration::from_secs(8))
            .connect_timeout(std::time::Duration::from_secs(5))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self {
            always_on_top: AtomicBool::new(false),
            ready: AtomicBool::new(false),
            quitting: AtomicBool::new(false),
            move_generation: AtomicU64::new(0),
            last_blur: Mutex::new(None),
            shortcut: Mutex::new(ShortcutStatus {
                registered: false,
                accelerator: crate::SHORTCUT_LABEL,
                error: None,
            }),
            store_lock: Mutex::new(()),
            http,
        }
    }
}
