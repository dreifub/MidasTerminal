# Changelog

All notable changes to Midas Terminal and the MidasFarm addon. Newest first.
Each release on GitHub uses its section from this file as its release notes.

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
