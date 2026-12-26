# ============================================================
#  墨悦 MoRead · Windows 安装包（NSIS）
#  结构参考：zhaobangyu/NSIS（setup.nsi + app.nsh + 公共函数拆分）
#  构建：makensis /DVERSION=1.17-1227 /DVI_VERSION=1.17.1227.0 ...
# ============================================================
Unicode True

!ifndef VERSION
  !define VERSION "1.17-1227"
!endif
!ifndef VI_VERSION
  !define VI_VERSION "1.17.1227.0"
!endif
!ifndef APP_EXE
  !define APP_EXE "..\..\dist\${VERSION}\MoRead.exe"
!endif
!ifndef OUTFILE
  !define OUTFILE "..\..\dist\${VERSION}\MoRead_v${VERSION}_Setup.exe"
!endif
!ifndef ICON
  !define ICON "..\..\MoRead\icons\icon.ico"
!endif

# ==================== 产品信息 ====================
!define PRODUCT_NAME        "墨悦 MoRead"
!define PRODUCT_PATHNAME    "MoRead"
!define EXE_NAME            "MoRead.exe"
!define PRODUCT_VERSION     "${VERSION}"
!define PRODUCT_PUBLISHER   "Forye"
!define PRODUCT_LEGAL       "Forye · Apache-2.0"
!define PRODUCT_DESC        "本地优先的电子书阅读器"
!define HOME_URL            "https://github.com/zherunh/MoRead"

!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "FileFunc.nsh"
!include "WinVer.nsh"

Name "${PRODUCT_NAME}"
BrandingText "${PRODUCT_NAME} · ${PRODUCT_DESC}"
OutFile "${OUTFILE}"
InstallDir "$LOCALAPPDATA\Programs\MoRead"
InstallDirRegKey HKCU "Software\MoRead" "InstallPath"
RequestExecutionLevel user
Icon "${ICON}"
UninstallIcon "${ICON}"
ShowInstDetails hide
ShowUninstDetails hide
AutoCloseWindow false
XPStyle on

VIProductVersion "${VI_VERSION}"
VIAddVersionKey /LANG=2052 "ProductName"      "${PRODUCT_NAME}"
VIAddVersionKey /LANG=2052 "ProductVersion"   "${PRODUCT_VERSION}"
VIAddVersionKey /LANG=2052 "FileVersion"      "${PRODUCT_VERSION}"
VIAddVersionKey /LANG=2052 "FileDescription"  "${PRODUCT_NAME} 安装程序"
VIAddVersionKey /LANG=2052 "CompanyName"      "${PRODUCT_PUBLISHER}"
VIAddVersionKey /LANG=2052 "LegalCopyright"   "${PRODUCT_LEGAL}"
VIAddVersionKey /LANG=2052 "OriginalFilename" "MoRead_v${PRODUCT_VERSION}_Setup.exe"

# ==================== 安装界面（简洁现代） ====================
!define MUI_ABORTWARNING
!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"

!define MUI_WELCOMEPAGE_TITLE "欢迎安装 ${PRODUCT_NAME}"
!define MUI_WELCOMEPAGE_TEXT "墨悦 MoRead 是一款本地优先的电子书阅读器。$\r$\n$\r$\n点击「下一步」选择安装位置。如果电脑上已安装过旧版本，安装程序会自动读取注册表定位原安装目录并覆盖更新，书架、阅读进度与设置都会保留。"

!insertmacro MUI_PAGE_WELCOME

!define MUI_DIRECTORYPAGE_TEXT_TOP "选择安装位置。检测到旧版本时会自动填入原安装目录，直接点击「安装」即可覆盖更新，无需手动查找路径。"
!define MUI_DIRECTORYPAGE_TEXT_DESTINATION "安装到："
!insertmacro MUI_PAGE_DIRECTORY

!insertmacro MUI_PAGE_INSTFILES

!define MUI_FINISHPAGE_TITLE "${PRODUCT_NAME} 安装完成"
!define MUI_FINISHPAGE_TEXT "${PRODUCT_NAME} ${PRODUCT_VERSION} 已安装到：$\r$\n$INSTDIR$\r$\n$\r$\n点击「完成」开始阅读。"
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE_NAME}"
!define MUI_FINISHPAGE_RUN_TEXT "安装完成后启动 ${PRODUCT_NAME}"
!insertmacro MUI_PAGE_FINISH

# ==================== 卸载界面 ====================
!define MUI_UNCONFIRMPAGE_TEXT_TOP "将卸载 ${PRODUCT_NAME}。卸载前会询问是否保留书架、阅读进度与设置等个人数据。"
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_UNPAGE_FINISH

!insertmacro MUI_LANGUAGE "SimpChinese"

Var OldDir
Var OldVer
Var KeepData

!include "${__FILEDIR__}\installer.nsh"

Function .onInit
  SetRegView 64
  Call DetectOldInstall
  SetRegView default
  ${If} $OldDir != ""
    StrCpy $INSTDIR "$OldDir"
  ${EndIf}
FunctionEnd

Function un.onInit
  StrCpy $KeepData "1"
  IfSilent unInitDone
  MessageBox MB_YESNO|MB_ICONQUESTION "是否保留书架、阅读进度、设置等个人数据？$\r$\n$\r$\n选择「是」：保留 $INSTDIR\user 文件夹，仅卸载程序；$\r$\n选择「否」：连个人数据一起彻底删除。" IDYES unInitDone IDNO unDropData
  StrCpy $KeepData "0"
  unInitDone:
  unDropData:
FunctionEnd

Section "Install"
  !include "${__FILEDIR__}\app.nsh"
SectionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /F /IM ${EXE_NAME}'
  Delete "$INSTDIR\${EXE_NAME}"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  Delete "$DESKTOP\${PRODUCT_NAME}.lnk"
  Delete "$SMPROGRAMS\${PRODUCT_NAME}.lnk"
  SetRegView 64
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PRODUCT_PATHNAME}"
  DeleteRegKey HKCU "Software\${PRODUCT_PATHNAME}"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\App Paths\${EXE_NAME}"
  SetRegView 32
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PRODUCT_PATHNAME}"
  DeleteRegKey HKCU "Software\${PRODUCT_PATHNAME}"
  SetRegView default
  ${If} $KeepData != "1"
    RMDir /r "$INSTDIR"
  ${EndIf}
SectionEnd