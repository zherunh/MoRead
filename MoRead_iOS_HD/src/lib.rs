#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod btnd;
mod rss;
mod commands;
mod dav;
mod fonts;
mod formats;
mod model;
mod store;

use model::{Book, BookContent, Settings};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicIsize, Ordering};
use std::sync::{Arc, Mutex};
#[cfg(not(target_os = "ios"))]
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
#[cfg(not(target_os = "ios"))]
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, WindowEvent};
#[cfg(not(target_os = "ios"))]
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

static INSTANCE_MUTEX: AtomicIsize = AtomicIsize::new(0);

pub struct AppState {
    pub data_dir: std::sync::RwLock<PathBuf>,
    pub temp_dir: std::sync::RwLock<PathBuf>,
    pub settings: Mutex<Settings>,
    pub library: Mutex<Vec<Book>>,
    pub content_cache: Mutex<Option<(String, Arc<BookContent>)>>,
    /// BetterTND 进程与端口（只在需要时拉起）
    pub btnd: Mutex<btnd::Runner>,
    /// 阅读小窗当前打开的书与章节
    pub mini_target: Mutex<Option<(String, usize)>>,
    /// 本次运行里是否已经通过密码验证
    pub unlocked: std::sync::atomic::AtomicBool,
}

impl AppState {
    pub fn dir(&self) -> PathBuf {
        self.data_dir.read().map(|p| p.clone()).unwrap_or_default()
    }
    pub fn temp(&self) -> PathBuf {
        self.temp_dir.read().map(|p| p.clone()).unwrap_or_default()
    }
}

/// 旧的默认数据目录（%APPDATA%\com.moread.desktop）
pub fn old_data_dir(app: &AppHandle) -> PathBuf {
    app.path()
        .app_data_dir()
        .unwrap_or_else(|_| PathBuf::from("."))
}

fn dir_writable(dir: &Path) -> bool {
    if std::fs::create_dir_all(dir).is_err() {
        return false;
    }
    let probe = dir.join(".write-test");
    if std::fs::write(&probe, b"1").is_err() {
        return false;
    }
    let _ = std::fs::remove_file(&probe);
    true
}

fn exe_dir() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    exe.parent().map(|p| p.to_path_buf())
}

/// 程序所在目录 / user；不可写时退回旧的 AppData 目录。
pub fn default_data_dir(app: &AppHandle) -> PathBuf {
    if let Some(dir) = exe_dir() {
        let user = dir.join("user");
        if dir_writable(&user) {
            return user;
        }
    }
    old_data_dir(app)
}

/// 程序所在目录 / temp；不可写时退回系统临时目录下的 com.moread.desktop/temp。
pub fn resolve_temp_dir() -> PathBuf {
    if let Some(dir) = exe_dir() {
        let temp = dir.join("temp");
        if dir_writable(&temp) {
            return temp;
        }
    }
    #[cfg(windows)]
    let base = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."))
        .join("com.moread.desktop")
        .join("temp");
    #[cfg(target_os = "macos")]
    let base = std::env::var_os("HOME")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir)
        .join("Library")
        .join("Caches")
        .join("com.moread.macos")
        .join("temp");
    #[cfg(not(any(windows, target_os = "macos")))]
    let base = std::env::temp_dir().join("com.moread.ioshd").join("temp");
    let _ = std::fs::create_dir_all(&base);
    base
}

fn pointer_path(app: &AppHandle) -> PathBuf {
    default_data_dir(app).join("data_dir.txt")
}

pub fn resolve_data_dir(app: &AppHandle) -> PathBuf {
    let default = default_data_dir(app);
    let old = old_data_dir(app);
    if default != old {
        // 首次改用 user 目录时，把旧的 AppData 数据搬过来。
        if !default.join("settings.json").exists() && old.join("settings.json").exists() {
            let _ = crate::commands::copy_dir_all(&old, &default);
            let _ = std::fs::remove_file(default.join("data_dir.txt"));
        }
    }
    for pointer in [pointer_path(app), old.join("data_dir.txt")] {
        if let Ok(text) = std::fs::read_to_string(&pointer) {
            let p = PathBuf::from(text.trim());
            if !text.trim().is_empty() && p.exists() && p.is_dir() {
                return p;
            }
        }
    }
    // 便携模式：exe 同目录放一个 moread.portable 空文件即可把数据放在 MoReadData。
    if let Some(dir) = exe_dir() {
        if dir.join("moread.portable").exists() {
            return dir.join("MoReadData");
        }
    }
    default
}

pub fn remember_data_dir(app: &AppHandle, dir: &Path) {
    let default = default_data_dir(app);
    let _ = std::fs::create_dir_all(&default);
    let pointer = pointer_path(app);
    if dir == default {
        let _ = std::fs::remove_file(pointer);
    } else {
        let _ = std::fs::write(pointer, dir.to_string_lossy().as_bytes());
    }
}

