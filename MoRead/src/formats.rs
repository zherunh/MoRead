use crate::model::{now_ms, Book, BookContent, BookReading, Chapter, ChapterMeta, Progress};
use quick_xml::events::Event;
use quick_xml::Reader;
use regex::Regex;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};
use zip::ZipArchive;

const IMAGE_EXT: [&str; 8] = ["jpg", "jpeg", "png", "gif", "webp", "bmp", "svg", "avif"];

fn ext_of(path: &str) -> String {
    Path::new(path)
        .extension()
        .map(|s| s.to_string_lossy().to_lowercase())
        .unwrap_or_default()
}

fn is_image(path: &str) -> bool {
    IMAGE_EXT.contains(&ext_of(path).as_str())
}

fn decode_bytes(bytes: &[u8]) -> String {
    if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        return String::from_utf8_lossy(&bytes[3..]).into_owned();
    }
    if bytes.starts_with(&[0xFF, 0xFE]) {
        let (cow, _, _) = encoding_rs::UTF_16LE.decode(bytes);
        return cow.into_owned();
    }
    if bytes.starts_with(&[0xFE, 0xFF]) {
        let (cow, _, _) = encoding_rs::UTF_16BE.decode(bytes);
        return cow.into_owned();
    }
    // Modern plain-text files are overwhelmingly UTF-8. Trust a valid UTF-8
    // sequence before asking a statistical detector, which often mislabels
    // short Chinese samples as a legacy single-byte encoding.
    if let Ok(s) = std::str::from_utf8(bytes) {
        return s.to_string();
    }
    let head = String::from_utf8_lossy(&bytes[..bytes.len().min(400)]).to_lowercase();
    if let Some(pos) = head.find("encoding=") {
        let rest = &head[pos + 9..];
        let rest = rest.trim_start_matches(['"', '\'']);
        let label: String = rest
            .chars()
            .take_while(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
            .collect();
        if let Some(enc) = encoding_rs::Encoding::for_label(label.as_bytes()) {
            let (cow, _, _) = enc.decode(bytes);
            return cow.into_owned();
        }
    }
    let mut det = chardetng::EncodingDetector::new();
    det.feed(bytes, true);
    let enc = det.guess(None, false);
    let (cow, _, _) = enc.decode(bytes);
    cow.into_owned()
}

pub fn plain_text(html: &str) -> String {
    let re = Regex::new(r"(?is)<(script|style)[^>]*>.*?</(script|style)>").unwrap();
    let s = re.replace_all(html, " ");
    let re2 = Regex::new(r"(?s)<[^>]+>").unwrap();
    let s = re2.replace_all(&s, "");
    let s = s
        .replace("&nbsp;", " ")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&amp;", "&");
    s.trim().to_string()
}

