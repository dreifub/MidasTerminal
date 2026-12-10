# Setting up hourly auto-tracking (Battle.net API key)

Midas Terminal can pull your auction house from Blizzard's official API every hour, so you don't have to scan in game. Each person uses their own free Battle.net developer key. It takes about 5 minutes, and you only do it once.

You don't need this to use Midas Terminal. Without a key, the dashboard still works from your own Midas scans.

---

## 1. Create your API client

1. Go to **https://develop.battle.net/access/clients** and sign in with your normal Battle.net account (the one you play WoW on).
   - The first time, you may be asked to accept the **Blizzard Developer API Terms of Use**. Read them and accept.
2. Click **Create Client** and fill in the form:

| Field | What to enter |
|---|---|
| **Client Name** | Anything. Names are unique across *all* developer accounts, so `MidasTerminal` is probably taken. Try `MidasTerminal-YourName`. |
| **Redirect URLs** | **Leave blank.** These are only for websites where players sign in, and Midas Terminal doesn't do that. |
| **I do not have a service URL for this client** | **Check this box.** |
| **Intended Use** | A short honest description, e.g. `Personal tool that reads WoW Forever auction house prices to track price trends.` |

3. Click **Save** (or **Create**). The page now shows your **Client ID** and **Client Secret**.

> **Keep the Client Secret private.** It works like a password for your API access.
> - Only paste it into the Midas Terminal setup window on your own PC.
> - **Never** paste it into Discord, chat, a forum post, a screenshot, or an AI assistant.
> - If it ever leaks, go back to this page, click **Generate New Secret**, and run *Midas Terminal - API setup* again with the new one. The old secret stops working right away.

## 2. Give the key to Midas Terminal

**New install:** run `Install.bat`. When it asks *"Set it up now?"*, type **Y**.

**Already installed:** open the Start menu and run **Midas Terminal - API setup**.

Then:
1. Paste the **Client ID** and press Enter.
2. Paste the **Client Secret** and press Enter. Nothing appears while you paste it. That's normal, because the window hides it.
3. Setup does one test pull and prints a few live prices, like:
   ```
   item 14047: lowest 0g 4s 85c, 12843 listed
   item 13468: lowest 13g 99s 0c, 531 listed
   ```
   (14047 = Runecloth, 4306 = Silk Cloth, 13468 = Black Lotus, 12363 = Arcane Crystal)
4. **Check those against your in-game auction house.** If they match, you're done.

## 3. Check it's working

