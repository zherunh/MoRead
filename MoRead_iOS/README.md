# 墨悦 MoRead · iOS 手机版（v1.17）

iOS 手机版直接移植 Android 手机版 `MoRead_Android/app` 的全部前端（同一套 HTML / CSS / JS），外层换成纯 Swift 原生壳（WKWebView），不依赖 CocoaPods / SwiftPM 第三方库，也不需要 `.xcodeproj`，一条脚本即可在 macOS（或 GitHub Actions `macos-latest`）上生成真机可用的未签名 IPA。

## 目录

```text
MoRead_iOS/
├─ app/                         # 前端（与 Android 手机版同源）
│  ├─ index.html · css/ · assets/ · js/
├─ ios/
│  ├─ MoRead/
│  │  ├─ AppDelegate.swift      # 程序入口，创建 UIWindow + ViewController
│  │  ├─ ViewController.swift   # WKWebView、AndroidBridge 兼容层、URLSession 网络代理、文件选择、分享、触感等
│  │  ├─ LocalServer.swift      # 127.0.0.1 本地 HTTP 静态文件服务（保证 IndexedDB/localStorage 可用）
│  │  ├─ Info.plist             # 包名 com.moread.ios，最低 iOS 14.0，版本 1.17，图标清单
│  │  └─ Icons/                 # 经典 App 图标 PNG 集（20~1024）
│  └─ build_ipa.sh              # 一键构建未签名 IPA
├─ icons/AppIcon-1024.png       # 图标源文件（无 alpha）
└─ build/                       # 构建输出（已 gitignore）
```

## 前端相对 Android 版的改动

- `js/bridge.js`：版本号 1.17；新增 `MR.bridge.pickNative(accept, multiple)`——若原生壳注入了 `window.__iosPickNative`，通过系统文档选择器选择文件并把内容还原为真实 `File` 对象；否则回退到 DOM `<input type=file>`。
- `js/library.js`、`js/reader.js`、`js/settings.js`：导入书籍、导入字体、恢复备份改用 `MR.bridge.pickNative`。
- `index.html`：标题副文案改为 `MOREAD · iOS`，加入 Apple Web App meta。
- 其余业务逻辑（阅读、书库、RSS、AI、WebDAV、统计等）与 Android 手机版完全一致，仅做版本号升级。

## 原生壳协议（`window.AndroidBridge`）

Swift 在文档开始前注入 `window.AndroidBridge` 兼容对象，所有调用经 `WKScriptMessageHandler("moread")` 进入 `ViewController.userContentController(_:didReceive:)`：

| 方法 | 原生实现 |
| --- | --- |
| `getVersion()` | 返回 `"1.17"` |
| `httpRequest(id, url, method, headersJson, body)` | `URLSession`（ephemeral），保留任意 HTTP 方法（含 WebDAV 的 MKCOL / PROPFIND 等）、自定义头、`X-MoRead-Req-B64` / `X-MoRead-Res-B64` 二进制协商；完成后回调 `window.__bridgeResolve(id, json)` |
| `setSystemBars(bg, fg, darkIcons, ...)` | 设置 WebView / 根视图背景色、状态栏深色图标、`overrideUserInterfaceStyle` |
| `setFullscreen(on)` | 隐藏 / 显示状态栏与 Home Indicator |
| `keepScreenOn(on)` | `UIApplication.shared.isIdleTimerDisabled` |
| `haptic()` | `UIImpactFeedbackGenerator(style: .light)` |
| `shareText(text, title)` | `UIActivityViewController` 系统分享面板 |
| `openExternal(url)` | `UIApplication.shared.open` 打开 http/https |
| `toast(msg)` | 原生半透明提示气泡 |
| `pickFiles`（内部） | `UIDocumentPickerViewController`（`asCopy`），读取为 base64 回传，JS 侧还原为 `File` 对象 |
| `setSystemBars` / 生命周期 | 退到后台触发 `window.__androidPause()`，回到前台触发 `window.__androidResume()` |

## 资源加载方式

iOS 的 WKWebView 在 `file://` 或自定义 scheme 下无法稳定使用 IndexedDB。这里在原生侧用 BSD socket 启动一个只绑定 `127.0.0.1` 随机端口的极简 HTTP 服务（`LocalServer.swift`），从 App 内置的 `www/` 目录静态提供 `app/` 下的全部文件，再让 WKWebView 加载 `http://127.0.0.1:<port>/index.html`。因此页面的 origin 是标准的 http 源，`localStorage` 与 IndexedDB 正常工作，外部网络请求仍走原生 `httpRequest` 代理（不受混合内容限制）。

## 构建

```bash
bash MoRead_iOS/ios/build_ipa.sh                # 默认输出 MoRead_iOS/build/MoRead_iOS_1.17.ipa
bash MoRead_iOS/ios/build_ipa.sh /path/out.ipa  # 指定输出路径
```

脚本步骤：`xcrun --sdk iphoneos swiftc`（`-target arm64-apple-ios14.0 -O`）编译三个 Swift 文件 → 组装 `Payload/MoRead.app`（Info.plist + 图标 + `www/`）→ `codesign --force --sign -`（ad-hoc）→ `zip` 成 IPA。

## 安装

IPA 未签名，需要 AltStore、SideStore、Sideloadly 等工具使用个人 Apple ID 重签后安装。免费账号签名 7 天过期，到期用同一工具刷新即可（不要卸载，否则本地书库与进度会被清除）；重要数据请定期用应用内「备份」或 WebDAV 同步。