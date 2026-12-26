param(
  [string]$Target = "",
  [string]$FtpHost = "",
  [int]$FtpPort = 0,
  [string]$FtpUser = "",
  [string]$FtpPass = "",
  [string]$FtpDir = ""
)
$ErrorActionPreference = "Stop"
$OutputEncoding = [Text.UTF8Encoding]::new($false)
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch {}
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root
$Utf8 = New-Object Text.UTF8Encoding($false)

# FTP 凭据优先读取本地配置（tools\.ftp.local.json，已加入 .gitignore），也可用参数或环境变量覆盖
$ftpCfg = Join-Path $PSScriptRoot ".ftp.local.json"
if (Test-Path -LiteralPath $ftpCfg) {
  try {
    $cfg = Get-Content -LiteralPath $ftpCfg -Raw -Encoding UTF8 | ConvertFrom-Json
    if (-not $FtpHost -and $cfg.host) { $FtpHost = [string]$cfg.host }
    if (-not $FtpPort -and $cfg.port) { $FtpPort = [int]$cfg.port }
    if (-not $FtpUser -and $cfg.user) { $FtpUser = [string]$cfg.user }
    if (-not $FtpPass -and $cfg.pass) { $FtpPass = [string]$cfg.pass }
    if (-not $FtpDir -and $cfg.dir) { $FtpDir = [string]$cfg.dir }
  } catch { Write-Host "  [warn] 无法读取 tools\.ftp.local.json：$($_.Exception.Message)" -ForegroundColor Yellow }
}
if (-not $FtpHost) { $FtpHost = "ftpupload.net" }
if (-not $FtpPort) { $FtpPort = 21 }
if (-not $FtpUser) { $FtpUser = $env:MOREAD_FTP_USER }
if (-not $FtpPass) { $FtpPass = $env:MOREAD_FTP_PASS }
if (-not $FtpDir) { $FtpDir = "moread.kesug.com/htdocs" }

function Say($m, $c = "White") { Write-Host $m -ForegroundColor $c }

Say "============================================================" "Cyan"
Say "  墨悦 MoRead 一键构建打包脚本（Windows + Android + Web 上传）"
Say "  输出：dist\<版本号>\  （Web 通过 FTP 上传到托管平台）"
Say "============================================================" "Cyan"

# ---------------- 选择要打包的内容 ----------------
$t = $Target
if (-not $t) { $t = $env:MOREAD_TARGET }
if (-not $t) {
  Say "`n请选择要打包的内容：" Cyan
  Say "  1  全部（Windows 便携版 + 安装包 + Android 手机版 + Pad 版）"
  Say "  2  仅 Windows 便携版（MoRead.exe）"
  Say "  3  仅 Windows 安装包（MoRead_Setup.exe，自动内嵌程序）"
  Say "  4  仅 Android 手机版 APK"
  Say "  5  仅 Android Pad 版 APK"
  Say "  6  仅上传 Web 到托管平台（FTP，不构建本地包）"
  Say "  7  全部 + 上传 Web 到托管平台"
  Say "  8  通过 ADB 安装 dist\<版本号>\ 中刚构建好的 APK（需用户确认）"
  $t = (Read-Host "`n请输入序号（直接回车 = 1 全部）").Trim()
  if (-not $t) { $t = "1" }
}
$map = @{ "1"="all"; "all"="all"; "全部"="all"; "2"="win"; "win"="win"; "portable"="win"; "3"="setup"; "setup"="setup"; "4"="android"; "android"="android"; "phone"="android"; "5"="pad"; "pad"="pad"; "6"="web"; "web"="web"; "7"="allweb"; "allweb"="allweb"; "all+web"="allweb"; "8"="adb"; "adb"="adb" }
$key = $t.ToLower()
if (-not $map.ContainsKey($key)) { Say "[错误] 未知的打包选项：$t（可用：1-8 或 all/win/setup/android/pad/web/allweb/adb）" Red; exit 1 }
$mode = $map[$key]
$doWinPortable = ($mode -eq "all" -or $mode -eq "allweb" -or $mode -eq "win")
$doWinSetup    = ($mode -eq "all" -or $mode -eq "allweb" -or $mode -eq "setup" -or $mode -eq "win")
$doWinBuild    = ($doWinPortable -or $doWinSetup)
$doAndroid     = ($mode -eq "all" -or $mode -eq "allweb" -or $mode -eq "android")
$doPad         = ($mode -eq "all" -or $mode -eq "allweb" -or $mode -eq "pad")
$doWeb         = ($mode -eq "web" -or $mode -eq "allweb")
$doAdbOnly     = ($mode -eq "adb")
$modeNames = @{ "all"="全部"; "win"="仅 Windows 便携版"; "setup"="仅 Windows 安装包"; "android"="仅 Android 手机版"; "pad"="仅 Android Pad 版"; "web"="仅上传 Web"; "allweb"="全部 + 上传 Web"; "adb"="通过 ADB 安装 APK" }
Say "`n  已选择：$($modeNames[$mode])" Green

