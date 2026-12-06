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

function Log($msg) {
  $line = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss') + '  ' + $msg
  if ($Test -or $Setup) { Write-Host $line }
  Add-Content -Path $logPath -Value $line
  if ((Get-Item $logPath).Length -gt 512KB) {
    $keep = Get-Content $logPath -Tail 2000; Set-Content -Path $logPath -Value $keep
  }
}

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
  Write-Host '  Battle.net API key (free): https://develop.battle.net/access/clients -> Create Client' -ForegroundColor Yellow
  Write-Host '  Any name works; leave Redirect URLs empty; Service URL can be http://localhost'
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

if (-not $cfg.clientId -or -not $cfg.secret) { Log 'No API key configured - run collector.ps1 -Setup'; exit 1 }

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
try { $token = Get-Token } catch { Log ('Login to the Battle.net API failed: ' + $_.Exception.Message); exit 2 }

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
    catch { Log "House $house$kind failed: $($_.Exception.Message)"; continue }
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
if ($total -eq 0) { Log 'API returned no auctions - nothing saved'; exit 3 }

# ---- history store ---------------------------------------------------------------
function Load-Json($name, $default) {
  $p = Join-Path $dataDir $name
  if (Test-Path $p) { try { return $ser.DeserializeObject([IO.File]::ReadAllText($p)) } catch { Log "Could not read $name, starting fresh" } }
  return $default
}
function Save-Json($name, $obj) {
  $p = Join-Path $dataDir $name
  [IO.File]::WriteAllText("$p.tmp", $ser.Serialize($obj))
  Move-Item -Force "$p.tmp" $p
}

# hourly snapshots, last 72 hours
$hourly = Load-Json 'hourly.json' $null
$snaps = New-Object System.Collections.ArrayList
if ($hourly -and $hourly.ContainsKey('snaps')) { foreach ($s in $hourly['snaps']) { if ($now - [long]$s['ts'] -le 72 * 3600) { [void]$snaps.Add($s) } } }
$d = New-Object 'System.Collections.Generic.Dictionary[string,object]'
foreach ($id in $low.Keys) { $d[[string]$id] = [object[]]@($low[$id], $qty[$id], $cnt[$id]) }
$snap = New-Object 'System.Collections.Generic.Dictionary[string,object]'
$snap['ts'] = $now; $snap['d'] = $d
[void]$snaps.Add($snap)
$hourlyOut = New-Object 'System.Collections.Generic.Dictionary[string,object]'
$hourlyOut['snaps'] = $snaps.ToArray()
Save-Json 'hourly.json' $hourlyOut

# daily candles of the lowest price: [open, high, low, close, units at close], last 120 days
$candles = Load-Json 'candles.json' $null
if (-not $candles) { $candles = New-Object 'System.Collections.Generic.Dictionary[string,object]' }
$dk = [string]$day
foreach ($id in $low.Keys) {
  $k = [string]$id; $p = $low[$id]
  if (-not $candles.ContainsKey($k)) { $candles[$k] = New-Object 'System.Collections.Generic.Dictionary[string,object]' }
  $c = $candles[$k]
  if ($c.ContainsKey($dk)) {
    $o = $c[$dk]
    $c[$dk] = [object[]]@($o[0], [math]::Max([long]$o[1], $p), [math]::Min([long]$o[2], $p), $p, $qty[$id])
  } else {
    $c[$dk] = [object[]]@($p, $p, $p, $p, $qty[$id])
  }
}
foreach ($k in @($candles.Keys)) {
  $c = $candles[$k]
  foreach ($dd in @($c.Keys)) { if ([int]$dd -lt $day - 120) { [void]$c.Remove($dd) } }
  if ($c.Count -eq 0) { [void]$candles.Remove($k) }
}
Save-Json 'candles.json' $candles

# ---- dashboard file ------------------------------------------------------------------
# hourly series transposed per item: { id: [[snapIndex, low, units], ...] }
$tsList = New-Object System.Collections.ArrayList
$series = New-Object 'System.Collections.Generic.Dictionary[string,object]'
$i = 0
foreach ($s in $snaps) {
  [void]$tsList.Add([long]$s['ts'])
  foreach ($kv in $s['d'].GetEnumerator()) {
    if (-not $series.ContainsKey($kv.Key)) { $series[$kv.Key] = New-Object System.Collections.ArrayList }
    [void]$series[$kv.Key].Add([object[]]@($i, $kv.Value[0], $kv.Value[1]))
  }
  $i++
}
$hs = New-Object 'System.Collections.Generic.Dictionary[string,object]'
foreach ($kv in $series.GetEnumerator()) { $hs[$kv.Key] = $kv.Value.ToArray() }