- Open **Midas Terminal**. The pill in the top bar should say **Blizzard API · Xm ago** with a **green dot**.
- A Windows scheduled task named **Midas Terminal Collector** checks every 5 minutes while you're signed in to Windows. It makes no network calls until a new snapshot is due (Blizzard publishes about hourly), then downloads it within minutes. You don't need WoW or the dashboard open, and it starts again by itself after sleep or a reboot (hours missed while the PC was asleep or off can't be recovered - Blizzard keeps no history).
- The top bar shows `LIVE · AH snapshot Xm ago · next ~Ym`.
- Charts get hourly points right away. RSI needs about 15 days of history and MACD about 35, so those show "n/a" until then.

## Which auction house it reads

The default is the **US PvP ruleset, Horde** auction house. If you play somewhere else, edit `%LOCALAPPDATA%\MidasTerminal\config.json`:

| You play | `region` | `ruleset` | `houses` |
|---|---|---|---|
| PvP, Horde | `us` | `1` | `[113]` |
| PvP, Alliance | `us` | `1` | `[110]` |
| PvP, Blackwater (neutral) | `us` | `1` | `[116]` |
| Normal, Horde | `us` | `2` | `[114]` |
| Normal, Alliance | `us` | `2` | `[111]` |
| Normal, Blackwater | `us` | `2` | `[117]` |

EU players: set `region` to `eu`. These house numbers come from the community, not from Blizzard docs, so after changing them run **Midas Terminal - API setup** again and compare the test prices with your AH.

## Umbral Market (automatic backup data)

Your own Battle.net key is always the main source. On top of it, the collector uses **Umbral Market**, a free WoW Forever price service (https://umbralmarket.com/forever), in two ways:

- **Backfill:** once a day, it fills in days you have no data for, up to 90 days back. A new install starts with real charts instead of an empty history. Days you collected yourself are never overwritten.
- **Fallback:** if Blizzard's API fails (for example a 502 on the commodities half), the missing items for that hour come from Umbral's latest scan of your auction house. The pull still retries in 5 minutes for the real data.

No account or key is needed for Umbral. The terminal shows "Data by Umbral Market" next to the feed status, as their terms ask. To turn it off, add `"umbral": false` to `config.json`.

## Running it 24/7 and how much space it uses

Blizzard keeps no auction history, so **every hour the collector misses is gone for good**. For complete data:

- Keep the PC **awake** (Settings > System > Power > Sleep: *Never* when plugged in) and **signed in** (a locked screen is fine). After a Windows restart, the collector starts again once you sign in.
- The dashboard's **Logs** tab shows how many hourly snapshots were captured in the last 24 hours, 7 days and 30 days, and lists any missed hours.

What's kept, all under `%LOCALAPPDATA%\MidasTerminal`:

| Data | Kept for |
|---|---|
| Hourly prices, sales and market value of trade goods, reagents and consumables | 14 days (the hour/weekday patterns are kept for good) |
| Hourly prices of one-off gear | 24 hours |
| Daily candles of trade goods, reagents and consumables | 400 days, then weekly |
| Daily candles of one-off gear | 14 days, then weekly |
| Weekly candles | 3 years for trade goods, 1 year for gear |
| Best time to buy/sell (weekday x hour profile) | always, updated every hour |

Expect roughly **25 MB after two months** and **50-55 MB after a year**. There's a hard cap: add `"maxStorageMB": 100` (or any number) to `config.json`. If the data goes over the cap, the collector keeps less hourly detail (7 days instead of 14). The Logs tab shows the current size.

## Troubleshooting

| Message or symptom | Fix |
|---|---|
| `Login to the Battle.net API failed ... (401)` | Wrong Client ID or Secret, or you changed the client in the last 10 minutes. Copy both again from the developer page, wait 10 minutes if you just made changes, then rerun **API setup**. |
| `Login ... failed` with a network or TLS error | Check your internet connection. A VPN or a strict firewall can block `oauth.battle.net` or `us.api.blizzard.com`. |
| `API returned no auctions` | Blizzard's API is sometimes briefly down. Try again later. If it keeps happening, check the `houses` number above. |
| Test prices don't match your AH | The `houses` number is wrong for your faction or ruleset. See the table above. |
| Top bar says **Midas scans** instead of **Blizzard API** | No key is saved, or the collector hasn't run yet. Run **API setup**, or wait about 5 minutes. |
| Dot is **yellow** | The last pull is over 2.5 hours old. Make sure the PC was on and signed in. Open Task Scheduler and check that **Midas Terminal Collector** is enabled. |
| Windows SmartScreen blocks `Install.bat` | Click **More info**, then **Run anyway**. It's a script you downloaded, not a signed program. |
| You reset your secret | Run **Midas Terminal - API setup** again with the new one. |

Each run writes a log to `%LOCALAPPDATA%\MidasTerminal\collector.log`. If you ask someone for help, share that log, **never your secret**. The log never contains it.

## Your key and your data

- The secret is saved in `%LOCALAPPDATA%\MidasTerminal\config.json`, encrypted with Windows DPAPI. Only your Windows user account on that PC can decrypt it.
- The collector only reads public game data: auction listings and item names. It never touches your Battle.net account, characters or WoW install.
- To turn auto-tracking off, run `Uninstall.bat`, or delete the **Midas Terminal Collector** task in Task Scheduler. To revoke the key completely, delete the client on the developer page.
- Blizzard's terms say you can't charge for tools that use their API data. Midas Terminal is free, so keep it that way if you share it.
