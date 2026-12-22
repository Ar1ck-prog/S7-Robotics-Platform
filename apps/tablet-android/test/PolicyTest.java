import kz.s7robotics.tablet.Policy;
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
        eq(false, Policy.isAllowedApp("com.android.settings"), "settings blocked");
        eq(false, Policy.isAllowedApp("com.google.android.youtube"), "youtube blocked");
        eq(false, Policy.isAllowedApp(null), "null blocked");
        System.out.println("PolicyTest: " + n + " checks ok");
    }
}