# ---------------- 版本号 ----------------
$Ver = $env:MOREAD_VERSION
if (-not $Ver) { $Ver = (Read-Host "请输入版本号（例如 1.17-1227）").Trim() }
if (-not $Ver) { Say "[错误] 版本号不能为空" Red; exit 1 }
if ($Ver -notmatch '^[0-9A-Za-z][0-9A-Za-z._-]*$') { Say "[错误] 版本号只能包含字母、数字、点、横线和下划线" Red; exit 1 }
$Out = Join-Path $Root "dist\$Ver"
$script:BuiltApks = New-Object System.Collections.ArrayList

function Patch-File($rel, $pattern, $replacement) {
  $p = Join-Path $Root $rel
  if (-not (Test-Path -LiteralPath $p)) { return }
  $t = [IO.File]::ReadAllText($p)
  $t2 = [regex]::Replace($t, $pattern, $replacement)
  if ($t2 -ne $t) { [IO.File]::WriteAllText($p, $t2, $Utf8); Write-Host "  已写入版本号 $rel" -ForegroundColor DarkGray } else { Write-Host "  已是最新 $rel" -ForegroundColor DarkGray }
}
function Remove-Path($rel) {
  $p = Join-Path $Root $rel
  if (Test-Path -LiteralPath $p) { try { Remove-Item -LiteralPath $p -Recurse -Force -ErrorAction SilentlyContinue } catch { Write-Host "  [warn] 无法删除 $rel（可能被占用）" -ForegroundColor Yellow } }
}

