use std::collections::HashMap;
use std::time::Duration;

use quick_xml::events::Event;
use quick_xml::Reader;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager};

use crate::AppState;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct RssFeed {
    pub id: String,
    pub title: String,
    pub url: String,
    pub site_url: String,
    pub description: String,
    pub last_fetched: i64,
    pub error: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct RssArticle {
    pub id: String,
    pub feed_id: String,
    pub feed_title: String,
    pub title: String,
    pub link: String,
    pub author: String,
    pub summary: String,
    pub content: String,
    pub published: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct RssFile {
    feeds: Vec<RssFeed>,
}

#[derive(Default)]
struct RawItem {
    title: String,
    link: String,
    author: String,
    summary: String,
    content: String,
    guid: String,
    published: String,
}

fn rss_path(st: &AppState) -> std::path::PathBuf {
    st.dir().join("rss.json")
}

fn load_feeds(st: &AppState) -> Vec<RssFeed> {
    let path = rss_path(st);
    std::fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str::<RssFile>(&s).ok())
        .map(|f| f.feeds)
        .unwrap_or_default()
}

fn save_feeds(st: &AppState, feeds: &[RssFeed]) -> Result<(), String> {
    let file = RssFile {
        feeds: feeds.to_vec(),
    };
    let text = serde_json::to_string_pretty(&file).map_err(|e| e.to_string())?;
    let path = rss_path(st);
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, text).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
    Ok(())
}

fn hash_id(input: &str) -> String {
    let mut h = Sha256::new();
    h.update(input.as_bytes());
    h.finalize()
        .iter()
        .take(8)
        .map(|b| format!("{b:02x}"))
        .collect()
}

fn normalize_url(url: &str) -> Result<String, String> {
    let raw = url.trim();
    if raw.is_empty() {
        return Err("请输入订阅地址".into());
    }
    let fixed = if raw.starts_with("http://") || raw.starts_with("https://") {
        raw.to_string()
    } else {
        format!("https://{raw}")
    };
    reqwest::Url::parse(&fixed).map_err(|_| "订阅地址格式不正确".to_string())?;
    Ok(fixed)
}

async fn fetch_text(url: &str) -> Result<String, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(18))
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) MoRead RSS Reader")
        .redirect(reqwest::redirect::Policy::limited(6))
        .build()
        .map_err(|e| e.to_string())?;
    let resp = client.get(url).send().await.map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("服务器返回 {}", resp.status().as_u16()));
    }
    let bytes = resp.bytes().await.map_err(|e| e.to_string())?;
    if bytes.len() > 12 * 1024 * 1024 {
        return Err("订阅内容超过 12 MB，已停止读取".into());
    }
    let mut detector = chardetng::EncodingDetector::new();
    detector.feed(&bytes, true);
    let enc = detector.guess(None, true);
    let (text, _, _) = enc.decode(&bytes);
    Ok(text.into_owned())
}

fn strip_html(input: &str) -> String {
    let mut out = String::new();
    let mut in_tag = false;
    for ch in input.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn decode_entities(input: &str) -> String {
    quick_xml::escape::unescape(input)
        .map(|c| c.into_owned())
        .unwrap_or_else(|_| input.to_string())
}

fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let doy = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146097 + doe - 719468
}

fn month_num(m: &str) -> i64 {
    match m.to_ascii_lowercase().get(..3).unwrap_or("") {
        "jan" => 1,
        "feb" => 2,
        "mar" => 3,
        "apr" => 4,
        "may" => 5,
        "jun" => 6,
        "jul" => 7,
        "aug" => 8,
        "sep" => 9,
        "oct" => 10,
        "nov" => 11,
        "dec" => 12,
        _ => 0,
    }
}

