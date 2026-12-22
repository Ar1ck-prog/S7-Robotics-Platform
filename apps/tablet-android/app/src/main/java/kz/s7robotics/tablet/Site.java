package kz.s7robotics.tablet;

import java.net.URI;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Set;

/**
 * The one site the mentor's link opened: its host and subdomains. A short link may still redirect to the real site while
 * it is opening (add), after that every other address is refused. Pure Java, checked in test/PolicyTest.java.
 */
public final class Site {
    private final Set<String> hosts = new LinkedHashSet<>();
    /** YouTube never adopts other hosts: a tap on an advert must not lead out of it. */
    private final boolean fixed;

    private Site(boolean fixed) {
        this.fixed = fixed;
    }

    /** Site of a link shown by the mentor, or null when there is nothing to open. */
    public static Site of(String url) {
        String h = host(url);
        if (h == null) return null;
        boolean youtube = under(h, "youtube.com") || under(h, "youtu.be") || under(h, "youtube-nocookie.com");
        Site s = new Site(youtube);
        if (youtube) {
            s.hosts.add("youtube.com");
            s.hosts.add("youtu.be");
            s.hosts.add("youtube-nocookie.com");
        } else {
            s.hosts.add(h);
        }
        return s;
    }

    public boolean allows(String url) {
        String h = host(url);
        if (h == null) return false;
        for (String base : hosts) if (under(h, base)) return true;
        return false;
    }

    /** The address the mentor's link redirected to. Returns whether it may be opened. */
    public boolean add(String url) {
        String h = host(url);
        if (h == null || fixed) return allows(url);
        hosts.add(h);
        return true;
    }

    private static boolean under(String host, String base) {
        return host.equals(base) || host.endsWith("." + base);
    }

    /** Lower-case host without «www.» / «m.»; null for anything that is not a plain http(s) address. */
    static String host(String url) {
        if (!Policy.isWeb(url)) return null;
        try {
            // only the authority: the rest of a real-world address is often not a valid java.net.URI
            String a = url.substring(url.indexOf("://") + 3).split("[/?#\\\\]", 2)[0];
            String h = new URI("https://" + a).getHost();
            if (h == null) return null;
            h = h.toLowerCase(Locale.ROOT);
            if (h.endsWith(".")) h = h.substring(0, h.length() - 1);
            for (String p : new String[]{"www.", "m."}) {
                if (h.startsWith(p) && h.indexOf('.', p.length()) > 0) h = h.substring(p.length());
            }
            return h.isEmpty() ? null : h;
        } catch (Exception e) {
            return null;
        }
    }
}
