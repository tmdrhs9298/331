//! Export / import of user data through the native file dialogs.

use std::path::PathBuf;

use tauri::{AppHandle, Runtime};
use tauri_plugin_dialog::DialogExt;

const MAX_IMPORT_BYTES: u64 = 10 * 1024 * 1024;

fn sanitize_file_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .filter(|c| !matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') && !c.is_control())
        .take(80)
        .collect();
    let cleaned = cleaned.trim().trim_end_matches('.').to_string();
    if cleaned.is_empty() {
        "GlassDesk-backup.json".into()
    } else if cleaned.to_lowercase().ends_with(".json") {
        cleaned
    } else {
        format!("{cleaned}.json")
    }
}

/// Returns the saved path, or None if the user cancelled.
pub fn export<R: Runtime>(app: &AppHandle<R>, contents: &str, file_name: &str) -> Result<Option<String>, String> {
    if serde_json::from_str::<serde_json::Value>(contents).is_err() {
        return Err("백업 데이터를 만들지 못했어요.".into());
    }
    let picked = app
        .dialog()
        .file()
        .set_title("GlassDesk 백업 내보내기")
        .set_file_name(sanitize_file_name(file_name))
        .add_filter("GlassDesk 백업 (JSON)", &["json"])
        .blocking_save_file();
    let Some(path) = picked else { return Ok(None) };
    let path: PathBuf = path.into_path().map_err(|_| "선택한 위치에 저장할 수 없어요.".to_string())?;
    crate::storage::write_atomic(&path, contents.as_bytes())
        .map_err(|e| format!("백업 파일을 쓰지 못했어요. 다른 위치를 선택해 주세요. ({e})"))?;
    Ok(Some(path.display().to_string()))
}

/// Returns the file contents, or None if the user cancelled.
pub fn import<R: Runtime>(app: &AppHandle<R>) -> Result<Option<String>, String> {
    let picked = app
        .dialog()
        .file()
        .set_title("GlassDesk 백업 가져오기")
        .add_filter("GlassDesk 백업 (JSON)", &["json"])
        .blocking_pick_file();
    let Some(path) = picked else { return Ok(None) };
    let path: PathBuf = path.into_path().map_err(|_| "선택한 파일을 열 수 없어요.".to_string())?;
    let meta = std::fs::metadata(&path).map_err(|_| "선택한 파일을 열 수 없어요.".to_string())?;
    if meta.len() > MAX_IMPORT_BYTES {
        return Err("백업 파일이 너무 커요. GlassDesk에서 내보낸 파일인지 확인해 주세요.".into());
    }
    let text = std::fs::read_to_string(&path)
        .map_err(|_| "파일을 읽지 못했어요. UTF-8 JSON 파일인지 확인해 주세요.".to_string())?;
    Ok(Some(text))
}

#[cfg(test)]
mod tests {
    use super::sanitize_file_name;

    #[test]
    fn file_names() {
        assert_eq!(sanitize_file_name("GlassDesk-백업-2026-12-17"), "GlassDesk-백업-2026-12-17.json");
        assert_eq!(sanitize_file_name("a/b:c?.json"), "abc.json");
        assert_eq!(sanitize_file_name("   "), "GlassDesk-backup.json");
    }
}