# order book: cheapest 20 price levels per item, flat [p1, q1, p2, q2, ...]
$book = New-Object 'System.Collections.Generic.Dictionary[string,object]'
foreach ($id in $lad.Keys) {
  $flat = New-Object System.Collections.ArrayList; $n = 0
  foreach ($kv in $lad[$id].GetEnumerator()) { [void]$flat.Add($kv.Key); [void]$flat.Add($kv.Value); $n++; if ($n -ge 20) { break } }
  $book[[string]$id] = $flat.ToArray()
}

$out = New-Object 'System.Collections.Generic.Dictionary[string,object]'
$out['region'] = $cfg.region; $out['ruleset'] = $cfg.ruleset; $out['houses'] = [object[]]@($cfg.houses)
$out['updated'] = $now; $out['auctions'] = $total
$out['hourlyTs'] = $tsList.ToArray(); $out['hourly'] = $hs
$out['candles'] = $candles; $out['book'] = $book
$js = 'window.MIDAS_API = ' + $ser.Serialize($out) + ';'
$target = Join-Path $appDir 'api_data.js'
[IO.File]::WriteAllText("$target.tmp", $js, (New-Object System.Text.UTF8Encoding($false)))
Move-Item -Force "$target.tmp" $target

# ---- item names for new Forever items (IDs the bundled Classic list doesn't have) ----------------
$names = Load-Json 'names.json' $null
if (-not $names) { $names = New-Object 'System.Collections.Generic.Dictionary[string,object]' }
$QI = @{ POOR = 0; COMMON = 1; UNCOMMON = 2; RARE = 3; EPIC = 4; LEGENDARY = 5; ARTIFACT = 6; HEIRLOOM = 7 }
$fetched = 0; $failed = 0
foreach ($id in $low.Keys) {
  if ($id -lt 25000) { continue }
  $k = [string]$id
  if ($names.ContainsKey($k)) {
    $e = $names[$k]
    if ($e[0] -ne $null -or ($now - [long]$e[1]) -lt 3 * 86400) { continue }   # known, or a recent miss
  }
  if ($fetched + $failed -ge 400) { break }
  try {
    $it = Get-Api "/data/wow/item/$id" $token 'static'
    $q = 1; if ($it['quality'] -and $QI.ContainsKey([string]$it['quality']['type'])) { $q = $QI[[string]$it['quality']['type']] }
    $cls = if ($it['item_class']) { [string]$it['item_class']['name'] } else { '' }
    $sub = if ($it['item_subclass']) { [string]$it['item_subclass']['name'] } else { '' }
    $names[$k] = [object[]]@([string]$it['name'], $q, $cls, $sub, [long]$it['sell_price'], [int]$it['level'], [int]$it['required_level'])
    $fetched++
  } catch {
    $names[$k] = [object[]]@($null, $now); $failed++
  }
}
if ($fetched -or $failed) { Save-Json 'names.json' $names }
$good = New-Object 'System.Collections.Generic.Dictionary[string,object]'
foreach ($kv in $names.GetEnumerator()) { if ($kv.Value[0] -ne $null) { $good[$kv.Key] = $kv.Value } }
$nt = Join-Path $appDir 'item_names.js'
[IO.File]::WriteAllText("$nt.tmp", 'window.MIDAS_NAMES = ' + $ser.Serialize($good) + ';', (New-Object System.Text.UTF8Encoding($false)))
Move-Item -Force "$nt.tmp" $nt

Log ("names: {0} looked up, {1} not in the API" -f $fetched, $failed)
Log ("OK  houses {0}  auctions {1}  items {2}  snapshots {3}" -f ($cfg.houses -join ','), $total, $low.Count, $snaps.Count)
if ($Test) {
  foreach ($probe in @(14047, 4306, 13468, 12363)) {
    if ($low.ContainsKey($probe)) { Write-Host ("  item {0}: lowest {1:N2}g, {2} listed" -f $probe, ($low[$probe] / 10000), $qty[$probe]) }
  }
  Write-Host '  Compare those with the in-game AH. If they look like a different faction, change "houses" in config.json.'
}
