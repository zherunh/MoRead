use serde::{Deserialize, Serialize};
use std::collections::HashMap;

pub fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Progress {
    pub chapter: usize,
    pub scroll: f64,
    pub percent: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Bookmark {
    pub id: String,
    pub chapter: usize,
    pub percent: f64,
    /// 章节内滚动比例（0–1）；旧书签没有此字段时按 overall percent 估算
    pub scroll: Option<f64>,
    pub excerpt: String,
    pub note: String,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Highlight {
    pub id: String,
    pub chapter: usize,
    pub start: usize,
    pub end: usize,
    pub text: String,
    pub color: String,
    pub note: String,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct BookReading {
    pub font_family: String,
    pub font_path: String,
    pub font_size: f32,
    pub line_height: f32,
    pub letter_spacing: f32,
    pub margin: u32,
    pub paragraph_spacing: f32,
    pub justify: bool,
    pub page_mode: String,
    pub columns: u8,
    pub writing_mode: String,
    pub title_align: String,
    pub direction: String,
    pub convert: String,
    pub punct_squeeze: bool,
    pub word_break: String,
    pub theme_mode: String,
    pub read_bg: String,
    pub auto_turn_sec: u32,
}

impl Default for BookReading {
    fn default() -> Self {
        Self {
            font_family: "serif".into(),
            font_path: String::new(),
            font_size: 19.0,
            line_height: 1.9,
            letter_spacing: 0.02,
            margin: 56,
            paragraph_spacing: 1.1,
            justify: true,
            page_mode: "paged".into(),
            columns: 1,
            writing_mode: "horizontal".into(),
            title_align: "center".into(),
            direction: "ltr".into(),
            convert: "none".into(),
            punct_squeeze: true,
            word_break: "normal".into(),
            theme_mode: "day".into(),
            read_bg: String::new(),
            auto_turn_sec: 0,
        }
    }
}

/// 目录条目：只随 `open_book` 返回，不写进 library.json，避免书库文件膨胀。
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct ChapterMeta {
    pub title: String,
    pub kind: String,
    pub no: usize,
    pub volume: String,
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Book {
    pub id: String,
    pub title: String,
    pub author: String,
    pub format: String,
    pub source_path: String,
    pub cover: Option<String>,
    pub chapter_titles: Vec<String>,
    pub chapter_count: usize,
    pub word_count: usize,
    pub added_at: i64,
    pub updated_at: i64,
    pub last_read_at: i64,
    pub progress: Progress,
    pub bookmarks: Vec<Bookmark>,
    pub highlights: Vec<Highlight>,
    pub favorite: bool,
    pub finished: bool,
    pub category: String,
    pub tags: Vec<String>,
    pub reading: BookReading,
    pub reading_initialized: bool,
    /// 导入时源文件的修改时间（毫秒）：用来判断外部（例如番茄书库更新）有没有改动过
    pub source_mtime: i64,
    pub source_size: u64,
    /// 运行时目录信息，不持久化
    #[serde(skip)]
    pub toc: Vec<ChapterMeta>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Chapter {
    pub title: String,
    pub html: String,
    /// 章节抬头：第几章 / 第几卷 / 序 / 后记 / 番外 …… 由导入时解析得出
    pub label: String,
    /// chapter | volume | front | back | notice | toc
    pub kind: String,
    /// 在所属卷内的序号（从 1 开始），没有卷时为全书序号
    pub no: usize,
    /// 所属卷名（导入时从“第一卷 ……”这类抬头解析）
    pub volume: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct BookContent {
    pub chapters: Vec<Chapter>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChapterPayload {
    pub index: usize,
    pub title: String,
    pub html: String,
    pub chapter_count: usize,
    pub prev_title: Option<String>,
    pub next_title: Option<String>,
    pub label: String,
    pub kind: String,
    pub no: usize,
    pub volume: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub chapter: usize,
    pub chapter_title: String,
    pub snippet: String,
    pub offset: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct FontItem {
    pub family: String,
    pub file_name: String,
    pub path: String,
    pub format: String,
    pub size: u64,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct FontsReport {
    pub fonts: Vec<FontItem>,
    pub errors: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct CssPreset {
    pub id: String,
    pub name: String,
    pub css: String,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub theme: String,
    pub dark: bool,
    pub font_family: String,
    pub font_path: String,
    pub font_size: f32,
    pub line_height: f32,
    pub letter_spacing: f32,
    pub margin: u32,
    pub paragraph_spacing: f32,
    pub justify: bool,
    pub page_mode: String,
    pub columns: u8,
    pub writing_mode: String,
    pub title_align: String,
    pub direction: String,
    pub convert: String,
    pub punct_squeeze: bool,
    pub word_break: String,
    pub mode: String,
    pub read_bg: String,
    pub auto_turn_sec: u32,
    pub reminder_min: u32,
    pub high_contrast: bool,
    pub custom_css: String,
    /// CSS 库：可导入多份样式，供阅读器和分享卡片快速切换
    pub css_lib: Vec<CssPreset>,
    /// 当前启用的 CSS 库条目 id，空表示不使用
    pub active_css_id: String,
    pub new_font_family: String,
    pub new_theme_mode: String,
    pub new_page_mode: String,
    pub new_columns: u8,
    pub format_defaults: HashMap<String, BookReading>,
    pub download_dir: String,
    pub cache_limit_mb: u32,
    pub font_dir: String,
    pub boss_key: String,
    /// 是否创建并显示系统托盘图标
    #[serde(default = "default_true")]
    pub tray_enabled: bool,
    /// 点击关闭时是否驻留托盘、继续后台运行
    pub close_to_tray: bool,
    pub auto_hide_on_blur: bool,
    pub show_header: bool,
    pub dav_url: String,
    pub dav_user: String,
    pub dav_pass: String,
    pub dav_auto: bool,
    pub dav_books: bool,
    pub last_book: String,
    pub window: Vec<i32>,
    pub ui_scale: f32,
    pub first_run: bool,
    /// 主题强调色（新拟态等主题共用），空表示跟随主题默认
    pub accent: String,
    /// 新拟态主题下的背景色，空表示使用默认色
    pub bg_color: String,
    /// 侧边栏收起（只留图标）
    pub sidebar_collapsed: bool,
    /// 是否启用阅读统计
    pub stats_enabled: bool,
    /// 阅读器开关密码
    pub lock_enabled: bool,
    pub lock_code: String,
    /// BetterTND（番茄书库）安装目录，空表示自动检索
    pub btnd_dir: String,
    /// 打开阅读器时自动检查下载目录里的书籍更新
    pub btnd_auto_refresh: bool,
    /// 阅读小窗
    pub mini: MiniSettings,
    /// 用户自定义分类
    pub categories: Vec<String>,
    /// 全书末尾阅读卡片
    #[serde(default = "default_true")]
    pub show_end_card: bool,
    /// 界面圆角系数（0.5–1.6，1 为默认圆角）
    pub ui_radius: f32,
    /// 自定义小说存放目录（留空则不启用；启用后目录内新书自动同步到书架）
    pub novel_dir: String,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            ui_radius: 1.0,
            novel_dir: String::new(),
            theme: "neu".into(),
            dark: false,
            font_family: "serif".into(),
            font_path: String::new(),
            font_size: 19.0,
            line_height: 1.9,
            letter_spacing: 0.02,
            margin: 56,
            paragraph_spacing: 1.1,
            justify: true,
            page_mode: "scroll".into(),
            columns: 1,
            writing_mode: "horizontal".into(),
            title_align: "center".into(),
            direction: "ltr".into(),
            convert: "none".into(),
            punct_squeeze: true,
            word_break: "normal".into(),
            mode: "day".into(),
            read_bg: String::new(),
            auto_turn_sec: 0,
            reminder_min: 0,
            high_contrast: false,
            custom_css: String::new(),
            css_lib: Vec::new(),
            active_css_id: String::new(),
            new_font_family: String::new(),
            new_theme_mode: "day".into(),
            new_page_mode: "paged".into(),
            new_columns: 1,
            format_defaults: HashMap::new(),
            download_dir: String::new(),
            cache_limit_mb: 512,
            font_dir: String::new(),
            boss_key: "Alt+`".into(),
            tray_enabled: true,
            close_to_tray: false,
            auto_hide_on_blur: false,
            show_header: true,
            dav_url: String::new(),
            dav_user: String::new(),
            dav_pass: String::new(),
            dav_auto: false,
            dav_books: false,
            last_book: String::new(),
            window: Vec::new(),
            ui_scale: 1.0,
            first_run: true,
            accent: String::new(),
            bg_color: String::new(),
            sidebar_collapsed: false,
            stats_enabled: true,
            lock_enabled: false,
            lock_code: String::new(),
            btnd_dir: String::new(),
            btnd_auto_refresh: true,
            mini: MiniSettings::default(),
            categories: Vec::new(),
            show_end_card: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct BookStat {
    pub seconds: u64,
    pub sessions: u32,
    pub words: u64,
    pub first_at: i64,
    pub last_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Stats {
    pub days: HashMap<String, u64>,
    /// 每天 12 个时段的阅读秒数（每格 2 小时）
    pub slots: HashMap<String, Vec<u64>>,
    /// 每天的阅读次数（一次连续阅读算一次）
    pub sessions: HashMap<String, u32>,
    /// 每天读过的字数（按进度增量 × 全书字数估算）
    pub words: HashMap<String, u64>,
    /// 每本书累计的阅读秒数、次数与字数
    pub books: HashMap<String, BookStat>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct MiniSettings {
    pub bg: String,
    pub opacity: f32,
    pub font_size: f32,
    pub font_family: String,
    pub font_path: String,
    pub line_height: f32,
    pub margin: u32,
    pub gap: f32,
    pub auto_turn_sec: u32,
    pub always_on_top: bool,
    pub width: f64,
    pub height: f64,
    pub x: f64,
    pub y: f64,
}

impl Default for MiniSettings {
    fn default() -> Self {
        Self {
            bg: String::new(),
            opacity: 0.96,
            font_size: 18.0,
            font_family: "serif".into(),
            font_path: String::new(),
            line_height: 1.9,
            margin: 28,
            gap: 1.0,
            auto_turn_sec: 0,
            always_on_top: true,
            width: 366.0,
            height: 376.0,
            x: 0.0,
            y: 0.0,
        }
    }
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct BtndStatus {
    pub located: bool,
    pub dir: String,
    pub exe: String,
    pub downloads: String,
    pub running: bool,
    pub managed: bool,
    pub port: u16,
    pub version: String,
    pub source: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct BtndBook {
    pub path: String,
    pub name: String,
    pub format: String,
    pub size: u64,
    pub mtime: i64,
    pub folder: String,
    pub imported_id: String,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct BtndUpdate {
    pub book_id: String,
    pub book_name: String,
    pub folder: String,
    pub new_count: i64,
    pub remote_total: i64,
    pub local_total: i64,
    pub ignored: bool,
    pub matched_path: String,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct BtndJob {
    pub id: String,
    pub state: String,
    pub stage: String,
    pub percent: f64,
    pub book_id: String,
    pub book_name: String,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct MiniPayload {
    pub book_id: String,
    pub title: String,
    pub author: String,
    pub chapter_title: String,
    pub chapter_label: String,
    pub chapter_index: usize,
    pub chapter_count: usize,
    pub html: String,
    pub percent: f64,
    pub settings: MiniSettings,
    pub accent: String,
    pub dark: bool,
    pub css: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Bootstrap {
    pub settings: Settings,
    pub library: Vec<Book>,
    pub stats: Stats,
    pub fonts: Vec<FontItem>,
    pub system_fonts: Vec<String>,
    pub version: String,
    pub data_dir: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportReport {
    pub books: Vec<Book>,
    pub errors: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncReport {
    pub ok: bool,
    pub message: String,
    pub uploaded: usize,
    pub downloaded: usize,
    /// 本次上传消耗的字节数
    pub uploaded_bytes: u64,
    /// 本次下载消耗的字节数
    pub downloaded_bytes: u64,
}

/// 自定义小说目录的同步结果
#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct NovelSyncReport {
    pub added: usize,
    pub updated: usize,
    pub removed: usize,
    pub dir: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BookStorage {
    pub id: String,
    pub title: String,
    pub format: String,
    pub bytes: u64,
    pub resources: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageInfo {
    pub data_dir: String,
    pub total_bytes: u64,
    pub books_bytes: u64,
    pub cache_bytes: u64,
    pub fonts_bytes: u64,
    pub other_bytes: u64,
    pub books: Vec<BookStorage>,
}
