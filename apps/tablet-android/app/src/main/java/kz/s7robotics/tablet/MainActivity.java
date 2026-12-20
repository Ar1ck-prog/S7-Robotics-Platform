package kz.s7robotics.tablet;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.Settings;
import android.text.InputType;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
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

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

/**
 * Home screen of a classroom tablet: the S7 tablet page full screen, WeDo / SPIKE started directly,
 * links and games inside the app with «Назад к уроку», and (as device owner) lock task mode.
 */
public class MainActivity extends Activity {
    static final String HOME = "https://s7robotics.online/tablet/";
    private static final long HOLD_MS = 3000, UNLOCK_MS = 10 * 60 * 1000, RETRY_MS = 5000;

    private final Handler ui = new Handler(Looper.getMainLooper());
    private WebView web;
    private TextView back;
    private FrameLayout root;
    private View customView;
    private WebChromeClient.CustomViewCallback customCallback;
    private SharedPreferences prefs;
    private float downX, downY;
    private boolean holding;
    private final Runnable relock = this::relockIfDue;
    private final Runnable askPin = () -> { holding = false; pinDialog(); };

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        prefs = getSharedPreferences("s7", Context.MODE_PRIVATE);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        root = new FrameLayout(this);
        root.setBackgroundColor(Color.WHITE);
        web = new WebView(this);
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        back = pill("←  Назад к уроку");
        back.setOnClickListener(v -> web.loadUrl(HOME));
        back.setVisibility(View.GONE);
        FrameLayout.LayoutParams bp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP | Gravity.START);
        bp.setMargins(dp(16), dp(16), 0, 0);
        root.addView(back, bp);
        setContentView(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setSupportMultipleWindows(false); // target=_blank opens here, not in a browser
        s.setUserAgentString(s.getUserAgentString() + " S7Tablet/" + BuildConfig.VERSION_NAME);
        web.addJavascriptInterface(new Bridge(), "S7Android");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        if (state == null || web.restoreState(state) == null) web.loadUrl(HOME);

        if (Build.VERSION.SDK_INT >= 33) {
            // Android 13+ (and always from 16 with targetSdk 36): Back never leaves the app
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::goBack);
        }
        Kiosk.setUp(this);
    }

    @Override
    protected void onResume() {
        super.onResume();
        immersive();
        Kiosk.setUp(this); // WeDo / SPIKE may have been installed since
        relockIfDue();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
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
            return !Policy.isWeb(url); // tel:, intent:, mailto:, other apps — never leave
        }

        @Override
        public void doUpdateVisitedHistory(WebView v, String url, boolean reload) {
            back.setVisibility(isHome(url) || url.startsWith("data:") ? View.GONE : View.VISIBLE);
        }

        @Override
        public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError err) {
            if (!r.isForMainFrame()) return;
            String failed = r.getUrl().toString();
            v.loadDataWithBaseURL(null, "<html><body style='font-family:sans-serif;text-align:center;padding-top:30vh;color:#1B1A33'>"
                    + "<h1>Нет связи с сервером</h1><p>Интернет байланысы жоқ. Қайта қосыламыз…</p></body></html>", "text/html", "utf-8", null);
            ui.postDelayed(() -> v.loadUrl(Policy.isWeb(failed) ? failed : HOME), RETRY_MS);
        }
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
        boolean first = prefs.getString("pin", null) == null;
        EditText pin = new EditText(this);
        pin.setInputType(InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_VARIATION_PASSWORD);
        pin.setHint(first ? "Новый PIN, 4–8 цифр" : "PIN");
        new AlertDialog.Builder(this)
                .setTitle(first ? "Задайте PIN ментора" : "Меню ментора")
                .setView(pad(pin))
                .setPositiveButton("OK", (d, w) -> {
                    String p = pin.getText().toString();
                    if (first) {
                        if (p.length() < 4 || p.length() > 8) {
                            toast("PIN: от 4 до 8 цифр");
                            return;
                        }
                        prefs.edit().putString("pin", sha(p)).apply();
                        toast("PIN сохранён");
                        menu();
                    } else if (sha(p).equals(prefs.getString("pin", ""))) {
                        menu();
                    } else {
                        toast("Неверный PIN");
                    }
                })
                .setNegativeButton("Отмена", null)
                .show();
    }

    private void menu() {
        boolean owner = Kiosk.isOwner(this);
        String[] items = owner
                ? new String[]{"Снять блокировку на 10 минут", "Заблокировать сейчас", "Wi‑Fi", "Bluetooth", "Play Маркет (обновить WeDo/SPIKE)",
                        "Обновить страницу", "Сменить PIN", "Отключить S7-режим полностью"}
                : new String[]{"Wi‑Fi", "Bluetooth", "Play Маркет (обновить WeDo/SPIKE)", "Обновить страницу", "Сменить PIN"};
        new AlertDialog.Builder(this)
                .setTitle(owner ? (Kiosk.isLocked(this) ? "Планшет заблокирован" : "Блокировка снята") : "Блокировка не настроена (нет device owner)")
                .setItems(items, (d, w) -> {
                    String it = items[w];
                    if (it.startsWith("Снять")) unlockFor();
                    else if (it.startsWith("Заблокировать")) lockNow();
                    else if (it.startsWith("Wi")) settings(Settings.ACTION_WIFI_SETTINGS);
                    else if (it.startsWith("Bluetooth")) settings(Settings.ACTION_BLUETOOTH_SETTINGS);
                    else if (it.startsWith("Play")) openPlay();
                    else if (it.startsWith("Отключить")) confirmRelease();
                    else if (it.startsWith("Обновить")) web.loadUrl(HOME);
                    else if (it.startsWith("Сменить")) {
                        prefs.edit().remove("pin").apply();
                        pinDialog();
                    }
                })
                .show();
    }

    private void unlockFor() {
        prefs.edit().putLong("unlockedUntil", SystemClock.elapsedRealtime() + UNLOCK_MS).apply();
        Kiosk.unlock(this);
        ui.removeCallbacks(relock);
        ui.postDelayed(relock, UNLOCK_MS);
        toast("Блокировка снята на 10 минут");
    }

    private void lockNow() {
        prefs.edit().remove("unlockedUntil").apply();
        ui.removeCallbacks(relock);
        Kiosk.lock(this);
    }

    /** Lock unless the mentor's 10 minutes are still running (elapsedRealtime: a reboot ends them). */
    private void relockIfDue() {
        long until = prefs.getLong("unlockedUntil", 0);
        if (SystemClock.elapsedRealtime() < until && until - SystemClock.elapsedRealtime() <= UNLOCK_MS) return;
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
                .setMessage("Планшет станет обычным. Чтобы снова включить блокировку, нужно заново запустить setup-tablet.ps1 по USB.")
                .setPositiveButton("Отключить", (d, w) -> {
                    prefs.edit().remove("unlockedUntil").apply();
                    ui.removeCallbacks(relock);
                    Kiosk.release(this);
                    toast("S7-режим отключён");
                })
                .setNegativeButton("Отмена", null)
                .show();
    }

    private void settings(String action) {
        if (Kiosk.isLocked(this)) unlockFor(); // system settings are outside the lock task
        try {
            startActivity(new Intent(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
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
