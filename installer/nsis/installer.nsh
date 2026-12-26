# ============================================================
#  公共函数：读取注册表检测旧版 MoRead，自动定位安装目录
# ============================================================

; 校验 $0 是否为有效安装目录（存在 MoRead.exe），是则写入 $OldDir
Function CheckOldDir
  ${If} $0 == ""
    Return
  ${EndIf}
  ; 去掉可能存在的引号
  StrCpy $1 $0 1
  ${If} $1 == '"'
    StrCpy $0 $0 "" 1
    StrCpy $1 $0 1 -1
    ${If} $1 == '"'
      StrCpy $0 $0 -1
    ${EndIf}
  ${EndIf}
  ${If} ${FileExists} "$0\${EXE_NAME}"
    StrCpy $OldDir "$0"
  ${EndIf}
FunctionEnd

; 读取当前注册表视图下的候选安装路径
Function ScanOldView
  ${If} $OldDir != ""
    Return
  ${EndIf}
  ; 当前卸载信息
  ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PRODUCT_PATHNAME}" "InstallLocation"
  Call CheckOldDir
  ${If} $OldDir == ""
    ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PRODUCT_PATHNAME}" "UninstallString"
    ${If} $0 != ""
      ${GetParent} "$0" $0
      Call CheckOldDir
    ${EndIf}
  ${EndIf}
  ${If} $OldDir == ""
    ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PRODUCT_PATHNAME}" "DisplayIcon"
    ${If} $0 != ""
      ${GetParent} "$0" $0
      Call CheckOldDir
    ${EndIf}
  ${EndIf}
  ; 自写安装记录
  ${If} $OldDir == ""
    ReadRegStr $0 HKCU "Software\${PRODUCT_PATHNAME}" "InstallPath"
    Call CheckOldDir
  ${EndIf}
  ; App Paths
  ${If} $OldDir == ""
    ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\App Paths\${EXE_NAME}" ""
    Call CheckOldDir
  ${EndIf}
  ; 旧版 Inno Setup 备份目录
  ${If} $OldDir == ""
    ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\MoRead_is1" "InstallLocation"
    Call CheckOldDir
  ${EndIf}
  ; 所有用户安装（HKLM）
  ${If} $OldDir == ""
    ReadRegStr $0 HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PRODUCT_PATHNAME}" "InstallLocation"
    Call CheckOldDir
  ${EndIf}
  ${If} $OldDir == ""
    ReadRegStr $0 HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PRODUCT_PATHNAME}" "UninstallString"
    ${If} $0 != ""
      ${GetParent} "$0" $0
      Call CheckOldDir
    ${EndIf}
  ${EndIf}
  ${If} $OldDir == ""
    ReadRegStr $0 HKLM "Software\${PRODUCT_PATHNAME}" "InstallPath"
    Call CheckOldDir
  ${EndIf}
  ${If} $OldDir == ""
    ReadRegStr $0 HKLM "Software\Microsoft\Windows\CurrentVersion\App Paths\${EXE_NAME}" ""
    Call CheckOldDir
  ${EndIf}
FunctionEnd

Function DetectOldInstall
  StrCpy $OldDir ""
  StrCpy $OldVer ""

  ; 同时扫描 64 位与 32 位注册表视图（兼容之前任何安装器写入的位置）
  SetRegView 64
  Call ScanOldView
  ${If} $OldDir == ""
    SetRegView 32
    Call ScanOldView
  ${EndIf}
  SetRegView 64

  ; 最后兜底：默认安装目录
  ${If} $OldDir == ""
    StrCpy $0 "$LOCALAPPDATA\Programs\MoRead"
    Call CheckOldDir
  ${EndIf}

  ${If} $OldDir != ""
    ReadRegStr $OldVer HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PRODUCT_PATHNAME}" "DisplayVersion"
    ${If} $OldVer == ""
      ReadRegStr $OldVer HKCU "Software\${PRODUCT_PATHNAME}" "Version"
    ${EndIf}
  ${EndIf}
FunctionEnd