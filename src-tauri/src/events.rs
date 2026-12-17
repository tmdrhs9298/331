//! Event names emitted to the frontend. Keep in sync with `src/lib/tauri.ts`.

pub const FOCUS_CALCULATOR: &str = "glassdesk://focus-calculator";
pub const ALWAYS_ON_TOP_CHANGED: &str = "glassdesk://always-on-top-changed";
pub const AUTOSTART_CHANGED: &str = "glassdesk://autostart-changed";
pub const QUIT_REQUESTED: &str = "glassdesk://quit-requested";
pub const WIDGET_VISIBILITY: &str = "glassdesk://widget-visibility";
