# 墨悦 MoRead · Android Pad 定制版（v1.10）

面向平板（也兼容手机 / 横竖转屏）的「墨悦」Android 定制版，由 [`../MoRead_Android`](../MoRead_Android) 手机版复制后裁剪定制而来。
保留桌面式的宽屏 UI 架构（侧栏导航 + 多列书架）并新增竖屏 / 中等宽度适配；纯 WebView 架构，无 Gradle / Android Studio，`python build.py` 一条命令出包。

- 包名：`com.moread.pad`　版本：`1.10`（versionCode 1）　minSdk 23（Android 6.0）／targetSdk 34（Android 14）
- 应用名：**墨悦 Pad**　成品 APK：`dist/MoRead_Android_Pad_1.10.apk`
- 与手机版（`com.moread.android`）**包名不同**，可同机共存；Pad 版 APK 也可直接装在手机上
- 支持横屏 / 竖屏旋转（manifest 未锁定方向，`configChanges=0xFB0` 由前端重排）

---

## 一、Pad 版与手机版的差异

### 1. 布局与交互

- **保留桌面式宽屏架构**：宽度 ≥ 600px（横屏平板、平板大屏）时显示左侧侧栏导航并居中主内容（`max-width: 1120px`），底部 Tab 变为居中胶囊（宽 `min(720px, 100% - 64px)`）；书架 `auto-fill minmax(148px, 1fr)` 多列（1280px 宽约 6 列）。
- **新增竖屏 / 中等宽度适配**：竖屏平板（如 800×1280）书架回落 4 列、阅读版心居中；窄屏与手机（≤ 600px 或 390px）自动回落为手机版紧凑布局（3 列书架、底部 Tab 全宽）。
- **翻页版心居中**：`.reader-page` 左右内边距取 `max(阅读页边距, (100% - 920px) / 2)`，大屏翻页时正文列不会贴在最左侧；`reader.js` 的 `measurePages()` 改用 `#readerClip.clientWidth` 计算版心宽度，适配居中留白。
- **弹层居中**：样式面板（`.sheet`）宽 600px 居中、对话框 400px、搜索框 50px、按钮 / 分段控件加高便于触控。
- **横竖转屏**：旋转屏幕或切换横竖屏时，列表与阅读（含奏折模式）自动重排并保持进度。

### 2. 设置页

- 设置以**应用内页面**呈现（不再像桌面/手机版那样弹底部 sheet，也**不开悬浮小窗**），分类包括：外观、主题色/背景色、阅读偏好（含翻页/滚动/奏折、原文/简→繁/繁→简）、字体管理、分类管理、AI、RSS、WebDAV 同步、存储、备份、关于等。

### 3. 移除的功能（相对桌面端）

按定制要求移除：**番茄书库、阅读小窗、老板键、系统托盘、窗口置顶、拖拽导入、DPI 缩放、竖排排版（保留奏折模式）、PDF 解析、数据目录迁移（可迁移书籍目录）、系统字体枚举、锁屏密码**。

保留并可用：书架 / 分类 / 搜索 / 排序、EPUB / TXT / Markdown / HTML / FB2 / CBZ 导入、翻页 / 滚动 / **奏折模式**、**繁简转换**、划线 / 笔记 / 书签 / 全书搜索、摘录整理、阅读统计、阅读卡片、RSS、AI 问答、**WebDAV 同步**、备份导出 / 导入、界面主题（新拟态 / 纸质 / 极简 × 日间 / 夜间 / 护眼 / 夜晚护眼）。

### 4. 内置字体（与手机版一致）

| 字体 | key | 文件 |
| --- | --- | --- |
| 思源宋体 SemiBold（默认正文） | `serif` | `app/assets/fonts/source-han-serif-sb.woff2` |
| 仓耳今楷 04 W04 | `canger`（兼容 `kai`） | `app/assets/fonts/canger-jinkai.woff2` |
| 方正小标宋（标题） | `fzxbs` | `app/assets/fonts/fzxbs.woff2` |
| MiSans Regular / Medium（界面字体） | `sans` | `app/assets/fonts/MiSans-Regular.woff2`、`MiSans-Medium.woff2` |

