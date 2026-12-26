# S7 on a Windows 10/11 tablet: WeDo, SPIKE, EV3, the S7 program and the user «S7» that starts it instead of the desktop.
# Can be run again: what is already done is skipped. remove.ps1 takes the lock off.
param([switch]$Elevated)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$kit = Split-Path $PSScriptRoot
$app = Join-Path $env:ProgramW6432 'S7'
$winlogon = 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon'
$mark = 'S7 Robotics: экран ученика'

$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) {
  if ($Elevated) { Write-Host 'Нужен администратор этого планшета.' -ForegroundColor Red; Read-Host 'Enter'; exit 1 }
  try { Start-Process powershell.exe -Verb RunAs -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"", '-Elevated' }
  catch { Write-Host 'Вы нажали «Нет». Запустите файл ещё раз и нажмите «Да».' -ForegroundColor Red; Read-Host 'Enter' }
  exit
}

$log = New-Object Collections.Generic.List[string]
function Say($text, $color = 'White') { Write-Host $text -ForegroundColor $color; $log.Add($text) }

$lego = @(
  @{ Key = 'WeDo 2.0'; File = 'WeDo2.exe'; Sha = '9972649b45441335c8f61f9aee083d32884665e6abe01a0a48778a26bc865771'; Exe = 'WeDo 2.0\WeDo 2.0.exe' }
  @{ Key = 'SPIKE'; File = 'SPIKE.msi'; Sha = 'cee44cd810340c8cad3d895bbd510e20a0e574637b964308b8b52387f4e1bed1'; Exe = 'SPIKE\*SPIKE*.exe' }
  @{ Key = 'EV3 Classroom'; File = 'EV3.msi'; Sha = 'e9639181b5cf21ebbfa217cf9cd56cb87af6cf24a22898321b44dfe9f563e5ad'; Exe = 'EV3 Classroom\EV3 Classroom*.exe' }
)
function Test-Lego($a) { [bool](@($env:ProgramW6432, ${env:ProgramFiles(x86)}) | Where-Object { $_ -and (Test-Path (Join-Path $_ $a.Exe)) }) }
function Get-WebView {
  foreach ($k in 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'HKLM:\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}') {
    $v = (Get-ItemProperty $k -ErrorAction SilentlyContinue).pv
    if ($v -and $v -ne '0.0.0.0') { return $v }
  }
}
function Get-PinHash([string]$pin) {   # the same as Policy.HashPin
  $salt = New-Object byte[] 16
  $r = [Security.Cryptography.RandomNumberGenerator]::Create(); $r.GetBytes($salt); $r.Dispose()
  $k = New-Object Security.Cryptography.Rfc2898DeriveBytes($pin, $salt, 100000)
  "$([Convert]::ToBase64String($salt)):$([Convert]::ToBase64String($k.GetBytes(32)))"
}
function Read-Pin {
  while ($true) {
    $two = foreach ($q in 'Придумайте PIN ментора, 4–8 цифр (на экране не виден)', 'Повторите PIN') {
      $b = [Runtime.InteropServices.Marshal]::SecureStringToBSTR((Read-Host $q -AsSecureString))
      try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($b) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b) }
    }
    if ($two[0] -notmatch '^[0-9]{4,8}$') { Write-Host 'Нужно от 4 до 8 цифр.' -ForegroundColor Yellow; continue }
    if ($two[0] -cne $two[1]) { Write-Host 'PIN не совпали, ещё раз.' -ForegroundColor Yellow; continue }
    return $two[0]
  }
}

# The settings of the user «S7» (its part of the registry), also when it has never signed in yet.
function Use-Hive([string]$sid, [scriptblock]$do) {
  if (Test-Path "Registry::HKEY_USERS\$sid") { & $do "Registry::HKEY_USERS\$sid"; return }
  $list = "HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList\$sid"
  if (-not (Test-Path $list)) {
    if (-not ('S7.Profile' -as [type])) {
      Add-Type -Namespace S7 -Name Profile -MemberDefinition '[DllImport("userenv.dll", CharSet = CharSet.Unicode, ExactSpelling = true)] public static extern int CreateProfile(string sid, string name, System.Text.StringBuilder path, uint n);'
    }
    $path = New-Object Text.StringBuilder 260
    $code = [S7.Profile]::CreateProfile($sid, 'S7', $path, 260)
    if ($code -ne 0) { throw "Windows не создала профиль S7 (0x$('{0:x}' -f $code))." }
  }
  $file = Join-Path ([Environment]::ExpandEnvironmentVariables((Get-ItemProperty $list).ProfileImagePath)) 'NTUSER.DAT'
  & reg.exe load 'HKU\S7setup' $file | Out-Null
  if ($LASTEXITCODE) { throw 'Не получилось открыть настройки пользователя S7.' }
  try { & $do 'Registry::HKEY_USERS\S7setup' }
  finally {
    [GC]::Collect(); [GC]::WaitForPendingFinalizers(); Start-Sleep -Milliseconds 500
    & reg.exe unload 'HKU\S7setup' | Out-Null
  }
}
function Set-Reg($path, $name, $value, $type = 'DWord') {
  if (-not (Test-Path $path)) { New-Item $path -Force | Out-Null }
  New-ItemProperty $path -Name $name -Value $value -PropertyType $type -Force | Out-Null
}

