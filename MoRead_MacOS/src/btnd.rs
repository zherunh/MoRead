//! BetterTND（番茄书库）对接：定位安装目录、直读下载目录、转交更新请求。
//!
//! 原则：
//! * 只读对方的安装目录，不在里面写任何东西；
//! * 只有在“我们自己拉起”的时候才结束进程，用户自己开的绝不碰；
//! * 注册表定位失败时回落到手动目录，再回落到常见安装位置。

use crate::model::{BtndBook, BtndJob, BtndStatus, BtndUpdate};
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
#[cfg(windows)]
use std::os::windows::process::CommandExt;
use std::time::{Duration, Instant};

const UNINSTALL_KEY: &str = r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\{0FD990E4-08F5-4F67-A61D-C4EB94D7617D}_is1";
const WOW_UNINSTALL_KEY: &str = r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\{0FD990E4-08F5-4F67-A61D-C4EB94D7617D}_is1";
const DEFAULT_PORT: u16 = 18424;

pub struct Located {
    pub root: PathBuf,
    pub exe: PathBuf,
    pub source: String,
}

fn is_dir_with_exe(dir: &Path) -> Option<PathBuf> {
    for name in ["TomatoDesk.exe", "betterTND.exe", "TND.exe"] {
        let p = dir.join(name);
        if p.is_file() {
            return Some(p);
        }
    }
    // 安装包有时会多套一层同名文件夹
    let sub = dir.join("TomatoDesk");
    if sub.is_dir() {
        let p = sub.join("TomatoDesk.exe");
        if p.is_file() {
            return Some(p);
        }
    }
    None
}

fn from_path(p: &Path, source: &str) -> Option<Located> {
    let p = p.to_path_buf();
    if let Some(exe) = is_dir_with_exe(&p) {
        return Some(Located { root: p, exe, source: source.to_string() });
    }
    if p.is_file() {
        if let Some(parent) = p.parent() {
            if let Some(exe) = is_dir_with_exe(parent) {
                return Some(Located { root: parent.to_path_buf(), exe, source: source.to_string() });
            }
        }
    }
    None
}

#[cfg(windows)]
fn reg_string(hive: windows_sys::Win32::System::Registry::HKEY, key: &str, value: &str) -> Option<String> {
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegOpenKeyExW, RegQueryValueExW, HKEY, KEY_READ, KEY_WOW64_64KEY, REG_SZ,
    };

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    let sub = wide(key);
    let mut hkey: HKEY = std::ptr::null_mut();
    let rc = unsafe {
        RegOpenKeyExW(
            hive,
            sub.as_ptr(),
            0,
            KEY_READ | KEY_WOW64_64KEY,
            &mut hkey,
        )
    };
    if rc != 0 {
        return None;
    }
    let name = wide(value);
    let mut ty: u32 = 0;
    let mut size: u32 = 0;
    let rc = unsafe {
        RegQueryValueExW(hkey, name.as_ptr(), std::ptr::null(), &mut ty, std::ptr::null_mut(), &mut size)
    };
    if rc != 0 || size == 0 || size > 64 * 1024 {
        unsafe { RegCloseKey(hkey) };
        return None;
    }
    let mut buf = vec![0u8; size as usize];
    let mut ty2 = REG_SZ;
    let rc = unsafe {
        RegQueryValueExW(
            hkey,
            name.as_ptr(),
            std::ptr::null(),
            &mut ty2,
            buf.as_mut_ptr(),
            &mut size,
        )
    };
    unsafe { RegCloseKey(hkey) };
    if rc != 0 {
        return None;
    }
    let words: Vec<u16> = buf
        .chunks_exact(2)
        .map(|c| u16::from_le_bytes([c[0], c[1]]))
        .take_while(|c| *c != 0)
        .collect();
    let text = String::from_utf16_lossy(&words);
    let text = text.trim().trim_matches('"').to_string();
    if text.is_empty() {
        None
    } else {
        Some(text)
    }
}

#[cfg(windows)]
fn from_registry() -> Option<Located> {
    use windows_sys::Win32::System::Registry::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};

    for key in [UNINSTALL_KEY, WOW_UNINSTALL_KEY] {
        for hive in [HKEY_LOCAL_MACHINE, HKEY_CURRENT_USER] {
            for value in ["InstallLocation", "DisplayIcon", "Inno Setup: App Path"] {
                if let Some(raw) = reg_string(hive, key, value) {
                    // DisplayIcon 可能是 "C:\...\TomatoDesk.exe,0"
                    let cleaned = raw.split(',').next().unwrap_or(&raw).trim().to_string();
                    if let Some(l) = from_path(Path::new(&cleaned), "注册表") {
                        return Some(l);
                    }
                }
            }
        }
    }
    None
}

