# Midas Terminal - hourly auction house collector (official Blizzard Game Data API, WoW Forever)
#   collector.ps1 -Setup   ask for your Battle.net API client id/secret and save them (secret encrypted for your Windows user)
#   collector.ps1 -Test    run once and print a summary
#   collector.ps1          run once quietly (what the hourly scheduled task does)
param([switch]$Setup, [switch]$Test)
$ErrorActionPreference = 'Stop'
$here    = Split-Path -Parent $MyInvocation.MyCommand.Path
$cfgPath = Join-Path $here 'config.json'
$dataDir = Join-Path $here 'data'
$appDir  = Join-Path $here 'app'
$logPath = Join-Path $here 'collector.log'
New-Item -ItemType Directory -Force -Path $dataDir | Out-Null
$MT_Home = $here; . (Join-Path $here 'common.ps1')
$started = Get-Date

function Log($msg) {
  $line = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss') + '  ' + $msg
  if ($Test -or $Setup) { Write-Host $line }
  Add-Content -Path $logPath -Value $line
  if ((Get-Item $logPath).Length -gt 512KB) {
    $keep = Get-Content $logPath -Tail 2000; Set-Content -Path $logPath -Value $keep
  }
}

# any unexpected error: record it for the dashboard's Logs tab and stop
trap {
  $m = $_.Exception.Message
  Log ('ERROR ' + $m); Write-MTError 'collector' $m; Write-LastRun $false $m; Update-MTStatus
  if ($Test) { $h = Get-MTHint $m; if ($h) { Write-Host ('  Hint: ' + $h) -ForegroundColor Yellow } }
  exit 9
}
function Write-LastRun([bool]$ok, [string]$msg, $extra) {
  try {
    $r = [ordered]@{ ts = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds(); ok = $ok; msg = $msg; seconds = [int]((Get-Date) - $started).TotalSeconds;
      version = $(if (Test-Path (Join-Path $here 'VERSION')) { (Get-Content (Join-Path $here 'VERSION') -Raw).Trim() } else { '?' }) }
    if ($extra) { foreach ($k in $extra.Keys) { $r[$k] = $extra[$k] } }
    [IO.File]::WriteAllText($MT_LastRun, ($r | ConvertTo-Json -Compress), (New-Object System.Text.UTF8Encoding($false)))
  } catch { }
}
function Fail([string]$msg, [int]$code) { Log $msg; Write-MTError 'collector' $msg; Write-LastRun $false $msg $null; Update-MTStatus; if ($Test) { $h = Get-MTHint $msg; if ($h) { Write-Host ('  Hint: ' + $h) -ForegroundColor Yellow } }; exit $code }

Add-Type -AssemblyName System.Web.Extensions
$ser = New-Object System.Web.Script.Serialization.JavaScriptSerializer
$ser.MaxJsonLength = [int]::MaxValue
$ser.RecursionLimit = 100

$cfg = Get-Content $cfgPath -Raw | ConvertFrom-Json
function Save-Config { $cfg | ConvertTo-Json | Set-Content -Path $cfgPath -Encoding UTF8 }
foreach ($k in @('region', 'ruleset', 'houses')) {
  if (-not ($cfg.PSObject.Properties.Name -contains $k)) {
    $v = switch ($k) { 'region' { 'us' } 'ruleset' { 1 } 'houses' { @(113) } }
    $cfg | Add-Member -NotePropertyName $k -NotePropertyValue $v
  }
}

# ---- setup ---------------------------------------------------------------------
if ($Setup) {
  Write-Host ''
  Write-Host ''
  $id = (Read-Host '  Client ID').Trim()
  $sec = Read-Host '  Client Secret' -AsSecureString
  if (-not $id) { Write-Host '  No client id entered - auto-tracking stays off.'; exit 1 }
  $cfg | Add-Member -Force -NotePropertyName clientId -NotePropertyValue $id
  $cfg | Add-Member -Force -NotePropertyName secret -NotePropertyValue ($sec | ConvertFrom-SecureString)
  Save-Config
  Write-Host '  Saved. Testing...'
  $Test = $true
}

if (-not $cfg.clientId -or -not $cfg.secret) { Fail 'No API key configured - run Midas Terminal - API setup' 1 }

# ---- http ----------------------------------------------------------------------
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
function Get-Secret {
  $ss = $cfg.secret | ConvertTo-SecureString
  $b = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($ss)
  try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($b) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b) }
}
function Get-Token {
  $wc = New-Object System.Net.WebClient
  $pair = [Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes($cfg.clientId + ':' + (Get-Secret)))
  $wc.Headers.Add('Authorization', "Basic $pair")
  $form = New-Object System.Collections.Specialized.NameValueCollection
  $form.Add('grant_type', 'client_credentials')
  $resp = [Text.Encoding]::UTF8.GetString($wc.UploadValues('https://oauth.battle.net/token', 'POST', $form))
  return $ser.DeserializeObject($resp)['access_token']
}
# GET with gzip; $ims (unix seconds) makes it conditional: returns $null with $script:ApiStatus = 304 when unchanged.
# Sets $script:ApiLastMod (unix seconds) from the Last-Modified header when present.
function Get-Api($path, $token, $ns = 'dynamic', $ims = 0) {
  $url = "https://$($cfg.region).api.blizzard.com$path" + $(if ($path.Contains('?')) { '&' } else { '?' }) + "namespace=$ns-forever-$($cfg.region)&locale=en_US"
  $req = [System.Net.HttpWebRequest]::Create($url)
  $req.Headers.Add('Authorization', "Bearer $token")
  $req.AutomaticDecompression = [System.Net.DecompressionMethods]::GZip -bor [System.Net.DecompressionMethods]::Deflate
  $req.Timeout = 120000; $req.ReadWriteTimeout = 300000
  if ($ims -gt 0) { $req.IfModifiedSince = [DateTimeOffset]::FromUnixTimeSeconds([long]$ims).UtcDateTime }
  $script:ApiStatus = 200; $script:ApiLastMod = 0
  try { $resp = $req.GetResponse() }
  catch {
    $ex = $_.Exception
    while ($ex -and -not ($ex -is [System.Net.WebException])) { $ex = $ex.InnerException }
    if ($ex -and $ex.Response -and [int]$ex.Response.StatusCode -eq 304) { $script:ApiStatus = 304; $ex.Response.Close(); return $null }
    throw
  }
  try {
    $lm = $resp.Headers['Last-Modified']
    if ($lm) {
      try { $script:ApiLastMod = [DateTimeOffset]::new([DateTime]::SpecifyKind([DateTime]::ParseExact($lm, 'r', [Globalization.CultureInfo]::InvariantCulture), [DateTimeKind]::Utc)).ToUnixTimeSeconds() } catch { }
    }
    $sr = New-Object IO.StreamReader($resp.GetResponseStream(), [Text.Encoding]::UTF8)
    $body = $sr.ReadToEnd(); $sr.Close()
  } finally { $resp.Close() }
  return $ser.DeserializeObject($body)
}

# retry transient server errors (5xx, timeouts, dropped connections) up to 3 attempts
function Get-ApiRetry($path, $token, $ns = 'dynamic', $ims = 0) {
  $wait = @(5, 20)
  for ($try = 1; ; $try++) {
    try { return Get-Api $path $token $ns $ims }
    catch {
      $m = $_.Exception.Message
      $transient = $m -match '\(5\d\d\)|Bad Gateway|Service Unavailable|Gateway Timeout|timed out|connection was closed|underlying connection'
      if (-not $transient -or $try -ge 3) { throw }
      Log ("Retrying $path after: $m")
      Start-Sleep -Seconds $wait[$try - 1]
    }
  }
}

