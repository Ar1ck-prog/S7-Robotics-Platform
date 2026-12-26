using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("S7 Класс")]
[assembly: AssemblyCompany("S7 Robotics")]
[assembly: AssemblyVersion("1.0.0.0")]

namespace S7
{
    /// <summary>
    /// «S7» for Windows tablets: the pupil's page (/tablet/) on the whole screen; the mentor opens WeDo, SPIKE or EV3 from
    /// the CRM. Runs instead of the desktop for the user «S7» (kit/install.ps1).
    ///   S7.exe          the lesson; starts itself again when it stops
    ///   S7.exe --window an ordinary window, nothing is closed or blocked: for trying it out
    ///   S7.exe --check  opens the page and leaves; exit code 0 when it loaded (used before the lock is turned on)
    /// </summary>
    static class Program
    {
        public const string Version = "1.0";
        public static bool Kiosk, Check;
        public static string Home = "https://s7robotics.online/tablet/";
        public static readonly string Folder = AppDomain.CurrentDomain.BaseDirectory;

        [DllImport("user32.dll")] static extern bool SetProcessDPIAware();

        /// <summary>The tablet has no desktop behind S7: if the lesson stops for any reason, start it again.</summary>
        static void KeepAlive(string[] args)
        {
            bool first;
            using (new System.Threading.Mutex(true, "S7-tablet-keeper", out first))
            {
                while (first)
                {
                    try { using (Process p = Process.Start(new ProcessStartInfo(Application.ExecutablePath, "--lesson " + string.Join(" ", args)) { UseShellExecute = false })) p.WaitForExit(); }
                    catch (Exception e) { Log.Write("keeper: " + e.Message); }
                    Log.Write("the lesson stopped, starting again");
                    System.Threading.Thread.Sleep(2000);
                }
            }
        }

        [STAThread]
        static int Main(string[] args)
        {
            Check = Array.IndexOf(args, "--check") >= 0;
            Kiosk = !Check && Array.IndexOf(args, "--window") < 0;
            if (Kiosk && Array.IndexOf(args, "--lesson") < 0) { KeepAlive(args); return 0; }
            foreach (string a in args) if (a.StartsWith("--home=")) Home = a.Substring(7);
            bool first;
            using (new System.Threading.Mutex(true, "S7-tablet" + (Check ? "-check" : ""), out first))
            {
                if (!first) return 0;
                SetProcessDPIAware();
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
                Application.ThreadException += (s, e) => Log.Write("error: " + e.Exception);
                AppDomain.CurrentDomain.UnhandledException += (s, e) => Log.Write("fatal: " + e.ExceptionObject);
                Native.AllowSwitching();
                Application.Run(new MainForm());
                return Environment.ExitCode;
            }
        }
    }

    static class Ui
    {
        public static readonly Color Dark = Color.FromArgb(14, 30, 69), Light = Color.FromArgb(217, 238, 251), Blue = Color.FromArgb(18, 119, 186), Red = Color.FromArgb(179, 38, 30);

        public static Button Button(string text, Color back, Color fore, float size, EventHandler click)
        {
            var b = new Button { Text = text, BackColor = back, ForeColor = fore, FlatStyle = FlatStyle.Flat, Font = new Font("Segoe UI", size, FontStyle.Bold), Margin = new Padding(8), TabStop = false, UseMnemonic = false };
            b.FlatAppearance.BorderSize = 0;
            b.Click += click;
            return b;
        }
    }

    /// <summary>What the page calls through window.S7Android (the same names as in the Android app).</summary>
    [ComVisible(true), ClassInterface(ClassInterfaceType.AutoDual)]
    public sealed class Bridge
    {
        readonly MainForm form;
        internal Bridge(MainForm f) { form = f; }
        public bool OpenApp(string package) { return form.AskOpen(package); }
        public string Battery() { return form.BatteryJson(); }
        public string Installed() { return form.InstalledKeys(); }
        public string Version() { return Program.Version; }
        public void Event(string name, string json) { form.OnPage(name, json); }
    }

