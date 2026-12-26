use crate::formats;
use crate::model::*;
use crate::store;
use crate::{apply_boss_key, persist_window, AppState};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri::ipc::Response;
use tauri::{AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition};

fn find_book<'a>(lib: &'a mut [Book], id: &str) -> Result<&'a mut Book, String> {
    lib.iter_mut()
        .find(|b| b.id == id)
        .ok_or_else(|| "书籍不存在".to_string())
}

fn save_lib(app: &AppHandle, lib: &[Book]) -> Result<(), String> {
    let st = app.state::<AppState>();
    store::save_library(&st.dir(), lib)
}

#[tauri::command]
pub fn bootstrap(app: AppHandle) -> Result<Bootstrap, String> {
    bootstrap_inner(&app)
}

fn bootstrap_inner(app: &AppHandle) -> Result<Bootstrap, String> {
    let st = app.state::<AppState>();
    let mut settings = st.settings.lock().unwrap().clone();
    // 竖排文字已停用，统一横排（奏折模式不受影响）。
    settings.writing_mode = "horizontal".into();
    let mut fonts = crate::fonts::scan_managed(&st.dir());
    let library = st.library.lock().unwrap().clone();
    let stats = store::load_stats(&st.dir());

    // Migrate the old "scan an external folder" selection into the managed font library.
    if settings.font_family == "custom" {
        let managed = fonts.iter().any(|f| f.path == settings.font_path);
        if !managed {
            if let Some(path) = crate::fonts::migrate_legacy(&st.dir(), &settings.font_path) {
                settings.font_path = path;
            } else {
                settings.font_family = "serif".into();
                settings.font_path.clear();
            }
            *st.settings.lock().unwrap() = settings.clone();
            let _ = store::save_settings(&st.dir(), &settings);
            fonts = crate::fonts::scan_managed(&st.dir());
        }
    }

    Ok(Bootstrap {
        settings,
        library,
        stats,
        fonts,
        system_fonts: crate::fonts::system_fonts(),
        version: crate::APP_VERSION.to_string(),
        data_dir: st.dir().to_string_lossy().to_string(),
    })
}

#[tauri::command]
pub fn ui_ready(app: AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.set_focus();
    }
}

#[tauri::command]
pub fn save_settings(app: AppHandle, mut settings: Settings) -> Result<Option<String>, String> {
    let st = app.state::<AppState>();
    let old = {
        let mut cur = st.settings.lock().unwrap();
        settings.window = cur.window.clone();
        let old_boss = cur.boss_key.clone();
        *cur = settings.clone();
        old_boss
    };
    store::save_settings(&st.dir(), &settings)?;
    // 界面缩放（大小变换适配）：主窗口与设置窗口同步应用 WebView 缩放。
    apply_ui_scale(&app, settings.ui_scale);
    let mut warning = None;
    if settings.boss_key != old {
        if let Err(e) = apply_boss_key(&app, &settings.boss_key) {
            warning = Some(format!("老板键未生效：{}", e));
        }
    }
    Ok(warning)
}

/// 把界面缩放系数应用到所有主界面 WebView（0.8 ~ 1.6 之间）。
pub fn apply_ui_scale(app: &AppHandle, scale: f32) {
    let k = if scale.is_finite() { (scale as f64).clamp(0.8, 1.6) } else { 1.0 };
    for label in ["main", SETTINGS_WINDOW_LABEL] {
        if let Some(w) = app.get_webview_window(label) {
            let _ = w.set_zoom(k);
        }
    }
}

#[tauri::command]
pub fn list_fonts(app: AppHandle) -> Vec<FontItem> {
    let st = app.state::<AppState>();
    crate::fonts::scan_managed(&st.dir())
}

#[tauri::command]
pub fn list_system_fonts() -> Vec<String> {
    crate::fonts::system_fonts()
}

#[tauri::command]
pub fn read_font(app: AppHandle, path: String) -> Result<Response, String> {
    let st = app.state::<AppState>();
    let bytes = crate::fonts::read_managed(&st.dir(), &path)?;
    Ok(Response::new(bytes))
}

