# S7 Tablet kiosk app — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An Android app «S7 Планшет» that replaces the home screen on the centre's 9 tablets (6 × Galaxy Tab A9, 3 × other Android): it shows https://s7robotics.online/tablet/, opens WeDo 2.0 and SPIKE directly (no Google Play page) and, when it is the device owner, locks the tablet to S7 + WeDo + SPIKE.

**Architecture:** One plain-Java activity with a full-screen WebView (no AndroidX, builds offline with the cached AGP 8.9.1 / Gradle 8.11.1 / SDK 36). The page talks to the app through a JS bridge `window.S7Android`; the page keeps working in ordinary Chrome (Play Market fallback). Lock task mode comes from `DevicePolicyManager` when the app is device owner (set once per tablet with `adb shell dpm set-device-owner`).

**Tech Stack:** Java 17, Android SDK 36 (minSdk 26), Gradle wrapper copied from `C:\Users\LOQ Lenovo\roboeasy-android`; tablet page `apps/web/public/tablet/index.html` (vanilla JS).

**Spec:** the design approved in chat on 2026-12-20 (summarised here):
- the app opens `https://s7robotics.online/tablet/`; pairing as today (localStorage token);
- «open WeDo/SPIKE» from the mentor launches the installed app directly; in Chrome the old Play Market link stays;
- links and games open inside the app with a native «Назад к уроку» button, no address bar;
- device owner → lock task with S7, WeDo, SPIKE allowed; Home returns to S7; status bar, settings, recents and other apps closed;
- the mentor unlocks with a long press on the top-left corner + a PIN set on the tablet (never in code or chat);
- signing key outside the repo; setup instructions + script for the 9 tablets.

## Global Constraints
- Package `kz.s7robotics.tablet`, app name «S7 Планшет», minSdk 26, targetSdk/compileSdk 36, versionCode 1 / versionName 1.0.0.
- No third-party dependencies (offline build).
- Allowed apps: `com.lego.education.wedo`, `com.lego.education.spike`; if the exact id is missing, any launchable package whose id contains `lego` and `wedo` / `spike`.
- Keystore and its password live in `C:\Users\LOQ Lenovo\s7-tablet-android\` (never in the repo, never printed).
- The repo is public: no PINs, passwords, tokens.

## Review Focus
- SPIKE installed under another package id → resolver finds it by `lego` + `spike` (Policy test).
- `intent://…`, `market://…`, `tel:` links from a game page → never leave the app; market links to an allowed app launch it (Policy test).
- Tablet not device owner (Chinese tablet with an account) → app still works as a launcher, no crash, no lock (manual check in the setup doc).
- WeDo asks for Bluetooth / location permission inside lock task → device owner pre-grants them (code path, logged).
- Page opened in plain Chrome → no `S7Android`, behaviour unchanged (Playwright check).

---

### Task 1: Policy (pure Java, tested without a device)
**Files:** Create `apps/tablet-android/app/src/main/java/kz/s7robotics/tablet/Policy.java`, `apps/tablet-android/test/PolicyTest.java`, `apps/tablet-android/test.sh`.
**Interfaces — Produces:**
- `static String resolvePackage(String wanted, java.util.Collection<String> installed)` → exact id if installed, else first id containing `lego` and the keyword (`wedo` / `spike`) of `wanted`, else `null`.
- `static String marketTarget(String url)` → package id from `market://details?id=X`, `market://launch?id=X`, `intent://launch?id=X#Intent;scheme=market…`, `https://play.google.com/store/apps/details?id=X`; else `null`.
- `static boolean isWeb(String url)` → `http:` / `https:` only.
- `static boolean isAllowedApp(String pkg)` → id contains `lego` and (`wedo` or `spike`).
- [ ] Write `PolicyTest` (plain `main`, exits 1 on a failed check): exact id; `com.lego.education.spikeprime` found for `com.lego.education.spike`; unknown → null; the four market forms; `tel:` / `intent:` without id → not web, no target; `isAllowedApp("com.android.settings") == false`.
- [ ] `test.sh` compiles both with the JDK from `roboeasy-android-tools/jdk` and runs it; run → FAIL (no Policy).
- [ ] Implement Policy; run → `PolicyTest: N checks ok`.

### Task 2: App shell (WebView, bridge, launching, kiosk, unlock)
**Files:** Create `apps/tablet-android/{settings.gradle,build.gradle,gradle.properties,gradlew,gradlew.bat,gradle/wrapper/*}`, `app/build.gradle`, `app/src/main/AndroidManifest.xml`, `app/src/main/java/kz/s7robotics/tablet/{MainActivity,AdminReceiver,Kiosk}.java`, `app/src/main/res/{xml/device_admin.xml,values/strings.xml,mipmap-*/ic_launcher.png}`, `.gitignore`.
**Interfaces — Consumes:** Policy. **Produces:** JS bridge `S7Android.openApp(pkg): boolean`, `S7Android.version(): String`.
- Manifest: activity `singleTask`, `lockTaskMode="if_whitelisted"`, intent filters MAIN+LAUNCHER and MAIN+HOME+DEFAULT; `<queries>` for MAIN/LAUNCHER intents; `AdminReceiver` with `BIND_DEVICE_ADMIN`.
- WebView: JS + DOM storage on, media without gesture, immersive full screen, keep screen on. `shouldOverrideUrlLoading`: web → stay; market/intent target allowed → launch; everything else → swallow.
- Native «Назад к уроку» pill shown when the URL is not under `/tablet/`; Back key → history back, never leaves the app.
- `Kiosk.apply(activity)`: if device owner → lock task packages = self + resolved WeDo/SPIKE; features HOME + GLOBAL_ACTIONS; persistent HOME → MainActivity; pre-grant BLUETOOTH_SCAN/CONNECT, ACCESS_FINE_LOCATION to WeDo/SPIKE; `startLockTask()`.
- Unlock: 3 s press on an invisible 96 dp top-left square → PIN dialog (first time: «задайте PIN», stored in SharedPreferences as SHA-256) → menu «Выйти из блокировки на 10 минут / Wi‑Fi / Bluetooth / Обновить страницу».
- [ ] `gradlew assembleRelease --offline` succeeds; `aapt2 dump badging` shows package, label, launchable activity.
- [ ] Sign with a new keystore (zipalign + apksigner), `apksigner verify` ok.

### Task 3: Tablet page uses the bridge
**Files:** Modify `apps/web/public/tablet/index.html`.
- `openApp(a)`: `window.S7Android && S7Android.openApp(a.pkg)` → true means launched; app button click goes through it; in the app the «Play Market» hint is hidden and an `app` screen launches once on arrival.
- [ ] Playwright: with a stub `window.S7Android` the click calls `openApp('com.lego.education.wedo')` and does not navigate; without it the href is the market intent (unchanged).

### Task 4: Setup kit + docs, PR
**Files:** Create `apps/tablet-android/README.md` (build + setup for Galaxy Tab A9 and other tablets), `apps/tablet-android/setup-tablet.ps1` (adb from roboeasy-android-tools: checks accounts, lists `lego` packages, installs APK, sets device owner), `docs/CLASSROOM.md` (short section).
- [ ] PR to main with the APK attached as `apps/web/public/tablet/s7-tablet.apk`.
