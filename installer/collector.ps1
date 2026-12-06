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

# ---- collect ---------------------------------------------------------------------
$now = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
$day = ([datetime]::Now.Date - [datetime]'2020-01-01').Days       # Midas day index (local days since 2020-01-01)

# Blizzard publishes a new auction snapshot about once an hour. The task runs every 5 minutes:
# no network at all until a snapshot is due, then a conditional request that only downloads when it changed.
$statePath = Join-Path $dataDir 'state.json'
$state = [ordered]@{ lastMod = [long]0; lastPull = [long]0; lastCheck = [long]0; checks = [long]0 }
if (Test-Path $statePath) {
  try { $st = Get-Content $statePath -Raw | ConvertFrom-Json; foreach ($k in @('lastMod', 'lastPull', 'lastCheck', 'checks')) { if ($null -ne $st.$k) { $state[$k] = [long]$st.$k } } } catch { }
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
    foreach ($a in $res['auctions']) {
      $item = $a['item']; if ($null -eq $item) { continue }
      $id = [int]$item['id']
      $q = if ($a.ContainsKey('quantity')) { [long]$a['quantity'] } else { 1 }
      if ($a.ContainsKey('unit_price')) { $unit = [long]$a['unit_price'] }
      elseif ($a.ContainsKey('buyout') -and $q -gt 0) { $unit = [long][math]::Round([double]$a['buyout'] / $q) }
      else { continue }   # bid-only
      Add-Listing $id $unit $q
      $total++
    }
  }
}
if ($total -eq 0) { Fail 'API returned no auctions - nothing saved' 3 }

# ---- history store ---------------------------------------------------------------
# JSON is written by hand: JavaScriptSerializer.Serialize trips over PowerShell's hidden
# PSObject wrappers ("circular reference ... PSParameterizedProperty"). Reading is fine.
$utf8 = New-Object System.Text.UTF8Encoding($false)
function Load-Json($name) {
  $p = Join-Path $dataDir $name
  if (Test-Path $p) { try { return $ser.DeserializeObject([IO.File]::ReadAllText($p)) } catch { Log "Could not read $name, starting fresh" } }
  return $null
}
function Save-Text($path, [string]$text) {
  [IO.File]::WriteAllText("$path.tmp", $text, $utf8)
  Move-Item -Force "$path.tmp" $path
}
function JStr($v) { if ($null -eq $v) { 'null' } else { $ser.Serialize([string]$v) } }

# hourly snapshots, last 72 hours: { "snaps": [ { "ts": N, "d": { "id": [low, units, auctions] } } ] }
$snaps = New-Object System.Collections.ArrayList
$hourly = Load-Json 'hourly.json'
$dropped = 0
if ($hourly -is [System.Collections.IDictionary] -and $hourly.ContainsKey('snaps')) {
  foreach ($s in @($hourly['snaps'])) {
    try {
      if (-not ($s -is [System.Collections.IDictionary]) -or -not ($s['d'] -is [System.Collections.IDictionary])) { throw 'bad snapshot' }
      if ($now - [long]$s['ts'] -gt 72 * 3600) { continue }
      $ok = New-Object 'System.Collections.Generic.Dictionary[string,object]'
      foreach ($kv in $s['d'].GetEnumerator()) { try { $v = $kv.Value; if (-not ($v -is [array]) -or $v.Count -lt 3) { throw 'bad' }; $a = New-Object 'long[]' 3; $a[0] = [long]$v[0]; $a[1] = [long]$v[1]; $a[2] = [long]$v[2]; $ok[[string]$kv.Key] = $a } catch { $dropped++ } }
      $c2 = New-Object 'System.Collections.Generic.Dictionary[string,object]'; $c2['ts'] = [long]$s['ts']; $c2['d'] = $ok
      [void]$snaps.Add($c2)
    } catch { $dropped++ }
  }
}
$d = New-Object 'System.Collections.Generic.Dictionary[string,object]'
foreach ($id in $low.Keys) { $a = New-Object 'long[]' 3; $a[0] = $low[$id]; $a[1] = $qty[$id]; $a[2] = $cnt[$id]; $d[[string]$id] = $a }
$snap = New-Object 'System.Collections.Generic.Dictionary[string,object]'
$snap['ts'] = [long]$now; $snap['d'] = $d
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
    [void]$sb.Append('"').Append($kv.Key).Append('":[').Append([string][long]$v[0]).Append(',').Append([string][long]$v[1]).Append(',').Append([string][long]$v[2]).Append(']')
  }
  [void]$sb.Append('}}')
}
[void]$sb.Append(']}')
Save-Text (Join-Path $dataDir 'hourly.json') $sb.ToString()