    public sealed class MainForm : Form
    {
        const string Shim =
@"(function () {
  if (window.top !== window || !window.chrome || !chrome.webview) return;
  var h = chrome.webview.hostObjects.sync.s7;
  window.S7Android = {
    openApp: function (p) { return !!h.OpenApp(String(p)); },
    battery: function () { return h.Battery(); },
    installed: function () { return h.Installed(); },
    version: function () { return h.Version(); },
    event: function (n, j) { h.Event(String(n), String(j)); }
  };
  // the mentor's panel: 5 quick taps in the top left corner
  var taps = [];
  document.addEventListener('pointerdown', function (e) {
    if (e.clientX > 90 || e.clientY > 90) { taps = []; return; }
    var now = Date.now();
    taps = taps.filter(function (t) { return now - t < 3000; });
    taps.push(now);
    if (taps.length >= 5) { taps = []; h.Event('panel', ''); }
  }, true);
})();";

        const string SendStatus =
@"(function (b) {
  var t = localStorage.getItem('s7.tablet');
  if (t) fetch('/api/classroom/device/status', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Tablet-Token': t }, body: JSON.stringify(b) }).catch(function () {});
})(";

        readonly WebView2 web = new WebView2();
        readonly Panel offline = new Panel();
        readonly FlowLayoutPanel offlineApps = new FlowLayoutPanel();
        readonly Dictionary<string, LegoApp> apps = new Dictionary<string, LegoApp>();
        readonly Timer watch = new Timer { Interval = 500 }, status = new Timer { Interval = 60000 }, retry = new Timer { Interval = 5000 };
        readonly Dictionary<IntPtr, DateTime> strangers = new Dictionary<IntPtr, DateTime>();
        CoreWebView2Environment env;
        BrowserForm browser;
        HomeButton homeButton;
        PinForm panel;
        LegoApp current;      // the LEGO app the child works in now
        LegoApp beforeSleep;  // open it again after «sleep» or «find the tablet»
        string sentFront;
        int wrongPins;
        DateTime pinClosedUntil;

        public MainForm()
        {
            Text = "S7 Класс";
            BackColor = Ui.Light;
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            KeyPreview = true;
            if (Program.Kiosk)
            {
                FormBorderStyle = FormBorderStyle.None;
                StartPosition = FormStartPosition.Manual;
                Bounds = Screen.PrimaryScreen.Bounds;
                Microsoft.Win32.SystemEvents.DisplaySettingsChanged += delegate { BeginInvoke((Action)(() => Bounds = Screen.PrimaryScreen.Bounds)); }; // turned over
            }
            else { StartPosition = FormStartPosition.CenterScreen; ClientSize = new Size(1100, 700); }
            FindApps();
            BuildOffline();
            web.Dock = DockStyle.Fill;
            Controls.Add(offline);
            Controls.Add(web);
            Load += async delegate { await Start(); };
            FormClosing += (s, e) => { if (Program.Kiosk && e.CloseReason == CloseReason.UserClosing) e.Cancel = true; };
            watch.Tick += delegate { Watch(); };
            status.Tick += delegate { Report(); };
            retry.Tick += delegate { retry.Stop(); if (web.CoreWebView2 != null) web.CoreWebView2.Navigate(Program.Home); };
        }

        void FindApps()
        {
            apps.Clear();
            var found = new[] {
                LegoApp.Find("wedo", "WeDo 2.0", @"WeDo 2.0\WeDo 2.0.exe"),
                LegoApp.Find("spike", "SPIKE", @"LEGO Education SPIKE\*SPIKE*.exe", @"SPIKE\*SPIKE*.exe"),
                LegoApp.Find("ev3", "EV3 Classroom", @"EV3 Classroom\EV3 Classroom*.exe")
            };
            foreach (LegoApp a in found) if (a != null) apps[a.Key] = a;
            Log.Write("start " + Program.Version + ", apps: " + InstalledKeys());
        }

        async Task Start()
        {
            try
            {
                var o = new CoreWebView2EnvironmentOptions("--disable-features=CalculateNativeWinOcclusion --disable-background-timer-throttling --disable-renderer-backgrounding --autoplay-policy=no-user-gesture-required");
                env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Log.Dir, Program.Check ? "check" : "web"), o);
                await web.EnsureCoreWebView2Async(env);
            }
            catch (Exception e)
            {
                Log.Write("webview: " + e.Message);
                if (Program.Check) { Finish(2); return; }
                ShowOffline(true);
                return;
            }
            CoreWebView2 c = web.CoreWebView2;
            Quiet(c.Settings);
            c.AddHostObjectToScript("s7", new Bridge(this));
            await c.AddScriptToExecuteOnDocumentCreatedAsync(Shim);
            c.NavigationStarting += (s, e) =>
            {
                if (Policy.IsHome(e.Uri, Program.Home)) return;
                e.Cancel = true;
                OpenLink(e.Uri);
            };
            c.NewWindowRequested += (s, e) => { e.Handled = true; OpenLink(e.Uri); };
            c.DownloadStarting += (s, e) => e.Cancel = true;
            c.PermissionRequested += (s, e) => { if (e.PermissionKind != CoreWebView2PermissionKind.Autoplay) e.State = CoreWebView2PermissionState.Deny; };
            c.ProcessFailed += (s, e) => { Log.Write("page process: " + e.ProcessFailedKind); retry.Start(); };
            c.NavigationCompleted += (s, e) =>
            {
                Log.Write("page: " + e.IsSuccess + " " + e.WebErrorStatus);
                if (Program.Check) { CheckPage(e.IsSuccess); return; }
                if (!e.IsSuccess && e.WebErrorStatus == CoreWebView2WebErrorStatus.OperationCanceled) return; // a link went to the other window
                ShowOffline(!e.IsSuccess);
                if (!e.IsSuccess) retry.Start(); else Report();
            };
            c.Navigate(Program.Home);
            if (Program.Check)
            {
                var late = new Timer { Interval = 40000 };
                late.Tick += delegate { Log.Write("check: too long"); Finish(3); };
                late.Start();
                return;
            }
            watch.Start();
            status.Start();
            homeButton = new HomeButton(() => ToS7(), OpenPanel);
        }

        /// <summary>--check: the page is there and it sees this program.</summary>
        async void CheckPage(bool loaded)
        {
            string r = loaded ? await web.CoreWebView2.ExecuteScriptAsync("!!document.getElementById('pair') && !!window.S7Android && window.S7Android.version()") : "false";
            Log.Write("check: " + r);
            Finish(r == "\"" + Program.Version + "\"" ? 0 : 4);
        }

        void Finish(int code) { Environment.ExitCode = code; Application.Exit(); }

        internal static void Quiet(CoreWebView2Settings s)
        {
            s.AreDefaultContextMenusEnabled = false;
            s.AreDevToolsEnabled = false;
            s.IsStatusBarEnabled = false;
            s.IsZoomControlEnabled = false;
            s.IsPinchZoomEnabled = false;
            s.IsSwipeNavigationEnabled = false;
            s.AreBrowserAcceleratorKeysEnabled = false;
            s.IsPasswordAutosaveEnabled = false;
            s.IsGeneralAutofillEnabled = false;
        }

        // ---------- from the page ----------

        internal bool AskOpen(string package)
        {
            string key = Policy.AppKey(package);
            if (key == null || !apps.ContainsKey(key)) return false;
            BeginInvoke((Action)(() => OpenApp(key))); // the page waits for the answer, do not make it wait for the program
            return true;
        }

        internal string InstalledKeys() { return string.Join(" ", new List<string>(apps.Keys).ToArray()); }

        internal string BatteryJson()
        {
            PowerStatus p = SystemInformation.PowerStatus;
            bool none = (p.BatteryChargeStatus & BatteryChargeStatus.NoSystemBattery) != 0 || p.BatteryLifePercent > 1;
            int level = none ? -1 : (int)Math.Round(p.BatteryLifePercent * 100);
            return "{\"level\":" + level + ",\"charging\":" + (p.PowerLineStatus == PowerLineStatus.Online ? "true" : "false") + "}";
        }

        /// <summary>
        /// screen — the mentor opened something new, command — sleep, wake, find, volume, panel — 5 taps in the corner.
        /// «app» screens come here too, the page then calls OpenApp itself.
        /// </summary>
        internal void OnPage(string name, string json)
        {
            BeginInvoke((Action)(() =>
            {
                Dictionary<string, object> o;
                try { o = string.IsNullOrEmpty(json) ? null : new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(json); }
                catch (ArgumentException) { return; }
                if (name == "panel") OpenPanel();
                else if (name == "screen" && o != null)
                {
                    beforeSleep = null;
                    string type = Str(o, "type"), key = Policy.AppKey("lego." + Str(o, "app"));
                    if (type == "app" && key != null && apps.ContainsKey(key)) return;
                    ToS7();
                    if (type == "link" && Policy.IsWeb(Str(o, "url"))) OpenLink(Str(o, "url"));
                }
                else if (name == "command" && o != null)
                {
                    string c = Str(o, "command");
                    if (c == "sleep" || c == "find") { LegoApp was = current; ToS7(); if (was != null) beforeSleep = was; }
                    else if (c == "wake" && beforeSleep != null) { string k = beforeSleep.Key; beforeSleep = null; OpenApp(k); }
                    else if (c == "volume") { int v; if (int.TryParse(Str(o, "value"), out v)) Native.Volume(v); }
                }
                else if (name == "found" && beforeSleep != null) { string k = beforeSleep.Key; beforeSleep = null; OpenApp(k); }
            }));
        }

        static string Str(Dictionary<string, object> o, string k) { object v; return o.TryGetValue(k, out v) && v != null ? v.ToString() : ""; }

        // ---------- what is in front ----------

        void OpenApp(string key)
        {
            LegoApp a;
            if (!apps.TryGetValue(key, out a)) return;
            if (browser != null) browser.Hide();
            if (!a.Open()) { ToS7(); return; }
            current = a;
            Log.Write("open " + key);
            Report();
        }

        internal void ToS7()
        {
            current = null;
            if (browser != null) browser.Hide();
            if (homeButton != null) homeButton.Hide();
            Native.ToFront(Handle, false);
            web.Focus();
            Report();
        }

        void OpenLink(string url)
        {
            if (!Policy.IsWeb(url) || env == null) return;
            if (browser == null || browser.IsDisposed) browser = new BrowserForm(env, Bounds, () => ToS7());
            browser.Bounds = Bounds;
            browser.Open(url);
            current = null;
        }

        void Watch()
        {
            if (Program.Kiosk) CloseStrangers();
            if (current != null)
            {
                LegoApp.State s = current.Watch();
                if (s == LegoApp.State.Reopened) Log.Write(current.Key + " closed by itself, opened again");
                else if (s == LegoApp.State.Closed) { Log.Write(current.Key + " closed"); ToS7(); return; }
            }
            bool other = current != null && Native.FrontPid() != Process.GetCurrentProcess().Id;
            if (panel != null && panel.Visible) other = false;
            homeButton.Show(other);
        }

        /// <summary>Only S7, the LEGO apps and Windows' own keyboard and sign-in may have windows here.</summary>
        void CloseStrangers()
        {
            var dirs = new List<string> { Program.Folder };
            foreach (LegoApp a in apps.Values) dirs.Add(a.Dir);
            string win = Environment.GetFolderPath(Environment.SpecialFolder.Windows);
            var seen = new HashSet<IntPtr>();
            foreach (Native.Win w in Native.Visible())
            {
                if (Policy.MayShow(w.Exe, win, dirs)) continue;
                seen.Add(w.Handle);
                DateTime since;
                if (!strangers.TryGetValue(w.Handle, out since))
                {
                    strangers[w.Handle] = DateTime.UtcNow;
                    Log.Write("closed: " + w.Exe);
                    Native.Close(w.Handle);
                }
                else if ((DateTime.UtcNow - since).TotalSeconds > 1.5)
                {
                    try { using (Process p = Process.GetProcessById(w.Pid)) p.Kill(); }
                    catch (ArgumentException) { }
                    catch (InvalidOperationException) { }
                    catch (System.ComponentModel.Win32Exception) { } // belongs to Windows
                }
            }
            foreach (IntPtr h in new List<IntPtr>(strangers.Keys)) if (!seen.Contains(h)) strangers.Remove(h);
        }

        // ---------- the mentor's list of tablets ----------

        static string model;
        static string Model()
        {
            if (model != null) return model;
            object m = Microsoft.Win32.Registry.GetValue(@"HKEY_LOCAL_MACHINE\HARDWARE\DESCRIPTION\System\BIOS", "SystemProductName", null);
            object os = Microsoft.Win32.Registry.GetValue(@"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Windows NT\CurrentVersion", "CurrentBuildNumber", "0");
            int build;
            int.TryParse(os as string, out build);
            string s = (m ?? "PC") + ", Windows " + (build >= 22000 ? "11" : "10") + ", S7 " + Program.Version;
            return model = s.Length > 60 ? s.Substring(0, 60) : s;
        }

        void Report()
        {
            if (web.CoreWebView2 == null || offline.Visible) return;
            string front = current != null ? current.Key : "s7";
            PowerStatus p = SystemInformation.PowerStatus;
            var o = new Dictionary<string, object> {
                { "front", front }, { "model", Model() }, { "locked", Program.Kiosk }, { "owner", Program.Kiosk }, { "bluetooth", Native.BluetoothOn() },
                { "wedo", apps.ContainsKey("wedo") }, { "spike", apps.ContainsKey("spike") }, { "ev3", apps.ContainsKey("ev3") },
                { "charging", p.PowerLineStatus == PowerLineStatus.Online }
            };
            if (p.BatteryLifePercent <= 1 && (p.BatteryChargeStatus & BatteryChargeStatus.NoSystemBattery) == 0) o["battery"] = (int)Math.Round(p.BatteryLifePercent * 100);
            if (front != sentFront) Log.Write("front: " + front);
            sentFront = front;
            web.CoreWebView2.ExecuteScriptAsync(SendStatus + new JavaScriptSerializer().Serialize(o) + ")");
        }

        // ---------- no internet ----------

        void BuildOffline()
        {
            offline.Dock = DockStyle.Fill;
            offline.BackColor = Ui.Light;
            offline.Visible = false;
            var text = new Label { Text = "Интернет жоқ. Қосылып жатырмыз…\r\nНет интернета. Подключаемся…", Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleCenter, Font = new Font("Segoe UI", 26, FontStyle.Bold), ForeColor = Ui.Dark };
            offlineApps.Dock = DockStyle.Bottom;
            offlineApps.Height = 170;
            offlineApps.Padding = new Padding(40, 20, 40, 20);
            foreach (LegoApp a in apps.Values)
            {
                string key = a.Key;
                Button b = Ui.Button(a.Title, Ui.Blue, Color.White, 20, delegate { OpenApp(key); });
                b.Size = new Size(260, 110);
                offlineApps.Controls.Add(b);
            }
            var corner = Ui.Button("", Ui.Light, Ui.Light, 10, delegate { });
            corner.SetBounds(0, 0, 90, 90);
            int taps = 0;
            DateTime last = DateTime.MinValue;
            corner.Click += delegate { taps = (DateTime.UtcNow - last).TotalSeconds < 1.5 ? taps + 1 : 1; last = DateTime.UtcNow; if (taps >= 5) { taps = 0; OpenPanel(); } };
            offline.Controls.Add(corner);
            offline.Controls.Add(text);
            offline.Controls.Add(offlineApps);
            corner.BringToFront();
        }

        void ShowOffline(bool on) { offline.Visible = on; if (on) offline.BringToFront(); else web.BringToFront(); }

        // ---------- the mentor's panel ----------

        internal void OpenPanel()
        {
            if (panel != null && panel.Visible) return;
            string file = Path.Combine(Program.Folder, "pin.txt"), stored = File.Exists(file) ? File.ReadAllText(file) : null;
            panel = new PinForm(Bounds, stored != null, pin =>
            {
                int wait = (int)Math.Ceiling((pinClosedUntil - DateTime.UtcNow).TotalSeconds);
                if (wait > 0) return "Подождите " + wait + " с";
                if (Policy.CheckPin(pin, stored)) { wrongPins = 0; return null; }
                wrongPins++;
                pinClosedUntil = DateTime.UtcNow.AddSeconds(Policy.PinWait(wrongPins));
                return "Неверный PIN";
            });
            foreach (LegoApp a in apps.Values) { string key = a.Key; panel.Add(a.Title, Ui.Blue, () => OpenApp(key)); }
            panel.Add("Обновить страницу", Ui.Blue, () => { ToS7(); web.CoreWebView2.Navigate(Program.Home); });
            panel.Add("Выйти в Windows", Ui.Dark, () => { if (Program.Kiosk) Native.ExitWindowsEx(0, 0); else Application.Exit(); });
            if (Program.Kiosk)
            {
                panel.Add("Перезагрузить", Ui.Dark, () => Shutdown("/r"));
                panel.Add("Выключить", Ui.Red, () => Shutdown("/s"));
            }
            panel.Show();
            Native.ToFront(panel.Handle, false);
        }

        static void Shutdown(string how)
        {
            Process.Start(new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "shutdown.exe"), how + " /t 0") { UseShellExecute = false, CreateNoWindow = true });
        }
    }

    /// <summary>A small «S7» over WeDo / SPIKE / EV3: a tap goes back to the lesson, holding it for 3 seconds opens the mentor's panel.</summary>
    sealed class HomeButton : Form
    {
        readonly Timer hold = new Timer { Interval = 3000 };

        public HomeButton(Action home, Action panel)
        {
            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            TopMost = true;
            StartPosition = FormStartPosition.Manual;
            BackColor = Ui.Dark;
            Size = new Size(96, 40);
            var t = new Label { Text = "◀ S7", ForeColor = Color.White, Font = new Font("Segoe UI", 13, FontStyle.Bold), Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleCenter };
            Controls.Add(t);
            bool held = false;
            t.MouseDown += delegate { held = false; hold.Start(); };
            t.MouseUp += delegate { hold.Stop(); if (!held) home(); };
            hold.Tick += delegate { hold.Stop(); held = true; panel(); };
        }

        protected override bool ShowWithoutActivation { get { return true; } }
        protected override CreateParams CreateParams { get { CreateParams p = base.CreateParams; p.ExStyle |= 0x08000000 | 0x80; return p; } } // no activate, no Alt+Tab

        public void Show(bool on)
        {
            if (on == Visible) return;
            if (!on) { Hide(); return; }
            Rectangle s = Screen.PrimaryScreen.Bounds;
            Location = new Point(s.Left + (s.Width - Width) / 2, s.Top); // top middle: WeDo, SPIKE and EV3 keep their buttons in the corners
            Show();
        }
    }

    /// <summary>A link the mentor opened: any site, with a bar to go back to the lesson.</summary>
    sealed class BrowserForm : Form
    {
        readonly WebView2 web = new WebView2 { Dock = DockStyle.Fill };
        readonly CoreWebView2Environment env;

        public BrowserForm(CoreWebView2Environment e, Rectangle bounds, Action home)
        {
            env = e;
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.Manual;
            ShowInTaskbar = false;
            Bounds = bounds;
            var bar = new FlowLayoutPanel { Dock = DockStyle.Top, Height = 64, BackColor = Ui.Dark };
            Button s7 = Ui.Button("◀ S7", Color.White, Ui.Dark, 14, delegate { home(); });
            Button back = Ui.Button("Назад", Ui.Dark, Color.White, 14, delegate { if (web.CoreWebView2 != null && web.CoreWebView2.CanGoBack) web.CoreWebView2.GoBack(); });
            s7.Size = back.Size = new Size(130, 48);
            bar.Controls.Add(s7);
            bar.Controls.Add(back);
            Controls.Add(web);
            Controls.Add(bar);
            VisibleChanged += delegate { if (!Visible && web.CoreWebView2 != null) web.CoreWebView2.Navigate("about:blank"); }; // stop the video
            FormClosing += (s, x) => { if (x.CloseReason == CloseReason.UserClosing) { x.Cancel = true; home(); } };
        }

        public async void Open(string url)
        {
            Show();
            Native.ToFront(Handle, false);
            try
            {
                if (web.CoreWebView2 == null)
                {
                    await web.EnsureCoreWebView2Async(env);
                    MainForm.Quiet(web.CoreWebView2.Settings);
                    web.CoreWebView2.NewWindowRequested += (s, e) => { e.Handled = true; if (Policy.IsWeb(e.Uri)) web.CoreWebView2.Navigate(e.Uri); };
                    web.CoreWebView2.NavigationStarting += (s, e) => { if (e.Uri != "about:blank" && !Policy.IsWeb(e.Uri) && !e.Uri.StartsWith("data:")) e.Cancel = true; };
                    web.CoreWebView2.DownloadStarting += (s, e) => e.Cancel = true;
                    web.CoreWebView2.LaunchingExternalUriScheme += (s, e) => e.Cancel = true;
                }
                web.CoreWebView2.Navigate(url);
            }
            catch (Exception e) { Log.Write("link: " + e.Message); }
        }
    }

    /// <summary>The PIN pad with big keys, then the board of buttons.</summary>
    sealed class PinForm : Form
    {
        readonly FlowLayoutPanel board = new FlowLayoutPanel { AutoSize = true, MaximumSize = new Size(900, 0), Visible = false };
        readonly TableLayoutPanel pad = new TableLayoutPanel { ColumnCount = 3, RowCount = 6, AutoSize = true };
        readonly Label title = new Label { AutoSize = false, Height = 60, TextAlign = ContentAlignment.MiddleCenter, Font = new Font("Segoe UI", 20, FontStyle.Bold), ForeColor = Color.White };
        string pin = "";

        public PinForm(Rectangle bounds, bool hasPin, Func<string, string> check)
        {
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.Manual;
            ShowInTaskbar = false;
            TopMost = true;
            Bounds = bounds;
            BackColor = Ui.Dark;
            title.Text = "PIN ментора";
            pad.Controls.Add(title, 0, 0);
            pad.SetColumnSpan(title, 3);
            title.Dock = DockStyle.Fill;
            foreach (string k in new[] { "1", "2", "3", "4", "5", "6", "7", "8", "9", "✕", "0", "OK" })
            {
                string key = k;
                Button b = Ui.Button(k, k == "OK" ? Ui.Blue : Color.White, k == "OK" ? Color.White : Ui.Dark, 20, delegate
                {
                    if (key == "✕") { if (pin == "") Close(); else pin = ""; title.Text = "PIN ментора"; return; }
                    if (key != "OK") { if (pin.Length < 8) pin += key; title.Text = new string('●', pin.Length); return; }
                    string error = check(pin);
                    pin = "";
                    if (error == null) { pad.Visible = false; board.Visible = true; Place(); }
                    else title.Text = error;
                });
                b.Size = new Size(110, 80);
                pad.Controls.Add(b);
            }
            Controls.Add(pad);
            Controls.Add(board);
            Add("◀ Назад", Color.FromArgb(63, 82, 120), () => { });
            if (!hasPin) { pad.Visible = false; board.Visible = true; } // tried out on a computer, nothing to protect
            Load += delegate { Place(); };
        }

        public void Add(string text, Color color, Action click)
        {
            Button b = Ui.Button(text, color, Color.White, 15, delegate { Close(); click(); });
            b.Size = new Size(200, 110);
            board.Controls.Add(b);
        }

        void Place()
        {
            foreach (Control c in new Control[] { pad, board }) c.Location = new Point(Math.Max(0, (ClientSize.Width - c.Width) / 2), Math.Max(0, (ClientSize.Height - c.Height) / 2));
        }
    }
}
