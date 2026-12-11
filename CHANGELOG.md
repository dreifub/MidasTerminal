# Changelog

All notable changes to Midas Terminal and the MidasFarm addon. Newest first.
Each release on GitHub uses its section from this file as its release notes.

## v2.1.1 - 2026-12-11

Two fixes found by running v2.1.0 on a real install.

### The workspace bar could not switch back to TRADER
On the CLASSIC workspace there is no stored layout - CLASSIC is the absence of one - so the lookup for "the current layout" returned nothing. The click handler asked that lookup for its panels before it read which button had been pressed, so clicking **1 TRADER** threw and did nothing, and every click added a `Script error.` to the Logs tab. Anyone whose terminal was sitting on CLASSIC was stuck there.

- The lookup now always returns a usable layout, so nothing downstream can be handed an empty one.
- The workspace buttons are handled before any panel is looked up.
- A control that fails now says so on screen and writes a real message to the log instead of a bare `Script error.`
- A workstation that fails to start no longer *saves* the fallback to CLASSIC, so the next launch tries again instead of being stuck for good.

### status.js was still written in place
`Update-MTStatus` wrote `status.js` straight over the destination. The dashboard re-reads that file every 60 seconds, so it could catch it half-written - the remaining source of `Script error.` after v2.1.0. It now goes through the same atomic swap as every other file the dashboard reads. Measured under a continuous reader: 18,866 partial reads before, 0 after.

## v2.1.0 - 2026-12-11

A stability and data-integrity release. It fixes the `Script error.` rows that appeared on the Logs tab after v2.0.0 and, behind them, three ways the terminal could be given incomplete data. Nothing in your saved data, settings or workflow changes.

### Files are now swapped in, never written over
Every file the dashboard reads on a timer - `data.js` (about 17 MB, rewritten each time WoW saves), `api_data.js`, `item_names.js`, `update.js` and the 64 history files - is now built beside the real file and swapped in with one atomic operation. A reader always sees the whole old file or the whole new one.

Before this, the tray app wrote `data.js` straight over the top, so the dashboard's 30-second refresh could catch it half-written. In a direct test of the two methods, writing in place produced **557 partial reads out of 6,418**; the new method produced **0 out of 5,990**, and never left the file missing either.

### A failed refresh can no longer replace good data
New scan data is now parsed into a candidate copy and only swapped in once it is whole and holds items. If a refresh brings back a damaged or empty file, the terminal keeps the data it already has, says so on the Logs tab, and picks up the next refresh normally.

The tray app also no longer blanks `data.js` when it cannot find your WoW scan files (folder moved, drive offline, WoW mid-update). It keeps the market data already on disk and records why.

### History files recover on their own
A history file that could not be read used to be abandoned for the rest of the session, so some items quietly showed less history than they had. Now it retries up to six times over about half a minute, recovers without reloading the page, and updates the chart when it arrives. Repeat requests for the same file are merged, and a file that is genuinely missing stops after six tries instead of retrying forever.

### Clearer diagnostics
On a local page the browser hides the real error and reports only `Script error.`. Those entries now carry a plain-English explanation, and a retried history file is logged by name.

### Unchanged
Every command, panel, workspace, chart, watchlist, alert, import, export, setting and keyboard shortcut behaves as in v2.0.0. The CLASSIC workspace, the collector's responsibilities, the installer and the MidasFarm addon are untouched. Upgrading keeps all of your saved data.

### Tested
55 workstation tests, 65 function-access tests, 14 new data-integrity tests, 20 collector tests, and the v1.7.4 regression suites in CLASSIC mode - all passing, against the real 7,498-item dataset. Windows installation and in-game behaviour remain untested here; see the release notes.

## v2.0.0 - 2026-12-10

The terminal becomes a workstation: seven linked panels on one screen, driven from the command line. The old single screen is still here, unchanged, as the CLASSIC workspace.