# ---- Umbral Market: free WoW Forever price data (read from Blizzard about once an hour) ------------------
# Used next to YOUR OWN Blizzard pull, never instead of it: it backfills days you have no data for (up to 90)
# and covers items when Blizzard's API fails. Terms: the dashboard shows "Data by Umbral Market" wherever prices
# appear, and we ask for each house at most about once an hour. config.json "umbral": false turns it off.
$useUmbral = -not ($cfg.PSObject.Properties.Name -contains 'umbral') -or [bool]$cfg.umbral
$ver = if (Test-Path (Join-Path $here 'VERSION')) { (Get-Content (Join-Path $here 'VERSION') -Raw).Trim() } else { '?' }
function Get-Umbral($path) {
  $req = [System.Net.HttpWebRequest]::Create('https://umbralmarket.com' + $path)
  $req.UserAgent = "MidasTerminal/$ver (+https://github.com/dreifub/MidasTerminal)"
  $req.AutomaticDecompression = [System.Net.DecompressionMethods]::GZip -bor [System.Net.DecompressionMethods]::Deflate
  $req.Timeout = 60000; $req.ReadWriteTimeout = 180000
  $resp = $req.GetResponse()
  try { $sr = New-Object IO.StreamReader($resp.GetResponseStream()); $txt = $sr.ReadToEnd() } finally { $resp.Close() }
  return ,$ser.DeserializeObject($txt)
}
# our house on Umbral: ruleset (1 = PvP) + faction (house 110 Alliance, 113 Horde, 116 Blackwater)
function Get-UmbralHouse {
  $slug = switch ([int]$cfg.ruleset) { 1 { 'pvp' } default { 'normal' } }
  $fac = switch ([int](@($cfg.houses)[0])) { 110 { 'alliance' } 116 { 'neutral' } default { 'horde' } }
  $h = Get-Umbral "/api/forever/v1/houses?region=$($cfg.region)"
  foreach ($st in $h['sets']) {
    $r = ([string]$st['ruleset']).ToLower(); $l = ([string]$st['label']).ToLower()
    if (($r -eq $slug -or $l -eq $slug) -and -not $st['empty']) { return @{ id = [long]$st['houses'][$fac]; set = [string]$st['set']; faction = $fac; updated = [long]$h['updated'] } }
  }
  throw "Umbral Market lists no $slug house for region $($cfg.region)"
}

# ---- collect ---------------------------------------------------------------------
$now = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
$day = ([datetime]::Now.Date - [datetime]'2020-01-01').Days       # Midas day index (local days since 2020-01-01)

# Blizzard publishes a new auction snapshot about once an hour. The task runs every 5 minutes:
# no network at all until a snapshot is due, then a conditional request that only downloads when it changed.
$statePath = Join-Path $dataDir 'state.json'
$state = [ordered]@{ lastMod = [long]0; lastPull = [long]0; lastCheck = [long]0; checks = [long]0; lastRoll = [long]0; histTs = [long]0; hDays = [long]14; umbralDay = [long]0 }
if (Test-Path $statePath) {
  try { $st = Get-Content $statePath -Raw | ConvertFrom-Json; foreach ($k in @('lastMod', 'lastPull', 'lastCheck', 'checks', 'lastRoll', 'histTs', 'hDays', 'umbralDay')) { if ($null -ne $st.$k) { $state[$k] = [long]$st.$k } } } catch { }
}
function Save-State { try { [IO.File]::WriteAllText($statePath, ($state | ConvertTo-Json -Compress), (New-Object System.Text.UTF8Encoding($false))) } catch { } }
if (-not $Test -and $state.lastMod -gt 0 -and ($now - $state.lastMod) -lt 50 * 60) {
  $state.lastCheck = $now; Save-State; Update-MTStatus
  exit 0   # next snapshot not due yet
}

try { $token = Get-Token } catch { Fail ('Login to the Battle.net API failed: ' + $_.Exception.Message) 2 }

# per item: low unit price, units, auctions, and price ladder (price -> units)
$low = New-Object 'System.Collections.Generic.Dictionary[int,long]'
$qty = New-Object 'System.Collections.Generic.Dictionary[int,long]'
$cnt = New-Object 'System.Collections.Generic.Dictionary[int,int]'
$lad = New-Object 'System.Collections.Generic.Dictionary[int,object]'
# every listing by its auction ID: [item, units, unit price, time-left code] - used to spot real sales
$lst = New-Object 'System.Collections.Generic.Dictionary[long,long[]]'
$stack = New-Object 'System.Collections.Generic.HashSet[int]'      # stackable / commodity items (tracked hourly)
$TLCODE = @{ SHORT = 0; MEDIUM = 1; LONG = 2; VERY_LONG = 3 }
$total = 0
function Add-Listing([int]$id, [long]$unit, [long]$q) {
  if ($unit -le 0 -or $q -le 0) { return }
  if ($low.ContainsKey($id)) {
    if ($unit -lt $low[$id]) { $low[$id] = $unit }
    $qty[$id] += $q; $cnt[$id] += 1
  } else {
    $low[$id] = $unit; $qty[$id] = $q; $cnt[$id] = 1
    $lad[$id] = New-Object 'System.Collections.Generic.SortedDictionary[long,long]'
  }
  $l = $lad[$id]
  if ($l.ContainsKey($unit)) { $l[$unit] += $q } else { $l[$unit] = $q }
}

$first = $true; $snapAt = [long]0; $partial = $false
foreach ($house in $cfg.houses) {
  foreach ($kind in @('', '/commodities')) {
    $ims = if ($first -and -not $Test) { $state.lastMod } else { 0 }
    try { $res = Get-ApiRetry "/data/wow/ruleset/$($cfg.ruleset)/auctions/$house$kind" $token 'dynamic' $ims }
    catch { $m = "House $house$kind failed: $($_.Exception.Message)"; Log $m; Write-MTError 'collector' $m; $first = $false; $partial = $true; continue }
    if ($first) {
      $first = $false
      $snapAt = if ($script:ApiLastMod -gt 0) { [long]$script:ApiLastMod } else { [long]$now }
      if (-not $Test -and ($script:ApiStatus -eq 304 -or ($script:ApiLastMod -gt 0 -and $script:ApiLastMod -le $state.lastMod))) {
        $state.lastCheck = $now; $state.checks = $state.checks + 1; Save-State; Update-MTStatus
        Log 'No new snapshot yet'
        exit 0
      }
    }
    if ($null -eq $res) { continue }
    if (-not $res.ContainsKey('auctions') -or $null -eq $res['auctions']) { continue }
    $isCom = $kind -ne ''
    foreach ($a in $res['auctions']) {
      $item = $a['item']; if ($null -eq $item) { continue }
      $id = [int]$item['id']
      $q = if ($a.ContainsKey('quantity')) { [long]$a['quantity'] } else { 1 }
      if ($a.ContainsKey('unit_price')) { $unit = [long]$a['unit_price'] }
      elseif ($a.ContainsKey('buyout') -and $q -gt 0) { $unit = [long][math]::Round([double]$a['buyout'] / $q) }
      else { continue }   # bid-only
      Add-Listing $id $unit $q
      if ($isCom -or $q -gt 1) { [void]$stack.Add($id) }
      if ($a.ContainsKey('id')) {
        $tl = 3; $tk = [string]$a['time_left']; if ($TLCODE.ContainsKey($tk)) { $tl = $TLCODE[$tk] }
        $e = New-Object 'long[]' 4; $e[0] = $id; $e[1] = $q; $e[2] = $unit; $e[3] = $tl
        $aid = [long]$a['id']; if ($isCom) { $aid = -$aid }   # commodity IDs kept apart from item-auction IDs
        $lst[$aid] = $e
      }
      $total++
    }
  }
}
# Blizzard failed (fully, or the commodities half): take the missing items from Umbral Market's latest scan
$umbralFill = 0; $umbralMv = New-Object 'System.Collections.Generic.Dictionary[int,long]'
if (($partial -or $total -eq 0) -and $useUmbral) {
  try {
    $u = Get-UmbralHouse
    $it = Get-Umbral "/api/forever/v1/items?region=$($cfg.region)&set=$($u.set)&faction=$($u.faction)"
    $f = @($it['fields']); $ix = @{}; for ($j = 0; $j -lt $f.Count; $j++) { $ix[[string]$f[$j]] = $j }
    foreach ($r in $it['rows']) {
      if ([string]$r[$ix['bkey']]) { continue }                       # random-suffix variants: skip
      $id = [int]$r[$ix['id']]; if ($low.ContainsKey($id)) { continue }   # Blizzard's own data wins
      $p = [long]$r[$ix['minp']]; $q = [long]$r[$ix['qty']]; if ($p -le 0 -or $q -le 0) { continue }
      Add-Listing $id $p $q; $cnt[$id] = [int]$r[$ix['n']]; $umbralMv[$id] = [long]$r[$ix['mkt']]; $umbralFill++
    }
    if ($umbralFill) {
      $total += $umbralFill
      if ($snapAt -le 0) { $snapAt = if ($u.updated -gt 0) { $u.updated } else { [long]$now } }
      Log ("Blizzard pull incomplete - {0} items filled from Umbral Market" -f $umbralFill)
    }
  } catch { Log ('Umbral Market fallback failed: ' + $_.Exception.Message) }
}
if ($total -eq 0) { Fail 'API returned no auctions - nothing saved' 3 }