fn parse_date_ms(input: &str) -> i64 {
    let s = input.trim();
    if s.is_empty() {
        return 0;
    }
    // RFC 2822: Sat, 19 Dec 2026 10:20:30 +0800
    let rfc = s.split_whitespace().collect::<Vec<_>>();
    if rfc.len() >= 5 {
        let day = rfc.iter().find_map(|p| p.parse::<i64>().ok().filter(|v| (1..=31).contains(v)));
        let month = rfc.iter().find_map(|p| {
            let m = month_num(p);
            if m > 0 { Some(m) } else { None }
        });
        let year = rfc.iter().find_map(|p| p.parse::<i64>().ok().filter(|v| (1970..=2200).contains(v)));
        let time = rfc.iter().find_map(|p| {
            let parts = p.split(':').collect::<Vec<_>>();
            if parts.len() >= 3 {
                Some((
                    parts[0].parse::<i64>().ok()?,
                    parts[1].parse::<i64>().ok()?,
                    parts[2][..2.min(parts[2].len())].parse::<i64>().ok()?,
                ))
            } else {
                None
            }
        });
        if let (Some(d), Some(m), Some(y), Some((hh, mm, ss))) = (day, month, year, time) {
            let mut tz_min = 0i64;
            if let Some(tz) = rfc.iter().find(|p| {
                (p.starts_with('+') || p.starts_with('-')) && p.len() >= 5 && p[1..].chars().all(|c| c.is_ascii_digit())
            }) {
                let sign = if tz.starts_with('-') { -1 } else { 1 };
                tz_min = sign * (tz[1..3].parse::<i64>().unwrap_or(0) * 60 + tz[3..5].parse::<i64>().unwrap_or(0));
            }
            let days = days_from_civil(y, m, d);
            return (days * 86400 + hh * 3600 + mm * 60 + ss - tz_min * 60) * 1000;
        }
    }
    // ISO 8601: 2026-12-19T10:20:30+08:00
    let core = s.split('.').next().unwrap_or(s).trim_end_matches('Z');
    let date_time: Vec<&str> = core.splitn(2, ['T', ' ']).collect();
    if date_time.len() == 2 {
        let d: Vec<i64> = date_time[0].split('-').filter_map(|p| p.parse().ok()).collect();
        let rest = date_time[1];
        let (time_part, tz_part) = if let Some(idx) = rest.rfind(['+', '-']) {
            (&rest[..idx], &rest[idx..])
        } else {
            (rest, "")
        };
        let t: Vec<i64> = time_part.split(':').filter_map(|p| p.parse().ok()).collect();
        if d.len() == 3 && t.len() >= 2 {
            let mut tz_min = 0i64;
            if tz_part.len() >= 5 {
                let sign = if tz_part.starts_with('-') { -1 } else { 1 };
                tz_min = sign
                    * (tz_part[1..3].parse::<i64>().unwrap_or(0) * 60
                        + tz_part[4..6.min(tz_part.len())].parse::<i64>().unwrap_or(0));
            }
            let days = days_from_civil(d[0], d[1], d[2]);
            let ss = *t.get(2).unwrap_or(&0);
            return (days * 86400 + t[0] * 3600 + t[1] * 60 + ss - tz_min * 60) * 1000;
        }
    }
    0
}