#[tauri::command]
pub async fn pick_fonts(app: AppHandle) -> Result<FontsReport, String> {
    let files: Vec<PathBuf> = rfd::FileDialog::new()
        .set_title("导入字体")
        .add_filter("字体文件", &["ttf", "otf", "woff", "woff2"])
        .pick_files()
        .unwrap_or_default();
    let data_dir = app.state::<AppState>().dir();
    tauri::async_runtime::spawn_blocking(move || crate::fonts::import_paths(&data_dir, &files))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn remove_font(app: AppHandle, path: String) -> Result<FontsReport, String> {
    let st = app.state::<AppState>();
    crate::fonts::remove_managed(&st.dir(), &path)?;
    Ok(FontsReport {
        fonts: crate::fonts::scan_managed(&st.dir()),
        errors: Vec::new(),
    })
}

#[tauri::command]
pub async fn pick_files() -> Result<Vec<String>, String> {
    let files = rfd::FileDialog::new()
        .set_title("选择要导入的书籍")
        .add_filter(
            "电子书",
            &["epub", "txt", "md", "markdown", "html", "htm", "fb2", "pdf", "cbz", "zip", "cbr"],
        )
        .add_filter("所有文件", &["*"])
        .pick_files()
        .unwrap_or_default();
    Ok(files
        .into_iter()
        .map(|p| p.to_string_lossy().to_string())
        .collect())
}

#[tauri::command]
pub async fn import_paths(app: AppHandle, paths: Vec<String>) -> Result<ImportReport, String> {
    tauri::async_runtime::spawn_blocking(move || import_sync(&app, paths))
        .await
        .map_err(|e| e.to_string())?
}

fn import_sync(app: &AppHandle, paths: Vec<String>) -> Result<ImportReport, String> {
    let st = app.state::<AppState>();
    let data_dir = st.dir();
    let mut errors = Vec::new();
    let mut imported = Vec::new();
    for p in paths {
        let path = Path::new(&p);
        if !path.exists() || !path.is_file() {
            errors.push(format!("{}：文件不存在", p));
            continue;
        }
        match formats::import_book(path, &data_dir) {
            Ok(book) => {
                let mut lib = st.library.lock().unwrap();
                if let Some(existing) = lib.iter_mut().find(|b| b.id == book.id) {
                    existing.source_path = book.source_path.clone();
                    existing.cover = book.cover.clone();
                    existing.updated_at = now_ms();
                    imported.push(existing.clone());
                } else {
                    lib.insert(0, book.clone());
                    imported.push(book);
                }
                let _ = store::save_library(&data_dir, &lib);
            }
            Err(e) => errors.push(format!(
                "{}：{}",
                path.file_name()
                    .map(|s| s.to_string_lossy().to_string())
                    .unwrap_or(p),
                e
            )),
        }
    }
    if imported.is_empty() && !errors.is_empty() {
        return Err(errors.join("\n"));
    }
    Ok(ImportReport {
        books: imported,
        errors,
    })
}

#[tauri::command]
pub fn startup_files() -> Vec<String> {
    std::env::args()
        .skip(1)
        .filter(|p| !p.starts_with('-') && Path::new(p).is_file())
        .collect()
}

#[tauri::command]
pub fn remove_book(app: AppHandle, id: String, delete_files: bool) -> Result<(), String> {
    let st = app.state::<AppState>();
    let mut lib = st.library.lock().unwrap();
    lib.retain(|b| b.id != id);
    save_lib(&app, &lib)?;
    drop(lib);
    if delete_files {
        formats::remove_book_files(&st.dir(), &id);
    }
    let mut cache = st.content_cache.lock().unwrap();
    if cache.as_ref().map(|(cid, _)| cid == &id).unwrap_or(false) {
        *cache = None;
    }
    Ok(())
}

#[tauri::command]
pub fn open_book(app: AppHandle, id: String) -> Result<Book, String> {
    let st = app.state::<AppState>();
    let mut book = {
        let mut lib = st.library.lock().unwrap();
        let b = find_book(&mut lib, &id)?;
        b.last_read_at = now_ms();
        b.updated_at = now_ms();
        let clone = b.clone();
        let _ = store::save_library(&st.dir(), &lib);
        clone
    };
    // 目录在打开时按需从 content.json 读取，不写回 library.json。
    // 同时把解析结果放进缓存，随后 get_chapter 不必再读一次文件。
    if let Ok(content) = formats::load_content(&st.dir(), &id) {
        book.toc = content
            .chapters
            .iter()
            .enumerate()
            .map(|(i, ch)| {
                let kind = if ch.kind.is_empty() {
                    formats::kind_of(&ch.title).to_string()
                } else {
                    ch.kind.clone()
                };
                let label = if ch.label.is_empty() {
                    formats::label_of(&ch.title, if ch.no > 0 { ch.no } else { i + 1 }, &kind)
                } else {
                    ch.label.clone()
                };
                ChapterMeta {
                    title: ch.title.clone(),
                    kind,
                    no: if ch.no > 0 { ch.no } else { i + 1 },
                    volume: ch.volume.clone(),
                    label,
                }
            })
            .collect();
        let mut cache = st.content_cache.lock().unwrap();
        if !cache.as_ref().map(|(cid, _)| cid == &id).unwrap_or(false) {
            *cache = Some((id.clone(), Arc::new(content)));
        }
    }
    {
        let mut s = st.settings.lock().unwrap();
        s.last_book = id;
        let _ = store::save_settings(&st.dir(), &s);
    }
    Ok(book)
}

#[tauri::command]
pub fn get_chapter(app: AppHandle, id: String, index: usize) -> Result<ChapterPayload, String> {
    let st = app.state::<AppState>();
    let content = {
        let mut cache = st.content_cache.lock().unwrap();
        let hit = cache
            .as_ref()
            .filter(|(cid, _)| cid == &id)
            .map(|(_, c)| c.clone());
        match hit {
            Some(c) => c,
            None => {
                let loaded = Arc::new(formats::load_content(&st.dir(), &id)?);
                *cache = Some((id.clone(), loaded.clone()));
                loaded
            }
        }
    };
    let total = content.chapters.len();
    if total == 0 {
        return Err("这本书没有可阅读的内容".into());
    }
    let i = index.min(total - 1);
    let ch = &content.chapters[i];
    let kind = if ch.kind.is_empty() {
        formats::kind_of(&ch.title).to_string()
    } else {
        ch.kind.clone()
    };
    let label = if ch.label.is_empty() {
        formats::label_of(&ch.title, if ch.no > 0 { ch.no } else { i + 1 }, &kind)
    } else {
        ch.label.clone()
    };
    let mut volume = ch.volume.clone();
    if volume.is_empty() {
        for j in (0..i).rev() {
            let prev = &content.chapters[j];
            let pk = if prev.kind.is_empty() { formats::kind_of(&prev.title) } else { prev.kind.as_str() };
            if pk == "volume" {
                volume = prev.title.clone();
                break;
            }
        }
    }
    Ok(ChapterPayload {
        index: i,
        title: ch.title.clone(),
        html: ch.html.clone(),
        chapter_count: total,
        prev_title: if i > 0 { Some(content.chapters[i - 1].title.clone()) } else { None },
        next_title: if i + 1 < total { Some(content.chapters[i + 1].title.clone()) } else { None },
        label,
        kind,
        no: if ch.no > 0 { ch.no } else { i + 1 },
        volume,
    })
}

/// 退出阅读器时调用：释放整本书的解析缓存并回收内存。
#[tauri::command]
pub fn reader_closed(app: AppHandle) {
    let st = app.state::<AppState>();
    *st.content_cache.lock().unwrap() = None;
    crate::trim_memory();
}

/// 恢复出厂设置：删除全部个人数据并恢复默认配置。
#[tauri::command]
pub fn factory_reset(app: AppHandle) -> Result<Bootstrap, String> {
    let st = app.state::<AppState>();
    if let Ok(mut bt) = st.btnd.lock() {
        bt.shutdown_managed();
    }
    if let Some(w) = app.get_webview_window("mini") {
        let _ = w.hide();
    }
    *st.content_cache.lock().unwrap() = None;
    *st.mini_target.lock().unwrap() = None;
    st.unlocked.store(false, std::sync::atomic::Ordering::Relaxed);

    let dir = st.dir();
    for name in [
        "library.json",
        "settings.json",
        "progress.json",
        "stats.json",
        "ai-config.json",
        "crash.log",
    ] {
        let _ = std::fs::remove_file(dir.join(name));
    }
    for name in ["books", "fonts", "cache"] {
        let _ = std::fs::remove_dir_all(dir.join(name));
    }
    let temp_cache = st.temp().join("cache");
    let _ = std::fs::remove_dir_all(&temp_cache);
    let _ = std::fs::create_dir_all(&temp_cache);

    let settings = Settings::default();
    {
        let mut cur = st.settings.lock().unwrap();
        *cur = settings.clone();
    }
    *st.library.lock().unwrap() = Vec::new();
    store::ensure_dirs(&dir).map_err(|e| e.to_string())?;
    store::save_settings(&dir, &settings)?;
    store::save_library(&dir, &[])?;
    store::save_stats(&dir, &Stats::default())?;
    let _ = apply_boss_key(&app, &settings.boss_key);
    if let Some(tray) = app.tray_by_id("moread-tray") {
        let _ = tray.set_visible(settings.tray_enabled);
    }
    crate::trim_memory();
    bootstrap_inner(&app)
}

#[tauri::command]
pub fn update_progress(
    app: AppHandle,
    id: String,
    chapter: usize,
    scroll: f64,
    percent: f64,
) -> Result<(), String> {
    let st = app.state::<AppState>();
    let progress = {
        let mut lib = st.library.lock().unwrap();
        let b = find_book(&mut lib, &id)?;
        b.progress.chapter = chapter;
        b.progress.scroll = scroll.max(0.0);
        b.progress.percent = percent.clamp(0.0, 100.0);
        b.last_read_at = now_ms();
        b.updated_at = now_ms();
        b.finished = b.progress.percent >= 99.5;
        b.progress.clone()
    };
    // 只写进度这一小份文件，不再每次滚动都重写整份书库。
    let mut map = store::load_progress(&st.dir());
    map.insert(id, progress);
    store::save_progress_map(&st.dir(), &map)
}

#[tauri::command]
pub fn add_bookmark(
    app: AppHandle,
    id: String,
    chapter: usize,
    percent: f64,
    scroll: Option<f64>,
    excerpt: String,
) -> Result<Book, String> {
    let st = app.state::<AppState>();
    let mut lib = st.library.lock().unwrap();
    let b = find_book(&mut lib, &id)?;
    let bm = Bookmark {
        id: format!("b{}", now_ms()),
        chapter,
        percent,
        scroll,
        excerpt,
        note: String::new(),
        created_at: now_ms(),
    };
    b.bookmarks.push(bm);
    b.updated_at = now_ms();
    let clone = b.clone();
    store::save_library(&st.dir(), &lib)?;
    Ok(clone)
}

#[tauri::command]
pub fn remove_bookmark(app: AppHandle, id: String, bookmark_id: String) -> Result<Book, String> {
    let st = app.state::<AppState>();
    let mut lib = st.library.lock().unwrap();
    let b = find_book(&mut lib, &id)?;
    b.bookmarks.retain(|x| x.id != bookmark_id);
    b.updated_at = now_ms();
    let clone = b.clone();
    store::save_library(&st.dir(), &lib)?;
    Ok(clone)
}

#[tauri::command]
pub fn add_highlight(
    app: AppHandle,
    id: String,
    chapter: usize,
    start: usize,
    end: usize,
    text: String,
    color: String,
    note: String,
) -> Result<Book, String> {
    let st = app.state::<AppState>();
    let mut lib = st.library.lock().unwrap();
    let b = find_book(&mut lib, &id)?;
    if end <= start {
        return Err("选区无效".into());
    }
    b.highlights.push(Highlight {
        id: format!("h{}", now_ms()),
        chapter,
        start,
        end,
        text,
        color,
        note,
        created_at: now_ms(),
    });
    b.updated_at = now_ms();
    let clone = b.clone();
    store::save_library(&st.dir(), &lib)?;
    Ok(clone)
}

#[tauri::command]
pub fn update_highlight_note(
    app: AppHandle,
    id: String,
    highlight_id: String,
    note: String,
) -> Result<Book, String> {
    let st = app.state::<AppState>();
    let mut lib = st.library.lock().unwrap();
    let b = find_book(&mut lib, &id)?;
    if let Some(h) = b.highlights.iter_mut().find(|h| h.id == highlight_id) {
        h.note = note;
    }
    b.updated_at = now_ms();
    let clone = b.clone();
    store::save_library(&st.dir(), &lib)?;
    Ok(clone)
}

#[tauri::command]
pub fn update_highlight_color(
    app: AppHandle,
    id: String,
    highlight_id: String,
    color: String,
) -> Result<Book, String> {
    let st = app.state::<AppState>();
    let mut lib = st.library.lock().unwrap();
    let b = find_book(&mut lib, &id)?;
    if let Some(h) = b.highlights.iter_mut().find(|h| h.id == highlight_id) {
        h.color = color;
    }
    b.updated_at = now_ms();
    let clone = b.clone();
    store::save_library(&st.dir(), &lib)?;
    Ok(clone)
}

#[tauri::command]
pub fn remove_highlight(app: AppHandle, id: String, highlight_id: String) -> Result<Book, String> {
    let st = app.state::<AppState>();
    let mut lib = st.library.lock().unwrap();
    let b = find_book(&mut lib, &id)?;
    b.highlights.retain(|h| h.id != highlight_id);
    b.updated_at = now_ms();
    let clone = b.clone();
    store::save_library(&st.dir(), &lib)?;
    Ok(clone)
}

#[tauri::command]
pub fn toggle_favorite(app: AppHandle, id: String) -> Result<Book, String> {
    let st = app.state::<AppState>();
    let mut lib = st.library.lock().unwrap();
    let b = find_book(&mut lib, &id)?;
    b.favorite = !b.favorite;
    b.updated_at = now_ms();
    let clone = b.clone();
    store::save_library(&st.dir(), &lib)?;
    Ok(clone)
}

#[tauri::command]
pub fn search_book(app: AppHandle, id: String, query: String) -> Result<Vec<SearchHit>, String> {
    let q = query.trim().to_lowercase();
    if q.is_empty() {
        return Ok(Vec::new());
    }
    let st = app.state::<AppState>();
    let content = {
        let mut cache = st.content_cache.lock().unwrap();
        let hit = cache
            .as_ref()
            .filter(|(cid, _)| cid == &id)
            .map(|(_, c)| c.clone());
        match hit {
            Some(c) => c,
            None => {
                let loaded = Arc::new(formats::load_content(&st.dir(), &id)?);
                *cache = Some((id.clone(), loaded.clone()));
                loaded
            }
        }
    };
    let mut hits = Vec::new();
    for (i, ch) in content.chapters.iter().enumerate() {
        let text = formats::plain_text(&ch.html);
        let mut lower = String::with_capacity(text.len());
        let mut map: Vec<usize> = Vec::with_capacity(text.len());
        for (ci, c) in text.chars().enumerate() {
            for lc in c.to_lowercase() {
                lower.push(lc);
                for _ in 0..lc.len_utf8() {
                    map.push(ci);
                }
            }
        }
        let q_len = q.len();
        let mut from = 0usize;
        while let Some(pos) = lower[from..].find(&q) {
            let abs = from + pos;
            let start_char = map.get(abs).copied().unwrap_or(0);
            let end_char = map
                .get(abs + q_len.saturating_sub(1))
                .map(|x| x + 1)
                .unwrap_or(start_char);
            let chars: Vec<char> = text.chars().collect();
            let s = start_char.saturating_sub(24);
            let e = (end_char + 36).min(chars.len());
            let snippet: String = chars[s..e].iter().collect();
            hits.push(SearchHit {
                chapter: i,
                chapter_title: ch.title.clone(),
                snippet: snippet.replace('\n', " "),
                offset: start_char,
            });
            if hits.len() >= 120 {
                return Ok(hits);
            }
            from = abs + q_len;
            if from >= lower.len() {
                break;
            }
        }
    }
    Ok(hits)
}

#[tauri::command]
pub fn add_reading_time(
    app: AppHandle,
    date: String,
    seconds: u64,
    slot: Option<u32>,
    book_id: Option<String>,
    words: Option<u64>,
    session: Option<bool>,
) -> Result<Stats, String> {
    let st = app.state::<AppState>();
    let mut stats = store::load_stats(&st.dir());
    let seconds = seconds.min(3600);
    let words = words.unwrap_or(0).min(2_000_000);
    let counted = session.unwrap_or(false);
    let e = stats.days.entry(date.clone()).or_insert(0);
    *e = e.saturating_add(seconds);
    // 每个小时落进 12 格热力图里的一格（每格 2 小时）
    if let Some(slot) = slot {
        let idx = (slot as usize / 2).min(11);
        let cells = stats.slots.entry(date.clone()).or_insert_with(|| vec![0; 12]);
        if cells.len() != 12 {
            cells.resize(12, 0);
        }
        cells[idx] = cells[idx].saturating_add(seconds);
    }
    if counted {
        *stats.sessions.entry(date.clone()).or_insert(0) += 1;
    }
    if words > 0 {
        *stats.words.entry(date.clone()).or_insert(0) += words;
    }
    if let Some(book_id) = book_id.filter(|s| !s.is_empty()) {
        let entry = stats.books.entry(book_id).or_default();
        entry.seconds = entry.seconds.saturating_add(seconds);
        entry.words = entry.words.saturating_add(words);
        if counted {
            entry.sessions += 1;
        }
        if entry.first_at <= 0 {
            entry.first_at = now_ms();
        }
        entry.last_at = now_ms();
    }
    store::save_stats(&st.dir(), &stats)?;
    Ok(stats)
}

#[tauri::command]
pub fn get_stats(app: AppHandle) -> Result<Stats, String> {
    let st = app.state::<AppState>();
    Ok(store::load_stats(&st.dir()))
}

#[tauri::command]
pub fn open_data_dir(app: AppHandle) -> Result<(), String> {
    let st = app.state::<AppState>();
    std::process::Command::new("explorer")
        .arg(&st.dir())
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn save_book_reading(app: AppHandle, id: String, reading: BookReading) -> Result<Book, String> {
    let st = app.state::<AppState>();
    let book = {
        let mut lib = st.library.lock().unwrap();
        let book = find_book(&mut lib, &id)?;
        book.reading = reading;
        book.reading_initialized = true;
        book.updated_at = now_ms();
        let out = book.clone();
        store::save_library(&st.dir(), &lib)?;
        out
    };
    Ok(book)
}

#[tauri::command]
pub fn update_book_meta(
    app: AppHandle,
    id: String,
    category: String,
    tags: Vec<String>,
) -> Result<Book, String> {
    let st = app.state::<AppState>();
    let book = {
        let mut lib = st.library.lock().unwrap();
        let book = find_book(&mut lib, &id)?;
        book.category = category.trim().to_string();
        book.tags = tags
            .into_iter()
            .map(|t| t.trim().to_string())
            .filter(|t| !t.is_empty())
            .take(24)
            .collect();
        book.tags.sort();
        book.tags.dedup();
        book.updated_at = now_ms();
        let out = book.clone();
        store::save_library(&st.dir(), &lib)?;
        out
    };
    Ok(book)
}

#[tauri::command]
pub fn choose_folder(title: Option<String>) -> Option<String> {
    rfd::FileDialog::new()
        .set_title(title.as_deref().unwrap_or("选择文件夹"))
        .pick_folder()
        .map(|p| p.to_string_lossy().to_string())
}

pub(crate) fn copy_dir_all(src: &Path, dst: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(dst)?;
    for entry in std::fs::read_dir(src)? {
        let entry = entry?;
        if entry.file_name() == "data_dir.txt" || entry.file_name() == "cache" {
            continue;
        }
        let ty = entry.file_type()?;
        let to = dst.join(entry.file_name());
        if ty.is_dir() {
            copy_dir_all(&entry.path(), &to)?;
        } else if ty.is_file() {
            std::fs::copy(entry.path(), &to)?;
        }
    }
    Ok(())
}

fn dir_size(path: &Path) -> u64 {
    let mut total = 0;
    let Ok(entries) = std::fs::read_dir(path) else {
        return 0;
    };
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_dir() {
            total += dir_size(&p);
        } else if let Ok(meta) = entry.metadata() {
            total += meta.len();
        }
    }
    total
}

#[tauri::command]
pub fn storage_info(app: AppHandle) -> Result<StorageInfo, String> {
    let st = app.state::<AppState>();
    let root = st.dir();
    let books_dir = root.join("books");
    let mut books = Vec::new();
    if let Ok(entries) = std::fs::read_dir(&books_dir) {
        for entry in entries.flatten() {
            if !entry.path().is_dir() {
                continue;
            }
            let id = entry.file_name().to_string_lossy().to_string();
            let meta = entry.path().join("book.json");
            let parsed: Option<Book> = std::fs::read(meta)
                .ok()
                .and_then(|b| serde_json::from_slice(&b).ok());
            let bytes = dir_size(&entry.path());
            let resources = dir_size(&entry.path().join("res"));
            let title = parsed
                .as_ref()
                .map(|b| b.title.clone())
                .unwrap_or_else(|| id.clone());
            let format = parsed
                .as_ref()
                .map(|b| b.format.clone())
                .unwrap_or_default();
            books.push(BookStorage {
                id: id.clone(),
                title,
                format,
                bytes,
                resources,
            });
        }
    }
    books.sort_by(|a, b| b.bytes.cmp(&a.bytes));
    let books_bytes: u64 = books.iter().map(|b| b.bytes).sum();
    let temp_cache = st.temp().join("cache");
    let cache_bytes = dir_size(&root.join("cache")) + dir_size(&temp_cache);
    let fonts_bytes = dir_size(&root.join("fonts"));
    let data_bytes = dir_size(&root);
    let total_bytes = data_bytes + dir_size(&temp_cache);
    Ok(StorageInfo {
        data_dir: root.to_string_lossy().to_string(),
        total_bytes,
        books_bytes,
        cache_bytes,
        fonts_bytes,
        other_bytes: total_bytes.saturating_sub(books_bytes + cache_bytes + fonts_bytes),
        books,
    })
}

#[tauri::command]
pub fn clear_cache(app: AppHandle, scope: String, id: Option<String>) -> Result<(), String> {
    let st = app.state::<AppState>();
    let root = st.dir();
    if scope == "book" {
        if let Some(id) = id {
            if !id.chars().all(|c| c.is_ascii_alphanumeric()) {
                return Err("无效的书籍 ID".into());
            }
            let _ = std::fs::remove_dir_all(root.join("books").join(&id).join("res"));
        }
    } else {
        let cache = root.join("cache");
        let _ = std::fs::remove_dir_all(&cache);
        let _ = std::fs::create_dir_all(&cache);
        let temp_cache = st.temp().join("cache");
        let _ = std::fs::remove_dir_all(&temp_cache);
        let _ = std::fs::create_dir_all(&temp_cache);
    }
    Ok(())
}

#[tauri::command]
pub fn move_data_dir(app: AppHandle, target: String) -> Result<String, String> {
    let st = app.state::<AppState>();
    let old = st.dir();
    let target = PathBuf::from(target);
    std::fs::create_dir_all(&target).map_err(|e| format!("无法创建目录：{e}"))?;
    let old_canon = old.canonicalize().unwrap_or(old.clone());
    let new_canon = target.canonicalize().unwrap_or(target.clone());
    if old_canon == new_canon {
        return Ok(old.to_string_lossy().to_string());
    }
    if new_canon.starts_with(&old_canon) {
        return Err("新目录不能放在当前数据目录内部".into());
    }
    copy_dir_all(&old, &new_canon).map_err(|e| format!("迁移失败：{e}"))?;
    store::ensure_dirs(&new_canon).map_err(|e| e.to_string())?;
    let settings = st.settings.lock().unwrap().clone();
    let library = st.library.lock().unwrap().clone();
    store::save_settings(&new_canon, &settings)?;
    store::save_library(&new_canon, &library)?;
    *st.data_dir.write().unwrap() = new_canon.clone();
    crate::remember_data_dir(&app, &new_canon);
    Ok(new_canon.to_string_lossy().to_string())
}

#[tauri::command]
pub fn reset_data_dir(app: AppHandle) -> Result<String, String> {
    let st = app.state::<AppState>();
    let old = st.dir();
    let target = crate::default_data_dir(&app);
    if old == target {
        crate::remember_data_dir(&app, &target);
        return Ok(target.to_string_lossy().to_string());
    }
    std::fs::create_dir_all(&target).map_err(|e| e.to_string())?;
    copy_dir_all(&old, &target).map_err(|e| format!("迁移失败：{e}"))?;
    let settings = st.settings.lock().unwrap().clone();
    let library = st.library.lock().unwrap().clone();
    store::save_settings(&target, &settings)?;
    store::save_library(&target, &library)?;
    *st.data_dir.write().unwrap() = target.clone();
    crate::remember_data_dir(&app, &target);
    Ok(target.to_string_lossy().to_string())
}

#[tauri::command]
pub fn export_settings(app: AppHandle) -> Result<String, String> {
    let st = app.state::<AppState>();
    let settings = st.settings.lock().unwrap().clone();
    let Some(path) = rfd::FileDialog::new()
        .set_title("导出墨悦设置")
        .set_file_name("MoRead-settings.json")
        .add_filter("JSON", &["json"])
        .save_file()
    else {
        return Ok(String::new());
    };
    let bytes = serde_json::to_vec_pretty(&settings).map_err(|e| e.to_string())?;
    std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
pub fn import_settings(app: AppHandle) -> Result<Option<Settings>, String> {
    let Some(path) = rfd::FileDialog::new()
        .set_title("导入墨悦设置")
        .add_filter("JSON", &["json"])
        .pick_file()
    else {
        return Ok(None);
    };
    let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
    let mut settings: Settings =
        serde_json::from_slice(&bytes).map_err(|e| format!("不是有效的墨悦设置文件：{e}"))?;
    let st = app.state::<AppState>();
    settings.window = st.settings.lock().unwrap().window.clone();
    *st.settings.lock().unwrap() = settings.clone();
    store::save_settings(&st.dir(), &settings)?;
    let _ = apply_boss_key(&app, &settings.boss_key);
    Ok(Some(settings))
}

#[tauri::command]
pub fn preview_txt(path: String) -> Result<Vec<crate::model::ChapterMeta>, String> {
    crate::formats::preview_txt(std::path::Path::new(&path))
}

#[tauri::command]
pub fn choose_file(title: Option<String>) -> Option<String> {
    rfd::FileDialog::new()
        .set_title(title.as_deref().unwrap_or("选择文件"))
        .pick_file()
        .map(|p| p.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn webdav_test(url: String, user: String, pass: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || crate::dav::test(&url, &user, &pass))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn webdav_sync(app: AppHandle, mode: String) -> Result<SyncReport, String> {
    let st = app.state::<AppState>();
    let data_dir = st.dir();
    let settings = st.settings.lock().unwrap().clone();
    let report = tauri::async_runtime::spawn_blocking(move || {
        crate::dav::sync(&data_dir, &settings, &mode)
    })
    .await
    .map_err(|e| e.to_string())??;
    // Pull the merged library back into the live process state so the UI sees
    // downloaded progress immediately, without a restart.
    let merged = store::load_library(&st.dir());
    *st.library.lock().unwrap() = merged;
    if let Ok(mut cache) = st.content_cache.lock() {
        *cache = None;
    }
    Ok(report)
}

#[tauri::command]
pub fn win_min(app: AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.minimize();
    }
    crate::trim_memory();
}

#[tauri::command]
pub fn win_resize(app: AppHandle, width: f64, height: f64) {
    if let Some(w) = app.get_webview_window("main") {
        if w.is_fullscreen().unwrap_or(false) {
            let _ = w.set_fullscreen(false);
        }
        if w.is_maximized().unwrap_or(false) {
            let _ = w.unmaximize();
        }
        let mut width = width.clamp(360.0, 2400.0);
        let mut height = height.clamp(480.0, 1600.0);
        if let Ok(Some(monitor)) = w.current_monitor() {
            let s = monitor.size();
            let scale = monitor.scale_factor().max(1.0);
            width = width.min((s.width as f64 / scale - 80.0).max(360.0));
            height = height.min((s.height as f64 / scale - 80.0).max(480.0));
        }
        let _ = w.set_size(LogicalSize::new(width, height));
        let _ = w.center();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

#[tauri::command]
pub fn win_max(app: AppHandle) -> bool {
    if let Some(w) = app.get_webview_window("main") {
        let max = w.is_maximized().unwrap_or(false);
        if max {
            let _ = w.unmaximize();
        } else {
            let _ = w.maximize();
        }
        return !max;
    }
    false
}

#[tauri::command]
pub fn win_close(app: AppHandle) {
    persist_window(&app);
    let (tray_enabled, close_to_tray) = {
        let st = app.state::<AppState>();
        let s = st.settings.lock().unwrap();
        (s.tray_enabled, s.close_to_tray)
    };
    if let Some(w) = app.get_webview_window("main") {
        // 只有“托盘可见 + 用户明确选择后台运行”时才隐藏；
        // 否则叉号必须真正退出，避免关上托盘后窗口消失却还在后台。
        if tray_enabled && close_to_tray {
            let _ = w.hide();
        } else {
            app.exit(0);
        }
    }
}

#[tauri::command]
pub fn set_window_title(app: AppHandle, title: String) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.set_title(&title);
    }
}

#[tauri::command]
pub fn win_quit(app: AppHandle) {
    persist_window(&app);
    app.exit(0);
}

#[tauri::command]
pub fn win_drag(app: AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.start_dragging();
    }
}

#[tauri::command]
pub fn win_fullscreen(app: AppHandle) -> bool {
    if let Some(w) = app.get_webview_window("main") {
        let cur = w.is_fullscreen().unwrap_or(false);
        let _ = w.set_fullscreen(!cur);
        let _ = w.emit("app::fullscreen", !cur);
        return !cur;
    }
    false
}

#[tauri::command]
pub fn win_fullscreen_state(app: AppHandle) -> bool {
    app.get_webview_window("main")
        .and_then(|w| w.is_fullscreen().ok())
        .unwrap_or(false)
}

#[tauri::command]
pub fn notify(app: AppHandle, message: String) {
    let _ = app.emit("app::toast", message);
}

pub fn restore_window(app: &AppHandle) {
    let st = app.state::<AppState>();
    let win = st.settings.lock().unwrap().window.clone();
    if win.len() == 4 {
        if let Some(w) = app.get_webview_window("main") {
            let (x, y, width, height) = (win[0], win[1], win[2], win[3]);
            if width >= 360 && height >= 480 {
                let monitors = app.available_monitors().unwrap_or_default();
                let target = monitors
                    .iter()
                    .find(|m| {
                        let p = m.position();
                        let s = m.size();
                        x >= p.x && y >= p.y && x < p.x + s.width as i32 && y < p.y + s.height as i32
                    })
                    .or_else(|| monitors.first());
                if let Some(m) = target {
                    let p = m.position();
                    let s = m.size();
                    let scale = m.scale_factor().max(1.0);
                    // 设置里保存的是逻辑尺寸；按当前显示器缩放换算，避免 2x 屏上恢复成一半大小。
                    let max_w = ((s.width as f64 / scale) - 80.0).max(360.0);
                    let max_h = ((s.height as f64 / scale) - 80.0).max(480.0);
                    let logical_w = (width as f64).clamp(360.0, max_w);
                    let logical_h = (height as f64).clamp(480.0, max_h);
                    let physical_w = (logical_w * scale).round() as i32;
                    let physical_h = (logical_h * scale).round() as i32;
                    let x = x.clamp(p.x, (p.x + s.width as i32 - physical_w).max(p.x));
                    let y = y.clamp(p.y, (p.y + s.height as i32 - physical_h).max(p.y));
                    let _ = w.set_size(tauri::LogicalSize::new(logical_w, logical_h));
                    let _ = w.set_position(PhysicalPosition::new(x, y));
                }
            }
        }
    }
}


/* ------------------------------ BetterTND -------------------------------- */

fn btnd_status_of(app: &AppHandle) -> BtndStatus {
    let st = app.state::<AppState>();
    let manual = st.settings.lock().unwrap().btnd_dir.clone();
    let mut runner = st.btnd.lock().unwrap();
    crate::btnd::status(&manual, &mut runner)
}

#[tauri::command]
pub fn btnd_status(app: AppHandle) -> BtndStatus {
    btnd_status_of(&app)
}

#[tauri::command]
pub fn btnd_books(app: AppHandle) -> Vec<BtndBook> {
    let st = app.state::<AppState>();
    let manual = st.settings.lock().unwrap().btnd_dir.clone();
    match crate::btnd::locate(&manual) {
        Some(loc) => crate::btnd::scan(&loc.root).1,
        None => Vec::new(),
    }
}

#[tauri::command]
pub fn btnd_choose_dir(app: AppHandle) -> Option<BtndStatus> {
    let picked = rfd::FileDialog::new()
        .set_title("选择番茄书库（BetterTND）安装目录")
        .pick_folder();
    let Some(dir) = picked else { return None };
    {
        let st = app.state::<AppState>();
        let mut s = st.settings.lock().unwrap();
        s.btnd_dir = dir.to_string_lossy().to_string();
        let _ = store::save_settings(&st.dir(), &s);
    }
    Some(btnd_status_of(&app))
}

#[tauri::command]
pub fn btnd_clear_dir(app: AppHandle) -> BtndStatus {
    {
        let st = app.state::<AppState>();
        let mut s = st.settings.lock().unwrap();
        s.btnd_dir.clear();
        let _ = store::save_settings(&st.dir(), &s);
    }
    btnd_status_of(&app)
}

#[tauri::command]
pub fn btnd_start(app: AppHandle) -> Result<BtndStatus, String> {
    let st = app.state::<AppState>();
    let manual = st.settings.lock().unwrap().btnd_dir.clone();
    let loc = crate::btnd::locate(&manual).ok_or_else(|| "没有找到番茄书库".to_string())?;
    {
        let mut runner = st.btnd.lock().unwrap();
        runner.ensure(&loc)?;
    }
    Ok(btnd_status_of(&app))
}

#[tauri::command]
pub fn btnd_stop(app: AppHandle) {
    let st = app.state::<AppState>();
    if let Ok(mut runner) = st.btnd.lock() {
        runner.shutdown_managed();
    };
}

#[tauri::command]
pub fn btnd_updates(app: AppHandle) -> Result<Vec<BtndUpdate>, String> {
    let st = app.state::<AppState>();
    let manual = st.settings.lock().unwrap().btnd_dir.clone();
    let loc = crate::btnd::locate(&manual).ok_or_else(|| "没有找到番茄书库".to_string())?;
    let port = {
        let mut runner = st.btnd.lock().unwrap();
        runner.ensure(&loc)?;
        runner.port
    };
    let mut rows = crate::btnd::updates(port)?;
    // 把更新条目映射回磁盘上的书，方便直接按书打开 / 更新
    let (_dir, books) = crate::btnd::scan(&loc.root);
    for row in rows.iter_mut() {
        if let Some(hit) = books.iter().find(|b| {
            (!row.folder.is_empty() && b.folder == row.folder)
                || (!row.book_name.is_empty()
                    && (b.name == row.book_name || row.book_name.contains(&b.name)))
        }) {
            row.matched_path = hit.path.clone();
        }
    }
    Ok(rows)
}

#[tauri::command]
pub async fn btnd_update(app: AppHandle, path: String) -> Result<BtndJob, String> {
    tauri::async_runtime::spawn_blocking(move || btnd_update_blocking(app, path))
        .await
        .map_err(|e| e.to_string())?
}

fn btnd_update_blocking(app: AppHandle, path: String) -> Result<BtndJob, String> {
    let st = app.state::<AppState>();
    let manual = st.settings.lock().unwrap().btnd_dir.clone();
    let loc = crate::btnd::locate(&manual).ok_or_else(|| "没有找到番茄书库".to_string())?;
    let port = {
        let mut runner = st.btnd.lock().unwrap();
        runner.ensure(&loc)?;
        runner.port
    };
    let target = PathBuf::from(&path);
    let stem = target
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_default();
    let folder = target
        .parent()
        .and_then(|p| p.file_name())
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_default();

    let updates = crate::btnd::updates(port)?;
    let row = updates
        .iter()
        .find(|u| (!folder.is_empty() && u.folder == folder) || (!stem.is_empty() && u.book_name == stem))
        .cloned()
        .ok_or_else(|| "番茄书库里没有这本书的更新记录".to_string())?;
    if row.new_count <= 0 {
        finish_btnd(&app);
        return Ok(BtndJob {
            id: String::new(),
            state: "done".into(),
            stage: "已是最新".into(),
            percent: 100.0,
            book_id: row.book_id,
            book_name: row.book_name,
        });
    }
    crate::btnd::create_job(port, &row.book_id)?;

    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(60 * 40);
    let mut last = BtndJob {
        id: String::new(),
        state: "queued".into(),
        stage: "已交给番茄书库".into(),
        percent: 0.0,
        book_id: row.book_id.clone(),
        book_name: row.book_name.clone(),
    };
    while std::time::Instant::now() < deadline {
        std::thread::sleep(std::time::Duration::from_millis(700));
        let jobs = match crate::btnd::jobs(port) {
            Ok(j) => j,
            Err(_) => break,
        };
        if let Some(job) = jobs
            .iter()
            .filter(|j| j.book_id == row.book_id)
            .max_by_key(|j| j.percent as i64)
        {
            last = job.clone();
            let _ = app.emit("btnd-progress", &last);
            if matches!(job.state.as_str(), "done" | "failed" | "canceled" | "cancelled") {
                finish_btnd(&app);
                return Ok(job.clone());
            }
        }
    }
    finish_btnd(&app);
    Ok(BtndJob { state: "timeout".into(), stage: "等待超时".into(), ..last })
}

fn finish_btnd(app: &AppHandle) {
    let st = app.state::<AppState>();
    if let Ok(mut runner) = st.btnd.lock() {
        runner.shutdown_managed();
    }
    let _ = app.emit("btnd-finished", true);
}

#[tauri::command]
pub fn btnd_open_downloads(app: AppHandle) -> Result<(), String> {
    let st = app.state::<AppState>();
    let manual = st.settings.lock().unwrap().btnd_dir.clone();
    let loc = crate::btnd::locate(&manual).ok_or_else(|| "没有找到番茄书库".to_string())?;
    let dir = crate::btnd::downloads_dir(&loc.root);
    std::process::Command::new("explorer")
        .arg(dir)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}

/* --------------------------- 源文件联动 / 刷新 ---------------------------- */

fn file_stamp(path: &Path) -> (i64, u64) {
    let Ok(md) = std::fs::metadata(path) else { return (0, 0) };
    let mtime = md
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0);
    (mtime, md.len())
}

#[tauri::command]
pub fn book_source_state(app: AppHandle, id: String) -> serde_json::Value {
    let st = app.state::<AppState>();
    let lib = st.library.lock().unwrap();
    let Some(book) = lib.iter().find(|b| b.id == id) else {
        return serde_json::json!({ "exists": false, "changed": false });
    };
    let path = PathBuf::from(&book.source_path);
    let exists = path.is_file();
    let (mtime, size) = file_stamp(&path);
    let changed = exists
        && book.source_mtime > 0
        && (mtime > book.source_mtime || (size > 0 && size != book.source_size));
    serde_json::json!({
        "exists": exists,
        "changed": changed,
        "mtime": mtime,
        "size": size,
        "path": book.source_path,
        "tracked": book.source_mtime > 0,
    })
}

#[tauri::command]
pub fn refresh_book(app: AppHandle, id: String) -> Result<Book, String> {
    let st = app.state::<AppState>();
    let (source, old) = {
        let lib = st.library.lock().unwrap();
        let b = lib.iter().find(|b| b.id == id).ok_or_else(|| "书籍不存在".to_string())?;
        (PathBuf::from(&b.source_path), b.clone())
    };
    if !source.is_file() {
        return Err("源文件已经不在原来位置了".into());
    }
    let fresh = formats::import_book(&source, &st.dir())?;
    let merged = Book {
        progress: old.progress.clone(),
        bookmarks: old.bookmarks.clone(),
        highlights: old.highlights.clone(),
        favorite: old.favorite,
        category: old.category.clone(),
        tags: old.tags.clone(),
        reading: old.reading.clone(),
        reading_initialized: old.reading_initialized,
        added_at: old.added_at,
        last_read_at: old.last_read_at,
        ..fresh
    };
    {
        let mut lib = st.library.lock().unwrap();
        if let Some(slot) = lib.iter_mut().find(|b| b.id == id) {
            *slot = merged.clone();
        } else {
            lib.push(merged.clone());
        }
        store::save_library(&st.dir(), &lib)?;
    }
    if let Ok(mut cache) = st.content_cache.lock() {
        if cache.as_ref().map(|(cid, _)| cid == &id).unwrap_or(false) {
            *cache = None;
        }
    }
    Ok(merged)
}

#[tauri::command]
pub fn btnd_open_book(app: AppHandle, path: String) -> Result<Book, String> {
    let st = app.state::<AppState>();
    let p = PathBuf::from(&path);
    if !p.is_file() {
        return Err("文件不存在".into());
    }
    let id = formats::id_for_path(&p);
    let existing = {
        let lib = st.library.lock().unwrap();
        lib.iter().find(|b| b.id == id).cloned()
    };
    if let Some(old) = existing {
        let (mtime, size) = file_stamp(&p);
        let changed = mtime > old.source_mtime || (size > 0 && size != old.source_size);
        if changed {
            return refresh_book(app, id);
        }
        return Ok(old);
    }
    let book = formats::import_book(&p, &st.dir())?;
    {
        let mut lib = st.library.lock().unwrap();
        lib.push(book.clone());
        store::save_library(&st.dir(), &lib)?;
    }
    Ok(book)
}

/* ------------------------------- 阅读小窗 -------------------------------- */

fn mini_payload_for(app: &AppHandle) -> Result<MiniPayload, String> {
    let st = app.state::<AppState>();
    let (book_id, index) = {
        let guard = st.mini_target.lock().unwrap();
        guard.clone().ok_or_else(|| "小窗还没有打开的书".to_string())?
    };
    let (book, settings, accent, dark) = {
        let lib = st.library.lock().unwrap();
        let book = lib.iter().find(|b| b.id == book_id).cloned().ok_or_else(|| "书籍不存在".to_string())?;
        let s = st.settings.lock().unwrap().clone();
        let accent = s.accent.clone();
        let dark = s.mode == "night" || s.mode == "nighteye" || s.dark;
        (book, s, accent, dark)
    };
    let content = {
        let mut cache = st.content_cache.lock().unwrap();
        let hit = cache.as_ref().filter(|(cid, _)| cid == &book_id).map(|(_, c)| c.clone());
        match hit {
            Some(c) => c,
            None => {
                let loaded = Arc::new(formats::load_content(&st.dir(), &book_id)?);
                *cache = Some((book_id.clone(), loaded.clone()));
                loaded
            }
        }
    };
    let total = content.chapters.len();
    if total == 0 {
        return Err("这本书没有内容".into());
    }
    let i = index.min(total - 1);
    let ch = &content.chapters[i];
    let kind = if ch.kind.is_empty() { formats::kind_of(&ch.title).to_string() } else { ch.kind.clone() };
    let label = if ch.label.is_empty() {
        formats::label_of(&ch.title, if ch.no > 0 { ch.no } else { i + 1 }, &kind)
    } else {
        ch.label.clone()
    };
    Ok(MiniPayload {
        book_id,
        title: book.title,
        author: book.author,
        chapter_title: ch.title.clone(),
        chapter_label: label,
        chapter_index: i,
        chapter_count: total,
        html: ch.html.clone(),
        percent: book.progress.percent,
        settings: settings.mini.clone(),
        accent,
        dark,
        css: settings.custom_css.clone(),
    })
}

/// 小窗在启动时就建好（隐藏），打开时只做 show，避免运行期创建 WebView2 卡住主线程。
const MINI_BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --disable-background-networking --disk-cache-size=33554432 --js-flags=--max-old-space-size=160 --disable-gpu --disable-accelerated-2d-canvas";

pub fn ensure_mini_window(app: &AppHandle) -> Result<tauri::WebviewWindow, String> {
    if let Some(win) = app.get_webview_window("mini") {
        return Ok(win);
    }
    let mini = app.state::<AppState>().settings.lock().unwrap().mini.clone();
    let (w, h) = (mini.width.max(150.0), mini.height.max(100.0));
    // 不启用透明窗口：部分显卡或禁用 GPU 时透明 WebView2 会导致崩溃，普通窗口更稳定。
    let win = tauri::WebviewWindowBuilder::new(app, "mini", tauri::WebviewUrl::App("mini.html".into()))
        .title("墨悦小窗")
        .inner_size(w, h)
        .min_inner_size(150.0, 100.0)
        .decorations(false)
        .resizable(true)
        .skip_taskbar(true)
        .always_on_top(mini.always_on_top)
        // 必须与主窗口使用完全一致的 WebView2 启动参数，否则同一 user data folder
        // 下会因环境选项不一致而报 0x8007139F，导致小窗 WebView 创建失败。
        .additional_browser_args(MINI_BROWSER_ARGS)
        .visible(false)
        .build()
        .map_err(|e| e.to_string())?;
    let _ = win.set_size(tauri::Size::Logical(tauri::LogicalSize::new(w, h)));
    if mini.x != 0.0 || mini.y != 0.0 {
        let _ = win.set_position(tauri::Position::Logical(tauri::LogicalPosition::new(mini.x, mini.y)));
    }
    Ok(win)
}

#[tauri::command]
pub fn mini_open(app: AppHandle, id: String, chapter: Option<usize>) -> Result<(), String> {
    {
        let st = app.state::<AppState>();
        let mut target = st.mini_target.lock().unwrap();
        *target = Some((id, chapter.unwrap_or(0)));
    }
    let win = ensure_mini_window(&app)?;
    win.show().map_err(|e| format!("小窗显示失败：{e}"))?;
    let _ = win.unminimize();
    // 隐藏创建的窗口在部分 WebView2 版本下不会自动显示子 WebView，需显式 show。
    let wv: &tauri::Webview = win.as_ref();
    let _ = wv.show();
    let _ = wv.set_focus();
    let _ = win.set_focus();
    let _ = app.emit_to("mini", "mini-reload", true);
    Ok(())
}

#[tauri::command]
pub fn mini_close(app: AppHandle) {
    if let Some(win) = app.get_webview_window("mini") {
        let _ = win.hide();
    }
}

#[tauri::command]
pub fn mini_payload(app: AppHandle) -> Result<MiniPayload, String> {
    mini_payload_for(&app)
}

#[tauri::command]
pub fn mini_chapter(app: AppHandle, index: usize) -> Result<MiniPayload, String> {
    {
        let st = app.state::<AppState>();
        let mut target = st.mini_target.lock().unwrap();
        if let Some((id, _)) = target.clone() {
            *target = Some((id, index));
        }
    }
    mini_payload_for(&app)
}

#[tauri::command]
pub fn mini_turn(app: AppHandle, dir: i32) -> Result<MiniPayload, String> {
    {
        let st = app.state::<AppState>();
        let mut target = st.mini_target.lock().unwrap();
        let Some((id, index)) = target.clone() else {
            return Err("小窗还没有打开的书".into());
        };
        let next = if dir >= 0 { index.saturating_add(1) } else { index.saturating_sub(1) };
        *target = Some((id, next));
    }
    mini_payload_for(&app)
}

#[tauri::command]
pub fn mini_progress(app: AppHandle, id: String, chapter: usize, scroll: f64, percent: f64) -> Result<(), String> {
    update_progress(app.clone(), id.clone(), chapter, scroll, percent)?;
    let _ = app.emit("mini-progress", serde_json::json!({ "id": id, "chapter": chapter, "scroll": scroll, "percent": percent }));
    Ok(())
}

#[tauri::command]
pub fn mini_apply(app: AppHandle, mini: MiniSettings) -> Result<(), String> {
    let st = app.state::<AppState>();
    {
        let mut s = st.settings.lock().unwrap();
        s.mini = mini.clone();
        let _ = store::save_settings(&st.dir(), &s);
    }
    if let Some(win) = app.get_webview_window("mini") {
        let _ = win.set_always_on_top(mini.always_on_top);
        let _ = app.emit_to("mini", "mini-settings", &mini);
    }
    Ok(())
}

#[tauri::command]
pub fn mini_drag(app: AppHandle) {
    if let Some(win) = app.get_webview_window("mini") {
        let _ = win.start_dragging();
    }
}

/* ------------------------------- 设置窗口 -------------------------------- */

/// 设置页以独立窗口呈现（类似阅读小窗），与主窗口共用同一套前端（index.html?win=settings）。
pub const SETTINGS_WINDOW_LABEL: &str = "settings";

/// 启动时预建隐藏的设置窗口，避免首次打开时现建 WebView2 卡顿。
pub fn ensure_settings_window(app: &AppHandle) -> Result<tauri::WebviewWindow, String> {
    if let Some(win) = app.get_webview_window(SETTINGS_WINDOW_LABEL) {
        return Ok(win);
    }
    let scale = app.state::<AppState>().settings.lock().unwrap().ui_scale as f64;
    let win = tauri::WebviewWindowBuilder::new(
        app,
        SETTINGS_WINDOW_LABEL,
        tauri::WebviewUrl::App("index.html?win=settings".into()),
    )
    .title("墨悦 · 设置")
    .inner_size(960.0, 680.0)
    .min_inner_size(720.0, 540.0)
    .decorations(false)
    .resizable(true)
    // 与主窗口保持完全一致的 WebView2 启动参数，避免 0x8007139F。
    .additional_browser_args(MINI_BROWSER_ARGS)
    .visible(false)
    .build()
    .map_err(|e| e.to_string())?;
    let _ = win.set_zoom(scale.clamp(0.8, 1.6));
    Ok(win)
}

#[tauri::command]
pub fn settings_open(app: AppHandle, tab: Option<String>) -> Result<(), String> {
    let win = ensure_settings_window(&app)?;
    win.show().map_err(|e| format!("设置窗口显示失败：{e}"))?;
    let _ = win.unminimize();
    let wv: &tauri::Webview = win.as_ref();
    let _ = wv.show();
    // 让设置弹窗始终在整个软件（主窗口）正中间打开
    center_settings_over_main(&app, &win);
    let _ = win.set_always_on_top(true);
    let _ = win.set_focus();
    let _ = app.emit_to(SETTINGS_WINDOW_LABEL, "settings-tab", tab.unwrap_or_default());
    let _ = app.emit_to(SETTINGS_WINDOW_LABEL, "settings-reload", true);
    Ok(())
}

/// 计算主窗口外框中心并把设置窗口摆到该中心；主窗口不可见时退回屏幕居中。
fn center_settings_over_main(app: &AppHandle, win: &tauri::WebviewWindow) {
    let ssize = match win.outer_size() {
        Ok(s) if s.width > 0 && s.height > 0 => s,
        _ => {
            let _ = win.center();
            return;
        }
    };
    let placed = if let Some(main) = app.get_webview_window("main") {
        if main.is_visible().unwrap_or(false) && !main.is_minimized().unwrap_or(false) {
            match (main.outer_position(), main.outer_size()) {
                (Ok(mp), Ok(ms)) if ms.width > 0 && ms.height > 0 => {
                    let x = mp.x + (ms.width as i32 - ssize.width as i32) / 2;
                    let y = mp.y + (ms.height as i32 - ssize.height as i32) / 2;
                    Some((x, y))
                }
                _ => None,
            }
        } else {
            None
        }
    } else {
        None
    };
    if let Some((x, y)) = placed {
        // 保证弹窗不会跑到主窗口外或屏幕外
        if let Some(mon) = win.primary_monitor().ok().flatten().or_else(|| win.current_monitor().ok().flatten()) {
            let mx = mon.position().x;
            let my = mon.position().y;
            let mw = mon.size().width as i32;
            let mh = mon.size().height as i32;
            let cx = x.clamp(mx, (mx + mw - ssize.width as i32).max(mx));
            let cy = y.clamp(my, (my + mh - ssize.height as i32).max(my));
            let _ = win.set_position(PhysicalPosition::new(cx, cy));
            return;
        }
        let _ = win.set_position(PhysicalPosition::new(x, y));
    } else {
        let _ = win.center();
    }
}

#[tauri::command]
pub fn settings_close(app: AppHandle) {
    if let Some(win) = app.get_webview_window(SETTINGS_WINDOW_LABEL) {
        let _ = win.set_always_on_top(false);
        let _ = win.hide();
    }
}

#[tauri::command]
pub fn settings_win_min(app: AppHandle) {
    if let Some(win) = app.get_webview_window(SETTINGS_WINDOW_LABEL) {
        let _ = win.minimize();
    }
}

#[tauri::command]
pub fn settings_drag(app: AppHandle) {
    if let Some(win) = app.get_webview_window(SETTINGS_WINDOW_LABEL) {
        let _ = win.start_dragging();
    }
}

/* ------------------------------- 阅读密码 -------------------------------- */

fn hash_code(code: &str) -> String {
    use sha2::{Digest, Sha256};
    let mut h = Sha256::new();
    h.update(b"moread-lock-v1:");
    h.update(code.as_bytes());
    h.finalize().iter().map(|b| format!("{:02x}", b)).collect()
}

#[tauri::command]
pub fn reader_lock_set(app: AppHandle, enabled: bool, code: Option<String>) -> Result<Settings, String> {
    let st = app.state::<AppState>();
    let mut s = st.settings.lock().unwrap();
    if enabled {
        let new_code = code.unwrap_or_default();
        if !new_code.is_empty() {
            if new_code.chars().count() < 4 {
                return Err("密码至少 4 位".into());
            }
            s.lock_code = hash_code(&new_code);
        } else if s.lock_code.is_empty() {
            return Err("请先设置一个密码".into());
        }
    }
    s.lock_enabled = enabled;
    let out = s.clone();
    store::save_settings(&st.dir(), &out)?;
    st.unlocked.store(!enabled, std::sync::atomic::Ordering::Relaxed);
    Ok(out)
}

#[tauri::command]
pub fn reader_unlock(app: AppHandle) -> bool {
    let st = app.state::<AppState>();
    st.unlocked.load(std::sync::atomic::Ordering::Relaxed)
}

#[tauri::command]
pub fn reader_lock_verify(app: AppHandle, code: String) -> bool {
    let st = app.state::<AppState>();
    let ok = {
        let s = st.settings.lock().unwrap();
        !s.lock_enabled || s.lock_code.is_empty() || hash_code(&code) == s.lock_code
    };
    if ok {
        st.unlocked.store(true, std::sync::atomic::Ordering::Relaxed);
    }
    ok
}

/* ---------------------------- 官方 AI / 网络能力 ---------------------------- */

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpRequest {
    pub url: String,
    pub method: Option<String>,
    pub headers: Option<HashMap<String, String>>,
    pub body: Option<String>,
    pub timeout_ms: Option<u64>,
}

fn private_host(host: &str) -> bool {
    let h = host.trim_matches(['[', ']']).to_ascii_lowercase();
    h == "localhost"
        || h == "127.0.0.1"
        || h == "::1"
        || h.starts_with("10.")
        || h.starts_with("192.168.")
        || h.starts_with("172.16.")
        || h.starts_with("172.17.")
        || h.starts_with("172.18.")
        || h.starts_with("172.19.")
        || h.starts_with("172.2")
        || h.starts_with("172.30.")
        || h.starts_with("172.31.")
        || h.ends_with(".local")
}

/// 官方 AI 问答使用的 HTTP 代理。只接受用户配置的 OpenAI 兼容接口，
/// 限制请求体、响应体、超时与重定向，避免把 WebView 变成任意网络通道。
#[tauri::command]
pub async fn http_request(req: HttpRequest) -> Result<serde_json::Value, String> {
    let url = reqwest::Url::parse(req.url.trim()).map_err(|_| "接口地址不是合法 URL".to_string())?;
    let scheme = url.scheme();
    if scheme != "https" && scheme != "http" {
        return Err("只允许 http / https 接口".into());
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("接口地址里不要直接写账号或密钥".into());
    }
    let host = url.host_str().unwrap_or("").to_ascii_lowercase();
    if host.is_empty() {
        return Err("接口地址缺少主机名".into());
    }
    if scheme == "http" && !private_host(&host) {
        return Err("公网接口请使用 https；本机 Ollama 等 localhost 服务可用 http".into());
    }

    let method = req
        .method
        .unwrap_or_else(|| "POST".into())
        .to_ascii_uppercase();
    if !["GET", "POST", "PUT", "PATCH", "DELETE"].contains(&method.as_str()) {
        return Err("不支持的请求方法".into());
    }
    let body = req.body.unwrap_or_default();
    if body.len() > 1024 * 1024 {
        return Err("请求体超过 1 MB".into());
    }
    let timeout = req.timeout_ms.unwrap_or(90000).clamp(4000, 150000);
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_millis(timeout))
        .redirect(reqwest::redirect::Policy::limited(3))
        .build()
        .map_err(|e| e.to_string())?;
    let mut builder = client.request(
        reqwest::Method::from_bytes(method.as_bytes()).map_err(|e| e.to_string())?,
        url,
    );
    if let Some(headers) = req.headers {
        if headers.len() > 24 {
            return Err("请求头过多".into());
        }
        for (k, v) in headers {
            let lk = k.to_ascii_lowercase();
            if matches!(
                lk.as_str(),
                "host" | "content-length" | "connection" | "transfer-encoding"
            ) {
                continue;
            }
            builder = builder.header(&k, v);
        }
    }
    if !body.is_empty() {
        builder = builder.body(body);
    }
    let resp = builder.send().await.map_err(|e| {
        if e.is_timeout() {
            "请求超时，请检查网络或服务商状态".to_string()
        } else if e.is_connect() {
            "无法连接服务器，请检查网络、接口地址与本机服务".to_string()
        } else {
            format!("请求失败：{e}")
        }
    })?;
    let status = resp.status().as_u16();
    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();
    let bytes = resp.bytes().await.map_err(|e| format!("读取响应失败：{e}"))?;
    if bytes.len() > 8 * 1024 * 1024 {
        return Err("响应超过 8 MB".into());
    }
    Ok(serde_json::json!({
        "status": status,
        "body": String::from_utf8_lossy(&bytes).to_string(),
        "contentType": content_type,
        "bytes": bytes.len(),
    }))
}

