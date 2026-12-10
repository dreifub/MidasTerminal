-- MidasFarm - window, slash commands, login report
local ADDON, NS = ...

local ROW_H, MAX_ROWS = 22, 60
local frame, rowsUI, statusText, checks = nil, {}, nil, {}
local headers, hint, scopeBtn, modeBtn = {}, nil, nil, nil
local HDR_FARM = { "#", "Item", "Source", "Price", "1 scan", "Trend/d", "Supply", "Signal" }
local HDR_CRAFT = { "#", "Item", "Profession", "Profit", "ROI", "Known", "Skill", "Mats cost  >  sells for (after 5% cut)" }

local function money(c)
  c = math.floor((c or 0) + 0.5)
  local g, s, cp = math.floor(c / 10000), math.floor(c / 100) % 100, c % 100
  if g > 0 then return string.format("|cffffd100%d|rg |cffc7c7cf%02d|rs", g, s) end
  if s > 0 then return string.format("|cffc7c7cf%d|rs |cffeda55f%02d|rc", s, cp) end
  return string.format("|cffeda55f%d|rc", cp)
end

local function pct(v, plusGood)
  local txt = string.format("%+.0f%%", (v or 0) * 100)
  local good = (v or 0) > 0
  if not plusGood then good = not good end
  if math.abs(v or 0) < 0.01 then return "|cffcccccc" .. txt .. "|r" end
  return (good and "|cff33ff66" or "|cffff5555") .. txt .. "|r"
end

local function srcLabel(src)
  return src == "other" and "Other" or (NS.SOURCES[src] or src)
end

-- Rows ----------------------------------------------------------------------------
local function makeRow(parent, i)
  local r = CreateFrame("Button", nil, parent)
  r:SetSize(720, ROW_H)
  r:SetPoint("TOPLEFT", 0, -(i - 1) * ROW_H)
  r:SetHighlightTexture("Interface\\QuestFrame\\UI-QuestTitleHighlight", "ADD")
  r.icon = r:CreateTexture(nil, "ARTWORK"); r.icon:SetSize(18, 18); r.icon:SetPoint("LEFT", 2, 0)
  local function fs(x, w, just)
    local f = r:CreateFontString(nil, "OVERLAY", "GameFontHighlightSmall")
    f:SetPoint("LEFT", x, 0); f:SetWidth(w); f:SetJustifyH(just or "LEFT"); f:SetWordWrap(false)
    return f
  end
  r.rank   = fs(24, 18, "RIGHT")
  r.name   = fs(46, 150)
  r.src    = fs(198, 70)
  r.price  = fs(270, 80, "RIGHT")
  r.d1     = fs(356, 44, "RIGHT")
  r.trend  = fs(404, 50, "RIGHT")
  r.supply = fs(458, 50, "RIGHT")
  r.signal = fs(514, 200)
  r:RegisterForClicks("LeftButtonUp")
  r:SetScript("OnEnter", function(self)
    if self.c then
      local c = self.c
      GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
      GameTooltip:SetItemByID(c.id)
      GameTooltip:AddLine(" ")
      GameTooltip:AddLine("|cffE8B44AMidas Farm - craft|r")
      GameTooltip:AddDoubleLine("Profit per craft", money(c.profit), 1, 1, 1)
      GameTooltip:AddDoubleLine("Mats cost", money(c.cost), 1, 1, 1)
      GameTooltip:AddDoubleLine("Sells for (after 5% cut)", money(c.net) .. (c.yield > 1 and ("  (x" .. c.yield .. ")") or ""), 1, 1, 1)
      GameTooltip:AddDoubleLine("Profession / skill", c.prof .. " " .. c.yellow, 1, 1, 1, 1, 1, 1)
      if c.known then GameTooltip:AddDoubleLine("Known by", table.concat(c.known, ", "), 1, 1, 1, 0.2, 1, 0.4) end
      if c.cd then GameTooltip:AddLine("|cffffd100Daily cooldown craft|r") end
      GameTooltip:AddLine(" ")
      for _, g in ipairs(c.reagents) do
        local u, src = NS.unitPrice and NS.unitPrice(g[1], 0)
        local name = GetItemInfo(g[1]) or ("item:" .. g[1])
        GameTooltip:AddDoubleLine(g[2] .. " x " .. name, u and (money(u * g[2]) .. " |cff999999" .. (src or "") .. "|r") or "?", 1, 1, 1)
      end
      GameTooltip:AddLine("|cff999999Shift-click: link in chat|r")
      GameTooltip:Show()
      return
    end
    if not self.m then return end
    GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
    GameTooltip:SetItemByID(self.m.id)
    local m = self.m
    GameTooltip:AddLine(" ")
    GameTooltip:AddLine("|cffE8B44AMidas Farm|r")
    GameTooltip:AddDoubleLine("Where", m.where or "?", 1, 1, 1, 1, 1, 1)
    GameTooltip:AddDoubleLine("Now / Fair", money(m.cur) .. "  /  " .. money(m.fair), 1, 1, 1)
    if m.live then GameTooltip:AddLine("|cff33ff66* Live price - seen at the AH after the last full scan|r") end
    GameTooltip:AddDoubleLine("Trend (per day)", pct(m.slope, true), 1, 1, 1)
    GameTooltip:AddDoubleLine("Supply vs earlier scans", pct(m.supply, false), 1, 1, 1)
    GameTooltip:AddDoubleLine("Listed now", tostring(m.qty or 0), 1, 1, 1, 1, 1, 1)
    if m.liquidity then GameTooltip:AddDoubleLine("Liquidity", m.liquidity, 1, 1, 1, 1, 1, 1) end
    GameTooltip:AddDoubleLine("Days of data", tostring(m.days), 1, 1, 1, 1, 1, 1)
    GameTooltip:AddLine("|cff999999Shift-click: link in chat|r")
    GameTooltip:Show()
  end)
  r:SetScript("OnLeave", function() GameTooltip:Hide() end)
  r:SetScript("OnClick", function(self)
    local it = self.m or self.c
    if it and IsShiftKeyDown() then
      local _, link = GetItemInfo(it.id)
      if link then ChatEdit_InsertLink(link) end
    end
  end)
  return r
