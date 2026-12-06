-- MidasFarm - window, slash commands, login report
local ADDON, NS = ...

local ROW_H, MAX_ROWS = 22, 60
local frame, rowsUI, statusText, checks = nil, {}, nil, {}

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
  r:SetSize(640, ROW_H)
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
  r.signal = fs(514, 124)
  r:RegisterForClicks("LeftButtonUp")
  r:SetScript("OnEnter", function(self)
    if not self.m then return end
    GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
    GameTooltip:SetItemByID(self.m.id)
    local m = self.m
    GameTooltip:AddLine(" ")
    GameTooltip:AddLine("|cffE8B44AMidas Farm|r")
    GameTooltip:AddDoubleLine("Where", m.where or "?", 1, 1, 1, 1, 1, 1)
    GameTooltip:AddDoubleLine("Now / Fair", money(m.cur) .. "  /  " .. money(m.fair), 1, 1, 1)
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
    if self.m and IsShiftKeyDown() then
      local _, link = GetItemInfo(self.m.id)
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
      r.m = m
      r.icon:SetTexture(GetItemIcon(m.id))
      r.rank:SetText(i)
      r.name:SetText(m.name)
      r.src:SetText(srcLabel(m.src))
      r.price:SetText(money(m.cur))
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
    statusText:SetText(string.format("%d items  -  last Midas scan: %s", #(rows or {}),
      age and (age < 1 and "under 1h ago" or (age .. "h ago")) or "never - scan at the AH"))
  end
end

function NS.Refresh()
  if frame then statusText:SetText("Analyzing...") end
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
  frame:SetSize(680, 470)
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
  local hdr = { {"#", 24}, {"Item", 46}, {"Source", 198}, {"Price", 300}, {"1 scan", 362}, {"Trend/d", 408}, {"Supply", 466}, {"Signal", 514} }
  for _, h in ipairs(hdr) do
    local f = frame:CreateFontString(nil, "OVERLAY", "GameFontNormalSmall")
    f:SetPoint("TOPLEFT", 12 + h[2], -80); f:SetText(h[1])
  end

  local sf = CreateFrame("ScrollFrame", nil, frame, "UIPanelScrollFrameTemplate")
  sf:SetPoint("TOPLEFT", 12, -96)
  sf:SetPoint("BOTTOMRIGHT", -32, 30)
  local content = CreateFrame("Frame", nil, sf)
  content:SetSize(640, 1)
  sf:SetScrollChild(content)
  frame.content = content
  for i = 1, MAX_ROWS do rowsUI[i] = makeRow(content, i) end

  statusText = frame:CreateFontString(nil, "OVERLAY", "GameFontDisableSmall")
  statusText:SetPoint("BOTTOMLEFT", 16, 10)
  local hint = frame:CreateFontString(nil, "OVERLAY", "GameFontDisableSmall")
  hint:SetPoint("BOTTOMRIGHT", -16, 10)
  hint:SetText("Hover a row for where to farm it")

  syncChecks()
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
  end)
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
    local API = _G.MidasAPI
    if API and API.RegisterCallback then
      API.RegisterCallback("SCAN_COMPLETE", function()
        C_Timer.After(2, function()
          NS.CacheNames()
          if frame and frame:IsShown() then NS.Refresh() end
        end)
      end)
    end
    if NS.db.settings.loginMessage then C_Timer.After(8, report) end
  elseif event == "SKILL_LINES_CHANGED" and NS.db then
    NS.ScanProfessions()
  end
end)

SLASH_MIDASFARM1 = "/farm"
SLASH_MIDASFARM2 = "/midasfarm"
SlashCmdList.MIDASFARM = function(msg)
  msg = (msg or ""):lower()
  if msg == "report" then report()
  elseif msg == "login" then
    NS.db.settings.loginMessage = not NS.db.settings.loginMessage
    print("|cffE8B44AMidas Farm|r login report " .. (NS.db.settings.loginMessage and "on" or "off"))
  else NS.Toggle() end
end
