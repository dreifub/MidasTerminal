# Midas Terminal

A trading-platform-style market dashboard and an in-game farm advisor for the [Midas](https://www.curseforge.com/wow/addons/midas) auction house addon (WoW Forever / Classic Era).

## What's in here

| Part | What it does |
|---|---|
| **MidasFarm** (`addon/MidasFarm`) | In-game addon. Reads your Midas scans through `MidasAPI`, scores every farmable item by price, trend and supply, and tells you what to farm today. It only shows the sources your professions can gather (Herbalism, Mining, Skinning, Fishing), and mob drops are always on. Type `/farm`. |
| **Midas Terminal** (`dashboard`) | Desktop dashboard: ticker tape, watchlist, gainers, losers, supply squeeze, price and volume charts, a market heatmap, a portfolio (account value, allocation, AH activity) and a screener. |

## Install (Windows)

1. Download this repo (**Code → Download ZIP**) and unzip it.
2. Double-click **`Install.bat`**.
   - It finds your `World of Warcraft\_forever_` folder (or asks for it).
   - It copies the MidasFarm addon to `Interface\AddOns`.
   - It installs the dashboard to `%LOCALAPPDATA%\MidasTerminal` and adds a **Midas Terminal** shortcut to your desktop and Start menu.
3. Open **Midas Terminal** from the shortcut. It loads your newest `Midas.lua` scan and opens as its own app window in Edge, or Chrome if you don't have Edge.

To uninstall, run `Uninstall.bat`. That removes the dashboard and shortcuts. Delete `Interface\AddOns\MidasFarm` yourself if you also want the addon gone.

## Daily use

- In game, scan at the AH with Midas, then type `/farm`. You also get a top-3 report at login (`/farm login` turns it on or off).
- WoW only saves scan data when you log out or `/reload`. While the dashboard window is open, it picks up new data within about 30 seconds of that.
- You can also drag any `Midas.lua` and `MidasFarm.lua` onto the dashboard.

## How picks are scored

Each item gets these numbers, based on the last 14 days of scans:

- **Trend/day**: the least-squares slope of log price.
- **Supply**: units listed now, compared with the average of your earlier scans.
- **vs fair**: the current price compared with the median price.
- **Score** (Best value) = price × trend boost × scarcity boost × fair-price boost × confidence (more days of data means more confidence).
- **Hottest trend** sorts by momentum and falling supply, ignoring price level.

Trends need data. With only a few days of scans, the numbers are rough, and they get better the more often you scan.

## Development

`tools/catalog.py` is the source of truth for the list of farmable items. After you edit it, run `python tools/build.py` to regenerate `addon/MidasFarm/Catalog.lua` and `dashboard/catalog.js`.