# market value: average price of the cheapest 15% of units (at least 1) - one troll listing can't move it
$mv = New-Object 'System.Collections.Generic.Dictionary[int,long]'
foreach ($id in $lad.Keys) {
  $need = [math]::Max([long]1, [long][math]::Ceiling($qty[$id] * 0.15)); $got = [long]0; $cost = [double]0
  foreach ($kv in $lad[$id].GetEnumerator()) {
    $take = [math]::Min([long]$kv.Value, $need - $got); $got += $take; $cost += [double]$take * $kv.Key
    if ($got -ge $need) { break }
  }
  $mv[$id] = [long][math]::Round($cost / [math]::Max(1, $got))
}
foreach ($kv in $umbralMv.GetEnumerator()) { if ($kv.Value -gt 0) { $mv[$kv.Key] = $kv.Value } }

# ---- history store ---------------------------------------------------------------
# JSON is written by hand: JavaScriptSerializer.Serialize trips over PowerShell's hidden
# PSObject wrappers ("circular reference ... PSParameterizedProperty"). Reading is fine.
$utf8 = New-Object System.Text.UTF8Encoding($false)
function Load-Json($name) {
  $p = Join-Path $dataDir $name
  if (Test-Path $p) { try { return ,$ser.DeserializeObject([IO.File]::ReadAllText($p)) } catch { Log "Could not read $name, starting fresh" } }   # the comma stops PowerShell unwrapping a 1-item list
  return $null
}
function Save-Text($path, [string]$text) {
  [IO.File]::WriteAllText("$path.tmp", $text, $utf8)
  Move-Item -Force "$path.tmp" $path
}
function Save-Gz($path, [string]$text) {
  $fs = [IO.File]::Create("$path.tmp")
  try { $gz = New-Object IO.Compression.GZipStream($fs, [IO.Compression.CompressionMode]::Compress); $b = $utf8.GetBytes($text); $gz.Write($b, 0, $b.Length); $gz.Close() } finally { $fs.Close() }
  Move-Item -Force "$path.tmp" $path
}
function Read-Gz($path) {
  $fs = [IO.File]::OpenRead($path)
  try { $gz = New-Object IO.Compression.GZipStream($fs, [IO.Compression.CompressionMode]::Decompress); $sr = New-Object IO.StreamReader($gz, $utf8); return $sr.ReadToEnd() } finally { $fs.Close() }
}
function JStr($v) { if ($null -eq $v) { 'null' } else { $ser.Serialize([string]$v) } }

# items tracked hourly long-term: anything stackable or a commodity, ever seen (grows, never shrinks)
$trackPath = Join-Path $dataDir 'tracked.txt'
if (Test-Path $trackPath) { foreach ($x in ([IO.File]::ReadAllText($trackPath)).Split(',')) { if ($x) { [void]$stack.Add([int]$x) } } }
Save-Text $trackPath ((@($stack) | Sort-Object) -join ',')

# ---- estimated sales from listing IDs ------------------------------------------------
# A listing that disappears while it still had hours left was almost certainly bought
# (a seller cancelling looks the same, so this is still an estimate). One that disappears
# in its last 30 minutes most likely expired, so it isn't counted. Listings that shrink
# (part of a stack bought) count the units that went.
$sold = New-Object 'System.Collections.Generic.Dictionary[int,object]'
$prevAt = [long]0
$lstPath = Join-Path $dataDir 'listings.gz'
if (-not $partial -and (Test-Path $lstPath) -and $state.lastPull -gt 0 -and ($now - $state.lastPull) -lt 6 * 3600) {
  try {
    $lines = (Read-Gz $lstPath).Split("`n")
    $prevAt = [long]$lines[0]
    for ($li = 1; $li -lt $lines.Length; $li++) {
      $ln = $lines[$li]; if ($ln.Length -lt 3) { continue }
      $f = $ln.Split(' '); $aid = [long]$f[0]; $id = [int]$f[1]; $q = [long]$f[2]; $unit = [long]$f[3]; $tl = [int]$f[4]
      $gone = [long]0; $cur = $null
      if ($lst.TryGetValue($aid, [ref]$cur)) { if ($cur[1] -lt $q) { $gone = $q - $cur[1] } }
      elseif ($tl -ge 2) { $gone = $q }
      elseif ($tl -eq 1 -and $mv.ContainsKey($id) -and $unit -le $mv[$id] * 1.1) { $gone = $q }   # 30 min-2 h left and priced to sell
      if ($gone -gt 0) {
        $e = $null; if (-not $sold.TryGetValue($id, [ref]$e)) { $e = New-Object 'long[]' 2; $sold[$id] = $e }
        $e[0] += $gone; $e[1] += $gone * $unit
      }
    }
  } catch { Log ('Could not compare listings: ' + $_.Exception.Message) }
}
if (-not $partial) {
  $sb = New-Object System.Text.StringBuilder; [void]$sb.Append([string][long]$snapAt)
  foreach ($kv in $lst.GetEnumerator()) { $v = $kv.Value; [void]$sb.Append("`n").Append([string]$kv.Key).Append(' ').Append([string]$v[0]).Append(' ').Append([string]$v[1]).Append(' ').Append([string]$v[2]).Append(' ').Append([string]$v[3]) }
  Save-Gz $lstPath $sb.ToString()
}

