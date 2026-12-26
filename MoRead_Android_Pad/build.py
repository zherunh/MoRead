#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
墨悦 MoRead · Android 构建脚本
================================
零 Android SDK / Gradle / Studio 依赖：
  1. javac（JDK 17+）编译原生外壳（仅 1 个 Java 文件）
  2. r8.jar 中的 D8 把 class 转成 classes.dex（构建工具放在 .tools/，不入库）
  3. 纯 Python 生成带图标的 resources.arsc 与各密度启动图标
  4. pureapk / pyapk（纯 Python APK 引擎）完成对齐、打包、v1+v2 签名

用法：
    python build.py                # 构建 release APK 到 dist/MoRead_Android_1.17.apk
    python build.py --no-icons     # 跳过图标生成（沿用上次结果）
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import struct
import subprocess
import sys
import time
import zipfile
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ANDROID = ROOT / "android"
APP = ROOT / "app"
BUILD = ROOT / "build"
TOOLS = ROOT / ".tools"
DIST = ROOT / "dist"

PKG = "com.moread.pad"
APP_NAME = "墨悦 Pad"
VERSION_NAME = "1.17-1227"
VERSION_CODE = 2
APK_NAME = f"MoRead_Android_Pad_{VERSION_NAME}.apk"
KEYSTORE = ANDROID / "moread-release.keystore"
KS_PASS = "moread2026"
KS_ALIAS = "moread"

RES_TABLE_TYPE = 0x0002
RES_TABLE_PACKAGE_TYPE = 0x0200
RES_TABLE_TYPE_SPEC_TYPE = 0x0202
RES_TABLE_TYPE_TYPE = 0x0201
RES_STRING_POOL_TYPE = 0x0001
TYPE_STRING = 0x03


# ----------------------------------------------------------------------------
# PNG 工具：纯 Python 解码 / 缩放 / 编码（不依赖 Pillow）
# ----------------------------------------------------------------------------
def _png_paeth(a: int, b: int, c: int) -> int:
    p = a + b - c
    pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
    if pa <= pb and pa <= pc:
        return a
    return b if pb <= pc else c


def png_decode(data: bytes):
    """解码 8bit PNG → (w, h, rgba bytearray)"""
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("not a PNG")
    pos = 8
    idat = bytearray()
    w = h = bit_depth = color_type = interlace = 0
    palette = b""
    trns = b""
    while pos < len(data):
        ln = struct.unpack(">I", data[pos:pos + 4])[0]
        typ = data[pos + 4:pos + 8]
        chunk = data[pos + 8:pos + 8 + ln]
        pos += 12 + ln
        if typ == b"IHDR":
            w, h, bit_depth, color_type, _, _, interlace = struct.unpack(">IIBBBBB", chunk)
        elif typ == b"PLTE":
            palette = chunk
        elif typ == b"tRNS":
            trns = chunk
        elif typ == b"IDAT":
            idat.extend(chunk)
        elif typ == b"IEND":
            break
    if bit_depth != 8 or interlace != 0:
        raise ValueError(f"unsupported PNG bit_depth={bit_depth} interlace={interlace}")
    channels = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}[color_type]
    bpp = channels
    stride = w * channels
    raw = zlib.decompress(bytes(idat))
    out = bytearray(h * stride)
    prev = bytearray(stride)
    p = 0
    for y in range(h):
        f = raw[p]
        p += 1
        line = bytearray(raw[p:p + stride])
        p += stride
        if f == 1:
            for i in range(bpp, stride):
                line[i] = (line[i] + line[i - bpp]) & 255
        elif f == 2:
            for i in range(stride):
                line[i] = (line[i] + prev[i]) & 255
        elif f == 3:
            for i in range(stride):
                a = line[i - bpp] if i >= bpp else 0
                line[i] = (line[i] + ((a + prev[i]) >> 1)) & 255
        elif f == 4:
            for i in range(stride):
                a = line[i - bpp] if i >= bpp else 0
                b = prev[i]
                c = prev[i - bpp] if i >= bpp else 0
                line[i] = (line[i] + _png_paeth(a, b, c)) & 255
        out[y * stride:(y + 1) * stride] = line
        prev = line
    # to RGBA
    rgba = bytearray(w * h * 4)
    if color_type == 6:
        rgba[:] = out
    elif color_type == 2:
        for i in range(w * h):
            rgba[i * 4:i * 4 + 4] = out[i * 3:i * 3 + 3] + b"\xff"
    elif color_type == 0:
        for i in range(w * h):
            v = out[i]
            rgba[i * 4:i * 4 + 4] = bytes((v, v, v, 255))
    elif color_type == 4:
        for i in range(w * h):
            v = out[i * 2]
            a = out[i * 2 + 1]
            rgba[i * 4:i * 4 + 4] = bytes((v, v, v, a))
    elif color_type == 3:
        for i in range(w * h):
            idx = out[i]
            r, g, b = palette[idx * 3:idx * 3 + 3]
            a = trns[idx] if idx < len(trns) else 255
            rgba[i * 4:i * 4 + 4] = bytes((r, g, b, a))
    return w, h, rgba


