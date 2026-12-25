package kz.s7robotics.tablet;

import java.util.Collection;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** What the tablet may open. Pure Java, so it is checked on the plain JDK (test/PolicyTest.java). */
public final class Policy {
    private Policy() {}

    private static final Pattern ID = Pattern.compile("[?&]id=([A-Za-z0-9_.]+)");

    /** The LEGO app the mentor asked for: the exact id, or the installed LEGO app with the same keyword (SPIKE and EV3 have had several ids). */
    public static String resolvePackage(String wanted, Collection<String> installed) {
        if (wanted == null || installed == null) return null;
        if (installed.contains(wanted)) return wanted;
        String key = keyword(wanted);
        if (key == null) return null;
        for (String p : installed) {
            String l = p.toLowerCase(Locale.ROOT);
            if (l.contains("lego") && l.contains(key)) return p;
        }
        return null;
    }

    /** Package id behind a Play Market link (market://, intent://…scheme=market, play.google.com), else null. */
    public static String marketTarget(String url) {
        if (url == null) return null;
        String l = url.toLowerCase(Locale.ROOT);
        boolean market = l.startsWith("market://")
                || (l.startsWith("intent://") && l.contains("scheme=market"))
                || l.startsWith("https://play.google.com/store/apps/details");
        if (!market) return null;
        Matcher m = ID.matcher(url);
        return m.find() ? m.group(1) : null;
    }

    public static boolean isWeb(String url) {
        if (url == null) return false;
        String l = url.toLowerCase(Locale.ROOT);
        return l.startsWith("http://") || l.startsWith("https://");
    }

    /** Only the LEGO coding apps may be started from the tablet. */
    public static boolean isAllowedApp(String pkg) {
        if (pkg == null) return false;
        String l = pkg.toLowerCase(Locale.ROOT);
        return l.contains("lego") && keyword(l) != null;
    }

    // ---------- classroom commands ----------

    /**
     * Whether a screen from the server is a new command. The same screen comes again after every reconnect and every
     * check, and a slow answer may bring an older one: neither may switch the tablet. The time (ISO, server clock)
     * covers a number that went back, e.g. after a database restore.
     */
    public static boolean isNew(long lastSeq, String lastAt, long seq, String at) {
        if (seq > lastSeq) return true;
        return at != null && lastAt != null && !lastAt.isEmpty() && at.compareTo(lastAt) > 0;
    }

    private static final Pattern YOUTUBE = Pattern.compile(
            "^https?://(?:(?:www|m|music)\\.)?(?:youtube\\.com/(?:watch\\?(?:[^#]*&)?v=|shorts/|embed/|live/)|youtu\\.be/)([\\w-]{11})");

    /** The page plays these itself (the same rule as youtubeId in tablet/index.html). */
    public static boolean isYoutubeVideo(String url) {
        return url != null && YOUTUBE.matcher(url).find();
    }

    /** Address to open right away for this screen, or null when the S7 page shows it. */
    public static String linkToOpen(String type, String url) {
        return "link".equals(type) && isWeb(url) && !isYoutubeVideo(url) ? url : null;
    }

    /** Clear-text http is refused by the app, almost every site answers on https as well. */
    public static String https(String url) {
        return url != null && url.regionMatches(true, 0, "http://", 0, 7) ? "https://" + url.substring(7) : url;
    }

    // ---------- timer, rest, updates ----------

    /** Milliseconds until the class timer is over (both times are the server clock), 0 or less when it already is. */
    public static long timerLeftMs(long startedAt, long seconds, long serverNow) {
        return startedAt + seconds * 1000 - serverNow;
    }

    /** Whether the screen may go off by itself: 20 quiet minutes while the tablet waits, a whole lesson on anything else. */
    public static boolean mayRest(String screenType, boolean timerRuns, long quietMs) {
        if (timerRuns) return false;
        return quietMs >= ("idle".equals(screenType) ? 20 : 90) * 60_000L;
    }

    /** A quiet moment for a silent update: nobody is working and nothing was sent for 10 minutes. */
    public static boolean mayUpdate(String screenType, boolean timerRuns, boolean screenOn, long quietMs) {
        if (timerRuns) return false;
        return !screenOn || "idle".equals(screenType) && quietMs >= 10 * 60_000L;
    }

    public static boolean isNewer(int installed, int offered) {
        return offered > installed;
    }

    /** How long the PIN stays closed after wrong tries: nothing for the first 4, then 1 minute after each. */
    public static long pinWaitMs(int wrongTries) {
        return wrongTries < 5 ? 0 : 60_000;
    }

    /** 'wedo', 'spike' or 'ev3' for a LEGO app, else null. */
    static String keyword(String pkg) {
        String l = pkg.toLowerCase(Locale.ROOT);
        if (l.contains("wedo")) return "wedo";
        if (l.contains("spike")) return "spike";
        if (l.contains("ev3")) return "ev3";
        return null;
    }

    /**
     * WeDo 2.0 on Android 16 sometimes crashes about 3 seconds after its start and opens well the second time. S7 in front
     * again so soon, without «Домой» or a new command (they clear the start), means that: open it once more, only once.
     */
    public static boolean mayReopen(boolean appStarted, boolean reopened, long sinceStartMs) {
        return appStarted && !reopened && sinceStartMs >= 0 && sinceStartMs <= 15_000;
    }
}
