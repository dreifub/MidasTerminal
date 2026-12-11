# Midas Terminal - shared error log + status file (dot-sourced by collector, launcher, api-setup, install)
#   errors.log : one JSON object per line {ts, src, msg, hint}, newest last, capped at 500 lines
#   lastrun.json: the collector's latest run summary
#   app\status.js: both of the above for the dashboard's Logs tab
$MT_Home = if ($MT_Home) { $MT_Home } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
$MT_ErrLog = Join-Path $MT_Home 'errors.log'
$MT_LastRun = Join-Path $MT_Home 'lastrun.json'

function Get-MTHint([string]$msg) {
  switch -Regex ($msg) {
    'History file b\d\d' { return 'Nothing was deleted: the original file is untouched and a copy was saved next to it. Its items skip the daily history update until the file can be read. Use Report to developer so it can be checked.' }
    '\(401\)|Unauthorized' { return 'Client ID or Secret is wrong, or the client changed in the last 10 minutes. Copy both again from develop.battle.net and run "Midas Terminal - API setup".' }
    '\(403\)|Forbidden' { return 'Blizzard refused the request. Check your client still exists on develop.battle.net.' }
    '\(404\)|Not Found' { return 'API route or auction house not found. Check "houses" and "ruleset" in config.json (see docs/API-SETUP.md).' }
    '\(429\)|Too Many' { return 'Rate limited by Blizzard. It tries again in 5 minutes.' }
    '\(5\d\d\)|Service Unavailable|Bad Gateway' { return 'Blizzard''s API is having trouble. It retries 3 times, then again every 5 minutes - nothing to do unless it lasts for hours.' }
    'remote name could not be resolved|Unable to connect|timed out|connection was closed|SSL|TLS' { return 'Network problem: check your internet, VPN or firewall (needs oauth.battle.net and us.api.blizzard.com).' }
    'No API key' { return 'Run "Midas Terminal - API setup" from the Start menu.' }
    'circular reference' { return 'Old collector version - download the latest release and run Install.bat.' }
    'Access to the path|being used by another process' { return 'A file was locked. Usually harmless; it retries next run. If it repeats, close the dashboard and run again.' }
    'WoW folder|Interface' { return 'Check the WoW folder in config.json (wowPath).' }
    default { return '' }
  }
}

# Replace a file the dashboard may be reading at this very moment.
# Build it beside the target, then swap it in with one atomic operation, so a reader
# sees either the whole old file or the whole new one - never half of either, and never nothing.
# If the swap fails the original is left untouched.
function Save-MTText([string]$path, [string]$text) {
  $enc = New-Object System.Text.UTF8Encoding($false)
  $tmp = "$path.tmp"
  [IO.File]::WriteAllText($tmp, $text, $enc)
  if (Test-Path $path) {
    try { [IO.File]::Replace($tmp, $path, $null) }      # Windows ReplaceFile: atomic, keeps the original on failure
    catch { Move-Item -Force $tmp $path }                # other file systems
  } else { Move-Item -Force $tmp $path }
}

function Write-MTError([string]$src, [string]$msg) {
  try {
    $line = [ordered]@{ ts = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds(); src = $src; msg = $msg; hint = (Get-MTHint $msg) } | ConvertTo-Json -Compress
    Add-Content -Path $MT_ErrLog -Value $line -Encoding UTF8
    $lines = @(Get-Content $MT_ErrLog -Encoding UTF8)
    if ($lines.Count -gt 500) { Set-Content -Path $MT_ErrLog -Value ($lines | Select-Object -Last 400) -Encoding UTF8 }
  } catch { }
}

function Update-MTStatus {
  try {
    $errs = @()
    if (Test-Path $MT_ErrLog) { $errs = @(Get-Content $MT_ErrLog -Encoding UTF8 -Tail 100 | Where-Object { $_ -match '^\s*\{.*\}\s*$' }) }
    $last = if (Test-Path $MT_LastRun) { (Get-Content $MT_LastRun -Raw -Encoding UTF8).Trim() } else { 'null' }
    if (-not $last) { $last = 'null' }
    $stp = Join-Path (Join-Path $MT_Home 'data') 'state.json'
    $st = if (Test-Path $stp) { (Get-Content $stp -Raw -Encoding UTF8).Trim() } else { 'null' }
    if (-not $st) { $st = 'null' }
    $js = 'window.MIDAS_STATUS = {"lastRun":' + $last + ',"state":' + $st + ',"errors":[' + ($errs -join ',') + ']};'
    $app = Join-Path $MT_Home 'app'
    # status.js is re-read by the dashboard every 60 seconds, so it must be swapped in, never written over
    if (Test-Path $app) { Save-MTText (Join-Path $app 'status.js') $js }
  } catch { }
}

# Opens a pre-filled GitHub issue on the project repo with the recent error log.
# Nothing is uploaded automatically: the person reviews it and clicks Submit with their own GitHub account,
# and the repo owner gets it in their GitHub notifications. Secrets are never in the log; usernames in paths are masked.
$MT_Repo = 'dreifub/MidasTerminal'
function Open-MTReport([string]$context) {
  try {
    $ver = if (Test-Path (Join-Path $MT_Home 'VERSION')) { (Get-Content (Join-Path $MT_Home 'VERSION') -Raw).Trim() } else { '?' }
    $lines = if (Test-Path $MT_ErrLog) { @(Get-Content $MT_ErrLog -Encoding UTF8 -Tail 25) } else { @() }
    $log = ($lines | ForEach-Object {
      try { $o = $_ | ConvertFrom-Json; '{0}  [{1}] {2}' -f ([DateTimeOffset]::FromUnixTimeSeconds([long]$o.ts).LocalDateTime.ToString('yyyy-MM-dd HH:mm')), $o.src, $o.msg } catch { $_ }
    }) -join "`n"
    $tail = if (Test-Path (Join-Path $MT_Home 'collector.log')) { (Get-Content (Join-Path $MT_Home 'collector.log') -Tail 15) -join "`n" } else { '' }
    $body = "**What happened** (add anything you noticed):`n$context`n`n**Version:** $ver  `n**Windows:** $([Environment]::OSVersion.VersionString)  `n**PowerShell:** $($PSVersionTable.PSVersion)`n`n**Error log**`n``````n$log`n```````n`n**Collector log (last lines)**`n``````n$tail`n``````"
    $body = $body -replace '(?i)([A-Z]:\\Users\\)[^\\\s]+', '$1<you>'
    if ($body.Length -gt 6000) { $body = $body.Substring(0, 6000) + "`n...(trimmed)" }
    $title = "[Error report] v$ver " + $(if ($lines.Count) { try { ($lines[-1] | ConvertFrom-Json).msg } catch { '' } } else { $context })
    $title = $title -replace '(?i)([A-Z]:\\Users\\)[^\\\s]+', '$1<you>'
    if ($title.Length -gt 120) { $title = $title.Substring(0, 120) }
    $url = "https://github.com/$MT_Repo/issues/new?title=" + [uri]::EscapeDataString($title) + '&body=' + [uri]::EscapeDataString($body)
    Start-Process $url
  } catch { Write-Host ('  Could not open the report page: ' + $_.Exception.Message) }
}