def png_encode(w: int, h: int, rgba: bytes | bytearray) -> bytes:
    def chunk(typ: bytes, body: bytes) -> bytes:
        return struct.pack(">I", len(body)) + typ + body + struct.pack(">I", zlib.crc32(typ + body) & 0xFFFFFFFF)

    raw = bytearray()
    stride = w * 4
    for y in range(h):
        raw.append(0)
        raw.extend(rgba[y * stride:(y + 1) * stride])
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr)
            + chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b""))


def png_resize_rgba(w: int, h: int, rgba: bytearray, nw: int, nh: int) -> bytearray:
    """区域平均重采样（带 alpha 预乘），缩小质量足够好。"""
    out = bytearray(nw * nh * 4)
    sx = w / nw
    sy = h / nh
    for ny in range(nh):
        y0 = int(ny * sy)
        y1 = max(y0 + 1, int((ny + 1) * sy))
        for nx in range(nw):
            x0 = int(nx * sx)
            x1 = max(x0 + 1, int((nx + 1) * sx))
            r = g = b = a = 0
            cnt = 0
            for y in range(y0, min(y1, h)):
                base = (y * w + x0) * 4
                for x in range(x0, min(x1, w)):
                    i = base + (x - x0) * 4
                    al = rgba[i + 3]
                    r += rgba[i] * al
                    g += rgba[i + 1] * al
                    b += rgba[i + 2] * al
                    a += al
                    cnt += 1
            o = (ny * nw + nx) * 4
            if a > 0:
                out[o] = min(255, r // a)
                out[o + 1] = min(255, g // a)
                out[o + 2] = min(255, b // a)
                out[o + 3] = min(255, a // max(1, cnt))
            else:
                out[o:o + 4] = b"\x00\x00\x00\x00"
    return out


def make_icons() -> dict[str, Path]:
    """从 128px 源图生成各密度启动图标，圆角透明底。"""
    src = APP / "assets" / "icon-128.png"
    out_dir = BUILD / "icons"
    out_dir.mkdir(parents=True, exist_ok=True)
    w, h, rgba = png_decode(src.read_bytes())
    densities = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}
    result = {}
    for dens, size in densities.items():
        if size > w:
            # 先放大再轻微模糊：用双线性插值放大
            big = bytearray(size * size * 4)
            for y in range(size):
                fy = y * h / size
                y0 = int(fy)
                y1 = min(h - 1, y0 + 1)
                wy = fy - y0
                for x in range(size):
                    fx = x * w / size
                    x0 = int(fx)
                    x1 = min(w - 1, x0 + 1)
                    wx = fx - x0
                    for c in range(4):
                        v00 = rgba[(y0 * w + x0) * 4 + c]
                        v10 = rgba[(y0 * w + x1) * 4 + c]
                        v01 = rgba[(y1 * w + x0) * 4 + c]
                        v11 = rgba[(y1 * w + x1) * 4 + c]
                        v = v00 * (1 - wx) * (1 - wy) + v10 * wx * (1 - wy) + v01 * (1 - wx) * wy + v11 * wx * wy
                        big[(y * size + x) * 4 + c] = int(v + 0.5)
            out = big
        else:
            out = png_resize_rgba(w, h, rgba, size, size)
        p = out_dir / f"ic_launcher_{dens}.png"
        p.write_bytes(png_encode(size, size, out))
        result[dens] = p
    return result


# ----------------------------------------------------------------------------
# resources.arsc：字符串 + mipmap/ic_launcher（纯 Python 生成）
# ----------------------------------------------------------------------------
def _build_string_pool(strings, utf8=True):
    from pureapk.resources import _build_string_pool as bsp
    return bsp(strings, utf8=utf8)


def build_arsc(package_name: str, app_label: str, version: str = "1.0.0") -> bytes:
    ver_str = (version.replace(".", "") + "0" * 40)[:40]
    if not all(c in "0123456789abcdef" for c in ver_str):
        ver_str = "1" + "0" * 39
    # 各密度启动图标在 APK 内的真实路径（顺序与 densities 一致：160/240/320/480/640 dpi）
    icon_paths = ["res/mipmap-mdpi/ic_launcher.png", "res/mipmap-hdpi/ic_launcher.png",
                  "res/mipmap-xhdpi/ic_launcher.png", "res/mipmap-xxhdpi/ic_launcher.png",
                  "res/mipmap-xxxhdpi/ic_launcher.png"]
    icon_densities = [160, 240, 320, 480, 640]
    # global string pool：字符串资源值 + 图标文件路径
    global_strings = [app_label, "#E7EAF0", ver_str, "moread"] + icon_paths
    global_pool = _build_string_pool(global_strings, utf8=True)

    type_names = ["string", "mipmap"]
    key_names = ["app_name", "presplash_color", "private_version", "urlScheme", "ic_launcher"]
    type_pool = _build_string_pool(type_names, utf8=True)
    key_pool = _build_string_pool(key_names, utf8=True)

    def type_spec(type_id: int, count: int, flags: list[int] | None = None) -> bytes:
        size = 16 + count * 4
        flags = flags or [0] * count
        return struct.pack("<HHI BBH I", RES_TABLE_TYPE_SPEC_TYPE, 16, size, type_id, 0, 0, count) + struct.pack(
            f"<{count}I", *flags)

    def config_bytes(density: int = 0) -> bytes:
        # ResTable_config：size(4) imsi(4) locale(4) screenType{orientation u8, touchscreen u8, density u16@14}
        b = bytearray(64)
        struct.pack_into("<I", b, 0, 64)
        if density:
            struct.pack_into("<H", b, 14, density)
        return bytes(b)

    def type_chunk(type_id: int, key_ids: list[int], values: list[tuple[int, int]], density: int = 0) -> bytes:
        count = len(key_ids)
        entries_start = 84 + count * 4
        blob = bytearray()
        offsets = []
        for idx, (key_id, (val_type, val_data)) in enumerate(zip(key_ids, values)):
            offsets.append(len(blob))
            blob.extend(struct.pack("<HHI", 8, 0, key_id))
            blob.extend(struct.pack("<HBBI", 8, 0, val_type, val_data))
        chunk_size = entries_start + len(blob)
        config = config_bytes(density)
        hdr = struct.pack("<HHI BBH II", RES_TABLE_TYPE_TYPE, 84, chunk_size, type_id, 0, 0, count, entries_start)
        return hdr + config + struct.pack(f"<{count}I", *offsets) + bytes(blob)

    body = bytearray()
    body.extend(type_pool)
    body.extend(key_pool)
    # type 1: string
    body.extend(type_spec(1, 4))
    body.extend(type_chunk(1, [0, 1, 2, 3], [(TYPE_STRING, 0), (TYPE_STRING, 1), (TYPE_STRING, 2), (TYPE_STRING, 3)]))
    # type 2: mipmap —— 每个密度一个 ResTable_type 配置变体，各自指向真实的 res/mipmap-<density>/ic_launcher.png
    body.extend(type_spec(2, 1, [0x0004]))  # CONFIG_DENSITY
    for i, dens in enumerate(icon_densities):
        body.extend(type_chunk(2, [4], [(TYPE_STRING, 4 + i)], density=dens))

    pkg_header_size = 288
    type_strings_off = pkg_header_size
    key_strings_off = type_strings_off + len(type_pool)
    pkg_total_size = pkg_header_size + len(body)
    pkg_name_bytes = package_name.encode("utf-16le").ljust(256, b"\x00")[:256]
    pkg_hdr = struct.pack(
        "<HHI I 256s II II I",
        RES_TABLE_PACKAGE_TYPE, pkg_header_size, pkg_total_size, 0x7F, pkg_name_bytes,
        type_strings_off, len(type_names), key_strings_off, len(key_names), 0)
    pkg_chunk = pkg_hdr + bytes(body)
    tbl_total = 12 + len(global_pool) + len(pkg_chunk)
    tbl_hdr = struct.pack("<HHII", RES_TABLE_TYPE, 12, tbl_total, 1)
    return tbl_hdr + global_pool + pkg_chunk


# 清单里资源引用 / 枚举 / 位标志属性必须编译成带类型的值（TYPE_REFERENCE / TYPE_INT），
# 否则 Android 端会把它们当成普通字符串忽略：主题失效（出现 ActionBar）、图标丢失、
# 旋转时重建 Activity、软键盘不再 adjustResize。pureapk 的 AXML 编码器不会解析这些写法，
# 所以在编译前统一替换成它支持的数值形式。
MANIFEST_TYPED_VALUES = {
    "@android:style/Theme.Material.Light.NoActionBar": "@0x01030241",  # android.R.style.Theme_Material_Light_NoActionBar
    "@mipmap/ic_launcher": "@0x7f020000",                             # 本包 mipmap/ic_launcher（typeId=2 entry=0）
    'android:launchMode="singleTask"': 'android:launchMode="2"',      # LAUNCH_SINGLE_TASK
    'android:windowSoftInputMode="adjustResize"': 'android:windowSoftInputMode="0x10"',  # SOFT_INPUT_ADJUST_RESIZE
    'android:configChanges="orientation|screenSize|screenLayout|smallestScreenSize|keyboardHidden|keyboard|uiMode"':
        'android:configChanges="0xFB0"',  # orientation|keyboardHidden|keyboard|screenLayout|uiMode|screenSize|smallestScreenSize
}


def compile_manifest() -> bytes:
    """把 android/AndroidManifest.xml 编译为属性类型正确的二进制 AXML。"""
    from pureapk.manifest import AxmlEncoder

    xml = (ANDROID / "AndroidManifest.xml").read_text(encoding="utf-8")
    for k, v in MANIFEST_TYPED_VALUES.items():
        if k not in xml:
            raise SystemExit("AndroidManifest.xml 缺少预期片段：" + k)
        xml = xml.replace(k, v)
    return AxmlEncoder.encode(xml)


# ----------------------------------------------------------------------------
# 构建步骤
# ----------------------------------------------------------------------------
def find_tools() -> tuple[Path, Path]:
    android_jar = None
    r8_jar = TOOLS / "r8.jar"
    for cand in TOOLS.rglob("android.jar"):
        android_jar = cand
        break
    if android_jar is None or not r8_jar.is_file():
        raise SystemExit(
            "缺少构建工具：请确认 .tools/r8.jar 与 .tools/platform-34/**/android.jar 存在。\n"
            "（仅构建机需要，运行 APK 的设备无需任何环境）")
    return android_jar, r8_jar


def run(cmd: list[str], **kw):
    print("$", " ".join(str(c) for c in cmd))
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", **kw)
    if r.stdout.strip():
        print(r.stdout.strip()[:3000])
    if r.returncode != 0:
        print(r.stderr.strip()[:5000], file=sys.stderr)
        raise SystemExit(f"命令失败（退出码 {r.returncode}）")
    return r


def compile_java(android_jar: Path, r8_jar: Path) -> Path:
    classes = BUILD / "classes"
    dex_dir = BUILD / "dex"
    if classes.exists():
        shutil.rmtree(classes)
    if dex_dir.exists():
        shutil.rmtree(dex_dir)
    classes.mkdir(parents=True)
    dex_dir.mkdir(parents=True)
    sources = sorted(str(p) for p in (ANDROID / "java").rglob("*.java"))
    run(["javac", "-encoding", "UTF-8", "-source", "8", "-target", "8", "-Xlint:none",
         "-classpath", str(android_jar), "-d", str(classes)] + sources)
    class_files = [str(p) for p in sorted(classes.rglob("*.class"))]
    run(["java", "-cp", str(r8_jar), "com.android.tools.r8.D8", "--release",
         "--min-api", "23", "--lib", str(android_jar), "--output", str(dex_dir)] + class_files)
    dex = dex_dir / "classes.dex"
    if not dex.is_file():
        raise SystemExit("D8 未生成 classes.dex")
    return dex


def ensure_keystore():
    if KEYSTORE.is_file():
        return
    print("· 生成发布签名密钥 …")
    run(["keytool", "-genkeypair", "-v", "-keystore", str(KEYSTORE), "-storepass", KS_PASS,
         "-keypass", KS_PASS, "-alias", KS_ALIAS, "-keyalg", "RSA", "-keysize", "2048",
         "-validity", "10000", "-dname", "CN=MoRead, OU=Mobile, O=MoRead, L=Fuzhou, C=CN"])


def copy_web_assets() -> Path:
    www = BUILD / "assets" / "www"
    if www.exists():
        shutil.rmtree(www)
    www.parent.mkdir(parents=True, exist_ok=True)
    shutil.copytree(APP, www, ignore=shutil.ignore_patterns("*.map", ".DS_Store", "node_modules"))
    return www


def pack_apk(dex: Path, icons: dict[str, Path], www: Path, arsc: bytes, manifest: bytes, output: Path):
    from pureapk.builder import APKBuilder

    output.parent.mkdir(parents=True, exist_ok=True)
    if output.exists():
        output.unlink()
    builder = APKBuilder(
        str(output),
        auto_axml=True,
        auto_dex=False,
        auto_resources=False,
        sign=True,
        alignment=4,
        so_alignment=16384,
        keystore_path=str(KEYSTORE),
        keystore_password=KS_PASS,
        key_alias=KS_ALIAS,
    )
    builder.add_bytes("AndroidManifest.xml", manifest)  # 已编译的二进制 AXML（非文本，不会再被二次编码）
    builder.add_file(dex, "classes.dex")
    builder.add_bytes("resources.arsc", arsc, compress=False)
    for dens, p in icons.items():
        builder.add_file(p, f"res/mipmap-{dens}/ic_launcher.png")
    for f in sorted(www.rglob("*")):
        if f.is_file():
            rel = f.relative_to(www).as_posix()
            builder.add_file(f, f"assets/www/{rel}")
    builder.build()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--output", default=str(DIST / APK_NAME))
    ap.add_argument("--no-icons", action="store_true")
    args = ap.parse_args()

    t0 = time.time()
    BUILD.mkdir(parents=True, exist_ok=True)
    android_jar, r8_jar = find_tools()
    print("· 生成图标 …")
    icons = make_icons()
    print("· 生成 resources.arsc …")
    arsc = build_arsc(PKG, APP_NAME, VERSION_NAME)
    print("· 编译 AndroidManifest.xml（带类型的属性值）…")
    manifest = compile_manifest()
    print("· 编译原生外壳并转换为 DEX …")
    dex = compile_java(android_jar, r8_jar)
    print(f"  classes.dex: {dex.stat().st_size} bytes")
    print("· 收集 Web 资源 …")
    www = copy_web_assets()
    print("· 生成签名密钥 …")
    ensure_keystore()
    print("· pureapk 打包 / 对齐 / 签名 …")
    out = Path(args.output)
    pack_apk(dex, icons, www, arsc, manifest, out)
    print(f"✓ 构建完成：{out}  ({out.stat().st_size / 1024 / 1024:.2f} MB, {time.time() - t0:.1f}s)")


if __name__ == "__main__":
    main()