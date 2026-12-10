"""MidasFarm unit tests: runs the real addon files in Lua 5.1 (lupa) with a stubbed WoW Forever API.
Covers H4 (zero / missing / NaN prices), M3 (one active build), M5 (exact character match),
M6 (Showing X of N). Run: python3 tests/test_midasfarm.py"""
import os, sys
from lupa import lua51
ADDON = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'addon', 'MidasFarm')
RESULTS = []
def ok(cond, name):
    RESULTS.append((bool(cond), name)); print(('PASS ' if cond else 'FAIL ') + name)

STUBS = r'''
NS = {}
TEXTS = {}
local function stub(name)
  local o = { _name = name, _shown = false }
  return setmetatable(o, { __index = function(t, k)
    if k == 'SetText' then return function(self, v) self._text = v; TEXTS[#TEXTS + 1] = v end end
    if k == 'GetText' then return function(self) return self._text end end
    if k == 'Show' then return function(self) self._shown = true end end
    if k == 'Hide' then return function(self) self._shown = false end end
    if k == 'IsShown' then return function(self) return self._shown end end
    if k == 'SetShown' then return function(self, v) self._shown = v and true or false end end
    if k == 'GetChecked' then return function() return false end end
    if k == 'CreateFontString' or k == 'CreateTexture' then return function(self) return stub('fs') end end
    if k == 'TitleText' then local f = stub('title'); rawset(t, k, f); return f end
    return function() return nil end
  end })
end
function CreateFrame(kind, name) local f = stub(kind); if name then _G[name] = f end; return f end
SlashCmdList = {}; UIParent = stub('UIParent'); UISpecialFrames = {}; GameTooltip = stub('tt'); RaidWarningFrame = stub('rw')
ChatTypeInfo = { RAID_WARNING = {} }; SOUNDKIT = { RAID_WARNING = 1 }
function tinsert(t, v) table.insert(t, v) end
function wipe(t) for k in pairs(t) do t[k] = nil end return t end
function time() return NOW or 1796900000 end
function print(...) end
function PlaySound() end
function RaidNotice_AddMessage() end
function IsShiftKeyDown() return false end
function GetItemIcon() return 1 end
function GetItemInfo(id) return 'Item ' .. id, nil, 1 end
PLAYER_NAME, REALM = 'Ele', 'Forever US PvP'
function UnitName() return PLAYER_NAME end
function GetRealmName() return REALM end
function GetNumSkillLines() return 0 end
function GetSkillLineInfo() return nil end
-- C_Timer with a manual clock: run_timers() fires every live ticker once
TICKERS, AFTERS = {}, {}
C_Timer = {
  NewTicker = function(_, fn) local t = { fn = fn, live = true }; t.Cancel = function(self) self.live = false end; TICKERS[#TICKERS + 1] = t; return t end,
  After = function(_, fn) AFTERS[#AFTERS + 1] = fn end,
}
function run_timers(max)
  for _ = 1, (max or 1000) do
    local any = false
    for _, t in ipairs(TICKERS) do if t.live then any = true; t.fn() end end
    if not any then return end
  end
end
function live_tickers() local n = 0 for _, t in ipairs(TICKERS) do if t.live then n = n + 1 end end return n end
-- MidasAPI mock: HIST[id] = list of {day, low, qty}
HIST, KEYS = {}, {}
MidasAPI = {
  IsReady = function() return true end,
  GetLastScanDay = function() return 100 end,
  GetLastScanTime = function() return 1796890000 end,
  GetHistory = function(id) return HIST[id] end,
  GetMarketInfo = function(id) local h = HIST[id]; if not h then return nil end; local last; for i = #h, 1, -1 do if type(h[i].low) == 'number' and h[i].low > 0 then last = h[i].low break end end; return { current = last, avgQty = 10, days = #h } end,
  GetItemKeys = function() return KEYS end,
  RegisterCallback = function() end,
}
MidasDB = { chars = {}, live = {} }
'''

