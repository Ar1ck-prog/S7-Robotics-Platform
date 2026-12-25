package kz.s7robotics.tablet;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.provider.Settings;
import android.util.Log;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

/**
 * Home screen of a classroom tablet: the S7 tablet page full screen, WeDo / SPIKE started directly,
 * links and games inside the app with «Назад к уроку», and (as device owner) lock task mode.
 * New commands of the mentor come from LinkService, also while WeDo / SPIKE is in front.
 */
public class MainActivity extends Activity {
    static final String HOME = BuildConfig.HOME; // https://s7robotics.online/tablet/
    static final String ORIGIN = HOME.substring(0, HOME.indexOf('/', 8));
    /** Reads the pairing token of the S7 page; asked only while our own page is open, other sites never see it. */
    private static final String READ_TOKEN = "(function(){try{return localStorage.getItem('s7.tablet')||''}catch(e){return ''}})()";
    private static final long HOLD_MS = 3000, UNLOCK_MS = 10 * 60 * 1000, RETRY_MS = 5000, REDIRECT_MS = 10_000, PANEL_MS = 2 * 60 * 1000;

    /** True while S7 is in front. */
    static volatile boolean resumed;
    private static MainActivity current;
    /** A command that came before the page was ready. */
    private static JSONObject waiting;
    /** The LEGO app started last and when (elapsedRealtime); null: closed with «Домой» or replaced by a command. */
    private static String startedApp;
    private static long startedAt;
    private static boolean reopened;