fn escape_html(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

fn sha16(s: &str) -> String {
    let mut h = Sha256::new();
    h.update(s.as_bytes());
    let d = h.finalize();
    d.iter().take(8).map(|b| format!("{:02x}", b)).collect()
}

/// 书 id 只由源文件路径决定：同一路径重新导入 / 更新后仍是同一本书。
pub fn id_for_path(path: &Path) -> String {
    let p = path.canonicalize().unwrap_or_else(|_| path.to_path_buf());
    sha16(&p.to_string_lossy())
}

fn normalize_join(base: &str, href: &str) -> String {
    let href = href.split('#').next().unwrap_or("");
    let href = href.split('?').next().unwrap_or("");
    let decoded = percent_encoding::percent_decode_str(href)
        .decode_utf8_lossy()
        .replace('\\', "/");
    let mut parts: Vec<String> = Vec::new();
    if decoded.starts_with('/') {
        for p in decoded.trim_start_matches('/').split('/') {
            if p.is_empty() || p == "." {
                continue;
            }
            parts.push(p.to_string());
        }
        return parts.join("/");
    }
    for p in base.split('/') {
        if p.is_empty() || p == "." {
            continue;
        }
        parts.push(p.to_string());
    }
    if let Some(last) = parts.last() {
        if last.contains('.') {
            parts.pop();
        }
    }
    for p in decoded.split('/') {
        match p {
            "" | "." => {}
            ".." => {
                parts.pop();
            }
            _ => parts.push(p.to_string()),
        }
    }
    parts.join("/")
}

fn read_zip(zip: &mut ZipArchive<File>, name: &str) -> Option<Vec<u8>> {
    let mut f = zip.by_name(name).ok()?;
    let mut buf = Vec::new();
    f.read_to_end(&mut buf).ok()?;
    Some(buf)
}

/* ------------------------------- HTML sanitize ------------------------------ */

struct AssetMap {
    id: String,
    map: HashMap<String, String>,
    base: String,
}

impl AssetMap {
    fn empty(id: &str) -> Self {
        Self {
            id: id.to_string(),
            map: HashMap::new(),
            base: String::new(),
        }
    }
    fn url(&self, asset: &str) -> Option<String> {
        if asset.starts_with("data:") {
            return None;
        }
        let resolved = if self.base.is_empty() {
            normalize_join("", asset)
        } else {
            normalize_join(&self.base, asset)
        };
        self.map
            .get(&resolved.to_lowercase())
            .map(|f| format!("http://book.localhost/{}/res/{}", self.id, f))
    }
}

fn is_block(name: &str) -> bool {
    matches!(
        name,
        "p" | "div"
            | "h1"
            | "h2"
            | "h3"
            | "h4"
            | "h5"
            | "h6"
            | "blockquote"
            | "ul"
            | "ol"
            | "li"
            | "table"
            | "tr"
            | "section"
            | "article"
            | "figure"
            | "pre"
            | "hr"
            | "dl"
            | "dt"
            | "dd"
            | "center"
            | "aside"
            | "header"
            | "footer"
    )
}

fn sanitize_html(input: &str, assets: &mut AssetMap) -> String {
    let allowed = [
        "p", "div", "br", "hr", "h1", "h2", "h3", "h4", "h5", "h6", "em", "strong", "b", "i",
        "u", "s", "strike", "del", "ins", "span", "a", "img", "blockquote", "ul", "ol", "li", "dl",
        "dt", "dd", "table", "thead", "tbody", "tfoot", "tr", "td", "th", "sup", "sub", "ruby",
        "rt", "rp", "small", "big", "pre", "code", "figure", "figcaption", "section", "article",
        "aside", "center", "cite", "q",
    ];
    let drop_content = [
        "script", "style", "head", "title", "noscript", "iframe", "object", "embed", "canvas",
        "form", "select", "textarea", "button", "video", "audio", "source", "track", "map",
        "area", "svg", "math",
    ];
    let void_tags = ["br", "hr", "img"];

    let mut out = String::with_capacity(input.len() / 2);
    let bytes = input.as_bytes();
    let mut i = 0usize;
    let len = bytes.len();

    while i < len {
        if bytes[i] != b'<' {
            let start = i;
            while i < len && bytes[i] != b'<' {
                i += 1;
            }
            out.push_str(&input[start..i]);
            continue;
        }
        // comments
        if input[i..].starts_with("<!--") {
            if let Some(p) = input[i + 4..].find("-->") {
                i = i + 4 + p + 3;
            } else {
                break;
            }
            continue;
        }
        if input[i..].starts_with("<![CDATA[") {
            if let Some(p) = input[i + 9..].find("]]>") {
                out.push_str(&input[i + 9..i + 9 + p]);
                i = i + 9 + p + 3;
            } else {
                break;
            }
            continue;
        }
        let close = match input[i..].find('>') {
            Some(p) => i + p,
            None => break,
        };
        let raw = &input[i + 1..close];
        i = close + 1;
        let trimmed = raw.trim();
        if trimmed.is_empty() || trimmed.starts_with('!') || trimmed.starts_with('?') {
            continue;
        }
        let closing = trimmed.starts_with('/');
        let body = if closing { trimmed[1..].trim() } else { trimmed };
        let self_close = body.ends_with('/');
        let body = body.trim_end_matches('/').trim();
        let name_end = body
            .find(|c: char| c.is_whitespace())
            .unwrap_or(body.len());
        let name = body[..name_end].to_lowercase();
        if name.is_empty() {
            continue;
        }

        if closing {
            if allowed.contains(&name.as_str()) && !void_tags.contains(&name.as_str()) {
                out.push_str("</");
                out.push_str(&name);
                out.push('>');
            }
            continue;
        }

        if drop_content.contains(&name.as_str()) {
            if !self_close {
                let needle = format!("</{}", name);
                if let Some(p) = find_ci(input, &needle, i) {
                    if let Some(e) = input[p..].find('>') {
                        i = p + e + 1;
                    }
                }
            }
            continue;
        }

        if name == "img" {
            let attrs = parse_attrs(&body[name_end..]);
            let src = attrs
                .iter()
                .find(|(k, _)| k == "src")
                .map(|(_, v)| v.clone())
                .unwrap_or_default();
            let alt = attrs
                .iter()
                .find(|(k, _)| k == "alt")
                .map(|(_, v)| v.clone())
                .unwrap_or_default();
            if src.starts_with("data:image/") {
                out.push_str(&format!(
                    "<img src=\"{}\" alt=\"{}\">",
                    src,
                    escape_html(&alt)
                ));
            } else if let Some(url) = assets.url(&src) {
                out.push_str(&format!(
                    "<img src=\"{}\" alt=\"{}\" loading=\"lazy\">",
                    url,
                    escape_html(&alt)
                ));
            }
            continue;
        }

        if !allowed.contains(&name.as_str()) {
            continue;
        }

        if void_tags.contains(&name.as_str()) {
            out.push('<');
            out.push_str(&name);
            out.push('>');
            continue;
        }

        let mut tag = String::new();
        tag.push('<');
        tag.push_str(&name);
        let attrs = parse_attrs(&body[name_end..]);
        match name.as_str() {
            "a" => {
                for (k, v) in &attrs {
                    if k == "href" && v.starts_with('#') {
                        tag.push_str(&format!(" href=\"{}\"", escape_html(v)));
                    }
                }
            }
            "td" | "th" => {
                for (k, v) in &attrs {
                    if (k == "colspan" || k == "rowspan") && v.chars().all(|c| c.is_ascii_digit()) {
                        tag.push_str(&format!(" {}=\"{}\"", k, v));
                    }
                }
            }
            "ol" => {
                for (k, v) in &attrs {
                    if k == "start" && v.chars().all(|c| c.is_ascii_digit()) {
                        tag.push_str(&format!(" start=\"{}\"", v));
                    }
                }
            }
            _ => {}
        }
        tag.push('>');
        if is_block(&name) && !out.ends_with('\n') && !out.is_empty() {
            out.push('\n');
        }
        out.push_str(&tag);
    }
    out.trim().to_string()
}

fn find_ci(hay: &str, needle: &str, from: usize) -> Option<usize> {
    let h = hay.as_bytes();
    let n = needle.as_bytes();
    if n.is_empty() || from >= h.len() {
        return None;
    }
    let mut i = from;
    while i + n.len() <= h.len() {
        if h[i..i + n.len()].eq_ignore_ascii_case(n) {
            return Some(i);
        }
        i += 1;
    }
    None
}

fn parse_attrs(s: &str) -> Vec<(String, String)> {
    let mut out = Vec::new();
    let b: Vec<char> = s.chars().collect();
    let mut i = 0usize;
    while i < b.len() {
        while i < b.len() && (b[i].is_whitespace() || b[i] == '/') {
            i += 1;
        }
        if i >= b.len() {
            break;
        }
        let start = i;
        while i < b.len() && !b[i].is_whitespace() && b[i] != '=' {
            i += 1;
        }
        let key: String = b[start..i].iter().collect::<String>().to_lowercase();
        while i < b.len() && b[i].is_whitespace() {
            i += 1;
        }
        let mut val = String::new();
        if i < b.len() && b[i] == '=' {
            i += 1;
            while i < b.len() && b[i].is_whitespace() {
                i += 1;
            }
            if i < b.len() && (b[i] == '"' || b[i] == '\'') {
                let q = b[i];
                i += 1;
                let vs = i;
                while i < b.len() && b[i] != q {
                    i += 1;
                }
                val = b[vs..i].iter().collect();
                if i < b.len() {
                    i += 1;
                }
            } else {
                let vs = i;
                while i < b.len() && !b[i].is_whitespace() {
                    i += 1;
                }
                val = b[vs..i].iter().collect();
            }
        }
        if !key.is_empty() {
            out.push((key, val));
        }
    }
    out
}

/* ---------------------------------- EPUB --------------------------------- */

#[derive(Default, Clone)]
struct ManifestItem {
    id: String,
    href: String,
    media_type: String,
    properties: String,
}

#[derive(Default)]
struct Opf {
    title: String,
    author: String,
    items: Vec<ManifestItem>,
    spine: Vec<String>,
    cover_id: String,
    cover_href: String,
    ncx: String,
    nav: String,
}

fn parse_opf(xml: &str) -> Opf {
    let mut d = Opf::default();
    let mut r = Reader::from_str(xml);
    r.config_mut().trim_text(true);
    let mut in_title = false;
    let mut in_creator = false;
    let mut buf = String::new();
    loop {
        match r.read_event() {
            Ok(Event::Start(e)) | Ok(Event::Empty(e)) => {
                let name = String::from_utf8_lossy(e.local_name().as_ref()).to_lowercase();
                let attrs: HashMap<String, String> = e
                    .attributes()
                    .flatten()
                    .map(|a| {
                        (
                            String::from_utf8_lossy(a.key.local_name().as_ref()).to_lowercase(),
                            String::from_utf8_lossy(&a.value).to_string(),
                        )
                    })
                    .collect();
                match name.as_str() {
                    "title" => {
                        in_title = true;
                        buf.clear();
                    }
                    "creator" => {
                        in_creator = true;
                        buf.clear();
                    }
                    "item" => {
                        let id = attrs.get("id").cloned().unwrap_or_default();
                        let href = attrs.get("href").cloned().unwrap_or_default();
                        let mt = attrs.get("media-type").cloned().unwrap_or_default();
                        let props = attrs.get("properties").cloned().unwrap_or_default();
                        if props.contains("nav") && mt.contains("html") {
                            d.nav = href.clone();
                        }
                        d.items.push(ManifestItem {
                            id,
                            href,
                            media_type: mt,
                            properties: props,
                        });
                    }
                    "itemref" => {
                        if let Some(id) = attrs.get("idref") {
                            d.spine.push(id.clone());
                        }
                    }
                    "meta" => {
                        if attrs.get("name").map(|s| s.as_str()) == Some("cover") {
                            if let Some(c) = attrs.get("content") {
                                d.cover_id = c.clone();
                            }
                        }
                    }
                    "reference" => {
                        if attrs.get("type").map(|s| s.as_str()) == Some("cover") {
                            if let Some(h) = attrs.get("href") {
                                d.cover_href = h.clone();
                            }
                        }
                    }
                    "spine" => {
                        if let Some(t) = attrs.get("toc") {
                            d.ncx = t.clone();
                        }
                    }
                    _ => {}
                }
            }
            Ok(Event::Text(t)) => {
                if in_title || in_creator {
                    buf.push_str(&t.unescape().unwrap_or_default());
                }
            }
            Ok(Event::End(e)) => {
                let name = String::from_utf8_lossy(e.local_name().as_ref()).to_lowercase();
                if name == "title" && in_title {
                    if d.title.is_empty() {
                        d.title = buf.trim().to_string();
                    }
                    in_title = false;
                } else if name == "creator" && in_creator {
                    if d.author.is_empty() {
                        d.author = buf.trim().to_string();
                    }
                    in_creator = false;
                }
            }
            Ok(Event::Eof) => break,
            Err(_) => break,
            _ => {}
        }
    }
    d
}

fn toc_from_ncx(xml: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let re = Regex::new(r#"(?is)<navLabel[^>]*>\s*<text[^>]*>(.*?)</text>.*?<content[^>]*\bsrc\s*=\s*"([^"]+)""#).unwrap();
    for cap in re.captures_iter(xml) {
        let title = plain_text(&cap[1]);
        let src = cap[2].split('#').next().unwrap_or("");
        if !title.is_empty() {
            map.entry(src.to_string()).or_insert(title);
        }
    }
    map
}

fn toc_from_nav(xml: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let re = Regex::new(r#"(?is)<a[^>]+href\s*=\s*"([^"]+)"[^>]*>(.*?)</a>"#).unwrap();
    for cap in re.captures_iter(xml) {
        let title = plain_text(&cap[2]);
        let src = cap[1].split('#').next().unwrap_or("");
        if !title.is_empty() {
            map.entry(src.to_string()).or_insert(title);
        }
    }
    map
}

fn first_heading(xml: &str) -> Option<String> {
    let re = Regex::new(r"(?is)<h[1-4][^>]*>(.*?)</h[1-4]>").unwrap();
    re.captures(xml)
        .map(|c| plain_text(&c[1]))
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty() && s.chars().count() < 60)
}

fn parse_epub(path: &Path, id: &str, book_dir: &Path) -> Result<(String, String, Vec<Chapter>, Option<String>), String> {
    let file = File::open(path).map_err(|e| e.to_string())?;
    let mut zip = ZipArchive::new(file).map_err(|e| format!("EPUB 解析失败: {}", e))?;
    let names: Vec<String> = zip.file_names().map(|s| s.to_string()).collect();
    let lower_map: HashMap<String, String> = names
        .iter()
        .map(|n| (n.to_lowercase(), n.clone()))
        .collect();

    // find opf
    let mut opf_path = String::new();
    if let Some(c) = read_zip(&mut zip, "META-INF/container.xml") {
        let s = decode_bytes(&c);
        let re = Regex::new(r#"(?i)full-path\s*=\s*"([^"]+)""#).unwrap();
        if let Some(cap) = re.captures(&s) {
            opf_path = cap[1].to_string();
        }
    }
    if opf_path.is_empty() {
        opf_path = names
            .iter()
            .find(|n| n.to_lowercase().ends_with(".opf"))
            .cloned()
            .unwrap_or_default();
    }
    if opf_path.is_empty() {
        return Err("这本书的 EPUB 结构不完整（缺少 OPF）".into());
    }
    let opf_actual = lower_map
        .get(&opf_path.to_lowercase())
        .cloned()
        .unwrap_or(opf_path.clone());
    let opf_bytes = read_zip(&mut zip, &opf_actual).ok_or("无法读取 EPUB 内容清单")?;
    let opf = parse_opf(&decode_bytes(&opf_bytes));
    let opf_dir = {
        let p = Path::new(&opf_path);
        p.parent().map(|x| x.to_string_lossy().replace('\\', "/")).unwrap_or_default()
    };

    let res_dir = book_dir.join("res");
    let _ = fs::create_dir_all(&res_dir);
    let mut assets = AssetMap::empty(id);

    // extract every image so chapter resources resolve
    for name in &names {
        if !is_image(name) {
            continue;
        }
        if let Some(data) = read_zip(&mut zip, name) {
            if data.len() > 32 * 1024 * 1024 {
                continue;
            }
            let ext = ext_of(name);
            let fname = format!("{}.{}", sha16(&name.to_lowercase()), ext);
            let _ = fs::write(res_dir.join(&fname), data);
            assets.map.insert(name.to_lowercase(), fname);
        }
    }

    // cover
    let mut cover: Option<String> = None;
    let mut cover_rel = String::new();
    if !opf.cover_id.is_empty() {
        if let Some(it) = opf.items.iter().find(|i| i.id == opf.cover_id) {
            cover_rel = it.href.clone();
        }
    }
    if cover_rel.is_empty() {
        if let Some(it) = opf
            .items
            .iter()
            .find(|i| i.properties.contains("cover-image"))
        {
            cover_rel = it.href.clone();
        }
    }
    if cover_rel.is_empty() {
        cover_rel = opf.cover_href.clone();
    }
    if cover_rel.is_empty() {
        if let Some(it) = opf
            .items
            .iter()
            .find(|i| i.media_type.starts_with("image") && i.href.to_lowercase().contains("cover"))
        {
            cover_rel = it.href.clone();
        }
    }
    if !cover_rel.is_empty() {
        let full = normalize_join(&opf_dir, &cover_rel);
        if let Some(actual) = lower_map.get(&full.to_lowercase()) {
            if let Some(data) = read_zip(&mut zip, actual) {
                let ext = ext_of(actual);
                let ext = if IMAGE_EXT.contains(&ext.as_str()) { ext } else { "jpg".into() };
                let fname = format!("cover.{}", ext);
                let _ = fs::write(book_dir.join(&fname), data);
                cover = Some(fname);
            }
        }
    }

    // toc
    let mut toc: HashMap<String, String> = HashMap::new();
    let mut toc_done = false;
    if !opf.ncx.is_empty() {
        let ncx_name = if let Some(it) = opf.items.iter().find(|i| i.id == opf.ncx) {
            normalize_join(&opf_dir, &it.href)
        } else {
            normalize_join(&opf_dir, &opf.ncx)
        };
        if let Some(actual) = lower_map.get(&ncx_name.to_lowercase()) {
            if let Some(data) = read_zip(&mut zip, actual) {
                toc = toc_from_ncx(&decode_bytes(&data));
                toc_done = !toc.is_empty();
            }
        }
    }
    if !toc_done {
        let nav_name = if !opf.nav.is_empty() {
            normalize_join(&opf_dir, &opf.nav)
        } else {
            String::new()
        };
        let mut candidates: Vec<String> = Vec::new();
        if !nav_name.is_empty() {
            candidates.push(nav_name);
        }
        for it in &opf.items {
            if it.media_type.contains("xhtml") && (it.properties.contains("nav") || it.href.to_lowercase().contains("toc")) {
                candidates.push(normalize_join(&opf_dir, &it.href));
            }
        }
        for cand in candidates {
            if let Some(actual) = lower_map.get(&cand.to_lowercase()) {
                if let Some(data) = read_zip(&mut zip, actual) {
                    toc = toc_from_nav(&decode_bytes(&data));
                    if !toc.is_empty() {
                        break;
                    }
                }
            }
        }
    }

    let mut chapters = Vec::new();
    for idref in &opf.spine {
        let item = match opf.items.iter().find(|i| &i.id == idref) {
            Some(i) => i,
            None => continue,
        };
        if item.media_type.contains("ncx") {
            continue;
        }
        let full = normalize_join(&opf_dir, &item.href);
        let actual = match lower_map.get(&full.to_lowercase()) {
            Some(a) => a.clone(),
            None => continue,
        };
        let data = match read_zip(&mut zip, &actual) {
            Some(d) => d,
            None => continue,
        };
        let raw = decode_bytes(&data);
        let base_dir = Path::new(&full)
            .parent()
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .unwrap_or_default();
        let mut assets = AssetMap {
            id: id.to_string(),
            map: assets.map.clone(),
            base: base_dir,
        };
        let html = sanitize_html(&raw, &mut assets);
        let text = plain_text(&html);
        if text.chars().count() < 2 && !html.contains("<img") {
            continue;
        }
        let title = toc
            .get(&full)
            .cloned()
            .or_else(|| toc.get(&full.to_lowercase()).cloned())
            .or_else(|| first_heading(&raw))
            .unwrap_or_else(|| format!("第 {} 节", chapters.len() + 1));
        chapters.push(Chapter { title, html, label: String::new(), kind: String::new(), no: 0, volume: String::new() });
    }

    if chapters.is_empty() {
        return Err("没有解析到可阅读的章节".into());
    }
    let title = if opf.title.trim().is_empty() {
        path.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| "未命名".into())
    } else {
        opf.title.trim().to_string()
    };
    Ok((title, opf.author.trim().to_string(), chapters, cover))
}

/* ----------------------------------- TXT ---------------------------------- */

fn chapter_re() -> Regex {
    Regex::new(
        r"(?ix)^
        (?:
            第\s*[0-9零〇一二三四五六七八九十百千万两廿卅壹贰叁肆伍陆柒捌玖拾佰仟]{1,12}\s*(?:部分|[章节回卷集部篇话幕])(?:[^\n]{0,40})?
          | 卷\s*(?:之\s*)?[0-9零〇一二三四五六七八九十百千万两廿卅壹贰叁肆伍陆柒捌玖拾佰仟]{1,10}(?:[^\n]{0,30})?
          | (?:上|中|下)(?:卷|部|篇)(?:[^\n]{0,30})?
          | volume\s+[0-9ivxlc]+(?:[^\n]{0,40})?
          | book\s+[0-9ivxlc]+(?:[^\n]{0,40})?
          | part\s+[0-9ivxlc]+(?:[^\n]{0,40})?
          | chapter\s+[0-9ivxlc]+(?:[^\n]{0,40})?
          | 序章|楔子|引子|前言|序言|后记|尾声|终章|番外|外传|感言|作者的话|写在|完本感言|附录|后跋|跋
          | 内容简介|作品简介|作者简介|内容提要|简介|出版说明|版权信息
          | 目录|目\s*录|contents
          | 序
        )",
    )
    .unwrap()
}

/// 一行是否像“标题”：短、不带句读、不是正文句子。
pub fn kind_of(line: &str) -> &'static str {
    heading_kind(line).unwrap_or("chapter")
}

fn heading_kind(line: &str) -> Option<&'static str> {
    let mut t = line.trim();
    // 常见包裹：`【第一章】`、`（一）`、`正文 第一章`
    t = t.trim_start_matches(['【', '〔', '［', '[', '（', '(']).trim();
    if let Some(rest) = t.strip_prefix("正文") {
        let rest = rest.trim_start_matches([' ', '　', '·', '、', ':', '：']);
        if !rest.is_empty() {
            t = rest;
        }
    }
    let bare = t.trim_end_matches(['】', '〕', '］', ']', '）', ')']).trim();
    if bare.is_empty() || bare.chars().count() > 60 {
        return None;
    }
    if bare.ends_with('。')
        || bare.ends_with('，')
        || bare.ends_with('；')
        || bare.ends_with('！')
        || bare.ends_with('？')
        || bare.ends_with('、')
        || bare.ends_with('：')
    {
        return None;
    }
    if bare.contains('。') || bare.contains('“') || bare.contains('”') {
        return None;
    }
    let re = chapter_re();
    let Some(cap) = re.captures(bare) else {
        return None;
    };
    let full = cap.get(0).map(|m| m.as_str()).unwrap_or(bare);
    let lower = full.to_ascii_lowercase();
    let is_volume = (full.starts_with("第")
        && (full.contains('卷') || full.contains('集') || full.contains('部') || full.contains('篇')))
        || full.starts_with('卷')
        || full.starts_with("上卷")
        || full.starts_with("中卷")
        || full.starts_with("下卷")
        || full.starts_with("上部")
        || full.starts_with("中部")
        || full.starts_with("下部")
        || lower.starts_with("volume")
        || lower.starts_with("book ");
    if is_volume {
        return Some("volume");
    }
    if bare.contains("简介")
        || bare.contains("内容提要")
        || bare.contains("出版说明")
        || bare.contains("版权信息")
        || bare.contains("作者的话")
    {
        return Some("notice");
    }
    if bare.starts_with("目录") || bare.starts_with("目 录") || bare.eq_ignore_ascii_case("contents") {
        return Some("toc");
    }
    if bare.contains("感言") || bare.contains("后记") || bare.contains("尾声") || bare.contains("终章")
        || bare.contains("附录") || bare.contains("跋")
    {
        return Some("back");
    }
    if bare.contains("番外") || bare.contains("外传") {
        return Some("back");
    }
    if bare.contains("序章")
        || bare.contains("楔子")
        || bare.contains("引子")
        || bare.contains("前言")
        || bare.contains("序言")
        || bare == "序"
    {
        return Some("front");
    }
    Some("chapter")
}

