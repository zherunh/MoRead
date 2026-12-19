use crate::model::{Book, Progress, Settings, Stats};
use serde::{de::DeserializeOwned, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

pub fn ensure_dirs(data: &Path) -> std::io::Result<()> {
    fs::create_dir_all(data)?;
    fs::create_dir_all(data.join("books"))?;
    fs::create_dir_all(data.join("cache"))?;
    fs::create_dir_all(data.join("fonts"))?;
    Ok(())
}

pub fn read_json<T: DeserializeOwned + Default>(path: &Path) -> T {
    fs::read(path)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

pub fn write_json<T: Serialize>(path: &Path, value: &T) -> Result<(), String> {
    let data = serde_json::to_vec(value).map_err(|e| e.to_string())?;
    write_bytes(path, &data)
}

pub fn write_bytes(path: &Path, data: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let tmp = path.with_extension("tmp~");
    fs::write(&tmp, data).map_err(|e| e.to_string())?;
    if path.exists() {
        let _ = fs::remove_file(path);
    }
    fs::rename(&tmp, path).map_err(|e| e.to_string())
}

pub fn settings_path(data: &Path) -> PathBuf {
    data.join("settings.json")
}
pub fn library_path(data: &Path) -> PathBuf {
    data.join("library.json")
}
pub fn stats_path(data: &Path) -> PathBuf {
    data.join("stats.json")
}
/// 进度单独成文件：滚动时只写这一小份，避免每次都重写整份书库。
pub fn progress_path(data: &Path) -> PathBuf {
    data.join("progress.json")
}

pub fn load_settings(data: &Path) -> Settings {
    let mut settings: Settings = read_json(&settings_path(data));
    if settings.dark && settings.mode == "day" {
        settings.mode = "night".into();
    }
    // 0.1.18 起小窗默认缩到原来的四分之一（366 × 376）；旧默认尺寸做一次迁移。
    if settings.mini.width == 732.0 && settings.mini.height == 752.0 {
        settings.mini.width = 366.0;
        settings.mini.height = 376.0;
    }
    settings
}

pub fn save_settings(data: &Path, s: &Settings) -> Result<(), String> {
    write_json(&settings_path(data), s)
}

pub type ProgressMap = HashMap<String, Progress>;

pub fn load_progress(data: &Path) -> ProgressMap {
    read_json(&progress_path(data))
}

pub fn save_progress_map(data: &Path, map: &ProgressMap) -> Result<(), String> {
    write_json(&progress_path(data), map)
}

pub fn load_library(data: &Path) -> Vec<Book> {
    let mut books: Vec<Book> = read_json(&library_path(data));
    // progress.json 是滚动时的高频写入目标，读库时以它为准合并回来。
    let map = load_progress(data);
    if !map.is_empty() {
        for b in books.iter_mut() {
            if let Some(p) = map.get(&b.id) {
                b.progress = p.clone();
                b.finished = p.percent >= 99.5;
            }
        }
    }
    books
}

pub fn save_library(data: &Path, books: &[Book]) -> Result<(), String> {
    write_json(&library_path(data), &books)
}

pub fn load_stats(data: &Path) -> Stats {
    read_json(&stats_path(data))
}

pub fn save_stats(data: &Path, stats: &Stats) -> Result<(), String> {
    write_json(&stats_path(data), stats)
}
