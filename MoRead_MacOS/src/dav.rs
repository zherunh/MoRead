use crate::model::{Book, Settings, Stats, SyncReport};
use crate::store;
use reqwest::blocking::{Client, RequestBuilder};
use reqwest::{Method, StatusCode, Url};
use std::fs;
use std::io::{Cursor, Read, Write};
use std::path::Path;
use std::time::Duration;

pub struct Dav {
    client: Client,
    root: Url,
    user: String,
    pass: String,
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
            .user_agent("MoRead/1.0")
            .build()
            .map_err(|e| e.to_string())?;
        Ok(Self {
            client,
            root,
            user: user.to_string(),
            pass: pass.to_string(),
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

pub fn sync(data_dir: &Path, settings: &Settings, mode: &str) -> Result<SyncReport, String> {
    if settings.dav_url.trim().is_empty() {
        return Err("请先在设置中填写 WebDAV 地址".into());
    }
    let dav = Dav::new(&settings.dav_url, &settings.dav_user, &settings.dav_pass)?;
    dav.ensure_dir(&dav.root)?;
    let books_root = dav.url("books/")?;
    dav.ensure_dir(&books_root)?;

    let mut uploaded = 0usize;
    let mut downloaded = 0usize;
    let mut note = String::new();

    let mut local = store::load_library(data_dir);
    let remote_url = dav.url("library.json")?;

    if mode == "upload" || mode == "merge" {
        // merge remote first when merging
    }

    if mode == "download" || mode == "merge" {
        if let Some(bytes) = dav.get(&remote_url)? {
            let remote: Vec<Book> = serde_json::from_slice(&bytes).unwrap_or_default();
            for rb in remote {
                if let Some(lb) = local.iter_mut().find(|b| b.id == rb.id) {
                    if rb.updated_at > lb.updated_at {
                        lb.progress = rb.progress;
                        lb.bookmarks = rb.bookmarks;
                        lb.highlights = rb.highlights;
                        lb.favorite = rb.favorite;
                        lb.finished = rb.finished;
                        lb.updated_at = rb.updated_at;
                        lb.last_read_at = lb.last_read_at.max(rb.last_read_at);
                        downloaded += 1;
                    }
                } else {
                    let dir = data_dir.join("books").join(&rb.id);
                    let has_content = dir.join("content.json").exists();
                    if !has_content {
                        if settings.dav_books {
                            if let Some(zip) = dav.get(&dav.url(&format!("books/{}.zip", rb.id))?)? {
                                unzip_book(&zip, &dir)?;
                            }
                        }
                    }
                    if dir.join("content.json").exists() {
                        local.push(rb);
                        downloaded += 1;
                    } else {
                        note = "部分云端书籍未下载（请开启「同步书籍文件」）".into();
                    }
                }
            }
        } else if mode == "download" {
            return Err("云端还没有备份，请先执行一次「上传备份」".into());
        }
    }

    if mode == "upload" || mode == "merge" {
        local.sort_by(|a, b| b.last_read_at.cmp(&a.last_read_at));
        store::save_library(data_dir, &local)?;
        dav.put(&remote_url, &serde_json::to_vec(&local).map_err(|e| e.to_string())?)?;
        uploaded += 1;

        let mut safe = settings.clone();
        safe.dav_pass.clear();
        dav.put(
            &dav.url("settings.json")?,
            &serde_json::to_vec(&safe).map_err(|e| e.to_string())?,
        )?;
        let mut stats = store::load_stats(data_dir);
        if let Some(bytes) = dav.get(&dav.url("stats.json")?)? {
            let remote_stats: Stats = serde_json::from_slice(&bytes).unwrap_or_default();
            merge_stats(&mut stats, &remote_stats);
        }
        dav.put(
            &dav.url("stats.json")?,
            &serde_json::to_vec(&stats).map_err(|e| e.to_string())?,
        )?;

        if settings.dav_books {
            for b in &local {
                let dir = data_dir.join("books").join(&b.id);
                if !dir.join("content.json").exists() {
                    continue;
                }
                let zip = zip_book(&dir)?;
                dav.put(&dav.url(&format!("books/{}.zip", b.id))?, &zip)?;
                uploaded += 1;
            }
        }
    }

    if mode == "download" {
        local.sort_by(|a, b| b.last_read_at.cmp(&a.last_read_at));
        store::save_library(data_dir, &local)?;
    }

    let mut stats = store::load_stats(data_dir);
    if let Some(bytes) = dav.get(&dav.url("stats.json")?)? {
        let remote_stats: Stats = serde_json::from_slice(&bytes).unwrap_or_default();
        merge_stats(&mut stats, &remote_stats);
        let _ = store::save_stats(data_dir, &stats);
    }

    let msg = match mode {
        "upload" => format!("已上传书库与进度（{} 项）", uploaded),
        "download" => format!("已从云端合并（{} 项）", downloaded),
        _ => format!("双向同步完成：上传 {} 项，合并 {} 项", uploaded, downloaded),
    };
    let msg = if note.is_empty() { msg } else { format!("{}；{}", msg, note) };
    Ok(SyncReport {
        ok: true,
        message: msg,
        uploaded,
        downloaded,
    })
}

pub fn test(url: &str, user: &str, pass: &str) -> Result<String, String> {
    let dav = Dav::new(url, user, pass)?;
    dav.test()
}
