package kz.s7robotics.tablet;

import android.Manifest;
import android.app.Activity;
import android.app.ActivityManager;
import android.app.admin.DevicePolicyManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.os.Build;
import android.os.UserManager;
import android.provider.Settings;
import android.util.Log;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/** Lock task (kiosk) mode. Works only when the app is device owner; otherwise the app is just a home screen. */
final class Kiosk {
    private Kiosk() {}

    static final String TAG = "S7Kiosk";
    static final String WEDO = "com.lego.education.wedo";
    static final String SPIKE = "com.lego.education.spikenext";
    static final String EV3 = "com.lego.education.ev3classroom";
    static final String[] APPS = {WEDO, SPIKE, EV3};
    private static final String[] GRANT = {
            Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT,
            Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION};

    /** Package for the «app» screen of the classroom ('wedo' / 'spike' / 'ev3'), installed or not. */
    static String packageFor(String app) {
        return "wedo".equals(app) ? WEDO : "spike".equals(app) ? SPIKE : "ev3".equals(app) ? EV3 : null;
    }

    static ComponentName admin(Context c) {
        return new ComponentName(c, AdminReceiver.class);
    }

    static DevicePolicyManager dpm(Context c) {
        return (DevicePolicyManager) c.getSystemService(Context.DEVICE_POLICY_SERVICE);
    }

    static boolean isOwner(Context c) {
        DevicePolicyManager d = dpm(c);
        return d != null && d.isDeviceOwnerApp(c.getPackageName());
    }

    static Intent homeIntent() {
        return new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME);
    }

    /** S7 is what the «Home» button opens. */
    static boolean isHome(Context c) {
        ResolveInfo r = c.getPackageManager().resolveActivity(homeIntent(), PackageManager.MATCH_DEFAULT_ONLY);
        return r != null && c.getPackageName().equals(r.activityInfo.packageName);
    }

    static List<String> launchable(Context c) {
        Intent i = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
        List<String> out = new ArrayList<>();
        for (ResolveInfo r : c.getPackageManager().queryIntentActivities(i, 0)) out.add(r.activityInfo.packageName);
        return out;
    }

    /** Installed package for the requested LEGO app, or null. */
    static String resolve(Context c, String wanted) {
        return Policy.isAllowedApp(wanted) ? Policy.resolvePackage(wanted, launchable(c)) : null;
    }

    /** Device owner: allow S7 and the LEGO apps in lock task, make S7 the home screen, pre-grant Bluetooth/location to the LEGO apps. */
    static void setUp(Activity a) {
        if (!isOwner(a)) return;
        DevicePolicyManager d = dpm(a);
        ComponentName adm = admin(a);
        Set<String> pk = new LinkedHashSet<>();
        pk.add(a.getPackageName());
        for (String w : APPS) {
            String p = resolve(a, w);
            if (p != null) pk.add(p);
        }
        try {
            d.setLockTaskPackages(adm, pk.toArray(new String[0]));
            if (Build.VERSION.SDK_INT >= 28) {
                d.setLockTaskFeatures(adm, DevicePolicyManager.LOCK_TASK_FEATURE_HOME | DevicePolicyManager.LOCK_TASK_FEATURE_GLOBAL_ACTIONS);
            }
            IntentFilter home = new IntentFilter(Intent.ACTION_MAIN);
            home.addCategory(Intent.CATEGORY_HOME);
            home.addCategory(Intent.CATEGORY_DEFAULT);
            d.addPersistentPreferredActivity(adm, home, new ComponentName(a, MainActivity.class));
            d.addUserRestriction(adm, UserManager.DISALLOW_SAFE_BOOT);
        } catch (RuntimeException e) {
            Log.w(TAG, "lock task setup", e);
        }
        keepAwake(a, d, adm);
        Device.radiosOn(a);
        for (String p : pk) {
            if (p.equals(a.getPackageName())) continue;
            for (String perm : GRANT) {
                try {
                    d.setPermissionGrantState(adm, p, perm, DevicePolicyManager.PERMISSION_GRANT_STATE_GRANTED);
                } catch (RuntimeException e) {
                    Log.w(TAG, "grant " + perm + " to " + p, e);
                }
            }
        }
    }

    /** After a reboot straight to S7 (no swipe screen), a long screen timeout in WeDo / SPIKE, and nobody force-stops S7. */
    private static void keepAwake(Context c, DevicePolicyManager d, ComponentName adm) {
        try {
            d.setKeyguardDisabled(adm, true); // refused by Android when the tablet has its own PIN
            if (Build.VERSION.SDK_INT >= 28) d.setSystemSetting(adm, Settings.System.SCREEN_OFF_TIMEOUT, String.valueOf(30 * 60 * 1000));
            if (Build.VERSION.SDK_INT >= 30) d.setUserControlDisabledPackages(adm, Collections.singletonList(c.getPackageName()));
            if (Build.VERSION.SDK_INT >= 33) {
                d.setPermissionGrantState(adm, c.getPackageName(), Manifest.permission.POST_NOTIFICATIONS, DevicePolicyManager.PERMISSION_GRANT_STATE_GRANTED);
            }
        } catch (RuntimeException e) {
            Log.w(TAG, "keep awake", e);
        }
    }

    private static int state(Context c) {
        return c.getSystemService(ActivityManager.class).getLockTaskModeState();
    }

    static boolean isLocked(Context c) {
        return state(c) != ActivityManager.LOCK_TASK_MODE_NONE;
    }

    static void lock(Activity a) {
        if (!isOwner(a)) return;
        int state = state(a);
        if (state == ActivityManager.LOCK_TASK_MODE_LOCKED) return;
        try {
            // «pinned» is the weak lock a child can leave by holding Back: it appears when the allowed list was not ready
            if (state == ActivityManager.LOCK_TASK_MODE_PINNED) a.stopLockTask();
            a.startLockTask();
        } catch (RuntimeException e) {
            Log.w(TAG, "startLockTask", e);
        }
    }

    @SuppressWarnings("deprecation")
    static void release(Activity a) {
        if (!isOwner(a)) return;
        unlock(a);
        DevicePolicyManager d = dpm(a);
        ComponentName adm = admin(a);
        try {
            d.setLockTaskPackages(adm, new String[0]);
            d.clearPackagePersistentPreferredActivities(adm, a.getPackageName());
            d.clearUserRestriction(adm, UserManager.DISALLOW_SAFE_BOOT);
            d.setKeyguardDisabled(adm, false);
            if (Build.VERSION.SDK_INT >= 28) d.setSystemSetting(adm, Settings.System.SCREEN_OFF_TIMEOUT, String.valueOf(2 * 60 * 1000));
            if (Build.VERSION.SDK_INT >= 30) d.setUserControlDisabledPackages(adm, Collections.emptyList());
            d.clearDeviceOwnerApp(a.getPackageName());
        } catch (RuntimeException e) {
            Log.w(TAG, "release", e);
        }
    }

    static void unlock(Activity a) {
        if (!isLocked(a)) return;
        try {
            a.stopLockTask();
        } catch (RuntimeException e) {
            Log.w(TAG, "stopLockTask", e);
        }
    }
}
