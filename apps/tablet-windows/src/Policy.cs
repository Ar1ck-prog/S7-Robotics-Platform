using System;
using System.Collections.Generic;
using System.IO;
using System.Security.Cryptography;

namespace S7
{
    /// <summary>What may run on the tablet and who may leave S7. No windows here, so it is checked by test/PolicyTest.cs.</summary>
    public static class Policy
    {
        public static readonly string[] Apps = { "wedo", "spike", "ev3" };

        /// <summary>'wedo', 'spike' or 'ev3' for the package id the page asks for (com.lego.education.wedo), else null.</summary>
        public static string AppKey(string package)
        {
            if (string.IsNullOrEmpty(package)) return null;
            string l = package.ToLowerInvariant();
            if (!l.Contains("lego")) return null;
            foreach (string a in Apps) if (l.Contains(a)) return a;
            return null;
        }

        /// <summary>System windows that a child may need or that Windows itself owns: touch keyboard, sign-in, Bluetooth pairing.</summary>
        private static readonly HashSet<string> System = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "csrss.exe", "winlogon.exe", "logonui.exe", "dwm.exe", "consent.exe", "lockapp.exe", "sihost.exe", "ctfmon.exe",
            "textinputhost.exe", "shellexperiencehost.exe", "tabtip.exe", "osk.exe", "devicepairingwizard.exe", "applicationframehost.exe"
        };

        /// <summary>May a window of this program stay on the screen? Unknown path (a protected system process) — yes.</summary>
        public static bool MayShow(string exe, string windowsDir, IEnumerable<string> allowedDirs)
        {
            if (string.IsNullOrEmpty(exe)) return true;
            foreach (string dir in allowedDirs) if (IsInside(exe, dir)) return true;
            if (!System.Contains(Path.GetFileName(exe))) return false;
            // the name alone is not enough: a downloaded «osk.exe» is not the system one
            return IsInside(exe, windowsDir) || exe.IndexOf(@"\Common Files\microsoft shared\ink\", StringComparison.OrdinalIgnoreCase) > 0;
        }

        public static bool IsInside(string file, string dir)
        {
            if (string.IsNullOrEmpty(dir)) return false;
            return file.StartsWith(dir.TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase);
        }

        /// <summary>The page itself; everything else opens in the separate window with the «back to S7» bar.</summary>
        public static bool IsHome(string url, string home)
        {
            Uri u, h;
            if (!Uri.TryCreate(url, UriKind.Absolute, out u) || !Uri.TryCreate(home, UriKind.Absolute, out h)) return false;
            return u.Scheme == h.Scheme && u.Authority == h.Authority && u.AbsolutePath.StartsWith(h.AbsolutePath, StringComparison.Ordinal);
        }

        public static bool IsWeb(string url)
        {
            Uri u;
            return Uri.TryCreate(url, UriKind.Absolute, out u) && (u.Scheme == "http" || u.Scheme == "https");
        }

        /// <summary>A LEGO app that closed by itself right after the start is opened once more, only once.</summary>
        public static bool MayReopen(bool startedByUs, bool reopened, double secondsSinceStart)
        {
            return startedByUs && !reopened && secondsSinceStart >= 0 && secondsSinceStart <= 15;
        }

        // ---------- PIN ----------

        public static bool IsPin(string pin)
        {
            if (pin == null || pin.Length < 4 || pin.Length > 8) return false;
            foreach (char c in pin) if (c < '0' || c > '9') return false;
            return true;
        }

        /// <summary>salt:hash, the PIN itself is never stored.</summary>
        public static string HashPin(string pin)
        {
            byte[] salt = new byte[16];
            using (var r = RandomNumberGenerator.Create()) r.GetBytes(salt);
            return Convert.ToBase64String(salt) + ":" + Convert.ToBase64String(Derive(pin, salt));
        }

        public static bool CheckPin(string pin, string stored)
        {
            if (!IsPin(pin) || string.IsNullOrEmpty(stored)) return false;
            string[] p = stored.Trim().Split(':');
            if (p.Length != 2) return false;
            try
            {
                byte[] want = Convert.FromBase64String(p[1]), got = Derive(pin, Convert.FromBase64String(p[0]));
                int diff = want.Length ^ got.Length;
                for (int i = 0; i < want.Length && i < got.Length; i++) diff |= want[i] ^ got[i];
                return diff == 0;
            }
            catch (FormatException) { return false; }
            catch (ArgumentException) { return false; }
        }

        private static byte[] Derive(string pin, byte[] salt)
        {
            using (var k = new Rfc2898DeriveBytes(pin, salt, 100000)) return k.GetBytes(32);
        }

        /// <summary>Seconds the PIN pad stays closed: nothing for the first 4 wrong tries, then a minute after each.</summary>
        public static int PinWait(int wrongTries) { return wrongTries < 5 ? 0 : 60; }
    }
}