    private final Handler ui = new Handler(Looper.getMainLooper());
    private WebView web;
    private TextView back;
    private FrameLayout root;
    private View customView;
    private Panel panel;
    /** «Sleep» on a tablet that may not turn its screen off by itself. */
    private View darkness;
    private WebChromeClient.CustomViewCallback customCallback;
    private SharedPreferences prefs;
    private float downX, downY;
    private boolean holding;
    /** The site of the mentor's current link; null: only the S7 page. */
    private Site site;
    /** Until then a short link may redirect to its real site; a touch on the page ends it. */
    private long linkOpeningUntil;
    private boolean homeReady;
    private String failed;
    /** The page being loaded has already failed; Android may still report it as «finished». */
    private boolean broken;
    private final Runnable retry = this::reloadFailed;
    private final Runnable forgetPanel = this::closePanel;
    private final Runnable reopen = this::reopenApp;
    private final Runnable askPin = () -> { holding = false; pinDialog(); };

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        prefs = prefs(this);
        Kiosk.setUp(this); // the first start as device owner makes S7 the home screen
        if (Kiosk.isHome(this) && !getIntent().hasCategory(Intent.CATEGORY_HOME)) {
            // Android keeps the home screen apart from an ordinary start (icon, adb): two copies of S7. Leave only the home one.
            bringToFront(this);
            finish();
            return;
        }
        current = this;
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        root = new FrameLayout(this);
        root.setBackgroundColor(Panel.SKY);
        back = pill("←  Сабаққа қайту · К уроку");
        back.setOnClickListener(v -> {
            ui.removeCallbacks(retry);
            web.loadUrl(HOME);
        });
        back.setVisibility(View.GONE);
        FrameLayout.LayoutParams bp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP | Gravity.START);
        bp.setMargins(dp(16), dp(16), 0, 0);
        root.addView(back, bp);
        setContentView(root);
        setSite(lastScreen());
        buildWeb();
        web.loadUrl(HOME);

        if (Build.VERSION.SDK_INT >= 33) {
            // Android 13+ (and always from 16 with targetSdk 36): Back never leaves the app
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::goBack);
        }
    }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    private void buildWeb() {
        web = new WebView(this);
        web.setBackgroundColor(Panel.SKY); // no white flash while the page loads
        root.addView(web, 0, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setSupportMultipleWindows(false); // target=_blank opens here, not in a browser
        s.setUserAgentString(s.getUserAgentString() + " S7Tablet/" + BuildConfig.VERSION_NAME);
        web.addJavascriptInterface(new Bridge(), "S7Android");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
    }

    @Override
    protected void onResume() {
        super.onResume();
        resumed = true;
        immersive();
        LinkService.start(this);
        Kiosk.setUp(this); // WeDo / SPIKE may have been installed since
        relockIfDue();
        ui.removeCallbacks(reopen);
        if (startedApp != null) ui.postDelayed(reopen, 700); // let Android finish closing the crashed one
    }

    /** «Домой», or S7 called to the front: the app was not closed by a crash. */
    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        appStarted(null);
    }

    @Override
    protected void onPause() {
        ui.removeCallbacks(reopen);
        resumed = false;
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        ui.removeCallbacksAndMessages(null);
        if (current == this) {
            current = null;
            resumed = false;
        }
        if (web != null) web.destroy();
        super.onDestroy();
    }

    // ---------- commands from LinkService ----------

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("s7", Context.MODE_PRIVATE);
    }

    static Intent intent(Context c) {
        Intent i = Kiosk.isHome(c) ? Kiosk.homeIntent().setPackage(c.getPackageName()) : new Intent(c, MainActivity.class);
        return i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    }

    /** Allowed from the background for a device owner, and for others with «Поверх других приложений». */
    static void bringToFront(Context c) {
        try {
            c.startActivity(intent(c));
        } catch (RuntimeException e) {
            Log.w(LinkService.TAG, "bring to front", e);
        }
    }

    /** Main thread. Black page and no «keep screen on»: Android itself turns the screen off after its timeout. */
    static void dark(boolean on) {
        MainActivity a = current;
        if (a == null || on == (a.darkness != null)) return;
        if (on) {
            a.closePanel();
            a.darkness = new View(a);
            a.darkness.setBackgroundColor(Color.BLACK);
            a.darkness.setOnClickListener(v -> dark(false));
            a.root.addView(a.darkness, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            if (!resumed) bringToFront(a);
        } else {
            a.root.removeView(a.darkness);
            a.darkness = null;
        }
        WindowManager.LayoutParams p = a.getWindow().getAttributes();
        p.screenBrightness = on ? 0.01f : WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE;
        a.getWindow().setAttributes(p);
        if (on) a.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else a.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    /** Main thread. A page that hangs, or a site instead of it: open the lesson again. */
    static void refresh() {
        if (current != null) current.web.loadUrl(HOME);
    }

    /** Main thread. fresh: a new command of the mentor, not the screen that was there before. */
    static void deliver(JSONObject screen, boolean fresh) {
        if (current != null) current.show(screen, fresh);
        else if (fresh) waiting = screen;
    }

    private void show(JSONObject s, boolean fresh) {
        setSite(s);
        if (!fresh) return; // the page has it already
        hideCustom();
        ui.removeCallbacks(retry);
        String link = Policy.linkToOpen(s.optString("type"), s.optString("url"));
        if (link != null) {
            waiting = null;
            linkOpeningUntil = SystemClock.elapsedRealtime() + REDIRECT_MS;
            web.loadUrl(Policy.https(link));
        } else if (homeReady && isHome(web.getUrl())) {
            waiting = null;
            web.evaluateJavascript("window.S7Screen&&S7Screen(" + s.toString().replace("\u2028", " ").replace("\u2029", " ") + ")", null);
        } else {
            waiting = null; // the page asks for the current screen itself when it opens
            web.loadUrl(HOME);
        }
    }

    private JSONObject lastScreen() {
        try {
            return new JSONObject(prefs.getString("screen", "{}"));
        } catch (JSONException e) {
            return new JSONObject();
        }
    }

    private void setSite(JSONObject s) {
        site = "link".equals(s.optString("type")) ? Site.of(s.optString("url")) : null;
    }

    /** The page was paired, unpaired or just opened: LinkService needs the same token. */
    private void readToken() {
        if (!isHome(web.getUrl())) return;
        web.evaluateJavascript(READ_TOKEN, v -> {
            String t = v == null ? "" : v.replace("\"", "");
            if (t.matches("[A-Za-z0-9_-]{16,200}")) LinkService.setToken(this, t);
            else if (t.isEmpty()) LinkService.setToken(this, null);
        });
    }

    @Override
    public void onWindowFocusChanged(boolean focus) {
        super.onWindowFocusChanged(focus);
        if (focus) immersive();
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        goBack();
    }

    private void goBack() {
        if (panelOpen()) {
            closePanel();
        } else if (customView != null) {
            hideCustom();
        } else if (web.canGoBack()) {
            web.goBack();
        } else if (!isHome(web.getUrl())) {
            ui.removeCallbacks(retry);
            web.loadUrl(HOME);
        }
    }

    /** Hold the top-left corner for 3 s → PIN → mentor menu. Touches still reach the page. */
    @Override
    public boolean dispatchTouchEvent(MotionEvent e) {
        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                LinkService.lastActive = SystemClock.elapsedRealtime();
                if (panelOpen()) {
                    ui.removeCallbacks(forgetPanel);
                    ui.postDelayed(forgetPanel, PANEL_MS);
                    break; // the panel is already here, no holding for it
                }
                downX = e.getX();
                downY = e.getY();
                if (!isHome(web.getUrl())) linkOpeningUntil = 0;
                holding = downX < dp(96) && downY < dp(96);
                if (holding) ui.postDelayed(askPin, HOLD_MS);
                break;
            case MotionEvent.ACTION_MOVE:
                if (holding && (Math.abs(e.getX() - downX) > dp(24) || Math.abs(e.getY() - downY) > dp(24))) cancelHold();
                break;
            case MotionEvent.ACTION_UP:
            case MotionEvent.ACTION_CANCEL:
            case MotionEvent.ACTION_POINTER_DOWN:
                cancelHold();
                break;
            default:
                break;
        }
        return super.dispatchTouchEvent(e);
    }

    private void cancelHold() {
        holding = false;
        ui.removeCallbacks(askPin);
    }

    // ---------- apps ----------

    /** Main thread. null: nothing to open again. */
    static void appStarted(String pkg) {
        startedApp = pkg;
        startedAt = SystemClock.elapsedRealtime();
        reopened = false;
        if (current != null) current.ui.removeCallbacks(current.reopen);
    }

    private void reopenApp() {
        String pkg = startedApp;
        startedApp = null;
        if (!resumed || !Policy.mayReopen(pkg != null, reopened, SystemClock.elapsedRealtime() - startedAt)) return;
        Log.i(LinkService.TAG, "closed by itself, open again: " + pkg);
        if (launch(pkg)) reopened = true; // launch() counts it as a new start
    }

    /** Start WeDo / SPIKE. Returns false when it is not a LEGO app or not installed. */
    boolean launch(String wanted) {
        String pkg = Kiosk.resolve(this, wanted);
        if (pkg == null) {
            toast(Policy.isAllowedApp(wanted) ? "Приложение не установлено на этом планшете" : "Это приложение закрыто");
            return false;
        }
        Intent i = getPackageManager().getLaunchIntentForPackage(pkg);
        if (i == null) return false;
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        Device.radiosOn(this);
        try {
            startActivity(i);
            LinkService.opened = Policy.keyword(pkg);
            appStarted(pkg);
            return true;
        } catch (RuntimeException e) {
            toast("Не удалось открыть приложение");
            return false;
        }
    }

    final class Bridge {
        @JavascriptInterface
        public boolean openApp(String pkg) {
            boolean ok = Policy.isAllowedApp(pkg) && Kiosk.resolve(MainActivity.this, pkg) != null;
            ui.post(() -> launch(pkg)); // on failure it shows the reason
            return ok;
        }

        /** WeDo / SPIKE start from LinkService, once per command: the page must not start them itself. */
        @JavascriptInterface
        public boolean auto() {
            return true;
        }

        /** The page saved or dropped its pairing token. */
        @JavascriptInterface
        public void paired() {
            ui.post(MainActivity.this::readToken);
        }

        @JavascriptInterface
        public String version() {
            return BuildConfig.VERSION_NAME;
        }

        /** 1.2+: sleep, volume, update and the sounds are done by LinkService, not by the page. */
        @JavascriptInterface
        public boolean commands() {
            return true;
        }

        /** For the bar at the bottom: the system one is hidden. */
        @JavascriptInterface
        public String battery() {
            int[] b = Device.battery(MainActivity.this);
            return "{\"level\":" + b[0] + ",\"charging\":" + (b[1] == 1) + "}";
        }

        /** Which LEGO apps the page may offer while there is no connection. */
        @JavascriptInterface
        public String installed() {
            StringBuilder s = new StringBuilder();
            for (String app : Kiosk.APPS) if (Kiosk.resolve(MainActivity.this, app) != null) s.append(Policy.keyword(app)).append(' ');
            return s.toString().trim();
        }
    }

    // ---------- web ----------

    private static boolean isHome(String url) {
        return url != null && url.startsWith(HOME);
    }

    final class Client extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            String url = r.getUrl().toString();
            String target = Policy.marketTarget(url);
            if (target != null) {
                if (Policy.isAllowedApp(target)) launch(target);
                return true;
            }
            if (!Policy.isWeb(url)) return true; // tel:, intent:, mailto:, other apps — never leave
            if (!r.isForMainFrame() || isHome(url)) return false;
            if (site != null && site.allows(url)) {
                if (isHome(v.getUrl())) linkOpeningUntil = SystemClock.elapsedRealtime() + REDIRECT_MS;
                if (Policy.https(url).equals(url)) return false;
                v.loadUrl(Policy.https(url));
                return true;
            }
            boolean opening = SystemClock.elapsedRealtime() < linkOpeningUntil && (r.isRedirect() || !r.hasGesture());
            if (site != null && opening && site.add(url)) return false; // short link → the real site
            toast("Можно открыть только сайт, который показал ментор");
            return true;
        }

        /** Second barrier for the ways a page can go elsewhere without asking (a form, Back to an older link). */
        @Override
        public void onPageStarted(WebView v, String url, Bitmap icon) {
            homeReady = false;
            if (Policy.isWeb(url)) broken = false; // a new try; our own «no connection» page is not one
            if (!Policy.isWeb(url) || isHome(url)) return;
            if (site != null && site.allows(url)) return;
            v.stopLoading();
            v.post(() -> v.loadUrl(HOME));
        }

        @Override
        public void onPageFinished(WebView v, String url) {
            if (!isHome(url) || broken) return; // after an error it must not cancel the next try
            homeReady = true;
            failed = null;
            linkOpeningUntil = 0;
            v.clearHistory(); // Back never returns to an older link
            readToken();
            if (waiting != null) show(waiting, true);
        }

        @Override
        public void doUpdateVisitedHistory(WebView v, String url, boolean reload) {
            boolean error = !Policy.isWeb(url); // our own «no connection» page
            back.setVisibility(isHome(error ? failed == null ? HOME : failed : url) ? View.GONE : View.VISIBLE);
        }

        @Override
        public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError err) {
            if (!r.isForMainFrame()) return;
            failed = r.getUrl().toString();
            broken = true;
            v.loadDataWithBaseURL(null, offlinePage(isHome(failed)), "text/html", "utf-8", null);
            ui.removeCallbacks(retry);
            ui.postDelayed(retry, RETRY_MS);
        }

        /** Android took the page's memory while WeDo / SPIKE was in front: build the page again, do not crash. */
        @Override
        public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
            if (v != web) return true;
            hideCustom();
            root.removeView(v);
            v.destroy();
            homeReady = false;
            buildWeb();
            web.loadUrl(HOME);
            return true;
        }
    }

    /** Our own page for «no connection»: the lesson may go on in WeDo / SPIKE. */
    private String offlinePage(boolean home) {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        try (InputStream in = getAssets().open("offline.html")) {
            byte[] buf = new byte[8192];
            for (int n = in.read(buf); n > 0; n = in.read(buf)) b.write(buf, 0, n);
        } catch (IOException e) {
            return "";
        }
        StringBuilder apps = new StringBuilder();
        if (home && Kiosk.resolve(this, Kiosk.WEDO) != null) apps.append("<button onclick=\"S7Android.openApp('").append(Kiosk.WEDO).append("')\">WeDo 2.0</button>");
        if (home && Kiosk.resolve(this, Kiosk.SPIKE) != null) apps.append("<button class=\"y\" onclick=\"S7Android.openApp('").append(Kiosk.SPIKE).append("')\">SPIKE</button>");
        if (home && Kiosk.resolve(this, Kiosk.EV3) != null) apps.append("<button class=\"r\" onclick=\"S7Android.openApp('").append(Kiosk.EV3).append("')\">EV3</button>");
        return new String(b.toByteArray(), StandardCharsets.UTF_8)
                .replace("{TITLE}", home ? "Интернет жоқ<br>Нет интернета" : "Сайт ашылмады<br>Сайт не открылся")
                .replace("{TEXT}", "Қайта қосылып жатырмыз. Подключаемся сами, ничего нажимать не нужно.")
                .replace("{APPS}", apps);
    }

    private void reloadFailed() {
        if (failed != null) web.loadUrl(Policy.isWeb(failed) ? failed : HOME);
    }

    /** Element / video full screen inside the WebView (YouTube, the material viewer). */
    final class Chrome extends WebChromeClient {
        @Override
        public void onShowCustomView(View view, CustomViewCallback cb) {
            if (customView != null) {
                cb.onCustomViewHidden();
                return;
            }
            customView = view;
            customCallback = cb;
            root.addView(view, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            web.setVisibility(View.GONE);
            immersive();
        }

        @Override
        public void onHideCustomView() {
            hideCustom();
        }
    }

    private void hideCustom() {
        if (customView == null) return;
        root.removeView(customView);
        customView = null;
        web.setVisibility(View.VISIBLE);
        if (customCallback != null) customCallback.onCustomViewHidden();
        customCallback = null;
    }

    // ---------- mentor panel ----------

    private boolean panelOpen() {
        return panel != null;
    }

    private void closePanel() {
        if (panel == null) return;
        root.removeView(panel);
        panel = null;
        ui.removeCallbacks(forgetPanel);
        immersive();
    }

    private Panel openPanel() {
        closePanel();
        panel = new Panel(this, this::closePanel);
        root.addView(panel, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        ui.postDelayed(forgetPanel, PANEL_MS); // the mentor walked away: children must not find it open
        return panel;
    }

    private void pinDialog() {
        if (panelOpen()) return;
        if (prefs.getString("pin", null) == null) {
            newPin(true);
            return;
        }
        openPanel().pin("Меню ментора", "Введите PIN", typed -> {
            long wait = prefs.getLong("pinClosedUntil", 0) - SystemClock.elapsedRealtime();
            if (wait > 0 && wait <= Policy.pinWaitMs(Integer.MAX_VALUE)) return "Много неверных попыток. Подождите минуту";
            if (typed.isEmpty()) return "Введите PIN";
            if (sha(typed).equals(prefs.getString("pin", ""))) {
                prefs.edit().remove("pinWrong").remove("pinClosedUntil").apply();
                menu();
                return null;
            }
            int wrong = prefs.getInt("pinWrong", 0) + 1;
            prefs.edit().putInt("pinWrong", wrong).putLong("pinClosedUntil", SystemClock.elapsedRealtime() + Policy.pinWaitMs(wrong)).apply();
            return "Неверный PIN";
        });
    }

    /** Typed twice; the old PIN stays in force until the new one is saved. */
    private void newPin(boolean first) {
        openPanel().pin(first ? "Придумайте PIN ментора" : "Новый PIN", "От 4 до 8 цифр. Его не должны знать дети", typed -> {
            if (typed.length() < 4) return "Нужно от 4 до 8 цифр";
            openPanel().pin("Ещё раз", "Повторите тот же PIN", again -> {
                if (!again.equals(typed)) {
                    newPin(first);
                    toast("PIN не совпал, начните сначала");
                    return null;
                }
                prefs.edit().putString("pin", sha(typed)).apply();
                toast("PIN сохранён");
                menu();
                return null;
            });
            return null;
        });
    }

    private void menu() {
        boolean owner = Kiosk.isOwner(this), locked = Kiosk.isLocked(this);
        String name = prefs.getString("name", "");
        int[] b = Device.battery(this);
        Panel p = openPanel();
        p.menu(name.isEmpty() ? "Меню ментора" : name);
        boolean paired = prefs.getString("token", null) != null;
        p.chips(!paired ? "Не подключён к классу" : LinkService.online ? "На связи" : "Нет связи", !paired ? Panel.YELLOW : LinkService.online ? Panel.GREEN : Panel.RED,
                locked ? "Заблокирован" : owner ? "Блокировка снята" : "Без блокировки", locked ? Panel.GREEN : Panel.YELLOW,
                "Батарея " + b[0] + "%" + (b[1] == 1 ? ", заряжается" : ""), b[0] > 20 || b[1] == 1 ? Panel.SKY : Panel.RED,
                "Версия " + BuildConfig.VERSION_NAME, Panel.SKY);

        p.section("Урок");
        p.tile(R.drawable.ic_play, "WeDo 2.0", installed(Kiosk.WEDO), Panel.BLUE, () -> open(Kiosk.WEDO));
        p.tile(R.drawable.ic_play, "SPIKE", installed(Kiosk.SPIKE), Panel.YELLOW, () -> open(Kiosk.SPIKE));
        if (Kiosk.resolve(this, Kiosk.EV3) != null) p.tile(R.drawable.ic_play, "EV3 Classroom", "открыть", Panel.RED, () -> open(Kiosk.EV3)); // only a few tablets have it
        p.tile(R.drawable.ic_refresh, "Обновить экран", "если урок не открылся", Panel.SKY, () -> {
            closePanel();
            web.loadUrl(HOME);
        });
        p.tile(R.drawable.ic_volume, "Громкость", Device.volume(this) + "%", Panel.SKY, () -> {
            int v = Device.volume(this);
            Device.setVolume(this, v < 25 ? 30 : v < 55 ? 60 : v < 90 ? 100 : 0);
            Device.chime(this);
            menu();
        });

        p.section("Планшет");
        if (owner && locked) p.tile(R.drawable.ic_unlock, "Снять блокировку", "на 10 минут", Panel.SKY, () -> {
            closePanel();
            unlockFor();
        });
        if (owner && !locked) p.tile(R.drawable.ic_lock, "Заблокировать", null, Panel.GREEN, () -> {
            closePanel();
            lockNow();
        });
        p.tile(R.drawable.ic_wifi, "Wi‑Fi", null, Panel.SKY, () -> settings(new Intent(Settings.ACTION_WIFI_SETTINGS)));
        p.tile(R.drawable.ic_bluetooth, "Bluetooth", Device.bluetoothOn(this) ? "включён" : "выключен", Device.bluetoothOn(this) ? Panel.SKY : Panel.YELLOW, this::bluetooth);
        p.tile(R.drawable.ic_layers, "Play Маркет", "обновить SPIKE", Panel.SKY, this::openPlay);

        p.section("Настройка");
        if (!Settings.canDrawOverlays(this) && !owner) {
            p.tile(R.drawable.ic_layers, "Поверх других", "включите: нужно для переключения", Panel.YELLOW, () -> settings(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, self())));
        }
        if (!getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(getPackageName())) {
            p.tile(R.drawable.ic_battery, "Не выгружать S7", "экономия батареи", Panel.YELLOW, () -> settings(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, self())));
        }
        p.tile(R.drawable.ic_update, "Обновить S7", "проверить новую версию", Panel.SKY, () -> {
            toast("Проверяю…");
            Updater.check(this, this::toast);
        });
        p.tile(R.drawable.ic_key, "Сменить PIN", null, Panel.SKY, () -> newPin(false));
        p.tile(R.drawable.ic_tune, "Настройки S7", "батарея, автозапуск", Panel.SKY, () -> settings(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, self())));
        if (owner) p.tile(R.drawable.ic_power, "Отключить S7", "снять блокировку насовсем", Panel.SKY, this::confirmRelease);
    }

    private String installed(String app) {
        return Kiosk.resolve(this, app) == null ? "не установлен" : "открыть";
    }

    private void open(String app) {
        closePanel();
        launch(app);
    }

    private void bluetooth() {
        if (!Device.bluetoothOn(this) && Kiosk.isOwner(this)) {
            Device.radiosOn(this);
            toast("Включаю Bluetooth");
            ui.postDelayed(() -> { if (panelOpen()) menu(); }, 1500);
        } else {
            settings(new Intent(Settings.ACTION_BLUETOOTH_SETTINGS));
        }
    }

    private void unlockFor() {
        prefs.edit().putLong("unlockedUntil", SystemClock.elapsedRealtime() + UNLOCK_MS).apply();
        Kiosk.unlock(this);
        LinkService.start(this); // counts the 10 minutes, also while Settings is in front
        toast("Блокировка снята на 10 минут");
    }

    private void lockNow() {
        prefs.edit().remove("unlockedUntil").apply();
        Kiosk.lock(this);
    }

    static long unlockLeft(Context c) {
        long left = prefs(c).getLong("unlockedUntil", 0) - SystemClock.elapsedRealtime();
        return left <= UNLOCK_MS ? Math.max(0, left) : 0;
    }

    static void relockNow() {
        if (current != null) current.relockIfDue();
    }

    /** Lock unless the mentor's 10 minutes are still running (elapsedRealtime: a reboot ends them). */
    private void relockIfDue() {
        if (unlockLeft(this) > 0) return;
        prefs.edit().remove("unlockedUntil").apply();
        Kiosk.lock(this);
    }

    private void openPlay() {
        closePanel();
        LinkService.opened = "other";
        Intent i = getPackageManager().getLaunchIntentForPackage("com.android.vending");
        if (i == null) {
            toast("Play Маркет не найден");
            return;
        }
        if (Kiosk.isLocked(this)) unlockFor();
        startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
    }

    /** The way back to an ordinary tablet without a factory reset: drop device owner, the lock and the home screen binding. */
    private void confirmRelease() {
        openPanel().ask("Отключить S7-режим?",
                "Планшет станет обычным. Чтобы кнопка «Домой» открывала рабочий стол, потом удалите приложение S7. Снова включить блокировку можно только с компьютера по USB.",
                "Отключить", () -> {
                    closePanel();
                    prefs.edit().remove("unlockedUntil").apply();
                    Kiosk.release(this);
                    toast("S7-режим отключён");
                }, this::menu);
    }

    private Uri self() {
        return Uri.parse("package:" + getPackageName());
    }

    private void settings(Intent i) {
        closePanel();
        LinkService.opened = "other";
        if (Kiosk.isLocked(this)) unlockFor(); // system settings are outside the lock task
        try {
            startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (RuntimeException e) {
            toast("Настройки недоступны");
        }
    }

    // ---------- helpers ----------

    @SuppressWarnings("deprecation")
    private void immersive() {
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController c = getWindow().getInsetsController();
            if (c != null) {
                c.hide(WindowInsets.Type.systemBars());
                c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        } else {
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN);
        }
    }

    private TextView pill(String text) {
        TextView t = new TextView(this);
        t.setText(text);
        t.setTextColor(Color.WHITE);
        t.setTextSize(20);
        t.setPadding(dp(22), dp(12), dp(22), dp(12));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Panel.BLUE);
        bg.setCornerRadius(dp(28));
        t.setBackground(bg);
        t.setElevation(dp(6));
        return t;
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    private void toast(String s) {
        Toast.makeText(this, s, Toast.LENGTH_LONG).show();
    }

    private static String sha(String s) {
        try {
            byte[] h = MessageDigest.getInstance("SHA-256").digest(("s7-tablet:" + s).getBytes(StandardCharsets.UTF_8));
            StringBuilder b = new StringBuilder();
            for (byte x : h) b.append(String.format("%02x", x));
            return b.toString();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }
}
