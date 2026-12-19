; MoRead 安装脚本（Inno Setup 6 / 7）
; 版本 v1.17：安装包只包含 MoRead.exe 与纯文本说明 INSTALL-NOTICE.txt。
; 清单位置：D:\mainly\table\project\Foryereader\mrd.iss
; 输出位置：..\pickup（即 D:\mainly\table\project\pickup）
#define MyAppName "MoRead"
#define MyAppVersion "1.17"
#define MyAppPublisher "Forye"
#define MyAppExeName "MoRead.exe"

[Setup]
AppId={{91DE270E-635F-42AC-BFE9-D45D40724C72}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} {#MyAppVersion}
AppPublisher={#MyAppPublisher}
VersionInfoVersion=1.17.0.0
VersionInfoProductVersion=1.17.0
VersionInfoDescription=墨悦 MoRead {#MyAppVersion} 安装程序
DefaultDirName={autopf}\{#MyAppName}
DefaultGroupName={#MyAppName}
; 允许用户自行选择安装目录，并保留“上一步/下一步”中的目录选择页。
DisableDirPage=no
UsePreviousAppDir=yes
DirExistsWarning=auto
AllowNoIcons=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
; 默认无需管理员权限；需要写入系统目录时可在启动时选择以管理员身份安装。
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
; Inno 的声明页只支持纯文本（.txt）或 RTF（.rtf），不支持 Markdown，因此这里使用 INSTALL-NOTICE.txt。
LicenseFile=INSTALL-NOTICE.txt
ChangesAssociations=yes
CloseApplications=yes
RestartApplications=no
OutputDir=..\pickup
OutputBaseFilename=MoRead_v1.17_Setup
SetupIconFile=MoRead\icons\icon.ico
UninstallDisplayIcon={app}\{#MyAppExeName}
UninstallDisplayName={#MyAppName}
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern

[Languages]
Name: "chs"; MessagesFile: "compiler:Default.isl"
Name: "english"; MessagesFile: "compiler:Languages\English.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: checkablealone
Name: "fileassoc"; Description: "关联电子书文件（EPUB / TXT / MOBI / AZW3 / FB2）"; GroupDescription: "其他:"; Flags: checkedonce

[Files]
; 只安装 exe 与纯文本说明。用户数据在 {app}\user，缓存在 {app}\temp，不随安装包分发。
Source: "MoRead\{#MyAppExeName}"; DestDir: "{app}"; Flags: ignoreversion
Source: "INSTALL-NOTICE.txt"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"
Name: "{group}\{cm:UninstallProgram,{#MyAppName}}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon

[Registry]
; 可选：把常见电子书后缀关联到 MoRead，安装/卸载都写入/清理 Classes。
Root: HKA; Subkey: "Software\Classes\.epub"; ValueType: string; ValueName: ""; ValueData: "MoRead.epub"; Flags: uninsdeletevalue; Tasks: fileassoc
Root: HKA; Subkey: "Software\Classes\MoRead.epub"; ValueType: string; ValueName: ""; ValueData: "EPUB 电子书"; Flags: uninsdeletekey; Tasks: fileassoc
Root: HKA; Subkey: "Software\Classes\MoRead.epub\DefaultIcon"; ValueType: string; ValueName: ""; ValueData: "{app}\{#MyAppExeName},0"; Tasks: fileassoc
Root: HKA; Subkey: "Software\Classes\MoRead.epub\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\{#MyAppExeName}"" ""%1"""; Tasks: fileassoc

Root: HKA; Subkey: "Software\Classes\.txt"; ValueType: string; ValueName: ""; ValueData: "MoRead.txt"; Flags: uninsdeletevalue; Tasks: fileassoc
Root: HKA; Subkey: "Software\Classes\MoRead.txt"; ValueType: string; ValueName: ""; ValueData: "TXT 文本"; Flags: uninsdeletekey; Tasks: fileassoc
Root: HKA; Subkey: "Software\Classes\MoRead.txt\DefaultIcon"; ValueType: string; ValueName: ""; ValueData: "{app}\{#MyAppExeName},0"; Tasks: fileassoc
Root: HKA; Subkey: "Software\Classes\MoRead.txt\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\{#MyAppExeName}"" ""%1"""; Tasks: fileassoc

Root: HKA; Subkey: "Software\Classes\.mobi"; ValueType: string; ValueName: ""; ValueData: "MoRead.mobi"; Flags: uninsdeletevalue; Tasks: fileassoc
Root: HKA; Subkey: "Software\Classes\MoRead.mobi"; ValueType: string; ValueName: ""; ValueData: "MOBI 电子书"; Flags: uninsdeletekey; Tasks: fileassoc
Root: HKA; Subkey: "Software\Classes\MoRead.mobi\DefaultIcon"; ValueType: string; ValueName: ""; ValueData: "{app}\{#MyAppExeName},0"; Tasks: fileassoc
Root: HKA; Subkey: "Software\Classes\MoRead.mobi\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\{#MyAppExeName}"" ""%1"""; Tasks: fileassoc

Root: HKA; Subkey: "Software\Classes\.azw3"; ValueType: string; ValueName: ""; ValueData: "MoRead.azw3"; Flags: uninsdeletevalue; Tasks: fileassoc
Root: HKA; Subkey: "Software\Classes\MoRead.azw3"; ValueType: string; ValueName: ""; ValueData: "AZW3 电子书"; Flags: uninsdeletekey; Tasks: fileassoc
Root: HKA; Subkey: "Software\Classes\MoRead.azw3\DefaultIcon"; ValueType: string; ValueName: ""; ValueData: "{app}\{#MyAppExeName},0"; Tasks: fileassoc
Root: HKA; Subkey: "Software\Classes\MoRead.azw3\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\{#MyAppExeName}"" ""%1"""; Tasks: fileassoc

Root: HKA; Subkey: "Software\Classes\.fb2"; ValueType: string; ValueName: ""; ValueData: "MoRead.fb2"; Flags: uninsdeletevalue; Tasks: fileassoc
Root: HKA; Subkey: "Software\Classes\MoRead.fb2"; ValueType: string; ValueName: ""; ValueData: "FB2 电子书"; Flags: uninsdeletekey; Tasks: fileassoc
Root: HKA; Subkey: "Software\Classes\MoRead.fb2\DefaultIcon"; ValueType: string; ValueName: ""; ValueData: "{app}\{#MyAppExeName},0"; Tasks: fileassoc
Root: HKA; Subkey: "Software\Classes\MoRead.fb2\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\{#MyAppExeName}"" ""%1"""; Tasks: fileassoc

[UninstallDelete]
; 清理缓存、AI 密钥与旧版遗留（含旧版随包安装的 INSTALL-NOTICE.md）；
; 保留 {app}\user（书库、进度、笔记、设置），由用户自行决定是否删除。
Type: filesandordirs; Name: "{app}\temp"
Type: files; Name: "{app}\INSTALL-NOTICE.md"
Type: files; Name: "{app}\user\ai-config.json"
Type: files; Name: "{app}\user\crash.log"
Type: filesandordirs; Name: "{localappdata}\com.moread.desktop\EBWebView"
Type: filesandordirs; Name: "{userappdata}\com.moread.desktop\cache"
Type: filesandordirs; Name: "{userappdata}\com.moread.desktop\plugin-data"
Type: filesandordirs; Name: "{userappdata}\com.moread.desktop\plugins"
Type: dirifempty; Name: "{localappdata}\com.moread.desktop"
Type: dirifempty; Name: "{app}"

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#MyAppName}}"; Flags: nowait postinstall skipifsilent