fn cn_num(n: usize) -> String {
    const D: [&str; 10] = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九"];
    if n == 0 {
        return "零".into();
    }
    let mut out = String::new();
    let thousands = n / 1000;
    let hundreds = (n % 1000) / 100;
    let tens = (n % 100) / 10;
    let ones = n % 10;
    if thousands > 0 {
        out.push_str(D[thousands]);
        out.push('千');
    }
    if hundreds > 0 {
        out.push_str(D[hundreds]);
        out.push('百');
    } else if thousands > 0 && (tens > 0 || ones > 0) {
        out.push('零');
    }
    if tens > 0 {
        if tens > 1 {
            out.push_str(D[tens]);
        }
        out.push('十');
    } else if hundreds > 0 && ones > 0 {
        out.push('零');
    }
    if ones > 0 {
        out.push_str(D[ones]);
    }
    out
}

fn short_num(n: usize) -> String {
    if n > 99 {
        n.to_string()
    } else {
        cn_num(n)
    }
}

/// 从标题里抠出“第几章 / 第几卷 / 第几节”这类抬头；抠不到就按序号补。
pub fn label_of(title: &str, ordinal: usize, kind: &str) -> String {
    let t = title
        .trim()
        .trim_start_matches(['【', '〔', '［', '[', '（', '('])
        .trim()
        .trim_end_matches(['】', '〕', '］', ']', '）', ')']);
    if let Some(cap) = Regex::new(
        r"第\s*([0-9零〇一二三四五六七八九十百千万两廿卅壹贰叁肆伍陆柒捌玖拾佰仟]{1,12})\s*(部分|[章节回卷集部篇话幕])",
    )
    .unwrap()
    .captures(t)
    {
        return format!("第{}{}", &cap[1], &cap[2]);
    }
    if let Some(cap) = Regex::new(
        r"(?i)^(?:卷\s*之?\s*([0-9零〇一二三四五六七八九十百千万两廿卅]{1,10})|volume\s+([0-9ivxlc]+))",
    )
    .unwrap()
    .captures(t)
    {
        let n = cap.get(1).or_else(|| cap.get(2)).map(|m| m.as_str()).unwrap_or("");
        let kind_cn = if t.to_ascii_lowercase().starts_with("volume") { "卷" } else { "" };
        return format!("{kind_cn}{n}");
    }
    if t.starts_with("上部") || t.starts_with("上卷") {
        return "上部".into();
    }
    if t.starts_with("中部") || t.starts_with("中卷") {
        return "中部".into();
    }
    if t.starts_with("下部") || t.starts_with("下卷") {
        return "下部".into();
    }
    if let Some(cap) = Regex::new(r"(?i)chapter\s+([0-9ivxlc]+)").unwrap().captures(t) {
        return format!("CHAPTER {}", cap[1].to_uppercase());
    }
    if let Some(cap) = Regex::new(r"(?i)book\s+([0-9ivxlc]+)").unwrap().captures(t) {
        return format!("BOOK {}", cap[1].to_uppercase());
    }
    for (kw, label) in [
        ("完本感言", "完本感言"),
        ("内容简介", "内容简介"),
        ("作品简介", "作品简介"),
        ("作者简介", "作者简介"),
        ("内容提要", "内容提要"),
        ("简介", "简介"),
        ("出版说明", "出版说明"),
        ("版权信息", "版权信息"),
        ("作者的话", "作者的话"),
        ("感言", "感言"),
        ("后记", "后记"),
        ("后跋", "后跋"),
        ("附录", "附录"),
        ("跋", "跋"),
        ("尾声", "尾声"),
        ("终章", "终章"),
        ("番外", "番外"),
        ("外传", "外传"),
        ("序章", "序章"),
        ("楔子", "楔子"),
        ("引子", "引子"),
        ("前言", "前言"),
        ("序言", "序言"),
        ("目录", "目录"),
        ("序", "序"),
    ] {
        if t.contains(kw) || t == kw {
            return label.to_string();
        }
    }
    match kind {
        "volume" => format!("卷 {}", short_num(ordinal)),
        "front" => "序".into(),
        "back" => "后记".into(),
        "notice" => "简介".into(),
        "toc" => "目录".into(),
        _ => format!("第 {} 章", short_num(ordinal)),
    }
}

