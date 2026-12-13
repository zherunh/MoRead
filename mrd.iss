; 由 Inno Setup 脚本向导 生成的脚本.汉化:MonKeyDu
; 有关创建INNO安装脚本文件的详细信息，请参阅相关文档！
; 仅限非商业用途.

#define MyAppName "MoRead"
#define MyAppVersion "v0.17Beta"
#define MyAppPublisher "Forye"
#define MyAppExeName "MoRead.exe"
#define DoubleAmp(Value) StringChange(Value, "&", "&&")
#define EscapeConstArgument(Value) StringChange(StringChange(StringChange(Value, "%", "%25"), ",", "%2c"), "}", "%7d")

[Setup]
; 注意：AppId 的值唯一标识此应用程序。不要在其他应用程序的安装程序中使用相同的 AppId 值.
; （要生成新的 GUID，请在 IDE 内点击 工具 | 生成 GUID）
AppId={{91DE270E-635F-42AC-BFE9-D45D40724C72}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
;AppVerName={cm:NameAndVersion,{#EscapeConstArgument(MyAppName)},{#EscapeConstArgument(MyAppVersion)}}
AppPublisher={#MyAppPublisher}
DefaultDirName={autopf}\{#MyAppName}
UninstallDisplayIcon={app}\{#MyAppExeName}
; "ArchitecturesAllowed=x64compatible" 指定 Setup 只能在 x64 和 Arm 架构的 Windows 11 上运行.
ArchitecturesAllowed=x64compatible
; "ArchitecturesInstallIn64BitMode=x64compatible" 请求在 x64 或 Windows 11on Arm 上以“ 64 位模式”安装.
; 这意味着它应该使用本地的 64 位程序文件目录以及注册表的 64 位视图.
ArchitecturesInstallIn64BitMode=x64compatible
; 取消注释以下行以使用 64 位安装程序.
;SetupArchitecture=x64
DefaultGroupName={#MyAppName}
AllowNoIcons=yes
LicenseFile=D:\mainly\table\project\Foryereader\INSTALL-NOTICE.md
ChangesAssociations=yes
CloseApplications=yes
RestartApplications=no
; 取消注释以下行以在非管理员安装模式下运行（仅为当前用户安装）.
;PrivilegesRequired=lowest
OutputDir=D:\mainly\table\project\pickup
OutputBaseFilename=MoRead_v0.17Beta_Setup
SetupIconFile=D:\mainly\table\project\Foryereader\MoRead\icons\icon.ico
SolidCompression=yes
WizardStyle=modern

[Languages]
Name: "chs"; MessagesFile: "compiler:Default.isl"
Name: "english"; MessagesFile: "compiler:Languages\English.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: checkablealone
Name: "fileassoc"; Description: "关联电子书文件（EPUB / TXT / MOBI / AZW3 / FB2）"; GroupDescription: "其他:"; Flags: checkedonce

[Files]
Source: "D:\mainly\table\project\Foryereader\MoRead\{#MyAppExeName}"; DestDir: "{app}"; Flags: ignoreversion
Source: "D:\mainly\table\project\Foryereader\INSTALL-NOTICE.md"; DestDir: "{app}"; Flags: ignoreversion
; Tauri 的 exe 已内嵌前端资源，只安装可执行文件，避免把 target / 源码 / 临时文件带进安装包。

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"
Name: "{group}\{cm:UninstallProgram,{#MyAppName}}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon

[Registry]
; 可选：把常见电子书后缀关联到 MoRead，安装/卸载都写入/清理系统 Classes。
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
; 只清理运行缓存和旧插件残留，保留 books / library.json / settings.json 等用户书库数据。
Type: filesandordirs; Name: "{localappdata}\com.moread.desktop\EBWebView"
Type: filesandordirs; Name: "{userappdata}\com.moread.desktop\cache"
Type: filesandordirs; Name: "{userappdata}\com.moread.desktop\plugin-data"
Type: filesandordirs; Name: "{userappdata}\com.moread.desktop\plugins"
Type: files; Name: "{userappdata}\com.moread.desktop\ai-config.json"
Type: files; Name: "{userappdata}\com.moread.desktop\crash.log"
Type: dirifempty; Name: "{userappdata}\com.moread.desktop"
Type: dirifempty; Name: "{localappdata}\com.moread.desktop"


[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#DoubleAmp(MyAppName)}}"; Flags: nowait postinstall skipifsilent

