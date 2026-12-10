-- MidasFarm - trend engine: reads Midas history through the public MidasAPI
local ADDON, NS = ...

NS.WINDOW = 14        -- days of history looked at
NS.STALE_DAYS = 3     -- an item must have been seen within this many days of the last scan

local PROF_NAMES = { Herbalism = "herb", Mining = "mine", Skinning = "skin", Fishing = "fish" }
local ALL_PROFS = { Alchemy = true, Blacksmithing = true, Leatherworking = true, Tailoring = true, Engineering = true, Enchanting = true,
  Cooking = true, ["First Aid"] = true, Mining = true, Herbalism = true, Skinning = true, Fishing = true }

local function charKey()
  return (UnitName("player") or "?") .. "-" .. (GetRealmName() or "?")
end
NS.charKey = charKey

function NS.InitDB()
  MidasFarmDB = MidasFarmDB or {}
  local db = MidasFarmDB
  db.chars = db.chars or {}
  db.items = db.items or {}          -- name cache for the desktop dashboard
  db.settings = db.settings or {}
  local s = db.settings
  if s.accountWide == nil then s.accountWide = true end
  if s.loginMessage == nil then s.loginMessage = true end
  s.sort = s.sort or "value"
  s.mode = s.mode or "farm"
  s.craftScope = s.craftScope or "mine"
  s.manual = s.manual or {}          -- per-source overrides: true / false / nil (= auto)
  NS.db = db
end

-- Professions -------------------------------------------------------------------
function NS.ScanProfessions()
  local found, ranks = {}, {}
  for i = 1, GetNumSkillLines() do
    local name, isHeader, _, rank = GetSkillLineInfo(i)
    if name and not isHeader then
      if PROF_NAMES[name] then found[PROF_NAMES[name]] = rank or 1 end
      if ALL_PROFS[name] then ranks[name] = rank or 1 end
    end
  end
  local c = NS.db.chars[charKey()] or {}
  c.profs = found
  c.ranks = ranks
  c.ts = time()
  NS.db.chars[charKey()] = c
end

-- source key -> enabled?  (mob drops always on unless switched off by hand)
function NS.SourceEnabled(src)
  local m = NS.db.settings.manual[src]
  if m ~= nil then return m end
  if src == "drop" then return true end
  if NS.db.settings.accountWide then
    for _, c in pairs(NS.db.chars) do
      if c.profs and c.profs[src] then return true end
    end
    return false
  end
  local c = NS.db.chars[charKey()]
  return c and c.profs and c.profs[src] and true or false
end

function NS.SourceAuto(src)
  if src == "drop" then return true end
  if NS.db.settings.accountWide then
    for _, c in pairs(NS.db.chars) do
      if c.profs and c.profs[src] then return true end
    end
    return false
  end
  local c = NS.db.chars[charKey()]
  return c and c.profs and c.profs[src] and true or false
end

-- Analysis ----------------------------------------------------------------------
local function clamp(v, lo, hi) if v < lo then return lo elseif v > hi then return hi end return v end

local function median(t)
  local s = {}
  for i = 1, #t do s[i] = t[i] end
  table.sort(s)
  local n = #s
  if n == 0 then return nil end
  if n % 2 == 1 then return s[(n + 1) / 2] end
  return (s[n / 2] + s[n / 2 + 1]) / 2
end