fn parse_feed(xml: &str) -> (String, String, String, Vec<RawItem>) {
    let mut r = Reader::from_str(xml);
    r.config_mut().trim_text(true);
    let mut feed_title = String::new();
    let mut site_url = String::new();
    let mut description = String::new();
    let mut items: Vec<RawItem> = Vec::new();
    let mut item: Option<RawItem> = None;
    let mut tag = String::new();
    let mut buf = String::new();
    let mut in_channel = false;
    let mut in_feed = false;
    let mut in_author = false;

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
                            decode_entities(&String::from_utf8_lossy(&a.value)),
                        )
                    })
                    .collect();
                match name.as_str() {
                    "channel" => {
                        in_channel = true;
                    }
                    "feed" => {
                        in_feed = true;
                        in_channel = true;
                    }
                    "item" | "entry" => {
                        item = Some(RawItem::default());
                        in_author = false;
                    }
                    "link" => {
                        let href = attrs.get("href").cloned();
                        let rel = attrs.get("rel").cloned().unwrap_or_default();
                        if let Some(href) = href {
                            if let Some(it) = item.as_mut() {
                                if it.link.is_empty() && (rel.is_empty() || rel == "alternate") {
                                    it.link = href;
                                }
                            } else if site_url.is_empty() && (rel.is_empty() || rel == "alternate") {
                                site_url = href;
                            }
                        } else if item.is_none() {
                            tag = "link".into();
                            buf.clear();
                        }
                    }
                    "title" | "description" | "summary" | "content" | "guid" | "id" | "pubdate"
                    | "published" | "updated" | "creator" | "encoded" => {
                        if name == "author" {
                            in_author = true;
                        }
                        tag = name;
                        buf.clear();
                    }
                    "author" => {
                        in_author = true;
                        tag = "author".into();
                        buf.clear();
                    }
                    "name" if in_author => {
                        tag = "author".into();
                        buf.clear();
                    }
                    _ => {}
                }
            }
            Ok(Event::Text(t)) => {
                if !tag.is_empty() {
                    buf.push_str(&t.unescape().unwrap_or_default());
                }
            }
            Ok(Event::CData(t)) => {
                if !tag.is_empty() {
                    buf.push_str(&String::from_utf8_lossy(t.as_ref()));
                }
            }
            Ok(Event::End(e)) => {
                let name = String::from_utf8_lossy(e.local_name().as_ref()).to_lowercase();
                if name == "channel" || name == "feed" {
                    in_channel = false;
                    in_feed = false;
                }
                if name == "author" {
                    in_author = false;
                }
                if !tag.is_empty() {
                    let text = buf.trim().to_string();
                    let clean = decode_entities(&text);
                    match name.as_str() {
                        "title" => {
                            if let Some(it) = item.as_mut() {
                                if it.title.is_empty() {
                                    it.title = clean;
                                }
                            } else if feed_title.is_empty() {
                                feed_title = clean;
                            }
                        }
                        "link" if item.is_none() => {
                            if site_url.is_empty() {
                                site_url = clean;
                            }
                        }
                        "description" | "summary" => {
                            if let Some(it) = item.as_mut() {
                                if it.summary.is_empty() {
                                    it.summary = clean;
                                }
                            } else if description.is_empty() {
                                description = clean;
                            }
                        }
                        "content" | "encoded" => {
                            if let Some(it) = item.as_mut() {
                                it.content = clean;
                            } else if description.is_empty() {
                                description = clean;
                            }
                        }
                        "guid" | "id" => {
                            if let Some(it) = item.as_mut() {
                                it.guid = clean;
                            }
                        }
                        "pubdate" | "published" | "updated" => {
                            if let Some(it) = item.as_mut() {
                                if it.published.is_empty() || name == "published" {
                                    it.published = clean;
                                }
                            }
                        }
                        "author" | "creator" | "name" => {
                            if let Some(it) = item.as_mut() {
                                if !clean.is_empty() && it.author.is_empty() {
                                    it.author = clean;
                                }
                            }
                        }
                        _ => {}
                    }
                    tag.clear();
                    buf.clear();
                }
                if name == "item" || name == "entry" {
                    if let Some(it) = item.take() {
                        if !it.title.is_empty() || !it.link.is_empty() {
                            items.push(it);
                        }
                    }
                }
            }
            Ok(Event::Eof) => break,
            Err(_) => break,
            _ => {}
        }
    }
    let _ = (in_channel, in_feed);
    let desc = strip_html(&description);
    (feed_title, site_url, desc, items)
}

fn build_articles(feed: &RssFeed, raw: Vec<RawItem>) -> Vec<RssArticle> {
    let mut out = Vec::new();
    for (i, it) in raw.into_iter().enumerate() {
        let published = parse_date_ms(&it.published);
        let key = if !it.guid.is_empty() {
            it.guid.clone()
        } else if !it.link.is_empty() {
            it.link.clone()
        } else {
            format!("{}:{}:{}", feed.id, published, it.title)
        };
        let content = if it.content.trim().is_empty() {
            it.summary.clone()
        } else {
            it.content.clone()
        };
        let summary = {
            let plain = strip_html(&it.summary);
            if plain.chars().count() > 220 {
                format!("{}…", plain.chars().take(220).collect::<String>())
            } else {
                plain
            }
        };
        out.push(RssArticle {
            id: format!("{}-{:x}", &feed.id[..feed.id.len().min(6)], i),
            feed_id: feed.id.clone(),
            feed_title: feed.title.clone(),
            title: if it.title.trim().is_empty() {
                "无标题".into()
            } else {
                it.title.clone()
            },
            link: it.link.clone(),
            author: it.author.clone(),
            summary,
            content,
            published,
        });
        let _ = key;
    }
    out
}

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