fn ai_config_path(app: &AppHandle) -> PathBuf {
    app.state::<AppState>().dir().join("ai-config.json")
}

#[tauri::command]
pub fn ai_config_get(app: AppHandle) -> Result<serde_json::Value, String> {
    let path = ai_config_path(&app);
    let text = match std::fs::read_to_string(&path) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(serde_json::json!({})),
        Err(e) => return Err(format!("读取 AI 配置失败：{e}")),
    };
    if text.len() > 64 * 1024 {
        return Ok(serde_json::json!({}));
    }
    Ok(serde_json::from_str(&text).unwrap_or_else(|_| serde_json::json!({})))
}

#[tauri::command]
pub fn ai_config_set(app: AppHandle, config: serde_json::Value) -> Result<(), String> {
    if !config.is_object() {
        return Err("AI 配置格式不正确".into());
    }
    let text = serde_json::to_string(&config).map_err(|e| e.to_string())?;
    if text.len() > 64 * 1024 {
        return Err("AI 配置过大".into());
    }
    let dir = app.state::<AppState>().dir();
    std::fs::create_dir_all(&dir).map_err(|e| format!("创建配置目录失败：{e}"))?;
    let path = dir.join("ai-config.json");
    std::fs::write(&path, text.as_bytes()).map_err(|e| format!("保存 AI 配置失败：{e}"))?;
    Ok(())
}

