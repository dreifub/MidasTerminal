# Midas Terminal + MidasFarm installer
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Write-Host ''
Write-Host '  MIDAS TERMINAL installer' -ForegroundColor Yellow
Write-Host '  ------------------------'

# 1. find the WoW Forever folder
$candidates = @()
foreach ($d in (Get-PSDrive -PSProvider FileSystem | Select-Object -ExpandProperty Root)) {
  $candidates += Join-Path $d 'World of Warcraft\_forever_'
  $candidates += Join-Path $d 'Program Files (x86)\World of Warcraft\_forever_'
  $candidates += Join-Path $d 'Program Files\World of Warcraft\_forever_'
  $candidates += Join-Path $d 'Games\World of Warcraft\_forever_'
}
$wow = $candidates | Where-Object { Test-Path (Join-Path $_ 'Interface') } | Select-Object -First 1
if ($wow) {
  Write-Host "  Found WoW Forever: $wow"
  $ans = Read-Host '  Use this folder? (Y/n)'
  if ($ans -match '^[nN]') { $wow = $null }
}
while (-not $wow) {
  $wow = (Read-Host '  Paste your WoW folder (the one with Interface and WTF, e.g. F:\World of Warcraft\_forever_)').Trim('"', ' ')
  if (-not (Test-Path (Join-Path $wow 'Interface'))) { Write-Host '  That folder has no Interface folder - try again.' -ForegroundColor Red; $wow = $null }
}

# 2. addon
$addons = Join-Path $wow 'Interface\AddOns'
New-Item -ItemType Directory -Force -Path $addons | Out-Null
$dest = Join-Path $addons 'MidasFarm'
if (Test-Path $dest) { Remove-Item $dest -Recurse -Force }
Copy-Item (Join-Path $root 'addon\MidasFarm') $dest -Recurse
Write-Host '  Installed MidasFarm addon' -ForegroundColor Green
if (-not (Test-Path (Join-Path $addons 'Midas'))) {
  Write-Host '  Note: the Midas addon is not installed there - MidasFarm needs it (CurseForge: Midas).' -ForegroundColor Yellow
}

# 3. dashboard app
$home2 = Join-Path $env:LOCALAPPDATA 'MidasTerminal'
$appDir = Join-Path $home2 'app'
New-Item -ItemType Directory -Force -Path $appDir | Out-Null
Copy-Item (Join-Path $root 'dashboard\*') $appDir -Recurse -Force
Copy-Item (Join-Path $root 'installer\launcher.ps1') $home2 -Force
Copy-Item (Join-Path $root 'installer\midas.ico') $home2 -Force
Copy-Item (Join-Path $root 'installer\uninstall.ps1') $home2 -Force
@{ wowPath = $wow } | ConvertTo-Json | Set-Content (Join-Path $home2 'config.json') -Encoding UTF8
Write-Host "  Installed dashboard to $home2" -ForegroundColor Green

# 4. shortcuts
$shell = New-Object -ComObject WScript.Shell
$targets = @(
  (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Midas Terminal.lnk'),
  (Join-Path ([Environment]::GetFolderPath('Programs')) 'Midas Terminal.lnk')
)
foreach ($t in $targets) {
  $s = $shell.CreateShortcut($t)
  $s.TargetPath = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
  $s.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$home2\launcher.ps1`""
  $s.IconLocation = "$home2\midas.ico"
  $s.WorkingDirectory = $home2
  $s.Description = 'Midas Terminal - AH market dashboard'
  $s.Save()
}
Write-Host '  Added "Midas Terminal" to your desktop and Start menu' -ForegroundColor Green
Write-Host ''
Write-Host '  In game: scan at the AH with Midas, then type /farm. Log out or /reload to save scans for the dashboard.'
Write-Host ''
$open = Read-Host '  Open Midas Terminal now? (Y/n)'
if ($open -notmatch '^[nN]') {
  Start-Process "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$home2\launcher.ps1`""
}
