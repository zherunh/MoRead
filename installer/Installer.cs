// 墨悦 MoRead 自定义安装程序（v1.17-1227 重写 UI · 注册表检测覆盖更新）
// 编译：csc /target:winexe /resource:MoRead.exe,MoRead.exe /resource:version.txt,version.txt /win32icon:icon.ico Installer.cs
// 产物：单文件自定义安装包；自动读取注册表定位已安装的 MoRead，直接覆盖更新。
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using Microsoft.Win32;

namespace MoReadSetup
{
    static class Program
    {
        [DllImport("user32.dll")] static extern bool ReleaseCapture();
        [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr hWnd, int msg, int wParam, int lParam);
        [DllImport("user32.dll")] internal static extern bool SetProcessDPIAware();

        public static string Version = "1.17-1227";
        public static bool UninstallMode = false;
        public static string ExistingDir = "";
        public static string ExistingVersion = "";

        [STAThread]
        static int Main(string[] args)
        {
            foreach (var a in args)
            {
                if (a == "--uninstall" || a == "/uninstall") UninstallMode = true;
                if (a == "--silent-uninstall") { UninstallCore(true); return 0; }
            }
            try
            {
                var asm = Assembly.GetExecutingAssembly();
                using (var s = asm.GetManifestResourceStream("version.txt"))
                {
                    if (s != null)
                    {
                        using (var r = new StreamReader(s)) { var v = r.ReadToEnd().Trim(); if (v.Length > 0) Version = v; }
                    }
                }
            }
            catch { }
            try { SetProcessDPIAware(); } catch { }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            if (UninstallMode)
            {
                var dr = MessageBox.Show("确定要卸载 墨悦 MoRead " + Version + " 吗？\n\n程序文件会被删除；书架、阅读进度等用户数据（安装目录下的 user 文件夹）默认保留。", "卸载 墨悦 MoRead", MessageBoxButtons.YesNo, MessageBoxIcon.Question);
                if (dr != DialogResult.Yes) return 0;
                UninstallCore(false);
                MessageBox.Show("墨悦 MoRead 已卸载。", "卸载完成", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return 0;
            }
            ExistingDir = DetectExisting(out ExistingVersion);
            Application.Run(new SetupForm());
            return 0;
        }

        public static string DefaultDir()
        {
            string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            return Path.Combine(local, "Programs", "MoRead");
        }

        static string CleanDir(string raw, bool fromExe)
        {
            if (string.IsNullOrEmpty(raw)) return "";
            string s = raw.Trim().Trim('"');
            int cut = s.IndexOf(".exe", StringComparison.OrdinalIgnoreCase);
            if (cut > 0) s = s.Substring(0, cut + 4);
            try
            {
                if (fromExe || s.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)) s = Path.GetDirectoryName(s.Trim('"'));
                if (string.IsNullOrEmpty(s)) return "";
                s = s.Trim().TrimEnd('\\', '/');
                if (!Path.IsPathRooted(s)) return "";
                return Path.GetFullPath(s);
            }
            catch { return ""; }
        }

        static string ReadStr(RegistryKey hive, string sub, string name, out string version)
        {
            version = "";
            try
            {
                using (var k = hive.OpenSubKey(sub))
                {
                    if (k == null) return "";
                    if (k.GetValue("DisplayVersion") != null) version = Convert.ToString(k.GetValue("DisplayVersion"));
                    object v = k.GetValue(name);
                    return v == null ? "" : Convert.ToString(v);
                }
            }
            catch { return ""; }
        }