# ---------------- 打包垃圾清理（只清临时垃圾，保留可复用构建缓存） ----------------
$script:CleanupRemoved = 0
function Remove-JunkItem($rel) {
  $p = Join-Path $Root $rel
  try { $full = [IO.Path]::GetFullPath($p) } catch { return }
  $rootFull = [IO.Path]::GetFullPath($Root).TrimEnd('\') + '\'
  if (-not $full.StartsWith($rootFull, [StringComparison]::OrdinalIgnoreCase)) { return }
  if (Test-Path -LiteralPath $full) {
    try {
      Remove-Item -LiteralPath $full -Recurse -Force -ErrorAction SilentlyContinue
      if (-not (Test-Path -LiteralPath $full)) { $script:CleanupRemoved++; Write-Host "  已清理 $rel" -ForegroundColor DarkGray }
      else { Write-Host "  [warn] 未能完全清除 $rel（可能被程序占用）" -ForegroundColor Yellow }
    } catch { Write-Host "  [warn] 无法清理 $rel : $($_.Exception.Message)" -ForegroundColor Yellow }
  }
}
function Invoke-BuildCleanup([string]$Stage = "") {
  $before = $script:CleanupRemoved
  # 只清理明确的临时残留；以下构建缓存特意保留，供下次增量构建复用：
  #   MoRead\target、MoRead\gen、MoRead_Android\build、MoRead_Android\dist、
  #   MoRead_Android_Pad\build、MoRead_Android_Pad\dist、各依赖缓存的 __pycache__
  $junk = @(
    "MoRead\user", "MoRead\temp",
    "MoRead_Android\user", "MoRead_Android_Pad\user",
    "dist\user", "dist\temp",
    "installer\obj", "installer\version.txt.bak",
    "__pycache__"
  )
  foreach ($j in $junk) { Remove-JunkItem $j }
  # 仅清理 %TEMP% 中本脚本生成的临时 cmd，避免清掉其他文件
  try {
    Get-ChildItem -LiteralPath $env:TEMP -Filter "moread_winbuild_*.cmd" -File -ErrorAction SilentlyContinue | ForEach-Object {
      try { Remove-Item -LiteralPath $_.FullName -Force -ErrorAction SilentlyContinue; $script:CleanupRemoved++ } catch {}
    }
  } catch {}
  $n = $script:CleanupRemoved - $before
  if ($n -gt 0) { Say "  已清理 $n 项临时垃圾 $Stage" Green } else { Say "  未发现残留临时垃圾 $Stage" Gray }
}

Say "`n[0/6] 同步版本号到各端..." Cyan
$big = ($Ver -split '-')[0]; $code = ($Ver -split '-')[-1]
$verPat = '[0-9]+\.[0-9]+-[0-9]+'
Patch-File "MoRead\src\lib.rs" 'APP_VERSION: &str = "[^"]+"' ('APP_VERSION: &str = "' + $Ver + '"')
Patch-File "MoRead\ui\js\main.js" 'const APP_VERSION = "[^"]+"' ('const APP_VERSION = "' + $Ver + '"')
Patch-File "MoRead\ui\js\main.js" 'VERSION_BIG = "[^"]+"' ('VERSION_BIG = "' + $big + '"')
Patch-File "MoRead\ui\js\main.js" 'VERSION_CODE = "[^"]+"' ('VERSION_CODE = "' + $code + '"')
Patch-File "MoRead\ui\index.html" '版本 [0-9][^<\r\n]*' ('版本 ' + $Ver)
Patch-File "MoRead\ui\js\settings.js" $verPat $Ver
Patch-File "MoRead_Android\build.py" 'VERSION_NAME = "[^"]+"' ('VERSION_NAME = "' + $Ver + '"')
Patch-File "MoRead_Android_Pad\build.py" 'VERSION_NAME = "[^"]+"' ('VERSION_NAME = "' + $Ver + '"')
Patch-File "MoRead_Android\app\js\settings.js" $verPat $Ver
Patch-File "MoRead_Android_Pad\app\js\settings.js" $verPat $Ver
Patch-File "MoRead_Android\app\js\bridge.js" 'version: "[^"]+"' ('version: "' + $Ver + '"')
Patch-File "MoRead_Android_Pad\app\js\bridge.js" 'version: "[^"]+"' ('version: "' + $Ver + '"')
Patch-File "MoRead_Android\app\index.html" 'MOREAD · ANDROID · [^<]*' ('MOREAD · ANDROID · ' + $Ver)
Patch-File "MoRead_Android_Pad\app\index.html" 'MOREAD · ANDROID PAD · [^<]*' ('MOREAD · ANDROID PAD · ' + $Ver)
Patch-File "MoRead_Web\index.html" 'version: "[^"]+"' ('version: "' + $Ver + '"')
Patch-File "MoRead_Web\mobile.html" 'version: "[^"]+"' ('version: "' + $Ver + '"')
Patch-File "MoRead_Web\js\bridge.js" 'version: "[^"]+"' ('version: "' + $Ver + '"')
Patch-File "MoRead_Web\js\settings.js" $verPat $Ver
Patch-File "MoRead_Android\app\js\sync.js" ('MoRead/' + $verPat) ('MoRead/' + $Ver)
Patch-File "MoRead_Android_Pad\app\js\sync.js" ('MoReadPad/' + $verPat) ('MoReadPad/' + $Ver)
[IO.File]::WriteAllText((Join-Path $Root "installer\version.txt"), $Ver, $Utf8)

Say "`n[1/6] 检查并清理残留构建垃圾..." Cyan
Invoke-BuildCleanup "（打包前）"

# ---------------- Windows ----------------
if ($doWinBuild) {
  Say "`n[2/6] 删除项目内本地用户数据（仅项目文件夹内，打包前）..." Cyan
  foreach ($u in "MoRead\user", "MoRead\temp", "MoRead_Android\user", "MoRead_Android_Pad\user") {
    $p = Join-Path $Root $u
    if (Test-Path -LiteralPath $p) { Say "  删除 $u" Gray; Remove-Item -LiteralPath $p -Recurse -Force -ErrorAction SilentlyContinue }
  }
  if (Test-Path -LiteralPath (Join-Path $Root "MoRead\user")) { Say "[错误] 无法清除 MoRead\user（可能正被程序占用，请先退出 MoRead）" Red; exit 1 }
  Say "  本地用户数据已清理。" Green

  Say "`n[3/6] 构建 Windows 单文件版（release）..." Cyan
  $vsCandidates = @(
    "C:\Program Files\Microsoft Visual Studio\2022\Community\Common7\Tools\VsDevCmd.bat",
    "C:\Program Files\Microsoft Visual Studio\2022\Professional\Common7\Tools\VsDevCmd.bat",
    "C:\Program Files\Microsoft Visual Studio\2022\Enterprise\Common7\Tools\VsDevCmd.bat",
    "C:\Program Files\Microsoft Visual Studio\2022\BuildTools\Common7\Tools\VsDevCmd.bat",
    "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\Common7\Tools\VsDevCmd.bat"
  )
  $vs = $vsCandidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
  if (-not $vs) { Say "[错误] 未找到 Visual Studio 2022 VsDevCmd.bat" Red; exit 1 }
  $tauriCandidates = @(
    "C:\Users\forye\AppData\Local\DoubaoWork\User Data\sandbox_runtime\bases\443d029cf52a32ab98529bf54f395ce1\node\tauri.cmd",
    "C:\Users\forye\AppData\Local\DoubaoWork\User Data\sandbox_runtime\bases\443d029cf52a32ab98529bf54f395ce1\node\tauri.exe"
  )
  $tauri = $tauriCandidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
  if (-not $tauri) { $tcmd = Get-Command tauri -ErrorAction SilentlyContinue; if ($tcmd) { $tauri = $tcmd.Source } }
  if (-not $tauri) { Say "[错误] 未找到 Tauri CLI（需要 @tauri-apps/cli）" Red; exit 1 }

  $bat = Join-Path $env:TEMP ("moread_winbuild_" + [guid]::NewGuid().ToString("N") + ".cmd")
  $log = Join-Path $env:TEMP "moread_winbuild.log"
  $batBody = "@echo off`r`ncall `"$vs`" -arch=x64 -host_arch=x64 >nul`r`nif errorlevel 1 exit /b 11`r`nset RUSTUP_TOOLCHAIN=nightly-x86_64-pc-windows-msvc`r`ncd /d `"$Root\MoRead`"`r`ncall `"$tauri`" build --no-bundle > `"$log`" 2>&1`r`nexit /b %ERRORLEVEL%`r`n"
  [IO.File]::WriteAllText($bat, $batBody, [Text.Encoding]::ASCII)
  if (Test-Path -LiteralPath $log) { Remove-Item -LiteralPath $log -Force -ErrorAction SilentlyContinue }
  $proc = $null
  $winExit = 1
  try {
    # 用 Process 直接运行 cmd.exe 并轮询退出状态（避免 Start-Process -Wait 在等待子进程树时卡住）
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = if ($env:ComSpec) { $env:ComSpec } else { "cmd.exe" }
    $psi.Arguments = '/d /c ""' + $bat + '""'
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $psi.WorkingDirectory = $Root
    $proc = [System.Diagnostics.Process]::Start($psi)
    $lastNote = Get-Date
    $lastLine = ""
    while (-not $proc.HasExited) {
      Start-Sleep -Milliseconds 500
      if (((Get-Date) - $lastNote).TotalSeconds -ge 12) {
        try {
          if (Test-Path -LiteralPath $log) {
            $cur = Get-Content -LiteralPath $log -Encoding UTF8 -Tail 1 -ErrorAction SilentlyContinue
            if ($cur -and $cur -ne $lastLine) { Say ("  " + $cur) DarkGray; $lastLine = $cur }
          }
        } catch {}
        $lastNote = Get-Date
      }
    }
    $proc.WaitForExit()
    $winExit = $proc.ExitCode
  } finally {
    if ($proc) { try { $proc.Dispose() } catch {} }
    Remove-Item -LiteralPath $bat -Force -ErrorAction SilentlyContinue
  }
  if (Test-Path -LiteralPath $log) { Get-Content -LiteralPath $log -Encoding UTF8 -Tail 25 | ForEach-Object { Write-Host "  $_" -ForegroundColor DarkGray } }
  if ($winExit -ne 0) { Say "[错误] Windows 构建失败（exit $winExit），日志：$log" Red; exit $winExit }
  $exe = Join-Path $Root "MoRead\target\release\MoRead.exe"
  if (-not (Test-Path -LiteralPath $exe)) { Say "[错误] 未找到构建产物 target\release\MoRead.exe" Red; exit 1 }
  New-Item -ItemType Directory -Force -Path $Out | Out-Null
  if ($doWinPortable) {
    Copy-Item -LiteralPath $exe -Destination (Join-Path $Out "MoRead.exe") -Force
    Say "  已输出 dist\$Ver\MoRead.exe" Green
  }
}

function Resolve-Makensis {
  $cands = @(
    (Join-Path $Root "tools\nsis\makensis.exe"),
    "C:\Program Files (x86)\NSIS\makensis.exe",
    "C:\Program Files\NSIS\makensis.exe"
  )
  foreach ($c in $cands) { if (Test-Path -LiteralPath $c) { return $c } }
  $cmd = Get-Command makensis -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($cmd) { return $cmd.Source }
  $cacheDir = Join-Path $Root "tools\.cache\nsis"
  $found = Get-ChildItem -LiteralPath $cacheDir -Recurse -Filter "makensis.exe" -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($found) { return $found.FullName }
  Say "  未检测到 NSIS，正在下载便携版 NSIS（仅首次，约 2.3 MB）..." Cyan
  try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $zip = Join-Path $Root "tools\.cache\nsis.zip"
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $zip) | Out-Null
    Invoke-WebRequest -Uri "https://github.com/tauri-apps/binary-releases/releases/download/nsis-3/nsis-3.zip" -OutFile $zip -UseBasicParsing -TimeoutSec 120
    New-Item -ItemType Directory -Force -Path $cacheDir | Out-Null
    Expand-Archive -LiteralPath $zip -DestinationPath $cacheDir -Force
    Remove-Item -LiteralPath $zip -Force -ErrorAction SilentlyContinue
    $found = Get-ChildItem -LiteralPath $cacheDir -Recurse -Filter "makensis.exe" -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($found) { return $found.FullName }
  } catch { Say "  [warn] 自动下载 NSIS 失败：$($_.Exception.Message)" Yellow }
  return $null
}

if ($doWinSetup) {
  Say "`n[4/6] 生成 NSIS 安装包（读取注册表自动定位旧版覆盖更新）..." Cyan
  $makensis = Resolve-Makensis
  if (-not $makensis) { Say "[错误] 未找到 NSIS（makensis.exe）。请安装 NSIS 3 后重试" Red; exit 1 }
  Say "  使用 NSIS：$makensis" Gray
  New-Item -ItemType Directory -Force -Path $Out | Out-Null
  $setup = Join-Path $Out "MoRead_v${Ver}_Setup.exe"
  $ico = Join-Path $Root "MoRead\icons\icon.ico"
  $viVer = "1.0.0.0"
  if ($Ver -match '^(\d+)\.(\d+)-(\d+)$') { $viVer = "$($Matches[1]).$($Matches[2]).$($Matches[3]).0" }
  $nsi = Join-Path $Root "installer\nsis\setup.nsi"
  & $makensis /V2 /NOCD /INPUTCHARSET UTF8 "/DAPP_EXE=$exe" "/DVERSION=$Ver" "/DVI_VERSION=$viVer" "/DOUTFILE=$setup" "/DICON=$ico" $nsi
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $setup)) { Say "[错误] NSIS 安装包编译失败（exit $LASTEXITCODE）" Red; exit 1 }
  Say "  已输出 dist\$Ver\MoRead_v${Ver}_Setup.exe" Green
}
if ($doWinBuild) { Invoke-BuildCleanup "（Windows 打包后）" }

