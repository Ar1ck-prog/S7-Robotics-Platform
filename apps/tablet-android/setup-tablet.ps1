# Настройка одного планшета под «S7 Планшет» (подробно: README.md).
# Перед запуском: на планшете удалены все аккаунты (Google, Samsung), включена «Отладка по USB», планшет подключён кабелем.
#   powershell -ExecutionPolicy Bypass -File setup-tablet.ps1
param(
    [string]$Apk = (Join-Path $PSScriptRoot '..\web\public\tablet\s7-tablet.apk'),
    [string]$Adb = (Join-Path $env:USERPROFILE 'roboeasy-android-tools\sdk\platform-tools\adb.exe')
)
$ErrorActionPreference = 'Stop'
$Owner = 'kz.s7robotics.tablet/.AdminReceiver'

if (-not (Test-Path $Adb)) {
    $cmd = Get-Command adb -ErrorAction SilentlyContinue
    if (-not $cmd) { throw "adb не найден. Укажите путь: -Adb C:\путь\adb.exe" }
    $Adb = $cmd.Source
}
if (-not (Test-Path $Apk)) { throw "Нет APK: $Apk" }
function Invoke-Adb { & $Adb @args }

$devices = @(Invoke-Adb devices | Select-String -Pattern "`tdevice$")
if ($devices.Count -ne 1) {
    Invoke-Adb devices
    throw "Нужен ровно один планшет в статусе device (сейчас: $($devices.Count)). Если пишет unauthorized — подтвердите отладку на экране планшета."
}
$model = (Invoke-Adb shell getprop ro.product.model).Trim()
$android = (Invoke-Adb shell getprop ro.build.version.release).Trim()
"Планшет: $model, Android $android"

$accounts = @(Invoke-Adb shell dumpsys account | Select-String -Pattern 'Account \{name=.*, type=(.*)\}' | ForEach-Object { $_.Matches[0].Groups[1].Value } | Sort-Object -Unique)
if ($accounts.Count -gt 0) {
    "На планшете есть аккаунты: $($accounts -join ', ')"
    throw "Удалите их: Настройки → Учётные записи и архивация → Управление учётными записями (Google и Samsung), потом запустите скрипт снова."
}
$users = @(Invoke-Adb shell pm list users | Select-String -Pattern 'UserInfo\{')
if ($users.Count -gt 1) { throw "На планшете несколько пользователей ($($users.Count)). Оставьте одного (Настройки → Пользователи), потом снова." }

$lego = @(Invoke-Adb shell pm list packages | Select-String -Pattern 'lego' | ForEach-Object { $_.ToString().Replace('package:', '').Trim() })
"LEGO на планшете: $(if ($lego.Count) { $lego -join ', ' } else { 'нет' })"
if (-not ($lego -match 'wedo')) { "  ! WeDo 2.0 не установлен — поставьте из Play Маркета позже через меню ментора" }
if (-not ($lego -match 'spike')) { "  ! SPIKE не установлен — поставьте из Play Маркета позже через меню ментора" }

"Устанавливаю S7 Планшет…"
Invoke-Adb install -r $Apk
if ($LASTEXITCODE -ne 0) { throw "Установка не удалась" }

"Делаю S7 Планшет владельцем устройства…"
$out = Invoke-Adb shell dpm set-device-owner $Owner 2>&1
$out
if (($out -join ' ') -notmatch 'Success') { throw "dpm set-device-owner не прошёл. Чаще всего мешает оставшийся аккаунт или второй пользователь." }

Invoke-Adb shell am start -n kz.s7robotics.tablet/.MainActivity | Out-Null
""
"Готово. На планшете: привяжите его к классу как обычно, затем 3 секунды держите левый верхний угол и задайте PIN ментора."
"Аккаунт Google можно вернуть позже (меню ментора → Снять блокировку → Wi-Fi/настройки), блокировке это не мешает."