/// 统一给一章贴抬头、类型与卷内序号。
pub fn label_chapters(chapters: &mut [Chapter]) {
    let mut volume_no = 0usize;
    let mut in_volume = false;
    let mut seq_in_volume = 0usize;
    let mut seq_all = 0usize;
    let mut current_volume = String::new();
    for i in 0..chapters.len() {
        let kind = heading_kind(&chapters[i].title).unwrap_or("chapter");
        if kind == "volume" {
            volume_no += 1;
            in_volume = true;
            seq_in_volume = 0;
            current_volume = chapters[i].title.clone();
            chapters[i].kind = "volume".into();
            chapters[i].no = volume_no;
            chapters[i].label = label_of(&chapters[i].title, volume_no, "volume");
            chapters[i].volume = current_volume.clone();
            continue;
        }
        if chapters[i].volume.is_empty() {
            chapters[i].volume = current_volume.clone();
        } else {
            current_volume = chapters[i].volume.clone();
        }
        seq_all += 1;
        if in_volume {
            seq_in_volume += 1;
        }
        let no = if in_volume { seq_in_volume } else { seq_all };
        chapters[i].kind = kind.to_string();
        chapters[i].no = no;
        chapters[i].label = label_of(&chapters[i].title, no, kind);
        let _ = i;
    }
}

