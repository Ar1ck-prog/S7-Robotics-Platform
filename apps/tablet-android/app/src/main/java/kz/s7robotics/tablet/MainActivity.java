package kz.s7robotics.tablet;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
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
import android.text.InputType;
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
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;

import org.json.JSONException;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.List;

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
    private static final long HOLD_MS = 3000, UNLOCK_MS = 10 * 60 * 1000, RETRY_MS = 5000, REDIRECT_MS = 10_000;

    /** True while S7 is in front. */
    static volatile boolean resumed;
    private static MainActivity current;
    /** A command that came before the page was ready. */
    private static JSONObject waiting;

    private final Handler ui = new Handler(Looper.getMainLooper());
    private WebView web;
    private TextView back;
    private FrameLayout root;
    private View customView;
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
    private final Runnable retry = this::reloadFailed;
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
        root.setBackgroundColor(Color.WHITE);
        back = pill("←  Назад к уроку");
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
    }

    @Override
    protected void onPause() {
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
        if (customView != null) {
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
        try {
            startActivity(i);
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
            if (!Policy.isWeb(url) || isHome(url)) return;
            if (site != null && site.allows(url)) return;
            v.stopLoading();
            v.post(() -> v.loadUrl(HOME));
        }

        @Override
        public void onPageFinished(WebView v, String url) {
            if (!isHome(url)) return;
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
            v.loadDataWithBaseURL(null, "<html><body style='font-family:sans-serif;text-align:center;padding-top:30vh;color:#1B1A33'>"
                    + "<h1>" + (isHome(failed) ? "Нет связи с сервером" : "Сайт не открывается") + "</h1><p>Қайта қосыламыз… Пробуем ещё раз…</p></body></html>", "text/html", "utf-8", null);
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

    // ---------- mentor menu ----------

    private void pinDialog() {
        if (prefs.getString("pin", null) == null) {
            newPin(true);
            return;
        }
        long wait = prefs.getLong("pinClosedUntil", 0) - SystemClock.elapsedRealtime();
        if (wait > 0 && wait <= Policy.pinWaitMs(Integer.MAX_VALUE)) {
            toast("Много неверных попыток. Подождите минуту");
            return;
        }
        EditText pin = pinField("PIN");
        new AlertDialog.Builder(this)
                .setTitle("Меню ментора")
                .setView(pad(pin))
                .setPositiveButton("OK", (d, w) -> {
                    if (sha(pin.getText().toString()).equals(prefs.getString("pin", ""))) {
                        prefs.edit().remove("pinWrong").remove("pinClosedUntil").apply();
                        menu();
                        return;
                    }
                    int wrong = prefs.getInt("pinWrong", 0) + 1;
                    prefs.edit().putInt("pinWrong", wrong).putLong("pinClosedUntil", SystemClock.elapsedRealtime() + Policy.pinWaitMs(wrong)).apply();
                    toast("Неверный PIN");
                })
                .setNegativeButton("Отмена", null)
                .show();
    }

    /** The old PIN stays in force until the new one is saved. */
    private void newPin(boolean first) {
        EditText pin = pinField("Новый PIN, 4–8 цифр");
        new AlertDialog.Builder(this)
                .setTitle(first ? "Задайте PIN ментора" : "Новый PIN ментора")
                .setView(pad(pin))
                .setPositiveButton("OK", (d, w) -> {
                    String p = pin.getText().toString();
                    if (p.length() < 4 || p.length() > 8) {
                        toast("PIN: от 4 до 8 цифр");
                        return;
                    }
                    prefs.edit().putString("pin", sha(p)).apply();
                    toast("PIN сохранён");
                    if (first) menu();
                })
                .setNegativeButton("Отмена", null)
                .show();
    }

    private EditText pinField(String hint) {
        EditText pin = new EditText(this);
        pin.setInputType(InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_VARIATION_PASSWORD);
        pin.setHint(hint);
        return pin;
    }

    private void menu() {
        boolean owner = Kiosk.isOwner(this);
        List<String> list = new ArrayList<>();
        if (owner) {
            list.add("Снять блокировку на 10 минут");
            list.add("Заблокировать сейчас");
        } else if (!Settings.canDrawOverlays(this)) {
            list.add("Включить «Поверх других приложений» (нужно для переключения)");
        }
        if (!getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(getPackageName())) list.add("Не выгружать S7 (экономия батареи)");
        list.add("Настройки приложения S7 (батарея, автозапуск)");
        list.add("Wi‑Fi");
        list.add("Bluetooth");
        list.add("Play Маркет (обновить WeDo/SPIKE)");
        list.add("Обновить страницу");
        list.add("Сменить PIN");
        if (owner) list.add("Отключить S7-режим полностью");
        String[] items = list.toArray(new String[0]);
        String state = !owner ? "Блокировка не настроена (нет device owner)" : Kiosk.isLocked(this) ? "Планшет заблокирован" : "Блокировка снята";
        new AlertDialog.Builder(this)
                .setTitle(state + " · " + (LinkService.online ? "на связи" : "нет связи") + " · v" + BuildConfig.VERSION_NAME)
                .setItems(items, (d, w) -> {
                    String it = items[w];
                    if (it.startsWith("Снять")) unlockFor();
                    else if (it.startsWith("Заблокировать")) lockNow();
                    else if (it.startsWith("Включить")) settings(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, self()));
                    else if (it.startsWith("Не выгружать")) settings(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, self()));
                    else if (it.startsWith("Настройки")) settings(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, self()));
                    else if (it.startsWith("Wi")) settings(new Intent(Settings.ACTION_WIFI_SETTINGS));
                    else if (it.startsWith("Bluetooth")) settings(new Intent(Settings.ACTION_BLUETOOTH_SETTINGS));
                    else if (it.startsWith("Play")) openPlay();
                    else if (it.startsWith("Отключить")) confirmRelease();
                    else if (it.startsWith("Обновить")) web.loadUrl(HOME);
                    else if (it.startsWith("Сменить")) newPin(false);
                })
                .show();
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
        new AlertDialog.Builder(this)
                .setTitle("Отключить S7-режим?")
                .setMessage("Блокировка снимется. Чтобы кнопка «Домой» открывала обычный рабочий стол, потом удалите приложение S7. Чтобы снова включить блокировку, нужно заново запустить setup-tablet.ps1 по USB.")
                .setPositiveButton("Отключить", (d, w) -> {
                    prefs.edit().remove("unlockedUntil").apply();
                    Kiosk.release(this);
                    toast("S7-режим отключён");
                })
                .setNegativeButton("Отмена", null)
                .show();
    }

    private Uri self() {
        return Uri.parse("package:" + getPackageName());
    }

    private void settings(Intent i) {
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
        bg.setColor(Color.parseColor("#1E9BE6"));
        bg.setCornerRadius(dp(28));
        t.setBackground(bg);
        t.setElevation(dp(6));
        return t;
    }

    private View pad(View v) {
        LinearLayout l = new LinearLayout(this);
        l.setPadding(dp(24), dp(8), dp(24), 0);
        l.addView(v, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        return l;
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