def new_lua():
    L = lua51.LuaRuntime(unpack_returned_tuples=True)
    L.execute(STUBS)
    for f in ['Catalog.lua', 'CraftData.lua', 'Engine.lua', 'Craft.lua', 'UI.lua']:
        src = open(os.path.join(ADDON, f), encoding='utf-8-sig').read()
        L.execute('local f = assert(loadstring(...)); f("MidasFarm", NS)', src)
    L.execute('NS.InitDB()')
    return L

def hist(L, id, lows, day0=None):
    if day0 is None: day0 = 100 - len(lows) + 1   # last day = the last scan day
    L.execute('HIST[%d] = {}' % id)
    for i, lo in enumerate(lows):
        v = 'nil' if lo is None else ('0/0' if lo == 'nan' else str(lo))
        L.execute('table.insert(HIST[%d], { day = %d, low = %s, qty = 20 })' % (id, day0 + i, v))

# ---- H4: zero, missing and NaN prices never reach the trend maths or the sort
L = new_lua()
hist(L, 2589, [100, 110, 0, 120, 130, 140])
m = L.eval('NS.Analyze(2589, 100)')
ok(m is not None and m['days'] == 5 and m['slope'] == m['slope'] and m['score'] == m['score'], 'H4 zero-price day is skipped; trend and score are real numbers (days=%s)' % (m and m['days']))
hist(L, 2592, [None, 50, 'nan', 55, 60])
m = L.eval('NS.Analyze(2592, 100)')
ok(m is not None and m['days'] == 3 and m['score'] == m['score'], 'H4 missing and NaN prices are skipped (days=%s)' % (m and m['days']))
hist(L, 4306, [0, 0, 0])
ok(L.eval('NS.Analyze(4306, 100)') is None, 'H4 an item with only zero prices is left out instead of breaking the list')
hist(L, 4338, [200, 210, 220, 230, 240, 250, 260], 94)
m = L.eval('NS.Analyze(4338, 100)')
ok(m is not None and m['days'] == 7 and m['slope'] > 0.03 and abs(m['fair'] - 230) < 1e-9, 'H4 normal history is unchanged (slope %.4f, fair %s)' % (m['slope'], m['fair']))
# whole list with bad data sorts without error, best first
for i, id in enumerate([14047, 7067, 7068, 7069]):
    hist(L, id, [1000 * (i + 1), 0, 1000 * (i + 1) + 50, 'nan', 1000 * (i + 1) + 100])
L.execute('OUT = nil; NS.db.settings.manual.drop = true; NS.BuildPicks(function(rows, err) OUT = rows end)')
rows = L.eval('OUT'); n = len(rows) if rows else 0
scores = [rows[i + 1]['score'] for i in range(n)] if rows else []
ok(n >= 5 and all(s == s for s in scores) and scores == sorted(scores, reverse=True), 'H4 /farm list builds and sorts with bad days in the data (%d rows)' % n)

