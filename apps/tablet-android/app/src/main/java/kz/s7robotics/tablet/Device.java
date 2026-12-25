package kz.s7robotics.tablet;

import android.Manifest;
import android.app.admin.DevicePolicyManager;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothManager;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.os.BatteryManager;
import android.os.Build;
import android.os.PowerManager;
import android.util.Log;

/** The tablet itself: battery, Bluetooth, sound, screen on and off. */
final class Device {
    private Device() {}

    private static final String TAG = "S7Device";
    /** While the screen is off the mentor's next command must still get through. */
    private static final long LISTEN_ASLEEP_MS = 2 * 60 * 60 * 1000;
    private static PowerManager.WakeLock listening;

    // ---------- battery ----------

    /** {percent or -1, 1 when charging} */
    static int[] battery(Context c) {
        Intent i = c.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        if (i == null) return new int[]{-1, 0};
        int level = i.getIntExtra(BatteryManager.EXTRA_LEVEL, -1), scale = i.getIntExtra(BatteryManager.EXTRA_SCALE, 100);
        return new int[]{level < 0 || scale <= 0 ? -1 : Math.min(100, level * 100 / scale), i.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) != 0 ? 1 : 0};
    }

    // ---------- Bluetooth: without it WeDo / SPIKE do not see the hub ----------

    private static BluetoothAdapter bluetooth(Context c) {
        BluetoothManager m = c.getSystemService(BluetoothManager.class);
        return m == null ? null : m.getAdapter();
    }

    static boolean bluetoothOn(Context c) {
        try {
            BluetoothAdapter b = bluetooth(c);
            return b != null && b.isEnabled();
        } catch (RuntimeException e) {
            return false;
        }
    }

    /** Device owner: Bluetooth and location (older LEGO apps search for the hub only with it) are on, nobody has to look for them in Settings. */
    @SuppressWarnings({"deprecation", "MissingPermission"})
    static void radiosOn(Context c) {
        if (!Kiosk.isOwner(c)) return;
        DevicePolicyManager d = Kiosk.dpm(c);
        try {
            if (Build.VERSION.SDK_INT >= 30) d.setLocationEnabled(Kiosk.admin(c), true);
        } catch (RuntimeException e) {
            Log.w(TAG, "location", e);
        }
        try {
            BluetoothAdapter b = bluetooth(c);
            if (b == null || b.isEnabled()) return;
            if (Build.VERSION.SDK_INT >= 31 && c.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED) {
                d.setPermissionGrantState(Kiosk.admin(c), c.getPackageName(), Manifest.permission.BLUETOOTH_CONNECT, DevicePolicyManager.PERMISSION_GRANT_STATE_GRANTED);
            }
            Log.i(TAG, "bluetooth on: " + b.enable());
        } catch (RuntimeException e) {
            Log.w(TAG, "bluetooth", e);
        }
    }

    // ---------- sound ----------

    static int volume(Context c) {
        AudioManager a = c.getSystemService(AudioManager.class);
        return Math.round(a.getStreamVolume(AudioManager.STREAM_MUSIC) * 100f / a.getStreamMaxVolume(AudioManager.STREAM_MUSIC));
    }

    static void setVolume(Context c, int percent) {
        AudioManager a = c.getSystemService(AudioManager.class);
        try {
            a.setStreamVolume(AudioManager.STREAM_MUSIC, Math.round(a.getStreamMaxVolume(AudioManager.STREAM_MUSIC) * Math.max(0, Math.min(100, percent)) / 100f), 0);
        } catch (RuntimeException e) {
            Log.w(TAG, "volume", e); // «do not disturb»
        }
    }

    /** «Time is up»: three soft notes at the current volume. */
    static void chime(Context c) {
        play(c, new int[]{660, 784, 988}, 1, -1);
    }

    /** «Find the tablet»: loud, even when the volume was off. */
    static void findMe(Context c) {
        play(c, new int[]{880, 1175, 880, 1175}, 5, 100);
    }

    private static void play(Context c, int[] notes, int times, int percent) {
        new Thread(() -> {
            int before = volume(c), rate = 22050, note = rate * 32 / 100;
            short[] pcm = new short[note * notes.length];
            for (int n = 0; n < notes.length; n++) {
                for (int i = 0; i < note; i++) {
                    double fade = Math.min(1, i / 200.0) * Math.exp(-4.0 * i / note);
                    pcm[n * note + i] = (short) (26000 * fade * Math.sin(2 * Math.PI * notes[n] * i / rate));
                }
            }
            if (percent >= 0) setVolume(c, percent);
            AudioTrack t = null;
            try {
                t = new AudioTrack.Builder()
                        .setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
                        .setAudioFormat(new AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(rate).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
                        .setBufferSizeInBytes(rate)
                        .build();
                t.play();
                for (int k = 0; k < times; k++) t.write(pcm, 0, pcm.length);
                t.stop(); // plays what is already written
                Thread.sleep(600);
            } catch (Exception e) {
                Log.w(TAG, "sound", e);
            } finally {
                if (t != null) t.release();
                if (percent >= 0) setVolume(c, before);
            }
        }, "s7-sound").start();
    }

    // ---------- screen ----------

    static boolean awake(Context c) {
        return c.getSystemService(PowerManager.class).isInteractive();
    }

    /** Screen off now. False when Android does not allow it (no device owner): the caller darkens the page instead. */
    static boolean sleep(Context c) {
        if (!Kiosk.isOwner(c)) return false;
        try {
            listen(c, true);
            Kiosk.dpm(c).lockNow();
            return true;
        } catch (RuntimeException e) {
            Log.w(TAG, "sleep", e);
            listen(c, false);
            return false;
        }
    }

    @SuppressWarnings("deprecation") // the only way to light the screen while WeDo or nothing is in front
    static void wake(Context c) {
        listen(c, false);
        if (awake(c)) return;
        try {
            c.getSystemService(PowerManager.class)
                    .newWakeLock(PowerManager.SCREEN_BRIGHT_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP | PowerManager.ON_AFTER_RELEASE, "s7:wake")
                    .acquire(5000);
        } catch (RuntimeException e) {
            Log.w(TAG, "wake", e);
        }
    }

    /** Keeps the processor listening to the class while the screen is off. */
    private static synchronized void listen(Context c, boolean on) {
        if (listening == null) {
            listening = c.getApplicationContext().getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "s7:listen");
            listening.setReferenceCounted(false);
        }
        if (on) listening.acquire(LISTEN_ASLEEP_MS);
        else if (listening.isHeld()) listening.release();
    }

    /** The power button lit the screen: no need to listen specially any more. */
    static void screenOn(Context c) {
        listen(c, false);
    }
}
