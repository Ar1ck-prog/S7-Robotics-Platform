# Настройка планшетов под «S7 Планшет»: все подключённые по USB за один запуск (подробно: README.md).
# На каждом планшете заранее: удалены все аккаунты (Google, Samsung), включена «Отладка по USB», подключён кабель.
#   powershell -ExecutionPolicy Bypass -File setup-tablet.ps1
# Если один планшет не прошёл, остальные настраиваются дальше. В конце список: какой готов, какой нет и почему.
# Уже настроенные планшеты скрипт просто обновляет, привязка к классу и PIN сохраняются.
param(
    [string]$Apk = (Join-Path $PSScriptRoot '..\web\public\tablet\s7-tablet.apk'),
    [string]$Adb = (Join-Path $env:USERPROFILE 'roboeasy-android-tools\sdk\platform-tools\adb.exe')
)
$ErrorActionPreference = 'Stop'
$Pkg = 'kz.s7robotics.tablet'
$Component = "$Pkg/.AdminReceiver"

if (-not (Test-Path $Adb)) {
    $cmd = Get-Command adb -ErrorAction SilentlyContinue
    if (-not $cmd) { throw "adb не найден. Укажите путь: -Adb C:\путь\adb.exe" }
    $Adb = $cmd.Source
}
if (-not (Test-Path $Apk)) { throw "Нет APK: $Apk" }
$Apk = (Resolve-Path $Apk).Path

# adb с ограничением по времени: зависший планшет не держит остальные
function Invoke-Adb([string[]]$Arguments, [int]$Seconds = 30) {
    $info = New-Object System.Diagnostics.ProcessStartInfo $Adb, (($Arguments | ForEach-Object { if ($_ -match '\s') { '"' + $_ + '"' } else { $_ } }) -join ' ')
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    $info.StandardOutputEncoding = [Text.Encoding]::UTF8
    $p = [Diagnostics.Process]::Start($info)
    $out = $p.StandardOutput.ReadToEndAsync()
    $err = $p.StandardError.ReadToEndAsync()
    if (-not $p.WaitForExit($Seconds * 1000)) {
        $p.Kill()
        throw "планшет не ответил за $Seconds секунд. Посмотрите, нет ли вопроса на его экране, и переподключите кабель"
    }
    return ($out.Result + "`n" + $err.Result).Trim()
}