end

local function render(rows, err)
  if not frame then return end
  for i = 1, MAX_ROWS do
    local r = rowsUI[i]
    local m = rows and rows[i]
    if m then
      r.m = m; r.c = nil
      r.icon:SetTexture(GetItemIcon(m.id))
      r.rank:SetText(i)
      r.name:SetText(m.name)
      r.src:SetText(srcLabel(m.src))
      r.price:SetText(money(m.cur) .. (m.live and " |cff33ff66*|r" or ""))
      r.d1:SetText(pct(m.d1, true))
      r.trend:SetText(pct(m.slope, true))
      r.supply:SetText(pct(m.supply, false))
      r.signal:SetText(NS.Signal(m))
      r:Show()
    else
      r.m = nil
      r:Hide()
    end
  end
  frame.content:SetHeight(math.max(1, math.min(#(rows or {}), MAX_ROWS) * ROW_H))
  if err then
    statusText:SetText("|cffff5555" .. err .. "|r")
  else
    local API = _G.MidasAPI
    local t = API and API.GetLastScanTime and API.GetLastScanTime()
    local age = t and math.floor((time() - t) / 3600) or nil
    local n = #(rows or {})
    statusText:SetText(string.format("%s  -  last Midas scan: %s", n > MAX_ROWS and string.format("Showing %d of %d items", MAX_ROWS, n) or (n .. " items"),
      age and (age < 1 and "under 1h ago" or (age .. "h ago")) or "never - scan at the AH"))
  end
end

local function renderCraft(rows)
  for i = 1, MAX_ROWS do
    local r, c = rowsUI[i], rows[i]
    if c then
      r.c = c; r.m = nil
      r.icon:SetTexture(GetItemIcon(c.id))
      r.rank:SetText(i)
      r.name:SetText(c.name)
      r.src:SetText(c.prof .. (c.cd and " |cffffd100CD|r" or ""))
      r.price:SetText(money(c.profit))
      r.d1:SetText(string.format("|cff33ff66%d%%|r", math.floor(c.roi * 100 + 0.5)))
      r.trend:SetText(c.known and "|cff33ff66yes|r" or "|cff999999-|r")
      r.supply:SetText(tostring(c.yellow))
      r.signal:SetText(money(c.cost) .. "  >  " .. money(c.net))
      r:Show()
    else
      r.c = nil; r.m = nil; r:Hide()
    end
  end
  frame.content:SetHeight(math.max(1, math.min(#rows, MAX_ROWS) * ROW_H))
  local ranks, list = NS.CraftRanks(), {}
  for n, v in pairs(ranks) do if n ~= "Herbalism" and n ~= "Skinning" and n ~= "Fishing" then list[#list + 1] = n .. " " .. v end end
  table.sort(list)
  statusText:SetText(string.format("%s  -  %s", #rows > MAX_ROWS and string.format("Showing %d of %d profitable crafts", MAX_ROWS, #rows) or (#rows .. " profitable crafts"),
    #list > 0 and table.concat(list, ", ") or "open each profession window once so Midas learns your recipes"))
end

local function applyMode()
  local craft = NS.db.settings.mode == "craft"
  for _, cb in pairs(checks) do cb:SetShown(not craft) end
  scopeBtn:SetShown(craft)
  scopeBtn:SetText(NS.db.settings.craftScope == "all" and "Professions: all" or "Professions: mine")
  modeBtn:SetText(craft and "Mode: Craft" or "Mode: Farm")
  local h = craft and HDR_CRAFT or HDR_FARM
  for i, f in ipairs(headers) do f:SetText(h[i]) end
  frame.TitleText:SetText(craft and "Midas Farm - what to craft today" or "Midas Farm - what to farm today")
  hint:SetText(craft and "Hover a row for the mats" or "Hover a row for where to farm it")
end

function NS.Refresh()
  if frame then statusText:SetText("Analyzing...") end
  if NS.db.settings.mode == "craft" then
    if frame then renderCraft(NS.BuildCrafts(NS.db.settings.craftScope)) end
    return
  end
  NS.BuildPicks(render)
end

local function syncChecks()
  for src, cb in pairs(checks) do
    cb:SetChecked(NS.SourceEnabled(src))
    local auto = NS.SourceAuto(src)
    cb.text:SetText(NS.SOURCES[src] .. ((NS.db.settings.manual[src] == nil and src ~= "drop") and (auto and " |cff33ff66(you)|r" or "") or ""))
  end
end

local function build()
  frame = CreateFrame("Frame", "MidasFarmFrame", UIParent, "BasicFrameTemplateWithInset")
  frame:SetSize(760, 470)
  frame:SetPoint("CENTER")
  frame:SetMovable(true); frame:EnableMouse(true); frame:RegisterForDrag("LeftButton")
  frame:SetScript("OnDragStart", frame.StartMoving)
  frame:SetScript("OnDragStop", frame.StopMovingOrSizing)
  frame:SetClampedToScreen(true)
  frame:SetFrameStrata("HIGH")
  tinsert(UISpecialFrames, "MidasFarmFrame")
  frame.TitleText:SetText("Midas Farm - what to farm today")

  -- source checkboxes
  local x = 14
  for _, src in ipairs(NS.SOURCE_ORDER) do
    local cb = CreateFrame("CheckButton", nil, frame, "UICheckButtonTemplate")
    cb:SetSize(22, 22)
    cb:SetPoint("TOPLEFT", x, -28)
    cb.text = cb:CreateFontString(nil, "OVERLAY", "GameFontNormalSmall")
    cb.text:SetPoint("LEFT", cb, "RIGHT", 0, 1)
    cb:SetScript("OnClick", function(self)
      NS.db.settings.manual[src] = self:GetChecked() and true or false
      syncChecks(); NS.Refresh()
    end)
    checks[src] = cb
    x = x + 122
  end

  modeBtn = CreateFrame("Button", nil, frame, "UIPanelButtonTemplate")
  modeBtn:SetSize(110, 20); modeBtn:SetPoint("TOPRIGHT", -14, -28)
  modeBtn:SetScript("OnClick", function()
    NS.db.settings.mode = NS.db.settings.mode == "craft" and "farm" or "craft"
    applyMode(); NS.Refresh()
  end)
  scopeBtn = CreateFrame("Button", nil, frame, "UIPanelButtonTemplate")
  scopeBtn:SetSize(150, 20); scopeBtn:SetPoint("TOPLEFT", 14, -28)
  scopeBtn:SetScript("OnClick", function()
    NS.db.settings.craftScope = NS.db.settings.craftScope == "all" and "mine" or "all"
    applyMode(); NS.Refresh()
  end)

  local function button(text, w, anchorX, onClick)
    local b = CreateFrame("Button", nil, frame, "UIPanelButtonTemplate")
    b:SetSize(w, 20); b:SetPoint("TOPLEFT", anchorX, -52); b:SetText(text)
    b:SetScript("OnClick", onClick)
    return b
  end
  local sortBtn
  sortBtn = button("Sort: Best value", 130, 14, function()
    NS.db.settings.sort = NS.db.settings.sort == "trend" and "value" or "trend"
    sortBtn:SetText(NS.db.settings.sort == "trend" and "Sort: Hottest trend" or "Sort: Best value")
    NS.Refresh()
  end)
  if NS.db.settings.sort == "trend" then sortBtn:SetText("Sort: Hottest trend") end
  local evBtn
  evBtn = button(NS.db.settings.everything and "All items: ON" or "All items: OFF", 110, 150, function()
    NS.db.settings.everything = not NS.db.settings.everything
    evBtn:SetText(NS.db.settings.everything and "All items: ON" or "All items: OFF")
    NS.Refresh()
  end)
  button("Auto professions", 120, 266, function()
    wipe(NS.db.settings.manual); NS.ScanProfessions(); syncChecks(); NS.Refresh()
  end)
  local awBtn
  awBtn = button(NS.db.settings.accountWide and "Profs: all my chars" or "Profs: this char", 140, 392, function()
    NS.db.settings.accountWide = not NS.db.settings.accountWide
    awBtn:SetText(NS.db.settings.accountWide and "Profs: all my chars" or "Profs: this char")
    syncChecks(); NS.Refresh()
  end)
  button("Refresh", 80, 538, function() NS.Refresh() end)

  -- column headers
  local hx = { 24, 46, 198, 300, 362, 408, 466, 514 }
  for i, x in ipairs(hx) do
    local f = frame:CreateFontString(nil, "OVERLAY", "GameFontNormalSmall")
    f:SetPoint("TOPLEFT", 12 + x, -80)
    headers[i] = f
  end

  local sf = CreateFrame("ScrollFrame", nil, frame, "UIPanelScrollFrameTemplate")
  sf:SetPoint("TOPLEFT", 12, -96)
  sf:SetPoint("BOTTOMRIGHT", -32, 30)
  local content = CreateFrame("Frame", nil, sf)
  content:SetSize(720, 1)
  sf:SetScrollChild(content)
  frame.content = content
  for i = 1, MAX_ROWS do rowsUI[i] = makeRow(content, i) end

  statusText = frame:CreateFontString(nil, "OVERLAY", "GameFontDisableSmall")
  statusText:SetPoint("BOTTOMLEFT", 16, 10)
  hint = frame:CreateFontString(nil, "OVERLAY", "GameFontDisableSmall")
  hint:SetPoint("BOTTOMRIGHT", -16, 10)

  syncChecks()
  applyMode()
end

function NS.Toggle()
  if not frame then build() end
  if frame:IsShown() then frame:Hide() else frame:Show(); NS.Refresh() end
end

-- Login report ----------------------------------------------------------------------
local function report()
  NS.BuildPicks(function(rows, err)
    if err or #rows == 0 then return end
    print("|cffE8B44AMidas Farm|r - today's top farms (|cffffffff/farm|r for the full list):")
    for i = 1, math.min(3, #rows) do
      local m = rows[i]
      print(string.format("  %d. %s  %s  trend %s  - %s", i, m.name, money(m.cur), pct(m.slope, true), m.where or ""))
    end
  end, true)
end

-- Events ------------------------------------------------------------------------------
local ev = CreateFrame("Frame")
ev:RegisterEvent("PLAYER_LOGIN")
ev:RegisterEvent("SKILL_LINES_CHANGED")
ev:SetScript("OnEvent", function(_, event)
  if event == "PLAYER_LOGIN" then
    NS.InitDB()
    NS.ScanProfessions()
    C_Timer.After(3, NS.CacheNames)
    C_Timer.After(5, function() if NS.CacheEnchNames then NS.CacheEnchNames() end end)
    local API = _G.MidasAPI
    if API and API.RegisterCallback then
      API.RegisterCallback("SCAN_COMPLETE", function()
        C_Timer.After(2, function()
          NS.CacheNames()
          if NS.CheckAlerts then NS.CheckAlerts() end
          if frame and frame:IsShown() then NS.Refresh() end
        end)
      end)
    end
    if NS.db.settings.loginMessage then C_Timer.After(8, report) end
    C_Timer.After(10, function() if NS.CheckAlerts then NS.CheckAlerts() end end)
  elseif event == "SKILL_LINES_CHANGED" and NS.db then
    NS.ScanProfessions()
  end
end)

-- Price alerts -------------------------------------------------------------------------
-- /farm alert [item] below|above <gold>   /farm alerts   /farm alert clear <id|all>
local function checkAlerts(quiet)
  local API = _G.MidasAPI
  if not (API and NS.db and NS.db.alerts) then return end
  local hits = 0
  for id, a in pairs(NS.db.alerts) do
    local info = API.GetMarketInfo(id)
    local cur = info and info.current
    if cur then
      local hit = (a.op == "below" and cur <= a.price) or (a.op == "above" and cur >= a.price)
      if hit and a.fired ~= cur then
        a.fired = cur; hits = hits + 1
        local _, link = GetItemInfo(id)
        local txt = string.format("%s is %s %s (now %s)", link or a.name or ("item:" .. id), a.op, money(a.price), money(cur))
        print("|cffE8B44AMidas Farm alert|r " .. txt)
        if RaidWarningFrame and RaidNotice_AddMessage then
          RaidNotice_AddMessage(RaidWarningFrame, "Midas: " .. (a.name or id) .. " " .. a.op .. " " .. money(a.price), ChatTypeInfo["RAID_WARNING"])
        end
      elseif not hit then
        a.fired = nil
      end
    end
  end
  if hits > 0 and SOUNDKIT and SOUNDKIT.RAID_WARNING then PlaySound(SOUNDKIT.RAID_WARNING) end
end
NS.CheckAlerts = checkAlerts

local function alertCmd(msg)
  NS.db.alerts = NS.db.alerts or {}
  local low = msg:lower()
  if low:match("^alerts?%s*$") then
    local n = 0
    for id, a in pairs(NS.db.alerts) do
      n = n + 1
      local _, link = GetItemInfo(id)
      print(string.format("  [%d] %s %s %s", id, link or a.name or "?", a.op, money(a.price)))
    end
    if n == 0 then print("|cffE8B44AMidas Farm|r no alerts. Example: /farm alert [shift-click item] below 5") end
    return
  end
  local clear = low:match("^alerts?%s+clear%s*(%S*)")
  if clear then
    if clear == "" or clear == "all" then wipe(NS.db.alerts); print("|cffE8B44AMidas Farm|r all alerts cleared")
    else NS.db.alerts[tonumber(clear) or 0] = nil; print("|cffE8B44AMidas Farm|r alert removed") end
    return
  end
  local id = tonumber(msg:match("item:(%d+)") or low:match("^alerts?%s+(%d+)"))
  local op = low:match("%s(below)%s") or low:match("%s(above)%s")
  local gold = tonumber(low:match("([%d%.]+)%s*g?%s*$"))
  if not (id and op and gold and gold > 0) then
    print("|cffE8B44AMidas Farm|r usage: /farm alert [shift-click item] below 5   (or above; price in gold)")
    return
  end
  local name = GetItemInfo(id) or (NS.CATALOG[id] and NS.CATALOG[id][1])
  NS.db.alerts[id] = { op = op, price = math.floor(gold * 10000 + 0.5), name = name }
  print(string.format("|cffE8B44AMidas Farm|r alert set: %s %s %s", name or ("item:" .. id), op, money(gold * 10000)))
  checkAlerts()
end

SLASH_MIDASFARM1 = "/farm"
SLASH_MIDASFARM2 = "/midasfarm"
SlashCmdList.MIDASFARM = function(raw)
  raw = raw or ""
  local msg = raw:lower()
  if msg:match("^alert") then alertCmd(raw)
  elseif msg == "craft" then
    NS.db.settings.mode = "craft"; if not frame then build() end; applyMode(); frame:Show(); NS.Refresh()
  elseif msg == "report" then report()
  elseif msg == "login" then
    NS.db.settings.loginMessage = not NS.db.settings.loginMessage
    print("|cffE8B44AMidas Farm|r login report " .. (NS.db.settings.loginMessage and "on" or "off"))
  else NS.Toggle() end
end