# ---------------- Android ----------------
if ($doAndroid -or $doPad) {
  Say "`n[5/6] 打包 Android APK（纯 Python pureapk，不额外安装运行环境）..." Cyan
  $py = (Get-Command python -ErrorAction SilentlyContinue | Select-Object -First 1).Source
  if (-not $py) { $cand = "C:\Users\forye\AppData\Local\DoubaoWork\User Data\sandbox_runtime\bases\443d029cf52a32ab98529bf54f395ce1\python\python.exe"; if (Test-Path -LiteralPath $cand) { $py = $cand } }
  if (-not $py) { Say "[错误] 未找到 Python" Red; exit 1 }
  $jdkBin = "C:\Program Files\Eclipse Adoptium\jdk-17.0.19.10-hotspot\bin"
  if (Test-Path -LiteralPath "$jdkBin\javac.exe") { $env:PATH = "$jdkBin;$env:PATH" }
  if (-not (Get-Command javac -ErrorAction SilentlyContinue)) { Say "[错误] 未找到 javac（JDK 17+）" Red; exit 1 }
  foreach ($d in "MoRead_Android", "MoRead_Android_Pad") {
    if (-not (Test-Path -LiteralPath (Join-Path $Root "$d\.tools\r8.jar")) -or -not (Test-Path -LiteralPath (Join-Path $Root "$d\.tools\android-34\android.jar"))) {
      Say "[错误] 缺少 $d\.tools\r8.jar 或 android-34\android.jar（脚本不会联网安装运行环境）" Red; exit 1
    }
  }
  New-Item -ItemType Directory -Force -Path $Out | Out-Null
  if ($doAndroid) {
    Push-Location (Join-Path $Root "MoRead_Android"); & $py build.py; $e1 = $LASTEXITCODE; Pop-Location
    if ($e1 -ne 0) { Say "[错误] Android 手机版 APK 打包失败" Red; exit 1 }
    Copy-Item -LiteralPath (Join-Path $Root "MoRead_Android\dist\MoRead_Android_$Ver.apk") -Destination (Join-Path $Out "MoRead_Android_$Ver.apk") -Force
    [void]$script:BuiltApks.Add((Join-Path $Out "MoRead_Android_$Ver.apk"))
    Say "  已输出 dist\$Ver\MoRead_Android_$Ver.apk" Green
  }
  if ($doPad) {
    Push-Location (Join-Path $Root "MoRead_Android_Pad"); & $py build.py; $e2 = $LASTEXITCODE; Pop-Location
    if ($e2 -ne 0) { Say "[错误] Android Pad 版 APK 打包失败" Red; exit 1 }
    Copy-Item -LiteralPath (Join-Path $Root "MoRead_Android_Pad\dist\MoRead_Android_Pad_$Ver.apk") -Destination (Join-Path $Out "MoRead_Android_Pad_$Ver.apk") -Force
    [void]$script:BuiltApks.Add((Join-Path $Out "MoRead_Android_Pad_$Ver.apk"))
    Say "  已输出 dist\$Ver\MoRead_Android_Pad_$Ver.apk" Green
  }
  # APK 已经复制到 dist，立即清掉 Android 工程内 build/dist 残留，避免脚本后续中断留下垃圾
  Invoke-BuildCleanup "（Android 打包后）"
}