pub fn locate(manual: &str) -> Option<Located> {
    let manual = manual.trim();
    if !manual.is_empty() {
        if let Some(l) = from_path(Path::new(manual), "手动指定") {
            return Some(l);
        }
    }
    #[cfg(windows)]
    if let Some(l) = from_registry() {
        return Some(l);
    }
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(pf) = std::env::var("ProgramFiles") {
        candidates.push(PathBuf::from(&pf).join("BetterTND"));
        candidates.push(PathBuf::from(&pf).join("番茄书库"));
        candidates.push(PathBuf::from(&pf).join("TomatoDesk"));
    }
    if let Ok(pf86) = std::env::var("ProgramFiles(x86)") {
        candidates.push(PathBuf::from(&pf86).join("BetterTND"));
    }
    if let Ok(la) = std::env::var("LOCALAPPDATA") {
        candidates.push(PathBuf::from(&la).join("Programs").join("BetterTND"));
        candidates.push(PathBuf::from(&la).join("Programs").join("TomatoDesk"));
    }
    for c in candidates {
        if let Some(l) = from_path(&c, "常见路径") {
            return Some(l);
        }
    }
    None
}

/// 下载目录：优先引擎配置里的 save_path，其次安装目录下的 downloads。
pub fn downloads_dir(root: &Path) -> PathBuf {
    let cfg = root.join("data").join("engine").join("config.yml");
    if let Ok(text) = fs::read_to_string(&cfg) {
        for line in text.lines() {
            let line = line.trim();
            if let Some(rest) = line.strip_prefix("save_path:") {
                let v = rest.trim().trim_matches('"').trim_matches('\'').to_string();
                if !v.is_empty() {
                    let p = PathBuf::from(&v);
                    if p.is_absolute() {
                        return p;
                    }
                    return root.join(p);
                }
            }
        }
    }
    root.join("downloads")
}

fn port_of(root: &Path) -> u16 {
    let cfg = root.join("data").join("desktop.json");
    if let Ok(text) = fs::read_to_string(&cfg) {
        if let Ok(v) = serde_json::from_str::<Value>(&text) {
            if let Some(p) = v.get("port").and_then(|x| x.as_u64()) {
                if p > 0 && p < 65535 {
                    return p as u16;
                }
            }
        }
    }
    DEFAULT_PORT
}

fn client() -> reqwest::blocking::Client {
    reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(8))
        .connect_timeout(Duration::from_secs(3))
        .no_proxy()
        .build()
        .unwrap_or_else(|_| reqwest::blocking::Client::new())
}

pub fn health(port: u16) -> Option<Value> {
    let url = format!("http://127.0.0.1:{}/health", port);
    let resp = client().get(url).send().ok()?;
    if !resp.status().is_success() {
        return None;
    }
    resp.json::<Value>().ok()
}

fn get_json(port: u16, path: &str) -> Result<Value, String> {
    let url = format!("http://127.0.0.1:{}{}", port, path);
    let resp = client()
        .get(url)
        .send()
        .map_err(|e| format!("无法连接番茄书库服务：{}", e))?;
    if !resp.status().is_success() {
        return Err(format!("番茄书库服务返回 {}", resp.status()));
    }
    resp.json::<Value>().map_err(|e| e.to_string())
}

fn post_json(port: u16, path: &str, body: Value) -> Result<Value, String> {
    let url = format!("http://127.0.0.1:{}{}", port, path);
    let resp = client()
        .post(url)
        .json(&body)
        .send()
        .map_err(|e| format!("无法连接番茄书库服务：{}", e))?;
    if !resp.status().is_success() {
        return Err(format!("番茄书库服务返回 {}", resp.status()));
    }
    resp.json::<Value>().map_err(|e| e.to_string())
}

const BOOK_EXT: [&str; 7] = ["txt", "epub", "pdf", "md", "fb2", "cbz", "zip"];

