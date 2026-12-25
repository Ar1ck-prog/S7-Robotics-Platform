# Сборка и подпись s7-tablet.apk -> apps/web/public/tablet/s7-tablet.apk.
# Инструменты (JDK 17, Android SDK 36, кэш Gradle) и ключ подписи лежат вне репозитория:
#   -Tools  папка с jdk\ и sdk\           (по умолчанию %USERPROFILE%\roboeasy-android-tools)
#   -Keys   папка с s7-tablet.keystore и signing-password.txt (по умолчанию %USERPROFILE%\s7-tablet-android)
# Пароль читается из файла в переменную окружения и не печатается.
param(
    [string]$Tools = (Join-Path $env:USERPROFILE 'roboeasy-android-tools'),
    [string]$Keys = (Join-Path $env:USERPROFILE 's7-tablet-android'),
    # Только для проверки на эмуляторе: отладочная сборка с другим адресом, например http://10.0.2.2:5199/tablet/.
    # Файл сайта s7-tablet.apk при этом не меняется.
    [string]$EmulatorHome = '',
    # Только для проверки обновления на эмуляторе: другой versionCode
    [int]$EmulatorCode = 0
)
$ErrorActionPreference = 'Stop'
$fso = New-Object -ComObject Scripting.FileSystemObject
$short = { param($p) $fso.GetFolder($p).ShortPath } # Gradle/AGP ломаются на пробелах в пути
$tools = & $short $Tools
$keys = & $short $Keys
$jdk = (Get-ChildItem (Join-Path $tools 'jdk') -Directory | Select-Object -First 1).FullName
$bt = (Get-ChildItem (Join-Path $tools 'sdk\build-tools') -Directory | Sort-Object Name | Select-Object -Last 1).FullName

$work = Join-Path $keys 'src'
if (Test-Path $work) { Remove-Item -Recurse -Force $work }
New-Item -ItemType Directory $work | Out-Null
Get-ChildItem $PSScriptRoot -Force | Where-Object { $_.Name -notin @('build', '.gradle') } | Copy-Item -Destination $work -Recurse
"sdk.dir=$((Join-Path $tools 'sdk').Replace('\', '\\').Replace(':', '\:'))" | Out-File -Encoding ascii (Join-Path $work 'local.properties')

$env:JAVA_HOME = $jdk
Push-Location $work
try {
    if ($EmulatorHome) { & .\gradlew.bat --offline --no-daemon assembleDebug "-Ps7home=$EmulatorHome" $(if ($EmulatorCode) { "-Ps7code=$EmulatorCode" }) } else { & .\gradlew.bat --offline --no-daemon assembleRelease }
    if ($LASTEXITCODE -ne 0) { throw 'gradle build failed' }
} finally { Pop-Location }

if ($EmulatorHome) {
    Copy-Item (Join-Path $work 'app\build\outputs\apk\debug\app-debug.apk') (Join-Path $keys 's7-tablet-emulator.apk') -Force
    "OK: $(Join-Path $keys 's7-tablet-emulator.apk')"
    return
}

$unsigned = Join-Path $work 'app\build\outputs\apk\release\app-release-unsigned.apk'
$aligned = Join-Path $keys 's7-tablet-aligned.apk'
$signed = Join-Path $keys 's7-tablet.apk'
& (Join-Path $bt 'zipalign.exe') -p -f 4 $unsigned $aligned
$env:S7P = (Get-Content (Join-Path $keys 'signing-password.txt') -Raw).Trim()
try {
    & (Join-Path $bt 'apksigner.bat') sign --ks (Join-Path $keys 's7-tablet.keystore') --ks-key-alias s7tablet --ks-pass env:S7P --key-pass env:S7P --out $signed $aligned
    if ($LASTEXITCODE -ne 0) { throw 'apksigner failed' }
} finally { Remove-Item Env:S7P }
& (Join-Path $bt 'apksigner.bat') verify $signed
Copy-Item $signed (Join-Path $PSScriptRoot '..\web\public\tablet\s7-tablet.apk') -Force

# Планшеты с версией 1.2+ сами узнают отсюда о новой версии и сверяют файл по sha256
$gradle = Get-Content (Join-Path $PSScriptRoot 'app\build.gradle') -Raw
$null = $gradle -match "s7code'\) \?: '(\d+)'"; $code = [int]$Matches[1]
$null = $gradle -match "versionName '([\d.]+)'"; $name = $Matches[1]
$hash = (Get-FileHash $signed -Algorithm SHA256).Hash.ToLower()
$json = "{`n  `"versionCode`": $code,`n  `"versionName`": `"$name`",`n  `"sha256`": `"$hash`"`n}`n"
[IO.File]::WriteAllText((Join-Path (Resolve-Path (Join-Path $PSScriptRoot '..\web\public\tablet')) 'version.json'), $json)
"OK: apps/web/public/tablet/s7-tablet.apk $name ($code)"