# hourly snapshots, last 48 hours: { "snaps": [ { "ts": N, "d": { "id": [low, units, auctions, market value, sold] } } ] }
$snaps = New-Object System.Collections.ArrayList
$hourly = Load-Json 'hourly.json'
$dropped = 0
if ($hourly -is [System.Collections.IDictionary] -and $hourly.ContainsKey('snaps')) {
  foreach ($s in @($hourly['snaps'])) {
    try {
      if (-not ($s -is [System.Collections.IDictionary]) -or -not ($s['d'] -is [System.Collections.IDictionary])) { throw 'bad snapshot' }
      if ($now - [long]$s['ts'] -gt 48 * 3600) { continue }
      $gearToo = ($now - [long]$s['ts']) -le 24 * 3600     # one-off gear keeps 24 h of hourly points, tracked items 48 h (older hours are in the history files)
      $ok = New-Object 'System.Collections.Generic.Dictionary[string,object]'
      foreach ($kv in $s['d'].GetEnumerator()) { if (-not $gearToo -and -not $stack.Contains([int]$kv.Key)) { continue }; try { $v = $kv.Value; if (-not ($v -is [array]) -or $v.Count -lt 3) { throw 'bad' }; $a = New-Object 'long[]' 5; $a[0] = [long]$v[0]; $a[1] = [long]$v[1]; $a[2] = [long]$v[2]; if ($v.Count -ge 5) { $a[3] = [long]$v[3]; $a[4] = [long]$v[4] } else { $a[3] = $a[0] }; $ok[[string]$kv.Key] = $a } catch { $dropped++ } }
      $c2 = New-Object 'System.Collections.Generic.Dictionary[string,object]'; $c2['ts'] = [long]$s['ts']; $c2['d'] = $ok
      [void]$snaps.Add($c2)
    } catch { $dropped++ }
  }
}
$d = New-Object 'System.Collections.Generic.Dictionary[string,object]'
foreach ($id in $low.Keys) { $a = New-Object 'long[]' 5; $a[0] = $low[$id]; $a[1] = $qty[$id]; $a[2] = $cnt[$id]; $a[3] = $mv[$id]; if ($sold.ContainsKey($id)) { $a[4] = $sold[$id][0] }; $d[[string]$id] = $a }
$snap = New-Object 'System.Collections.Generic.Dictionary[string,object]'
$snap['ts'] = [long]$snapAt; $snap['d'] = $d
[void]$snaps.Add($snap)
$sb = New-Object System.Text.StringBuilder
[void]$sb.Append('{"snaps":[')
$first = $true
foreach ($s in $snaps) {
  if (-not $first) { [void]$sb.Append(',') }; $first = $false
  [void]$sb.Append('{"ts":').Append([string][long]$s['ts']).Append(',"d":{')
  $f2 = $true
  foreach ($kv in $s['d'].GetEnumerator()) {
    if (-not $f2) { [void]$sb.Append(',') }; $f2 = $false
    $v = $kv.Value
    [void]$sb.Append('"').Append($kv.Key).Append('":[').Append([string]$v[0]).Append(',').Append([string]$v[1]).Append(',').Append([string]$v[2]).Append(',').Append([string]$v[3]).Append(',').Append([string]$v[4]).Append(']')
  }
  [void]$sb.Append('}}')
}
[void]$sb.Append(']}')
Save-Text (Join-Path $dataDir 'hourly.json') $sb.ToString()

# daily candles of the lowest price, last 35 days for tracked items and 14 for gear (older days move to the history files):
# { "id": { "day": [open, high, low, close, units at close, est. units sold, est. value sold, market value at close] } }
$loaded = Load-Json 'candles.json'
$candles = New-Object 'System.Collections.Generic.Dictionary[string,object]'
function To-Candle($v) {
  if (-not ($v -is [array]) -or $v.Count -lt 5) { throw 'bad' }
  $a = New-Object 'long[]' 8; for ($j = 0; $j -lt 5; $j++) { $a[$j] = [long]$v[$j] }
  if ($v.Count -ge 7) { $a[5] = [long]$v[5]; $a[6] = [long]$v[6] }
  $a[7] = if ($v.Count -ge 8) { [long]$v[7] } else { $a[3] }
  return ,$a
}
if ($loaded -is [System.Collections.IDictionary]) {
  foreach ($it in $loaded.GetEnumerator()) {
    if (-not ($it.Value -is [System.Collections.IDictionary])) { $dropped++; continue }
    $days = New-Object 'System.Collections.Generic.Dictionary[string,object]'
    foreach ($kv in $it.Value.GetEnumerator()) { try { [void][int]$kv.Key; $days[[string]$kv.Key] = (To-Candle $kv.Value) } catch { $dropped++ } }
    if ($days.Count) { $candles[[string]$it.Key] = $days }
  }
}
$dk = [string]$day
foreach ($id in $low.Keys) {
  $k = [string]$id; $p = [long]$low[$id]
  if (-not $candles.ContainsKey($k)) { $candles[$k] = New-Object 'System.Collections.Generic.Dictionary[string,object]' }
  $c = $candles[$k]
  $a = New-Object 'long[]' 8
  if ($c.ContainsKey($dk)) {
    $o = $c[$dk]
    $a[0] = [long]$o[0]; $a[1] = [math]::Max([long]$o[1], $p); $a[2] = [math]::Min([long]$o[2], $p); $a[5] = [long]$o[5]; $a[6] = [long]$o[6]
  } else { $a[0] = $p; $a[1] = $p; $a[2] = $p }
  $a[3] = $p; $a[4] = [long]$qty[$id]; $a[7] = [long]$mv[$id]
  if ($sold.ContainsKey($id)) { $a[5] += $sold[$id][0]; $a[6] += $sold[$id][1] }
  $c[$dk] = $a
}
function Candle-Json($v) { '[' + ([string]$v[0]) + ',' + ([string]$v[1]) + ',' + ([string]$v[2]) + ',' + ([string]$v[3]) + ',' + ([string]$v[4]) + ',' + ([string]$v[5]) + ',' + ([string]$v[6]) + ',' + ([string]$v[7]) + ']' }

# ---- long-term history (once a day): app/hist/bNN.js, 64 files split by item ID ----------------
#   d = daily candles of tracked items (400 days, then weekly)   w = weekly candles (3 years)
#   h = hourly [ts, low, units, market value, sold] of tracked items for the last $hDays days (14)
# The dashboard loads one of these only when you open an item, so they never slow it down.
$histDir = Join-Path $appDir 'hist'
New-Item -ItemType Directory -Force -Path $histDir | Out-Null
$NB = 64
function WeekOf([int]$dd) { $dd - (($dd + 2) % 7) }   # Monday that starts the week (day 0 = Wed 2020-01-01)
function Merge-Week($w, [string]$wk, $v) {
  if (-not $w.ContainsKey($wk)) { $w[$wk] = $v.Clone(); return }
  $o = $w[$wk]; $o[1] = [math]::Max($o[1], $v[1]); $o[2] = [math]::Min($o[2], $v[2]); $o[3] = $v[3]; $o[4] = $v[4]; $o[5] += $v[5]; $o[6] += $v[6]; $o[7] = $v[7]
}
# ---- Umbral Market backfill (once a day): fills days you have no data for, up to 90 days back -----------
# Your own candles always win; tracked items get the full 90 days, one-off gear only its 14-day daily window.
$forceRoll = $false; $umbralAdded = 0
if ($useUmbral -and -not $partial -and $state.umbralDay -lt $day) {
  try {
    $u = Get-UmbralHouse
    $hist = Get-Umbral "/api/forever/v1/history?region=$($cfg.region)&house=$($u.id)"
    $dayIdx = New-Object System.Collections.Generic.List[int]
    foreach ($t in $hist['days']) { $dayIdx.Add(([DateTimeOffset]::FromUnixTimeSeconds([long]$t).UtcDateTime.Date - [datetime]'2020-01-01').Days) }
    foreach ($kv in $hist['items'].GetEnumerator()) {
      $k = [string]$kv.Key; $isT = $stack.Contains([int]$k); $arr = $kv.Value
      if ($null -eq $arr) { continue }
      for ($i = 0; $i -lt $arr.Count -and $i -lt $dayIdx.Count; $i++) {
        $v = $arr[$i]; if ($null -eq $v) { continue }
        $dd = $dayIdx[$i]
        if ($dd -ge $day) { continue }                                # today comes from your own pull
        if (-not $isT -and $dd -lt $day - 14) { continue }
        $p = [long]$v[0]; if ($p -le 0) { continue }
        if (-not $candles.ContainsKey($k)) { $candles[$k] = New-Object 'System.Collections.Generic.Dictionary[string,object]' }
        $c = $candles[$k]; $ds = [string]$dd
        if ($c.ContainsKey($ds)) { continue }
        $a = New-Object 'long[]' 8; $a[0] = $p; $a[1] = $p; $a[2] = $p; $a[3] = $p; $a[4] = [long]$v[3]; $a[7] = [long]$v[1]
        $c[$ds] = $a; $umbralAdded++
        if ($dd -lt $day - 35) { $forceRoll = $true }
      }
    }
    $state.umbralDay = $day
    Log ("Umbral Market: filled {0} item-days you had no data for" -f $umbralAdded)
  } catch { Log ('Umbral Market backfill failed: ' + $_.Exception.Message) }
}

