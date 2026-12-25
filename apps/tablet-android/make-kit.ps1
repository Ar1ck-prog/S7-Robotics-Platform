# Папка для настройки планшетов: скопировать на компьютер ментора или на флешку. Java и Android SDK там не нужны.
#   powershell -ExecutionPolicy Bypass -File make-kit.ps1 -Out "C:\...\S7 Планшет 1.2.0"
param(
    [Parameter(Mandatory = $true)][string]$Out,
    [string]$PlatformTools = (Join-Path $env:USERPROFILE 'roboeasy-android-tools\sdk\platform-tools')
)
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force (Join-Path $Out 'adb') | Out-Null
Copy-Item (Join-Path $PSScriptRoot '..\web\public\tablet\s7-tablet.apk') $Out -Force
Copy-Item (Join-Path $PSScriptRoot 'setup-tablet.ps1') $Out -Force
foreach ($name in 'adb.exe', 'AdbWinApi.dll', 'AdbWinUsbApi.dll', 'NOTICE.txt') { Copy-Item (Join-Path $PlatformTools $name) (Join-Path $Out 'adb') -Force }
Copy-Item (Join-Path $PSScriptRoot 'kit\*') $Out -Force
Get-ChildItem $Out -Recurse -File | ForEach-Object { $_.FullName.Substring($Out.Length + 1) }
