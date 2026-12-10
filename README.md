# Midas Terminal

A trading-platform-style market dashboard and an in-game farm advisor for the [Midas](https://www.curseforge.com/wow/addons/midas) auction house addon (WoW Forever / Classic Era).

## What's in here

| Part | What it does |
|---|---|
| **MidasFarm** (`addon/MidasFarm`) | In-game addon. Reads your Midas scans through `MidasAPI`, scores every farmable item by price, trend and supply, and tells you what to farm today. It only shows the sources your professions can gather (Herbalism, Mining, Skinning, Fishing), and mob drops are always on. Type `/farm`. |
| **Midas Terminal** (`dashboard`) | A trading terminal for the AH. It has sector indices (cloth, herbs, ore, leather, elementals, fish) and a watchlist with sparklines. Charts come as candlesticks or a line, with MA 7, MA 20, a fair-price line, an item-vs-item compare and volume. You also get a Level 2 order book with a depth chart, a trade ticket (cost, 5% or 15% cut, profit, break-even) and Positions with P&L. The bottom tabs cover a flip finder, price alerts, farm picks, a screener, a heatmap and account history. Every item gets a ticker symbol, such as RUNE for Runecloth. The **Markets** page shows index cards, market breadth, sector performance, top movers and an unusual-activity feed. The **Summary** panel is a stock-style quote page: performance (1D, 5D, 1M, 3M), price ranges, ask × size, vendor floor, volume, average volume, listed value (market cap), units cleared in 24h, days of supply, volatility, beta, ATR, RSI, MACD, Bollinger, a technical rating and item details. |
| **Auto-tracking** (`installer/collector.ps1`) | Optional. Every hour it pulls your faction's auction house from Blizzard's official Game Data API, so you get hourly prices, daily candles and a fresh order book without scanning in game. |

## Install (Windows)

1. Download this repo (**Code → Download ZIP**) and unzip it.
2. Double-click **`Install.bat`**.
   - It finds your `World of Warcraft\_forever_` folder (or asks for it).
   - It copies the MidasFarm addon to `Interface\AddOns`.
   - It installs the dashboard to `%LOCALAPPDATA%\MidasTerminal` and adds a **Midas Terminal** shortcut to your desktop and Start menu.
3. Open **Midas Terminal** from the shortcut. It loads your newest `Midas.lua` scan and opens as its own app window in Edge, or Chrome if you don't have Edge.

To uninstall, run `Uninstall.bat`. That removes the dashboard and shortcuts. Delete `Interface\AddOns\MidasFarm` yourself if you also want the addon gone.

## Hourly auto-tracking (no in-game scans)

**Step-by-step setup guide: [docs/API-SETUP.md](docs/API-SETUP.md).** Each person uses their own free Battle.net developer key, which takes about 5 minutes. Never share your Client Secret.

WoW Forever auction data is available from Blizzard's official API: namespace `dynamic-forever-us`, `/data/wow/ruleset/{id}/auctions/{house}`. The installer offers to set this up, and you can also run **Midas Terminal - API setup** from the Start menu later.

1. Create a free client at https://develop.battle.net/access/clients. Any name works, and you can use `http://localhost` for the URLs.
2. Paste the Client ID and Secret when asked. The secret is encrypted for your Windows user with DPAPI.
3. A scheduled task named *Midas Terminal Collector* runs every hour. History is stored in `%LOCALAPPDATA%\MidasTerminal\data`: 72 hours of hourly snapshots and 120 days of daily candles.

The defaults are ruleset 1 (PvP) and house 113 (Horde). Community mapping for other houses: Alliance 110, Horde 113, Blackwater 116 on PvP; 111/114/117 on Normal. To change it, edit `houses` in `%LOCALAPPDATA%\MidasTerminal\config.json`. Running `collector.ps1 -Test` prints a few live prices, so you can check them against the in-game AH.

## Price alerts

- Dashboard: select an item, click **Alert**, and set "drops below" or "rises above". Alerts show in a banner and as a desktop notification when new data arrives.
- In game: `/farm alert [shift-click item] below 5` (price in gold), `/farm alerts` to list them, `/farm alert clear <id|all>` to remove them. Alerts are checked after every Midas scan and at login.

## Daily use

- In game, scan at the AH with Midas, then type `/farm`. You also get a top-3 report at login (`/farm login` turns it on or off).
- WoW only saves scan data when you log out or `/reload`. While the dashboard window is open, it picks up new data within about 30 seconds of that.
- You can also drag any `Midas.lua` and `MidasFarm.lua` onto the dashboard.
- The terminal opens on **BRIEF**, the daily brief: top stories, sector indices, what to farm in each sector today, the best crafts, flips and disenchants, and this week's calendar.

## How picks are scored

Each item gets these numbers, based on the last 14 days of scans:

- **Trend/day**: the least-squares slope of log price.
- **Supply**: units listed now, compared with the average of your earlier scans.
- **vs fair**: the current price compared with the median price.
- **Score** (Best value) = price × trend boost × scarcity boost × fair-price boost × confidence (more days of data means more confidence).
- **Hottest trend** sorts by momentum and falling supply, ignoring price level.

Trends need data. With only a few days of scans, the numbers are rough, and they get better the more often you scan.

## Crafting

**Craft today** (dashboard) and `/farm craft` (in game) rank the most profitable crafts for your professions. Mats are priced at the cheapest of the AH, a vendor, or crafting them yourself, and daily-cooldown crafts are flagged. It also has a **Disenchant finder** and **Enchant costs**. Open each profession window once so Midas learns which recipes your characters know.

## Keys and commands

It works like a Bloomberg terminal. Every screen is a function: start typing anywhere, then press Enter (= `<GO>`).

- `BRIEF` `TOP` `MKTS` `WEI` `MOST` `MOV` `FARM` `ECO` `MON`: market screens (brief, news, overview, sector indices, most active, movers, what to farm, calendar, watchlist monitor).
- `RUNE DES` `GP` `GIP` `HP` `BOOK` `TKT` `TS` `N` `G`: item functions (description, daily and hourly graph, historical prices, order book, ticket, sales tape, news, chart workspace). On an item screen, a function on its own applies to that item.
- `PORT` `FLIP` `CRFT` `DE` `ENCH` `RSTK` `SCRN` `ALRT` `REP` `ACCT` `IMAP` `LOGS`: trading screens, full size.
- Yellow sector keys `HERB` `ORE` `LEATH` `CLOTH` `ELEM` `FISH` `DROPS` `MIDAS` (or `F2`-`F9`): the sector index and every item in it.
- Type a line number (the amber `1)`, `2)` ...) and press Enter to open that line. `Backspace` or `MENU` goes back, `PgUp`/`PgDn` pages, `Esc` cancels, `F1` is help.
- `HL` lists every function. `UPD` shows your version, what's new and the download. **96) Export** saves the table on screen as a CSV file.
- Commands: `ALERT RUNE < 5`, `ALERT FLIP 20`, `EVENT Phase 3`, `WL Flips`, `THEME`, `UNIV`.

When a new version is released, an **UPDATE** tag appears in the top bar, the tray icon shows a notice, and the brief says so. After you install it, an open terminal reloads into the new version by itself.

## Errors and bug reports

- The dashboard's **Logs** tab lists every error from the collector, launcher, installer and dashboard, each with a **How to fix** hint. A red **⚠ errors** pill in the top bar takes you there.
- **Report to developer** opens a pre-filled GitHub issue with the recent log. You review it and click Submit (needs a GitHub account). Usernames in file paths are masked, and your API secret is never logged.
- Raw logs: `%LOCALAPPDATA%\MidasTerminal\errors.log` and `collector.log`.

See [CHANGELOG.md](CHANGELOG.md) for every fix and update.

## Item names

`dashboard/items.js` holds names, quality, type, vendor price and item level for Classic item IDs. It comes from [wow-classic-items](https://github.com/nexus-devs/wow-classic-items) (MIT, see `dashboard/ITEMS_LICENSE.md`). Items added in WoW Forever (IDs above 200,000) get their names two ways: the collector looks them up through the Battle.net API, and MidasFarm saves names in game as you play. Until then they show as `Item 12345`.

## Development

`tools/catalog.py` is the source of truth for the list of farmable items. After you edit it, run `python tools/build.py` to regenerate `addon/MidasFarm/Catalog.lua` and `dashboard/catalog.js`.