# ---------------- Web FTP 上传 ----------------
function New-FtpRequest($path, $method) {
  $enc = ($path.TrimStart('/').Split('/') | ForEach-Object { [Uri]::EscapeDataString($_) }) -join '/'
  $uri = "ftp://${FtpHost}:${FtpPort}/$enc"
  $r = [System.Net.FtpWebRequest]::Create($uri)
  $r.Method = $method
  $r.Credentials = New-Object System.Net.NetworkCredential($FtpUser, $FtpPass)
  $r.UseBinary = $true
  $r.UsePassive = $true
  $r.KeepAlive = $false
  $r.Timeout = 30000
  $r.ReadWriteTimeout = 120000
  return $r
}
function Ftp-ListNames($path) {
  try {
    $r = New-FtpRequest $path ([System.Net.WebRequestMethods+Ftp]::ListDirectory)
    $resp = $r.GetResponse()
    $sr = New-Object IO.StreamReader($resp.GetResponseStream())
    $txt = $sr.ReadToEnd(); $sr.Close(); $resp.Close()
    $names = @()
    foreach ($line in ($txt -split "`r?`n")) {
      $l = $line.Trim()
      if (-not $l) { continue }
      # 兼容 UNIX ls 列表与裸文件名列表
      $parts = $l -split '\s+'
      $names += $parts[$parts.Length - 1]
    }
    return $names
  } catch { return @() }
}
function Ftp-EnsureDir($remoteRel) {
  $cur = ""
  foreach ($p in $remoteRel.Trim('/').Split('/')) {
    if (-not $p) { continue }
    $cur = if ($cur) { "$cur/$p" } else { $p }
    try {
      $r = New-FtpRequest $cur ([System.Net.WebRequestMethods+Ftp]::MakeDirectory)
      $resp = $r.GetResponse(); $resp.Close()
    } catch { }
  }
}

