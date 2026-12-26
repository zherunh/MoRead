# ============================================================
#  安装内容（由 setup.nsi 的 Install Section 引入）
# ============================================================

; 覆盖更新前结束正在运行的旧程序
nsExec::Exec 'taskkill /F /IM ${EXE_NAME}'

SetOutPath "$INSTDIR"
File "${APP_EXE}"
WriteUninstaller "$INSTDIR\Uninstall.exe"

; 快捷方式
CreateDirectory "$SMPROGRAMS"
CreateShortCut "$SMPROGRAMS\${PRODUCT_NAME}.lnk" "$INSTDIR\${EXE_NAME}" "" "$INSTDIR\${EXE_NAME}" 0
CreateShortCut "$DESKTOP\${PRODUCT_NAME}.lnk" "$INSTDIR\${EXE_NAME}" "" "$INSTDIR\${EXE_NAME}" 0

; 注册表：卸载信息、覆盖安装定位、App Paths
SetRegView 64
WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PRODUCT_PATHNAME}" "DisplayName" "${PRODUCT_NAME}"
WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PRODUCT_PATHNAME}" "DisplayVersion" "${VERSION}"
WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PRODUCT_PATHNAME}" "Publisher" "${PRODUCT_PUBLISHER}"
WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PRODUCT_PATHNAME}" "URLInfoAbout" "${HOME_URL}"
WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PRODUCT_PATHNAME}" "InstallLocation" "$INSTDIR"
WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PRODUCT_PATHNAME}" "DisplayIcon" "$INSTDIR\${EXE_NAME}"
WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PRODUCT_PATHNAME}" "UninstallString" "$\"$INSTDIR\Uninstall.exe$\""
WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PRODUCT_PATHNAME}" "QuietUninstallString" "$\"$INSTDIR\Uninstall.exe$\" /S"
WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PRODUCT_PATHNAME}" "NoModify" 1
WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PRODUCT_PATHNAME}" "NoRepair" 1
WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PRODUCT_PATHNAME}" "EstimatedSize" 20480

WriteRegStr HKCU "Software\${PRODUCT_PATHNAME}" "InstallPath" "$INSTDIR"
WriteRegStr HKCU "Software\${PRODUCT_PATHNAME}" "Version" "${VERSION}"

WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\App Paths\${EXE_NAME}" "" "$INSTDIR\${EXE_NAME}"
WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\App Paths\${EXE_NAME}" "Path" "$INSTDIR"
SetRegView default