# daily candles of the lowest price: { "id": { "day": [open, high, low, close, units at close] } }, last 120 days
$loaded = Load-Json 'candles.json'
$candles = New-Object 'System.Collections.Generic.Dictionary[string,object]'
if ($loaded -is [System.Collections.IDictionary]) {
  foreach ($it in $loaded.GetEnumerator()) {
    if (-not ($it.Value -is [System.Collections.IDictionary])) { $dropped++; continue }
    $days = New-Object 'System.Collections.Generic.Dictionary[string,object]'
    foreach ($kv in $it.Value.GetEnumerator()) {
      try { [void][int]$kv.Key; $v = $kv.Value; if (-not ($v -is [array]) -or $v.Count -lt 5) { throw 'bad' }; $a = New-Object 'long[]' 7; for ($j = 0; $j -lt 5; $j++) { $a[$j] = [long]$v[$j] }; if ($v.Count -ge 7) { $a[5] = [long]$v[5]; $a[6] = [long]$v[6] }; $days[[string]$kv.Key] = $a } catch { $dropped++ }
    }
    if ($days.Count) { $candles[[string]$it.Key] = $days }
  }
}
# ---- estimated sales: compare the previous snapshot's order book with this one ----------------------
# Units that vanished from price levels at or below the new lowest ask were bought (or cancelled/expired),
# so this is an estimate - the AH has no public trade log.
$prevBook = Load-Json 'book.json'
$sold = New-Object 'System.Collections.Generic.Dictionary[int,object]'
$prevAt = [long]0
if (-not $partial -and $prevBook -is [System.Collections.IDictionary] -and $prevBook.ContainsKey('items') -and $state.lastPull -gt 0 -and ($now - $state.lastPull) -lt 6 * 3600) {
  $prevAt = [long]$prevBook['at']
  foreach ($kv in $prevBook['items'].GetEnumerator()) {
    try {
      $id = [int]$kv.Key; $arr = $kv.Value; $u = [long]0; $val = [long]0
      $has = $lad.ContainsKey($id); $nl = if ($has) { [long]$low[$id] } else { [long]::MaxValue }
      for ($j = 0; $j + 1 -lt $arr.Count; $j += 2) {
        $p = [long]$arr[$j]; $q = [long]$arr[$j + 1]
        if ($p -lt $nl) { $gone = $q }
        else { $nq = [long]0; if ($has) { $t = [long]0; if ($lad[$id].TryGetValue($p, [ref]$t)) { $nq = $t } }; $gone = [math]::Max([long]0, $q - $nq) }
        if ($gone -gt 0) { $u += $gone; $val += $gone * $p }
      }
      if ($u -gt 0) { $e = New-Object 'long[]' 2; $e[0] = $u; $e[1] = $val; $sold[$id] = $e }
    } catch { }
  }
}

$dk = [string]$day
foreach ($id in $low.Keys) {
  $k = [string]$id; $p = [long]$low[$id]
  if (-not $candles.ContainsKey($k)) { $candles[$k] = New-Object 'System.Collections.Generic.Dictionary[string,object]' }
  $c = $candles[$k]
  $a = New-Object 'long[]' 7
  if ($c.ContainsKey($dk)) {
    $o = $c[$dk]
    $a[0] = [long]$o[0]; $a[1] = [math]::Max([long]$o[1], $p); $a[2] = [math]::Min([long]$o[2], $p); $a[5] = [long]$o[5]; $a[6] = [long]$o[6]
  } else { $a[0] = $p; $a[1] = $p; $a[2] = $p }
  $a[3] = $p; $a[4] = [long]$qty[$id]
  if ($sold.ContainsKey($id)) { $a[5] += $sold[$id][0]; $a[6] += $sold[$id][1] }
  $c[$dk] = $a
}
$sb = New-Object System.Text.StringBuilder
[void]$sb.Append('{'); $first = $true
foreach ($k in @($candles.Keys)) {
  $c = $candles[$k]
  foreach ($dd in @($c.Keys)) { if ([int]$dd -lt $day - 120) { [void]$c.Remove($dd) } }
  if ($c.Count -eq 0) { [void]$candles.Remove($k); continue }
  if (-not $first) { [void]$sb.Append(',') }; $first = $false
  [void]$sb.Append('"').Append($k).Append('":{')
  $f2 = $true
  foreach ($kv in $c.GetEnumerator()) {
    if (-not $f2) { [void]$sb.Append(',') }; $f2 = $false
    $v = $kv.Value
    [void]$sb.Append('"').Append($kv.Key).Append('":[').Append([string][long]$v[0]).Append(',').Append([string][long]$v[1]).Append(',').Append([string][long]$v[2]).Append(',').Append([string][long]$v[3]).Append(',').Append([string][long]$v[4]).Append(',').Append([string][long]$v[5]).Append(',').Append([string][long]$v[6]).Append(']')
  }
  [void]$sb.Append('}')
}
[void]$sb.Append('}')
$candlesJson = $sb.ToString()
Save-Text (Join-Path $dataDir 'candles.json') $candlesJson

