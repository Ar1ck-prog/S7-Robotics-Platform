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
import java.nio.charset.StandardCharsets;
import java.time.Instant;

/**
 * Keeps the connection to «Класс» while WeDo / SPIKE is on the screen, and carries out each new command once: starts the
 * LEGO app, or brings S7 to the front and gives the screen to the page. Two ways to hear a command: the socket (at once)
 * and a request for the current screen every 20 s, every 4 s while the socket is down. The same thread tells «Класс» about
 * the tablet (battery, what is in front) and looks after rest and updates.
 */
public class LinkService extends Service implements ClassSocket.Listener {
    static final String TAG = "S7Link";
    private static final String CHANNEL = "link";
    private static final int POLL_ONLINE_MS = 20_000, POLL_OFFLINE_MS = 4_000, RECONNECT_MS = 2_000;

    private static final long STATUS_MS = 60_000, NO_STATUS_MS = 10 * 60_000, UPDATE_MS = 6 * 60 * 60_000, FIRST_UPDATE_MS = 3 * 60_000;

    static volatile boolean online;
    /** The last touch or command: rest and updates wait for a quiet time. */
    static volatile long lastActive = SystemClock.elapsedRealtime();
    /** What was started last: 'wedo', 'spike', 'ev3' or 'other' (Settings, Play). Android does not tell what is really in front. */
    static volatile String opened = "other";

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
    private final Runnable timeUp = this::timeUp;
    private volatile long timerEnds; // elapsedRealtime, 0: no timer
    private String timerKey = "";
    private String lastStatus = "";
    private long statusDue, updateDue = SystemClock.elapsedRealtime() + FIRST_UPDATE_MS;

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
                if (Intent.ACTION_SCREEN_ON.equals(i.getAction())) {
                    lastActive = SystemClock.elapsedRealtime();
                    Device.screenOn(c);
                }
                ring(false);
            }
        };
        IntentFilter f = new IntentFilter(Intent.ACTION_SCREEN_ON);
        f.addAction(Intent.ACTION_SCREEN_OFF);
        registerReceiver(screenOn, f);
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
        ui.removeCallbacks(timeUp);
        unregisterReceiver(screenOn);
        getSystemService(ConnectivityManager.class).unregisterNetworkCallback(netCallback);
        super.onDestroy();
    }

    private void foreground() {
        NotificationManager nm = getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Связь с классом", NotificationManager.IMPORTANCE_LOW));
        Notification n = new Notification.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.ic_robot)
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
            status();
            rest();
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
            JSONObject me = new JSONObject(b.toString("UTF-8")), screen = me.optJSONObject("screen");
            if (screen == null || !token.equals(prefs.getString("token", null))) return;
            String name = me.optString("name");
            if (!name.equals(prefs.getString("name", ""))) prefs.edit().putString("name", name).apply(); // title of the mentor's panel
            onScreen(screen);
            if (me.has("now")) onTimer(screen.optJSONObject("timer"), me.optString("now"));
        } catch (Exception e) {
            Log.i(TAG, "poll: " + e);
        } finally {
            if (c != null) c.disconnect();
        }
    }

    // ---------- about the tablet ----------

    /** Battery, version and what is in front, for the tile of this tablet in «Класс». Sent on a change and once a minute. */
    private void status() {
        String token = prefs.getString("token", null);
        long now = SystemClock.elapsedRealtime();
        if (token == null) return;
        String body;
        try {
            int[] b = Device.battery(this);
            boolean awake = Device.awake(this);
            JSONObject o = new JSONObject();
            if (b[0] >= 0) o.put("battery", b[0]);
            o.put("charging", b[1] == 1);
            o.put("app", BuildConfig.VERSION_NAME);
            o.put("front", !awake ? "off" : MainActivity.resumed ? "s7" : opened);
            o.put("owner", Kiosk.isOwner(this));
            o.put("locked", Kiosk.isLocked(this));
            o.put("wedo", Kiosk.resolve(this, Kiosk.WEDO) != null);
            o.put("spike", Kiosk.resolve(this, Kiosk.SPIKE) != null);
            o.put("ev3", Kiosk.resolve(this, Kiosk.EV3) != null);
            o.put("bluetooth", Device.bluetoothOn(this));
            o.put("model", (Build.MODEL + ", Android " + Build.VERSION.RELEASE));
            body = o.toString();
        } catch (Exception e) {
            Log.w(TAG, "status", e);
            return;
        }
        boolean off = statusDue - now > STATUS_MS; // the server does not know statuses yet
        if (now < statusDue && (off || body.equals(lastStatus))) return;
        int code = post("/api/classroom/device/status", token, body);
        if (code == 200) lastStatus = body;
        statusDue = now + (code == 404 ? NO_STATUS_MS : STATUS_MS);
    }

    private int post(String path, String token, String body) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(MainActivity.ORIGIN + path).openConnection();
            c.setConnectTimeout(8000);
            c.setReadTimeout(8000);
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setRequestProperty("X-Tablet-Token", token);
            c.setRequestProperty("Content-Type", "application/json");
            c.getOutputStream().write(body.getBytes(StandardCharsets.UTF_8));
            return c.getResponseCode();
        } catch (IOException e) {
            Log.i(TAG, "post: " + e);
            return -1;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    /** Nobody uses the tablet: the screen goes off, and a new version may be installed. */
    private void rest() {
        String type;
        try {
            type = new JSONObject(prefs.getString("screen", "{}")).optString("type", "idle");
        } catch (Exception e) {
            type = "idle";
        }
        long now = SystemClock.elapsedRealtime(), quiet = now - lastActive;
        boolean timer = timerEnds > now, awake = Device.awake(this);
        if (now >= updateDue && Kiosk.isOwner(this) && Policy.mayUpdate(type, timer, awake, quiet)) {
            updateDue = now + UPDATE_MS;
            Updater.check(this, null);
        }
        if (awake && MainActivity.resumed && MainActivity.unlockLeft(this) == 0 && Policy.mayRest(type, timer, quiet)) {
            lastActive = now;
            Log.i(TAG, "rest");
            ui.post(this::sleep);
        }
    }

    private void sleep() {
        if (!Device.sleep(this)) MainActivity.dark(true);
    }

    // ---------- timer ----------

    /** The page shows the numbers; the sound comes from here, also while WeDo / SPIKE is in front. */
    private synchronized void onTimer(JSONObject t, String serverNow) {
        String key = t == null ? "" : t.optString("startedAt") + "/" + t.optLong("seconds");
        if (key.equals(timerKey)) return;
        timerKey = key;
        ui.removeCallbacks(timeUp);
        timerEnds = 0;
        if (t == null) return;
        try {
            long left = Policy.timerLeftMs(Instant.parse(t.optString("startedAt")).toEpochMilli(), t.optLong("seconds"), Instant.parse(serverNow).toEpochMilli());
            if (left <= 0) return;
            timerEnds = SystemClock.elapsedRealtime() + left;
            ui.postDelayed(timeUp, left);
        } catch (RuntimeException e) {
            Log.w(TAG, "timer", e);
        }
    }

    private void timeUp() {
        Log.i(TAG, "time is up");
        timerEnds = 0;
        lastActive = SystemClock.elapsedRealtime();
        Device.chime(this);
        if (!MainActivity.resumed) Toast.makeText(this, "Уақыт бітті!  Время вышло!", Toast.LENGTH_LONG).show();
    }

    // ---------- socket ----------

    @Override
    public void onOnline() {
        online = true;
        statusDue = 0; // «Класс» may have forgotten this tablet after a restart of the server
        ring(false);
    }

    @Override
    public void onEvent(String name, String json) {
        if ("screen".equals(name)) {
            try {
                onScreen(new JSONObject(json));
            } catch (Exception e) {
                Log.w(TAG, "screen", e);
            }
        } else if ("timer".equals(name)) {
            try {
                JSONObject o = new JSONObject(json);
                onTimer(o.optJSONObject("timer"), o.optString("now"));
            } catch (Exception e) {
                Log.w(TAG, "timer", e);
            }
        } else if ("command".equals(name)) {
            try {
                JSONObject o = new JSONObject(json);
                ui.post(() -> command(o.optString("command"), o.optInt("value", -1)));
            } catch (Exception e) {
                Log.w(TAG, "command", e);
            }
        } else if ("unpaired".equals(name) || "auth_error".equals(name)) {
            ring(false); // the request answers 401 when the tablet is really unpaired
        }
    }

    // ---------- commands ----------

    /** One-time things from «Класс»; they do not change what the lesson shows. */
    private void command(String name, int value) {
        Log.i(TAG, "command " + name);
        if (!"sleep".equals(name)) lastActive = SystemClock.elapsedRealtime();
        switch (name) {
            case "find":
                Device.wake(this);
                MainActivity.dark(false);
                Device.findMe(this);
                break;
            case "sleep":
                sleep();
                break;
            case "wake":
                Device.wake(this);
                MainActivity.dark(false);
                break;
            case "volume":
                if (value >= 0) Device.setVolume(this, value);
                break;
            case "update":
                Updater.check(this, s -> Toast.makeText(this, s, Toast.LENGTH_LONG).show());
                break;
            case "refresh":
                MainActivity.refresh(); // when the page is alive it reloads by itself
                break;
            default:
                break; // a newer server
        }
    }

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
        MainActivity.appStarted(null);
        lastActive = SystemClock.elapsedRealtime();
        Device.wake(this);
        MainActivity.dark(false);
        if ("app".equals(s.optString("type"))) {
            String wanted = Kiosk.packageFor(s.optString("app"));
            String pkg = Kiosk.resolve(this, wanted);
            Intent i = pkg == null ? null : getPackageManager().getLaunchIntentForPackage(pkg);
            if (i != null) {
                Device.radiosOn(this);
                try {
                    startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                    opened = s.optString("app");
                    MainActivity.appStarted(pkg);
                    ui.postDelayed(() -> ring(false), 1500); // «Класс» sees that WeDo is open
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
