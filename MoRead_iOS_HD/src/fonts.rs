use crate::model::{FontItem, FontsReport};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};

const SUPPORTED: [&str; 4] = ["ttf", "otf", "woff", "woff2"];
const MAX_FONT: u64 = 64 * 1024 * 1024;

pub fn managed_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("fonts")
}

fn extension(path: &Path) -> String {
    path.extension()
        .map(|s| s.to_string_lossy().to_lowercase())
        .unwrap_or_default()
}

fn family_from_stem(stem: &str) -> String {
    let mut family = stem.to_string();
    for suffix in ["-Regular", "-Bold", "-Light", "-Medium", "_Regular"] {
        family = family.replace(suffix, "");
    }
    family.trim().to_string()
}

fn family_from_managed_name(name: &str) -> String {
    let stem = Path::new(name)
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_default();
    family_from_stem(stem.split("__").nth(1).unwrap_or(&stem))
}

fn safe_stem(path: &Path) -> String {
    let stem = path
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "font".into());
    let mut out = String::new();
    for c in stem.chars() {
        if out.chars().count() >= 56 {
            break;
        }
        if matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') || c.is_control() {
            continue;
        }
        out.push(c);
    }
    let out = out.trim();
    if out.is_empty() {
        "font".into()
    } else {
        out.to_string()
    }
}

fn table_ok(data: &[u8]) -> Result<(), String> {
    if data.len() < 12 {
        return Err("字体文件不完整".into());
    }
    let tag = &data[0..4];
    let sfnt = matches!(tag, b"\x00\x01\x00\x00" | b"true" | b"OTTO");
    if !sfnt {
        return Err("不是有效的 TrueType / OpenType 字体".into());
    }
    let num_tables = u16::from_be_bytes([data[4], data[5]]) as usize;
    if num_tables == 0 || num_tables > 256 {
        return Err("字体表数量异常".into());
    }
    let dir_end = 12 + num_tables * 16;
    if data.len() < dir_end {
        return Err("字体表目录不完整".into());
    }

    let mut has_cmap = false;
    let mut has_head = false;
    let mut has_hhea = false;
    let mut has_hmtx = false;
    let mut has_maxp = false;
    let mut has_glyf = false;
    let mut has_loca = false;
    let mut has_cff = false;

    for i in 0..num_tables {
        let at = 12 + i * 16;
        let tag = &data[at..at + 4];
        let offset = u32::from_be_bytes([data[at + 8], data[at + 9], data[at + 10], data[at + 11]])
            as usize;
        let length = u32::from_be_bytes([
            data[at + 12],
            data[at + 13],
            data[at + 14],
            data[at + 15],
        ]) as usize;
        if offset.checked_add(length).map_or(true, |end| end > data.len()) {
            return Err("字体表越界，文件可能已损坏".into());
        }
        match tag {
            b"cmap" => has_cmap = true,
            b"head" => has_head = true,
            b"hhea" => has_hhea = true,
            b"hmtx" => has_hmtx = true,
            b"maxp" => has_maxp = true,
            b"glyf" => has_glyf = true,
            b"loca" => has_loca = true,
            b"CFF " | b"CFF2" => has_cff = true,
            _ => {}
        }
    }

    if !(has_cmap && has_head && has_hhea && has_hmtx && has_maxp) {
        return Err("字体缺少必要的字符表".into());
    }
    if tag == b"OTTO" {
        if !has_cff {
            return Err("OpenType 字体缺少 CFF 轮廓表".into());
        }
    } else if !(has_glyf && has_loca) {
        return Err("TrueType 字体缺少 glyf / loca 轮廓表".into());
    }
    Ok(())
}