/// TXT 里常见的“目录页”：整页只有章节名，正文从后面才开始。
/// 关键判断：目录里的章节名与正文第一处抬头必然重复，
/// 一旦同一个“第 X 章 / 第 X 卷”或同名标题第二次出现，就从这里切回正文。
fn heading_key(line: &str) -> Option<String> {
    let t = line.trim();
    if let Some(cap) = Regex::new(
        r"第\s*([0-9零〇一二三四五六七八九十百千万两廿卅壹贰叁肆伍陆柒捌玖拾佰仟]{1,12})\s*(部分|[章节回卷集部篇话幕])",
    )
    .unwrap()
    .captures(t)
    {
        return Some(format!("第{}{}", &cap[1], &cap[2]));
    }
    if let Some(cap) = Regex::new(
        r"(?i)^(?:卷\s*之?\s*([0-9零〇一二三四五六七八九十百千万两廿卅]{1,10})|volume\s+([0-9ivxlc]+))",
    )
    .unwrap()
    .captures(t)
    {
        let n = cap.get(1).or_else(|| cap.get(2)).map(|m| m.as_str()).unwrap_or("");
        return Some(format!("卷{n}"));
    }
    if let Some(cap) = Regex::new(r"(?i)chapter\s+([0-9ivxlc]+)").unwrap().captures(t) {
        return Some(format!("CHAPTER{}", cap[1].to_uppercase()));
    }
    let trimmed = Regex::new(r"[.·…\s\d]+$").unwrap().replace(t, "");
    let key: String = trimmed.chars().filter(|c| !c.is_whitespace()).collect();
    if key.is_empty() {
        None
    } else {
        Some(key)
    }
}

fn strip_toc_block(text: &str) -> String {
    let lines: Vec<&str> = text.lines().collect();
    let mut start: Option<usize> = None;
    for (i, l) in lines.iter().take(240).enumerate() {
        let t = l.trim();
        if t == "目录" || t == "目 录" || t.eq_ignore_ascii_case("contents") {
            start = Some(i);
            break;
        }
    }
    let Some(start) = start else {
        return text.to_string();
    };
    let mut hits = 0usize;
    let mut seen: HashMap<String, ()> = HashMap::new();
    let mut end = lines.len();
    for (i, l) in lines.iter().enumerate().skip(start + 1) {
        let t = l.trim();
        if t.is_empty() {
            continue;
        }
        if heading_kind(t).is_some() {
            if let Some(key) = heading_key(t) {
                if seen.contains_key(&key) {
                    // 目录结束，正文从这一行重新开始
                    end = i;
                    break;
                }
                seen.insert(key, ());
            }
            hits += 1;
            continue;
        }
        if t.chars().count() > 60 || hits >= 3 {
            end = i;
            break;
        }
        // 目录之后出现散文式长句，说明正文开始了
        if t.chars().count() > 40 {
            end = i;
            break;
        }
    }
    if hits < 3 {
        return text.to_string();
    }
    let mut out = String::new();
    for (i, l) in lines.iter().enumerate() {
        if i >= start && i < end {
            continue;
        }
        out.push_str(l);
        out.push('\n');
    }
    out
}

fn split_txt(text: &str, fallback_title: &str) -> Vec<Chapter> {
    let cleaned = strip_toc_block(text);
    let text = cleaned.as_str();
    let mut chapters: Vec<Chapter> = Vec::new();
    let mut cur_title = String::new();
    let mut cur_lines: Vec<String> = Vec::new();
    let flush = |title: &str, lines: &mut Vec<String>, out: &mut Vec<Chapter>, vol: &str| {
        if lines.is_empty() {
            return;
        }
        let mut html = String::new();
        let mut chars = 0usize;
        for line in lines.iter() {
            let t = line.trim();
            if t.is_empty() {
                continue;
            }
            chars += t.chars().count();
            html.push_str("<p>");
            html.push_str(&escape_html(t));
            html.push_str("</p>\n");
        }
        lines.clear();
        if chars == 0 {
            return;
        }
        let title = if title.trim().is_empty() {
            fallback_title.to_string()
        } else {
            title.trim().to_string()
        };
        out.push(Chapter { title, html, label: String::new(), kind: String::new(), no: 0, volume: vol.to_string() });
    };
    let mut cur_volume = String::new();
    for line in text.lines() {
        let t = line.trim();
        if let Some(kind) = heading_kind(t) {
            flush(&cur_title, &mut cur_lines, &mut chapters, &cur_volume);
            if kind == "volume" {
                cur_volume = t.to_string();
                // 卷本身也作为一条目录项存在，目录里才能看出分卷结构。
                chapters.push(Chapter {
                    title: cur_volume.clone(),
                    html: "<p class=\"vol-blank\">　</p>".to_string(),
                    label: String::new(),
                    kind: "volume".into(),
                    no: 0,
                    volume: cur_volume.clone(),
                });
                cur_title.clear();
            } else {
                cur_title = t.to_string();
            }
        } else {
            cur_lines.push(line.to_string());
        }
    }
    flush(&cur_title, &mut cur_lines, &mut chapters, &cur_volume);

    // A bare book title before the first real chapter should not become a
    // one-line "chapter" that readers have to page through.
    if chapters.len() > 1 && plain_text(&chapters[0].html).chars().count() <= 60 {
        chapters.remove(0);
    }

    if chapters.len() >= 2 {
        return chapters;
    }
    // fallback: split by length
    let mut out = Vec::new();
    let chars: Vec<char> = text.chars().collect();
    let mut start = 0usize;
    let mut n = 1usize;
    while start < chars.len() {
        let target = (start + 6500).min(chars.len());
        let mut end = target;
        if end < chars.len() {
            let mut back = end;
            while back > start + 3000 && chars[back] != '\n' {
                back -= 1;
            }
            if back > start + 3000 {
                end = back;
            }
        }
        let seg: String = chars[start..end].iter().collect();
        let mut html = String::new();
        for line in seg.lines() {
            let t = line.trim();
            if !t.is_empty() {
                html.push_str("<p>");
                html.push_str(&escape_html(t));
                html.push_str("</p>\n");
            }
        }
        if !html.is_empty() {
            out.push(Chapter {
                title: if chars.len() <= 6500 {
                    fallback_title.to_string()
                } else {
                    format!("第 {} 节", n)
                },
                html,
                label: String::new(),
                kind: String::new(),
                no: 0,
                volume: String::new(),
            });
            n += 1;
        }
        start = end;
        while start < chars.len() && chars[start] == '\n' {
            start += 1;
        }
    }
    if out.is_empty() {
        out.push(Chapter {
            title: fallback_title.to_string(),
            html: "<p>（空文件）</p>".into(),
            label: String::new(),
            kind: String::new(),
            no: 0,
        volume: String::new(),
        });
    }
    out
}

