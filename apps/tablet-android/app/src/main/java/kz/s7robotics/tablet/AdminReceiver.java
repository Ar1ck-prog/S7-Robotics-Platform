package kz.s7robotics.tablet;

import android.app.admin.DeviceAdminReceiver;

/** Device admin component: `adb shell dpm set-device-owner kz.s7robotics.tablet/.AdminReceiver` makes the app device owner. */
public class AdminReceiver extends DeviceAdminReceiver {}