if ($doWeb) {
  Say "`n[Web] 上传 Web 版到托管平台（FTP）..." Cyan
  if (-not $FtpUser -or -not $FtpPass) {
    Say "[错误] 未配置 FTP 凭据。请在 tools\.ftp.local.json 中填写 host/port/user/pass/dir，或通过 -FtpUser/-FtpPass 传入。" Red
    exit 1
  }
  $webRoot = Join-Path $Root "MoRead_Web"
  if (-not (Test-Path -LiteralPath (Join-Path $webRoot "index.html"))) { Say "[错误] 未找到 MoRead_Web\index.html" Red; exit 1 }
  Say "  主机：${FtpHost}:${FtpPort}  用户：$FtpUser" Gray
  # 判断远程根目录：优先用户配置的目录；若根目录列表里只有 htdocs 则使用 htdocs
  $base = $FtpDir.Trim('/')
  $rootNames = Ftp-ListNames ""
  if ($rootNames.Count -gt 0) {
    $first = ($base -split '/')[0]
    $hasFirst = $false
    foreach ($n in $rootNames) { if ($n.Trim('/') -ieq $first) { $hasFirst = $true; break } }
    if (-not $hasFirst) {
      $hasHtdocs = $false
      foreach ($n in $rootNames) { if ($n.Trim('/') -ieq "htdocs") { $hasHtdocs = $true; break } }
      if ($hasHtdocs) { $base = "htdocs" }
    }
  }
  Say "  远程目录：/$base" Gray
  Ftp-EnsureDir $base
  $dirReady = @{}
  $uploaded = 0; $skipped = 0; $failed = 0; $bytes = 0
  $files = Get-ChildItem -LiteralPath $webRoot -Recurse -File -Force | Where-Object { $_.FullName -notmatch '\\dist\\' -and $_.Name -notin @(".DS_Store", "Thumbs.db") }
  foreach ($f in $files) {
    $rel = $f.FullName.Substring($webRoot.Length + 1).Replace('\', '/')
    $subDir = ""
    $idx = $rel.LastIndexOf('/')
    if ($idx -gt 0) { $subDir = $rel.Substring(0, $idx) }
    $remoteRel = if ($subDir) { "$base/$subDir/$($f.Name)" } else { "$base/$($f.Name)" }
    $remoteDirRel = if ($subDir) { "$base/$subDir" } else { $base }
    # 同大小且非代码文件则跳过（字体、图片等静态资源省流量）
    $codeExt = @(".html", ".htm", ".js", ".css", ".json", ".txt", ".md")
    $isCode = $codeExt -contains $f.Extension.ToLower()
    if (-not $isCode) {
      try {
        $sr = New-FtpRequest $remoteRel ([System.Net.WebRequestMethods+Ftp]::GetFileSize)
        $resp = $sr.GetResponse(); $len = [long]$resp.ContentLength; $resp.Close()
        if ($len -eq $f.Length) { $skipped++; continue }
      } catch { }
    }
    try {
      if (-not $dirReady.ContainsKey($remoteDirRel)) { Ftp-EnsureDir $remoteDirRel; $dirReady[$remoteDirRel] = $true }
      $r = New-FtpRequest $remoteRel ([System.Net.WebRequestMethods+Ftp]::UploadFile)
      $r.ContentLength = $f.Length
      $fs = [IO.File]::OpenRead($f.FullName)
      try {
        $rs = $r.GetRequestStream()
        $fs.CopyTo($rs)
        $rs.Close()
      } finally { $fs.Close() }
      $resp = $r.GetResponse(); $resp.Close()
      $uploaded++; $bytes += $f.Length
      Write-Host ("  上传 {0}  ({1:N1} KB)" -f $rel, ($f.Length / 1KB)) -ForegroundColor DarkGray
    } catch {
      $failed++
      Write-Host ("  [失败] {0} : {1}" -f $rel, $_.Exception.Message) -ForegroundColor Yellow
    }
  }
  Say ("  上传完成：成功 {0} 个（{1:N1} MB），跳过未变化 {2} 个，失败 {3} 个" -f $uploaded, ($bytes / 1MB), $skipped, $failed) Green
  Say "  访问地址：https://moread.kesug.com/" Cyan
  if ($failed -gt 0) { Say "  [提示] 有文件上传失败，请检查网络或稍后重试（可单独选择 6 仅上传 Web）" Yellow }
}

Say "`n[6/6] 清理打包留下的垃圾文件..." Cyan
Invoke-BuildCleanup "（打包完成后）"

Say "`n============================================================" "Cyan"
Say "  完成！模式：$($modeNames[$mode])" Green
if (Test-Path -LiteralPath $Out) {
  Say "  输出目录：dist\$Ver\"
  Get-ChildItem -LiteralPath $Out | ForEach-Object { Say ("  {0}  {1:N2} MB" -f $_.Name, ($_.Length / 1MB)) }
}
if ($doWeb) { Say "  Web 已上传到托管平台：https://moread.kesug.com/" Green }
Say "============================================================" "Cyan"

# ---------------- ADB 一键安装（需用户确认） ----------------
function Find-Adb {
  $cmd = Get-Command adb -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($cmd) { return $cmd.Source }
  $cands = @()
  if ($env:ANDROID_HOME) { $cands += (Join-Path $env:ANDROID_HOME "platform-tools\adb.exe") }
  if ($env:ANDROID_SDK_ROOT) { $cands += (Join-Path $env:ANDROID_SDK_ROOT "platform-tools\adb.exe") }
  $cands += @(
    "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe",
    "D:\apps\platform-tools\adb.exe",
    "D:\apps\Android\platform-tools\adb.exe",
    "D:\Android\Sdk\platform-tools\adb.exe",
    "D:\platform-tools\adb.exe",
    "C:\platform-tools\adb.exe",
    (Join-Path $Root "tools\platform-tools\adb.exe"),
    (Join-Path $Root "tools\adb\adb.exe")
  )
  foreach ($c in $cands) { if ($c -and (Test-Path -LiteralPath $c)) { return $c } }
  return $null
}
function Invoke-AdbInstall([string[]]$Apks) {
  $list = @($Apks | Where-Object { $_ -and (Test-Path -LiteralPath $_) })
  if ($list.Count -eq 0) { Say "  [提示] 没有找到可安装的 APK 文件。" Yellow; return $false }
  $adb = Find-Adb
  if (-not $adb) {
    Say "  [错误] 未找到 adb.exe。请安装 Android platform-tools 并加入 PATH，或放到 tools\platform-tools\adb.exe。" Red
    return $false
  }
  Say "  使用 adb：$adb" Gray
  try { & $adb start-server 2>&1 | Out-Null } catch {}
  $devOut = (& $adb devices 2>&1 | Out-String)
  $serials = @()
  foreach ($line in ($devOut -split "`r?`n")) {
    if ($line -match '^(\S+)\s+device(\s|$)') { $serials += $Matches[1] }
  }
  if ($serials.Count -eq 0) {
    Say "  [提示] 未检测到已授权的 Android 设备。请用数据线连接手机、开启 USB 调试并在手机上允许调试后重试。" Yellow
    if ($devOut -match 'unauthorized') { Say "  检测到未授权设备：请在手机弹窗中点击「允许 USB 调试」。" Yellow }
    return $false
  }
  $serial = $serials[0]
  if ($serials.Count -gt 1) { Say ("  检测到 {0} 台设备，使用第一台：{1}" -f $serials.Count, $serial) Yellow }
  $ok = 0; $fail = 0
  foreach ($apk in $list) {
    Say ("  正在安装 {0} ..." -f (Split-Path -Leaf $apk)) Cyan
    $out = (& $adb -s $serial install -r $apk 2>&1 | Out-String)
    if ($LASTEXITCODE -eq 0 -and $out -match 'Success') {
      Say ("  安装成功：{0}" -f (Split-Path -Leaf $apk)) Green; $ok++
    } else {
      Say ("  安装失败：{0}`n  {1}" -f (Split-Path -Leaf $apk), ($out.Trim() -replace "`r?`n", "`n  ")) Red; $fail++
    }
  }
  Say ("  ADB 安装完成：成功 {0} 个，失败 {1} 个" -f $ok, $fail) $(if ($fail -eq 0) { "Green" } else { "Yellow" })
  return ($fail -eq 0 -and $ok -gt 0)
}

if ($doAdbOnly) {
  Say "`n[ADB] 安装 dist\$Ver\ 中刚构建好的 APK..." Cyan
  $apks = @()
  if (Test-Path -LiteralPath $Out) {
    $apks = @(Get-ChildItem -LiteralPath $Out -Filter "MoRead_Android*.apk" -File | Sort-Object Name | ForEach-Object { $_.FullName })
  }
  if ($apks.Count -eq 0) {
    Say "  [错误] dist\$Ver 下没有找到 APK，请先构建 Android 版本（选项 4 / 5 / 1）。" Red
    exit 1
  }
  $apks | ForEach-Object { Say ("  · {0}" -f (Split-Path -Leaf $_)) }
  $ans = (Read-Host "`n确认通过 ADB 安装以上 APK 吗？(y/N)").Trim().ToLower()
  if ($ans -in @("y", "yes", "是")) {
    [void](Invoke-AdbInstall $apks)
  } else {
    Say "  已取消 ADB 安装。" Gray
  }
} elseif ($script:BuiltApks.Count -gt 0) {
  $ans = (Read-Host "`n是否通过 ADB 一键安装刚构建好的 APK？(y/N)").Trim().ToLower()
  if ($ans -in @("y", "yes", "是")) {
    [void](Invoke-AdbInstall @($script:BuiltApks))
  } else {
    Say "  已跳过 ADB 安装。" Gray
  }
}
exit 0