function Install-S7([string]$Serial) {
    $sh = { param([string]$Command, [int]$Seconds = 30) Invoke-Adb @('-s', $Serial, 'shell', $Command) $Seconds }
    $notes = @()

    $policy = & $sh 'dumpsys device_policy'
    $current = if ($policy -match 'Device Owner:\s*admin=ComponentInfo\{([^/}]+)/') { $Matches[1] } else { '' }
    if ($current -and $current -ne $Pkg) { throw "у планшета уже есть другой владелец устройства: $current" }
    if (-not $current) {
        $accounts = @([regex]::Matches((& $sh 'dumpsys account'), 'Account \{name=.*?, type=([^}]*)\}') | ForEach-Object { $_.Groups[1].Value } | Sort-Object -Unique)
        if ($accounts.Count) { throw "остались аккаунты ($($accounts -join ', ')). Удалите их: Настройки > Учётные записи, потом запустите скрипт снова" }
        $users = [regex]::Matches((& $sh 'pm list users'), 'UserInfo\{').Count
        if ($users -gt 1) { throw "на планшете несколько пользователей или «Защищённая папка» ($users). Оставьте одного и запустите скрипт снова" }
    }

    Write-Host '  ставлю приложение…'
    $out = Invoke-Adb @('-s', $Serial, 'install', '-r', $Apk) 180
    if ($out -notmatch '(?m)^Success') {
        if ($out -match 'UPDATE_INCOMPATIBLE') { throw 'стоит «S7 Планшет» с другой подписью. Удалите его на планшете и запустите скрипт снова' }
        if ($out -match 'VERSION_DOWNGRADE') { throw 'на планшете версия новее этого APK' }
        if ($out -match 'INSUFFICIENT_STORAGE') { throw 'на планшете нет места' }
        if ($out -match 'USER_RESTRICTED|INSTALL_CANCELED') { throw 'планшет запретил установку по USB. Включите «Установка через USB» в параметрах разработчика' }
        throw "установка не удалась: $(($out -split "`n" | Where-Object { $_.Trim() } | Select-Object -Last 1))"
    }

    if (-not $current) {
        Write-Host '  назначаю владельцем устройства…'
        $out = & $sh "dpm set-device-owner $Component" 60
        if ($out -notmatch 'Success') { # сразу после включения планшета Android может быть ещё не готов
            Start-Sleep -Seconds 5
            $out = & $sh "dpm set-device-owner $Component" 60
        }
        if ($out -notmatch 'Success') {
            $why = if ($out -match 'account') { 'на планшете остался аккаунт' } elseif ($out -match 'several users|users on the device') { 'на планшете второй пользователь' } elseif ($out -match 'Exception: (.+)') { $Matches[1].Trim() } else { ($out -split "`n" | Where-Object { $_.Trim() } | Select-Object -First 1) }
            throw "блокировка не включилась: $why. Приложение установлено, но без блокировки"
        }
    }

    # обычно уже есть; возвращает права, если планшет потерял их (например, сел сразу после установки)
    & $sh "dpm set-active-admin $Component" | Out-Null

    # чтобы система не выгружала S7 и он мог сам выходить на экран
    & $sh "dumpsys deviceidle whitelist +$Pkg" | Out-Null
    & $sh "cmd appops set $Pkg SYSTEM_ALERT_WINDOW allow" | Out-Null
    & $sh "cmd appops set $Pkg RUN_ANY_IN_BACKGROUND allow" | Out-Null
    & $sh "am start -n $Pkg/.MainActivity" | Out-Null # при первом запуске S7 назначает себя главным экраном
    Start-Sleep -Seconds 3
    & $sh "am start -a android.intent.action.MAIN -c android.intent.category.HOME" | Out-Null

    $locked = $false
    for ($i = 0; $i -lt 10 -and -not $locked; $i++) {
        Start-Sleep -Seconds 1
        $locked = (& $sh 'dumpsys activity activities') -match 'mLockTaskModeState=LOCKED'
    }
    if (-not $locked) { throw 'приложение установлено, но планшет не заблокировался. Перезагрузите его и проверьте кнопку «Домой»' }

    $apps = & $sh 'pm list packages'
    if ($apps -notmatch 'lego\S*wedo') { $notes += 'нет WeDo 2.0' }
    if ($apps -notmatch 'com\.lego\.education\.spikenext') {
        $notes += if ($apps -match 'lego\S*spike') { 'только старое SPIKE Legacy' } else { 'нет SPIKE' }
    }
    return $notes
}

$result = @()
$list = (Invoke-Adb @('devices', '-l') 30) -split "`n" | Where-Object { $_ -match '^(\S+)\s+(device|unauthorized|offline|no permissions|recovery|sideload)\b' }
if (-not $list) { throw 'Планшетов не видно. Проверьте кабель (он должен передавать данные) и «Отладку по USB».' }
"Подключено: $(@($list).Count)"
foreach ($line in $list) {
    $null = $line -match '^(\S+)\s+(device|unauthorized|offline|no permissions|recovery|sideload)\b'
    $serial = $Matches[1]
    $state = $Matches[2]
    $row = [pscustomobject]@{ Name = $serial; Ok = $false; Text = '' }
    try {
        if ($state -eq 'unauthorized') { throw 'разрешите отладку на экране планшета и запустите скрипт снова' }
        if ($state -ne 'device') { throw "планшет не отвечает ($state). Переподключите кабель" }
        $info = (Invoke-Adb @('-s', $serial, 'shell', 'getprop ro.product.model; getprop ro.build.version.release') 30) -split "`n" | ForEach-Object { $_.Trim() }
        $row.Name = "$($info[0]), Android $($info[1]), $serial"
        "`n$($row.Name)"
        $notes = @(Install-S7 $serial)
        $row.Ok = $true
        $row.Text = if ($notes.Count) { "$($notes -join ', '): поставьте из Play Маркета через меню ментора" } else { '' }
        '  готово'
    } catch {
        $row.Text = $_.Exception.Message
        "  не получилось: $($row.Text)"
    }
    $result += $row
}

"`n===== Итог ====="
foreach ($r in $result) {
    $mark = if ($r.Ok) { 'ГОТОВ   ' } else { 'НЕ ГОТОВ' }
    "$mark  $($r.Name)$(if ($r.Text) { ': ' + $r.Text })"
}
$good = @($result | Where-Object { $_.Ok }).Count
"`nГотово $good из $($result.Count)."
if ($good) { 'Дальше на каждом новом планшете: код класса, потом 3 секунды держать левый верхний угол и задать PIN ментора.' }
if ($good -lt $result.Count) { exit 1 }