fn walk(dir: &Path, depth: usize, out: &mut Vec<BtndBook>, limit: usize) {
    if depth > 4 || out.len() >= limit {
        return;
    }
    let Ok(rd) = fs::read_dir(dir) else {
        return;
    };
    for entry in rd.flatten() {
        if out.len() >= limit {
            return;
        }
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') || name.starts_with('~') {
            continue;
        }
        let Ok(md) = entry.metadata() else { continue };
        if md.is_dir() {
            // 跳过缓存 / 素材目录，避免把整盘翻一遍
            if matches!(name.as_str(), "cache" | "tmp" | "temp" | "node_modules" | "covers") {
                continue;
            }
            walk(&path, depth + 1, out, limit);
            continue;
        }
        if !md.is_file() || md.len() < 512 {
            continue;
        }
        let ext = path
            .extension()
            .map(|e| e.to_string_lossy().to_lowercase())
            .unwrap_or_default();
        if !BOOK_EXT.contains(&ext.as_str()) {
            continue;
        }
        let stem = path
            .file_stem()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| name.clone());
        let folder = path
            .parent()
            .and_then(|p| p.file_name())
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_default();
        let mtime = md
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);
        out.push(BtndBook {
            path: path.to_string_lossy().to_string(),
            name: stem,
            format: ext.to_uppercase(),
            size: md.len(),
            mtime,
            folder,
            imported_id: crate::formats::id_for_path(&path),
        });
    }
}

pub fn scan(root: &Path) -> (PathBuf, Vec<BtndBook>) {
    let dir = downloads_dir(root);
    let mut out = Vec::new();
    if dir.is_dir() {
        walk(&dir, 0, &mut out, 4000);
    }
    out.sort_by(|a, b| b.mtime.cmp(&a.mtime));
    (dir, out)
}

fn parse_updates(v: &Value) -> Vec<BtndUpdate> {
    let rows = v
        .get("updates")
        .and_then(|u| u.as_array())
        .cloned()
        .unwrap_or_default();
    rows.into_iter()
        .map(|r| {
            let s = |k: &str| {
                r.get(k)
                    .and_then(|x| x.as_str())
                    .unwrap_or_default()
                    .to_string()
            };
            let n = |k: &str| r.get(k).and_then(|x| x.as_i64()).unwrap_or(0);
            let book_id = match r.get("book_id") {
                Some(Value::String(s)) => s.clone(),
                Some(Value::Number(n)) => n.to_string(),
                _ => String::new(),
            };
            let remote_total = n("remote_total");
            let local_total = n("local_total");
            let mut new_count = n("new_count");
            if new_count <= 0 && remote_total > local_total {
                new_count = remote_total - local_total;
            }
            BtndUpdate {
                book_id,
                book_name: {
                    let name = s("book_name");
                    if name.is_empty() { s("title") } else { name }
                },
                folder: s("folder"),
                new_count,
                remote_total,
                local_total,
                ignored: r.get("is_ignored").and_then(|x| x.as_bool()).unwrap_or(false),
                matched_path: String::new(),
            }
        })
        .filter(|u| !u.book_id.is_empty() && !u.ignored)
        .collect()
}

/// 触发更新扫描并等待扫描结束。BetterTND 的 `/api/updates?start=true` 是异步的，
/// 第一次返回通常运行中且 updates 为空，必须轮询到 running=false 才能拿到结果。
pub fn updates(port: u16) -> Result<Vec<BtndUpdate>, String> {
    let mut v = get_json(port, "/api/updates?start=true")?;
    let deadline = Instant::now() + Duration::from_secs(120);
    loop {
        let running = v.get("running").and_then(|x| x.as_bool()).unwrap_or(false);
        if !running || Instant::now() >= deadline {
            break;
        }
        std::thread::sleep(Duration::from_millis(900));
        v = get_json(port, "/api/updates?start=false")?;
    }
    Ok(parse_updates(&v))
}

fn parse_jobs(v: &Value) -> Vec<BtndJob> {
    let rows = v
        .get("items")
        .or_else(|| v.get("jobs"))
        .and_then(|j| j.as_array())
        .cloned()
        .unwrap_or_default();
    rows.into_iter()
        .map(|j| {
            let s = |k: &str| {
                j.get(k)
                    .and_then(|x| x.as_str())
                    .unwrap_or_default()
                    .to_string()
            };
            let id = match j.get("id") {
                Some(Value::String(s)) => s.clone(),
                Some(Value::Number(n)) => n.to_string(),
                _ => String::new(),
            };
            let book_id = match j.get("book_id") {
                Some(Value::String(s)) => s.clone(),
                Some(Value::Number(n)) => n.to_string(),
                _ => String::new(),
            };
            let p = j.get("progress").cloned().unwrap_or(Value::Null);
            let total = p
                .get("chapter_total")
                .and_then(|x| x.as_f64())
                .unwrap_or(0.0);
            let done = p
                .get("saved_chapters")
                .and_then(|x| x.as_f64())
                .unwrap_or(0.0);
            let state = s("state");
            let percent = if state == "done" {
                100.0
            } else if let Some(v) = p.get("percent").and_then(|x| x.as_f64()) {
                v
            } else if total > 0.0 {
                (done / total) * 100.0
            } else {
                0.0
            };
            let mut stage = s("stage");
            if stage.is_empty() {
                stage = match state.as_str() {
                    "queued" => "等待开始".into(),
                    "running" => "下载正文".into(),
                    "done" => "已完成".into(),
                    "failed" => {
                        let err = p.get("error").and_then(|x| x.as_str()).unwrap_or("");
                        if err.is_empty() { "下载失败".into() } else { err.to_string() }
                    }
                    "canceled" | "cancelled" => "已取消".into(),
                    _ => state.clone(),
                };
            }
            let book_name = {
                let name = s("book_name");
                if name.is_empty() { s("title") } else { name }
            };
            BtndJob {
                id,
                state,
                stage,
                percent: percent.clamp(0.0, 100.0),
                book_id,
                book_name,
            }
        })
        .collect()
}

