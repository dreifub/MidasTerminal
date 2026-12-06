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
function Get-Api($path, $token, $ns = 'dynamic') {
  $wc = New-Object System.Net.WebClient
  $wc.Encoding = [Text.Encoding]::UTF8
  $wc.Headers.Add('Authorization', "Bearer $token")
  $wc.Headers.Add('Accept-Encoding', 'identity')
  $url = "https://$($cfg.region).api.blizzard.com$path" + $(if ($path.Contains('?')) { '&' } else { '?' }) + "namespace=$ns-forever-$($cfg.region)&locale=en_US"
  return $ser.DeserializeObject($wc.DownloadString($url))
}

# ---- collect ---------------------------------------------------------------------
$now = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
$day = ([datetime]::Now.Date - [datetime]'2020-01-01').Days       # Midas day index (local days since 2020-01-01)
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

foreach ($house in $cfg.houses) {
  foreach ($kind in @('', '/commodities')) {
    try { $res = Get-Api "/data/wow/ruleset/$($cfg.ruleset)/auctions/$house$kind" $token }
    catch { $m = "House $house$kind failed: $($_.Exception.Message)"; Log $m; Write-MTError 'collector' $m; continue }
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
      try { [void][int]$kv.Key; $v = $kv.Value; if (-not ($v -is [array]) -or $v.Count -lt 5) { throw 'bad' }; $a = New-Object 'long[]' 5; for ($j = 0; $j -lt 5; $j++) { $a[$j] = [long]$v[$j] }; $days[[string]$kv.Key] = $a } catch { $dropped++ }
    }
    if ($days.Count) { $candles[[string]$it.Key] = $days }
  }
}
$dk = [string]$day
foreach ($id in $low.Keys) {
  $k = [string]$id; $p = [long]$low[$id]
  if (-not $candles.ContainsKey($k)) { $candles[$k] = New-Object 'System.Collections.Generic.Dictionary[string,object]' }
  $c = $candles[$k]
  $a = New-Object 'long[]' 5
  if ($c.ContainsKey($dk)) {
    $o = $c[$dk]
    $a[0] = [long]$o[0]; $a[1] = [math]::Max([long]$o[1], $p); $a[2] = [math]::Min([long]$o[2], $p)
  } else { $a[0] = $p; $a[1] = $p; $a[2] = $p }
  $a[3] = $p; $a[4] = [long]$qty[$id]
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
    [void]$sb.Append('"').Append($kv.Key).Append('":[').Append([string][long]$v[0]).Append(',').Append([string][long]$v[1]).Append(',').Append([string][long]$v[2]).Append(',').Append([string][long]$v[3]).Append(',').Append([string][long]$v[4]).Append(']')
  }
  [void]$sb.Append('}')
}
[void]$sb.Append('}')
$candlesJson = $sb.ToString()
Save-Text (Join-Path $dataDir 'candles.json') $candlesJson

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
  ',"updated":' + [string][long]$now + ',"auctions":' + [string][long]$total + ',"hourlyTs":[' + ($tsParts -join ',') + ']' +
  ',"hourly":' + $hourlyJson + ',"candles":' + $candlesJson + ',"book":' + $bookJson + '};'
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
$fetched = 0; $failed = 0
foreach ($id in @($low.Keys)) {
  if ($id -lt 25000) { continue }
  $k = [string]$id
  if ($names.ContainsKey($k)) {
    $e = $names[$k]
    if ($null -ne $e[0] -or ($now - [long]$e[1]) -lt 3 * 86400) { continue }   # known, or a recent miss
  }
  if ($fetched + $failed -ge 400) { break }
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

Log ("names: {0} looked up, {1} not in the API" -f $fetched, $failed)
if ($dropped) { $m = "Skipped $dropped damaged entries in the saved history (repaired)"; Log $m; Write-MTError 'collector' $m }
Write-LastRun $true 'OK' ([ordered]@{ auctions = [long]$total; items = [long]$low.Count; snapshots = [long]$snaps.Count; namesFound = [long]$fetched; houses = (@($cfg.houses) -join ',') })
Update-MTStatus
Log ("OK  houses {0}  auctions {1}  items {2}  snapshots {3}" -f ($cfg.houses -join ','), $total, $low.Count, $snaps.Count)
if ($Test) {
  foreach ($probe in @(14047, 4306, 13468, 12363)) {
    if ($low.ContainsKey($probe)) {
      $c = [long]$low[$probe]; $g = [math]::Floor($c / 10000); $sv = [math]::Floor($c / 100) % 100; $cp = $c % 100
      Write-Host ("  item {0}: lowest {1}g {2}s {3}c, {4} listed" -f $probe, $g, $sv, $cp, $qty[$probe])
    }
  }
  Write-Host '  Compare those with the in-game AH. If they look like a different faction, change "houses" in config.json.'
}