-- live price Midas recorded while you browsed the AH (newer than the last full scan), or nil
local function liveFor(id)
  local L = MidasDB and MidasDB.live
  if not L then return nil end
  if NS._scope == nil then
    NS._scope = false
    -- exact character match: "Name-Realm" first, then "Name-" on any realm. A plain prefix test let a
    -- character called "Ele" pick up "Electamage-..." data.
    local me = UnitName("player") or ""
    local exact, pre = me .. "-" .. (GetRealmName() or ""), me .. "-"
    for ck, c in pairs(MidasDB.chars or {}) do
      if c.scope and ck == exact then NS._scope = c.scope; break end
    end
    if not NS._scope and me ~= "" then
      for ck, c in pairs(MidasDB.chars or {}) do
        if c.scope and ck:sub(1, #pre) == pre then NS._scope = c.scope; break end
      end
    end
  end
  local t = NS._scope and L[NS._scope]
  return t and t[tostring(id)] or nil
end
NS.LiveFor = liveFor

-- returns a metrics table or nil when the item has no recent data
function NS.Analyze(id, lastScanDay)
  local API = _G.MidasAPI
  if not API then return nil end
  local raw = API.GetHistory(id, NS.WINDOW)
  if not raw or #raw == 0 then return nil end
  -- only days with a real price go into the maths: a low of 0, a missing value or NaN would turn the
  -- log-price trend into NaN, and table.sort fails on NaN scores ("invalid order function for sorting")
  local hist = {}
  for _, h in ipairs(raw) do
    local low, day = h.low, h.day
    if type(low) == "number" and low > 0 and low < math.huge and type(day) == "number" and day == day then hist[#hist + 1] = h end
  end
  if #hist == 0 then return nil end
  local last = hist[#hist]
  if lastScanDay and last.day < lastScanDay - NS.STALE_DAYS then return nil end

  local lows = {}
  for i, h in ipairs(hist) do lows[i] = h.low end
  local info = API.GetMarketInfo(id)
  local cur = (info and info.current) or last.low
  local live = liveFor(id)
  local lastScan = API.GetLastScanTime and API.GetLastScanTime() or 0
  local isLive = false
  if live and live.p and live.p > 0 and live.ts and live.ts > lastScan then cur = live.p; isLive = true end
  local fair = median(lows)
  if not (cur and cur > 0 and fair and fair > 0) then return nil end

  -- one-scan change
  local d1 = 0
  if #hist >= 2 and hist[#hist - 1].low > 0 then d1 = cur / hist[#hist - 1].low - 1 end

  -- trend: least-squares slope of ln(price) per day
  local slope = 0
  if #hist >= 3 then
    local n, sx, sy = #hist, 0, 0
    for _, h in ipairs(hist) do sx = sx + h.day; sy = sy + math.log(h.low) end
    local mx, my = sx / n, sy / n
    local num, den = 0, 0
    for _, h in ipairs(hist) do
      num = num + (h.day - mx) * (math.log(h.low) - my)
      den = den + (h.day - mx) ^ 2
    end
    if den > 0 then slope = num / den end
  end

  -- supply: newest listed quantity vs the average of earlier scans (qty 0 = unknown, skipped)
  local supply, qty, qsum, qn = 0, 0, 0, 0
  local qs = {}
  for _, h in ipairs(hist) do if (h.qty or 0) > 0 then qs[#qs + 1] = h.qty end end
  if #qs > 0 then qty = qs[#qs] end
  if #qs >= 2 then
    for i = 1, #qs - 1 do qsum = qsum + qs[i]; qn = qn + 1 end
    local base = qsum / qn
    if base > 0 then supply = qs[#qs] / base - 1 end
  end

  local conf = math.min(1, #hist / 7)
  local vsFair = cur / fair - 1
  local score = cur
    * (1 + 3 * clamp(slope, -0.15, 0.15))
    * (1 + 0.6 * clamp(-supply, -0.5, 0.5))
    * (1 + 0.5 * clamp(vsFair, -0.3, 0.3))
    * (0.5 + 0.5 * conf)
  local heat = clamp(slope, -0.15, 0.15) * 4 + clamp(-supply, -0.5, 0.5) + clamp(d1, -0.5, 0.5) * 0.5
  if score ~= score or heat ~= heat then return nil end   -- never hand a NaN to the sort

  return {
    id = id, cur = cur, fair = fair, d1 = d1, slope = slope, supply = supply, qty = qty,
    days = #hist, conf = conf, vsFair = vsFair, score = score, heat = heat,
    liquidity = info and info.liquidity, odds = info and info.odds, live = isLive,
  }
end

-- signal text for a metrics row
function NS.Signal(m)
  if m.days < 3 then return "|cff999999New data|r" end
  if m.slope > 0.03 and m.supply < -0.1 then return "|cff33ff66Strong buy-side|r" end
  if m.slope > 0.02 then return "|cff33ff66Rising|r" end
  if m.supply < -0.25 then return "|cff66ccffSupply drying up|r" end
  if m.slope < -0.03 and m.supply > 0.25 then return "|cffff5555Flooded|r" end
  if m.slope < -0.02 then return "|cffff8844Falling|r" end
  if m.vsFair > 0.15 then return "|cffffd100Above fair - sell now|r" end
  if m.vsFair < -0.15 then return "|cffaaaaaaBelow fair - hold|r" end
  return "|cffccccccSteady|r"
end

-- Build the pick list --------------------------------------------------------------
-- calls done(rows) when finished; "everything" mode walks all Midas keys over several frames
-- Only the newest list build may finish: a newer call (Refresh, a scan finishing) cancels the running
-- "everything" walk and stops an older build from drawing over newer results.
-- independent = true (the login report) neither cancels nor is cancelled by list builds.
function NS.BuildPicks(done, independent)
  local API = _G.MidasAPI
  local gen
  if not independent then
    NS._buildGen = (NS._buildGen or 0) + 1; gen = NS._buildGen
    if NS._buildTicker then NS._buildTicker:Cancel(); NS._buildTicker = nil end
  end
  local function current() return independent or gen == NS._buildGen end
  if not (API and API.IsReady and API.IsReady()) then done({}, "Midas is not ready yet") return end
  local lastDay = API.GetLastScanDay()
  local rows = {}
  for id, c in pairs(NS.CATALOG) do
    if NS.SourceEnabled(c[2]) then
      local m = NS.Analyze(id, lastDay)
      if m then
        m.name, m.src, m.where = c[1], c[2], c[3]
        rows[#rows + 1] = m
      end
    end
  end

  local function finish()
    if not current() then return end
    local key = NS.db.settings.sort == "trend" and "heat" or "score"
    table.sort(rows, function(a, b) return (a[key] or 0) > (b[key] or 0) end)
    if not independent then NS.lastRows, NS.lastBuilt = rows, time() end
    done(rows)
  end

  if not NS.db.settings.everything then finish() return end

  -- everything else Midas has seen (plain item IDs, no random-suffix gear)
  local keys = API.GetItemKeys()
  local i = 1
  local ticker
  ticker = C_Timer.NewTicker(0.01, function()
    if not current() then ticker:Cancel() return end
    local stop = math.min(i + 250, #keys)
    for k = i, stop do
      local id = tonumber(keys[k])
      if id and not NS.CATALOG[id] then
        local m = NS.Analyze(id, lastDay)
        if m and m.cur >= 100 then          -- ignore sub-1s junk
          local name, _, quality = GetItemInfo(id)
          m.name = name or ("item:" .. id)
          m.quality = quality
          m.src, m.where = "other", "Not in the farm catalog - check Wowhead for sources"
          rows[#rows + 1] = m
          if name then NS.db.items[id] = { n = name, q = quality } end
        end
      end
    end
    i = stop + 1
    if i > #keys then ticker:Cancel(); if not independent and NS._buildTicker == ticker then NS._buildTicker = nil end; finish() end
  end)
  if not independent then NS._buildTicker = ticker end
end

-- cache item names for the desktop dashboard (it can't call GetItemInfo).
-- Walks every plain item ID Midas has seen, a few per tick; uncached items get
-- requested from the server on the first pass and picked up on the next one.
local caching = false
function NS.CacheNames(pass)
  pass = pass or 1
  local API = _G.MidasAPI
  if caching or not (API and API.IsReady and API.IsReady()) then return end
  local ids = {}
  local seen = {}
  local function want(id) if id and not seen[id] and not NS.db.items[id] then seen[id] = true; ids[#ids + 1] = id end end
  for id in pairs(NS.CATALOG) do want(id) end
  -- crafted items and reagents too, so the desktop terminal can name WoW Forever items Blizzard's API lacks
  if NS.CRAFT and NS.CRAFT.rec then
    for _, r in ipairs(NS.CRAFT.rec) do
      want(r[1]); for _, g in ipairs(r[8] or {}) do want(g[1]) end
    end
  end
  for _, k in ipairs(API.GetItemKeys()) do
    local id = tonumber(k)
    want(id)
  end
  caching = true
  local i, missing = 1, 0
  local ticker
  ticker = C_Timer.NewTicker(0.1, function()
    local stop = math.min(i + 60, #ids)
    for k = i, stop do
      local name, _, quality = GetItemInfo(ids[k])
      if name then NS.db.items[ids[k]] = { n = name, q = quality } else missing = missing + 1 end
    end
    i = stop + 1
    if i > #ids then
      ticker:Cancel(); caching = false
      if missing > 0 and pass < 3 then C_Timer.After(20, function() NS.CacheNames(pass + 1) end) end
    end
  end)
end
