# Midas Terminal launcher
# Copies your newest Midas scan (and MidasFarm data) into data.js, opens the dashboard as an app
# window, and stays in the system tray: closing the window sends the terminal to the taskbar
# (it keeps running in the system tray) instead of quitting. Tray icon > Exit quits. Keeps data.js fresh meanwhile.
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$app  = Join-Path $here 'app'
$cfg  = Get-Content (Join-Path $here 'config.json') -Raw | ConvertFrom-Json
$wtf  = Join-Path $cfg.wowPath 'WTF\Account'
$utf8 = New-Object System.Text.UTF8Encoding($false)
$MT_Home = $here; . (Join-Path $here 'common.ps1')

# Write a file the dashboard reads on a timer: build it beside the target, then rename.
# A rename is instant, so the dashboard never reads a half-written file (data.js is ~17 MB).
function Save-AppFile([string]$path, [string]$text) { Save-MTText $path $text }   # shared helper, see common.ps1

trap { Write-MTError 'launcher' $_.Exception.Message; Update-MTStatus; continue }

function Find-Saved([string]$file) {
  Get-ChildItem -Path $wtf -Filter $file -Recurse -ErrorAction SilentlyContinue |
    Where-Object { $_.Directory.Name -eq 'SavedVariables' } |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
}
function Find-Midas { Find-Saved 'Midas.lua' }
# Auctionator's price history (optional): the one next to Midas.lua, else the newest one
function Find-Auctionator($midas) {
  if ($midas) { $p = Join-Path $midas.DirectoryName 'Auctionator.lua'; if (Test-Path $p) { return Get-Item $p } }
  Find-Saved 'Auctionator.lua'
}
$latin1 = [Text.Encoding]::GetEncoding(28591)   # byte-for-byte: Auctionator stores binary (CBOR) inside its .lua