$rolled = $false
if (-not $partial -and ($state.lastRoll -lt $day -or $forceRoll)) {
  $keepDays = 35; $hKeep = [math]::Max(7, [int]$state.hDays)
  $dayStart = [DateTimeOffset]::new([datetime]::Now.Date).ToUnixTimeSeconds()
  # what moves out of candles.json / hourly.json, grouped by file
  $moveC = @{}; $moveH = @{}
  foreach ($k in @($candles.Keys)) {
    $c = $candles[$k]; $b = [int]$k % $NB
    foreach ($dd in @($c.Keys)) {
      if ([int]$dd -lt $day - $(if ($stack.Contains([int]$k)) { $keepDays } else { 14 })) {   # one-off gear: 14 days daily, then weekly
        if (-not $moveC.ContainsKey($b)) { $moveC[$b] = New-Object System.Collections.ArrayList }
        [void]$moveC[$b].Add(@($k, $dd, $c[$dd])); [void]$c.Remove($dd)
      }
    }
    if ($c.Count -eq 0) { [void]$candles.Remove($k) }
  }
  foreach ($s in $snaps) {
    $ts = [long]$s['ts']; if ($ts -le $state.histTs -or $ts -ge $dayStart) { continue }
    foreach ($kv in $s['d'].GetEnumerator()) {
      if (-not $stack.Contains([int]$kv.Key)) { continue }
      $b = [int]$kv.Key % $NB
      if (-not $moveH.ContainsKey($b)) { $moveH[$b] = New-Object System.Collections.ArrayList }
      [void]$moveH[$b].Add(@($kv.Key, $ts, $kv.Value))
    }
    if ($ts -gt $state.histTs) { $state.histTs = $ts }
  }
  $hCut = $now - $hKeep * 86400
  for ($b = 0; $b -lt $NB; $b++) {
    $path = Join-Path $histDir ('b{0:D2}.js' -f $b)
    $D = @{}; $W = @{}; $H = @{}; $bad = $null
    if (Test-Path $path) {
      try {
        $txt = [IO.File]::ReadAllText($path); $txt = $txt.Substring($txt.IndexOf('=', $txt.IndexOf('MT_HIST[')) + 1).TrimEnd().TrimEnd(';')
        $o = $ser.DeserializeObject($txt)
        foreach ($it in $o['d'].GetEnumerator()) { $m = @{}; foreach ($kv in $it.Value.GetEnumerator()) { $m[[string]$kv.Key] = (To-Candle $kv.Value) }; $D[[string]$it.Key] = $m }
        foreach ($it in $o['w'].GetEnumerator()) { $m = @{}; foreach ($kv in $it.Value.GetEnumerator()) { $m[[string]$kv.Key] = (To-Candle $kv.Value) }; $W[[string]$it.Key] = $m }
        foreach ($it in $o['h'].GetEnumerator()) { $l = New-Object System.Collections.ArrayList; foreach ($r in $it.Value) { if ([long]$r[0] -ge $hCut) { $x = New-Object 'long[]' 5; for ($j = 0; $j -lt 5; $j++) { $x[$j] = [long]$r[$j] }; [void]$l.Add($x) } }; if ($l.Count) { $H[[string]$it.Key] = $l } }
      } catch { $bad = $_.Exception.Message }
    }
    if ($null -ne $bad) {
      # A history file we can't read is NEVER rewritten: that would erase its items' long-term history for good.
      # Keep the original, back it up once (bNN.bad-<date>.js), skip this bucket today, and keep the days that
      # were due to move into it: daily candles stay in candles.json for the next rollover, the hourly rows go
      # to bNN.held-<date>.json so they can be recovered.
      $bk = $null
      try {
        $len = (Get-Item $path).Length
        $same = @(Get-ChildItem $histDir -File -Filter ('b{0:D2}.bad-*.js' -f $b) -ErrorAction SilentlyContinue | Where-Object { $_.Length -eq $len })
        if ($same.Count) { $bk = $same[0].Name }
        else { $bk = 'b{0:D2}.bad-{1}.js' -f $b, (Get-Date -Format 'yyyy-MM-dd-HHmm'); Copy-Item -LiteralPath $path -Destination (Join-Path $histDir $bk) -ErrorAction Stop }
      } catch { $bk = $null; Log ("Could not back up history file b{0:D2}: {1}" -f $b, $_.Exception.Message) }
      $kept = 0
      if ($moveC.ContainsKey($b)) {
        foreach ($r in $moveC[$b]) { $k = $r[0]; if (-not $candles.ContainsKey($k)) { $candles[$k] = New-Object 'System.Collections.Generic.Dictionary[string,object]' }; if (-not $candles[$k].ContainsKey($r[1])) { $candles[$k][$r[1]] = $r[2]; $kept++ } }
      }
      $held = $null
      if ($moveH.ContainsKey($b)) {
        try {
          $hb = New-Object System.Text.StringBuilder; [void]$hb.Append('['); $f1 = $true
          foreach ($r in $moveH[$b]) { $v = $r[2]; if (-not $f1) { [void]$hb.Append(',') }; $f1 = $false; [void]$hb.Append('[').Append([string]$r[0]).Append(',').Append([string][long]$r[1]).Append(',').Append([string][long]$v[0]).Append(',').Append([string][long]$v[1]).Append(',').Append([string][long]$v[3]).Append(',').Append([string][long]$v[4]).Append(']') }
          [void]$hb.Append(']'); $held = 'b{0:D2}.held-{1}.json' -f $b, (Get-Date -Format 'yyyy-MM-dd-HHmm'); Save-Text (Join-Path $histDir $held) $hb.ToString()
        } catch { $held = $null; Log ("Could not keep hourly rows for history file b{0:D2}: {1}" -f $b, $_.Exception.Message) }
      }
      $msg = "History file b{0:D2}.js could not be read and was left untouched (skipped today){1}{2}. Reason: {3}" -f $b, $(if ($bk) { "; a copy is in hist\$bk" } else { '' }), $(if ($held) { "; today's hourly rows for it are in hist\$held" } else { '' }), $bad
      Log $msg; Write-MTError 'collector' $msg
      continue
    }
    if ($moveC.ContainsKey($b)) {
      foreach ($r in $moveC[$b]) {
        $k = $r[0]; $dd = [int]$r[1]; $v = $r[2]
        if ($stack.Contains([int]$k)) { if (-not $D.ContainsKey($k)) { $D[$k] = @{} }; if (-not $D[$k].ContainsKey([string]$dd)) { $D[$k][[string]$dd] = $v } }   # never overwrite a day already on file
        else { if (-not $W.ContainsKey($k)) { $W[$k] = @{} }; Merge-Week $W[$k] ([string](WeekOf $dd)) $v }
      }
    }
    if ($moveH.ContainsKey($b)) {
      foreach ($r in $moveH[$b]) {
        $k = $r[0]; if (-not $H.ContainsKey($k)) { $H[$k] = New-Object System.Collections.ArrayList }
        $v = $r[2]; $x = New-Object 'long[]' 5; $x[0] = [long]$r[1]; $x[1] = [long]$v[0]; $x[2] = [long]$v[1]; $x[3] = [long]$v[3]; $x[4] = [long]$v[4]   # [ts, low, units, market value, sold]
        [void]$H[$k].Add($x)
      }
    }
    # daily older than 400 days folds into weekly; weekly older than 3 years is dropped
    foreach ($k in @($D.Keys)) { foreach ($dd in @($D[$k].Keys)) { if ([int]$dd -lt $day - 400) { if (-not $W.ContainsKey($k)) { $W[$k] = @{} }; Merge-Week $W[$k] ([string](WeekOf ([int]$dd))) $D[$k][$dd]; $D[$k].Remove($dd) } }; if ($D[$k].Count -eq 0) { $D.Remove($k) } }
    foreach ($k in @($W.Keys)) { $wmax = if ($stack.Contains([int]$k)) { 1100 } else { 370 }; foreach ($wk in @($W[$k].Keys)) { if ([int]$wk -lt $day - $wmax) { $W[$k].Remove($wk) } }; if ($W[$k].Count -eq 0) { $W.Remove($k) } }   # weekly: 3 years for trade goods, 1 year for gear
    $sb = New-Object System.Text.StringBuilder
    [void]$sb.Append('window.MT_HIST=window.MT_HIST||{};MT_HIST["').Append($b).Append('"]={"d":{')
    $f1 = $true; foreach ($k in $D.Keys) { if (-not $f1) { [void]$sb.Append(',') }; $f1 = $false; [void]$sb.Append('"').Append($k).Append('":{'); $f2 = $true; foreach ($kv in $D[$k].GetEnumerator()) { if (-not $f2) { [void]$sb.Append(',') }; $f2 = $false; [void]$sb.Append('"').Append($kv.Key).Append('":').Append((Candle-Json $kv.Value)) }; [void]$sb.Append('}') }
    [void]$sb.Append('},"w":{')
    $f1 = $true; foreach ($k in $W.Keys) { if (-not $f1) { [void]$sb.Append(',') }; $f1 = $false; [void]$sb.Append('"').Append($k).Append('":{'); $f2 = $true; foreach ($kv in $W[$k].GetEnumerator()) { if (-not $f2) { [void]$sb.Append(',') }; $f2 = $false; [void]$sb.Append('"').Append($kv.Key).Append('":').Append((Candle-Json $kv.Value)) }; [void]$sb.Append('}') }
    [void]$sb.Append('},"h":{')
    $f1 = $true; foreach ($k in $H.Keys) { if (-not $f1) { [void]$sb.Append(',') }; $f1 = $false; [void]$sb.Append('"').Append($k).Append('":['); $f2 = $true; $rows = $H[$k].ToArray(); $keys = New-Object 'long[]' $rows.Length; for ($j = 0; $j -lt $rows.Length; $j++) { $keys[$j] = $rows[$j][0] }; [Array]::Sort($keys, $rows); foreach ($x in $rows) { if (-not $f2) { [void]$sb.Append(',') }; $f2 = $false; [void]$sb.Append('[').Append([string]$x[0]).Append(',').Append([string]$x[1]).Append(',').Append([string]$x[2]).Append(',').Append([string]$x[3]).Append(',').Append([string]$x[4]).Append(']') }; [void]$sb.Append(']') }
    [void]$sb.Append('}};')
    if ($D.Count -or $W.Count -or $H.Count) { Save-Text $path $sb.ToString() } elseif (Test-Path $path) { Remove-Item $path -Force }
  }
  $state.lastRoll = $day; $rolled = $true
  Log ('History files updated for the new day (hourly detail kept {0} days)' -f $hKeep)
}