### New - TRADER workstation (opens by default)
- **Seven numbered panels:** Market (sector indices, breadth), Market grid, Item detail, Watchlist, Alerts, Activity, and Time & sales. The focused panel has a gold outline; Ctrl+1-7 or Tab moves between them.
- **Market grid with every priced item** (about 7,500 on Forever US PvP Horde). Only the rows on screen are drawn, so it scrolls smoothly. Sort by any column (Shift+click adds a second sort), filter by name, sector, signal, minimum price or UNIV, choose and resize columns, and Export every matching row to CSV. Arrow keys, Page Up/Down, Home/End and line numbers work as before.
- **Linked panels.** Panels in the same link group (A, B or C) follow each other's selected item; an unlinked panel never changes on its own. Click the letter in a panel's header, or type `LINK 3 B` / `LINK 3 OFF`.
- **Every existing function works in a panel.** Type FLIP, BRIEF, PORT, SCRN, RUNE HP and so on: it opens in the focused panel, exactly as before, and the ✕ in its header goes back. `RUNE`, `RUNE GP`, `RUNE GIP` and `RUNE BOOK` load the linked detail panel.
- **Maximize and resize.** Ctrl+Enter (or `PNL MAX 3`) fills the workspace with the focused panel, the same as the old full screen; Esc restores it. Drag the dividers, or use Ctrl+Shift+arrows.
- **Workspaces.** `WS SAVE name`, `WS name`, `WS DEL name`, `WS RESET`. Alt+1-9 switches. Layout, links, columns and filters are kept between sessions.
- **Honest data labels.** The API badge says LIVE only when the Blizzard snapshot is under 70 minutes old and the collector ran in the last 20 minutes; otherwise RECENT, CACHED or STALE. In-game scans are never shown as live. Activity tags every row: COLL (collector), GEN (headline generated from prices), IMPT (import), ERR, ALERT. Time & sales is marked ESTIMATED.
- **New commands:** `SEARCH text`, `COLS`, `WATCHLIST`, `ACTIVITY`, `MARKET`, `HISTORY item`, `PNL`, `LINK`, `WS`. Up/Down in the command line recalls earlier commands. F1 lists the workstation keys at the top of the help.

### Unchanged
- **CLASSIC workspace:** `WS CLASSIC` or Alt+0 brings back the v1.7.4 screen exactly as it was; `WS TRADER` or Alt+1 returns.
- Your watchlists, alerts, theme, chart settings, imports and all saved settings are untouched. The workstation keeps its own settings (mt.ws, mt.cmdh, mt.wsalog).
- The collector, tray app, installer, MidasFarm addon and data files are unchanged. THEME still switches amber / dark.

### Known limits
- Only one classic function can be on screen at a time; running another moves it to the panel you are in.
- Classic screens are cramped in the small bottom panels: maximize them with Ctrl+Enter.
- The detail panel's chart has no crosshair, compare or RSI/MACD; the full classic chart (DES) still has them.
- Below 1400 px wide, panels 1 and 4-7 share the bottom row as tabs.

## v1.7.4 - 2026-12-10

Repairs approved from the December 10 audit. Nothing else changed.

### Fixed - terminal
- **Lag when switching screens (H1).** Numbering the lines re-laid out the whole page once per row. On real market data the screener took about 16-18 seconds to open and Flip about 1.6 seconds; both now open in under 0.4 seconds.
- **Double scrollbars (H2).** The daily brief and Top news fit the window and only their panels scroll. Farm, Calendar, Updates and the other list pages scroll as one page. Long item names now end in "..." instead of making a panel scroll sideways. On a 1280x720 screen the brief's indicators fit one row, so its panels keep a usable height.
- **Sparklines (M2)** are measured first and then drawn in one pass. They look the same.

### Fixed - history protection
- **An unreadable history file is never erased (C2).** Before, if one of the 64 history files (hist/bNN.js) couldn't be read, the collector started it over empty and wrote it back. That permanently deleted up to 400 days of daily and 3 years of weekly prices for its items. Now:
  - the file is left untouched and backed up once as `bNN.bad-<date>.js`
  - that file is skipped for the day; the days waiting to move into it stay in the recent data, and its hourly rows are saved to `bNN.held-<date>.json`
  - the error shows on the Logs tab with what it means; all other history files are updated as normal
  - once the file can be read again, it catches up by itself

### Fixed - MidasFarm addon (1.2.2)
- **Bad price days (H4).** Days with a price of 0, a missing price or an invalid number no longer go into the trend maths. Before, a missing price caused a Lua error and a 0 price could break the sort.
- **One list build at a time (M3).** Clicking Refresh in All items mode, or a scan finishing while the list builds, now cancels the older build. An older build can no longer overwrite newer results. The login report is unaffected.
- **Live prices use the exact character (M5).** A character named "Ele" no longer picks up "Electamage"'s live prices.
- **"Showing 60 of N" (M6).** The /farm window shows 60 rows; its status line now says so when there are more.

### Not changed in this release
- C1 (WoW Forever function names in the addon) is still unverified and untouched until the in-game check is done.
- Weekday patterns (M1), repeated alerts (M4), the news ticker (H3, already fixed in v1.7.1), L1-L5 and O1-O2 are unchanged.

## v1.7.3 - 2026-12-10

### Changed
- **Update notices come faster.** The terminal and the tray app now check GitHub for a new version every hour (was every 6 hours). When one is out you get the **▲ UPDATE** tag in the top bar, a tray notice, and a line in the daily brief. Click the tag (or type `UPD`) for what's new and the download.

