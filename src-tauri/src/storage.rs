//! Crash-safe JSON storage for settings, notes and the price cache.
//!
//! Every save writes a temp file, flushes it to disk and atomically renames it over
//! the old file, so a crash or power cut leaves either the old or the new version —
//! never a half-written one. The previous good version is kept as `<key>.bak.json`
//! and used automatically if the main file is ever unreadable.

use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::Duration;

use tauri::{AppHandle, Manager, Runtime};

const MAX_VALUE_BYTES: usize = 5 * 1024 * 1024;

fn validate_key(key: &str) -> Result<(), String> {
    let ok = !key.is_empty()
        && key.len() <= 40
        && key.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
    if ok {
        Ok(())
    } else {
        Err("잘못된 저장 항목 이름입니다.".into())
    }
}

pub fn data_dir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|_| "데이터 폴더 위치를 찾지 못했어요.".to_string())?
        .join("store");
    fs::create_dir_all(&dir).map_err(|e| format!("데이터 폴더를 만들지 못했어요. ({e})"))?;
    Ok(dir)
}

fn read_valid(path: &Path) -> Option<String> {
    let text = fs::read_to_string(path).ok()?;
    serde_json::from_str::<serde_json::Value>(&text).ok()?;
    Some(text)
}

pub fn load_from(dir: &Path, key: &str) -> Result<Option<String>, String> {
    validate_key(key)?;
    let main = dir.join(format!("{key}.json"));
    if let Some(text) = read_valid(&main) {
        return Ok(Some(text));
    }
    let backup = dir.join(format!("{key}.bak.json"));
    Ok(read_valid(&backup))
}

/// Rename with a few retries: antivirus or sync tools sometimes hold a file briefly.
fn replace_file(from: &Path, to: &Path) -> std::io::Result<()> {
    let mut last = None;
    for attempt in 0..5 {
        match fs::rename(from, to) {
            Ok(()) => return Ok(()),
            Err(e) => {
                last = Some(e);
                std::thread::sleep(Duration::from_millis(40 * (attempt + 1)));
            }
        }
    }
    Err(last.unwrap_or_else(|| std::io::Error::other("rename failed")))
}

pub fn write_atomic(path: &Path, contents: &[u8]) -> std::io::Result<()> {
    let tmp = path.with_extension("tmp");
    {
        let mut f = File::create(&tmp)?;
        f.write_all(contents)?;
        f.sync_all()?;
    }
    replace_file(&tmp, path).inspect_err(|_| {
        let _ = fs::remove_file(&tmp);
    })
}

pub fn save_to(dir: &Path, key: &str, value: &str) -> Result<(), String> {
    validate_key(key)?;
    if value.len() > MAX_VALUE_BYTES {
        return Err("저장할 내용이 너무 커요. 메모 길이를 줄여 주세요.".into());
    }
    if serde_json::from_str::<serde_json::Value>(value).is_err() {
        return Err("저장할 데이터 형식이 올바르지 않아요.".into());
    }
    let main = dir.join(format!("{key}.json"));
    let backup = dir.join(format!("{key}.bak.json"));
    // Only a readable file is promoted to backup, so a damaged file never replaces a good backup.
    if read_valid(&main).is_some() {
        let _ = fs::copy(&main, &backup);
    }
    write_atomic(&main, value.as_bytes()).map_err(|e| {
        if e.kind() == std::io::ErrorKind::StorageFull {
            "디스크 공간이 부족해 저장하지 못했어요.".to_string()
        } else {
            format!("변경 내용을 저장하지 못했어요. ({e})")
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("glassdesk-test-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn round_trip() {
        let dir = temp_dir("rt");
        save_to(&dir, "notes", r#"{"memo":"안녕"}"#).unwrap();
        assert_eq!(load_from(&dir, "notes").unwrap().as_deref(), Some(r#"{"memo":"안녕"}"#));
    }

    #[test]
    fn falls_back_to_backup_when_main_is_corrupt() {
        let dir = temp_dir("bak");
        save_to(&dir, "notes", r#"{"v":1}"#).unwrap();
        save_to(&dir, "notes", r#"{"v":2}"#).unwrap();
        fs::write(dir.join("notes.json"), b"{ broken").unwrap();
        assert_eq!(load_from(&dir, "notes").unwrap().as_deref(), Some(r#"{"v":1}"#));
    }

    #[test]
    fn corrupt_main_does_not_overwrite_backup() {
        let dir = temp_dir("keep");
        save_to(&dir, "notes", r#"{"v":1}"#).unwrap();
        save_to(&dir, "notes", r#"{"v":2}"#).unwrap();
        fs::write(dir.join("notes.json"), b"garbage").unwrap();
        save_to(&dir, "notes", r#"{"v":3}"#).unwrap();
        assert_eq!(fs::read_to_string(dir.join("notes.bak.json")).unwrap(), r#"{"v":1}"#);
        assert_eq!(load_from(&dir, "notes").unwrap().as_deref(), Some(r#"{"v":3}"#));
    }

    #[test]
    fn rejects_bad_keys_and_invalid_json() {
        let dir = temp_dir("bad");
        assert!(save_to(&dir, "../evil", "{}").is_err());
        assert!(save_to(&dir, "Notes", "{}").is_err());
        assert!(save_to(&dir, "notes", "not json").is_err());
        assert_eq!(load_from(&dir, "missing").unwrap(), None);
    }
}
