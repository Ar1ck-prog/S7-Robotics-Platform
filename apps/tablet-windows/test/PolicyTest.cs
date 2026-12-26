using System;
using S7;

/// <summary>Plain console checks, run by build.ps1.</summary>
static class PolicyTest
{
    static int ok, bad;
    static void Is(object want, object got, string what)
    {
        if (Equals(want, got)) ok++;
        else { bad++; Console.WriteLine("FAIL " + what + ": want " + want + ", got " + got); }
    }

    static int Main()
    {
        Is("wedo", Policy.AppKey("com.lego.education.wedo"), "wedo");
        Is("spike", Policy.AppKey("com.lego.education.spikenext"), "spike");
        Is("ev3", Policy.AppKey("com.lego.education.ev3classroom"), "ev3");
        Is(null, Policy.AppKey("com.android.chrome"), "chrome");
        Is(null, Policy.AppKey("spike.evil"), "not lego");
        Is(null, Policy.AppKey(null), "null");

        string win = @"C:\Windows";
        string[] dirs = { @"C:\Program Files\S7", @"C:\Program Files (x86)\WeDo 2.0" };
        Is(true, Policy.MayShow(@"C:\Program Files (x86)\WeDo 2.0\WeDo 2.0.exe", win, dirs), "WeDo");
        Is(true, Policy.MayShow(@"c:\program files\s7\S7.exe", win, dirs), "S7, other case");
        Is(false, Policy.MayShow(@"C:\Program Files\S7evil\a.exe", win, dirs), "similar folder");
        Is(false, Policy.MayShow(@"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe", win, dirs), "Edge");
        Is(false, Policy.MayShow(@"C:\Windows\explorer.exe", win, dirs), "explorer");
        Is(false, Policy.MayShow(@"C:\Windows\System32\cmd.exe", win, dirs), "cmd");
        Is(false, Policy.MayShow(@"C:\Windows\System32\Taskmgr.exe", win, dirs), "task manager");
        Is(true, Policy.MayShow(@"C:\Windows\System32\osk.exe", win, dirs), "screen keyboard");
        Is(true, Policy.MayShow(@"C:\Program Files\Common Files\microsoft shared\ink\TabTip.exe", win, dirs), "touch keyboard");
        Is(false, Policy.MayShow(@"C:\Users\S7\Downloads\osk.exe", win, dirs), "fake keyboard");
        Is(true, Policy.MayShow(null, win, dirs), "protected process");

        string home = "https://s7robotics.online/tablet/";
        Is(true, Policy.IsHome("https://s7robotics.online/tablet/", home), "home");
        Is(true, Policy.IsHome("https://s7robotics.online/tablet/index.html?x=1", home), "home page");
        Is(false, Policy.IsHome("https://s7robotics.online/login", home), "CRM");
        Is(false, Policy.IsHome("https://s7robotics.online.evil.com/tablet/", home), "similar host");
        Is(false, Policy.IsHome("http://s7robotics.online/tablet/", home), "http");
        Is(true, Policy.IsWeb("https://www.youtube.com/"), "web");
        Is(false, Policy.IsWeb("file:///C:/Windows/System32/cmd.exe"), "file");
        Is(false, Policy.IsWeb("ms-settings:"), "settings");

        Is(true, Policy.MayReopen(true, false, 3), "crashed at once");
        Is(false, Policy.MayReopen(true, true, 3), "second crash");
        Is(false, Policy.MayReopen(true, false, 40), "closed later");
        Is(false, Policy.MayReopen(false, false, 3), "not ours");

        Is(true, Policy.IsPin("1234"), "pin 4");
        Is(false, Policy.IsPin("123"), "pin 3");
        Is(false, Policy.IsPin("123456789"), "pin 9");
        Is(false, Policy.IsPin("12a4"), "pin letters");
        string h = Policy.HashPin("4821");
        Is(false, h.Contains("4821"), "pin is not stored");
        Is(true, Policy.CheckPin("4821", h + "\r\n"), "right pin");
        Is(false, Policy.CheckPin("4822", h), "wrong pin");
        Is(false, Policy.CheckPin("4821", ""), "no pin set");
        Is(false, Policy.CheckPin("4821", "x:y"), "broken file");
        Is(false, h == Policy.HashPin("4821"), "own salt");
        Is(0, Policy.PinWait(4), "4 tries");
        Is(60, Policy.PinWait(5), "5 tries");

        Console.WriteLine("PolicyTest: " + ok + " ok, " + bad + " failed");
        return bad;
    }
}
