-- MidasFarm - crafting profit: what your professions can make for a profit today
local ADDON, NS = ...

NS.CRAFT_PROFS = { [171] = "Alchemy", [164] = "Blacksmithing", [165] = "Leatherworking", [197] = "Tailoring",
  [202] = "Engineering", [185] = "Cooking", [129] = "First Aid", [186] = "Mining" }
-- daily-cooldown crafts (transmutes, Mooncloth, salt): may be sold, never used as an unlimited cheap source of mats
local COOLDOWN = { [171] = { [12360] = true, [7076] = true, [7078] = true, [7080] = true, [7082] = true, [12803] = true, [12808] = true, [3577] = true, [6037] = true },
  [197] = { [14342] = true }, [165] = { [15409] = true } }
local function isCD(product, skill) return COOLDOWN[skill] and COOLDOWN[skill][product] or false end
NS.IsCooldownCraft = isCD

local byProduct
local function recipesFor(id)
  if not byProduct then
    byProduct = {}
    for _, r in ipairs(NS.CRAFT.rec) do
      local t = byProduct[r[1]]; if not t then t = {}; byProduct[r[1]] = t end
      t[#t + 1] = r
    end
  end
  return byProduct[id]
end

-- profession ranks across your characters: MidasFarm's own scan plus what Midas read from profession windows
function NS.CraftRanks()
  local ranks = {}
  local function add(name, r) if name and r and (not ranks[name] or ranks[name] < r) then ranks[name] = r end end
  for _, c in pairs((NS.db and NS.db.chars) or {}) do for n, r in pairs(c.ranks or {}) do add(n, r) end end
  for _, c in pairs((MidasDB and MidasDB.crafts) or {}) do for n, r in pairs(c.prof or {}) do add(n, r) end end
  return ranks
end

-- products any of your characters can make (Midas records them when a profession window opens)
function NS.KnownProducts()
  local known = {}
  for ck, c in pairs((MidasDB and MidasDB.crafts) or {}) do
    for id in pairs(c.items or {}) do
      known[id] = known[id] or {}
      table.insert(known[id], (ck:match("^([^-]+)")) or ck)
    end
  end
  return known
end

-- rows sorted by score; scope "mine" = only professions one of your characters has
function NS.BuildCrafts(scope)
  local API = _G.MidasAPI
  if not (API and API.GetMarketInfo and NS.CRAFT) then return {} end
  local info, memo, memoSrc = {}, {}, {}
  local function mi(id)
    local v = info[id]
    if v == nil then v = API.GetMarketInfo(id) or false; info[id] = v end
    return v or nil
  end
  local vendorDb = (MidasDB and MidasDB.vendor) or {}
  local matsCost
  local function unit(id, depth)
    local key = id * 4 + depth
    if memo[key] ~= nil then return memo[key] or nil, memoSrc[key] end
    memo[key] = false
    local best, src
    local m = mi(id)
    if m and m.current and (m.avgQty or 0) > 0 then best, src = m.current, "AH" end
    local v = NS.CRAFT.vend[id] or vendorDb[id]
    if v and v > 0 and (not best or v < best) then best, src = v, "vendor" end
    if depth < 2 then
      for _, r in ipairs(recipesFor(id) or {}) do
        if not isCD(r[1], r[4]) then
          local c = matsCost(r[8], depth + 1)
          if c then
            local u = c / ((r[2] + r[3]) / 2)
            if not best or u < best then best, src = u, "craft" end
          end
        end
      end
    end
    memo[key] = best or false; memoSrc[key] = src
    return best, src
  end
  matsCost = function(reagents, depth)
    local total = 0
    for _, g in ipairs(reagents) do
      local u = unit(g[1], depth)
      if not u then return nil end
      total = total + u * g[2]
    end
    return total
  end

  local ranks = NS.CraftRanks()
  local known = NS.KnownProducts()
  local bestBy = {}
  for _, r in ipairs(NS.CRAFT.rec) do
    local prof = NS.CRAFT_PROFS[r[4]]
    if prof and (scope ~= "mine" or ranks[prof]) then
      local m = mi(r[1])
      if m and m.current then
        local cost = matsCost(r[8], 0)
        if cost then
          local yield = (r[2] + r[3]) / 2
          local net = m.current * yield * 0.95
          local profit = net - cost
          if profit > 0 then
            local liq = math.min(1, (m.avgQty or 0) / 10)
            local conf = math.min(1, (m.days or 1) / 7)
            local row = { id = r[1], prof = prof, yellow = r[5], cost = cost, net = net, profit = profit,
              roi = cost > 0 and profit / cost or 0, yield = yield, reagents = r[8], cd = isCD(r[1], r[4]),
              known = known[r[1]], score = profit * (0.25 + 0.75 * liq) * (0.5 + 0.5 * conf), avgQty = m.avgQty }
            local cur = bestBy[r[1]]
            if not cur or row.cost < cur.cost then bestBy[r[1]] = row end
          end
        end
      end
    end
  end
  local rows = {}
  for _, row in pairs(bestBy) do
    local name, _, quality = GetItemInfo(row.id)
    row.name = name or ("item:" .. row.id); row.quality = quality
    rows[#rows + 1] = row
  end
  table.sort(rows, function(a, b) return a.score > b.score end)
  NS.unitPrice = unit
  return rows
end

-- enchant names for the desktop dashboard (it can't look up spells)
function NS.CacheEnchNames()
  if not (NS.db and NS.CRAFT and NS.CRAFT.ench) then return end
  NS.db.ench = NS.db.ench or {}
  for _, sp in ipairs(NS.CRAFT.ench) do
    if not NS.db.ench[sp] then
      local name = (C_Spell and C_Spell.GetSpellName and C_Spell.GetSpellName(sp)) or (GetSpellInfo and (GetSpellInfo(sp)))
      if name then NS.db.ench[sp] = name end
    end
  end
end
