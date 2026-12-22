package kz.s7robotics.tablet;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.net.ConnectivityManager;
import android.net.Network;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Keeps the connection to «Класс» while WeDo / SPIKE is on the screen, and carries out each new command once: starts the
 * LEGO app, or brings S7 to the front and gives the screen to the page. Two ways to hear a command: the socket (at once)
 * and a request for the current screen every 20 s, every 4 s while the socket is down.
 */
public class LinkService extends Service implements ClassSocket.Listener {
    static final String TAG = "S7Link";
    private static final String CHANNEL = "link";
    private static final int POLL_ONLINE_MS = 20_000, POLL_OFFLINE_MS = 4_000, RECONNECT_MS = 2_000;

    static volatile boolean online;

    private final Handler ui = new Handler(Looper.getMainLooper());
    private final Object bell = new Object(); // wakes both threads: new token, network, screen on
    private long rings;
    private SharedPreferences prefs;
    private volatile boolean alive = true;
    private volatile ClassSocket socket;
    private volatile String socketToken = "";
    private Network network;
    private BroadcastReceiver screenOn;
    private ConnectivityManager.NetworkCallback netCallback;
    private final Runnable endUnlock = this::endUnlock;

    static void start(Context c) {
        try {
            c.startForegroundService(new Intent(c, LinkService.class));
        } catch (RuntimeException e) {
            Log.w(TAG, "start", e); // Android refused a start from the background; the next onResume starts it
        }
    }

    /** The token the page got at pairing (null: unpaired). A new token forgets the commands of the old one. */
    static void setToken(Context c, String token) {
        SharedPreferences p = MainActivity.prefs(c);
        if (token == null ? p.getString("token", null) == null : token.equals(p.getString("token", null))) return;
        SharedPreferences.Editor e = p.edit().remove("seq").remove("at").remove("screen");
        if (token == null) e.remove("token");
        else e.putString("token", token);
        e.commit();
        start(c);
    }

    @Override
    public IBinder onBind(Intent i) {
        return null;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        prefs = MainActivity.prefs(this);
        foreground();
        screenOn = new BroadcastReceiver() {
            @Override
            public void onReceive(Context c, Intent i) {
                ring(false);
            }
        };
        registerReceiver(screenOn, new IntentFilter(Intent.ACTION_SCREEN_ON));
        netCallback = new ConnectivityManager.NetworkCallback() {
            @Override
            public void onAvailable(Network n) {
                boolean changed = !n.equals(network);
                network = n;
                ring(changed);
            }

            @Override
            public void onLost(Network n) {
                network = null;
                ring(true);
            }
        };
        getSystemService(ConnectivityManager.class).registerDefaultNetworkCallback(netCallback);
        new Thread(this::socketLoop, "s7-socket").start();
        new Thread(this::pollLoop, "s7-poll").start();
    }

    @Override
    public int onStartCommand(Intent i, int flags, int id) {
        foreground();
        ring(!socketToken.equals(prefs.getString("token", "")));
        scheduleRelock();
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        alive = false;
        online = false;
        ring(true);
        ui.removeCallbacks(endUnlock);
        unregisterReceiver(screenOn);
        getSystemService(ConnectivityManager.class).unregisterNetworkCallback(netCallback);
        super.onDestroy();
    }

    private void foreground() {
        NotificationManager nm = getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Связь с классом", NotificationManager.IMPORTANCE_LOW));
        Notification n = new Notification.Builder(this, CHANNEL)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle("S7 Планшет на связи с классом")
                .setOngoing(true)
                .setContentIntent(PendingIntent.getActivity(this, 0, MainActivity.intent(this), PendingIntent.FLAG_IMMUTABLE))
                .build();
        try {
            if (Build.VERSION.SDK_INT >= 34) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            else startForeground(1, n);
        } catch (RuntimeException e) {
            Log.w(TAG, "startForeground", e);
        }
    }

    // ---------- connection ----------

    private void ring(boolean reconnect) {
        ClassSocket s = socket;
        if (reconnect && s != null) new Thread(s::close).start(); // closing TLS writes to the network
        synchronized (bell) {
            rings++;
            bell.notifyAll();
        }
    }

    /** Sleeps until the time is over or somebody rings. */
    private long pause(long ms, long seen) {
        long end = SystemClock.elapsedRealtime() + ms;
        synchronized (bell) {
            for (long left = ms; alive && rings == seen && left > 0; left = end - SystemClock.elapsedRealtime()) {
                try {
                    bell.wait(left);
                } catch (InterruptedException e) {
                    return rings;
                }
            }
            return rings;
        }
    }

