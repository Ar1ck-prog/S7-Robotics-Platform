import kz.s7robotics.tablet.Policy;
import kz.s7robotics.tablet.Site;
import java.util.Arrays;
import java.util.List;

/** Plain-JDK checks for Policy (no device, no JUnit download). Run: ./test.sh */
public class PolicyTest {
    static int n = 0;

    static void eq(Object want, Object got, String what) {
        n++;
        if (want == null ? got != null : !want.equals(got)) {
            System.out.println("FAIL " + what + ": want " + want + ", got " + got);
            System.exit(1);
        }
    }

    public static void main(String[] a) {
        List<String> installed = Arrays.asList("com.android.chrome", "com.lego.education.wedo", "com.lego.education.spikeprime");
        eq("com.lego.education.wedo", Policy.resolvePackage("com.lego.education.wedo", installed), "exact id");
        eq("com.lego.education.spikeprime", Policy.resolvePackage("com.lego.education.spike", installed), "spike under another id");
        eq("com.lego.education.spikenext", Policy.resolvePackage("com.lego.education.spikenext",
                Arrays.asList("com.lego.education.spike", "com.lego.education.spikenext")), "current SPIKE before SPIKE Legacy");
        eq("com.lego.education.spike", Policy.resolvePackage("com.lego.education.spikenext",
                Arrays.asList("com.lego.education.spike")), "only SPIKE Legacy installed");
        eq(null, Policy.resolvePackage("com.lego.education.spike", Arrays.asList("com.android.chrome")), "spike missing");
        eq(null, Policy.resolvePackage("com.android.settings", installed), "not a lego app");

        eq("com.lego.education.wedo", Policy.marketTarget("market://details?id=com.lego.education.wedo"), "market details");
        eq("com.lego.education.spike", Policy.marketTarget("market://launch?id=com.lego.education.spike"), "market launch");
        eq("com.lego.education.wedo", Policy.marketTarget(
                "intent://launch?id=com.lego.education.wedo#Intent;scheme=market;package=com.android.vending;S.browser_fallback_url=x;end"), "intent market");
        eq("com.lego.education.spike", Policy.marketTarget(
                "https://play.google.com/store/apps/details?id=com.lego.education.spike&launch=true"), "play https");
        eq(null, Policy.marketTarget("https://s7robotics.online/tablet/"), "plain page");
        eq(null, Policy.marketTarget("intent://scan/#Intent;scheme=zxing;end"), "intent without id");

        eq(true, Policy.isWeb("https://s7robotics.online/tablet/"), "https is web");
        eq(true, Policy.isWeb("HTTP://example.com"), "http is web");
        eq(false, Policy.isWeb("tel:123"), "tel is not web");
        eq(false, Policy.isWeb("intent://x#Intent;end"), "intent is not web");
        eq(false, Policy.isWeb(null), "null is not web");

        eq(true, Policy.isAllowedApp("com.lego.education.wedo"), "wedo allowed");
        eq(true, Policy.isAllowedApp("com.lego.education.spikeprime"), "spike allowed");
        eq(true, Policy.isAllowedApp("com.lego.education.ev3classroom"), "ev3 allowed");
        eq("com.lego.education.ev3classroom", Policy.resolvePackage("com.lego.education.ev3classroom",
                Arrays.asList("com.lego.education.wedo", "com.lego.education.ev3classroom")), "ev3 exact id");
        eq(null, Policy.resolvePackage("com.lego.education.ev3classroom", Arrays.asList("com.lego.education.wedo", "com.lego.education.spikenext")), "no ev3: not another app");
        eq(false, Policy.isAllowedApp("com.android.settings"), "settings blocked");
        eq(false, Policy.isAllowedApp("com.google.android.youtube"), "youtube blocked");
        eq(false, Policy.isAllowedApp(null), "null blocked");
        switching();
        links();
        long min = 60_000;
        eq(300_000L, Policy.timerLeftMs(1_000_000, 600, 1_300_000), "half of a 10 minute timer");
        eq(true, Policy.timerLeftMs(1_000_000, 60, 1_100_000) < 0, "timer is over");
        eq(false, Policy.mayRest("idle", false, 19 * min), "waiting: not yet");
        eq(true, Policy.mayRest("idle", false, 20 * min), "waiting: the screen goes off");
        eq(false, Policy.mayRest("idle", true, 60 * min), "never while the timer runs");
        eq(false, Policy.mayRest("material", false, 45 * min), "children build by one slide for a long time");
        eq(true, Policy.mayRest("material", false, 90 * min), "a slide forgotten after the lesson");
        eq(true, Policy.mayUpdate("idle", false, true, 10 * min), "update while waiting");
        eq(false, Policy.mayUpdate("idle", false, true, min), "no update right after a command");
        eq(false, Policy.mayUpdate("app", false, true, 60 * min), "no update while WeDo is open");
        eq(true, Policy.mayUpdate("app", false, false, 0), "screen off: update");
        eq(false, Policy.mayUpdate("idle", true, false, 60 * min), "no update while the timer runs");
        eq(true, Policy.mayReopen(true, false, 3_700), "WeDo crashed right after the start");
        eq(false, Policy.mayReopen(true, true, 3_700), "crashed again: no endless loop");
        eq(false, Policy.mayReopen(false, false, 3_700), "«Домой» or a command");
        eq(false, Policy.mayReopen(true, false, 16_000), "the child has worked in it");
        eq(true, Policy.isNewer(3, 4), "newer");
        eq(false, Policy.isNewer(3, 3), "same version");
        eq(false, Policy.isNewer(3, 0), "broken version.json");
        System.out.println("PolicyTest: " + n + " checks ok");
    }

