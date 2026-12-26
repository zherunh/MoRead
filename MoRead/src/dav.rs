use crate::model::{Book, Settings, Stats, SyncReport};
use crate::store;
use reqwest::blocking::{Client, RequestBuilder};
use reqwest::{Method, StatusCode, Url};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::cell::Cell;
use std::collections::HashMap;
use std::fs;
use std::io::{Cursor, Read, Write};
use std::path::Path;
use std::time::Duration;

pub struct Dav {
    client: Client,
    root: Url,
    user: String,
    pass: String,
    /// 本次同步上传 / 下载的字节数（用于展示流量消耗）
    out_bytes: Cell<u64>,
    in_bytes: Cell<u64>,
}

fn parse_base(url: &str) -> Result<Url, String> {
    let mut u = Url::parse(url.trim()).map_err(|_| "WebDAV 地址格式不正确".to_string())?;
    if !matches!(u.scheme(), "http" | "https") {
        return Err("WebDAV 地址需要以 http:// 或 https:// 开头".into());
    }
    if !u.path().ends_with('/') {
        let p = format!("{}/", u.path());
        u.set_path(&p);
    }
    Ok(u)
}

impl Dav {
    pub fn new(url: &str, user: &str, pass: &str) -> Result<Self, String> {
        let base = parse_base(url)?;
        let root = base.join("MoRead/").map_err(|e| e.to_string())?;
        let client = Client::builder()
            .timeout(Duration::from_secs(30))
            .connect_timeout(Duration::from_secs(10))
            .user_agent("MoRead/1.17-1227")
            .build()
            .map_err(|e| e.to_string())?;
        Ok(Self {
            client,
            root,
            user: user.to_string(),
            pass: pass.to_string(),
            out_bytes: Cell::new(0),
            in_bytes: Cell::new(0),
        })
    }

    fn req(&self, method: Method, url: Url) -> RequestBuilder {
        let mut b = self.client.request(method, url);
        if !self.user.is_empty() {
            b = b.basic_auth(&self.user, Some(&self.pass));
        }
        b
    }

    pub fn test(&self) -> Result<String, String> {
        let body = r#"<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getlastmodified/></d:prop></d:propfind>"#;
        let resp = self
            .req(Method::from_bytes(b"PROPFIND").unwrap(), self.root.clone())
            .header("Depth", "0")
            .header("Content-Type", "application/xml; charset=utf-8")
            .body(body.to_string())
            .send()
            .map_err(|e| format!("连接失败：{}", e))?;
        match resp.status() {
            StatusCode::MULTI_STATUS | StatusCode::OK => Ok("连接成功，云端目录可访问".into()),
            StatusCode::UNAUTHORIZED => Err("用户名或密码不正确（401）".into()),
            StatusCode::NOT_FOUND => Ok("连接成功，云端目录将在首次同步时创建".into()),
            StatusCode::METHOD_NOT_ALLOWED => Ok("服务器可访问（不支持 PROPFIND，将直接尝试上传）".into()),
            s => Err(format!("服务器返回 {}", s.as_u16())),
        }
    }

    fn ensure_dir(&self, url: &Url) -> Result<(), String> {
        let resp = self
            .req(Method::from_bytes(b"MKCOL").unwrap(), url.clone())
            .send()
            .map_err(|e| format!("创建目录失败：{}", e))?;
        match resp.status() {
            StatusCode::CREATED | StatusCode::OK | StatusCode::NO_CONTENT => Ok(()),
            StatusCode::METHOD_NOT_ALLOWED => Ok(()),
            StatusCode::CONFLICT => Err("云端父目录不存在，请检查 WebDAV 地址".into()),
            StatusCode::UNAUTHORIZED => Err("认证失败（401）".into()),
            s => Err(format!("创建云端目录失败：{}", s.as_u16())),
        }
    }

    fn put(&self, url: &Url, data: &[u8]) -> Result<(), String> {
        self.out_bytes.set(self.out_bytes.get() + data.len() as u64);
        let resp = self
            .req(Method::PUT, url.clone())
            .header("Content-Type", "application/octet-stream")
            .body(data.to_vec())
            .send()
            .map_err(|e| format!("上传失败：{}", e))?;
        match resp.status() {
            StatusCode::OK | StatusCode::CREATED | StatusCode::NO_CONTENT => Ok(()),
            StatusCode::UNAUTHORIZED => Err("认证失败（401）".into()),
            s => Err(format!("上传失败：{}", s.as_u16())),
        }
    }