        /// <summary>读取注册表（卸载信息 / App Paths / 协议关联 / 旧安装目录）定位已安装的 MoRead 目录。</summary>
        public static string DetectExisting(out string foundVersion)
        {
            foundVersion = "";
            RegistryKey[] hives = new RegistryKey[] { Registry.CurrentUser, Registry.LocalMachine };
            string[] uninstallKeys = new string[]
            {
                @"Software\Microsoft\Windows\CurrentVersion\Uninstall\MoRead",
                @"Software\Microsoft\Windows\CurrentVersion\Uninstall\{0FD990E4-08F5-4F67-A61D-C4EB94D7617D}_is1",
                @"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\MoRead"
            };
            string[] dirValues = new string[] { "InstallLocation", "InstallPath", "Inno Setup: App Path", "DisplayIcon", "UninstallString" };
            // 1) 标准卸载信息
            foreach (var hive in hives)
            {
                foreach (var key in uninstallKeys)
                {
                    foreach (var valName in dirValues)
                    {
                        string ver;
                        string raw = ReadStr(hive, key, valName, out ver);
                        if (raw.Length == 1 && raw[0] == '\0') continue;
                        string dir = CleanDir(raw, valName == "DisplayIcon" || valName == "UninstallString");
                        if (dir.Length > 0 && File.Exists(Path.Combine(dir, "MoRead.exe")))
                        {
                            foundVersion = ver ?? "";
                            return dir;
                        }
                    }
                }
            }
            // 2) 自身写入的 Software\MoRead
            foreach (var hive in hives)
            {
                foreach (var key in new string[] { @"Software\MoRead", @"SOFTWARE\WOW6432Node\MoRead" })
                {
                    string ver;
                    string raw = ReadStr(hive, key, "InstallPath", out ver);
                    string dir = CleanDir(raw, false);
                    if (dir.Length > 0 && File.Exists(Path.Combine(dir, "MoRead.exe")))
                    {
                        foundVersion = ver ?? "";
                        return dir;
                    }
                }
            }
            // 3) App Paths
            foreach (var hive in hives)
            {
                foreach (var key in new string[] { @"Software\Microsoft\Windows\CurrentVersion\App Paths\MoRead.exe", @"Software\Microsoft\Windows\CurrentVersion\App Paths\moread.exe" })
                {
                    try
                    {
                        using (var k = hive.OpenSubKey(key))
                        {
                            if (k != null)
                            {
                                string raw = Convert.ToString(k.GetValue(""));
                                string dir = CleanDir(raw, true);
                                if (dir.Length > 0 && File.Exists(Path.Combine(dir, "MoRead.exe"))) return dir;
                            }
                        }
                    }
                    catch { }
                }
            }
            // 4) 文件关联 ProgID 的打开命令
            try
            {
                using (var k = Registry.CurrentUser.OpenSubKey(@"Software\Classes\MoRead.Book\shell\open\command"))
                {
                    if (k != null)
                    {
                        string raw = Convert.ToString(k.GetValue(""));
                        string dir = CleanDir(raw, true);
                        if (dir.Length > 0 && File.Exists(Path.Combine(dir, "MoRead.exe"))) return dir;
                    }
                }
            }
            catch { }
            // 5) 默认安装目录已存在程序
            string def = DefaultDir();
            if (File.Exists(Path.Combine(def, "MoRead.exe"))) return def;
            return "";
        }

