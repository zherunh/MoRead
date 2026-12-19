# 墨悦 MoRead · iOS HD 版（iPad · v1.17）

iPad 上的「桌面级」版本：Rust 后端与 Windows 桌面版同源（EPUB / TXT / MD / HTML / FB2 / PDF / CBZ 解析、书库、统计、RSS、WebDAV、AI），前端沿用桌面版的界面与交互，通过 **Tauri 2 iOS** 打包为 `com.moread.ioshd`。

## 与 Windows 桌面版的差异（按 iPad 能力裁剪）

| 项目 | 处理方式 |
| --- | --- |
| 独立设置窗口 | iPadOS 仅允许单窗口 → 前端检测移动端后，在主窗口内以覆盖层打开设置（`main.js` 的 `openSettingsWindow` 动态 `import("./settings.js").openSettings`） |
| 阅读小窗 / 系统托盘 / 老板键 / 全局快捷键 | 仅桌面编译（`#[cfg(not(target_os = "ios"))]`），iOS 下为无操作桩函数，入口隐藏 |
| 窗口最小化 / 最大化 / 拖拽 / 全屏 API | iOS 下为桩函数；标题栏与窗口按钮通过 CSS 隐藏，页面适配安全区 |
| 番茄书库（BetterTND） | iOS 下 `btnd_choose_dir` 返回空、设置页隐藏「番茄书库」分页 |
| `rfd` 文件对话框 | `rfd` 不支持 iOS → 仅桌面引入；iOS 使用 `tauri-plugin-dialog` 的 `blocking_pick_files` / `blocking_save_file` 实现选书、选字体、导入 / 导出设置 |
| 数据目录迁移 / 选择下载目录 | iOS 沙盒限制，`choose_folder` / `choose_file` 返回空 |
| 设计最大宽度 / 界面缩放 | `apply_ui_scale` 在 iOS 不调用 `set_zoom`，使用 iPadOS 自身显示缩放 |
| 拖拽导入 | 系统文件选择器导入替代 |
| 命令面板入口 | 保留逻辑，隐藏小窗入口与设置独立窗口相关入口 |

## 目录

```text
MoRead_iOS_HD/
├─ src/                  # 与桌面版同源 Rust 源码，含针对 target_os = "ios" 的条件编译
│  ├─ lib.rs             # 托盘 / 全局快捷键 / 窗口事件仅在桌面注册；iOS 注册 tauri-plugin-dialog
│  ├─ commands.rs        # 窗口 / 小窗 / 设置窗口 / rfd 等命令的 iOS 桩函数与 ios_pick_paths / ios_save_path
│  ├─ formats.rs · fonts.rs · btnd.rs · rss.rs · dav.rs · store.rs · model.rs
│  └─ main.rs
├─ ui/                   # 桌面端界面（含 iOS 适配：index.html 识别移动端、main.js 应用内设置、settings.js 过滤分页、views.css 安全区与隐藏入口）
├─ capabilities/default.json   # 仅 main 窗口，core:default
├─ icons/                # 应用图标（含 AppIcon-1024.png）
├─ Cargo.toml            # [lib] moread_lib（staticlib / cdylib / rlib）；桌面 / iOS 分平台依赖
├─ tauri.conf.json       # productName MoReadHD，identifier com.moread.ioshd，iOS minimumSystemVersion 14.0
└─ build.rs
```

## 构建（macOS + Xcode + Rust）

```bash
rustup target add aarch64-apple-ios
cargo install tauri-cli --version "^2" --locked
cd MoRead_iOS_HD
cargo tauri ios init --ci
xcodebuild -project gen/apple/MoReadHD.xcodeproj -scheme MoReadHD \
  -configuration Release -sdk iphoneos -destination 'generic/platform=iOS' \
  -derivedDataPath build/xcode \
  CODE_SIGN_IDENTITY="" CODE_SIGNING_REQUIRED=NO CODE_SIGNING_ALLOWED=NO build
```

随后对 `build/xcode/Build/Products/Release-iphoneos/MoReadHD.app` 执行 `codesign --force --sign - --timestamp=none`，放入 `Payload/` 压缩即得未签名 IPA。GitHub Actions 的 `ios-hd` 任务自动完成上述全部步骤并产出 `MoRead_iOS_HD_1.17.ipa`。

## 安装

与 iOS 手机版相同：未签名 IPA，使用 AltStore / SideStore / Sideloadly 等自签安装，应用名显示为「墨悦 HD」。