    private void socketLoop() {
        long seen = 0;
        while (alive) {
            String token = prefs.getString("token", null);
            if (token == null) {
                seen = pause(60_000, seen);
                continue;
            }
            ClassSocket s = new ClassSocket(MainActivity.ORIGIN, token, this);
            socketToken = token;
            socket = s;
            try {
                s.run();
            } catch (IOException e) {
                Log.i(TAG, "socket: " + e);
            }
            socket = null;
            online = false;
            seen = pause(RECONNECT_MS, seen);
        }
    }

    private void pollLoop() {
        long seen = 0;
        while (alive) {
            poll();
            seen = pause(prefs.getString("token", null) == null ? 60_000 : online ? POLL_ONLINE_MS : POLL_OFFLINE_MS, seen);
        }
    }

    private void poll() {
        String token = prefs.getString("token", null);
        if (token == null) return;
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(MainActivity.ORIGIN + "/api/classroom/device/me").openConnection();
            c.setConnectTimeout(8000);
            c.setReadTimeout(8000);
            c.setUseCaches(false);
            c.setRequestProperty("X-Tablet-Token", token);
            int code = c.getResponseCode();
            if (code == 401) {
                if (token.equals(prefs.getString("token", null))) setToken(this, null); // the page goes to the code screen by itself
                return;
            }
            if (code != 200) return;
            ByteArrayOutputStream b = new ByteArrayOutputStream();
            try (InputStream in = c.getInputStream()) {
                byte[] buf = new byte[8192];
                for (int n = in.read(buf); n > 0; n = in.read(buf)) b.write(buf, 0, n);
            }
            JSONObject screen = new JSONObject(b.toString("UTF-8")).optJSONObject("screen");
            if (screen != null && token.equals(prefs.getString("token", null))) onScreen(screen);
        } catch (Exception e) {
            Log.i(TAG, "poll: " + e);
        } finally {
            if (c != null) c.disconnect();
        }
    }

    @Override
    public void onOnline() {
        online = true;
    }

    @Override
    public void onEvent(String name, String json) {
        if ("screen".equals(name)) {
            try {
                onScreen(new JSONObject(json));
            } catch (Exception e) {
                Log.w(TAG, "screen", e);
            }
        } else if ("unpaired".equals(name) || "auth_error".equals(name)) {
            ring(false); // the request answers 401 when the tablet is really unpaired
        }
    }

    // ---------- commands ----------

    private synchronized void onScreen(JSONObject s) {
        long seq = s.optLong("seq", 0), last = prefs.getLong("seq", -1);
        String at = s.optString("at", "");
        boolean first = last < 0; // just paired or updated: what is on the screen now is not a new command
        if (!first && !Policy.isNew(last, prefs.getString("at", ""), seq, at)) return;
        prefs.edit().putLong("seq", seq).putString("at", at).putString("screen", s.toString()).commit();
        Log.i(TAG, "screen " + seq + " " + s.optString("type") + (first ? " (current)" : ""));
        ui.post(() -> carryOut(s, !first));
    }

    private void carryOut(JSONObject s, boolean fresh) {
        MainActivity.deliver(s, fresh);
        if (!fresh) return;
        if ("app".equals(s.optString("type"))) {
            String wanted = Kiosk.packageFor(s.optString("app"));
            String pkg = Kiosk.resolve(this, wanted);
            Intent i = pkg == null ? null : getPackageManager().getLaunchIntentForPackage(pkg);
            if (i != null) {
                try {
                    startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                    return;
                } catch (RuntimeException e) {
                    Log.w(TAG, "launch " + pkg, e);
                }
            }
            Toast.makeText(this, "Приложение не установлено на этом планшете", Toast.LENGTH_LONG).show();
        }
        front(3);
    }

    /** Some tablets drop a start that meets another app still opening: look again and repeat. */
    private void front(int tries) {
        if (MainActivity.resumed || tries == 0) return;
        long seq = prefs.getLong("seq", -1);
        MainActivity.bringToFront(this);
        ui.postDelayed(() -> {
            if (prefs.getLong("seq", -1) == seq) front(tries - 1);
        }, 1500);
    }

    // ---------- the mentor's 10 minutes ----------

    private void scheduleRelock() {
        ui.removeCallbacks(endUnlock);
        long left = MainActivity.unlockLeft(this);
        if (left > 0) ui.postDelayed(endUnlock, left);
    }

    /** The mentor's 10 minutes are over while Settings or Play is open: S7 comes back and locks in onResume. */
    private void endUnlock() {
        if (MainActivity.resumed) MainActivity.relockNow();
        else MainActivity.bringToFront(this);
    }
}