#[tauri::command]
pub fn rss_feeds(app: AppHandle) -> Vec<RssFeed> {
    let st = app.state::<AppState>();
    load_feeds(&st)
}

#[tauri::command]
pub async fn rss_add_feed(app: AppHandle, url: String) -> Result<RssFeed, String> {
    let url = normalize_url(&url)?;
    let id = hash_id(&url);
    {
        let st = app.state::<AppState>();
        let feeds = load_feeds(&st);
        if feed_url_exists(&feeds, &url) {
            return Err("该订阅已存在".into());
        }
    }
    let xml = fetch_text(&url).await?;
    let (title, site_url, description, _) = parse_feed(&xml);
    if title.is_empty() && !xml.to_ascii_lowercase().contains("<rss") && !xml.to_ascii_lowercase().contains("<feed") {
        return Err("无法解析该地址的 RSS / Atom 内容".into());
    }
    let feed = RssFeed {
        id,
        title: if title.is_empty() { "未命名订阅".into() } else { title },
        url,
        site_url,
        description,
        last_fetched: now_ms(),
        error: String::new(),
    };
    let st = app.state::<AppState>();
    let mut feeds = load_feeds(&st);
    feeds.push(feed.clone());
    save_feeds(&st, &feeds)?;
    Ok(feed)
}

fn feed_url_exists(feeds: &[RssFeed], url: &str) -> bool {
    let target = url.trim_end_matches('/');
    feeds.iter().any(|f| f.url.trim_end_matches('/') == target)
}

#[tauri::command]
pub fn rss_remove_feed(app: AppHandle, id: String) -> Result<Vec<RssFeed>, String> {
    let st = app.state::<AppState>();
    let mut feeds = load_feeds(&st);
    feeds.retain(|f| f.id != id);
    save_feeds(&st, &feeds)?;
    Ok(feeds)
}

#[tauri::command]
pub async fn rss_fetch(app: AppHandle, feed_id: Option<String>) -> Result<Vec<RssArticle>, String> {
    let st = app.state::<AppState>();
    let mut feeds = load_feeds(&st);
    if feeds.is_empty() {
        return Err("还没有添加订阅".into());
    }
    let mut articles: Vec<RssArticle> = Vec::new();
    let mut errors: Vec<String> = Vec::new();
    let mut changed = false;
    let total = feeds.len();
    for feed in feeds.iter_mut() {
        if let Some(only) = feed_id.as_ref() {
            if &feed.id != only {
                continue;
            }
        }
        match fetch_text(&feed.url).await {
            Ok(xml) => {
                let (title, site, desc, raw) = parse_feed(&xml);
                if feed.title.is_empty() || feed.title == "未命名订阅" {
                    if !title.is_empty() {
                        feed.title = title;
                    }
                }
                if !site.is_empty() {
                    feed.site_url = site;
                }
                if !desc.is_empty() && feed.description.is_empty() {
                    feed.description = desc;
                }
                feed.last_fetched = now_ms();
                feed.error.clear();
                changed = true;
                let mut list = build_articles(feed, raw);
                if list.len() > 80 {
                    list.truncate(80);
                }
                articles.extend(list);
            }
            Err(e) => {
                feed.error = e.clone();
                errors.push(format!("{}：{}", feed.title, e));
            }
        }
    }
    if changed {
        let _ = save_feeds(&st, &feeds);
    }
    if articles.is_empty() && !errors.is_empty() {
        return Err(errors.join("；"));
    }
    let _ = total;
    articles.sort_by(|a, b| b.published.cmp(&a.published));
    let mut seen = std::collections::HashSet::new();
    articles.retain(|a| seen.insert(format!("{}|{}", a.link, a.title)));
    Ok(articles)
}

