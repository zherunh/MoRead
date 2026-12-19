# 墨悦 MoRead · Android 手机版（v1.10）

把桌面端电子书阅读器「墨悦 MoRead」（Rust / Tauri 2 + 原生 HTML/CSS/ES Modules）整体移植到 Android 的独立工程：
**纯 WebView 架构**，界面与全部业务逻辑用原生 JavaScript 重写在 `app/` 里，原生外壳只保留一层很薄的 Java 桥接（`android/`），
不依赖 Gradle / Android Studio / 第三方 SDK，用仓库自带的 `build.py` + `pureapk` 就能一条命令打出签名的 APK。

- 包名：`com.moread.android`　版本：`1.10`（versionCode 2）　minSdk 23（Android 6.0）／targetSdk 34（Android 14）
- 成品 APK：`dist/MoRead_Android_1.10.apk`
- 应用名：墨悦　启动图标：`app/assets/icon-128.png`（自动生成 5 档 mipmap）
- 与 Pad 定制版（[`../MoRead_Android_Pad`](../MoRead_Android_Pad)，包名 `com.moread.pad`）包名不同，可同机共存

---

## 一、v1.10 更新

- **恢复奏折模式**：阅读样式面板与「我的 → 阅读 → 版式」新增「奏折」。正文按段落拆成竖排（`vertical-rl`）纸卷块，横向滚动——最右为开头、向左推进；点击屏幕左 28% 进入下一章、右 28% 回到上一章、中间切换沉浸界面；进度按卷内比例保存（`progress.mem`），目录 / 书签 / 搜索定位 / 自动翻页均支持。
- **恢复简繁转换**：新增 `app/js/hanzi.js`，内置 224 对单字映射；支持「原文 / 简→繁 / 繁→简」，仅影响显示不修改原书；在文本节点级 1:1 等长替换，不破坏划线、高亮偏移。
- **恢复 WebDAV 同步**：新增 `app/js/sync.js`（`MR.sync`）。设置 → 数据与存储 → WebDAV 同步：服务器地址 / 用户名 / 密码、连接测试、上传备份、从云端恢复、双向合并、同步书籍文件与自动同步。云端结构 `MoRead/library.json · settings.json（密码置空）· stats.json · books/<id>.zip`；合并策略为进度取 `updatedAt` 较新一方、划线与书签按 id 并集、收藏/读完取或、标签并集、统计按日/时段取最大值。非标准 WebDAV 方法（`MKCOL` / `PROPFIND`）经原生 `rawHttp()` 发出，二进制响应走 `X-MoRead-Res-B64` 哨兵头。
- **字体调整**：内置字体只保留 4 款（见下表），旧内置楷体 / 系统黑体选项已剔除，自定义导入（`custom:<名称>`）保留；旧 key `kai` 自动兼容映射到仓耳今楷。
- **阅读排版修复**：翻页模式下按 `#readerClip.clientWidth` 测量版心宽度，修复居中/留白时的分页误差。

### 内置字体

| 字体 | key | 文件 |
| --- | --- | --- |
| 思源宋体 SemiBold（默认正文） | `serif` | `app/assets/fonts/source-han-serif-sb.woff2` |
| 仓耳今楷 04 W04 | `canger`（兼容 `kai`） | `app/assets/fonts/canger-jinkai.woff2` |
| 方正小标宋（标题） | `fzxbs` | `app/assets/fonts/fzxbs.woff2` |
| MiSans Regular / Medium（界面字体） | `sans` | `app/assets/fonts/MiSans-Regular.woff2`、`MiSans-Medium.woff2` |

字体来源：`../z/仓耳今楷04-W04.woff2`、`../z/SourceHanSerifCN-SemiBold-7.woff2`（复制为 ASCII 文件名以便旧版 WebView 加载）。另可在「我的 → 字体」导入 ttf / otf / woff / woff2。

---

## 二、手机上保留并重做的能力