# JS string literal (fast manual escaping - big files are too slow for ConvertTo-Json)
function JsStr([string]$s) {
  if ($null -eq $s) { return 'null' }
  $s = $s.Replace('\', '\\').Replace('"', '\"').Replace("`r", '\r').Replace("`n", '\n').Replace("`t", '\t')
  $s = $s.Replace([string][char]0x2028, ('\' + 'u2028')).Replace([string][char]0x2029, ('\' + 'u2029')).Replace('</', '<\/')
  return '"' + $s + '"'
}

function Write-Data($midas, $atr) {
  $midasTxt = $null; $farmTxt = $null; $atrTxt = $null
  if ($midas) {
    $farmPath = Join-Path $midas.DirectoryName 'MidasFarm.lua'
    $midasTxt = [IO.File]::ReadAllText($midas.FullName, $utf8)
    if (Test-Path $farmPath) { $farmTxt = [IO.File]::ReadAllText($farmPath, $utf8) }
  }
  if ($atr) { try { $atrTxt = [IO.File]::ReadAllText($atr.FullName, $latin1) } catch { Write-MTError 'launcher' ('Could not read Auctionator.lua: ' + $_.Exception.Message) } }
  $newest = @($midas, $atr) | Where-Object { $_ } | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  $stamp = if ($newest) { $newest.LastWriteTime.ToString('MMM d, h:mm tt') } else { '' }
  $js = 'window.MIDAS_RAW = {"midas":' + (JsStr $midasTxt) + ',"farm":' + (JsStr $farmTxt) + ',"auctionator":' + (JsStr $atrTxt) + ',"loadedAt":' + (JsStr $stamp) + '};'
  Save-AppFile (Join-Path $app 'data.js') $js
}

Update-MTStatus
$midas = Find-Midas
$atr = Find-Auctionator $midas
if ($midas -or $atr) { Write-Data $midas $atr } else {
  # No WoW scan files found right now (folder moved, drive offline, WoW mid-update).
  # Never wipe a data.js that already holds good scans - the dashboard would come up empty.
  $dp = Join-Path $app 'data.js'
  if ((Test-Path $dp) -and ((Get-Item $dp).Length -gt 2)) {
    Write-MTError 'launcher' 'No Midas or Auctionator scan file found - kept the market data already on disk.'
  } else { Save-AppFile $dp '' }
}

# auto-tracking on but the last pull is over an hour old: refresh it in the background
$api = Join-Path $app 'api_data.js'
if ($cfg.clientId -and (-not (Test-Path $api) -or ((Get-Date) - (Get-Item $api).LastWriteTime).TotalMinutes -gt 65)) {
  Start-Process 'wscript.exe' -ArgumentList ('"' + (Join-Path $here 'run_hidden.vbs') + '" "' + (Join-Path $here 'collector.ps1') + '"')
}

# browser for the app window (Edge, then Chrome, then the default browser)
$url = 'file:///' + (((Join-Path $app 'index.html') -replace '\\', '/') -replace ' ', '%20')
$edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
$chrome = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe", "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
function Open-Window {
  if ($edge) { Start-Process $edge "--app=$url --window-size=1600,950" }
  elseif ($chrome) { Start-Process $chrome "--app=$url --window-size=1600,950" }
  else { Start-Process $url }
}

# one copy at a time: launching again just brings the running terminal to the front
$showEvt = New-Object System.Threading.EventWaitHandle($false, [System.Threading.EventResetMode]::AutoReset, 'MidasTerminalShow')
$mutex = New-Object System.Threading.Mutex($false, 'MidasTerminalTray')
if (-not $mutex.WaitOne(0)) { [void]$showEvt.Set(); exit }

function Stamp($f) { if ($f) { $f.LastWriteTime } else { [datetime]::MinValue } }
$last = [datetime]::MinValue; foreach ($f in @($midas, $atr)) { if ((Stamp $f) -gt $last) { $last = Stamp $f } }
function Watch-Scans {   # WoW saves Midas.lua / Auctionator.lua on logout or /reload
  $m = Find-Midas; $a = Find-Auctionator $m
  $newest = [datetime]::MinValue; foreach ($f in @($m, $a)) { if ((Stamp $f) -gt $newest) { $newest = Stamp $f } }
  if ($newest -gt $script:last) {
    Start-Sleep -Seconds 3   # let WoW finish writing
    try { Write-Data $m $a; $script:last = $newest } catch { }
  }
}

try {
  Add-Type -AssemblyName System.Windows.Forms, System.Drawing
  Add-Type -TypeDefinition @"
using System; using System.Text; using System.Runtime.InteropServices;
public static class MTWin {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  // the terminal's window: a visible top-level window whose title starts with "Midas Terminal"
  public static IntPtr Find(string prefix) {
    IntPtr found = IntPtr.Zero;
    EnumWindows(delegate(IntPtr h, IntPtr l) {
      if (!IsWindowVisible(h)) return true;
      StringBuilder sb = new StringBuilder(256); GetWindowText(h, sb, 256);
      if (sb.ToString().StartsWith(prefix, StringComparison.Ordinal)) { found = h; return false; }
      return true;
    }, IntPtr.Zero);
    return found;
  }
}
"@
  $TITLE = 'Midas Terminal'
  $script:pending = [datetime]::MinValue   # a window we started that hasn't appeared yet
  $script:minimizeNext = $false            # minimize it when it appears (reopened after X)
  $script:hadWindow = $false; $script:exiting = $false; $script:tipShown = $false; $script:tick = 0

  function Show-Terminal {
    $h = [MTWin]::Find($TITLE)
    if ($h -ne [IntPtr]::Zero) { [void][MTWin]::ShowWindow($h, 9); [void][MTWin]::SetForegroundWindow($h) }   # 9 = restore
    elseif ((Get-Date) -gt $script:pending -or $script:pending -eq [datetime]::MaxValue) { $script:minimizeNext = $false; $script:pending = (Get-Date).AddSeconds(25); Open-Window }
  }

  $tray = New-Object System.Windows.Forms.NotifyIcon
  $icoPath = Join-Path $here 'midas.ico'
  $tray.Icon = if (Test-Path $icoPath) { New-Object System.Drawing.Icon($icoPath) } else { [System.Drawing.SystemIcons]::Application }
  $tray.Text = 'Midas Terminal'
  $menu = New-Object System.Windows.Forms.ContextMenuStrip
  $miOpen = $menu.Items.Add('Open Midas Terminal'); $miOpen.Font = New-Object System.Drawing.Font($miOpen.Font, [System.Drawing.FontStyle]::Bold)
  $miOpen.add_Click({ Show-Terminal })
  $miPull = $menu.Items.Add('Update market data now')
  $miPull.add_Click({ if ($cfg.clientId) { Start-Process 'wscript.exe' -ArgumentList ('"' + (Join-Path $here 'run_hidden.vbs') + '" "' + (Join-Path $here 'collector.ps1') + '"'); $tray.ShowBalloonTip(3000, 'Midas Terminal', 'Checking Blizzard for a new AH snapshot...', 'Info') } else { $tray.ShowBalloonTip(4000, 'Midas Terminal', 'Auto-tracking is off. Run "Midas Terminal - API setup" from the Start menu.', 'Info') } })
  [void]$menu.Items.Add('-')
  $miExit = $menu.Items.Add('Exit')
  $miExit.add_Click({
    $script:exiting = $true
    $h = [MTWin]::Find($TITLE); if ($h -ne [IntPtr]::Zero) { [void][MTWin]::PostMessage($h, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero) }   # WM_CLOSE
    $tray.Visible = $false; $tray.Dispose(); [System.Windows.Forms.Application]::Exit()
  })
  $tray.ContextMenuStrip = $menu
  $tray.add_MouseDoubleClick({ Show-Terminal })
  $tray.add_BalloonTipClicked({ Show-Terminal })
  $tray.add_MouseClick({ param($sender, $e) if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Left) { Show-Terminal } })   # left-click the tray icon opens it
  $tray.Visible = $true

  $script:pending = (Get-Date).AddSeconds(25); Open-Window

  # ---- update check: GitHub's latest release every hour (no account or key). Writes app\update.js for the
  # dashboard and pops a tray notice once per new version. Runs async so the tray never freezes.
  $myVer = if (Test-Path (Join-Path $here 'VERSION')) { (Get-Content (Join-Path $here 'VERSION') -Raw).Trim() } else { '0.0.0' }
  $script:updTask = $null; $script:updNext = (Get-Date).AddSeconds(30); $script:updShown = ''
  function Start-UpdateCheck {
    try {
      [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
      if (-not $script:http) {
        Add-Type -AssemblyName System.Net.Http
        $script:http = New-Object System.Net.Http.HttpClient; $script:http.Timeout = [TimeSpan]::FromSeconds(30)
        $script:http.DefaultRequestHeaders.UserAgent.ParseAdd('MidasTerminal/' + $myVer)
      }
      $script:updTask = $script:http.GetStringAsync('https://api.github.com/repos/dreifub/MidasTerminal/releases/latest')
    } catch { $script:updTask = $null }
  }
  function Finish-UpdateCheck {
    $t = $script:updTask; $script:updTask = $null
    if ($t.Status -ne 'RanToCompletion') { return }
    $r = $t.Result | ConvertFrom-Json
    $latest = ([string]$r.tag_name) -replace '^[vV]', ''
    if (-not $latest) { return }
    $zip = ($r.assets | Where-Object { $_.name -like '*.zip' } | Select-Object -First 1).browser_download_url
    if (-not $zip) { $zip = $r.html_url }
    $info = [ordered]@{ latest = $latest; url = [string]$r.html_url; zip = [string]$zip; notes = [string]$r.body; published = [string]$r.published_at; checked = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds() }
    Save-AppFile (Join-Path $app 'update.js') ('window.MIDAS_UPDATE = ' + ($info | ConvertTo-Json -Compress) + ';')
    $newer = $false; try { $newer = [version]$latest -gt [version]$myVer } catch { }
    if ($newer -and $script:updShown -ne $latest) {
      $script:updShown = $latest
      $tray.ShowBalloonTip(10000, "Midas Terminal v$latest is out", "You have v$myVer. Open the terminal and type UPD for what's new and the download.", 'Info')
    }
  }

  $timer = New-Object System.Windows.Forms.Timer
  $timer.Interval = 1000
  $timer.add_Tick({
    if ($script:exiting) { return }
    try {
      if ($showEvt.WaitOne(0)) { Show-Terminal }
      $h = [MTWin]::Find($TITLE)
      if ($h -ne [IntPtr]::Zero) {
        if ($script:minimizeNext) { [void][MTWin]::ShowWindow($h, 6); $script:minimizeNext = $false }   # 6 = minimize
        $script:pending = [datetime]::MinValue; $script:hadWindow = $true
      } elseif ($script:hadWindow -and (Get-Date) -gt $script:pending) {
        # the window was closed with X: keep running in the system tray only (click the tray icon to open it again)
        $script:hadWindow = $false; $script:pending = [datetime]::MaxValue
        if (-not $script:tipShown) { $script:tipShown = $true; $tray.ShowBalloonTip(6000, 'Midas Terminal is still running', 'It is in the system tray and keeps tracking. Click the Midas icon to open it. To quit, right-click it and choose Exit.', 'Info') }
      } elseif ((Get-Date) -gt $script:pending) { $script:pending = [datetime]::MaxValue }   # browser never showed a window: stop trying
      $script:tick++
      if ($script:tick % 15 -eq 0) { Watch-Scans }
      if ($script:updTask -and $script:updTask.IsCompleted) { Finish-UpdateCheck }
      elseif (-not $script:updTask -and (Get-Date) -gt $script:updNext) { $script:updNext = (Get-Date).AddHours(1); Start-UpdateCheck }
    } catch { Write-MTError 'launcher' $_.Exception.Message }
  })
  $timer.Start()
  [System.Windows.Forms.Application]::Run()
  $timer.Stop()
} catch {
  # no tray available (very unusual): old behaviour - open the window and refresh data while it's open
  Write-MTError 'launcher' ('Tray icon unavailable: ' + $_.Exception.Message)
  Open-Window
  $deadline = (Get-Date).AddHours(8)
  Start-Sleep -Seconds 20
  while ((Get-Date) -lt $deadline) {
    if (-not (Get-Process -Name msedge, chrome -ErrorAction SilentlyContinue)) { break }
    Watch-Scans; Start-Sleep -Seconds 15
  }
} finally { try { $mutex.ReleaseMutex() } catch { } }