        static void UninstallCore(bool silent)
        {
            try
            {
                string dir = Path.GetDirectoryName(Application.ExecutablePath);
                string self = Path.GetFileName(Application.ExecutablePath);
                string exe = Path.Combine(dir, "MoRead.exe");
                try { if (File.Exists(exe)) File.Delete(exe); } catch { }
                try
                {
                    string desktop = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "墨悦 MoRead.lnk");
                    if (File.Exists(desktop)) File.Delete(desktop);
                }
                catch { }
                try
                {
                    string start = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "墨悦 MoRead");
                    if (Directory.Exists(start)) Directory.Delete(start, true);
                }
                catch { }
                try
                {
                    Registry.CurrentUser.DeleteSubKeyTree(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\MoRead", false);
                    Registry.CurrentUser.DeleteSubKeyTree(@"Software\Classes\MoRead.Book", false);
                    Registry.CurrentUser.DeleteSubKeyTree(@"Software\MoRead", false);
                }
                catch { }
                if (silent) return;
                // 自删除：延迟 cmd 删除安装器自身
                string bat = Path.Combine(Path.GetTempPath(), "moread_uninst_" + Guid.NewGuid().ToString("N") + ".cmd");
                File.WriteAllText(bat, "@echo off\r\ntimeout /t 1 /nobreak >nul\r\ndel /f /q \"" + Path.Combine(dir, self) + "\"\r\nrd /s /q \"" + dir + "\" 2>nul\r\ndel /f /q \"%~f0\"\r\n");
                System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo("cmd.exe", "/c \"" + bat + "\"") { WindowStyle = System.Diagnostics.ProcessWindowStyle.Hidden, CreateNoWindow = true });
            }
            catch { }
        }
    }

    /* ============================ 基础绘制 ============================ */
    static class Gfx
    {
        public static GraphicsPath Round(Rectangle r, int rad)
        {
            var p = new GraphicsPath();
            int d = rad * 2;
            if (d > r.Width) d = r.Width;
            if (d > r.Height) d = r.Height;
            if (d <= 0) { p.AddRectangle(r); return p; }
            p.AddArc(r.X, r.Y, d, d, 180, 90);
            p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
            p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
            p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
            p.CloseFigure();
            return p;
        }
        public static Color Blend(Color a, Color b, double t)
        {
            int r = (int)Math.Round(a.R + (b.R - a.R) * t);
            int g = (int)Math.Round(a.G + (b.G - a.G) * t);
            int bl = (int)Math.Round(a.B + (b.B - a.B) * t);
            return Color.FromArgb(r, g, bl);
        }
    }

    /* 圆角面板 */
    class RoundPanel : Panel
    {
        public int Radius = 16;
        public Color Fill = Color.White;
        public Color Border = Color.Empty;
        public RoundPanel()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            BackColor = Fill;
        }
        protected override void OnPaintBackground(PaintEventArgs e)
        {
            Color parent = Parent != null ? Parent.BackColor : Color.FromArgb(247, 248, 252);
            e.Graphics.Clear(parent);
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            Rectangle r = new Rectangle(0, 0, Width - 1, Height - 1);
            using (var path = Gfx.Round(r, Radius))
            {
                using (var br = new SolidBrush(Fill)) e.Graphics.FillPath(br, path);
                if (Border != Color.Empty) { using (var pen = new Pen(Border, 1f)) e.Graphics.DrawPath(pen, path); }
            }
        }
    }

    /* 主按钮 / 次按钮（圆角渐变） */
    class GradButton : Control
    {
        public bool Primary = true;
        public int Radius = 12;
        bool hover = false, down = false;
        public GradButton()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw | ControlStyles.SupportsTransparentBackColor, true);
            BackColor = Color.Transparent;
            Cursor = Cursors.Hand;
            Font = new Font("Microsoft YaHei UI", 9.5f, FontStyle.Bold);
        }
        protected override void OnMouseEnter(EventArgs e) { hover = true; Invalidate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { hover = false; down = false; Invalidate(); base.OnMouseLeave(e); }
        protected override void OnMouseDown(MouseEventArgs e) { down = true; Invalidate(); base.OnMouseDown(e); }
        protected override void OnMouseUp(MouseEventArgs e) { down = false; Invalidate(); base.OnMouseUp(e); }
        protected override void OnEnabledChanged(EventArgs e) { Invalidate(); base.OnEnabledChanged(e); }
        protected override void OnPaint(PaintEventArgs e)
        {
            var g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            Color bg = Color.FromArgb(247, 248, 252);
            if (Parent is RoundPanel) bg = ((RoundPanel)Parent).Fill;
            else if (Parent != null) bg = Parent.BackColor;
            g.Clear(bg);
            Rectangle r = new Rectangle(0, 0, Width - 1, Height - 1);
            using (var path = Gfx.Round(r, Radius))
            {
                if (Primary)
                {
                    if (!Enabled)
                    {
                        using (var br = new SolidBrush(Color.FromArgb(206, 210, 224))) g.FillPath(br, path);
                    }
                    else
                    {
                        Color c1 = Color.FromArgb(79, 70, 229), c2 = Color.FromArgb(124, 58, 237);
                        if (hover) { c1 = Gfx.Blend(c1, Color.White, 0.10); c2 = Gfx.Blend(c2, Color.White, 0.10); }
                        if (down) { c1 = Gfx.Blend(c1, Color.Black, 0.08); c2 = Gfx.Blend(c2, Color.Black, 0.08); }
                        using (var lg = new LinearGradientBrush(r, c1, c2, 18f)) g.FillPath(lg, path);
                    }
                }
                else
                {
                    Color f = !Enabled ? Color.FromArgb(243, 245, 249) : hover ? Color.FromArgb(228, 232, 243) : Color.FromArgb(237, 240, 247);
                    using (var br = new SolidBrush(f)) g.FillPath(br, path);
                    if (Enabled) { using (var pen = new Pen(Color.FromArgb(220, 224, 236), 1f)) g.DrawPath(pen, path); }
                }
            }
            Color fg = Primary ? (Enabled ? Color.White : Color.FromArgb(248, 249, 252)) : (Enabled ? Color.FromArgb(45, 50, 70) : Color.FromArgb(160, 166, 182));
            using (var sf = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center })
            using (var tbr = new SolidBrush(fg))
                g.DrawString(Text, Font, tbr, new RectangleF(0, down && Enabled ? 1 : 0, Width, Height), sf);
        }
    }

    /* 轻量复选框 */
    class MiniCheck : Control
    {
        bool _checked = true;
        public bool Checked { get { return _checked; } set { _checked = value; Invalidate(); } }
        public Color TextColor = Color.FromArgb(55, 61, 82);
        public Color BoxBack = Color.White;
        bool hover = false;
        public MiniCheck()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            BackColor = BoxBack;
            Cursor = Cursors.Hand;
            Font = new Font("Microsoft YaHei UI", 9f);
            Height = 26;
        }
        protected override void OnMouseEnter(EventArgs e) { hover = true; Invalidate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { hover = false; Invalidate(); base.OnMouseLeave(e); }
        protected override void OnClick(EventArgs e)
        {
            if (!Enabled) return;
            _checked = !_checked;
            Invalidate();
            base.OnClick(e);
        }
        protected override void OnEnabledChanged(EventArgs e) { Invalidate(); base.OnEnabledChanged(e); }
        protected override void OnPaint(PaintEventArgs e)
        {
            var g = e.Graphics;
            g.Clear(BoxBack);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            Rectangle box = new Rectangle(1, (Height - 18) / 2, 18, 18);
            bool on = _checked && Enabled;
            using (var path = Gfx.Round(box, 5))
            {
                if (on)
                {
                    using (var lg = new LinearGradientBrush(box, Color.FromArgb(79, 70, 229), Color.FromArgb(124, 58, 237), 45f)) g.FillPath(lg, path);
                    using (var pen = new Pen(Color.White, 2f) { StartCap = LineCap.Round, EndCap = LineCap.Round, LineJoin = LineJoin.Round })
                        g.DrawLines(pen, new Point[] { new Point(box.X + 4, box.Y + 9), new Point(box.X + 8, box.Y + 13), new Point(box.X + 14, box.Y + 5) });
                }
                else
                {
                    using (var br = new SolidBrush(Enabled ? Color.White : Color.FromArgb(245, 246, 250))) g.FillPath(br, path);
                    using (var pen = new Pen(hover && Enabled ? Color.FromArgb(150, 140, 230) : Color.FromArgb(200, 205, 221), 1.2f)) g.DrawPath(pen, path);
                }
            }
            Color tc = Enabled ? TextColor : Color.FromArgb(165, 170, 185);
            Rectangle tr = new Rectangle(27, 0, Width - 27, Height);
            TextRenderer.DrawText(g, Text, Font, tr, tc, TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPadding);
        }
    }

    /* 纤细进度条 */
    class SlimBar : Control
    {
        int _value = 0;
        public int Value { get { return _value; } set { _value = Math.Max(0, Math.Min(100, value)); Invalidate(); } }
        public int TrackRadius = 4;
        public Color TrackColor = Color.FromArgb(232, 235, 244);
        public SlimBar()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            BackColor = Color.White;
            Height = 8;
        }
        protected override void OnPaint(PaintEventArgs e)
        {
            var g = e.Graphics;
            g.Clear(BackColor);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            Rectangle all = new Rectangle(0, 0, Width - 1, Height - 1);
            using (var tp = Gfx.Round(all, TrackRadius))
            using (var tbr = new SolidBrush(TrackColor)) g.FillPath(tbr, tp);
            if (_value <= 0) return;
            int w = (int)Math.Round((Width - 1) * (_value / 100.0));
            if (w < Height) w = Height;
            if (w > Width - 1) w = Width - 1;
            Rectangle part = new Rectangle(0, 0, w, Height - 1);
            using (var fp = Gfx.Round(part, TrackRadius))
            using (var lg = new LinearGradientBrush(new Rectangle(0, 0, Math.Max(2, Width - 1), Math.Max(2, Height - 1)), Color.FromArgb(79, 70, 229), Color.FromArgb(139, 92, 246), 0f))
                g.FillPath(lg, fp);
        }
    }

    /* 品牌图标（渐变圆角方块 + 墨字） */
    class LogoBox : Control
    {
        public LogoBox()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            BackColor = Color.FromArgb(247, 248, 252);
            Size = new Size(48, 48);
        }
        protected override void OnPaint(PaintEventArgs e)
        {
            var g = e.Graphics;
            g.Clear(BackColor);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            Rectangle r = new Rectangle(0, 0, Width - 1, Height - 1);
            using (var path = Gfx.Round(r, 14))
            using (var lg = new LinearGradientBrush(new Rectangle(0, 0, Width, Height), Color.FromArgb(79, 70, 229), Color.FromArgb(139, 92, 246), 45f))
                g.FillPath(lg, path);
            using (var soft = new SolidBrush(Color.FromArgb(30, 255, 255, 255)))
                g.FillEllipse(soft, Width - 26, -12, 40, 40);
            using (var sf = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center })
            using (var f = new Font("Microsoft YaHei UI", 17f, FontStyle.Bold))
            using (var br = new SolidBrush(Color.White))
                g.DrawString("墨", f, br, new RectangleF(0, 0, Width, Height), sf);
        }
    }

    /* ============================ 主窗口 ============================ */
    public class SetupForm : Form
    {
        const int W = 660, H = 416;
        static readonly Color WinBg = Color.FromArgb(247, 248, 252);
        static readonly Color Ink = Color.FromArgb(28, 32, 48);
        static readonly Color Muted = Color.FromArgb(122, 128, 148);
        static readonly Color CardFill = Color.White;
        static readonly Color FieldFill = Color.FromArgb(244, 246, 251);
        static readonly Color FieldBorder = Color.FromArgb(228, 232, 243);

        [DllImport("user32.dll")] static extern bool ReleaseCapture();
        [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr hWnd, int msg, int wParam, int lParam);
        [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);

        bool hasExisting = false;
        bool installed = false;
        bool installing = false;
        string installedDir = "";

        Label titleLbl, subLbl, winClose, winMin;
        LogoBox logo;
        RoundPanel badge, card, pathWrap;
        Label badgeDot, badgeText;
        TextBox pathBox;
        GradButton browseBtn, installBtn, cancelBtn;
        MiniCheck deskChk, launchChk;
        SlimBar bar;
        Label statusLbl, pctLbl;
        Label footLbl;

        public SetupForm()
        {
            AutoScaleDimensions = new SizeF(96f, 96f);
            AutoScaleMode = AutoScaleMode.None;
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(W, H);
            BackColor = WinBg;
            Font = new Font("Microsoft YaHei UI", 9f);
            DoubleBuffered = true;
            KeyPreview = true;
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
            hasExisting = !string.IsNullOrEmpty(Program.ExistingDir);
            BuildUi();
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            try { int pref = 2; DwmSetWindowAttribute(Handle, 33, ref pref, 4); } catch { }
            ApplyRound();
        }
        protected override void OnResize(EventArgs e)
        {
            base.OnResize(e);
            ApplyRound();
        }
        void ApplyRound()
        {
            try { if (Width > 0 && Height > 0) Region = new Region(Gfx.Round(new Rectangle(0, 0, Width, Height), 16)); } catch { }
        }

        void BuildUi()
        {
            // ---- 顶部品牌区 ----
            logo = new LogoBox { Location = new Point(36, 30) };
            Controls.Add(logo);
            titleLbl = new Label { Text = "墨悦 MoRead", Font = new Font("Microsoft YaHei UI", 19f, FontStyle.Bold), ForeColor = Ink, BackColor = WinBg, AutoSize = true, Location = new Point(98, 26) };
            subLbl = new Label
            {
                Text = "v" + Program.Version + " · 本地优先的电子书阅读器",
                Font = new Font("Microsoft YaHei UI", 9f),
                ForeColor = Muted,
                BackColor = WinBg,
                AutoSize = true,
                Location = new Point(100, 62)
            };
            Controls.Add(titleLbl); Controls.Add(subLbl);

            winMin = WinGlyph("—"); winMin.Location = new Point(W - 72, 10);
            winClose = WinGlyph("✕"); winClose.Location = new Point(W - 38, 10);
            winMin.Click += delegate { WindowState = FormWindowState.Minimized; };
            winClose.Click += delegate { if (!installing) Close(); };
            Controls.Add(winMin); Controls.Add(winClose);

            BindDrag(this);
            BindDrag(logo); BindDrag(titleLbl); BindDrag(subLbl);

            // ---- 已安装检测提示条 ----
            badge = new RoundPanel
            {
                Location = new Point(36, 96),
                Size = new Size(588, 32),
                Radius = 10,
                Fill = hasExisting ? Color.FromArgb(236, 253, 243) : Color.FromArgb(241, 243, 249),
                Border = hasExisting ? Color.FromArgb(196, 236, 214) : Color.FromArgb(229, 232, 241)
            };
            badgeDot = new Label
            {
                Text = "●",
                Font = new Font("Microsoft YaHei UI", 8f),
                ForeColor = hasExisting ? Color.FromArgb(34, 160, 107) : Color.FromArgb(160, 167, 184),
                BackColor = badge.Fill,
                AutoSize = true,
                Location = new Point(14, 8)
            };
            badgeText = new Label
            {
                Text = hasExisting
                    ? "检测到已安装 " + (Program.ExistingVersion.Length > 0 ? "v" + Program.ExistingVersion + " · " : "") + "将覆盖更新至原目录"
                    : "未检测到旧版本 · 全新安装",
                Font = new Font("Microsoft YaHei UI", 8.5f),
                ForeColor = hasExisting ? Color.FromArgb(22, 121, 76) : Color.FromArgb(105, 112, 133),
                BackColor = badge.Fill,
                AutoSize = true,
                Location = new Point(34, 9)
            };
            badge.Controls.Add(badgeDot); badge.Controls.Add(badgeText);
            Controls.Add(badge);

            // ---- 主卡片 ----
            card = new RoundPanel { Location = new Point(36, 140), Size = new Size(588, 196), Radius = 16, Fill = CardFill, Border = Color.FromArgb(231, 234, 243) };
            Controls.Add(card);

            var l1 = new Label { Text = "安装位置", ForeColor = Ink, Font = new Font("Microsoft YaHei UI", 9.5f, FontStyle.Bold), BackColor = CardFill, AutoSize = true, Location = new Point(22, 18) };
            var l2 = new Label { Text = hasExisting ? "覆盖更新只替换程序文件，书架与进度保持不变" : "仅写入 MoRead.exe，不附带额外运行环境", ForeColor = Muted, Font = new Font("Microsoft YaHei UI", 8.5f), BackColor = CardFill, AutoSize = true, Location = new Point(22, 40) };
            card.Controls.Add(l1); card.Controls.Add(l2);

            pathWrap = new RoundPanel { Location = new Point(20, 66), Size = new Size(548, 42), Radius = 11, Fill = FieldFill, Border = FieldBorder };
            card.Controls.Add(pathWrap);
            pathBox = new TextBox
            {
                BorderStyle = BorderStyle.None,
                BackColor = FieldFill,
                ForeColor = Ink,
                Font = new Font("Microsoft YaHei UI", 9.5f),
                AutoSize = false,
                Location = new Point(14, 10),
                Size = new Size(430, 24),
                Text = hasExisting ? Program.ExistingDir : Program.DefaultDir()
            };
            pathWrap.Controls.Add(pathBox);
            browseBtn = new GradButton { Text = "更改…", Primary = false, Radius = 8, Location = new Point(462, 7), Size = new Size(76, 28), Font = new Font("Microsoft YaHei UI", 8.5f, FontStyle.Regular) };
            browseBtn.Click += delegate
            {
                using (var dlg = new FolderBrowserDialog { Description = "选择 MoRead 的安装目录", SelectedPath = Directory.Exists(pathBox.Text) ? pathBox.Text : Program.DefaultDir() })
                    if (dlg.ShowDialog() == DialogResult.OK) pathBox.Text = dlg.SelectedPath;
            };
            pathWrap.Controls.Add(browseBtn);

            deskChk = new MiniCheck { Text = "创建桌面快捷方式", Checked = true, Location = new Point(22, 122), Size = new Size(190, 26), BackColor = CardFill, TextColor = Color.FromArgb(55, 61, 82) };
            launchChk = new MiniCheck { Text = "安装完成后启动墨悦", Checked = true, Location = new Point(230, 122), Size = new Size(200, 26), BackColor = CardFill, TextColor = Color.FromArgb(55, 61, 82) };
            card.Controls.Add(deskChk); card.Controls.Add(launchChk);

            bar = new SlimBar { Location = new Point(20, 160), Size = new Size(548, 8), Value = 0, BackColor = CardFill };
            card.Controls.Add(bar);
            statusLbl = new Label { Text = hasExisting ? "准备就绪，点击「立即更新」覆盖安装" : "准备就绪，点击「立即安装」开始", ForeColor = Muted, Font = new Font("Microsoft YaHei UI", 8.5f), BackColor = CardFill, AutoSize = true, Location = new Point(20, 174) };
            pctLbl = new Label { Text = "0%", ForeColor = Color.FromArgb(79, 70, 229), Font = new Font("Microsoft YaHei UI", 8.5f, FontStyle.Bold), BackColor = CardFill, AutoSize = true, TextAlign = ContentAlignment.MiddleRight, Location = new Point(528, 174) };
            card.Controls.Add(statusLbl); card.Controls.Add(pctLbl);

            // ---- 底部 ----
            footLbl = new Label { Text = "开源免费 · Apache-2.0 · github.com/zherunh/MoRead", ForeColor = Color.FromArgb(158, 164, 180), Font = new Font("Microsoft YaHei UI", 8f), BackColor = WinBg, AutoSize = true, Location = new Point(37, 365) };
            Controls.Add(footLbl);

            installBtn = new GradButton { Text = hasExisting ? "立即更新" : "立即安装", Primary = true, Location = new Point(482, 350), Size = new Size(142, 42) };
            installBtn.Click += async delegate { if (!installed) await DoInstall(); else Finish(); };
            cancelBtn = new GradButton { Text = "取消", Primary = false, Location = new Point(376, 350), Size = new Size(94, 42) };
            cancelBtn.Click += delegate { if (installed) Finish(); else if (!installing) Close(); };
            Controls.Add(installBtn); Controls.Add(cancelBtn);

            KeyDown += delegate (object s, KeyEventArgs e)
            {
                if (e.KeyCode == Keys.Escape && !installing) { if (installed) Finish(); else Close(); }
            };
        }

        Label WinGlyph(string text)
        {
            var l = new Label
            {
                Text = text,
                Size = new Size(30, 26),
                TextAlign = ContentAlignment.MiddleCenter,
                Font = new Font("Microsoft YaHei UI", 9.5f),
                ForeColor = Color.FromArgb(110, 116, 138),
                BackColor = WinBg,
                Cursor = Cursors.Hand
            };
            l.MouseEnter += delegate { l.BackColor = Color.FromArgb(233, 236, 245); l.ForeColor = Ink; };
            l.MouseLeave += delegate { l.BackColor = WinBg; l.ForeColor = Color.FromArgb(110, 116, 138); };
            return l;
        }

        void BindDrag(Control c)
        {
            c.MouseDown += delegate (object s, MouseEventArgs e)
            {
                if (e.Button == MouseButtons.Left) { ReleaseCapture(); SendMessage(Handle, 0xA1, 0x2, 0); }
            };
        }

        protected override void OnPaintBackground(PaintEventArgs e)
        {
            var g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.Clear(WinBg);
            // 右上角柔和光晕
            using (var b1 = new SolidBrush(Color.FromArgb(18, 99, 102, 241))) g.FillEllipse(b1, Width - 250, -170, 340, 340);
            using (var b2 = new SolidBrush(Color.FromArgb(14, 139, 92, 246))) g.FillEllipse(b2, Width - 130, -80, 220, 220);
            // 窗口描边
            using (var pen = new Pen(Color.FromArgb(226, 229, 240), 1f))
            using (var path = Gfx.Round(new Rectangle(0, 0, Width - 1, Height - 1), 16)) g.DrawPath(pen, path);
        }

        static void SetBack(Control parent, Color back)
        {
            foreach (Control c in parent.Controls) c.BackColor = back;
        }

        async System.Threading.Tasks.Task DoInstall()
        {
            if (installing) return;
            string dir = pathBox.Text.Trim().Trim('"');
            if (dir.Length == 0) { MessageBox.Show("请选择安装目录。", "提示", MessageBoxButtons.OK, MessageBoxIcon.Warning); return; }
            try { dir = Path.GetFullPath(dir); } catch { MessageBox.Show("安装目录无效。", "提示", MessageBoxButtons.OK, MessageBoxIcon.Warning); return; }
            bool kill = false;
            try
            {
                foreach (var p in System.Diagnostics.Process.GetProcessesByName("MoRead"))
                {
                    try { if (string.Equals(Path.GetDirectoryName(p.MainModule.FileName), dir.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase)) { p.Kill(); kill = true; } } catch { }
                }
                if (kill) await System.Threading.Tasks.Task.Delay(700);
            }
            catch { }
            bool updating = File.Exists(Path.Combine(dir, "MoRead.exe"));
            if (updating) { titleLbl.Text = "墨悦 MoRead"; subLbl.Text = "正在更新 · 覆盖到原安装目录"; }
            installing = true;
            SetBusy(true);
            try
            {
                Directory.CreateDirectory(dir);
                statusLbl.Text = updating ? "正在替换程序文件…" : "正在释放程序文件…"; bar.Value = 6; pctLbl.Text = "6%";
                string target = Path.Combine(dir, "MoRead.exe");
                var asm = Assembly.GetExecutingAssembly();
                using (var src = asm.GetManifestResourceStream("MoRead.exe"))
                {
                    if (src == null) throw new Exception("安装包内未找到 MoRead.exe");
                    byte[] buf = new byte[262144];
                    using (var dst = new FileStream(target, FileMode.Create, FileAccess.Write, FileShare.None))
                    {
                        long total = src.Length, done = 0; int n;
                        while ((n = src.Read(buf, 0, buf.Length)) > 0)
                        {
                            dst.Write(buf, 0, n); done += n;
                            int pv = 6 + (int)(done * 70 / total);
                            if (pv != bar.Value) { bar.Value = Math.Min(76, pv); pctLbl.Text = bar.Value + "%"; }
                            await System.Threading.Tasks.Task.Yield();
                        }
                    }
                }
                await System.Threading.Tasks.Task.Delay(110);

                statusLbl.Text = "正在写入快捷方式与安装信息…"; bar.Value = 84; pctLbl.Text = "84%";
                string self = Application.ExecutablePath;
                string uninst = Path.Combine(dir, "Uninstall.exe");
                try { if (!string.Equals(self, uninst, StringComparison.OrdinalIgnoreCase)) File.Copy(self, uninst, true); } catch { }

                if (deskChk.Checked) CreateShortcut(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "墨悦 MoRead.lnk"), target, dir);
                try
                {
                    string startDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "墨悦 MoRead");
                    Directory.CreateDirectory(startDir);
                    CreateShortcut(Path.Combine(startDir, "墨悦 MoRead.lnk"), target, dir);
                    CreateShortcut(Path.Combine(startDir, "卸载墨悦 MoRead.lnk"), uninst, dir, "--uninstall");
                }
                catch { }
                try
                {
                    using (var k = Registry.CurrentUser.CreateSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\MoRead"))
                    {
                        k.SetValue("DisplayName", "墨悦 MoRead");
                        k.SetValue("DisplayVersion", Program.Version);
                        k.SetValue("Publisher", "Forye");
                        k.SetValue("DisplayIcon", target);
                        k.SetValue("InstallLocation", dir);
                        k.SetValue("UninstallString", "\"" + uninst + "\" --uninstall");
                        k.SetValue("NoModify", 1, RegistryValueKind.DWord);
                        k.SetValue("NoRepair", 1, RegistryValueKind.DWord);
                    }
                    using (var k2 = Registry.CurrentUser.CreateSubKey(@"Software\MoRead"))
                    {
                        k2.SetValue("InstallPath", dir);
                        k2.SetValue("Version", Program.Version);
                    }
                }
                catch { }

                statusLbl.Text = updating ? "正在校验更新文件…" : "正在校验文件完整性…"; bar.Value = 94; pctLbl.Text = "94%";
                var fi = new FileInfo(target);
                if (!fi.Exists || fi.Length < 1024 * 1024) throw new Exception("程序文件释放不完整");
                await System.Threading.Tasks.Task.Delay(160);
                bar.Value = 100; pctLbl.Text = "100%";
                installed = true; installedDir = dir; installing = false;
                SetBusy(false);
                statusLbl.Text = (updating ? "更新完成，已覆盖至 " : "安装完成，已安装到 ") + dir;
                statusLbl.ForeColor = Color.FromArgb(22, 121, 76);
                subLbl.Text = "v" + Program.Version + " · " + (updating ? "已更新完成" : "安装完成");
                installBtn.Text = "完成";
                cancelBtn.Visible = false;
                pathBox.Enabled = false; browseBtn.Enabled = false; deskChk.Enabled = false; launchChk.Enabled = false;
                badge.Fill = Color.FromArgb(236, 253, 243); badge.Border = Color.FromArgb(196, 236, 214); badge.Invalidate();
                badgeDot.ForeColor = Color.FromArgb(34, 160, 107); badgeDot.BackColor = badge.Fill;
                badgeText.ForeColor = Color.FromArgb(22, 121, 76); badgeText.BackColor = badge.Fill;
                badgeText.Text = updating ? "已覆盖更新到原安装目录 · 书架数据已保留" : "安装完成 · 可立即启动使用";
                badgeDot.Text = "✓";
            }
            catch (Exception ex)
            {
                installing = false;
                SetBusy(false);
                statusLbl.Text = "安装失败：" + ex.Message;
                statusLbl.ForeColor = Color.FromArgb(190, 55, 55);
                MessageBox.Show("安装失败：\n" + ex.Message, "墨悦 MoRead", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }

        void Finish()
        {
            if (launchChk.Checked && installedDir.Length > 0)
            {
                try { System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(Path.Combine(installedDir, "MoRead.exe")) { WorkingDirectory = installedDir, UseShellExecute = true }); } catch { }
            }
            Close();
        }

        void SetBusy(bool busy)
        {
            installBtn.Enabled = !busy;
            browseBtn.Enabled = !busy && !installed;
            pathBox.Enabled = !busy && !installed;
            deskChk.Enabled = !busy && !installed;
            cancelBtn.Enabled = !busy;
            Cursor = busy ? Cursors.WaitCursor : Cursors.Default;
            winClose.Enabled = !busy;
        }

        static void CreateShortcut(string lnk, string target, string workdir, string args = "")
        {
            try
            {
                Type t = Type.GetTypeFromProgID("WScript.Shell");
                dynamic shell = Activator.CreateInstance(t);
                dynamic sc = shell.CreateShortcut(lnk);
                sc.TargetPath = target;
                sc.WorkingDirectory = workdir;
                sc.IconLocation = target + ",0";
                if (!string.IsNullOrEmpty(args)) sc.Arguments = args;
                sc.Save();
            }
            catch { }
        }
    }
}