| 模块 | 说明 |
| --- | --- |
| 书架 `library.js` | 搜索、继续阅读卡片、RSS 报纸横条、状态筛选 chips（全部/在读/未读/读完/收藏）、排序、网格/列表切换、长按书籍操作表（继续阅读、收藏、标为读完、分类、详情、删除）、空状态引导、右下角 FAB 导入 |
| 导入 `import.js` `zip.js` `text.js` | 系统文件选择器多选；EPUB 2/3、TXT（自动分章）、Markdown、HTML、FB2、CBZ 漫画；自实现 ZIP 读取与 raw-deflate 解压；编码自动识别（UTF-8 / GB18030 / Big5）；按「文件名+大小+格式」去重 |
| 阅读器 `reader.js` | 左右翻页（CSS 多栏 + 跟手拖动）与上下滚动，v1.10 新增奏折（竖排横滑）；轻点分区翻页 / 切沉浸界面、横滑翻页；三套主题 × 多显示模式；亮度与蓝光滤镜；字号/行距/字距/段距/页边距/两端对齐/自动翻页；简繁转换；目录、进度滑杆、全书搜索定位、书签、五色划线、笔记、选词浮动菜单、点按划线改色/删除；文末阅读卡片与分享；每 12 秒落盘进度与阅读时长 |
| 简繁 `hanzi.js` | 224 对单字映射，`MR.hanzi.text / char / node / label / size`；`node()` 用 TreeWalker 遍历文本节点（跳过 pre/code/script/style） |
| 笔记 `notes.js` | 书签 / 划线笔记汇总，按书过滤、搜索、跳回原文、复制、删除 |
| 摘录整理 `excerpts.js` | 按书 / 类型 / 关键词筛选，导出 Markdown / 纯文本 / JSON、系统分享、批量删除 |
| 阅读统计 `stats.js` | 今日阅读、累计时长、连续天数、累计字数；近 30 天柱状图；12 时段热力格；书籍时长分布 Top 6 |
| RSS 报纸 `rss.js` | 订阅管理，RSS 2.0 / Atom 解析，报纸式列表，文章阅读页，已读标记与本地缓存 |
| AI 问答 `ai.js` | OpenAI 兼容接口：DeepSeek / OpenAI / Kimi / 智谱 / SiliconFlow / Ollama / 自定义；配置面板与连通性测试；划词提问；历史记录本地保存 |
| WebDAV 同步 `sync.js` | 连接测试、上传备份、从云端恢复、双向合并、书籍文件同步、自动同步、同步日志；自研 CRC32 + store ZIP 读写 |
| 我的 / 设置 `settings.js` | 外观主题（3 主题 × 模式 × 8 强调色 × 背景色）、阅读偏好（含版式「翻页 / 滚动 / 奏折」与「原文 / 简→繁 / 繁→简」）、字体管理、分类管理、AI、RSS、WebDAV 同步、存储用量估算、备份导出/导入、清空数据（3 秒倒计时）、关于 |
| 全局 `main.js` `ui.js` | 底部五栏 Tab（书架 / 笔记 / 摘录 / 统计 / 我的）、新拟态设计语言、sheet 弹层、actionSheet、toast、confirm、Android 返回键逐层回退、切后台自动保存、启动自动同步 |

三套外观主题：**新拟态**（冷灰底 `#E7EAF0` + 强调色 `#6C79F0`）、**纸质**（`#FAF6F1` / `#5C4033`）、**极简**（`#FBFBFC` / `#1F6F5C`）。
全部 UI 针对手机竖屏重写：底部 Tab 取代桌面侧边栏、单列卡片与 44px 以上触控热区、安全区 `env(safe-area-inset-*)` 适配、底部弹层取代右键菜单与悬浮窗。

## 三、为手机端移除的功能

| 桌面功能 | 移除原因 |
| --- | --- |
| 番茄书库（BetterTND 联动） | 依赖 Windows 本机进程与下载目录 |
| 阅读小窗（mini 窗口） | 桌面浮动窗口，手机由「切后台自动保存进度」替代 |
| 命令面板（Ctrl+K） | 键盘快捷入口，不适用触屏 |
| 老板键 / 系统托盘 / 全局快捷键 / 窗口置顶 | Windows 窗口与系统能力 |
| 拖拽导入、窗口尺寸与 DPI 缩放 | 桌面交互；手机改为系统文件选择器 + 自适应布局 |
| 竖排 / 双栏 | 手机窄屏收益低且影响分页稳定性（奏折模式在 v1.10 已恢复，竖排排版本身仍不提供） |
| PDF 解析 | 无原生 PDF 库，WebView 内实现成本高 |
| 数据目录迁移 | 涉及桌面路径；手机改为 JSON 备份导出/导入 + WebDAV 同步 |
| 系统字体枚举、锁屏密码 | 依赖系统 API / 非核心；手机字体通过文件导入 |

## 四、目录结构