try {
  # ---------- what kind of tablet it is ----------
  $os = Get-CimInstance Win32_OperatingSystem
  $pc = Get-CimInstance Win32_ComputerSystem
  $free = [math]::Round((Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='$($env:SystemDrive)'").FreeSpace / 1GB, 1)
  $bt = @(Get-PnpDevice -Class Bluetooth -PresentOnly -ErrorAction SilentlyContinue | Where-Object { $_.InstanceId -notmatch '^(BTH|SWD|ROOT)' })
  Say "$($pc.Manufacturer) $($pc.Model), $($os.Caption) ($($os.BuildNumber)), память $([math]::Round($pc.TotalPhysicalMemory / 1GB, 1)) ГБ, свободно $free ГБ"
  if ($bt.Count) { Say "Bluetooth: $(($bt | ForEach-Object FriendlyName) -join ', ')" } else { Say 'Bluetooth не найден: WeDo и SPIKE не увидят робота без кабеля.' Yellow }
  if (-not [Environment]::Is64BitOperatingSystem) { throw 'Windows здесь 32-битная, а S7, SPIKE и EV3 нужна 64-битная.' }
  if ([int]$os.BuildNumber -lt 17763) { throw 'Эта Windows слишком старая. Сначала обновите её через «Параметры → Обновление».' }
  $todo = @($lego | Where-Object { -not (Test-Lego $_) })
  if ($todo.Count -and $free -lt 8) { throw "Мало места: свободно $free ГБ, для программ LEGO нужно 8 ГБ." }

  Write-Host @"

Что сейчас будет сделано:
  - установятся $(if ($todo.Count) { ($todo | ForEach-Object Key) -join ', ' } else { '(программы LEGO уже есть)' }) и программа S7;
  - появится пользователь Windows «S7» без пароля и без прав администратора;
  - после включения планшет сразу откроет S7: только уроки, WeDo, SPIKE и EV3.
Ваш обычный вход в Windows, файлы и программы останутся. Вернуть как было: файл «2 Снять блокировку».
"@
  Write-Host 'Проверьте, что у вашего входа в Windows есть пароль, иначе дети смогут войти и туда.' -ForegroundColor Yellow
  $pinFile = Join-Path $app 'pin.txt'
  $pinHash = if (Test-Path $pinFile) { Write-Host 'PIN ментора уже задан, он останется прежним.' } else { Get-PinHash (Read-Pin) }
  if ((Read-Host 'Начать? Напишите да').Trim() -notmatch '^(да|lf|yes|y|д)$') { Write-Host 'Ничего не изменено.'; Read-Host 'Enter'; exit }

  # ---------- LEGO ----------
  foreach ($a in $todo) {
    $file = Join-Path $kit "lego\$($a.File)"
    if (-not (Test-Path $file)) { throw "Нет файла lego\$($a.File). Скопируйте папку целиком." }
    Say "$($a.Key): проверяю файл…"
    if ((Get-FileHash $file -Algorithm SHA256).Hash -ne $a.Sha) { throw "$($a.File) скопировался с ошибкой. Скопируйте папку заново." }
    Say "$($a.Key): ставлю, несколько минут…"
    $p = if ($file -like '*.msi') { Start-Process msiexec.exe -ArgumentList '/i', "`"$file`"", '/qn', '/norestart' -Wait -PassThru }
         else { Start-Process $file -ArgumentList '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/SP-' -Wait -PassThru }
    if ($p.ExitCode -notin 0, 3010 -or -not (Test-Lego $a)) { throw "$($a.Key) не установился (код $($p.ExitCode))." }
    Say "$($a.Key): готово" Green
  }

  # ---------- WebView2 (Microsoft Edge inside programs), almost every Windows 10 already has it ----------
  if (-not (Get-WebView)) {
    Say 'Ставлю WebView2 от Microsoft…'
    $setup = Join-Path $env:TEMP 'MicrosoftEdgeWebview2Setup.exe'
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    Invoke-WebRequest -UseBasicParsing 'https://go.microsoft.com/fwlink/p/?LinkId=2124703' -OutFile $setup
    $sig = Get-AuthenticodeSignature $setup
    if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch 'O=Microsoft Corporation') { throw 'У WebView2 нет подписи Microsoft, не ставлю.' }
    Start-Process $setup -ArgumentList '/silent', '/install' -Wait
    if (-not (Get-WebView)) { throw 'WebView2 не установился. Проверьте интернет.' }
  }

  # ---------- S7 ----------
  Get-Process S7 -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$app\*" } | Stop-Process -Force
  New-Item -ItemType Directory -Force $app | Out-Null
  Copy-Item (Join-Path $PSScriptRoot 'app\*') $app -Recurse -Force
  if ($pinHash) { [IO.File]::WriteAllText($pinFile, $pinHash) }
  Say 'S7: проверяю, что сайт открывается…'
  $p = Start-Process (Join-Path $app 'S7.exe') -ArgumentList '--check' -PassThru
  if (-not $p.WaitForExit(60000)) { $p.Kill(); throw 'S7 не ответила за минуту. Блокировку не включаю.' }
  if ($p.ExitCode -ne 0) { throw "S7 не открыла сайт (код $($p.ExitCode)). Проверьте интернет. Блокировку не включаю." }
  Say 'S7: работает' Green

  # ---------- the user «S7» ----------
  $user = Get-LocalUser -Name 'S7' -ErrorAction SilentlyContinue
  if ($user -and $user.Description -ne $mark) { throw 'На планшете уже есть другой пользователь «S7». Ничего с ним не делаю.' }
  if (-not $user) { $user = New-LocalUser -Name 'S7' -NoPassword -AccountNeverExpires -UserMayNotChangePassword -Description $mark }
  Enable-LocalUser -Name 'S7'
  Set-LocalUser -Name 'S7' -PasswordNeverExpires $true
  $sid = $user.SID.Value
  if (-not (Get-LocalGroupMember -SID 'S-1-5-32-545' | Where-Object { $_.SID.Value -eq $sid })) { Add-LocalGroupMember -SID 'S-1-5-32-545' -Member $sid }
  Use-Hive $sid {
    param($hive)
    Set-Reg "$hive\Software\Microsoft\Windows NT\CurrentVersion\Winlogon" 'Shell' "`"$app\S7.exe`"" 'String'
    $sys = "$hive\Software\Microsoft\Windows\CurrentVersion\Policies\System"
    foreach ($n in 'DisableTaskMgr', 'DisableLockWorkstation', 'DisableChangePassword', 'DisableRegistryTools') { Set-Reg $sys $n 1 }
    Set-Reg "$hive\Software\Policies\Microsoft\Windows\System" 'DisableCMD' 1
    Set-Reg "$hive\Control Panel\Desktop" 'DelayLockInterval' -1   # no sign-in after the screen went off
    Set-Reg "$hive\Software\Microsoft\Windows\CurrentVersion\UserProfileEngagement" 'ScoobeSystemSettingEnabled' 0
  }

  # ---------- straight into S7 after switching on ----------
  $before = Join-Path $app 'before.json'
  if (-not (Test-Path $before)) {
    $w = Get-ItemProperty $winlogon
    @{ AutoAdminLogon = $w.AutoAdminLogon; DefaultUserName = $w.DefaultUserName; DefaultDomainName = $w.DefaultDomainName } | ConvertTo-Json | Set-Content $before -Encoding UTF8
  }
  Set-Reg 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\OOBE' 'DisablePrivacyExperience' 1
  Set-Reg 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System' 'EnableFirstLogonAnimation' 0
  Set-Reg $winlogon 'DefaultUserName' 'S7' 'String'
  Set-Reg $winlogon 'DefaultDomainName' $env:COMPUTERNAME 'String'
  Set-Reg $winlogon 'DefaultPassword' '' 'String'
  Remove-ItemProperty $winlogon -Name AutoLogonCount -ErrorAction SilentlyContinue
  Set-Reg $winlogon 'AutoAdminLogon' '1' 'String'
  # on charge the tablet never sleeps, the screen goes off after half an hour
  & powercfg.exe /change standby-timeout-ac 0
  & powercfg.exe /change monitor-timeout-ac 30

  Say "`nГОТОВО. После перезагрузки планшет сам откроет S7." Green
  Say 'Панель ментора: 5 быстрых касаний в левом верхнем углу или 3 секунды держать кнопку «S7», потом PIN.'
  Say 'Осталось: ввести на планшете код из CRM («Класс» → меню планшета → «Код подключения»).'
  $done = $true
} catch {
  Say "`nНЕ ПОЛУЧИЛОСЬ: $($_.Exception.Message)" Red
  Say "(строка $($_.InvocationInfo.ScriptLineNumber))"
  Say 'Сфотографируйте этот экран и отправьте.' Yellow
}
try { [IO.File]::WriteAllLines((Join-Path $kit "Отчёт $($env:COMPUTERNAME).txt"), $log) } catch { Write-Host 'Отчёт на флешку не записался.' }
if ($done -and (Read-Host "`nПерезагрузить сейчас? Напишите да").Trim() -match '^(да|lf|yes|y|д)$') { & shutdown.exe /r /t 3 } else { Read-Host 'Enter — закрыть' }