# ---- M3: one active build in "All items" mode
L = new_lua()
L.execute('for i = 1, 1200 do KEYS[i] = tostring(50000 + i); HIST[50000 + i] = { {day=98, low=500+i, qty=5}, {day=99, low=510+i, qty=5}, {day=100, low=520+i, qty=5} } end')
L.execute('NS.db.settings.everything = true; DONE = {}')
L.execute('NS.BuildPicks(function(rows) DONE[#DONE + 1] = "first" end)')
L.execute('TICKERS[1].fn()')                                   # first build part-way through
L.execute('NS.BuildPicks(function(rows) DONE[#DONE + 1] = "second" end)')   # Refresh clicked
ok(L.eval('live_tickers()') == 1, 'M3 a new build cancels the running one (live builds: %s)' % L.eval('live_tickers()'))
L.execute('NS.BuildPicks(function(rows) DONE[#DONE + 1] = "third" end)')    # scan finished meanwhile
L.execute('run_timers()')
done = [L.eval('DONE[%d]' % (i + 1)) for i in range(L.eval('#DONE'))]
ok(done == ['third'], 'M3 only the newest build updates the list (finished: %s)' % done)
ok(L.eval('#NS.lastRows') > 0 and L.eval('live_tickers()') == 0, 'M3 no build left running afterwards')
# a stale ticker that still fires once after cancel cannot draw
L.execute('DONE = {}; NS.BuildPicks(function() DONE[#DONE+1] = "old" end); OLD = TICKERS[#TICKERS]; NS.BuildPicks(function() DONE[#DONE+1] = "new" end); OLD.live = true')
L.execute('run_timers()')
done = [L.eval('DONE[%d]' % (i + 1)) for i in range(L.eval('#DONE'))]
ok(done == ['new'], 'M3 a cancelled build cannot overwrite newer results even if it fires again (%s)' % done)
# login report runs alongside and is not cancelled
L.execute('DONE = {}; NS.BuildPicks(function() DONE[#DONE+1] = "report" end, true); NS.BuildPicks(function() DONE[#DONE+1] = "list" end)')
L.execute('run_timers()')
done = sorted(L.eval('DONE[%d]' % (i + 1)) for i in range(L.eval('#DONE')))
ok(done == ['list', 'report'], 'M3 the login report still completes next to a list build (%s)' % done)

# ---- M5: exact character match for live prices
def live_scope(name, realm, chars):
    L = new_lua()
    L.execute('PLAYER_NAME, REALM = %r, %r' % (name, realm))
    for ck, sc in chars.items():
        L.execute('MidasDB.chars[%r] = { scope = %r }' % (ck, sc))
    L.execute('MidasDB.live = { ["A"] = { ["2589"] = { p = 1 } }, ["B"] = { ["2589"] = { p = 2 } } }; NS._scope = nil')
    r = L.eval('NS.LiveFor(2589)')
    return r and r['p']
ok(live_scope('Ele', 'Forever US PvP', {'Electamage-Forever US PvP': 'A'}) is None, 'M5 "Ele" does not match "Electamage"')
ok(live_scope('Ele', 'Forever US PvP', {'Electamage-Forever US PvP': 'A', 'Ele-Forever US PvP': 'B'}) == 2, 'M5 "Ele" finds its own data next to "Electamage"')
ok(live_scope('Calimus Erikson', 'Forever US PvP', {'Calimus Erikson-Forever US PvP': 'A', 'Calimus Elkson-Forever US PvE': 'B'}) == 1, 'M5 Forever two-part names match exactly')
ok(live_scope('Calimus Erikson', 'Forever US PvP', {'Calimus Erikson-Other Realm': 'B'}) == 2, 'M5 same name on another realm is still found (name + "-")')

# ---- M6: status line shows the real count
def status_for(n):
    L = new_lua()
    L.execute('NS.db.settings.everything = false; NS.db.settings.manual.drop = true')
    # n catalog-free rows: feed render() directly through Refresh with a stubbed BuildPicks
    L.execute('local R = {}; for i = 1, %d do R[i] = { id = i, name = "x", src = "drop", cur = 100, d1 = 0, slope = 0, supply = 0, days = 5, vsFair = 0 } end; NS.BuildPicks = function(done) done(R) end' % n)
    L.execute('TEXTS = {}; NS.Toggle()')
    texts = [L.eval('TEXTS[%d]' % (i + 1)) for i in range(L.eval('#TEXTS'))]
    return [t for t in texts if isinstance(t, str) and 'last Midas scan' in t][-1]
for n, want in [(12, '12 items'), (60, '60 items'), (143, 'Showing 60 of 143 items')]:
    s = status_for(n)
    ok(s.startswith(want), 'M6 %d rows -> "%s"' % (n, s))

print('\n%d passed, %d failed' % (sum(r for r, _ in RESULTS), sum(not r for r, _ in RESULTS)))
sys.exit(0 if all(r for r, _ in RESULTS) else 1)
