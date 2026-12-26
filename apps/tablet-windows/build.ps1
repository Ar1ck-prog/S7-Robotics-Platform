# Builds S7.exe with the compiler that every Windows has. Needs the WebView2 SDK (Microsoft.Web.WebView2 from nuget.org, unpacked).
#   .\build.ps1 -Sdk <folder with Microsoft.Web.WebView2.Core.dll, .WinForms.dll and WebView2Loader.dll> [-Out <folder>] [-Test]
param([Parameter(Mandatory)][string]$Sdk, [string]$Out = (Join-Path $PSScriptRoot 'dist'), [switch]$Test)
$ErrorActionPreference = 'Stop'
$csc = Join-Path $env:windir 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
New-Item -ItemType Directory -Force $Out | Out-Null
$dlls = 'Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.WinForms.dll', 'WebView2Loader.dll'
foreach ($d in $dlls) {
  $sig = Get-AuthenticodeSignature (Join-Path $Sdk $d)
  if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch 'O=Microsoft Corporation') { throw "$d is not signed by Microsoft" }
  Copy-Item (Join-Path $Sdk $d) $Out -Force
}
$src = Join-Path $PSScriptRoot 'src'
if ($Test) {
  & $csc /nologo /codepage:65001 "/out:$Out\PolicyTest.exe" "$src\Policy.cs" "$PSScriptRoot\test\PolicyTest.cs"
  if ($LASTEXITCODE) { throw 'test build failed' }
  & "$Out\PolicyTest.exe"
  if ($LASTEXITCODE) { throw 'PolicyTest failed' }
  Remove-Item "$Out\PolicyTest.exe"
}
& $csc /nologo /codepage:65001 /warnaserror /target:winexe /platform:x64 /optimize "/win32icon:$PSScriptRoot\s7.ico" "/out:$Out\S7.exe" `
  "/r:$Out\Microsoft.Web.WebView2.Core.dll" "/r:$Out\Microsoft.Web.WebView2.WinForms.dll" /r:System.Web.Extensions.dll "$src\Policy.cs" "$src\Native.cs" "$src\S7.cs"
if ($LASTEXITCODE) { throw 'build failed' }
Get-ChildItem $Out -File | ForEach-Object { "$($_.Name) $($_.Length)" }
