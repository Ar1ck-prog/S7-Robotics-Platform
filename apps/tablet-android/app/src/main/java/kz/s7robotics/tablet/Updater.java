package kz.s7robotics.tablet;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;

/**
 * New versions over Wi-Fi: version.json next to the APK on our own site, the APK is checked by its SHA-256, and Android
 * accepts it only with the same signing key. A device owner installs silently, on other tablets Android asks.
 */
final class Updater {
    private Updater() {}

    private static final String TAG = "S7Update";
    private static final int MAX_BYTES = 64 * 1024 * 1024;
    private static volatile boolean busy;

    interface Say {
        void text(String s);
    }

    /** say: what to tell the mentor who pressed «update»; null: a quiet check, failures stay in the log. */
    static void check(Context context, Say say) {
        if (busy) return;
        busy = true;
        Context c = context.getApplicationContext();
        new Thread(() -> {
            String result;
            try {
                result = run(c);
            } catch (Exception e) {
                Log.w(TAG, "update", e);
                result = "Не удалось обновить. Проверьте интернет";
            } finally {
                busy = false;
            }
            Log.i(TAG, result);
            if (say != null) {
                String text = result;
                new Handler(Looper.getMainLooper()).post(() -> say.text(text));
            }
        }, "s7-update").start();
    }

    private static String run(Context c) throws Exception {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        fetch(MainActivity.HOME + "version.json?t=" + System.currentTimeMillis(), b, 10_000);
        JSONObject v = new JSONObject(b.toString("UTF-8"));
        if (!Policy.isNewer(BuildConfig.VERSION_CODE, v.optInt("versionCode"))) return "Стоит последняя версия, " + BuildConfig.VERSION_NAME;
        File apk = new File(c.getCacheDir(), "update.apk");
        try {
            try (OutputStream out = new FileOutputStream(apk)) {
                fetch(MainActivity.HOME + "s7-tablet.apk?v=" + v.optInt("versionCode"), out, MAX_BYTES);
            }
            if (!sha256(apk).equalsIgnoreCase(v.optString("sha256"))) throw new IOException("the file does not match version.json");
            install(c, apk);
        } finally {
            if (!apk.delete()) Log.i(TAG, "cache file stays");
        }
        return "Ставлю версию " + v.optString("versionName");
    }

    private static void fetch(String url, OutputStream out, int max) throws IOException {
        HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
        try {
            h.setConnectTimeout(10_000);
            h.setReadTimeout(20_000);
            h.setUseCaches(false);
            if (h.getResponseCode() != 200) throw new IOException("HTTP " + h.getResponseCode());
            try (InputStream in = h.getInputStream()) {
                byte[] buf = new byte[16384];
                int total = 0;
                for (int n = in.read(buf); n > 0; n = in.read(buf)) {
                    total += n;
                    if (total > max) throw new IOException("too big");
                    out.write(buf, 0, n);
                }
            }
        } finally {
            h.disconnect();
        }
    }

    private static String sha256(File f) throws Exception {
        MessageDigest d = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(f)) {
            byte[] buf = new byte[16384];
            for (int n = in.read(buf); n > 0; n = in.read(buf)) d.update(buf, 0, n);
        }
        StringBuilder s = new StringBuilder();
        for (byte x : d.digest()) s.append(String.format("%02x", x));
        return s.toString();
    }

    private static void install(Context c, File apk) throws IOException {
        PackageInstaller pi = c.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        p.setAppPackageName(c.getPackageName());
        p.setSize(apk.length());
        if (Build.VERSION.SDK_INT >= 31) p.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        int id = pi.createSession(p);
        try (PackageInstaller.Session s = pi.openSession(id)) {
            try (OutputStream out = s.openWrite("s7", 0, apk.length()); InputStream in = new FileInputStream(apk)) {
                byte[] buf = new byte[65536];
                for (int n = in.read(buf); n > 0; n = in.read(buf)) out.write(buf, 0, n);
                s.fsync(out);
            }
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0); // Android writes the answer into it
            s.commit(PendingIntent.getBroadcast(c, id, new Intent(c, Result.class), flags).getIntentSender());
        } catch (IOException | RuntimeException e) {
            pi.abandonSession(id);
            throw e;
        }
    }

    /** The answer of Android. After a success this process is already replaced and BootReceiver brings S7 back. */
    public static final class Result extends BroadcastReceiver {
        @Override
        @SuppressWarnings("deprecation")
        public void onReceive(Context c, Intent i) {
            int status = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
            if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                Intent ask = i.getParcelableExtra(Intent.EXTRA_INTENT);
                if (ask != null) c.startActivity(ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            } else if (status != PackageInstaller.STATUS_SUCCESS) {
                Log.w(TAG, "install: " + status + " " + i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE));
                if (status != PackageInstaller.STATUS_FAILURE_ABORTED) Toast.makeText(c, "Обновление не установилось", Toast.LENGTH_LONG).show();
            }
        }
    }
}