## v1.7.2 - 2026-12-10

### Changed
- **Panels scroll inside themselves.** The daily brief now fills the window, and Top stories, What to farm and Make gold today each scroll on their own, with much more in them: up to 80 headlines, 8 picks per sector, 40 crafts, 40 flips and 25 disenchants. Column headers stay at the top while you scroll.
- The same goes for every panel that holds a lot: Markets (gainers, losers, most active and supply squeeze now list 60 each, unusual activity up to 120), Top news (up to 300 headlines), Farm, Calendar and the rest. No panel is taller than the window.

## v1.7.1 - 2026-12-10

### Fixed
- **News ticker** at the bottom now scrolls on every PC. It is moved by the terminal itself instead of a browser animation, keeps its place when headlines update, and pauses while the mouse is over it.
- **Headlines make sense.** A move is measured against the item's typical price over the past week, not yesterday's single lowest listing, so one 1c listing no longer makes a "+26,643%" headline. Moves past 8x either way are treated as mispricings and skipped, cheap items under 5 silver are left out, and bigger markets rank higher.
- **Closing the window (X) now sends Midas Terminal to the system tray** instead of reopening it. It keeps tracking in the background. Click the Midas tray icon to open it again; right-click > Exit quits.

## v1.7.0 - 2026-12-09

### New - the terminal now works like a Bloomberg terminal
- **Functions and the command line.** Every screen is a function with a short code. Start typing anywhere and it goes into the command line; Enter is `<GO>`. Use `TICKER FUNCTION` (`RUNE GP`, `RUNE HP`) or just a function (`FARM`, `FLIP`). The command line suggests functions and items as you type, and `HL` lists them all. On an item screen, a function on its own (`N`, `TS`, `HP`) applies to that item.
- **BRIEF, the daily brief, opens first.** It shows the top stories, every sector index with 1-day, 5-day and 1-month change, market breadth, gold traded in the last 24 hours, **what to farm today in each sector** (herbs, ore and gems, leather, cloth, elementals, fish, mob drops) with each sector's best weekday to sell, the best crafts, flips and disenchants right now, your portfolio and undercut auctions, and this week's calendar.
- **New screens:** `TOP` (all news, filter by sector), `N` (news for an item), `WEI` (sector index monitor), `MOST` (most active by gold traded), `MOV` (gainers and losers by sector), `FARM` (top 10 to farm in each sector, with where to farm), `ECO` (calendar: weekly reset, your events, which sectors usually sell high or low each weekday), `MON` (watchlist monitor), `HP` (daily historical prices table), and a page for each sector.
- **Yellow sector keys** `HERB` `ORE` `LEATH` `CLOTH` `ELEM` `FISH` `DROPS` `MIDAS`, also on `F2` to `F9`.
- **Numbered lines.** Rows you can open have an amber number; type the number and press Enter.
- **Function header** on every screen with the function code and item, plus **95) Back**, **96) Export** (CSV of the table on screen), **97) Functions** and **98) Help**. `Backspace` or `MENU` goes back, `PgUp`/`PgDn` pages through a screen.
- **Trading screens open full size** (`PORT`, `FLIP`, `CRFT`, `DE`, `SCRN`, `ALRT`, `REP` ...). The ⤢ button switches between full size and the quote view.
- **Scrolling news ticker** along the bottom; click a headline to open the item.
- **Bloomberg amber-on-black is the default look**, with green GO / MENU / HELP keys and red action buttons. `THEME` switches back to the dark theme.

### New - update notices
- When a new version is released on GitHub, an **UPDATE** tag appears in the top bar, the daily brief says so, and the tray icon shows a notice once. `UPD` shows your version, the latest version, its release notes and a download button. It checks every 6 hours and needs no account.
- After you install an update, an open terminal reloads into the new version by itself, then shows a **NEW** tag until you've seen what's new.

### Fixed
- Sector indices no longer jump wildly when one item has a mispriced listing (for example 1c one day and 30g the next). Each item's daily move now counts at most about 2x either way.

## v1.6.0 - 2026-12-09