/// 导入前的分章预览：只返回目录，不写盘，供设置页检查正则是否误判。
pub fn preview_txt(path: &Path) -> Result<Vec<ChapterMeta>, String> {
    let bytes = fs::read(path).map_err(|e| format!("读取失败：{e}"))?;
    if bytes.len() > 80 * 1024 * 1024 {
        return Err("TXT 超过 80 MB，建议先拆分".into());
    }
    let text = decode_bytes(&bytes);
    let fallback = path
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "未命名".into());
    let mut chapters = split_txt(&text, &fallback);
    label_chapters(&mut chapters);
    Ok(chapters
        .into_iter()
        .enumerate()
        .map(|(i, ch)| ChapterMeta {
            title: ch.title,
            kind: if ch.kind.is_empty() { "chapter".into() } else { ch.kind },
            no: if ch.no > 0 { ch.no } else { i + 1 },
            volume: ch.volume,
            label: ch.label,
        })
        .collect())
}

/* ---------------------------------- FB2 ---------------------------------- */

fn parse_fb2(xml: &str, fallback_title: &str) -> (String, String, Vec<Chapter>) {
    let mut r = Reader::from_str(xml);
    r.config_mut().trim_text(false);
    let mut chapters: Vec<Chapter> = Vec::new();
    let mut book_title = String::new();
    let mut author = String::new();
    let mut first = String::new();
    let mut last = String::new();
    let mut depth = 0i32;
    let mut cur_title = String::new();
    let mut cur_html = String::new();
    let mut in_title = false;
    let mut in_p = false;
    let mut para = String::new();
    let mut buf = String::new();
    let mut in_book_title = false;
    let mut in_first = false;
    let mut in_last = false;

    loop {
        match r.read_event() {
            Ok(Event::Start(e)) => {
                let name = String::from_utf8_lossy(e.local_name().as_ref()).to_lowercase();
                match name.as_str() {
                    "section" => {
                        depth += 1;
                        if depth == 1 {
                            cur_title.clear();
                            cur_html.clear();
                        }
                    }
                    "title" => {
                        in_title = true;
                        buf.clear();
                    }
                    "book-title" => in_book_title = true,
                    "first-name" => in_first = true,
                    "last-name" => in_last = true,
                    "p" | "v" | "subtitle" | "cite" => {
                        in_p = true;
                        para.clear();
                    }
                    _ => {}
                }
            }
            Ok(Event::Empty(e)) => {
                let name = String::from_utf8_lossy(e.local_name().as_ref()).to_lowercase();
                if name == "empty-line" && depth > 0 {
                    cur_html.push_str("<div class=\"gap\"></div>");
                }
            }
            Ok(Event::Text(t)) => {
                let s = t.unescape().unwrap_or_default().to_string();
                if in_title {
                    buf.push_str(&s);
                } else if in_book_title && book_title.is_empty() {
                    book_title.push_str(s.trim());
                } else if in_first {
                    first.push_str(s.trim());
                } else if in_last {
                    last.push_str(s.trim());
                } else if in_p {
                    para.push_str(&s);
                }
            }
            Ok(Event::End(e)) => {
                let name = String::from_utf8_lossy(e.local_name().as_ref()).to_lowercase();
                match name.as_str() {
                    "section" => {
                        if depth == 1 {
                            if !cur_html.trim().is_empty() {
                                chapters.push(Chapter {
                                    title: if cur_title.trim().is_empty() {
                                        format!("第 {} 节", chapters.len() + 1)
                                    } else {
                                        cur_title.trim().to_string()
                                    },
                                    html: cur_html.clone(),
                                    label: String::new(),
                                    kind: String::new(),
                                    no: 0,
                                volume: String::new(),
                                });
                            }
                        }
                        depth -= 1;
                    }
                    "title" => {
                        if in_title && depth == 1 && cur_title.is_empty() {
                            cur_title = buf.trim().to_string();
                        } else if in_title && depth > 1 && !buf.trim().is_empty() {
                            cur_html.push_str("<h3>");
                            cur_html.push_str(&escape_html(buf.trim()));
                            cur_html.push_str("</h3>");
                        }
                        in_title = false;
                    }
                    "book-title" => in_book_title = false,
                    "first-name" => in_first = false,
                    "last-name" => in_last = false,
                    "p" | "v" | "subtitle" | "cite" => {
                        if in_p {
                            let t = para.trim();
                            if !t.is_empty() {
                                if name == "subtitle" || name == "cite" {
                                    cur_html.push_str("<h4>");
                                    cur_html.push_str(&escape_html(t));
                                    cur_html.push_str("</h4>");
                                } else {
                                    cur_html.push_str("<p>");
                                    cur_html.push_str(&escape_html(t));
                                    cur_html.push_str("</p>");
                                }
                            }
                        }
                        in_p = false;
                    }
                    _ => {}
                }
            }
            Ok(Event::Eof) => break,
            Err(_) => break,
            _ => {}
        }
    }
    let a = format!("{} {}", first.trim(), last.trim()).trim().to_string();
    if !a.is_empty() {
        author = a;
    }
    let title = if book_title.trim().is_empty() {
        fallback_title.to_string()
    } else {
        book_title.trim().to_string()
    };
    if chapters.is_empty() {
        chapters.push(Chapter {
            title: title.clone(),
            html: "<p>（未能提取正文）</p>".into(),
            label: String::new(),
            kind: String::new(),
            no: 0,
        volume: String::new(),
        });
    }
    (title, author, chapters)
}

/* -------------------------------- Markdown -------------------------------- */

fn inline_md(s: &str) -> String {
    use std::sync::OnceLock;
    static BOLD: OnceLock<Regex> = OnceLock::new();
    static EM: OnceLock<Regex> = OnceLock::new();
    static CODE: OnceLock<Regex> = OnceLock::new();
    static LINK: OnceLock<Regex> = OnceLock::new();
    let mut out = escape_html(s);
    // Rust's regex crate has no look-around. Bold is replaced first, so the
    // remaining single-star pairs are emphasis.
    out = BOLD
        .get_or_init(|| Regex::new(r"\*\*([^*]+)\*\*").unwrap())
        .replace_all(&out, "<strong>$1</strong>")
        .into_owned();
    out = EM
        .get_or_init(|| Regex::new(r"\*([^*]+)\*").unwrap())
        .replace_all(&out, "<em>$1</em>")
        .into_owned();
    out = CODE
        .get_or_init(|| Regex::new(r"`([^`]+)`").unwrap())
        .replace_all(&out, "<code>$1</code>")
        .into_owned();
    out = LINK
        .get_or_init(|| Regex::new(r"\[([^\]]+)\]\(([^)]+)\)").unwrap())
        .replace_all(&out, "$1")
        .into_owned();
    out
}