    fn get(&self, url: &Url) -> Result<Option<Vec<u8>>, String> {
        let resp = self
            .req(Method::GET, url.clone())
            .send()
            .map_err(|e| format!("下载失败：{}", e))?;
        match resp.status() {
            StatusCode::OK => {
                let bytes = resp.bytes().map_err(|e| e.to_string())?;
                self.in_bytes.set(self.in_bytes.get() + bytes.len() as u64);
                Ok(Some(bytes.to_vec()))
            }
            StatusCode::NOT_FOUND => Ok(None),
            StatusCode::UNAUTHORIZED => Err("认证失败（401）".into()),
            s => Err(format!("下载失败：{}", s.as_u16())),
        }
    }

    fn url(&self, name: &str) -> Result<Url, String> {
        self.root.join(name).map_err(|e| e.to_string())
    }
}

fn zip_book(dir: &Path) -> Result<Vec<u8>, String> {
    let mut buf = Cursor::new(Vec::new());
    {
        let mut zw = zip::ZipWriter::new(&mut buf);
        let opts = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated);
        let mut add = |name: &str, path: &Path| -> Result<(), String> {
            if let Ok(data) = fs::read(path) {
                zw.start_file(name.to_string(), opts).map_err(|e| e.to_string())?;
                zw.write_all(&data).map_err(|e| e.to_string())?;
            }
            Ok(())
        };
        add("content.json", &dir.join("content.json"))?;
        add("book.json", &dir.join("book.json"))?;
        if let Ok(entries) = fs::read_dir(dir) {
            for e in entries.flatten() {
                let name = e.file_name().to_string_lossy().to_string();
                if name.starts_with("cover.") {
                    add(&name, &e.path())?;
                }
            }
        }
        if let Ok(entries) = fs::read_dir(dir.join("res")) {
            for e in entries.flatten() {
                let name = e.file_name().to_string_lossy().to_string();
                add(&format!("res/{}", name), &e.path())?;
            }
        }
        zw.finish().map_err(|e| e.to_string())?;
    }
    Ok(buf.into_inner())
}

fn unzip_book(data: &[u8], dir: &Path) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let reader = Cursor::new(data);
    let mut archive = zip::ZipArchive::new(reader).map_err(|e| e.to_string())?;
    let mut total = 0u64;
    for i in 0..archive.len() {
        let mut f = archive.by_index(i).map_err(|e| e.to_string())?;
        let name = f.name().to_string();
        if name.contains("..") || name.starts_with('/') || name.starts_with('\\') {
            continue;
        }
        total += f.size();
        if total > 300 * 1024 * 1024 {
            return Err("云端书籍包过大".into());
        }
        let out = dir.join(&name);
        if let Some(parent) = out.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let mut file = fs::File::create(&out).map_err(|e| e.to_string())?;
        let mut buf = Vec::new();
        f.read_to_end(&mut buf).map_err(|e| e.to_string())?;
        file.write_all(&buf).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn merge_stats(a: &mut Stats, b: &Stats) {
    for (k, v) in &b.days {
        let e = a.days.entry(k.clone()).or_insert(0);
        if *v > *e {
            *e = *v;
        }
    }
}

/* ---------------------- 增量同步清单（只传变更项） ---------------------- */

fn hash_bytes(data: &[u8]) -> String {
    let mut h = Sha256::new();
    h.update(data);
    h.finalize().iter().take(16).map(|b| format!("{:02x}", b)).collect()
}

/// 规范化 JSON：递归按键名排序，保证 HashMap 序列化顺序不同也能得到相同哈希。
fn canonical_json(v: &serde_json::Value) -> serde_json::Value {
    match v {
        serde_json::Value::Object(map) => {
            let mut keys: Vec<&String> = map.keys().collect();
            keys.sort();
            let mut out = serde_json::Map::new();
            for k in keys {
                out.insert(k.clone(), canonical_json(&map[k]));
            }
            serde_json::Value::Object(out)
        }
        serde_json::Value::Array(arr) => serde_json::Value::Array(arr.iter().map(canonical_json).collect()),
        other => other.clone(),
    }
}

fn hash_json<T: Serialize>(v: &T) -> String {
    match serde_json::to_value(v) {
        Ok(val) => {
            let canon = canonical_json(&val);
            match serde_json::to_vec(&canon) {
                Ok(bytes) => hash_bytes(&bytes),
                Err(_) => String::new(),
            }
        }
        Err(_) => String::new(),
    }
}

fn meta_hash(book: &Book) -> String {
    hash_json(book)
}

fn content_hash(data_dir: &Path, id: &str) -> String {
    let p = data_dir.join("books").join(id).join("content.json");
    match fs::read(&p) {
        Ok(bytes) => hash_bytes(&bytes),
        Err(_) => String::new(),
    }
}

fn settings_hash(s: &Settings) -> String {
    let mut safe = s.clone();
    safe.dav_pass.clear();
    // 以下字段属于本机行为/连接状态，变化不应触发重新上传整个设置文件
    safe.dav_auto = false;
    safe.sidebar_collapsed = false;
    hash_json(&safe)
}

fn stats_hash(s: &Stats) -> String {
    // Stats 内含多个 HashMap，必须先规范化再哈希，否则每次运行顺序不同会重复上传
    hash_json(s)
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq, Eq)]
struct BookEntry {
    #[serde(rename = "metaHash", default)]
    meta_hash: String,
    #[serde(rename = "contentHash", default)]
    content_hash: String,
    #[serde(rename = "updatedAt", default)]
    updated_at: i64,
}