### New - Umbral Market as backup data (your own key stays the main source)
- **90-day backfill.** Once a day, the collector fetches Umbral Market's daily history for your auction house (lowest price, market value, quantity) and fills in only the days you have no data for, up to 90 days back. A new install (like a friend's) starts with real charts and trends right away. Your own collected days are never overwritten.
- **Fallback when Blizzard fails.** If the Blizzard pull comes back incomplete (e.g. a 502 on commodities) or fails completely, the missing items for that hour come from Umbral's latest scan of your house, with Umbral's market value. The pull still counts as incomplete and retries in 5 minutes for the real data.
- Everyone keeps using **their own Battle.net key**; Umbral needs no key or account.
- **Attribution** as Umbral's terms require: "Data by Umbral Market" next to the feed status, an **Umbral** link on each item's quote, **Open on Umbral Market** in the right-click menu, and an Umbral status line on the Logs tab (days backfilled, items filled).
- Turn it off with `"umbral": false` in `config.json`.
- Tested against mock Umbral responses in its documented format: first-run backfill, no second backfill the same day, commodities failing, Blizzard fully down, and Umbral down too (falls back to the old partial behaviour).

## v1.5.1 - 2026-12-09

### Changed - importing a friend's data no longer replaces yours
- **Load file / drag and drop now imports market history only.** From a friend's `Midas.lua` it takes the price history, intraday scans and item names; from `Auctionator.lua` its price history. It **never** takes their characters, gold, bags, bank, mail, auctions, trades or net worth, so your Positions, Account values and Report stay yours.
- **Imports are saved** (in the terminal's browser storage) and merged in every time the terminal opens, even after closing the window or restarting the PC, until you remove them.
- **Your own data always wins.** Imports only fill in days and items you don't have.
- **Logs tab > Imported market data** lists each import (file, source, realm, items, date range) with a **Remove** button.
- Tested: importing a full `Midas.lua` + `Auctionator.lua` into a fresh install went from 7,130 to 37,240 item-days of history with none of the sender's characters or trades, survived a reload, and Remove took it back out.

## v1.5.0 - 2026-12-09

### New
- **Auctionator data.** The terminal now reads Auctionator's price history: the daily lowest and highest price and the most listed, for every item you've scanned with it. Auctionator saves this in a binary format (CBOR) inside `Auctionator.lua`, and the terminal decodes it itself.
  - **Automatic:** the desktop launcher picks up `Auctionator.lua` from the same SavedVariables folder as `Midas.lua` and refreshes it whenever WoW saves (logout or `/reload`).
  - **Load file / drag and drop:** `Auctionator.lua` can be loaded like `Midas.lua`, on its own or together with it. Someone who only uses Auctionator, or a friend you send your file to, gets full charts and history.
  - Auctionator's data only fills **days nothing else covers**: your Midas scans and the hourly Blizzard feed are more detailed and always win. Gear with random suffixes is merged per item.
  - Note: Midas already imports up to 21 days of Auctionator history by itself, so if you use both addons this mostly adds the odd extra day.

## v1.4.1 - 2026-12-06

### Changed
- **Closing the window no longer quits.** Midas Terminal now lives in the system tray. Clicking **X** sends it to the taskbar (it comes back minimized), and the first time you'll get a tip saying it's still running. **To quit, right-click the Midas icon in the system tray and choose Exit.** That also closes the window.
- Tray icon menu: **Open Midas Terminal** (or double-click the icon), **Update market data now** (asks Blizzard for a new snapshot right away), **Exit**.
- Opening Midas Terminal from the desktop icon while it's already running brings the existing window to the front instead of opening a second one.
- It keeps watching for new Midas scans the whole time it's running (before, it stopped after 8 hours or when the window closed).
- Install and Uninstall stop a running Midas Terminal first, so an update takes effect right away and uninstalling removes the tray icon.

## v1.4.0 - 2026-12-06

### New
- **Profit alerts.** Get alerted when any **flip**, any **disenchant**, any **craft you know**, or one specific craft makes at least X gold (optional minimum ROI). Set them in the Alerts tab or type `ALERT FLIP 20`, `ALERT DE 10`, `ALERT CRAFT 15`, `ALERT CRAFT MOON 15 30%`. Hits show in the alert bar with the best match and how many more there are, with a short chime when a new one fires.
- **Undercut watch with relist prices.** Positions > *Your auctions* now has a **Relist at** column: 1c under the cheapest competitor, never below the vendor price, and **Wait** (don't chase) when the undercutter is more than 20% under fair value. The alert bar shows how many of your auctions are undercut.
- **Restock list** (Craft today > Restock, or `RESTOCK`). For profitable recipes your characters know: how many to craft to cover 1, 2, 3 or 7 days of sales, minus what you already hold (bags, bank, mail, auctions), plus a **shopping list** of mats with the cost from walking the current order book.
- **Undervalued screener** preset: items 15%+ below their 30-day average market value, with 7+ days of data and at least one sale a day.
- **Trading report** (new **Report** tab, or `REPORT`). Built from your Midas trade log for the last 7 days, previous 7 days, 30 days or all time: sales, AH fees, net, cost of goods, **realized profit** and margin (with the change vs. the week before), spending at the AH and vendors, listings that came back unsold, profit **by item** and **by category**, and your 5 best and worst sales. Items you never bought count as farmed (cost 0).
- **Chart events.** Mark a date (`EVENT Phase 3`, `EVENT 2026-12-01 Server reset`, or the Alerts tab) and it's drawn as a line on every chart. The Summary panel shows the average price the 7 days before vs. after each event.
- **Keyboard row navigation.** Click any table row, then use the arrow keys, Page Up/Down and Home/End to move (the quote follows), **Enter** opens the item, **Esc** leaves the table. The cursor stays on the same item when new data arrives.
- **Right-click menu** on any row or ticker: open in Trade, chart in the active panel, add/remove from watchlist, set a price alert, craft profit alert, time & sales, Wowhead, copy name. Works with the arrow keys and Enter too.

### Fixed
- Trade-log sales that Midas saved without an item ID showed as `#undefined`. They're now matched to the item by name.

## v1.3.1 - 2026-12-06

### Fixed (audit)
- **Chart overlapped the bottom panel** on smaller or laptop-height windows (dates and volume bars drawn over the tabs). The chart now shrinks to fit, and the bottom panel gives up a little height on short screens.
- **One spike flattened the whole chart.** The price axis now scales to where the item normally trades (5th-95th percentile of closes, plus a margin). Spike days are clipped to the edge and marked *spikes clipped to fit*.
- **The last-price tag covered an axis label.** Labels next to the tag are now hidden.
- **Feed timer could show "next ~800m"** if the PC clock was slightly off. It's now capped at 60 minutes.
- **Most active** ranked items by listed value, so one overpriced listing (e.g. a 423g axe) could top it. With sales data, it now ranks by **gold actually traded in the last 24 h** (Markets card and the *Most active* screener).
- **Outdated text:** the Time & sales note still said expired listings count as sales, the 502/429 error hints said "retry next hour" (it retries within 5 minutes), and the setup guide said the collector "catches up" after sleep (missed hours can't be recovered).

## v1.3.0 - 2026-12-06

### Proper long-term market tracking (no database, plain files)
- **Real sales tracking.** Every AH listing has an ID. The collector now remembers them between hourly snapshots: a listing that disappears while it still had time left (or a stack that shrinks) is counted as sold, and one that disappears in its last 30 minutes is treated as expired and ignored. This replaces the old guess based on the order book. It feeds **Est. sold 24h**, **VWAP**, the **Time & sales** tape and the volume bars. Cancelled listings still look like sales, so it's an estimate, but a much better one.
- **Market value (cheapest 15%)**: the average price to buy the cheapest 15% of what's listed, shown in the Summary panel and stored with every hourly point and daily candle. Unlike the lowest price, one troll listing can't move it.
- **Best time to buy and sell.** For trade goods, reagents and consumables, the collector builds a weekday x hour profile of price (vs. the item's own recent average) and sales. The Summary panel shows the cheapest and priciest hour and weekday, the hour it sells most, and a 24-hour price bar chart. It starts showing after about a day of data.
- **Long-term history that stays small.** Tiered like a real market-data feed:
  - trade goods, reagents and consumables (anything stackable): hourly for 14 days, daily for 400 days, then weekly (3 years)
  - one-off gear: hourly for 24 hours, daily for 14 days, then weekly (1 year)
  Older history lives in 64 small files the dashboard loads **only when you open an item**, so startup stays fast no matter how long you've been collecting. Tested with a simulated 47 days of snapshots on a real-size AH (259,000 auctions, 7,100 items): about **25 MB after two months** and about **50-55 MB after a year**, and the dashboard's startup file stays around **5-6 MB** (it was heading for 50 MB).
- **Coverage monitor** on the Logs tab: hourly snapshots captured in the last 24 h, 7 days and 30 days, and a list of missed hours. Blizzard keeps no history, so a missed hour is gone for good.
- **Storage cap**: `"maxStorageMB"` in `config.json` (default 100). Over the cap, hourly detail is trimmed from 14 to 7 days. Current size is on the Logs tab.
- **Fixed:** the collector could drop a saved list that held exactly one entry (PowerShell unwrapping it), which could lose the first entry of the sales tape.
- Existing data carries over automatically: on the first run, candles older than 35 days and past hourly points move into the new history files.

## v1.2.3 - 2026-12-06

### Fixed - table sorting
- **Every column in every table now sorts.** Many headers (Cost, Profit, ROI, Units, Mkt value, Score, Last, Trend and more on the Flips, Craft, Disenchant, Screener and Positions tables) did nothing or sorted only one way. All tables now use one sorter: click a header to sort, click again to flip high/low. Numbers start high-to-low, names A-Z, and blanks (`-`, `n/a`) always go to the bottom.
- **Sorts no longer reset** when new market data arrives or you switch tabs. Each table remembers its sort.
- **Whole lists are sorted**, not just the top 150-250 rows the old default order kept.

### New
- **Multi-column sort:** Shift+click more headers to sort by them next, e.g. **ROI, then Cost**. Headers show the order (`ROI ▼1`, `Cost ▼2`). Shift+click a sorted header again to flip it.

## v1.2.2 - 2026-12-06

### Fixed - missing names
- **Enchant names.** The Enchant costs list showed `Enchant #7418`-style IDs for every enchant. The old lookup used Formula items, which only cover recipes that make items, and most enchants are trainer-taught anyway. The terminal now ships the names of all **132 classic enchants** (e.g. *Enchant Bracer - Minor Health*).
- **WoW Forever-only enchants (51).** Blizzard's API has no spell lookup for Classic-era games, so these names come from the game itself: MidasFarm reads them when you log in, and the terminal picks them up after you log out or `/reload`. Until then they're labelled *WoW Forever enchant (skill N)* instead of a bare number.
- **Item names.** The collector only looked up item IDs 25000 and higher on the AH, so older items the bundled list doesn't have, and crafting reagents that weren't listed, stayed as `Item 12345`. It now looks up **every item the bundled list doesn't name**: everything on the AH plus every crafted item, reagent and recipe (up to 1000 per run, so everything is filled in within a few hourly runs). Items Blizzard doesn't know are retried after 3 days.
- **MidasFarm** now also caches names for crafted items and reagents from the game client, which covers WoW Forever items Blizzard's API is missing.

## v1.2.1 - 2026-12-06

### Fixed
- **Blizzard server hiccups** (`(502) Bad Gateway` on the commodities endpoint, seen on the first live run). The collector now **retries** server errors and timeouts up to 3 times (after 5 s and 20 s).
- **Incomplete pulls are handled safely.** If an endpoint still fails, the collector saves what came back but **keeps the previous order book**, **skips the sales estimate** (so missing commodities aren't counted as "sold"), and doesn't mark the snapshot as done, so it pulls again 5 minutes later. The Logs tab shows `PARTIAL - retrying in 5 minutes`.
- **Test output** names the items it checks (Runecloth, Silk Cloth, Black Lotus, Arcane Crystal) and says plainly when they're missing because the commodities endpoint failed.

### Changed
- **Screen menu moved to the top.** The 1-0 screen keys (Markets, Trade, Charts, Positions, Flips, Craft, Screener, Tape, Alerts, Logs) are now a slim menu bar under the title bar instead of a bar along the bottom, so nothing covers the data. The active screen is underlined in gold; keys 1-9 and 0 still work.

## v1.2.0 - 2026-12-06

### Live market data
- **Near-live feed.** The collector now checks **every 5 minutes**, but makes no network calls at all until a new Blizzard snapshot is due (Blizzard publishes about hourly). Then it sends a conditional "changed since?" request and only downloads when the snapshot actually changed. New prices reach the terminal within about 5 minutes of Blizzard publishing them, instead of up to an hour later. Downloads are compressed.
- **Countdown** in the top bar: `LIVE · AH snapshot 6m ago · next ~54m`. It turns `DELAYED` if the feed is behind.
- **Estimated sales (time & sales).** Each new snapshot's order book is compared with the previous one. Units that disappeared at or below the lowest ask count as sales, which gives a real **sold volume** for the first time:
  - a new **Time & sales** tab with an estimated sales feed, 24h traded value, and most traded items with VWAP
  - **Est. sold 24h** and **VWAP** in the Summary panel
  - chart volume bars show **estimated units sold** instead of units listed once the data exists
  - a **Selling fast** screener preset
  - These are estimates: cancelled and expired listings look the same as sales.
- **Prices flash** green or red when new data changes them.
- **In game:** the `/farm` window uses live prices Midas records while you browse the AH when they're newer than the last full scan, marked with a green `*`.

### Trading-terminal workflow
- **Number keys 1-0** with a Bloomberg-style function-key bar: `1` Markets, `2` Trade, `3` Charts, `4` Positions, `5` Flip, `6` Craft, `7` Screener, `8` Time & sales, `9` Alerts, `0` Logs.
- **Command line** (`/`): type a ticker and press Enter, or `RUNE DES` / `BOOK` / `TKT` / `TS`, `ALERT RUNE < 5`, `WL Flips`, `MKTS`, `FLIP`, `CRAFT`, `HELP`, `THEME`, `UNIV`. `?` shows all keys and commands.
- **Charts workspace (`3`):** a 2×2 grid of linked charts. Click a panel, then pick an item and it loads there. Each panel has its own timeframe.
- **Universe filter (UNIV):** minimum price, units listed and days of data. Movers, breadth, the unusual-activity feed and screens only count items that pass, so a 2-copper item jumping 500% no longer fills the gainers list.
- **One-scan spikes** are smoothed out of the daily candles.
- **Every table sorts.** Click any column header, and click again to reverse.
- **Multiple named watchlists** (`+` to create, `WL name` to switch) with a 30-day range bar on each row. Your Midas watch list is available as its own list.
- **Screener presets:** Gainers, Losers, Oversold (RSI < 30), Overbought (RSI > 70), Below fair + supply falling, New tracked high, Selling fast, Near vendor floor.
- **Order book walls:** large listings that act as a price ceiling are marked `WALL` in Level 2.
- **Positions:** a summary bar with market value, day P&L, unrealized P&L and **realized P&L** from your logged AH sales. A **Your auctions** table shows each listing against the current best ask, with **Undercut by X** warnings.
- **Bloomberg theme:** amber on black with a monospace font. Switch with `THEME`.

## v1.1.0 - 2026-12-05

### Added - crafting professions (Alchemy, Blacksmithing, Leatherworking, Tailoring, Engineering, Cooking, First Aid, Mining/smelting, Enchanting)
- **Craft today** tab in the dashboard, and **Craft mode** in the in-game `/farm` window (`/farm craft`, or the Mode button). Both rank what your professions can make for a profit right now:
  - **Mats cost** uses the cheapest of the AH, a vendor (thread, vials, flux and other vendor items), or crafting the mat yourself, up to 2 steps deep (e.g. Bolt of Runecloth from Runecloth).
  - **Daily-cooldown crafts** (Mooncloth, Arcanite and Alchemy transmutes, Refined Deeprock Salt) are marked **CD**. They're never used as a cheap source of mats, because you can only make one a day.
  - **Profit** is after the 5% AH cut. Shows ROI, average listed, trend, and a **score** that weights profit by how fast the item sells, so a one-a-week item doesn't outrank a steady seller.
  - **Known by:** a ✓ with the character's name for recipes your characters already know. Midas records these when you open a profession window. There's a filter for "only recipes I know", and profession chips show your skill level.
  - Hover a row for the full material breakdown and where each price came from.
- **Disenchant finder:** uncommon, rare and epic gear listed below its expected disenchant value (after the 5% cut on the mats), with yields, units available under value, cost, profit and ROI.
- **Enchant costs:** the mat cost of every enchant at today's prices, for pricing your enchanting service, with which of your characters knows it.
- Uses WoW Forever's own recipe data (client build 1.60.1, 2,336 recipes, 183 enchants, Forever's new recipes included) and the disenchant table from the Midas addon (MIT license, by Rebo; see `third_party/MIDAS_LICENSE`). `tools/build_crafting.py` regenerates it when Midas updates.
- MidasFarm now records every profession rank (not just gathering), and saves enchant names in the background so the dashboard can show them.

## v1.0.5 - 2026-12-05

### Changed
- **New icon:** the gold king-on-a-bull coin. It's used for the desktop and Start-menu shortcuts (`midas.ico`, 16 to 256 px), the taskbar icon of the Midas Terminal window, the browser tab, and the logo in the top bar. The corners are cut to the round coin so it looks clean on dark and light taskbars.
  - Windows caches shortcut icons. If you still see the old one after updating, right-click the desktop and choose **Refresh**, or sign out and back in.

## v1.0.4 - 2026-12-05

### Added
- **Error log tracker.** The collector, launcher, API setup and installer now record every error in `%LOCALAPPDATA%\MidasTerminal\errors.log`. Each entry has the time, which part failed, the error, and a plain-English **How to fix** hint, so a 401 says your key is wrong and a 404 says to check `houses` in config.json.
- **Logs tab in the dashboard.** It shows the last collector run (OK or FAILED, auctions, items, how long it took, version) and every logged error with its fix. Errors from the dashboard itself are captured too.
- **Red error indicator** in the top bar when something failed since the last good run. Click it to open the Logs tab.
- **Report to developer.** In the Logs tab, or when Install/API setup fails, a button opens a **pre-filled GitHub issue** on this repo with the recent error log, version, Windows and PowerShell versions. You review it and click Submit, and it goes to the maintainer's GitHub notifications. Your Windows username is masked in file paths (`C:\Users\<you>\...`), and your API secret is never in any log. Nothing is uploaded automatically.
- **Copy log** and **Clear dashboard errors** buttons.
- **Self-repairing history.** If `hourly.json`, `candles.json` or `names.json` gets damaged, the collector throws out only the bad entries, saves a cleaned copy and keeps going, instead of crashing every hour. Repairs are noted in the log.
- **Catch-all for unexpected errors.** The collector and installer now log any unhandled error instead of closing with a raw PowerShell message.

## v1.0.3 - 2026-12-05

### Fixed
- **Collector test output** now shows prices as gold, silver and copper (e.g. `0g 4s 85c`) instead of a rounded `0.05g`.
- **Units cleared 24h** is now counted only from the hourly Blizzard API pulls. Before, it mixed in Midas scans, so differences between the two sources looked like sales.

### Testing
- From this release on, every change is tested before it's published, by running the real collector in PowerShell against realistic auction data (259k auctions in Blizzard's exact format). The tests cover saving and reloading history, item-name lookups (quotes, accented letters, missing items), the dashboard reading the output, the launcher copying a real 8.6 MB `Midas.lua` byte for byte, a syntax check of every script, and a scan for anything Windows PowerShell 5.1 can't run.

## v1.0.2 - 2026-12-05

### Fixed
- **Crash after "Saved. Testing...":** `Exception calling "Serialize" ... A circular reference was detected ... PSParameterizedProperty`. The collector now writes its JSON files directly instead of through .NET's JavaScriptSerializer, which chokes on hidden data PowerShell attaches to values. Your API key, login and auction pull were fine; only saving the history failed.
- **Reinstalling with a saved key** now tests the key and re-creates the hourly task, without asking for the key again.

*Note: v1.0.2 was published before it was tested here. v1.0.3 is the first tested build.*

## v1.0.1 - 2026-12-05

### Added
- **Setup guide** [docs/API-SETUP.md](docs/API-SETUP.md): creating your own free Battle.net API client field by field, entering the key, checking the test prices, auction house numbers for each faction and ruleset, troubleshooting, and how your key is stored.
- The installer and the Start-menu **API setup** show the short steps on screen, with the guide link and a warning to keep the Client Secret private.
- A wrong key now gives a clear message about what to do.

## v1.0.0 - 2026-12-05

First release.

### MidasFarm (in-game addon)
- `/farm` window ranks what to farm today from your Midas scans: price, trend per day, supply change, signal ("Rising", "Supply drying up", and so on), and where to farm.
- Professions are detected automatically (Herbalism, Mining, Skinning, Fishing) on this character or all your characters. Mob drops are always included.
- Top-3 report at login (`/farm login` turns it on or off).
- **Price alerts:** `/farm alert [item] below|above <gold>`, `/farm alerts`, `/farm alert clear <id|all>`. These are checked after every Midas scan and show as a raid warning with a sound.
- Item names are saved in the background so the desktop dashboard can show them.

### Midas Terminal (dashboard)
- A trading-terminal look: sector indices (Cloth, Herbs, Ore, Leather, Elementals, Fish, Drops), a ticker symbol for every item (RUNE = Runecloth), and a watchlist with sparklines.
- **Markets page:** index cards, market breadth, sector performance, top gainers, losers, most active, supply squeeze, and an unusual-activity feed.
- **Charts:** candlesticks or line, 1D to All, MA 7, MA 20, Bollinger bands, fair-price line, compare against another item, listing volume, and RSI and MACD panels.
- **Summary panel** like a stock quote page: performance (1D, 5D, 1M, 3M, since tracked), price ranges, ask × size, vendor floor, volume and average volume, listed value, units cleared, days of supply, volatility, beta, ATR, RSI, MACD, Bollinger %B, a technical rating, and item details.
- **Level 2 order book** with a depth chart, and a **trade ticket** that works out profit after the 5% or 15% AH cut.
- Tabs for **Positions** (with P&L), **Flip finder**, **Alerts**, **Farm today**, **Screener**, **Heatmap** and **Account**.
- Names for every Classic item ID come from wow-classic-items (MIT). New Forever items are named through the API and the addon.

### Hourly auto-tracking
- Optional collector that uses Blizzard's official Game Data API (`dynamic-forever-us`, ruleset 1, house 113 = PvP Horde by default) and runs every hour as a Windows scheduled task. It keeps 72 h of hourly prices, 120 days of daily candles and the order book. Each person uses their own free Battle.net key, stored encrypted for their Windows user (DPAPI).

### Installer
- `Install.bat` finds your WoW Forever folder, installs the addon and dashboard, adds desktop and Start-menu shortcuts, and offers to set up auto-tracking. `Uninstall.bat` removes it all.
- Releases are built automatically by GitHub Actions whenever `VERSION` changes.