```text
MoRead_Android/
├─ app/                       # 前端：直接复制进 APK 的 assets/www
│  ├─ index.html              # 单页骨架 + SVG 图标精灵
│  ├─ css/app.css             # 全站样式（新拟态/纸质/极简 × 日/夜 + 奏折样式）
│  ├─ assets/                 # logo、启动图标、fonts/（4 款内置字体 + 自定义）
│  └─ js/                     # 经典脚本，统一挂到 window.MR 命名空间，无构建步骤
│     icons · util · bridge · ui · db · store · zip · text · import · hanzi
│     reader · library · notes · excerpts · stats · rss · ai · settings · sync · main
├─ android/                   # 原生外壳
│  ├─ AndroidManifest.xml
│  ├─ moread-release.keystore # 签名密钥（storepass/keypass: moread2026, alias: moread）
│  └─ java/com/moread/android/MainActivity.java
├─ build.py                   # 一键构建：图标→resources.arsc→javac→D8→pureapk 打包签名对齐
├─ .tools/                    # 构建期工具（不打进 APK）：r8.jar (D8)、platform-34/android.jar
├─ build/                     # 中间产物（classes / dex / icons / assets）
├─ dist/MoRead_Android_1.10.apk
└─ docs/PORTING.md            # 架构、桥接协议、存储结构、测试记录
```

### 关于 `.tools/`

`.tools/` 只是**构建期依赖**，不会被打进 APK，也不参与运行：

- `.tools/r8.jar`：Google R8/D8，`build.py` 用它把 `javac` 编出的 `.class` 转成 `classes.dex`（`d8 --release --min-api 23`）。
- `.tools/platform-34/android-UpsideDownCake/android.jar`（及同目录其余文件，来自 `platform-34.zip`）：Android SDK 34 的编译期桩库（含各类 `android-stubs-src.jar` 等）。`javac` 编译 `MainActivity.java` 时需要它提供 `android.app.Activity`、`android.webkit.WebView` 等类型，运行时由设备系统提供。

这样做是为了满足「不装 Android SDK / Gradle / Android Studio」也能一条命令出包；如果你本机已有 Android SDK，可以删掉 `.tools/` 并让 `build.py` 改指向 SDK 的 `android.jar` 与 `d8`。

## 五、构建

环境要求：Windows / macOS / Linux，Python 3.10+，JDK 17（`javac`、`java` 在 PATH 中），`pureapk` 命令行（`pip install pureapk`）。不需要 Android SDK / Gradle。

```powershell
cd D:\mainly\table\project\Foryereader\MoRead_Android
python build.py
# ✓ 构建完成：...\dist\MoRead_Android_1.10.apk
```

`build.py` 步骤：`app/assets/icon-128.png` 生成 5 档 `ic_launcher` → 手写二进制 `resources.arsc`（包名/应用名/图标/主题）→ `javac -source 8 -target 8` 编译 `MainActivity.java` → `r8 D8 --release --min-api 23` 转 `classes.dex` → 复制 `app/` 到 `build/assets/www` → 用 `pureapk.APKBuilder` 写入 manifest/dex/resources/assets，四字节对齐 + `.so` 16KB 对齐 + v1/v2 签名。

> `build.py` 内的 `MANIFEST_TYPED_VALUES` 必须与 `android/AndroidManifest.xml` 原文片段一致（pureapk 会把非 `@0x` / 数字 / 布尔 的属性一律写成字符串，枚举型属性需显式指定类型）；改 manifest 时要同步维护。

## 六、安装与使用提示

- 把 `dist/MoRead_Android_1.10.apk` 传到手机（或 `adb install -r`）安装即可；首次启动为空书架，点右下角 **＋** 选文件导入（可多选）。
- 所有书籍、进度、笔记、设置只存在本机应用数据里（IndexedDB，系统清理应用数据会一并清除）；重要数据可在「我的 → 导出备份」保存 JSON，或配置 WebDAV 同步到自有网盘。
- AI 问答、RSS 与 WebDAV 的网络请求由原生 HTTP 代理发出，支持 http/https。
- 测试情况：APK 已通过 `testzip`、`resources.arsc` / 5 档 mipmap 校验、v1 摘要与 v2 签名摘要重算验证（与 Android 规范一致），前端在无头浏览器（390×844@2x 移动视口）完成导入 / 阅读 / 奏折 / 简繁 / WebDAV（内存 mock 服务）/ 字体 / 设置全流程冒烟测试，0 异常；未在真机上做长期稳定性测试。

## 七、文档

- [`docs/PORTING.md`](docs/PORTING.md)：移植架构、原生桥协议、IndexedDB 结构、模块对照表、测试记录与已知限制。