/// 云端共享清单：只保存跨端一致的字段，不写入任何本机状态。
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct Manifest {
    #[serde(default)]
    v: u32,
    #[serde(default)]
    books: HashMap<String, BookEntry>,
    #[serde(rename = "settingsHash", default)]
    settings_hash: String,
    #[serde(rename = "statsHash", default)]
    stats_hash: String,
}

/// 本机记录：`books/stats_hash/settings_hash` 保存「上次看到的云端指纹」，
/// 各端哈希算法不同（Windows / Android 的 JSON 序列化顺序不同）也能通过本机基线判断
/// 到底是本地变了还是云端变了，避免每次同步都反复重传整本书/整份数据。
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct LocalBookBase {
    #[serde(rename = "metaBase", default)]
    meta_base: String,
    #[serde(rename = "contentBase", default)]
    content_base: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct LocalState {
    #[serde(default)]
    books: HashMap<String, BookEntry>,
    #[serde(rename = "settingsHash", default)]
    settings_hash: String,
    #[serde(rename = "statsHash", default)]
    stats_hash: String,
    #[serde(rename = "localBooks", default)]
    local_books: HashMap<String, LocalBookBase>,
    #[serde(rename = "localSettings", default)]
    local_settings_hash: String,
    #[serde(rename = "localStats", default)]
    local_stats_hash: String,
}

fn state_path(data_dir: &Path) -> std::path::PathBuf {
    data_dir.join("dav_state.json")
}

fn load_state(data_dir: &Path) -> LocalState {
    fs::read(state_path(data_dir))
        .ok()
        .and_then(|b| serde_json::from_slice::<LocalState>(&b).ok())
        .unwrap_or_default()
}

fn save_state(data_dir: &Path, m: &LocalState) {
    if let Ok(bytes) = serde_json::to_vec(m) {
        let _ = fs::write(state_path(data_dir), bytes);
    }
}

fn fmt_bytes(n: u64) -> String {
    if n < 1024 {
        format!("{} B", n)
    } else if n < 1024 * 1024 {
        format!("{:.1} KB", n as f64 / 1024.0)
    } else {
        format!("{:.2} MB", n as f64 / (1024.0 * 1024.0))
    }
}

fn apply_remote_meta(lb: &mut Book, rmeta: &Book) -> bool {
    if rmeta.updated_at <= lb.updated_at {
        return false;
    }
    lb.progress = rmeta.progress.clone();
    lb.bookmarks = rmeta.bookmarks.clone();
    lb.highlights = rmeta.highlights.clone();
    lb.favorite = rmeta.favorite;
    lb.finished = rmeta.finished;
    lb.category = rmeta.category.clone();
    lb.tags = rmeta.tags.clone();
    lb.updated_at = rmeta.updated_at;
    lb.last_read_at = lb.last_read_at.max(rmeta.last_read_at);
    true
}

/// 增量同步：
/// 1. 读取云端 manifest.json（很小）；
/// 2. 通过本机基线判断本地/云端各自的变化，只拉取云端真正变化的元数据、只上传本地真正变化的元数据；
/// 3. 书籍压缩包只在本地内容真正变化（或云端缺失）时上传，已存在本地的书不再重复下载压缩包；
/// 4. 每次同步统计并显示实际上传 / 下载流量。
pub fn sync(data_dir: &Path, settings: &Settings, mode: &str) -> Result<SyncReport, String> {
    if settings.dav_url.trim().is_empty() {
        return Err("请先在设置中填写 WebDAV 地址".into());
    }
    let dav = Dav::new(&settings.dav_url, &settings.dav_user, &settings.dav_pass)?;
    dav.ensure_dir(&dav.root)?;
    let books_root = dav.url("books/")?;
    dav.ensure_dir(&books_root)?;

    let manifest_url = dav.url("manifest.json")?;
    let mut manifest: Manifest = match dav.get(&manifest_url)? {
        Some(bytes) => serde_json::from_slice(&bytes).unwrap_or_default(),
        None => Manifest { v: 2, ..Default::default() },
    };
    if manifest.v == 0 {
        manifest.v = 2;
    }
    let mut state = load_state(data_dir);

    let mut uploaded = 0usize;
    let mut downloaded = 0usize;
    let mut note = String::new();
    let mut local = store::load_library(data_dir);

    // 旧版本 dav_state 迁移：上一次已经同步过的书，以当前本地内容作为基线，
    // 升级后的第一次同步不会把整个书库重传一遍。
    for b in &local {
        if !state.local_books.contains_key(&b.id) && state.books.contains_key(&b.id) {
            state.local_books.insert(
                b.id.clone(),
                LocalBookBase {
                    meta_base: meta_hash(b),
                    content_base: content_hash(data_dir, &b.id),
                },
            );
        }
    }

    /* ---------------------------- 下载 / 合并 ---------------------------- */
    if mode == "download" || mode == "merge" {
        if manifest.books.is_empty() && mode == "download" {
            return Err("云端还没有备份，请先执行一次「上传备份」".into());
        }
        for (id, rentry) in manifest.books.clone() {
            let local_pos = local.iter().position(|b| b.id == id);
            let seen = state.books.get(&id).cloned();
            let remote_meta_changed = match &seen {
                Some(s) => s.meta_hash != rentry.meta_hash,
                None => true,
            };
            if let Some(pos) = local_pos {
                // 本地有书但正文目录缺失：只有这种情况下才按需补下载一次压缩包
                let dir = data_dir.join("books").join(&id);
                if settings.dav_books && !dir.join("content.json").exists() {
                    if let Some(zip) = dav.get(&dav.url(&format!("books/{}.zip", id))?)? {
                        if unzip_book(&zip, &dir).is_ok() {
                            downloaded += 1;
                        }
                    }
                }

                if remote_meta_changed {
                    let mut force_upload = false;
                    if let Some(meta_bytes) = dav.get(&dav.url(&format!("books/{}.json", id))?)? {
                        if let Ok(rmeta) = serde_json::from_slice::<Book>(&meta_bytes) {
                            if apply_remote_meta(&mut local[pos], &rmeta) {
                                downloaded += 1;
                            } else {
                                // 云端指纹变了但内容并不比本地新：以本地为准，下次上传让云端收敛
                                force_upload = true;
                            }
                        } else {
                            force_upload = true;
                        }
                    } else {
                        // 清单里有但云端元数据缺失：让上传阶段补齐
                        force_upload = true;
                    }
                    let le = state.local_books.entry(id.clone()).or_default();
                    if force_upload {
                        // 强制上传阶段用本地版本覆盖云端
                        le.meta_base.clear();
                    } else {
                        le.meta_base = meta_hash(&local[pos]);
                    }
                }

                // 已有本地正文时不再下载压缩包；仅确保本地内容基线已记录
                let ch = content_hash(data_dir, &id);
                let le = state.local_books.entry(id.clone()).or_default();
                if le.content_base.is_empty() && !ch.is_empty() {
                    le.content_base = ch;
                }
                state.books.insert(id.clone(), rentry);
            } else {
                let meta_bytes = match dav.get(&dav.url(&format!("books/{}.json", id))?)? {
                    Some(b) => b,
                    None => continue,
                };
                let rmeta: Book = match serde_json::from_slice(&meta_bytes) {
                    Ok(b) => b,
                    Err(_) => continue,
                };
                let dir = data_dir.join("books").join(&id);
                let mut content_ok = dir.join("content.json").exists();
                if !content_ok && settings.dav_books {
                    if let Some(zip) = dav.get(&dav.url(&format!("books/{}.zip", id))?)? {
                        if unzip_book(&zip, &dir).is_ok() {
                            content_ok = dir.join("content.json").exists();
                        }
                    }
                }
                if content_ok {
                    let mh = meta_hash(&rmeta);
                    let ch = content_hash(data_dir, &id);
                    local.push(rmeta);
                    downloaded += 1;
                    state.local_books.insert(
                        id.clone(),
                        LocalBookBase { meta_base: mh, content_base: ch },
                    );
                    state.books.insert(id.clone(), rentry);
                } else if settings.dav_books {
                    note = "部分云端书籍未下载或解析失败".into();
                } else {
                    note = "部分云端书籍未下载（请开启「同步书籍文件」）".into();
                }
            }
        }

        // 统计（合并耗时数据）：仅当云端统计指纹与上次看到的不同才下载
        if manifest.stats_hash != state.stats_hash {
            if let Some(bytes) = dav.get(&dav.url("stats.json")?)? {
                let remote_stats: Stats = serde_json::from_slice(&bytes).unwrap_or_default();
                let mut stats = store::load_stats(data_dir);
                let before = stats_hash(&stats);
                merge_stats(&mut stats, &remote_stats);
                let after = stats_hash(&stats);
                let _ = store::save_stats(data_dir, &stats);
                if after == before && state.local_stats_hash.is_empty() {
                    state.local_stats_hash = after;
                }
            }
            state.stats_hash = manifest.stats_hash.clone();
        }
        local.sort_by(|a, b| b.last_read_at.cmp(&a.last_read_at));
        store::save_library(data_dir, &local)?;
    }

    /* ---------------------------- 上传 / 合并 ---------------------------- */
    if mode == "upload" || mode == "merge" {
        let mut changed = false;
        for b in &local {
            let mh = meta_hash(b);
            let cur = manifest.books.get(&b.id).cloned();
            let mut le = state.local_books.get(&b.id).cloned().unwrap_or_default();
            let remote_missing = cur.is_none();
            let local_meta_changed = le.meta_base.is_empty() || le.meta_base != mh;

            if remote_missing || local_meta_changed {
                let bytes = serde_json::to_vec(b).map_err(|e| e.to_string())?;
                dav.put(&dav.url(&format!("books/{}.json", b.id))?, &bytes)?;
                uploaded += 1;
                changed = true;
                let entry = BookEntry {
                    meta_hash: mh.clone(),
                    content_hash: cur.as_ref().map(|c| c.content_hash.clone()).unwrap_or_default(),
                    updated_at: b.updated_at,
                };
                manifest.books.insert(b.id.clone(), entry.clone());
                state.books.insert(b.id.clone(), entry);
                le.meta_base = mh.clone();
            }

            if settings.dav_books {
                let ch = content_hash(data_dir, &b.id);
                if !ch.is_empty() {
                    let cur_entry = manifest.books.get(&b.id).cloned().unwrap_or_default();
                    let local_content_changed = le.content_base.is_empty() || le.content_base != ch;
                    // 关键：不再拿跨端不一致的 contentHash 直接比较；只看本地内容相对上次同步是否变化。
                    // 云端已有内容（哪怕哈希算法不同）且本地没改过时直接跳过，避免每次同步重传整本书。
                    if local_content_changed || cur_entry.content_hash.is_empty() {
                        let dir = data_dir.join("books").join(&b.id);
                        let zip = zip_book(&dir)?;
                        dav.put(&dav.url(&format!("books/{}.zip", b.id))?, &zip)?;
                        uploaded += 1;
                        changed = true;
                        let entry = manifest.books.entry(b.id.clone()).or_insert_with(|| BookEntry {
                            meta_hash: mh.clone(),
                            ..Default::default()
                        });
                        entry.content_hash = ch.clone();
                        entry.updated_at = b.updated_at;
                        state.books.insert(b.id.clone(), entry.clone());
                        le.content_base = ch.clone();
                    }
                }
            }
            state.local_books.insert(b.id.clone(), le);
            if !remote_missing {
                if let Some(entry) = manifest.books.get(&b.id) {
                    state.books.entry(b.id.clone()).or_insert_with(|| entry.clone());
                }
            }
        }

        // 设置：只有本机设置相对上次同步发生变化（或云端从未上传过）才上传
        let sh = settings_hash(settings);
        if manifest.settings_hash.is_empty()
            || state.local_settings_hash.is_empty()
            || state.local_settings_hash != sh
        {
            let mut safe = settings.clone();
            safe.dav_pass.clear();
            dav.put(&dav.url("settings.json")?, &serde_json::to_vec(&safe).map_err(|e| e.to_string())?)?;
            manifest.settings_hash = sh.clone();
            changed = true;
        }
        state.local_settings_hash = sh;
        state.settings_hash = manifest.settings_hash.clone();

        // 统计：先按「云端指纹是否变化」决定要不要拉取合并，再只在本地统计确实变化时上传
        if manifest.stats_hash != state.stats_hash {
            if let Some(bytes) = dav.get(&dav.url("stats.json")?)? {
                let remote_stats: Stats = serde_json::from_slice(&bytes).unwrap_or_default();
                let mut stats = store::load_stats(data_dir);
                merge_stats(&mut stats, &remote_stats);
                let _ = store::save_stats(data_dir, &stats);
            }
            state.stats_hash = manifest.stats_hash.clone();
        }
        let stats = store::load_stats(data_dir);
        let sth = stats_hash(&stats);
        let local_stats_changed = state.local_stats_hash.is_empty() || state.local_stats_hash != sth;
        if local_stats_changed && manifest.stats_hash != sth {
            dav.put(&dav.url("stats.json")?, &serde_json::to_vec(&stats).map_err(|e| e.to_string())?)?;
            manifest.stats_hash = sth.clone();
            changed = true;
        }
        state.local_stats_hash = sth;
        state.stats_hash = manifest.stats_hash.clone();

        if changed {
            manifest.v = 2;
            let bytes = serde_json::to_vec(&manifest).map_err(|e| e.to_string())?;
            dav.put(&manifest_url, &bytes)?;
        }
        let _ = store::save_library(data_dir, &local);
    } else {
        // 下载模式：记住远端已看到的指纹；本机基线在下载循环中已同步更新
        state.settings_hash = manifest.settings_hash.clone();
        state.stats_hash = manifest.stats_hash.clone();
        let sth = stats_hash(&store::load_stats(data_dir));
        if state.local_stats_hash.is_empty() {
            state.local_stats_hash = sth;
        }
    }
    save_state(data_dir, &state);

    let up = dav.out_bytes.get();
    let down = dav.in_bytes.get();
    let msg = match mode {
        "upload" => format!("已上传（{} 项变更）", uploaded),
        "download" => format!("已从云端合并（{} 项）", downloaded),
        _ => format!("双向同步完成：上传 {} 项，合并 {} 项", uploaded, downloaded),
    };
    let msg = format!("{} · 流量 上传 {} / 下载 {}", msg, fmt_bytes(up), fmt_bytes(down));
    let msg = if note.is_empty() { msg } else { format!("{}；{}", msg, note) };
    Ok(SyncReport {
        ok: true,
        message: msg,
        uploaded,
        downloaded,
        uploaded_bytes: up,
        downloaded_bytes: down,
    })
}

pub fn test(url: &str, user: &str, pass: &str) -> Result<String, String> {
    let dav = Dav::new(url, user, pass)?;
    dav.test()
}