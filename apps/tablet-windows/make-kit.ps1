# Puts the folder for a USB stick together:  .\make-kit.ps1 -App <build.ps1 output> -Lego <folder with the installers> [-Out <folder>]
param([Parameter(Mandatory)][string]$App, [Parameter(Mandatory)][string]$Lego, [string]$Out = (Join-Path ([Environment]::GetFolderPath('Desktop')) 'S7 Dell'))
$ErrorActionPreference = 'Stop'
$bom = New-Object Text.UTF8Encoding $true   # Windows PowerShell reads Cyrillic only with it
New-Item -ItemType Directory -Force "$Out\files\app", "$Out\lego" | Out-Null
foreach ($f in 'install', 'remove') {
  $t = [IO.File]::ReadAllText("$PSScriptRoot\kit\$f.ps1", [Text.Encoding]::UTF8) -replace "`r?`n", "`r`n"
  [IO.File]::WriteAllText("$Out\files\$f.ps1", $t, $bom)
  $e = $null
  [void][Management.Automation.Language.Parser]::ParseFile("$Out\files\$f.ps1", [ref]$null, [ref]$e)
  if ($e.Count) { throw "$f.ps1: $($e[0])" }
}
Copy-Item "$App\*" "$Out\files\app" -Recurse -Force
foreach ($f in 'WeDo2.exe', 'SPIKE.msi', 'EV3.msi') {
  $to = "$Out\lego\$f"
  if (-not (Test-Path $to) -or (Get-Item $to).Length -ne (Get-Item "$Lego\$f").Length) { Copy-Item "$Lego\$f" $to }
}
# the Russian file names («Install», «Take the lock off») are written by code points, this file has no BOM
$names = @{
  install = '1 ' + (-join [char[]](0x423,0x441,0x442,0x430,0x43D,0x43E,0x432,0x438,0x442,0x44C))
  remove = '2 ' + (-join [char[]](0x421,0x43D,0x44F,0x442,0x44C,0x20,0x431,0x43B,0x43E,0x43A,0x438,0x440,0x43E,0x432,0x43A,0x443))
}
foreach ($f in 'install', 'remove') {
  [IO.File]::WriteAllText("$Out\$($names[$f]).cmd", "@powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"%~dp0files\$f.ps1`"`r`n", [Text.Encoding]::ASCII)
}
"$Out $([math]::Round((Get-ChildItem $Out -Recurse -File | Measure-Object Length -Sum).Sum / 1GB, 2)) GB"