fn normalize_for_webview(data: &mut [u8], ext: &str) {
    // Chromium's OTS sanitizer rejects vhea version 1.1 (used by some CJK fonts)
    // even though the extra version fields are compatible with 1.0. Downgrade the
    // version tag when importing so WebView2 can actually load the font.
    if !matches!(ext, "ttf" | "otf") || data.len() < 12 {
        return;
    }
    let num_tables = u16::from_be_bytes([data[4], data[5]]) as usize;
    if num_tables == 0 || num_tables > 256 || data.len() < 12 + num_tables * 16 {
        return;
    }
    for i in 0..num_tables {
        let at = 12 + i * 16;
        if &data[at..at + 4] != b"vhea" {
            continue;
        }
        let offset = u32::from_be_bytes([data[at + 8], data[at + 9], data[at + 10], data[at + 11]]) as usize;
        if offset + 4 <= data.len() && data[offset..offset + 4] == [0, 1, 0, 1] {
            data[offset..offset + 4].copy_from_slice(&[0, 1, 0, 0]);
        }
    }
}

fn validate(data: &[u8], ext: &str) -> Result<(), String> {
    if data.len() < 12 {
        return Err("字体文件不完整".into());
    }
    match ext {
        "ttf" | "otf" => table_ok(data),
        "woff" => {
            if &data[0..4] != b"wOFF" {
                return Err("不是有效的 WOFF 字体".into());
            }
            let num_tables = u16::from_be_bytes([data[12], data[13]]) as usize;
            if num_tables == 0 || 44 + num_tables * 20 > data.len() {
                return Err("WOFF 字体表目录不完整".into());
            }
            Ok(())
        }
        "woff2" => {
            if &data[0..4] != b"wOF2" {
                return Err("不是有效的 WOFF2 字体".into());
            }
            Ok(())
        }
        _ => Err("只支持 TTF / OTF / WOFF / WOFF2 字体".into()),
    }
}

fn import_one(dir: &Path, src: &Path) -> Result<Option<FontItem>, String> {
    let ext = extension(src);
    if !SUPPORTED.contains(&ext.as_str()) {
        return Err("只支持 TTF / OTF / WOFF / WOFF2 字体".into());
    }
    let meta = fs::metadata(src).map_err(|e| format!("读取字体失败: {}", e))?;
    if !meta.is_file() {
        return Err("不是字体文件".into());
    }
    if meta.len() > MAX_FONT {
        return Err("字体文件超过 64MB".into());
    }
    let mut data = fs::read(src).map_err(|e| format!("读取字体失败: {}", e))?;
    normalize_for_webview(&mut data, &ext);
    validate(&data, &ext)?;

    let hash = format!("{:x}", Sha256::digest(&data));
    let short = &hash[..12];
    let family = family_from_managed_name(&format!("x__{}", safe_stem(src)));
    let name = format!("{short}__{}.{}" , safe_stem(src), ext);
    let dest = dir.join(&name);
    if !dest.exists() {
        fs::create_dir_all(dir).map_err(|e| format!("创建字体库失败: {}", e))?;
        fs::write(&dest, &data).map_err(|e| format!("保存字体失败: {}", e))?;
    }
    Ok(Some(FontItem {
        family,
        file_name: name,
        path: dest.to_string_lossy().to_string(),
        format: ext,
        size: data.len() as u64,
    }))
}

pub fn scan_managed(data_dir: &Path) -> Vec<FontItem> {
    let dir = managed_dir(data_dir);
    let entries = match fs::read_dir(&dir) {
        Ok(e) => e,
        Err(_) => return Vec::new(),
    };
    let mut out = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let ext = extension(&path);
        if !SUPPORTED.contains(&ext.as_str()) {
            continue;
        }
        let meta = match entry.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };
        if meta.len() > MAX_FONT {
            continue;
        }
        let file_name = path
            .file_name()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_default();
        let family = family_from_managed_name(&file_name);
        if family.is_empty() {
            continue;
        }
        out.push(FontItem {
            family,
            file_name,
            path: path.to_string_lossy().to_string(),
            format: ext,
            size: meta.len(),
        });
    }
    out.sort_by(|a, b| a.family.to_lowercase().cmp(&b.family.to_lowercase()));
    out.dedup_by(|a, b| a.path == b.path);
    out
}

pub fn import_paths(data_dir: &Path, paths: &[PathBuf]) -> FontsReport {
    let dir = managed_dir(data_dir);
    let mut errors = Vec::new();
    for path in paths {
        if let Err(e) = import_one(&dir, path) {
            let label = path
                .file_name()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_else(|| path.to_string_lossy().to_string());
            errors.push(format!("{label}：{e}"));
        }
    }
    FontsReport {
        fonts: scan_managed(data_dir),
        errors,
    }
}

