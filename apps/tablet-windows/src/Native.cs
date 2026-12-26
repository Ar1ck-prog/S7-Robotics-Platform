using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

namespace S7
{
    /// <summary>The few Windows calls S7 needs: windows of other programs, sound, Bluetooth.</summary>
    static class Native
    {
        delegate bool EnumProc(IntPtr h, IntPtr p);
        [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr p);
        [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
        [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
        [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out int pid);
        [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out Rect r);
        [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
        [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
        [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
        [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
        [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool on);
        [DllImport("user32.dll")] static extern bool SystemParametersInfo(uint a, uint b, IntPtr v, uint f);
        [DllImport("user32.dll")] public static extern bool ExitWindowsEx(uint flags, uint reason);
        [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
        [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint a, bool i, int pid);
        [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, uint f, StringBuilder s, ref int n);
        [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int n);
        [StructLayout(LayoutKind.Sequential)] struct Rect { public int L, T, R, B; }

        public sealed class Win { public IntPtr Handle; public int Pid; public string Exe; }

        /// <summary>Path of a program, also of a 32-bit one; null when Windows does not tell.</summary>
        public static string ExeOf(int pid)
        {
            IntPtr p = OpenProcess(0x1000, false, pid); // QUERY_LIMITED_INFORMATION
            if (p == IntPtr.Zero) return null;
            try
            {
                var s = new StringBuilder(1024);
                int n = s.Capacity;
                return QueryFullProcessImageName(p, 0, s, ref n) ? s.ToString() : null;
            }
            finally { CloseHandle(p); }
        }

        /// <summary>Windows a person can see, the front one first.</summary>
        public static List<Win> Visible()
        {
            var list = new List<Win>();
            EnumWindows(delegate(IntPtr h, IntPtr _)
            {
                int pid, cloaked;
                Rect r;
                if (!IsWindowVisible(h)) return true;
                if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
                if (!IsIconic(h) && (!GetWindowRect(h, out r) || r.R - r.L < 2 || r.B - r.T < 2)) return true;
                GetWindowThreadProcessId(h, out pid);
                list.Add(new Win { Handle = h, Pid = pid, Exe = ExeOf(pid) });
                return true;
            }, IntPtr.Zero);
            return list;
        }

        public static int FrontPid()
        {
            int pid;
            GetWindowThreadProcessId(GetForegroundWindow(), out pid);
            return pid;
        }

        public static void Close(IntPtr h) { PostMessage(h, 0x0010, IntPtr.Zero, IntPtr.Zero); }

        /// <summary>Without this Windows only blinks the taskbar button instead of switching.</summary>
        public static void AllowSwitching() { SystemParametersInfo(0x2001, 0, IntPtr.Zero, 0); } // SPI_SETFOREGROUNDLOCKTIMEOUT

        public static void ToFront(IntPtr h, bool maximize)
        {
            if (h == IntPtr.Zero) return;
            if (maximize) ShowWindow(h, 3);
            else if (IsIconic(h)) ShowWindow(h, 9);
            int pid;
            uint front = GetWindowThreadProcessId(GetForegroundWindow(), out pid), me = GetCurrentThreadId();
            bool joined = front != 0 && front != me && AttachThreadInput(me, front, true);
            BringWindowToTop(h);
            SetForegroundWindow(h);
            if (joined) AttachThreadInput(me, front, false);
        }

        // ---------- Bluetooth ----------

        [StructLayout(LayoutKind.Sequential)] struct FindRadio { public int Size; }
        [DllImport("bthprops.cpl", SetLastError = true)] static extern IntPtr BluetoothFindFirstRadio(ref FindRadio p, out IntPtr radio);
        [DllImport("bthprops.cpl")] static extern bool BluetoothFindRadioClose(IntPtr h);

        public static bool BluetoothOn()
        {
            try
            {
                var p = new FindRadio { Size = 4 };
                IntPtr radio, find = BluetoothFindFirstRadio(ref p, out radio);
                if (find == IntPtr.Zero) return false;
                CloseHandle(radio);
                BluetoothFindRadioClose(find);
                return true;
            }
            catch (DllNotFoundException) { return false; }
        }

        // ---------- sound ----------

        [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class DeviceEnumerator { }
        [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IDeviceEnumerator { int Skip(); [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IDevice d); }
        [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IDevice { [PreserveSig] int Activate(ref Guid id, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
        [Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IVolume
        {
            int A(); int B(); int C(); int D();
            [PreserveSig] int SetMasterVolumeLevelScalar(float level, ref Guid ctx);
            int E(); int F(); int G(); int H(); int I(); int J();
            [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid ctx);
        }

        public static void Volume(int percent)
        {
            try
            {
                IDevice d;
                if (((IDeviceEnumerator)new DeviceEnumerator()).GetDefaultAudioEndpoint(0, 1, out d) != 0) return; // no speakers
                Guid id = typeof(IVolume).GUID, none = Guid.Empty;
                object o;
                if (d.Activate(ref id, 23, IntPtr.Zero, out o) != 0) return;
                var v = (IVolume)o;
                v.SetMasterVolumeLevelScalar(Math.Max(0, Math.Min(100, percent)) / 100f, ref none);
                v.SetMute(percent <= 0, ref none);
            }
            catch (COMException) { /* the sound service is off */ }
        }
    }

    /// <summary>One LEGO program: where it is, whether it runs, starting it and bringing it to the front.</summary>
    sealed class LegoApp
    {
        public readonly string Key, Title, Exe;
        DateTime started;
        bool ours, reopened, seen;

        LegoApp(string key, string title, string exe) { Key = key; Title = title; Exe = exe; }

        public string Dir { get { return Path.GetDirectoryName(Exe); } }

        /// <summary>The usual folders of the official installers.</summary>
        public static LegoApp Find(string key, string title, params string[] places)
        {
            foreach (string root in new[] { Environment.GetEnvironmentVariable("ProgramW6432"), Environment.GetEnvironmentVariable("ProgramFiles(x86)"), Environment.GetEnvironmentVariable("ProgramFiles") })
                foreach (string p in places)
                {
                    // the file name may hold a version: «EV3 Classroom-win-1.5.3.4056.exe»
                    if (string.IsNullOrEmpty(root) || !Directory.Exists(Path.Combine(root, Path.GetDirectoryName(p)))) continue;
                    string[] f = Directory.GetFiles(Path.Combine(root, Path.GetDirectoryName(p)), Path.GetFileName(p));
                    if (f.Length > 0) { Array.Sort(f); return new LegoApp(key, title, f[f.Length - 1]); }
                }
            return null;
        }

        public IntPtr Window()
        {
            foreach (Native.Win w in Native.Visible()) if (string.Equals(w.Exe, Exe, StringComparison.OrdinalIgnoreCase)) return w.Handle;
            return IntPtr.Zero;
        }

        /// <summary>true: it is running or starting now.</summary>
        public bool Open()
        {
            reopened = false;
            IntPtr h = Window();
            if (h != IntPtr.Zero) { seen = true; ours = false; Native.ToFront(h, true); return true; }
            return Start();
        }

        bool Start()
        {
            try
            {
                Process.Start(new ProcessStartInfo(Exe) { WorkingDirectory = Dir, UseShellExecute = false });
                started = DateTime.UtcNow;
                ours = true;
                seen = false;
                return true;
            }
            catch (Exception e) { Log.Write("start " + Key + ": " + e.Message); return false; }
        }

        public enum State { Starting, Running, Reopened, Closed }

        /// <summary>Called twice a second while this app is the current one.</summary>
        public State Watch()
        {
            IntPtr h = Window();
            double sec = (DateTime.UtcNow - started).TotalSeconds;
            if (h != IntPtr.Zero)
            {
                if (!seen) { seen = true; started = DateTime.UtcNow; Native.ToFront(h, true); }
                return State.Running;
            }
            if (!seen) return ours && sec < 90 ? State.Starting : State.Closed;
            if (Policy.MayReopen(ours, reopened, sec)) { reopened = true; if (Start()) return State.Reopened; }
            seen = false;
            return State.Closed;
        }
    }

    static class Log
    {
        public static readonly string Dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "S7");

        public static void Write(string s)
        {
            try
            {
                Directory.CreateDirectory(Dir);
                string f = Path.Combine(Dir, "s7.log");
                if (File.Exists(f) && new FileInfo(f).Length > 500000) File.Delete(f);
                File.AppendAllText(f, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss ") + s + "\r\n");
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
    }
}
