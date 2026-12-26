# Takes the S7 lock off: the tablet starts with the ordinary Windows again. The LEGO programs and all files stay.
param([switch]$Elevated)
$ErrorActionPreference = 'Stop'
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) {
  if ($Elevated) { Write-Host 'Нужен администратор этого планшета.' -ForegroundColor Red; Read-Host 'Enter'; exit 1 }
  try { Start-Process powershell.exe -Verb RunAs -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"", '-Elevated' } catch { Write-Host 'Вы нажали «Нет».' }
  exit
}
try {
  $winlogon = 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon'
  $now = Get-ItemProperty $winlogon
  if ($now.DefaultUserName -eq 'S7') {
    Set-ItemProperty $winlogon AutoAdminLogon '0'
    Remove-ItemProperty $winlogon -Name DefaultPassword -ErrorAction SilentlyContinue
    $file = Join-Path $env:ProgramW6432 'S7\before.json'
    if (Test-Path $file) {
      $b = Get-Content $file -Raw -Encoding UTF8 | ConvertFrom-Json
      foreach ($n in 'DefaultUserName', 'DefaultDomainName') { Set-ItemProperty $winlogon $n "$($b.$n)" }
      if ($b.AutoAdminLogon -eq '1') { Write-Host 'Раньше Windows входила сама. Пароль я не сохранял, автоматический вход включите заново.' -ForegroundColor Yellow }
    }
  }
  Remove-ItemProperty 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\OOBE' -Name DisablePrivacyExperience -ErrorAction SilentlyContinue
  Remove-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System' -Name EnableFirstLogonAnimation -ErrorAction SilentlyContinue
  # the child's user is switched off, not deleted: projects saved in it stay
  $u = Get-LocalUser -Name 'S7' -ErrorAction SilentlyContinue
  if ($u -and $u.Description -like 'S7 Robotics*') { Disable-LocalUser -Name 'S7' }
  Write-Host 'Блокировка снята. После перезагрузки откроется обычный вход в Windows.' -ForegroundColor Green
  Write-Host 'Включить снова: файл «1 Установить».'
} catch { Write-Host "НЕ ПОЛУЧИЛОСЬ: $($_.Exception.Message)" -ForegroundColor Red }
Read-Host 'Enter — закрыть'