fn parse_markdown(text: &str, fallback: &str) -> Vec<Chapter> {
    let mut chapters: Vec<Chapter> = Vec::new();
    let mut cur_title = fallback.to_string();
    let mut cur = String::new();
    let mut in_code = false;
    let mut code = String::new();
    let mut para = String::new();
    let mut in_list = false;
    let mut list_tag = "ul";

    fn flush_para(para: &mut String, cur: &mut String) {
        let t = para.trim();
        if !t.is_empty() {
            cur.push_str("<p>");
            cur.push_str(&inline_md(t));
            cur.push_str("</p>\n");
            para.clear();
        }
    }
    fn close_list(in_list: &mut bool, list_tag: &str, cur: &mut String) {
        if *in_list {
            cur.push_str(&format!("</{}>", list_tag));
            *in_list = false;
        }
    }
    fn push_chapter(title: &str, html: &str, out: &mut Vec<Chapter>) {
        if html.trim().is_empty() {
            return;
        }
        out.push(Chapter {
            title: title.to_string(),
            html: html.to_string(),
            label: String::new(),
            kind: String::new(),
            no: 0,
        volume: String::new(),
        });
    }

    for line in text.lines() {
        let t = line.trim_end();
        if t.trim_start().starts_with("```") {
            if in_code {
                cur.push_str("<pre><code>");
                cur.push_str(&escape_html(&code));
                cur.push_str("</code></pre>");
                code.clear();
                in_code = false;
            } else {
                flush_para(&mut para, &mut cur);
                in_code = true;
            }
            continue;
        }
        if in_code {
            code.push_str(t);
            code.push('\n');
            continue;
        }
        if t.starts_with("# ") {
            flush_para(&mut para, &mut cur);
            close_list(&mut in_list, list_tag, &mut cur);
            push_chapter(&cur_title, &cur, &mut chapters);
            cur.clear();
            cur_title = t[2..].trim().to_string();
            continue;
        }
        if t.starts_with("## ") {
            flush_para(&mut para, &mut cur);
            close_list(&mut in_list, list_tag, &mut cur);
            cur.push_str("<h2>");
            cur.push_str(&escape_html(t[3..].trim()));
            cur.push_str("</h2>\n");
            continue;
        }
        if t.starts_with("### ") {
            flush_para(&mut para, &mut cur);
            cur.push_str("<h3>");
            cur.push_str(&escape_html(t[4..].trim()));
            cur.push_str("</h3>\n");
            continue;
        }
        let tl = t.trim();
        if tl.is_empty() {
            flush_para(&mut para, &mut cur);
            close_list(&mut in_list, list_tag, &mut cur);
            continue;
        }
        if tl == "---" || tl == "***" {
            flush_para(&mut para, &mut cur);
            close_list(&mut in_list, list_tag, &mut cur);
            cur.push_str("<hr>");
            continue;
        }
        if tl.starts_with('>') {
            flush_para(&mut para, &mut cur);
            cur.push_str("<blockquote><p>");
            cur.push_str(&inline_md(tl.trim_start_matches('>').trim()));
            cur.push_str("</p></blockquote>\n");
            continue;
        }
        let is_ul = tl.starts_with("- ") || tl.starts_with("* ");
        let is_ol = Regex::new(r"^\d+\.\s").unwrap().is_match(tl);
        if is_ul || is_ol {
            flush_para(&mut para, &mut cur);
            let tag = if is_ol { "ol" } else { "ul" };
            if in_list && list_tag != tag {
                close_list(&mut in_list, list_tag, &mut cur);
            }
            if !in_list {
                cur.push_str(&format!("<{}>", tag));
                in_list = true;
                list_tag = tag;
            }
            let content = if is_ol {
                let pos = tl.find('.').unwrap_or(0);
                tl[pos + 1..].trim()
            } else {
                tl[2..].trim()
            };
            cur.push_str("<li>");
            cur.push_str(&inline_md(content));
            cur.push_str("</li>");
            continue;
        }
        close_list(&mut in_list, list_tag, &mut cur);
        if !para.is_empty() {
            para.push(' ');
        }
        para.push_str(tl);
    }
    if in_code && !code.is_empty() {
        cur.push_str("<pre><code>");
        cur.push_str(&escape_html(&code));
        cur.push_str("</code></pre>");
    }
    flush_para(&mut para, &mut cur);
    close_list(&mut in_list, list_tag, &mut cur);
    push_chapter(&cur_title, &cur, &mut chapters);
    if chapters.is_empty() {
        chapters.push(Chapter {
            title: fallback.into(),
            html: "<p>（空文件）</p>".into(),
            label: String::new(),
            kind: String::new(),
            no: 0,
        volume: String::new(),
        });
    }
    chapters
}

/* ---------------------------------- HTML --------------------------------- */

fn parse_html_file(text: &str, title: &str, assets: &mut AssetMap) -> Vec<Chapter> {
    let body = Regex::new(r"(?is)<body[^>]*>(.*?)</body>")
        .unwrap()
        .captures(text)
        .map(|c| c[1].to_string())
        .unwrap_or_else(|| text.to_string());
    assets.base = String::new();
    let html = sanitize_html(&body, assets);
    let heading = first_heading(text);
    let mut chapters = Vec::new();
    if html.trim().is_empty() {
        chapters.push(Chapter {
            title: title.to_string(),
            html: "<p>（空文件）</p>".into(),
            label: String::new(),
            kind: String::new(),
            no: 0,
        volume: String::new(),
        });
    } else {
        chapters.push(Chapter {
            title: heading.unwrap_or_else(|| title.to_string()),
            html,
            label: String::new(),
            kind: String::new(),
            no: 0,
        volume: String::new(),
        });
    }
    chapters
}

/* --------------------------------- import -------------------------------- */

fn parse_pdf(path: &Path, stem: &str) -> Result<(String, Vec<Chapter>), String> {
    let pages = pdf_extract::extract_text_by_pages(path)
        .map_err(|e| format!("PDF 文本解析失败（扫描版 PDF 暂不支持）：{e}"))?;
    let mut chapters = Vec::new();
    for (index, page) in pages.iter().enumerate() {
        let text = page.replace('\u{0c}', "\n").replace('\r', "");
        let trimmed = text.trim();
        if trimmed.is_empty() {
            continue;
        }
        let mut html = String::new();
        for block in trimmed.split("\n\n") {
            let lines = block
                .lines()
                .map(str::trim)
                .filter(|line| !line.is_empty())
                .map(escape_html)
                .collect::<Vec<_>>();
            if lines.is_empty() {
                continue;
            }
            html.push_str(&format!("<p>{}</p>", lines.join("<br>")));
        }
        if html.is_empty() {
            continue;
        }
        chapters.push(Chapter {
            title: format!("第 {} 页", index + 1),
            html,
            label: String::new(),
            kind: String::new(),
            no: 0,
        volume: String::new(),
        });
    }
    if chapters.is_empty() {
        return Err("这个 PDF 没有可提取的文字，可能是扫描版或纯图片 PDF".into());
    }
    Ok((stem.to_string(), chapters))
}

fn parse_cbz(path: &Path, id: &str, book_dir: &Path, stem: &str) -> Result<(String, Vec<Chapter>, String), String> {
    let file = File::open(path).map_err(|e| e.to_string())?;
    let mut zip = ZipArchive::new(file).map_err(|e| format!("无法打开漫画压缩包：{e}"))?;
    let mut pages: Vec<(String, Vec<u8>, String)> = Vec::new();
    for i in 0..zip.len() {
        let mut item = match zip.by_index(i) {
            Ok(v) => v,
            Err(_) => continue,
        };
        if item.is_dir() {
            continue;
        }
        let name = item.name().replace('\\', "/");
        if name.starts_with("__MACOSX/") || name.split('/').any(|p| p.starts_with('.')) {
            continue;
        }
        let ext = ext_of(&name);
        if !IMAGE_EXT.contains(&ext.as_str()) {
            continue;
        }
        let mut bytes = Vec::new();
        item.read_to_end(&mut bytes).map_err(|e| e.to_string())?;
        pages.push((name, bytes, ext));
    }
    if pages.is_empty() {
        return Err("压缩包里没有找到图片，可能不是漫画文件".into());
    }
    pages.sort_by(|a, b| natural_cmp(&a.0, &b.0));
    let res_dir = book_dir.join("res");
    fs::create_dir_all(&res_dir).map_err(|e| e.to_string())?;
    let mut chapters = Vec::new();
    let mut cover = String::new();
    for (index, (name, bytes, ext)) in pages.iter().enumerate() {
        let fname = format!("{}.{}", sha16(name), ext);
        fs::write(res_dir.join(&fname), bytes).map_err(|e| e.to_string())?;
        if index == 0 {
            cover = fname.clone();
        }
        let title = format!("第 {} 页", index + 1);
        let html = format!(
            "<div class=\"comic-page\"><img src=\"http://book.localhost/{id}/res/{fname}\" alt=\"{title}\" loading=\"eager\"></div>"
        );
        chapters.push(Chapter {
            title,
            html,
            label: String::new(),
            kind: String::new(),
            no: 0,
        volume: String::new(),
        });
    }
    let title = stem.trim().to_string();
    Ok((title, chapters, cover))
}