    /** A command switches the tablet once, whatever the connection repeats. */
    static void switching() {
        String t5 = "2026-12-22T10:00:05.000Z", t6 = "2026-12-22T10:00:06.000Z";
        eq(true, Policy.isNew(5, t5, 6, t6), "next command");
        eq(false, Policy.isNew(6, t6, 6, t6), "the same screen after a reconnect");
        eq(false, Policy.isNew(6, t6, 5, t5), "a late answer with an older screen");
        eq(true, Policy.isNew(5, t5, 9, t6), "commands missed while offline: the latest one counts");
        eq(true, Policy.isNew(40, t5, 12, t6), "number went back after a database restore, time is newer");
        eq(false, Policy.isNew(0, "", 0, ""), "nothing was ever shown");
        eq(true, Policy.isNew(0, "", 1, t5), "first command after pairing");

        eq("https://scratch.mit.edu/projects/1", Policy.linkToOpen("link", "https://scratch.mit.edu/projects/1"), "a link opens at once");
        eq(null, Policy.linkToOpen("link", "https://www.youtube.com/watch?v=abcdefghijk"), "a YouTube video stays on the S7 page");
        eq(null, Policy.linkToOpen("link", "https://youtu.be/abcdefghijk?t=5"), "short YouTube link too");
        eq(null, Policy.linkToOpen("link", "https://youtube.com/shorts/abcdefghijk"), "shorts too");
        eq(null, Policy.linkToOpen("material", ""), "a slide is on the S7 page");
        eq(null, Policy.linkToOpen("link", "javascript:alert(1)"), "not a web address");

        eq(0L, Policy.pinWaitMs(4), "four wrong PINs: no pause");
        eq(60000L, Policy.pinWaitMs(5), "fifth wrong PIN: a minute");
    }

    /** Only the site of the mentor's link. */
    static void links() {
        Site s = Site.of("https://www.example.kz/game?x=1");
        eq(true, s.allows("https://example.kz/next"), "same site without www");
        eq(true, s.allows("http://play.example.kz/"), "its subdomain");
        eq(true, s.allows("https://EXAMPLE.kz:443/a b|c"), "case, port, odd characters");
        eq(false, s.allows("https://google.com/?q=example.kz"), "another site with the name in the address");
        eq(false, s.allows("https://example.kz.evil.com/"), "the name as a prefix");
        eq(false, s.allows("https://notexample.kz/"), "the name as a suffix");
        eq(false, s.allows("https://example.kz@evil.com/"), "the name as a login");
        eq(false, s.allows("https://evil.com\\@example.kz/"), "backslash trick");
        eq(false, s.allows("intent://example.kz#Intent;end"), "not http");
        eq(false, s.allows(null), "null");

        Site shortLink = Site.of("https://bit.ly/abc");
        eq(false, shortLink.allows("https://real.site/"), "short link: other sites closed");
        eq(true, shortLink.add("https://real.site/"), "redirect while opening");
        eq(true, shortLink.allows("https://real.site/2"), "then the real site is open");
        eq(false, shortLink.allows("https://third.site/"), "and nothing else");

        Site yt = Site.of("https://youtu.be/abcdefghijk");
        eq(true, yt.allows("https://www.youtube.com/watch?v=abcdefghijk"), "YouTube on its own hosts");
        eq(true, yt.allows("https://m.youtube.com/"), "mobile YouTube");
        eq(false, yt.add("https://ads.example.com/"), "an advert does not lead out of YouTube");
        eq(null, Site.of("tel:123"), "no site for tel:");

        Site docs = Site.of("https://docs.google.com/viewer?url=https%3A%2F%2Fle-www-live-s.legocdn.com%2Fa.pdf&embedded=true");
        eq(true, docs.allows("https://docs.google.com/viewerng/viewer?url=x"), "PDF viewer");
        eq(false, docs.allows("https://www.google.com/search?q=games"), "but not Google search");

        eq("https://a.kz/x", Policy.https("http://a.kz/x"), "http becomes https");
        eq("https://a.kz/x", Policy.https("https://a.kz/x"), "https stays");
    }
}
