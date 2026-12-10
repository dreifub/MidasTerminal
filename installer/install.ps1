# Midas Terminal + MidasFarm installer
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$MT_Home = Join-Path $env:LOCALAPPDATA 'MidasTerminal'
New-Item -ItemType Directory -Force -Path $MT_Home | Out-Null
. (Join-Path $root 'installer\common.ps1')
trap {
  $m = $_.Exception.Message
  Write-Host ''; Write-Host ('  Install failed: ' + $m) -ForegroundColor Red
  $h = Get-MTHint $m; if ($h) { Write-Host ('  Hint: ' + $h) -ForegroundColor Yellow }
  Write-MTError 'install' $m
  if ((Read-Host '  Send an error report to the developer on GitHub? It opens a pre-filled issue you can review first (y/N)') -match '^[yY]') { Open-MTReport 'Install.bat failed' }
  exit 1
}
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
# stop a running Midas Terminal (tray icon) so it restarts with the new version
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -like '*MidasTerminal*launcher.ps1*' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
$home2 = Join-Path $env:LOCALAPPDATA 'MidasTerminal'
$appDir = Join-Path $home2 'app'
New-Item -ItemType Directory -Force -Path $appDir | Out-Null
Copy-Item (Join-Path $root 'dashboard\*') $appDir -Recurse -Force
Copy-Item (Join-Path $root 'installer\launcher.ps1') $home2 -Force
Copy-Item (Join-Path $root 'installer\midas.ico') $home2 -Force
Copy-Item (Join-Path $root 'VERSION') $home2 -Force -ErrorAction SilentlyContinue
# the dashboard reads its own version from app\version.js (shows UPDATE when GitHub has a newer one, reloads after an update)
$ver = if (Test-Path (Join-Path $root 'VERSION')) { (Get-Content (Join-Path $root 'VERSION') -Raw).Trim() } else { '' }
if ($ver) { [IO.File]::WriteAllText((Join-Path $appDir 'version.js'), "window.MT_VERSION = '$ver';", (New-Object System.Text.UTF8Encoding($false))) }
foreach ($f in @('uninstall.ps1', 'collector.ps1', 'api-setup.ps1', 'run_hidden.vbs', 'common.ps1')) { Copy-Item (Join-Path $root "installer\$f") $home2 -Force }
Get-ChildItem $home2 -Recurse -File | Unblock-File -ErrorAction SilentlyContinue
# keep an existing API key on reinstall
$cfgPath = Join-Path $home2 'config.json'
$cfg = if (Test-Path $cfgPath) { Get-Content $cfgPath -Raw | ConvertFrom-Json } else { [pscustomobject]@{} }
$cfg | Add-Member -Force -NotePropertyName wowPath -NotePropertyValue $wow
foreach ($kv in @(@('region', 'us'), @('ruleset', 1), @('houses', @(113)))) {
  if (-not ($cfg.PSObject.Properties.Name -contains $kv[0])) { $cfg | Add-Member -NotePropertyName $kv[0] -NotePropertyValue $kv[1] }
}
$cfg | ConvertTo-Json | Set-Content $cfgPath -Encoding UTF8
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
$s = $shell.CreateShortcut((Join-Path ([Environment]::GetFolderPath('Programs')) 'Midas Terminal - API setup.lnk'))
$s.TargetPath = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
$s.Arguments = "-NoProfile -ExecutionPolicy Bypass -NoExit -File `"$home2\api-setup.ps1`""
$s.IconLocation = "$home2\midas.ico"; $s.WorkingDirectory = $home2; $s.Save()
Write-Host '  Added "Midas Terminal" to your desktop and Start menu' -ForegroundColor Green

# 5. hourly auto-tracking (optional)
Write-Host ''
if ($cfg.PSObject.Properties.Name -contains 'clientId') {
  Write-Host '  Auto-tracking key already saved - keeping it. Testing it now...'
  & (Join-Path $home2 'collector.ps1') -Test
  & (Join-Path $home2 'api-setup.ps1') -Schedule
} else {
  Write-Host '  Optional: hourly auto-tracking pulls your AH from Blizzard''s API so you don''t have to scan in game.'
  Write-Host '  It needs your own free Battle.net developer key - guide: https://github.com/dreifub/MidasTerminal/blob/main/docs/API-SETUP.md'
  $ans = Read-Host '  Set it up now? You need a free Battle.net developer key (Y/n)'
  if ($ans -notmatch '^[nN]') { & (Join-Path $home2 'api-setup.ps1') }
  else { Write-Host '  Skipped. Run "Midas Terminal - API setup" from the Start menu any time.' }
}
Write-Host ''
Write-Host '  In game: scan at the AH with Midas, then type /farm. Log out or /reload to save scans for the dashboard.'
Write-Host ''
$open = Read-Host '  Open Midas Terminal now? (Y/n)'
if ($open -notmatch '^[nN]') {
  Start-Process "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$home2\launcher.ps1`""
}