另可在字体管理中导入 ttf / otf / woff / woff2。

---

## 二、目录结构

```text
MoRead_Android_Pad/
├─ app/                       # 前端：直接复制进 APK 的 assets/www
│  ├─ index.html              # 单页骨架 + SVG 图标精灵（boot-sub: MOREAD · ANDROID PAD）
│  ├─ css/app.css             # 全站样式 + 末尾 Pad 自适应块（@media (min-width: 600px)）
│  ├─ assets/                 # logo、启动图标、fonts/（4 款内置字体）
│  └─ js/                     # icons · util · bridge · ui · db · store · zip · text · import · hanzi
│                             # reader · library · notes · excerpts · stats · rss · ai · settings · sync · main
├─ android/                   # 原生外壳
│  ├─ AndroidManifest.xml     # package="com.moread.pad"，label 墨悦 Pad，不锁定方向
│  ├─ moread-release.keystore # 签名密钥（storepass/keypass: moread2026, alias: moread）
│  └─ java/com/moread/pad/MainActivity.java   # package com.moread.pad，UA: MoReadPad/1.10
├─ build.py                   # PKG="com.moread.pad"、APP_NAME="墨悦 Pad"、APK_NAME="MoRead_Android_Pad_1.10.apk"
├─ .tools/                    # 构建期工具（不打进 APK）：r8.jar、platform-34/android.jar
├─ build/                     # 中间产物
├─ dist/MoRead_Android_Pad_1.10.apk
└─ docs/PORTING.md            # 手机版移植文档（Pad 版沿用同一架构）
```

### 关于 `.tools/`

构建期依赖，不会打进 APK：`r8.jar` 用于 D8 把 `.class` 转成 `classes.dex`，`platform-34/android.jar` 是 `javac` 编译 `MainActivity.java` 时的 Android SDK 34 编译期桩库（运行时由设备系统提供）。目的是不安装 Android SDK / Gradle 也能一键构建。

## 三、构建

环境要求：Python 3.10+，JDK 17（`javac` / `java` 在 PATH 中），`pureapk`（`pip install pureapk`）。

```powershell
cd D:\mainly\table\project\Foryereader\MoRead_Android_Pad
python build.py
# ✓ 构建完成：...\dist\MoRead_Android_Pad_1.10.apk
```

构建流程与手机版一致：图标 5 档 mipmap → 手写 `resources.arsc` → `javac` → `r8 D8` → 复制 `app/` → `pureapk.APKBuilder` 打包 + v1/v2 签名对齐。`build.py` 的 `MANIFEST_TYPED_VALUES` 必须与 `android/AndroidManifest.xml` 原文片段一致（如 `windowSoftInputMode "0x10"`、`configChanges "0xFB0"`、`launchMode "2"`）。

## 四、安装与使用提示

- 把 `dist/MoRead_Android_Pad_1.10.apk` 传到平板 / 手机安装（或 `adb install -r`）。首次启动为空书架，点导入按钮选择文件。
- 数据保存在本机应用数据（IndexedDB），可在设置中导出 JSON 备份或使用 WebDAV 同步。
- 测试情况：在无头浏览器中以 1280×800（横屏平板）、800×1280（竖屏平板）、390×844（手机）三种视口验证布局、奏折重排与设置页，0 异常；APK 通过 `testzip`、资源表 / mipmap / 字体清单与 v2 签名摘要重算校验；尚未在真机平板上做长期实测。

## 五、文档

- [`docs/PORTING.md`](docs/PORTING.md)：移植架构、原生桥协议、IndexedDB 结构、模块对照表与已知限制（与手机版同源）。