#[cfg(not(target_os = "ios"))]
fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

#[cfg(not(target_os = "ios"))]
fn toggle_visibility(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let visible = w.is_visible().unwrap_or(false);
        let minimized = w.is_minimized().unwrap_or(false);
        if visible && !minimized {
            let _ = w.hide();
        } else {
            let _ = w.show();
            let _ = w.unminimize();
            let _ = w.set_focus();
        }
    }
}

#[cfg(not(target_os = "ios"))]
fn parse_shortcut(s: &str) -> Option<Shortcut> {
    match s.trim() {
        "Alt+`" => Some(Shortcut::new(Some(Modifiers::ALT), Code::Backquote)),
        "Ctrl+Shift+B" => Some(Shortcut::new(
            Some(Modifiers::CONTROL | Modifiers::SHIFT),
            Code::KeyB,
        )),
        "Ctrl+Alt+H" => Some(Shortcut::new(
            Some(Modifiers::CONTROL | Modifiers::ALT),
            Code::KeyH,
        )),
        "Ctrl+Shift+`" => Some(Shortcut::new(
            Some(Modifiers::CONTROL | Modifiers::SHIFT),
            Code::Backquote,
        )),
        _ => None,
    }
}

#[cfg(not(target_os = "ios"))]
pub fn apply_boss_key(app: &AppHandle, accel: &str) -> Result<(), String> {
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();
    if let Some(sc) = parse_shortcut(accel) {
        gs.register(sc).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(target_os = "ios")]
pub fn apply_boss_key(_app: &AppHandle, _accel: &str) -> Result<(), String> {
    Ok(())
}

/// 释放工作集，降低后台常驻内存。
pub fn trim_memory() {
    #[cfg(windows)]
    unsafe {
        use windows_sys::Win32::System::Threading::{GetCurrentProcess, SetProcessWorkingSetSize};
        SetProcessWorkingSetSize(GetCurrentProcess(), usize::MAX, usize::MAX);
    }
}

#[cfg(not(target_os = "ios"))]
pub fn persist_window(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        if let (Ok(pos), Ok(size)) = (w.outer_position(), w.inner_size()) {
            if size.width > 0 && size.height > 0 {
                let st = app.state::<AppState>();
                let mut s = st.settings.lock().unwrap();
                let scale = w.scale_factor().unwrap_or(1.0).max(1.0);
                s.window = vec![
                    pos.x,
                    pos.y,
                    (size.width as f64 / scale).round() as i32,
                    (size.height as f64 / scale).round() as i32,
                ];
                let _ = store::save_settings(&st.dir(), &s);
            }
        }
    }
}

#[cfg(not(target_os = "ios"))]
fn build_tray(app: &tauri::App) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, "show", "显示墨悦", true, None::<&str>)?;
    let cont = MenuItem::with_id(app, "continue", "继续阅读", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&show, &cont, &sep, &quit])?;

    let tray = TrayIconBuilder::with_id("moread-tray")
        .icon(app.default_window_icon().unwrap().clone())
        .menu(&menu)
        .show_menu_on_left_click(false)
        .tooltip("墨悦 · MoRead")
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => show_main(app),
            "continue" => {
                show_main(app);
                let _ = app.emit("tray::continue", ());
            }
            "quit" => {
                persist_window(app);
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        })
        .build(app)?;
    std::mem::forget(tray);
    Ok(())
}

fn mime_of(path: &str) -> &'static str {
    match path
        .rsplit('.')
        .next()
        .unwrap_or("")
        .to_lowercase()
        .as_str()
    {
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "bmp" => "image/bmp",
        "avif" => "image/avif",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        _ => "application/octet-stream",
    }
}

