package kz.s7robotics.tablet;

import java.util.Collection;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** What the tablet may open. Pure Java, so it is checked on the plain JDK (test/PolicyTest.java). */
public final class Policy {
    private Policy() {}

    private static final Pattern ID = Pattern.compile("[?&]id=([A-Za-z0-9_.]+)");

    /** The LEGO app the mentor asked for: the exact id, or the installed LEGO app with the same keyword (SPIKE has had several ids). */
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

    private static String keyword(String pkg) {
        String l = pkg.toLowerCase(Locale.ROOT);
        if (l.contains("wedo")) return "wedo";
        if (l.contains("spike")) return "spike";
        return null;
    }
}