$sb = New-Object System.Text.StringBuilder
[void]$sb.Append('{'); $first = $true
foreach ($k in @($candles.Keys)) {
  $c = $candles[$k]
  if (-not $first) { [void]$sb.Append(',') }; $first = $false
  [void]$sb.Append('"').Append($k).Append('":{')
  $f2 = $true
  foreach ($kv in $c.GetEnumerator()) { if (-not $f2) { [void]$sb.Append(',') }; $f2 = $false; [void]$sb.Append('"').Append($kv.Key).Append('":').Append((Candle-Json $kv.Value)) }
  [void]$sb.Append('}')
}
[void]$sb.Append('}')
Save-Text (Join-Path $dataDir 'candles.json') $sb.ToString()
# the dashboard gets 35 days for tracked items, 7 days for one-off gear (older days load on demand)
$sb = New-Object System.Text.StringBuilder
[void]$sb.Append('{'); $first = $true
foreach ($k in $candles.Keys) {
  $lim = if ($stack.Contains([int]$k)) { 35 } else { 7 }
  $f2 = $true
  foreach ($kv in $candles[$k].GetEnumerator()) {
    if ([int]$kv.Key -lt $day - $lim) { continue }
    if ($f2) { if (-not $first) { [void]$sb.Append(',') }; $first = $false; [void]$sb.Append('"').Append($k).Append('":{') } else { [void]$sb.Append(',') }
    $f2 = $false; [void]$sb.Append('"').Append($kv.Key).Append('":').Append((Candle-Json $kv.Value))
  }
  if (-not $f2) { [void]$sb.Append('}') }
}
[void]$sb.Append('}')
$candlesJson = $sb.ToString()

# ---- best time to buy / sell: price vs. its own recent average by weekday x hour (local time) -----------
# profiles.json: { "id": [ema, n[168], price-ratio sum (x1000)[168], units sold sum[168]] } for tracked items
$prof = @{}
$pl = Load-Json 'profiles.json'
if ($pl -is [System.Collections.IDictionary]) {
  foreach ($kv in $pl.GetEnumerator()) {
    try { $v = $kv.Value; if ($v.Count -ne 4 -or $v[1].Count -ne 168) { throw 'bad' }; $n = New-Object 'long[]' 168; $p = New-Object 'long[]' 168; $s2 = New-Object 'long[]' 168
      for ($j = 0; $j -lt 168; $j++) { $n[$j] = [long]$v[1][$j]; $p[$j] = [long]$v[2][$j]; $s2[$j] = [long]$v[3][$j] }
      $prof[[string]$kv.Key] = @([double]$v[0], $n, $p, $s2) } catch { $dropped++ }
  }
}
if (-not $partial) {
  $lt = [DateTimeOffset]::FromUnixTimeSeconds($snapAt).LocalDateTime
  $slot = ([int]$lt.DayOfWeek) * 24 + $lt.Hour
  foreach ($id in $mv.Keys) {
    if (-not $stack.Contains($id)) { continue }
    $k = [string]$id; $v = [double]$mv[$id]; if ($v -le 0) { continue }
    if (-not $prof.ContainsKey($k)) { $prof[$k] = @($v, (New-Object 'long[]' 168), (New-Object 'long[]' 168), (New-Object 'long[]' 168)) }
    $P = $prof[$k]; $ema = [double]$P[0]
    $P[1][$slot] += 1; $P[2][$slot] += [long][math]::Round(1000 * $v / $ema)
    if ($sold.ContainsKey($id)) { $P[3][$slot] += $sold[$id][0] }
    $P[0] = $ema + ($v - $ema) / 48     # ~2-day moving baseline
  }
}
$sb = New-Object System.Text.StringBuilder; $fb = New-Object System.Text.StringBuilder
[void]$sb.Append('{'); [void]$fb.Append('{'); $first = $true; $ff = $true
foreach ($kv in $prof.GetEnumerator()) {
  $P = $kv.Value
  if (-not $first) { [void]$sb.Append(',') }; $first = $false
  [void]$sb.Append('"').Append($kv.Key).Append('":[').Append([string][math]::Round($P[0], 2)).Append(',[').Append(($P[1] -join ',')).Append('],[').Append(($P[2] -join ',')).Append('],[').Append(($P[3] -join ',')).Append(']]')
  # for the dashboard: average price by hour of day and by weekday (per mille of baseline), units sold per hour
  $tot = 0; foreach ($x in $P[1]) { $tot += $x }
  if ($tot -lt 24) { continue }
  $hp = New-Object 'double[]' 24; $hn = New-Object 'double[]' 24; $wp = New-Object 'double[]' 7; $wn = New-Object 'double[]' 7; $hs = New-Object 'double[]' 24
  for ($j = 0; $j -lt 168; $j++) { $h = $j % 24; $w = [math]::Floor($j / 24); $hp[$h] += $P[2][$j]; $hn[$h] += $P[1][$j]; $wp[$w] += $P[2][$j]; $wn[$w] += $P[1][$j]; $hs[$h] += $P[3][$j] }
  $o = New-Object System.Collections.ArrayList; [void]$o.Add([string]$tot)
  for ($h = 0; $h -lt 24; $h++) { [void]$o.Add($(if ($hn[$h]) { [string][math]::Round($hp[$h] / $hn[$h]) } else { '0' })) }
  for ($w = 0; $w -lt 7; $w++) { [void]$o.Add($(if ($wn[$w]) { [string][math]::Round($wp[$w] / $wn[$w]) } else { '0' })) }
  for ($h = 0; $h -lt 24; $h++) { [void]$o.Add($(if ($hn[$h]) { [string][math]::Round(10 * $hs[$h] / $hn[$h]) } else { '0' })) }
  if (-not $ff) { [void]$fb.Append(',') }; $ff = $false
  [void]$fb.Append('"').Append($kv.Key).Append('":[').Append(($o -join ',')).Append(']')
}
[void]$sb.Append('}'); [void]$fb.Append('}')
Save-Text (Join-Path $dataDir 'profiles.json') $sb.ToString()
$profJson = $fb.ToString()