#[tauri::command]
pub fn open_external(url: String) -> Result<(), String> {
    let u = url.trim();
    if !(u.starts_with("https://") || u.starts_with("http://")) {
        return Err("只允许打开 http / https 链接".into());
    }
    if u.contains(char::is_whitespace) || u.contains('"') || u.contains('\'') {
        return Err("链接包含非法字符".into());
    }
    #[cfg(windows)]
    {
        std::process::Command::new("rundll32.exe")
            .arg("url.dll,FileProtocolHandler")
            .arg(u)
            .spawn()
            .map_err(|e| format!("打开浏览器失败：{e}"))?;
    }
    #[cfg(not(windows))]
    {
        std::process::Command::new("xdg-open")
            .arg(u)
            .spawn()
            .map_err(|e| format!("打开浏览器失败：{e}"))?;
    }
    Ok(())
}

#[tauri::command]
pub fn tray_set_enabled(app: AppHandle, enabled: bool) -> Result<(), String> {
    let (dir, settings) = {
        let st = app.state::<AppState>();
        let mut s = st.settings.lock().unwrap();
        s.tray_enabled = enabled;
        (st.dir(), s.clone())
    };
    store::save_settings(&dir, &settings)?;
    if let Some(tray) = app.tray_by_id("moread-tray") {
        tray.set_visible(enabled)
            .map_err(|e| format!("切换系统托盘失败：{e}"))?;
    }
    Ok(())
}