pub fn jobs(port: u16) -> Result<Vec<BtndJob>, String> {
    let v = get_json(port, "/api/jobs")?;
    Ok(parse_jobs(&v))
}

pub fn create_job(port: u16, book_id: &str) -> Result<(), String> {
    let body = serde_json::json!({ "book_id": book_id });
    post_json(port, "/api/jobs", body).map(|_| ())
}

/* ------------------------------- process -------------------------------- */

pub struct Runner {
    child: Option<Child>,
    pub port: u16,
    pub root: PathBuf,
}

impl Runner {
    pub fn new() -> Self {
        Self { child: None, port: DEFAULT_PORT, root: PathBuf::new() }
    }

    pub fn managed(&self) -> bool {
        self.child.is_some()
    }

    pub fn ensure(&mut self, loc: &Located) -> Result<(), String> {
        self.port = port_of(&loc.root);
        self.root = loc.root.clone();
        if health(self.port).is_some() {
            return Ok(());
        }
        let mut cmd = Command::new(&loc.exe);
        cmd.arg("--serve-only")
            .current_dir(&loc.root)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        #[cfg(windows)]
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
        let child = cmd
            .spawn()
            .map_err(|e| format!("启动番茄书库失败：{}", e))?;
        self.child = Some(child);
        let deadline = Instant::now() + Duration::from_secs(15);
        while Instant::now() < deadline {
            if health(self.port).is_some() {
                return Ok(());
            }
            if let Some(c) = self.child.as_mut() {
                if let Ok(Some(_)) = c.try_wait() {
                    self.child = None;
                    return Err("番茄书库启动后立即退出，请检查安装是否完整".into());
                }
            }
            std::thread::sleep(Duration::from_millis(280));
        }
        Err("番茄书库启动超时".into())
    }

    /// 只结束我们自己拉起的进程树，用户自己的实例不动。
    pub fn shutdown_managed(&mut self) {
        if let Some(mut child) = self.child.take() {
            let pid = child.id();
            #[cfg(windows)]
            {
                let _ = Command::new("taskkill")
                    .args(["/PID", &pid.to_string(), "/T", "/F"])
                    .stdin(Stdio::null())
                    .stdout(Stdio::null())
                    .stderr(Stdio::null())
                    .creation_flags(0x08000000)
                    .status();
            }
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

impl Drop for Runner {
    fn drop(&mut self) {
        self.shutdown_managed();
    }
}

pub fn status(manual: &str, runner: &mut Runner) -> BtndStatus {
    let Some(loc) = locate(manual) else {
        return BtndStatus {
            located: false,
            message: "没有找到番茄书库（BetterTND），可以在下面手动指定安装目录".into(),
            ..Default::default()
        };
    };
    let port = port_of(&loc.root);
    let dl = downloads_dir(&loc.root);
    let h = health(port);
    let mut st = BtndStatus {
        located: true,
        dir: loc.root.to_string_lossy().to_string(),
        exe: loc.exe.to_string_lossy().to_string(),
        downloads: dl.to_string_lossy().to_string(),
        running: h.is_some(),
        managed: runner.managed(),
        port,
        version: h
            .as_ref()
            .and_then(|v| v.get("version").and_then(|x| x.as_str()).map(|s| s.to_string()))
            .unwrap_or_default(),
        source: loc.source.clone(),
        message: String::new(),
    };
    if !dl.is_dir() {
        st.message = "下载目录还不存在：先在番茄书库里下载一本书".into();
    }
    st
}