# ---- coverage: every snapshot time for the last 90 days, so missed hours show up on the Logs tab ----------
$cov = New-Object System.Collections.Generic.List[long]
$cl = Load-Json 'coverage.json'
if ($cl -is [array]) { foreach ($x in $cl) { try { if ($now - [long]$x -lt 90 * 86400) { $cov.Add([long]$x) } } catch { } } }
if (-not $partial -and -not $cov.Contains([long]$snapAt)) { $cov.Add([long]$snapAt) }
$covJson = '[' + (($cov | Sort-Object) -join ',') + ']'
Save-Text (Join-Path $dataDir 'coverage.json') $covJson

# tape: [ts, item, units, value] per item per snapshot, last 24 hours
$tape = New-Object System.Collections.ArrayList
$oldTape = Load-Json 'tape.json'
if ($oldTape -is [array]) { foreach ($t in $oldTape) { try { if ($now - [long]$t[0] -le 86400) { $e = New-Object 'long[]' 4; for ($j = 0; $j -lt 4; $j++) { $e[$j] = [long]$t[$j] }; [void]$tape.Add($e) } } catch { $dropped++ } } }
foreach ($kv in $sold.GetEnumerator()) { $e = New-Object 'long[]' 4; $e[0] = [long]$snapAt; $e[1] = [long]$kv.Key; $e[2] = $kv.Value[0]; $e[3] = $kv.Value[1]; [void]$tape.Add($e) }
$sb = New-Object System.Text.StringBuilder; [void]$sb.Append('['); $first2 = $true
foreach ($e in $tape) { if (-not $first2) { [void]$sb.Append(',') }; $first2 = $false; [void]$sb.Append('[').Append([string]$e[0]).Append(',').Append([string]$e[1]).Append(',').Append([string]$e[2]).Append(',').Append([string]$e[3]).Append(']') }
[void]$sb.Append(']'); $tapeJson = $sb.ToString()
Save-Text (Join-Path $dataDir 'tape.json') $tapeJson
$oldBook = Join-Path $dataDir 'book.json'; if (Test-Path $oldBook) { Remove-Item $oldBook -Force }   # replaced by listings.gz

# ---- dashboard file ------------------------------------------------------------------
# hourly series transposed per item: { id: [[snapIndex, low, units, market value, sold], ...] }
$series = New-Object 'System.Collections.Generic.Dictionary[string,System.Text.StringBuilder]'
$tsParts = New-Object System.Collections.ArrayList
$i = 0
foreach ($s in $snaps) {
  if ($now - [long]$s['ts'] -gt 30 * 3600) { continue }   # the dashboard gets the last 30 hours; older hours load from the history files
  [void]$tsParts.Add([string][long]$s['ts'])
  foreach ($kv in $s['d'].GetEnumerator()) {
    $b = $null
    if (-not $series.TryGetValue($kv.Key, [ref]$b)) { $b = New-Object System.Text.StringBuilder; $series[$kv.Key] = $b } else { [void]$b.Append(',') }
    $v = $kv.Value
    [void]$b.Append('[').Append([string]$i).Append(',').Append([string]$v[0]).Append(',').Append([string]$v[1]).Append(',').Append([string]$v[3]).Append(',').Append([string]$v[4]).Append(']')
  }
  $i++
}
$sb = New-Object System.Text.StringBuilder
[void]$sb.Append('{'); $first = $true
foreach ($kv in $series.GetEnumerator()) {
  if (-not $first) { [void]$sb.Append(',') }; $first = $false
  [void]$sb.Append('"').Append($kv.Key).Append('":[').Append($kv.Value.ToString()).Append(']')
}
[void]$sb.Append('}')
$hourlyJson = $sb.ToString()

# order book: cheapest 20 price levels per item, flat [p1, q1, p2, q2, ...]
$sb = New-Object System.Text.StringBuilder
[void]$sb.Append('{'); $first = $true
foreach ($id in $lad.Keys) {
  if (-not $first) { [void]$sb.Append(',') }; $first = $false
  [void]$sb.Append('"').Append([string]$id).Append('":[')
  $n = 0
  foreach ($kv in $lad[$id].GetEnumerator()) {
    if ($n) { [void]$sb.Append(',') }
    [void]$sb.Append([string][long]$kv.Key).Append(',').Append([string][long]$kv.Value)
    $n++; if ($n -ge 20) { break }
  }
  [void]$sb.Append(']')
}
[void]$sb.Append('}')
$bookJson = $sb.ToString()

# ---- storage: total size, and the cap from config.json (maxStorageMB, default 100) ----------------------
$capMB = 100; if ($cfg.PSObject.Properties.Name -contains 'maxStorageMB' -and [int]$cfg.maxStorageMB -gt 0) { $capMB = [int]$cfg.maxStorageMB }
$bytes = [long]0
foreach ($dir in @($dataDir, $histDir)) { foreach ($f in (Get-ChildItem $dir -File -ErrorAction SilentlyContinue)) { $bytes += $f.Length } }
$apiPath = Join-Path $appDir 'api_data.js'; if (Test-Path $apiPath) { $bytes += (Get-Item $apiPath).Length }
# over the cap: keep less hourly detail (14 -> 7 days) from the next daily update; back up again when there's room
if ($bytes -gt $capMB * 1MB -and $state.hDays -gt 7) { $state.hDays = [math]::Max(7, $state.hDays - 7); Log ("Storage {0:N0} MB is over the {1} MB cap - hourly detail cut to {2} days" -f ($bytes / 1MB), $capMB, $state.hDays) }
elseif ($bytes -lt $capMB * 0.6 * 1MB -and $state.hDays -lt 14) { $state.hDays = [math]::Min(14, $state.hDays + 7) }

$housesJson = (@($cfg.houses) | ForEach-Object { [string][int]$_ }) -join ','
$js = 'window.MIDAS_API = {"region":' + (JStr $cfg.region) + ',"ruleset":' + [string][int]$cfg.ruleset + ',"houses":[' + $housesJson + ']' +
  ',"updated":' + [string][long]$now + ',"snapshotAt":' + [string][long]$snapAt + ',"prevSnapshotAt":' + [string][long]$prevAt + ',"auctions":' + [string][long]$total + ',"hourlyTs":[' + ($tsParts -join ',') + ']' +
  ',"hourly":' + $hourlyJson + ',"candles":' + $candlesJson + ',"book":' + $bookJson + ',"tape":' + $tapeJson +
  ',"prof":' + $profJson + ',"coverage":' + $covJson + ',"histBuckets":' + $NB + ',"tracked":' + $stack.Count +
  ',"umbral":' + $(if ($useUmbral) { '{"filled":' + $umbralFill + ',"backfilled":' + $umbralAdded + ',"day":' + [long]$state.umbralDay + '}' } else { 'null' }) +
  ',"storage":{"bytes":' + $bytes + ',"capMB":' + $capMB + ',"hDays":' + [int]$state.hDays + '}};'