pub fn read_managed(data_dir: &Path, path: &str) -> Result<Vec<u8>, String> {
    let dir = managed_dir(data_dir)
        .canonicalize()
        .map_err(|_| "字体库尚未创建".to_string())?;
    let p = Path::new(path)
        .canonicalize()
        .map_err(|_| "字体文件不存在".to_string())?;
    if !p.starts_with(&dir) {
        return Err("只能读取字体库中已导入的字体".into());
    }
    let ext = extension(&p);
    if !SUPPORTED.contains(&ext.as_str()) {
        return Err("字体格式不受支持".into());
    }
    let meta = fs::metadata(&p).map_err(|e| format!("字体不存在: {}", e))?;
    if meta.len() > MAX_FONT {
        return Err("字体文件过大".into());
    }
    let mut data = fs::read(&p).map_err(|e| e.to_string())?;
    normalize_for_webview(&mut data, &ext);
    Ok(data)
}

pub fn remove_managed(data_dir: &Path, path: &str) -> Result<(), String> {
    let dir = managed_dir(data_dir)
        .canonicalize()
        .map_err(|_| "字体库尚未创建".to_string())?;
    let p = Path::new(path)
        .canonicalize()
        .map_err(|_| "字体文件不存在".to_string())?;
    if !p.starts_with(&dir) {
        return Err("只能移除字体库中的字体".into());
    }
    fs::remove_file(&p).map_err(|e| format!("移除字体失败: {}", e))
}

pub fn migrate_legacy(data_dir: &Path, path: &str) -> Option<String> {
    if path.trim().is_empty() {
        return None;
    }
    let p = Path::new(path);
    if !p.is_file() {
        return None;
    }
    let dir = managed_dir(data_dir);
    import_one(&dir, p).ok().flatten().map(|f| f.path)
}

/* ---------------------------- 系统已安装字体 ---------------------------- */

fn clean_font_names(raw: &str) -> Vec<String> {
    let mut text = raw.trim();
    if let Some(pos) = text.rfind(" (") {
        if text.ends_with(')') {
            text = text[..pos].trim();
        }
    }
    text.split(" & ")
        .map(|s| s.trim().trim_matches('"').to_string())
        .filter(|s| !s.is_empty() && !s.starts_with('@'))
        .collect()
}

#[cfg(windows)]
fn enum_font_key(hive: windows_sys::Win32::System::Registry::HKEY, sub: &str, out: &mut Vec<String>) {
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegEnumValueW, RegOpenKeyExW, HKEY, KEY_READ, KEY_WOW64_64KEY,
    };
    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }
    let key = wide(sub);
    let mut hkey: HKEY = std::ptr::null_mut();
    let rc = unsafe { RegOpenKeyExW(hive, key.as_ptr(), 0, KEY_READ | KEY_WOW64_64KEY, &mut hkey) };
    if rc != 0 {
        return;
    }
    let mut index: u32 = 0;
    loop {
        let mut buf = [0u16; 512];
        let mut len = buf.len() as u32;
        let rc = unsafe {
            RegEnumValueW(
                hkey,
                index,
                buf.as_mut_ptr(),
                &mut len,
                std::ptr::null(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
            )
        };
        if rc != 0 {
            break;
        }
        index += 1;
        if len == 0 || len as usize > buf.len() {
            continue;
        }
        let name = String::from_utf16_lossy(&buf[..len as usize]);
        for fam in clean_font_names(&name) {
            out.push(fam);
        }
        if index > 4000 {
            break;
        }
    }
    unsafe { RegCloseKey(hkey) };
}

/// 读取系统里已安装的字体家族名（Windows 字体注册表）。
pub fn system_fonts() -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    #[cfg(windows)]
    {
        use windows_sys::Win32::System::Registry::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
        enum_font_key(HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Fonts", &mut out);
        enum_font_key(HKEY_CURRENT_USER, r"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Fonts", &mut out);
    }
    out.sort_by(|a, b| a.to_lowercase().cmp(&b.to_lowercase()));
    out.dedup();
    out
}