# tape: [ts, item, units, value] per item per snapshot, last 24 hours
$tape = New-Object System.Collections.ArrayList
$oldTape = Load-Json 'tape.json'
if ($oldTape -is [array]) { foreach ($t in $oldTape) { try { if ($now - [long]$t[0] -le 86400) { $e = New-Object 'long[]' 4; for ($j = 0; $j -lt 4; $j++) { $e[$j] = [long]$t[$j] }; [void]$tape.Add($e) } } catch { $dropped++ } } }
foreach ($kv in $sold.GetEnumerator()) { $e = New-Object 'long[]' 4; $e[0] = [long]$snapAt; $e[1] = [long]$kv.Key; $e[2] = $kv.Value[0]; $e[3] = $kv.Value[1]; [void]$tape.Add($e) }
$sb = New-Object System.Text.StringBuilder; [void]$sb.Append('['); $first2 = $true
foreach ($e in $tape) { if (-not $first2) { [void]$sb.Append(',') }; $first2 = $false; [void]$sb.Append('[').Append([string]$e[0]).Append(',').Append([string]$e[1]).Append(',').Append([string]$e[2]).Append(',').Append([string]$e[3]).Append(']') }
[void]$sb.Append(']'); $tapeJson = $sb.ToString()
Save-Text (Join-Path $dataDir 'tape.json') $tapeJson

# this snapshot's book (cheapest 40 levels) for the next diff - kept as it was when this pull is incomplete
if (-not $partial) {
$sb = New-Object System.Text.StringBuilder; [void]$sb.Append('{"at":').Append([string][long]$snapAt).Append(',"items":{'); $first2 = $true
foreach ($id in $lad.Keys) {
  if (-not $first2) { [void]$sb.Append(',') }; $first2 = $false
  [void]$sb.Append('"').Append([string]$id).Append('":['); $n = 0
  foreach ($kv in $lad[$id].GetEnumerator()) { if ($n) { [void]$sb.Append(',') }; [void]$sb.Append([string][long]$kv.Key).Append(',').Append([string][long]$kv.Value); $n++; if ($n -ge 40) { break } }
  [void]$sb.Append(']')
}
[void]$sb.Append('}}')
Save-Text (Join-Path $dataDir 'book.json') $sb.ToString()
}

# ---- dashboard file ------------------------------------------------------------------
# hourly series transposed per item: { id: [[snapIndex, low, units], ...] }
$series = New-Object 'System.Collections.Generic.Dictionary[string,System.Text.StringBuilder]'
$tsParts = New-Object System.Collections.ArrayList
$i = 0
foreach ($s in $snaps) {
  [void]$tsParts.Add([string][long]$s['ts'])
  foreach ($kv in $s['d'].GetEnumerator()) {
    $b = $null
    if (-not $series.TryGetValue($kv.Key, [ref]$b)) { $b = New-Object System.Text.StringBuilder; $series[$kv.Key] = $b } else { [void]$b.Append(',') }
    $v = $kv.Value
    [void]$b.Append('[').Append([string]$i).Append(',').Append([string][long]$v[0]).Append(',').Append([string][long]$v[1]).Append(']')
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

$housesJson = (@($cfg.houses) | ForEach-Object { [string][int]$_ }) -join ','
$js = 'window.MIDAS_API = {"region":' + (JStr $cfg.region) + ',"ruleset":' + [string][int]$cfg.ruleset + ',"houses":[' + $housesJson + ']' +
  ',"updated":' + [string][long]$now + ',"snapshotAt":' + [string][long]$snapAt + ',"prevSnapshotAt":' + [string][long]$prevAt + ',"auctions":' + [string][long]$total + ',"hourlyTs":[' + ($tsParts -join ',') + ']' +
  ',"hourly":' + $hourlyJson + ',"candles":' + $candlesJson + ',"book":' + $bookJson + ',"tape":' + $tapeJson + '};'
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