fn serve_book(
    app: &AppHandle,
    request: &tauri::http::Request<Vec<u8>>,
) -> tauri::http::Response<Vec<u8>> {
    let not_found = || {
        tauri::http::Response::builder()
            .status(tauri::http::StatusCode::NOT_FOUND)
            .header("Content-Type", "text/plain; charset=utf-8")
            .body(b"not found".to_vec())
            .unwrap()
    };
    let path = request.uri().path().trim_start_matches('/');
    let mut parts = path.splitn(2, '/');
    let id = parts.next().unwrap_or("");
    let rel = parts.next().unwrap_or("");
    if id.is_empty()
        || !id.chars().all(|c| c.is_ascii_alphanumeric())
        || !(rel.starts_with("res/") || rel.starts_with("cover."))
    {
        return not_found();
    }
    let st = app.state::<AppState>();
    let base = st.dir().join("books").join(id);
    let full = base.join(rel);
    let canon_base = match base.canonicalize() {
        Ok(p) => p,
        Err(_) => return not_found(),
    };
    let canon = match full.canonicalize() {
        Ok(p) => p,
        Err(_) => return not_found(),
    };
    if !canon.starts_with(&canon_base) {
        return not_found();
    }
    match std::fs::read(&canon) {
        Ok(bytes) => tauri::http::Response::builder()
            .status(tauri::http::StatusCode::OK)
            .header("Content-Type", mime_of(&canon.to_string_lossy()))
            .header("Cache-Control", "public, max-age=31536000, immutable")
            .body(bytes)
            .unwrap(),
        Err(_) => not_found(),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(windows)]
    {
        use std::ffi::OsStr;
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::Foundation::{GetLastError, ERROR_ALREADY_EXISTS};
        use windows_sys::Win32::System::Threading::CreateMutexW;
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            FindWindowW, IsIconic, SetForegroundWindow, ShowWindow, SW_RESTORE, SW_SHOW,
        };

        unsafe {
            let name: Vec<u16> = OsStr::new("com.moread.desktop-instance-v1")
                .encode_wide()
                .chain(Some(0))
                .collect();
            let handle = CreateMutexW(std::ptr::null(), 1, name.as_ptr());
            let err = GetLastError();
            if !handle.is_null() && err == ERROR_ALREADY_EXISTS {
                for title in ["墨悦"] {
                    let title: Vec<u16> = OsStr::new(title)
                        .encode_wide()
                        .chain(Some(0))
                        .collect();
                    let hwnd = FindWindowW(std::ptr::null(), title.as_ptr());
                    if !hwnd.is_null() {
                        if IsIconic(hwnd) != 0 {
                            ShowWindow(hwnd, SW_RESTORE);
                        } else {
                            ShowWindow(hwnd, SW_SHOW);
                        }
                        SetForegroundWindow(hwnd);
                        break;
                    }
                }
                return;
            }
            if !handle.is_null() {
                INSTANCE_MUTEX.store(handle as isize, Ordering::Relaxed);
            }
        }
    }

    std::panic::set_hook(Box::new(|info| {
        use std::io::Write;
        #[cfg(windows)]
        let mut path = PathBuf::from(std::env::var_os("APPDATA").unwrap_or_default());
        #[cfg(windows)]
        path.push("com.moread.desktop");
        #[cfg(not(windows))]
        let mut path = std::env::temp_dir().join("com.moread.macos");
        let _ = std::fs::create_dir_all(&path);
        path.push("crash.log");
        if let Ok(mut file) = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(path)
        {
            let _ = writeln!(
                file,
                "\n--- {:?} ---\n{}\n{}",
                std::time::SystemTime::now(),
                info,
                std::backtrace::Backtrace::force_capture()
            );
        }
    }));

    // 缓存目录放进可写的 temp 目录（macOS 下为 ~/Library/Caches/com.moread.macos/temp）。
    let temp_dir = resolve_temp_dir();
    let _ = std::fs::create_dir_all(temp_dir.join("cache"));
    #[cfg(windows)]
    {
        let _ = std::fs::create_dir_all(temp_dir.join("WebView2"));
        std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", temp_dir.join("WebView2"));
    }

    #[allow(unused_mut)]
    let mut builder = tauri::Builder::default();
    #[cfg(not(target_os = "ios"))]
    {
        builder = builder.plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        toggle_visibility(app);
                    }
                })
                .build(),
        );
    }
    #[cfg(target_os = "ios")]
    {
        builder = builder.plugin(tauri_plugin_dialog::init());
    }
    let builder = builder
        .register_uri_scheme_protocol("book", |ctx, request| {
            serve_book(ctx.app_handle(), &request)
        })
        .setup(move |app| {
            let data_dir = resolve_data_dir(app.handle());
            store::ensure_dirs(&data_dir).expect("cannot create data dir");
            let settings = store::load_settings(&data_dir);
            let library = store::load_library(&data_dir);
            app.manage(AppState {
                data_dir: std::sync::RwLock::new(data_dir),
                temp_dir: std::sync::RwLock::new(temp_dir.clone()),
                settings: Mutex::new(settings.clone()),
                library: Mutex::new(library),
                content_cache: Mutex::new(None),
                btnd: Mutex::new(btnd::Runner::new()),
                mini_target: Mutex::new(None),
                unlocked: std::sync::atomic::AtomicBool::new(false),
            });
            #[cfg(not(target_os = "ios"))]
            {
                crate::commands::restore_window(app.handle());
                // 界面缩放（大小变换适配）：启动时恢复上次保存的缩放系数。
                crate::commands::apply_ui_scale(app.handle(), settings.ui_scale);
                // 启动时先创建隐藏的小窗，点击时只做显示，避免运行期创建 WebView 卡顿或失败。
                let _ = crate::commands::ensure_mini_window(app.handle());
                // 设置页使用独立窗口（类似小窗），同样在启动时预建隐藏。
                let _ = crate::commands::ensure_settings_window(app.handle());
                let _ = apply_boss_key(app.handle(), &settings.boss_key);
                build_tray(app)?;
                if !settings.tray_enabled {
                    if let Some(tray) = app.handle().tray_by_id("moread-tray") {
                        let _ = tray.set_visible(false);
                    }
                }
            }
            #[cfg(target_os = "ios")]
            {
                let _ = &settings;
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            #[cfg(not(target_os = "ios"))]
            match event {
            WindowEvent::CloseRequested { api, .. } => {
                let app = window.app_handle();
                if window.label() == "mini" {
                    api.prevent_close();
                    let _ = window.hide();
                    return;
                }
                if window.label() == "settings" {
                    api.prevent_close();
                    let _ = window.hide();
                    return;
                }
                persist_window(app);
                let (tray_enabled, close_to_tray) = {
                    let st = app.state::<AppState>();
                    let s = st.settings.lock().unwrap();
                    (s.tray_enabled, s.close_to_tray)
                };
                if tray_enabled && close_to_tray {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
            WindowEvent::Focused(false) => {
                if window.label() != "main" {
                    return;
                }
                crate::trim_memory();
                let app = window.app_handle();
                let auto = app
                    .state::<AppState>()
                    .settings
                    .lock()
                    .unwrap()
                    .auto_hide_on_blur;
                if auto {
                    let _ = window.hide();
                }
            }
            _ => {}
            }
            #[cfg(target_os = "ios")]
            {
                let _ = (window, event);
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::bootstrap,
            commands::ui_ready,
            commands::save_settings,
            commands::list_fonts,
            commands::list_system_fonts,
            commands::read_font,
            commands::pick_fonts,
            commands::remove_font,
            commands::pick_files,
            commands::import_paths,
            commands::startup_files,
            commands::remove_book,
            commands::open_book,
            commands::get_chapter,
            commands::reader_closed,
            commands::factory_reset,
            commands::update_progress,
            commands::add_bookmark,
            commands::remove_bookmark,
            commands::add_highlight,
            commands::update_highlight_note,
            commands::update_highlight_color,
            commands::remove_highlight,
            commands::toggle_favorite,
            commands::search_book,
            commands::add_reading_time,
            commands::get_stats,
            commands::open_data_dir,
            commands::save_book_reading,
            commands::update_book_meta,
            commands::choose_folder,
            commands::choose_file,
            commands::preview_txt,
            commands::storage_info,
            commands::clear_cache,
            commands::move_data_dir,
            commands::reset_data_dir,
            commands::export_settings,
            commands::import_settings,
            commands::webdav_test,
            commands::webdav_sync,
            commands::win_min,
            commands::win_max,
            commands::win_resize,
            commands::win_close,
            commands::set_window_title,
            commands::win_quit,
            commands::win_drag,
            commands::win_fullscreen,
            commands::win_fullscreen_state,
            commands::notify,
            commands::btnd_status,
            commands::btnd_books,
            commands::btnd_choose_dir,
            commands::btnd_clear_dir,
            commands::btnd_start,
            commands::btnd_stop,
            commands::btnd_updates,
            commands::btnd_update,
            commands::btnd_open_downloads,
            commands::btnd_open_book,
            commands::book_source_state,
            commands::refresh_book,
            commands::mini_open,
            commands::mini_close,
            commands::mini_payload,
            commands::mini_chapter,
            commands::mini_turn,
            commands::mini_progress,
            commands::mini_apply,
            commands::mini_drag,
            commands::settings_open,
            commands::settings_close,
            commands::settings_win_min,
            commands::settings_drag,
            commands::reader_unlock,
            commands::reader_lock_set,
            commands::reader_lock_verify,
            commands::http_request,
            commands::ai_config_get,
            commands::ai_config_set,
            commands::open_external,
        rss::rss_feeds,
        rss::rss_add_feed,
        rss::rss_remove_feed,
        rss::rss_fetch,
            commands::tray_set_enabled,
            commands::copy_png_to_clipboard
        ]);

    builder
        .build(tauri::generate_context!())
        .expect("error while building MoRead")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                #[cfg(not(target_os = "ios"))]
                persist_window(app);
                if let Some(st) = app.try_state::<AppState>() {
                    if let Ok(mut runner) = st.btnd.lock() {
                        runner.shutdown_managed();
                    }
                }
            }
        });
}