fn natural_cmp(a: &str, b: &str) -> std::cmp::Ordering {
    let mut ai = a.char_indices().peekable();
    let mut bi = b.char_indices().peekable();
    loop {
        match (ai.peek().copied(), bi.peek().copied()) {
            (None, None) => return std::cmp::Ordering::Equal,
            (None, Some(_)) => return std::cmp::Ordering::Less,
            (Some(_), None) => return std::cmp::Ordering::Greater,
            (Some((_, ac)), Some((_, bc))) => {
                if ac.is_ascii_digit() && bc.is_ascii_digit() {
                    let mut an = String::new();
                    while let Some((_, c)) = ai.peek().copied() {
                        if !c.is_ascii_digit() { break; }
                        an.push(c);
                        ai.next();
                    }
                    let mut bn = String::new();
                    while let Some((_, c)) = bi.peek().copied() {
                        if !c.is_ascii_digit() { break; }
                        bn.push(c);
                        bi.next();
                    }
                    let av = an.trim_start_matches('0');
                    let bv = bn.trim_start_matches('0');
                    let cmp = av.len().cmp(&bv.len()).then_with(|| av.cmp(bv));
                    if cmp != std::cmp::Ordering::Equal { return cmp; }
                } else {
                    let cmp = ac.to_ascii_lowercase().cmp(&bc.to_ascii_lowercase());
                    if cmp != std::cmp::Ordering::Equal { return cmp; }
                    ai.next();
                    bi.next();
                }
            }
        }
    }
}

pub fn import_book(path: &Path, data_dir: &Path) -> Result<Book, String> {
    let path = path.canonicalize().unwrap_or_else(|_| path.to_path_buf());
    let ext = ext_of(&path.to_string_lossy());
    let id = sha16(&path.to_string_lossy());
    let book_dir = data_dir.join("books").join(&id);
    fs::create_dir_all(&book_dir).map_err(|e| e.to_string())?;

    let stem = path
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "未命名".into());

    let (title, author, mut chapters, cover, format) = match ext.as_str() {
        "epub" => {
            let (t, a, c, cv) = parse_epub(&path, &id, &book_dir)?;
            (t, a, c, cv, "EPUB".to_string())
        }
        "txt" => {
            let bytes = fs::read(&path).map_err(|e| e.to_string())?;
            let text = decode_bytes(&bytes);
            (stem.clone(), String::new(), split_txt(&text, &stem), None, "TXT".into())
        }
        "md" | "markdown" => {
            let bytes = fs::read(&path).map_err(|e| e.to_string())?;
            let text = decode_bytes(&bytes);
            (stem.clone(), String::new(), parse_markdown(&text, &stem), None, "Markdown".into())
        }
        "fb2" => {
            let bytes = fs::read(&path).map_err(|e| e.to_string())?;
            let text = decode_bytes(&bytes);
            let (t, a, c) = parse_fb2(&text, &stem);
            (t, a, c, None, "FB2".into())
        }
        "html" | "htm" | "xhtml" | "xml" => {
            let bytes = fs::read(&path).map_err(|e| e.to_string())?;
            let text = decode_bytes(&bytes);
            let mut assets = AssetMap::empty(&id);
            let res_dir = book_dir.join("res");
            let _ = fs::create_dir_all(&res_dir);
            let re = Regex::new(r#"(?is)<img[^>]+src\s*=\s*["']([^"']+)["']"#).unwrap();
            let base = path.parent().map(|p| p.to_string_lossy().to_string()).unwrap_or_default();
            for cap in re.captures_iter(&text) {
                let src = &cap[1];
                if src.starts_with("data:") || src.starts_with("http") {
                    continue;
                }
                let full = PathBuf::from(&base).join(src.split('?').next().unwrap_or(src));
                if let Ok(bytes) = fs::read(&full) {
                    let ext2 = ext_of(&full.to_string_lossy());
                    if !IMAGE_EXT.contains(&ext2.as_str()) {
                        continue;
                    }
                    let fname = format!("{}.{}", sha16(src), ext2);
                    let _ = fs::write(res_dir.join(&fname), bytes);
                    assets
                        .map
                        .insert(normalize_join("", src).to_lowercase(), fname);
                }
            }
            (stem.clone(), String::new(), parse_html_file(&text, &stem, &mut assets), None, "HTML".into())
        }
        "cbz" => {
            let (_, chapters, cover) = parse_cbz(&path, &id, &book_dir, &stem)?;
            (stem.clone(), String::new(), chapters, Some(cover), "CBZ".into())
        }
        "pdf" => {
            let (_, chapters) = parse_pdf(&path, &stem)?;
            (stem.clone(), String::new(), chapters, None, "PDF".into())
        }
        "zip" => {
            let (_, chapters, cover) = parse_cbz(&path, &id, &book_dir, &stem)?;
            (stem.clone(), String::new(), chapters, Some(cover), "CBZ".into())
        }
        "cbr" => {
            return Err("CBR/RAR 漫画需要先解压或转为 CBZ 后导入".into())
        }
        "mobi" | "azw3" | "azw" => {
            return Err("MOBI/AZW3 为亚马逊私有格式，建议先用 Calibre 转为 EPUB 后导入".into())
        }
        _ => return Err(format!("暂不支持 .{} 格式", if ext.is_empty() { "?" } else { &ext })),
    };

    label_chapters(&mut chapters);

    let mut word_count = 0usize;
    for c in &chapters {
        word_count += plain_text(&c.html)
            .chars()
            .filter(|ch| !ch.is_whitespace())
            .count();
    }
    let now = now_ms();
    let source_mtime = fs::metadata(&path)
        .ok()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0);
    let source_size = fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
    let book = Book {
        id: id.clone(),
        title: title.trim().to_string(),
        author: author.trim().to_string(),
        format,
        source_path: path.to_string_lossy().to_string(),
        cover,
        chapter_titles: chapters.iter().map(|c| c.title.clone()).collect(),
        chapter_count: chapters.len(),
        word_count,
        added_at: now,
        updated_at: now,
        last_read_at: 0,
        progress: Progress::default(),
        bookmarks: Vec::new(),
        highlights: Vec::new(),
        favorite: false,
        finished: false,
        category: String::new(),
        tags: Vec::new(),
        reading: BookReading::default(),
        reading_initialized: false,
        source_mtime,
        source_size,
        toc: Vec::new(),
    };
    let content = BookContent {
        chapters: chapters.clone(),
    };
    crate::store::write_json(&book_dir.join("content.json"), &content)?;
    crate::store::write_json(&book_dir.join("book.json"), &book)?;
    Ok(book)
}

pub fn load_content(data_dir: &Path, id: &str) -> Result<BookContent, String> {
    let p = data_dir.join("books").join(id).join("content.json");
    let bytes = fs::read(&p).map_err(|_| "书籍内容不存在，可能已被移动".to_string())?;
    serde_json::from_slice(&bytes).map_err(|e| e.to_string())
}

pub fn remove_book_files(data_dir: &Path, id: &str) {
    let dir = data_dir.join("books").join(id);
    let _ = fs::remove_dir_all(dir);
}
