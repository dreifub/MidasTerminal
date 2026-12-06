# Midas Terminal launcher
# Copies your newest Midas scan (and MidasFarm data) into data.js, opens the dashboard
# as an app window, and keeps data.js fresh while the window stays open.
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$app  = Join-Path $here 'app'
$cfg  = Get-Content (Join-Path $here 'config.json') -Raw | ConvertFrom-Json
$wtf  = Join-Path $cfg.wowPath 'WTF\Account'
$utf8 = New-Object System.Text.UTF8Encoding($false)
$MT_Home = $here; . (Join-Path $here 'common.ps1')
trap { Write-MTError 'launcher' $_.Exception.Message; Update-MTStatus; continue }

function Find-Midas {
  Get-ChildItem -Path $wtf -Filter 'Midas.lua' -Recurse -ErrorAction SilentlyContinue |
    Where-Object { $_.Directory.Name -eq 'SavedVariables' } |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
}

# JS string literal (fast manual escaping - big files are too slow for ConvertTo-Json)
function JsStr([string]$s) {
  if ($null -eq $s) { return 'null' }
  $s = $s.Replace('\', '\\').Replace('"', '\"').Replace("`r", '\r').Replace("`n", '\n').Replace("`t", '\t')
  $s = $s.Replace([string][char]0x2028, ('\' + 'u2028')).Replace([string][char]0x2029, ('\' + 'u2029')).Replace('</', '<\/')
  return '"' + $s + '"'
}

function Write-Data($midas) {
  $farmPath = Join-Path $midas.DirectoryName 'MidasFarm.lua'
  $midasTxt = [IO.File]::ReadAllText($midas.FullName, $utf8)
  $farmTxt  = if (Test-Path $farmPath) { [IO.File]::ReadAllText($farmPath, $utf8) } else { $null }
  $stamp    = $midas.LastWriteTime.ToString('MMM d, h:mm tt')
  $js = 'window.MIDAS_RAW = {"midas":' + (JsStr $midasTxt) + ',"farm":' + (JsStr $farmTxt) + ',"loadedAt":' + (JsStr $stamp) + '};'
  [IO.File]::WriteAllText((Join-Path $app 'data.js'), $js, $utf8)
}

Update-MTStatus
$midas = Find-Midas
if ($midas) { Write-Data $midas } else {
  [IO.File]::WriteAllText((Join-Path $app 'data.js'), '', $utf8)
}

# auto-tracking on but the last pull is over an hour old: refresh it in the background
$api = Join-Path $app 'api_data.js'
if ($cfg.clientId -and (-not (Test-Path $api) -or ((Get-Date) - (Get-Item $api).LastWriteTime).TotalMinutes -gt 65)) {
  Start-Process 'wscript.exe' -ArgumentList ('"' + (Join-Path $here 'run_hidden.vbs') + '" "' + (Join-Path $here 'collector.ps1') + '"')
}

# open as an app window (Edge, then Chrome, then default browser)
$url = 'file:///' + (((Join-Path $app 'index.html') -replace '\\', '/') -replace ' ', '%20')
$edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
$chrome = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe", "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if ($edge) { Start-Process $edge "--app=$url --window-size=1600,950" }
elseif ($chrome) { Start-Process $chrome "--app=$url --window-size=1600,950" }
else { Start-Process $url }

# watch for new scans while the browser is open (WoW saves on logout or /reload).
# Only one watcher at a time; a second launch just refreshes data.js and opens a window.
$mutex = New-Object System.Threading.Mutex($false, 'MidasTerminalWatcher')
if (-not $mutex.WaitOne(0)) { exit }
$last = if ($midas) { $midas.LastWriteTime } else { [datetime]::MinValue }
$deadline = (Get-Date).AddHours(8)
Start-Sleep -Seconds 20
while ((Get-Date) -lt $deadline) {
  if (-not (Get-Process -Name msedge, chrome -ErrorAction SilentlyContinue)) { break }
  $m = Find-Midas
  if ($m -and $m.LastWriteTime -gt $last) {
    Start-Sleep -Seconds 3   # let WoW finish writing
    try { Write-Data $m; $last = $m.LastWriteTime } catch { }
  }
  Start-Sleep -Seconds 15
}
$mutex.ReleaseMutex()
