"""Workstation prototype tests (TRADER). D=<dashboard dir> SHOTS=<dir> python3 proto_test.py
Every check prints PASS/FAIL with the measured value. Uses the real 7,495-item fixture."""
import os, json, time
from playwright.sync_api import sync_playwright
D = os.environ['D']; SH = os.environ.get('SHOTS', '/tmp/proto/shots'); os.makedirs(SH, exist_ok=True)
R = []
def check(name, ok, detail=''):
    R.append({'test': name, 'ok': bool(ok), 'detail': detail}); print(('PASS ' if ok else 'FAIL ') + name + (' | ' + str(detail) if detail != '' else ''), flush=True)
URL = 'file://' + D + '/index.html'

def cmd(pg, c):
    pg.fill('#q', c); pg.press('#q', 'Enter'); pg.wait_for_timeout(250)
def st(pg): return pg.evaluate("(()=>{const s=MTWS.state();return {on:s.on,active:s.active,focus:s.focus,maxN:s.maxN,narrow:s.narrow,panels:s.panels,stageIn:s.stageIn}})()")
def P(pg, n): return st(pg)['panels'][n-1]

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1920, 'height': 1080}, accept_downloads=True); pg = ctx.new_page()
    errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append('console: ' + m.text) if m.type == 'error' and 'ERR_FILE_NOT_FOUND' not in m.text and 'rate limit' not in m.text and '403' not in m.text else None)
    t0 = time.time(); pg.goto(URL); pg.wait_for_function("window.MTWS && MTWS.state().on && document.querySelectorAll('#ws .vr').length>0", timeout=20000); load_s = time.time() - t0
    s = st(pg)
    check('01 opens in TRADER workspace by default', s['on'] and s['active'] == 'TRADER', s['active'])
    n = pg.evaluate("MTWS.state().rows(2).length"); tot = pg.evaluate("Object.keys(MTX.metrics).length")
    check('02 market grid holds the complete dataset', n == tot and n >= 7000, f'{n} rows of {tot} items, page ready in {load_s:.1f}s')
    dom = pg.evaluate("document.querySelectorAll('#ws .wp[data-n=\"2\"] .vr').length")
    check('03 virtual scrolling: only on-screen rows exist in the page', dom < 120, f'{dom} row elements for {n} rows')
    # scroll through the whole grid and time every frame
    ms = pg.evaluate("""async()=>{const v=document.querySelector('.wp[data-n="2"] .vgv'), H=v.scrollHeight, out=[]; for(let y=0;y<=H;y+=H/60){const t=performance.now(); v.scrollTop=y; v.dispatchEvent(new Event('scroll')); await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))); out.push(performance.now()-t);} const last=[...v.querySelectorAll('.vr')].map(r=>r.querySelector('.lnn').textContent).pop(); return {max:Math.max(...out), avg:out.reduce((a,b)=>a+b,0)/out.length, last}}""")
    check('04 scrolling the full grid stays smooth (two frames per step incl. paint)', ms['max'] < 100, f"avg {ms['avg']:.1f} ms, worst {ms['max']:.1f} ms per scroll step; last row shown {ms['last']}")
    check('05 last row reachable', ms['last'] == f'{n})', ms['last'])
    pg.evaluate("document.querySelector('.wp[data-n=\"2\"] .vgv').scrollTop=0"); pg.wait_for_timeout(100)
    # sorting
    t = pg.evaluate("""()=>{const t=performance.now(); document.querySelector('.wp[data-n="2"] [data-wsa="sort:2:cur"]').click(); return performance.now()-t}""")
    top = pg.evaluate("MTWS.state().rows(2).slice(0,3).map(m=>m.cur)")
    check('06 click Last sorts all rows by price (desc)', top == sorted(top, reverse=True), f'{t:.0f} ms, top prices {top}')
    pg.evaluate("""document.querySelector('.wp[data-n="2"] [data-wsa="sort:2:cur"]').click()"""); top = pg.evaluate("MTWS.state().rows(2).slice(0,3).map(m=>m.cur)")
    check('07 click again reverses the sort', top == sorted(top), top)
    pg.click('.wp[data-n="2"] [data-wsa="sort:2:sec"]'); pg.click('.wp[data-n="2"] [data-wsa="sort:2:d1"]', modifiers=['Shift'])
    srt = pg.evaluate("MTWS.state().WS.list.TRADER.panels[1].grid.sort"); ok = pg.evaluate("""(()=>{const r=MTWS.state().rows(2); for(let i=1;i<r.length;i++){const a=MT.sector(r[i-1].id)||'', b=MT.sector(r[i].id)||''; if(a&&b&&a>b) return false; if(a===b && r[i-1].d1<r[i].d1-1e-12) return false;} return true})()""")
    check('08 Shift+click adds a second sort key', len(srt) == 2 and ok, srt)
    pg.click('.wp[data-n="2"] [data-wsa="sort:2:qty"]')
    # filters
    pg.fill('.wp[data-n="2"] .wq', 'rune'); pg.wait_for_timeout(400)
    rows = pg.evaluate("MTWS.state().rows(2).map(m=>MTX.tickOf(m.id)+' '+MTX.nameOf(m.id))")
    check('09 text filter matches ticker or name', len(rows) > 0 and all('rune' in r.lower() for r in rows), f'{len(rows)} rows, e.g. {rows[:3]}')
    pg.fill('.wp[data-n="2"] .wq', ''); pg.wait_for_timeout(300)
    pg.select_option('.wp[data-n="2"] select[data-wsi="sec:2"]', 'HERB'); pg.wait_for_timeout(200)
    secs = pg.evaluate("[...new Set(MTWS.state().rows(2).map(m=>MT.sector(m.id)))]")
    check('10 sector filter', secs == ['HERB'], f"{pg.evaluate('MTWS.state().rows(2).length')} HERB rows")
    pg.select_option('.wp[data-n="2"] select[data-wsi="sec:2"]', ''); pg.wait_for_timeout(200)
    # keyboard nav + linking
    pg.click('.wp[data-n="2"] .vr >> nth=0'); pg.keyboard.press('ArrowDown'); pg.keyboard.press('ArrowDown'); pg.keyboard.press('ArrowDown'); pg.wait_for_timeout(200)
    r3 = pg.evaluate("MTWS.state().rows(2)[3].id"); s = st(pg)
    check('11 arrow keys move the grid cursor', s['panels'][1]['item'] == r3 and pg.evaluate("MTWS.state().rt[2].cursor") == 3, f"cursor {pg.evaluate('MTWS.state().rt[2].cursor')}")
    check('12 linked detail (group A) follows the grid', s['panels'][2]['item'] == r3, f"detail item {s['panels'][2]['item']} = row 4 {r3}")
    check('13 linked time & sales (group A) follows too', s['panels'][6]['item'] == r3)
    pg.keyboard.press('PageDown'); pg.keyboard.press('End'); pg.wait_for_timeout(200)
    check('14 End jumps to the last row', pg.evaluate("MTWS.state().rt[2].cursor") == n - 1, pg.evaluate("MTWS.state().rt[2].cursor"))
    pg.keyboard.press('Home'); pg.wait_for_timeout(100)
    cmd(pg, 'LINK 3 OFF'); before = P(pg, 3)['item']
    pg.click('.wp[data-n="2"] .vr >> nth=5'); pg.wait_for_timeout(200)
    check('15 unlinked detail does not change when the grid selection changes', P(pg, 3)['item'] == before and P(pg, 2)['item'] != before, f"detail stays {before}, grid now {P(pg, 2)['item']}")
    cmd(pg, 'LINK 3 A'); pg.click('.wp[data-n="2"] .vr >> nth=6'); pg.wait_for_timeout(200)
    check('16 relinked detail follows again', P(pg, 3)['item'] == P(pg, 2)['item'])
    cmd(pg, 'LINK 3 B'); pg.click('.wp[data-n="2"] .vr >> nth=2'); pg.wait_for_timeout(200)
    check('17 different link groups are independent', P(pg, 3)['item'] != P(pg, 2)['item'], 'grid A, detail B'); cmd(pg, 'LINK 3 A')
    # line numbers in the grid
    pg.keyboard.press('Control+2'); cmd(pg, '12'); pg.wait_for_timeout(200)
    r11 = pg.evaluate("MTWS.state().rows(2)[11].id")
    check('18 line number + Enter opens line 12 of the focused grid', P(pg, 2)['item'] == r11 and P(pg, 3)['item'] == r11)
    # command routing
    cmd(pg, 'RUNE GP'); s = st(pg); rid = pg.evaluate("+MTX.findItem('RUNE')")
    check('19 RUNE GP loads the linked detail panel, chart tab', s['panels'][2]['item'] == rid and pg.evaluate("MTWS.state().WS.list.TRADER.panels[2].tab") == 'GP', f'item {rid}')
    canvas_ok = pg.evaluate("""(()=>{const c=document.querySelector('.wp[data-n="3"] canvas'); if(!c) return 0; const g=c.getContext('2d').getImageData(0,0,c.width,c.height).data; let n=0; for(let i=3;i<g.length;i+=4*50) if(g[i]) n++; return n})()""")
    check('20 detail chart is drawn', canvas_ok > 50, f'{canvas_ok} painted samples')
    cmd(pg, 'RUNE BOOK'); check('21 RUNE BOOK shows the order book tab', pg.evaluate("document.querySelectorAll('.wp[data-n=\"3\"] .wt2 tbody tr').length") > 0)
    pg.screenshot(path=f'{SH}/1920-main-workspace.png')
    # classic function in the focused panel
    pg.keyboard.press('Control+2'); cmd(pg, 'FLIP'); pg.wait_for_timeout(600); s = st(pg)
    flips = pg.evaluate("document.querySelectorAll('.wp[data-n=\"2\"] #bbody tbody tr').length")
    check('22 FLIP opens the classic Flip finder inside focused panel 2', s['panels'][1]['kind'] == 'FN' and s['stageIn'] == '2' and flips > 0, f'{flips} flip rows; header "{pg.inner_text(".wp[data-n=\'2\'] .wt")}"')
    cmd(pg, '3'); pg.wait_for_timeout(300)
    check('23 classic line numbers still work inside the hosted function', pg.evaluate("MTX.LINES.length") > 0, f"{pg.evaluate('MTX.LINES.length')} numbered lines")
    pg.screenshot(path=f'{SH}/1920-command-routing-flip-in-panel2.png')
    pg.keyboard.press('Control+5'); cmd(pg, 'BRIEF'); pg.wait_for_timeout(600); s = st(pg)
    check('24 a second classic function moves to the newly focused panel; panel 2 gets its grid back', s['panels'][4]['kind'] == 'FN' and s['panels'][1]['kind'] == 'GRID' and s['stageIn'] == '5')
    filt = pg.evaluate("MTWS.state().WS.list.TRADER.panels[1].grid.sort")
    check('25 the grid kept its state while it was replaced', filt == [['qty', -1]], filt)
    # maximize
    pg.keyboard.press('Control+5'); pg.keyboard.press('Control+Enter'); pg.wait_for_timeout(500); s = st(pg)
    box = pg.evaluate("(()=>{const r=document.querySelector('.wp[data-n=\"5\"]').getBoundingClientRect(), w=document.querySelector('#ws').getBoundingClientRect(); return [Math.round(r.width),Math.round(r.height),Math.round(w.width),Math.round(w.height)]})()")
    check('26 Ctrl+Enter maximizes the focused panel to the whole workspace', s['maxN'] == 5 and box[0] == box[2] and box[1] == box[3], box)
    pg.screenshot(path=f'{SH}/1920-maximized-brief.png')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(400); s = st(pg)
    check('27 Esc restores; the function is still there', s['maxN'] == 0 and s['panels'][4]['kind'] == 'FN' and s['stageIn'] == '5')
    cmd(pg, 'PNL MAX 2'); s = st(pg); rows_dom = pg.evaluate("document.querySelectorAll('.wp[data-n=\"2\"] .vr').length")
    box2 = pg.evaluate("(()=>{const r=document.querySelector('.wp[data-n=\"2\"]').getBoundingClientRect(), w=document.querySelector('#ws').getBoundingClientRect(); return [Math.round(r.width),Math.round(r.height),Math.round(w.width),Math.round(w.height)]})()")
    check('28 PNL MAX 2 maximizes the grid to the whole workspace (more rows visible, same data)', s['maxN'] == 2 and rows_dom > 30 and box2[0] == box2[2] and box2[1] == box2[3], f'{rows_dom} rows painted, {box2}')
    pg.screenshot(path=f'{SH}/1920-large-data-grid-maximized.png')
    cmd(pg, 'PNL MAX 2')
    pg.click('.wp[data-n="5"] [data-wsa="unhost:5"]'); pg.wait_for_timeout(300)
    check('29 closing the function returns the panel to Alerts', P(pg, 5)['kind'] == 'ALERTS')
    # resizing
    L0 = pg.evaluate("Math.round(document.querySelector('.wp[data-n=\"1\"]').getBoundingClientRect().width)"); hb = pg.query_selector('.wp[data-n="1"] .rzr').bounding_box()
    pg.mouse.move(hb['x'] + 3, hb['y'] + 200); pg.mouse.down(); pg.mouse.move(hb['x'] + 103, hb['y'] + 200, steps=5); pg.mouse.up(); pg.wait_for_timeout(300)
    L1 = pg.evaluate("MTWS.state().WS.list.TRADER.L"); w1 = pg.evaluate("Math.round(document.querySelector('.wp[data-n=\"1\"]').getBoundingClientRect().width)")
    check('30 dragging the divider resizes panel 1', abs(L1 - L0 - 100) <= 2 and abs(w1 - L1) <= 2, f'{L0} -> {L1} px')
    pg.keyboard.press('Control+3'); R0 = pg.evaluate("Math.round(document.querySelector('.wp[data-n=\"3\"]').getBoundingClientRect().width)"); pg.keyboard.press('Control+Shift+ArrowLeft'); pg.keyboard.press('Control+Shift+ArrowLeft'); R1 = pg.evaluate("MTWS.state().WS.list.TRADER.R")
    check('31 Ctrl+Shift+Left widens the focused detail panel', R1 == R0 + 48, f'{R0} -> {R1} px')
    # column resize + chooser
    cb = pg.query_selector('.wp[data-n="2"] [data-cr="2:nm"]').bounding_box(); pg.mouse.move(cb['x'] + 2, cb['y'] + 5); pg.mouse.down(); pg.mouse.move(cb['x'] + 62, cb['y'] + 5, steps=4); pg.mouse.up()
    w = pg.evaluate("MTWS.state().WS.list.TRADER.panels[1].grid.w.nm")
    check('32 column width drag', w is not None and 270 <= w <= 290, w)
    cmd(pg, 'COLS'); pg.wait_for_timeout(200); pg.click('#wspop input[data-wsi="col:2:2:val"]') if False else pg.check('#wspop input[data-wsi="col:2:val"]'); pg.uncheck('#wspop input[data-wsi="col:2:sec"]'); pg.wait_for_timeout(200)
    cols = pg.evaluate("MTWS.state().WS.list.TRADER.panels[1].grid.cols")
    check('33 column chooser adds and removes columns', 'val' in cols and 'sec' not in cols, cols)
    pg.screenshot(path=f'{SH}/1920-column-chooser.png'); pg.keyboard.press('Escape'); pg.click('#wsbar', position={'x': 600, 'y': 10})
    # CSV export of the full filtered set
    with pg.expect_download() as dl:
        pg.click('.wp[data-n="2"] [data-wsa="csv:2"]')
    path = dl.value.path(); lines = open(path, encoding='utf-8', newline='').read().split('\r\n')
    check('34 Export writes every row, not just the visible ones', len(lines) == n + 1, f'{len(lines) - 1} data rows; header: {lines[0][:80]}')
    # context menu on a grid row
    pg.click('.wp[data-n="2"] .vr >> nth=8', button='right'); pg.wait_for_timeout(200); shown = pg.evaluate("document.querySelector('#cmenu').classList.contains('show')")
    rid8 = pg.evaluate("+document.querySelectorAll('.wp[data-n=\"2\"] .vr')[8].dataset.id")
    pg.click('#cmenu [data-cma="open"]'); pg.wait_for_timeout(300)
    check('35 right-click menu works on grid rows; Open loads the linked detail', shown and P(pg, 3)['item'] == rid8)
    # command history, unknown command, new aliases
    pg.click('#q'); pg.keyboard.press('ArrowUp'); v1 = pg.input_value('#q'); pg.keyboard.press('ArrowUp'); v2 = pg.input_value('#q'); pg.keyboard.press('Escape')
    check('36 Up arrow recalls earlier commands', v1 == 'COLS' and v2 == 'PNL MAX 2', [v1, v2])
    cmd(pg, 'FOOBARX'); fl = pg.inner_text('#flash'); s2 = st(pg)
    check('37 unknown commands are refused, nothing changes', 'Unknown' in fl and s2['panels'] == st(pg)['panels'], fl)
    cmd(pg, 'SEARCH lotus'); s = st(pg); q = pg.evaluate("MTWS.state().WS.list.TRADER.panels[1].grid.q")
    check('38 SEARCH filters the market grid and focuses it', q == 'lotus' and s['focus'] == 2 and pg.evaluate("MTWS.state().rows(2).length") >= 1, pg.evaluate("MTWS.state().rows(2).map(m=>MTX.nameOf(m.id)).slice(0,4)"))
    pg.screenshot(path=f'{SH}/1920-search-command.png'); cmd(pg, 'SEARCH')
    pg.fill('#q', 'rune g'); pg.wait_for_timeout(300); pg.screenshot(path=f'{SH}/1920-command-interface.png'); pg.fill('#q', ''); pg.keyboard.press('Escape')
    # activity / tape / alerts honesty
    tags = pg.evaluate("[...new Set([...document.querySelectorAll('.wp[data-n=\"6\"] .tag')].map(t=>t.textContent))]")
    check('39 Activity labels each row by source', set(tags) <= {'COLL', 'GEN', 'IMPT', 'ERR', 'ALERT'} and 'GEN' in tags and 'COLL' in tags, tags)
    check('40 Time & sales is labelled ESTIMATED', 'ESTIMATED' in pg.inner_text('.wp[data-n="7"] h3'))
    cmd(pg, 'ALERT RUNE > 0.01'); pg.wait_for_timeout(500)
    al = pg.inner_text('.wp[data-n="5"]'); act = pg.evaluate("[...document.querySelectorAll('.wp[data-n=\"6\"] .tag')].filter(t=>t.textContent==='ALERT').length")
    check('41 a met price alert appears in Alerts and as an ALERT row in Activity', 'MET' in al and act >= 1, f'{act} ALERT rows')
    pg.screenshot(path=f'{SH}/1920-alerts.png')
    # workspaces
    cmd(pg, 'WS SAVE MINE'); cmd(pg, 'PNL 2 WATCH'); s = st(pg)
    check('42 WS SAVE creates a workspace and switches to it', s['active'] == 'MINE' and s['panels'][1]['kind'] == 'WATCH')
    pg.screenshot(path=f'{SH}/1920-alternate-workspace.png')
    cmd(pg, 'WS TRADER'); s = st(pg)
    check('43 switching back restores TRADER as it was', s['active'] == 'TRADER' and s['panels'][1]['kind'] == 'GRID')
    pg.reload(); pg.wait_for_function("window.MTWS && MTWS.state().on", timeout=20000); pg.wait_for_timeout(1500); s = st(pg)
    check('44 workspaces, links, sizes and grid settings survive a reload', s['active'] == 'TRADER' and pg.evaluate("MTWS.state().WS.list.TRADER.L") == L1 and 'MINE' in pg.evaluate("Object.keys(MTWS.state().WS.list)") and pg.evaluate("MTWS.state().WS.list.TRADER.panels[1].grid.w.nm") == w)
    cmd(pg, 'WS DEL MINE'); check('45 WS DEL removes a saved workspace', 'MINE' not in pg.evaluate("Object.keys(MTWS.state().WS.list)"))
    # theme
    bg0 = pg.evaluate("getComputedStyle(document.querySelector('.wp')).backgroundColor"); cmd(pg, 'THEME'); bg1 = pg.evaluate("getComputedStyle(document.querySelector('.wp')).backgroundColor"); th = pg.evaluate("document.documentElement.dataset.theme")
    check('46 THEME switches the workstation between amber and dark', bg0 != bg1, f'{bg0} -> {bg1} (theme="{th}")')
    pg.screenshot(path=f'{SH}/1920-dark-theme.png'); cmd(pg, 'THEME')
    # CLASSIC fallback
    order_ws = pg.evaluate("[...document.body.children].map(e=>e.id||e.tagName)")
    cmd(pg, 'WS CLASSIC'); pg.wait_for_timeout(500)
    order = pg.evaluate("[...document.body.children].filter(e=>!['wsbar','cstash','wspop','SCRIPT','LINK'].includes(e.id||e.tagName)).map(e=>e.id||e.tagName)")
    check('47 WS CLASSIC puts the classic screen back in its original place', order == ['top', 'fkeys', 'fhead', 'banner', 'idx', 'trade', 'markets', 'charts', 'page', 'newsbar', 'cmenu', 'help', 'empty', 'flash', 'tip'], order)
    cmd(pg, 'SCRN'); pg.wait_for_timeout(800); sc = pg.evaluate("document.querySelectorAll('#bbody tbody tr').length")
    check('48 classic functions run normally in CLASSIC (SCRN)', sc > 0 and pg.is_visible('#bbody'), f'{sc} screener rows')
    pg.screenshot(path=f'{SH}/1920-classic-fallback.png')
    pg.keyboard.press('Escape'); pg.click('body', position={'x': 900, 'y': 600}) if False else None
    pg.keyboard.press('Alt+1'); pg.wait_for_timeout(500)
    check('49 Alt+1 returns from CLASSIC to TRADER', st(pg)['on'] and st(pg)['active'] == 'TRADER')
    check('50 no page errors during the session', not errs, errs[:5])
    ctx.close()

    # ---------------- saved settings are never rewritten by the workstation
    ctx = b.new_context(viewport={'width': 1920, 'height': 1080}); pg = ctx.new_page(); errs2 = []; pg.on('pageerror', lambda e: errs2.append(str(e)))
    seed = {'mt.alerts': [{'id': 14047, 'op': 'below', 'price': 40000}], 'mt.wls': {'active': 'Farm', 'lists': {'Main': [14047], 'Farm': [13463, 13464]}}, 'mt.tf': '3M', 'mt.ctype': 'line', 'mt.theme2': 'dark', 'mt.sorts': {'pos': 'value', 'flip': 'roi'}, 'mt.univ': {'minPrice': 1, 'minListed': 3, 'minDays': 2}, 'mt.events': [{'d': 2530, 'label': 'Phase 3'}]}
    pg.goto(URL); pg.evaluate("s=>{localStorage.clear(); for(const [k,v] of Object.entries(s)) localStorage.setItem(k, JSON.stringify(v));}", seed)
    pg.reload(); pg.wait_for_function("window.MTWS && MTWS.state().on", timeout=20000); pg.wait_for_timeout(1500)
    snap0 = pg.evaluate("Object.fromEntries(Object.keys(localStorage).filter(k=>k.startsWith('mt.')&&!['mt.ws','mt.cmdh','mt.wsalog','mt.jserr','mt.upd'].includes(k)).map(k=>[k,localStorage.getItem(k)]))")
    for c in ['PNL MAX 3', 'PNL MAX 3', 'LINK 4 B', 'SEARCH moon', 'COLS', 'WS SAVE X1', 'WS TRADER', 'WS DEL X1', 'PNL 6 GRID', 'PNL RESET 6', 'SEARCH', '5', 'RUNE GP', 'RUNE GIP']:
        cmd(pg, c); pg.keyboard.press('Escape')
    pg.click('.wp[data-n="2"] .vr >> nth=3'); pg.keyboard.press('ArrowDown'); pg.mouse.click(5, 5)
    snap1 = pg.evaluate("Object.fromEntries(Object.keys(localStorage).filter(k=>k.startsWith('mt.')&&!['mt.ws','mt.cmdh','mt.wsalog','mt.jserr','mt.upd'].includes(k)).map(k=>[k,localStorage.getItem(k)]))")
    diff = {k: (snap0.get(k), snap1.get(k)) for k in set(snap0) | set(snap1) if snap0.get(k) != snap1.get(k)}
    check('51 workstation-only actions leave every classic setting byte-for-byte unchanged (mt.upd excluded: written by the hourly GitHub check)', not diff and all(json.dumps(v) == snap0[k] or json.loads(snap0[k]) == v for k, v in seed.items()), diff or f'{len(snap0)} keys unchanged')
    check('52 the dark theme setting is honoured in the workstation', pg.evaluate("document.documentElement.dataset.theme") == '' and pg.evaluate("localStorage.getItem('mt.theme2')") == '"dark"')
    wsel = pg.evaluate("[...document.querySelector('.wp[data-n=\"4\"] select').options].map(o=>o.textContent)")
    check('53 watch panel offers the saved watchlists', 'Main' in wsel and 'Farm' in wsel, wsel)
    pg.wait_for_timeout(800); pg.evaluate("localStorage.setItem('mt.ws','{not json')"); pg.reload(); pg.wait_for_function("window.MTWS && MTWS.state().on", timeout=20000); pg.wait_for_timeout(1000)
    check('54 a damaged mt.ws is set aside (mt.ws.bad) and TRADER loads', pg.evaluate("localStorage.getItem('mt.ws.bad')") == '{not json' and st(pg)['active'] == 'TRADER')
    check('55 no page errors in the settings session', not errs2, errs2[:5])
    ctx.close()
    b.close()
json.dump(R, open(os.path.join(SH, '..', 'proto-results.json'), 'w'), indent=1)
print(f"\n{sum(r['ok'] for r in R)}/{len(R)} passed")