/// 将引用卡 PNG 写入 Windows 图片剪贴板。WebView 的 ClipboardItem
/// 在部分机器上会被策略拒绝，这条官方通道保证复制图片仍可用。
#[tauri::command]
pub fn copy_png_to_clipboard(png: Vec<u8>) -> Result<(), String> {
    if png.len() > 20 * 1024 * 1024 {
        return Err("图片过大".into());
    }
    #[cfg(windows)]
    {
        use image::GenericImageView;
        use windows_sys::Win32::System::DataExchange::{
            CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData,
        };
        use windows_sys::Win32::Foundation::GlobalFree;
        use windows_sys::Win32::System::Memory::{
            GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE,
        };
        use windows_sys::Win32::System::Ole::CF_DIB;

        let img = image::load_from_memory_with_format(&png, image::ImageFormat::Png)
            .map_err(|e| format!("解码 PNG 失败：{e}"))?;
        let (w, h) = img.dimensions();
        if w == 0 || h == 0 || w as u64 * h as u64 > 60_000_000 {
            return Err("图片尺寸异常".into());
        }
        let rgba = img.to_rgba8();
        let row = ((w * 3 + 3) / 4) * 4;
        let pixels = row as usize * h as usize;
        let total = 40 + pixels;
        let mut dib = vec![0u8; total];
        dib[0..4].copy_from_slice(&40u32.to_le_bytes());
        dib[4..8].copy_from_slice(&(w as i32).to_le_bytes());
        dib[8..12].copy_from_slice(&(h as i32).to_le_bytes());
        dib[12..14].copy_from_slice(&1u16.to_le_bytes());
        dib[14..16].copy_from_slice(&24u16.to_le_bytes());
        dib[20..24].copy_from_slice(&(pixels as u32).to_le_bytes());
        for y in 0..h {
            let src_y = h - 1 - y;
            let dst = 40 + y as usize * row as usize;
            for x in 0..w {
                let p = rgba.get_pixel(x, src_y);
                let o = dst + x as usize * 3;
                dib[o] = p[2];
                dib[o + 1] = p[1];
                dib[o + 2] = p[0];
            }
        }
        unsafe {
            let mut opened = false;
            for _ in 0..4 {
                if OpenClipboard(std::ptr::null_mut()) != 0 {
                    opened = true;
                    break;
                }
                std::thread::sleep(std::time::Duration::from_millis(35));
            }
            if !opened {
                return Err("剪贴板正被其他程序占用，请稍后再试".into());
            }
            let _ = EmptyClipboard();
            let handle = GlobalAlloc(GMEM_MOVEABLE, total);
            if handle.is_null() {
                let _ = CloseClipboard();
                return Err("无法分配剪贴板内存".into());
            }
            let ptr = GlobalLock(handle);
            if ptr.is_null() {
                let _ = GlobalFree(handle);
                let _ = CloseClipboard();
                return Err("无法写入剪贴板内存".into());
            }
            std::ptr::copy_nonoverlapping(dib.as_ptr(), ptr as *mut u8, total);
            let _ = GlobalUnlock(handle);
            if SetClipboardData(CF_DIB as u32, handle as _).is_null() {
                let _ = GlobalFree(handle);
                let _ = CloseClipboard();
                return Err("系统拒绝写入图片剪贴板".into());
            }
            let _ = CloseClipboard();
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = png;
        Err("当前平台暂不支持图片剪贴板".into())
    }
}

/* ------------------------- 自定义小说存放目录 ------------------------- */

const NOVEL_EXTS: [&str; 8] = ["epub", "txt", "md", "markdown", "html", "htm", "fb2", "cbz"];

fn novel_ext_ok(p: &Path) -> bool {
    p.extension()
        .and_then(|e| e.to_str())
        .map(|e| NOVEL_EXTS.contains(&e.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

fn norm_path_str(p: &Path) -> String {
    let canon = p.canonicalize().unwrap_or_else(|_| p.to_path_buf());
    canon.to_string_lossy().to_ascii_lowercase().replace('/', "\\").trim_end_matches('\\').to_string()
}

fn same_path(a: &str, b: &Path) -> bool {
    if a.trim().is_empty() {
        return false;
    }
    norm_path_str(Path::new(a)) == norm_path_str(b)
}

fn is_novel_source(source: &str, root: &Path) -> bool {
    if source.trim().is_empty() {
        return false;
    }
    let sp = norm_path_str(Path::new(source));
    let rp = norm_path_str(root);
    sp.starts_with(&format!("{}\\", rp))
}

fn collect_novel_files(dir: &Path, depth: u8, out: &mut Vec<PathBuf>) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let p = e.path();
        let name = e.file_name().to_string_lossy().to_string();
        if name.starts_with('.') {
            continue;
        }
        if p.is_dir() {
            if depth < 1 {
                collect_novel_files(&p, depth + 1, out);
            }
        } else if novel_ext_ok(&p) {
            out.push(p);
        }
    }
}

fn novel_scan_dir(app: &AppHandle, dir: &str) -> Result<NovelSyncReport, String> {
    let root = PathBuf::from(dir);
    let mut report = NovelSyncReport { dir: dir.to_string(), ..Default::default() };
    if !root.is_dir() {
        report.message = "目录不存在".into();
        return Ok(report);
    }
    let st = app.state::<AppState>();
    let data_dir = st.dir();
    let mut files: Vec<PathBuf> = Vec::new();
    collect_novel_files(&root, 0, &mut files);
    files.sort();
    let mut changed = false;
    {
        let mut lib = st.library.lock().unwrap();
        // 1) 目录里已删除的文件，对应书架条目同步移除
        let before = lib.len();
        lib.retain(|b| {
            if is_novel_source(&b.source_path, &root) {
                Path::new(&b.source_path).is_file()
            } else {
                true
            }
        });
        let removed = before - lib.len();
        if removed > 0 {
            report.removed = removed;
            changed = true;
        }
        for f in &files {
            let meta = match std::fs::metadata(f) {
                Ok(m) => m,
                Err(_) => continue,
            };
            let mtime = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as i64)
                .unwrap_or(0);
            let size = meta.len();
            let fname = f.file_name().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
            let existing_idx = lib.iter().position(|b| same_path(&b.source_path, f));
            if let Some(idx) = existing_idx {
                if lib[idx].source_mtime == mtime && lib[idx].source_size == size {
                    continue;
                }
                // 文件内容有更新：重新解析，保留进度 / 书签 / 笔记 / 收藏
                match formats::import_book(f, &data_dir) {
                    Ok(mut nb) => {
                        let keep = lib[idx].clone();
                        nb.id = keep.id.clone();
                        nb.progress = keep.progress.clone();
                        nb.bookmarks = keep.bookmarks.clone();
                        nb.highlights = keep.highlights.clone();
                        nb.favorite = keep.favorite;
                        nb.finished = keep.finished;
                        nb.category = keep.category.clone();
                        nb.tags = keep.tags.clone();
                        nb.reading = keep.reading.clone();
                        nb.reading_initialized = keep.reading_initialized;
                        nb.added_at = keep.added_at;
                        nb.last_read_at = keep.last_read_at;
                        nb.updated_at = now_ms();
                        nb.source_path = f.to_string_lossy().to_string();
                        nb.source_mtime = mtime;
                        nb.source_size = size;
                        lib[idx] = nb;
                        if let Ok(mut cache) = st.content_cache.lock() {
                            if cache.as_ref().map(|(cid, _)| cid == &keep.id).unwrap_or(false) {
                                *cache = None;
                            }
                        }
                        report.updated += 1;
                        changed = true;
                    }
                    Err(e) => report.message = format!("{} 解析失败：{}", fname, e),
                }
            } else {
                match formats::import_book(f, &data_dir) {
                    Ok(mut nb) => {
                        nb.source_path = f.to_string_lossy().to_string();
                        nb.source_mtime = mtime;
                        nb.source_size = size;
                        lib.insert(0, nb);
                        report.added += 1;
                        changed = true;
                    }
                    Err(e) => report.message = format!("{} 解析失败：{}", fname, e),
                }
            }
        }
        if changed {
            let _ = store::save_library(&data_dir, &lib);
        }
    }
    if report.added + report.updated + report.removed == 0 {
        if report.message.is_empty() {
            report.message = "目录已是最新".into();
        }
    } else {
        report.message = format!("新增 {} 本 · 更新 {} 本 · 移除 {} 本", report.added, report.updated, report.removed);
    }
    Ok(report)
}

/// 后台监听线程的巡检入口：没有配置目录时直接返回。
pub fn novel_watch_tick(app: &AppHandle) -> Result<NovelSyncReport, String> {
    let st = app.state::<AppState>();
    let dir = st.settings.lock().unwrap().novel_dir.clone();
    if dir.trim().is_empty() {
        return Ok(NovelSyncReport::default());
    }
    let report = novel_scan_dir(app, &dir)?;
    if report.added + report.updated + report.removed > 0 {
        let _ = app.emit("novel-sync", &report);
    }
    Ok(report)
}

#[tauri::command]
pub fn novel_dir_set(app: AppHandle, dir: Option<String>) -> Result<NovelSyncReport, String> {
    let st = app.state::<AppState>();
    let clean = dir.unwrap_or_default().trim().to_string();
    if !clean.is_empty() {
        let p = PathBuf::from(&clean);
        if !p.exists() {
            std::fs::create_dir_all(&p).map_err(|e| format!("无法访问目录：{e}"))?;
        }
        if !p.is_dir() {
            return Err("请选择一个文件夹".into());
        }
    }
    {
        let mut s = st.settings.lock().unwrap();
        s.novel_dir = clean.clone();
        let snap = s.clone();
        store::save_settings(&st.dir(), &snap)?;
    }
    if clean.is_empty() {
        return Ok(NovelSyncReport::default());
    }
    let report = novel_scan_dir(&app, &clean)?;
    let _ = app.emit("novel-sync", &report);
    Ok(report)
}

#[tauri::command]
pub fn novel_dir_scan(app: AppHandle) -> Result<NovelSyncReport, String> {
    let st = app.state::<AppState>();
    let dir = st.settings.lock().unwrap().novel_dir.clone();
    if dir.trim().is_empty() {
        return Ok(NovelSyncReport::default());
    }
    let report = novel_scan_dir(&app, &dir)?;
    if report.added + report.updated + report.removed > 0 {
        let _ = app.emit("novel-sync", &report);
    }
    Ok(report)
}

/* ------------------------- 系统壁纸自动取色 ------------------------- */

#[tauri::command]
pub fn wallpaper_color() -> Result<String, String> {
    #[cfg(windows)]
    {
        use windows_sys::Win32::Graphics::Gdi::{GetDC, GetPixel, ReleaseDC, CLR_INVALID};
        use windows_sys::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_CXSCREEN, SM_CYSCREEN};
        unsafe {
            let hdc = GetDC(std::ptr::null_mut());
            if hdc.is_null() {
                return Err("无法读取桌面画面".into());
            }
            let w = GetSystemMetrics(SM_CXSCREEN).max(1);
            let h = GetSystemMetrics(SM_CYSCREEN).max(1);
            let cols = 32i32;
            let rows = 18i32;
            let mut rs = 0f64;
            let mut gs = 0f64;
            let mut bs = 0f64;
            let mut n = 0f64;
            for gy in 0..rows {
                for gx in 0..cols {
                    let x = (w * (2 * gx + 1)) / (2 * cols);
                    let y = (h * (2 * gy + 1)) / (2 * rows);
                    let c = GetPixel(hdc, x, y);
                    if c != CLR_INVALID {
                        rs += (c & 0xff) as f64;
                        gs += ((c >> 8) & 0xff) as f64;
                        bs += ((c >> 16) & 0xff) as f64;
                        n += 1.0;
                    }
                }
            }
            ReleaseDC(std::ptr::null_mut(), hdc);
            if n == 0.0 {
                return Err("读取桌面颜色失败".into());
            }
            let (mut r, mut g, mut b) = (rs / n, gs / n, bs / n);
            let avg = (r + g + b) / 3.0;
            let boost = 1.12;
            r = (avg + (r - avg) * boost).clamp(0.0, 255.0);
            g = (avg + (g - avg) * boost).clamp(0.0, 255.0);
            b = (avg + (b - avg) * boost).clamp(0.0, 255.0);
            Ok(format!("#{:02x}{:02x}{:02x}", r.round() as u8, g.round() as u8, b.round() as u8))
        }
    }
    #[cfg(not(windows))]
    {
        Err("当前平台暂不支持壁纸取色".into())
    }
}