Save-Text (Join-Path $appDir 'api_data.js') $js

# ---- item names for new Forever items (IDs the bundled Classic list doesn't have) ----------------
# names.json: { "id": ["name", quality, "class", "subclass", sell, ilvl, reqlvl] } or { "id": [null, triedAt] }
$loaded = Load-Json 'names.json'
$names = New-Object 'System.Collections.Generic.Dictionary[string,object]'
if ($loaded -is [System.Collections.IDictionary]) {
  foreach ($kv in $loaded.GetEnumerator()) {
    try {
      $v = $kv.Value
      if (-not ($v -is [array]) -or ($v.Count -ne 2 -and $v.Count -ne 7)) { throw 'bad' }
      if ($null -eq $v[0]) { $e = New-Object 'object[]' 2; $e[0] = $null; $e[1] = [long]$v[1] }
      else { $e = New-Object 'object[]' 7; $e[0] = [string]$v[0]; $e[1] = [long]$v[1]; $e[2] = [string]$v[2]; $e[3] = [string]$v[3]; $e[4] = [long]$v[4]; $e[5] = [long]$v[5]; $e[6] = [long]$v[6] }
      $names[[string]$kv.Key] = $e
    } catch { $dropped++ }
  }
}
$QI = @{ POOR = 0; COMMON = 1; UNCOMMON = 2; RARE = 3; EPIC = 4; LEGENDARY = 5; ARTIFACT = 6; HEIRLOOM = 7 }
# Which IDs to look up: everything on the AH or used in crafting that the bundled item list
# (items.js) doesn't name. name_targets.txt line 1 = bundled ID ranges, line 2 = crafting IDs.
$bundled = New-Object 'System.Collections.Generic.HashSet[long]'
$want = New-Object 'System.Collections.Generic.List[long]'
$tf = Join-Path $appDir 'name_targets.txt'
if (Test-Path $tf) {
  $tl = @(Get-Content $tf)
  foreach ($r in ([string]$tl[0]).Split(',')) {
    if (-not $r) { continue }
    $ab = $r.Split('-'); $a = [long]$ab[0]; $b = if ($ab.Count -gt 1) { [long]$ab[1] } else { $a }
    for ($x = $a; $x -le $b; $x++) { [void]$bundled.Add($x) }
  }
  foreach ($id in @($low.Keys)) { if (-not $bundled.Contains([long]$id)) { $want.Add([long]$id) } }
  if ($tl.Count -gt 1) { foreach ($x in ([string]$tl[1]).Split(',')) { if ($x) { $want.Add([long]$x) } } }
} else {
  foreach ($id in @($low.Keys)) { if ($id -ge 25000) { $want.Add([long]$id) } }
}
$fetched = 0; $failed = 0; $pending = 0
foreach ($id in $want) {
  $k = [string]$id
  if ($names.ContainsKey($k)) {
    $e = $names[$k]
    if ($null -ne $e[0] -or ($now - [long]$e[1]) -lt 3 * 86400) { continue }   # known, or a recent miss
  }
  if ($fetched + $failed -ge 1000) { $pending++; continue }   # the rest next run
  try {
    $it = Get-Api "/data/wow/item/$id" $token 'static'
    $q = 1; if ($it['quality'] -and $QI.ContainsKey([string]$it['quality']['type'])) { $q = $QI[[string]$it['quality']['type']] }
    $cls = if ($it['item_class']) { [string]$it['item_class']['name'] } else { '' }
    $sub = if ($it['item_subclass']) { [string]$it['item_subclass']['name'] } else { '' }
    $e = New-Object 'object[]' 7
    $e[0] = [string]$it['name']; $e[1] = [long]$q; $e[2] = $cls; $e[3] = $sub; $e[4] = [long]$it['sell_price']; $e[5] = [long]$it['level']; $e[6] = [long]$it['required_level']
    $names[$k] = $e; $fetched++
  } catch {
    $e = New-Object 'object[]' 2; $e[0] = $null; $e[1] = [long]$now
    $names[$k] = $e; $failed++
  }
}
$all = New-Object System.Text.StringBuilder; $good = New-Object System.Text.StringBuilder
[void]$all.Append('{'); [void]$good.Append('{'); $fa = $true; $fg = $true
foreach ($kv in $names.GetEnumerator()) {
  $e = $kv.Value
  if ($null -eq $e[0]) {
    $txt = '"' + $kv.Key + '":[null,' + [string][long]$e[1] + ']'
  } else {
    $txt = '"' + $kv.Key + '":[' + (JStr $e[0]) + ',' + [string][long]$e[1] + ',' + (JStr $e[2]) + ',' + (JStr $e[3]) + ',' + [string][long]$e[4] + ',' + [string][long]$e[5] + ',' + [string][long]$e[6] + ']'
    if (-not $fg) { [void]$good.Append(',') }; $fg = $false; [void]$good.Append($txt)
  }
  if (-not $fa) { [void]$all.Append(',') }; $fa = $false; [void]$all.Append($txt)
}
[void]$all.Append('}'); [void]$good.Append('}')
if ($fetched -or $failed -or $dropped) { Save-Text (Join-Path $dataDir 'names.json') $all.ToString() }
Save-Text (Join-Path $appDir 'item_names.js') ('window.MIDAS_NAMES = ' + $good.ToString() + ';')

Log ("names: {0} looked up, {1} not in the API, {2} left for the next run" -f $fetched, $failed, $pending)
if ($dropped) { $m = "Skipped $dropped damaged entries in the saved history (repaired)"; Log $m; Write-MTError 'collector' $m }
if ($partial) {
  $state.lastCheck = $now; Save-State      # snapshot not marked done: the next 5-minute run pulls it again
  $m = 'Incomplete pull (an endpoint failed) - saved what came back, will retry in 5 minutes'; Log $m; Write-MTError 'collector' $m
} else { $state.lastMod = $snapAt; $state.lastPull = $now; $state.lastCheck = $now; $state.checks = 0; Save-State }
Write-LastRun (-not $partial) $(if ($partial) { 'PARTIAL - retrying in 5 minutes' } else { 'OK' }) ([ordered]@{ snapshotAt = [long]$snapAt; sales = [long]$sold.Count;  auctions = [long]$total; items = [long]$low.Count; snapshots = [long]$snaps.Count; namesFound = [long]$fetched; houses = (@($cfg.houses) -join ',') })
Update-MTStatus
Log ("{4}  houses {0}  auctions {1}  items {2}  snapshots {3}" -f ($cfg.houses -join ','), $total, $low.Count, $snaps.Count, $(if ($partial) { 'PARTIAL' } else { 'OK' }))
if ($Test) {
  $probeNames = @{ 14047 = 'Runecloth'; 4306 = 'Silk Cloth'; 13468 = 'Black Lotus'; 12363 = 'Arcane Crystal'; 7076 = 'Essence of Earth'; 12808 = 'Essence of Undeath' }
  foreach ($probe in @(14047, 4306, 13468, 12363)) {
    if (-not $low.ContainsKey($probe)) { Write-Host ("  {0} ({1}): not in this pull{2}" -f $probeNames[$probe], $probe, $(if ($partial) { ' - the commodities endpoint failed, it will retry' } else { '' })) -ForegroundColor Yellow }
    if ($low.ContainsKey($probe)) {
      $c = [long]$low[$probe]; $g = [math]::Floor($c / 10000); $sv = [math]::Floor($c / 100) % 100; $cp = $c % 100
      Write-Host ("  {0} ({1}): lowest {2}g {3}s {4}c, {5} listed" -f $probeNames[$probe], $probe, $g, $sv, $cp, $qty[$probe])
    }
  }
  Write-Host '  Compare those with the in-game AH. If they look like a different faction, change "houses" in config.json.'
}
