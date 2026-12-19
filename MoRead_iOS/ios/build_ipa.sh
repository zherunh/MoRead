#!/usr/bin/env bash
# 墨悦 MoRead · iOS 构建脚本（需在 macOS + Xcode 环境执行，如 GitHub Actions macos-latest）
# 直接调用 swiftc 交叉编译 arm64 真机可执行文件，手工组装 Payload/MoRead.app 并打成未签名（ad-hoc）IPA。
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${1:-$ROOT/build/MoRead_iOS_1.17.ipa}"
BUILD="$ROOT/build/ipa"
PAYLOAD="$BUILD/Payload"
APP="$PAYLOAD/MoRead.app"

rm -rf "$BUILD"
mkdir -p "$APP"

SDK="$(xcrun --sdk iphoneos --show-sdk-path)"
MIN_OS="14.0"

echo "· 编译 Swift 原生外壳 (arm64-apple-ios$MIN_OS) …"
xcrun --sdk iphoneos swiftc \
  -target "arm64-apple-ios$MIN_OS" \
  -sdk "$SDK" \
  -O -whole-module-optimization \
  -framework UIKit -framework WebKit -framework UniformTypeIdentifiers \
  "$ROOT/ios/MoRead/AppDelegate.swift" \
  "$ROOT/ios/MoRead/ViewController.swift" \
  "$ROOT/ios/MoRead/LocalServer.swift" \
  -o "$APP/MoRead"

echo "· 组装 App 包 …"
cp "$ROOT/ios/MoRead/Info.plist" "$APP/Info.plist"
cp "$ROOT/ios/MoRead/Icons/"*.png "$APP/"
cp -R "$ROOT/app" "$APP/www"
# 更新版本号（与工程版本保持一致）
/usr/libexec/PlistBuddy -c "Set :CFBundleShortVersionString 1.17" "$APP/Info.plist" >/dev/null
/usr/libexec/PlistBuddy -c "Set :CFBundleVersion 17" "$APP/Info.plist" >/dev/null

echo "· ad-hoc 签名 …"
codesign --force --sign - --timestamp=none "$APP"

echo "· 打包 IPA …"
mkdir -p "$(dirname "$OUT")"
rm -f "$OUT"
( cd "$BUILD" && zip -qry "$OUT" Payload )
echo "✓ 构建完成：$OUT ($(du -h "$OUT" | cut -f1))"