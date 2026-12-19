# 墨悦 MoRead · macOS 桌面版（v1.17）

macOS 桌面版由 Windows 版 `MoRead/` 移植而来，界面、功能与数据格式保持一致，共用同一套 Rust 后端（Tauri 2）与原生 ES Modules 前端。

## 与 Windows 版的差异

- 依赖：`windows-sys` 仅在 Windows 目标引入，macOS 不编译。
- 打开外部程序：`open_datadir` / 外部链接 / 番茄书库下载目录改用 macOS 自带的 `open` 命令。
- 路径：数据目录为 `~/Library/Application Support/com.moread.macos/`；缓存与 WebView 数据位于 `~/Library/Caches/com.moread.macos/temp/`；崩溃日志写入系统临时目录 `com.moread.macos/crash.log`。
- 应用标识：`com.moread.macos`；图标提供 `icons/icon.icns` 与多尺寸 PNG。
- 单实例互斥锁只在 Windows 启用（由 macOS 自身 Dock 机制管理）。
- 系统字体枚举暂未适配（返回空列表），可用内置字体 + 导入字体。
- 阅读小窗在 macOS 上作为独立无边框窗口运行；「始终置顶」等仍可用。
- 老板键 / 全局快捷键通过 `tauri-plugin-global-shortcut` 注册，首次使用需在系统设置中授予辅助功能权限。

## 构建

必须在 macOS 上执行（或在 GitHub Actions 的 `macos-latest` 运行器上自动完成）：

```bash
rustup target add aarch64-apple-darwin x86_64-apple-darwin
cargo install tauri-cli --version "^2" --locked
cd MoRead_MacOS
cargo tauri build --target universal-apple-darwin --bundles app
# 产物：target/universal-apple-darwin/release/bundle/macos/MoRead.app
```

打包 DMG：将 `MoRead.app` 与指向 `/Applications` 的软链接放入同一目录，执行 `hdiutil create -volname "MoRead" -srcfolder <dir> -ov -format UDZO MoRead_1.17_macOS_universal.dmg`；`.app` 建议先执行 `codesign --force --deep --sign - --timestamp=none MoRead.app` 做 ad-hoc 签名。

CI 工作流见仓库根目录 `.github/workflows/build.yml` 的 `macos` 任务。

## 安装说明

- 下载 `MoRead_1.17_macOS_universal.dmg`，把 `MoRead.app` 拖进「应用程序」。
- 未做 Apple 公证，首次打开请右键 → 打开，或执行 `xattr -dr com.apple.quarantine /Applications/MoRead.app`。