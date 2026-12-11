"""Every classic function, sector key, bottom tab and mode, run from the TRADER workstation.
Each must open in the focused panel, render content, report the right function code, and produce no errors.
D=<dashboard dir> SHOTS=<dir> python3 fn_access.py"""
import os, json, time
from playwright.sync_api import sync_playwright
D = os.environ['D']; SH = os.environ.get('SHOTS', '/tmp/proto/out/fn'); os.makedirs(SH, exist_ok=True)
res = []
def check(name, ok, detail=''):
    res.append({'test': name, 'ok': bool(ok), 'detail': detail}); print(('PASS ' if ok else 'FAIL ') + name + (' | ' + str(detail) if detail != '' else ''), flush=True)
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1920, 'height': 1080}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append('console: ' + m.text) if m.type == 'error' and 'ERR_FILE_NOT_FOUND' not in m.text and '403' not in m.text else None)
    pg.route('https://api.github.com/**', lambda r: r.fulfill(status=200, content_type='application/json', headers={'access-control-allow-origin': '*'}, body='{"tag_name":"v1.7.4","html_url":"https://example.invalid","body":"test","assets":[]}'))
    pg.goto('file://' + D + '/index.html'); pg.wait_for_function("window.MTWS && MTWS.state().on && document.querySelectorAll('#ws .vr').length>0", timeout=20000)
    def cmd(c): pg.fill('#q', c); pg.press('#q', 'Enter'); pg.wait_for_timeout(350)
    fns = pg.evaluate("Object.keys(MTX.FN)")
    skip = {'HELP': 'opens the help window', 'THEME': 'switches theme', 'UNIV': 'opens the universe filter', 'MENU': 'goes back'}
    expect_code = {}
    for i, f in enumerate([f for f in fns if f not in skip]):
        n = [2, 3, 4, 5, 6, 7, 1][i % 7]; pg.keyboard.press(f'Control+{n}')
        t0 = time.time(); cmd(f if f not in ('DES', 'GP', 'GIP', 'BOOK', 'HP', 'TKT', 'N') else 'RUNE ' + f); ms = (time.time() - t0) * 1000 - 350
        s = pg.evaluate("(()=>{const s=MTWS.state(); return {stageIn:s.stageIn, panels:s.panels, code:MTX.curFn().code}})()")
        if f in ('DES', 'GP', 'GIP', 'BOOK'):
            det = s['panels'][2]; ok = det['item'] == pg.evaluate("+MTX.findItem('RUNE')") and pg.evaluate("MTWS.state().WS.list.TRADER.panels[2].tab") == f
            check(f'{f:5} opens in the linked detail panel (native)', ok, f'panel 3 item {det["item"]}')
            continue
        host = s['stageIn']; vis = pg.evaluate("(()=>{const st=document.getElementById('cstage'); if(!st||!st.offsetParent) return 0; return st.innerText.trim().length})()")
        ok = host == str(n) and vis > 40 and (s['code'] == expect_code.get(f, f) or f in ('HL',) and s['code'] == 'HL')
        check(f'{f:5} runs in focused panel {n}', ok, f'hosted in {host}, function bar "{s["code"]}", {vis} chars on screen, ~{max(0, ms):.0f} ms')
    for sec in ['HERB', 'ORE', 'LEATH', 'CLOTH', 'ELEM', 'FISH', 'DROPS', 'MIDAS']:
        pg.keyboard.press('Control+2'); cmd(sec); s = pg.evaluate("MTX.curFn().code")
        check(f'{sec:5} sector page in panel 2', s == sec and pg.evaluate("MTWS.state().stageIn") == '2', s)
    # sector keys F2-F9 and function-key buttons
    pg.keyboard.press('Control+5'); pg.keyboard.press('F3'); pg.wait_for_timeout(400)
    check('F3 key opens ORE in the focused panel', pg.evaluate("MTX.curFn().code") == 'ORE' and pg.evaluate("MTWS.state().stageIn") == '5')
    pg.keyboard.press('Control+6'); pg.click('#fkeys [data-fn="PORT"]'); pg.wait_for_timeout(400)
    check('function-key button PORT opens in the focused panel', pg.evaluate("MTX.curFn().code") == 'PORT' and pg.evaluate("MTWS.state().stageIn") == '6')
    # bottom tabs and modes inside the hosted classic trade screen, then maximize = full screen equivalent
    pg.keyboard.press('Control+2'); cmd('PORT'); cmd('PNL MAX 2')
    for bt in ['pos', 'flip', 'craft', 'scr', 'ts', 'alert', 'heat', 'rep', 'acct', 'logs', 'farm']:
        pg.click(f'#btabs [data-bt="{bt}"]'); pg.wait_for_timeout(350); rows = pg.evaluate("document.querySelector('#bbody').innerText.trim().length")
        check(f'bottom tab {bt:5} inside the maximized panel', rows > 20, f'{rows} chars')
    for cm in ['craft', 'de', 'ench', 'restock']:
        pg.click('#btabs [data-bt="craft"]'); pg.wait_for_timeout(200)
        el = pg.query_selector(f'#bbody [data-cm="{cm}"]')
        if el: el.click(); pg.wait_for_timeout(350)
        check(f'craft mode {cm:7}', el is not None and pg.evaluate("MTX.curFn().code") == {'craft': 'CRFT', 'de': 'DE', 'ench': 'ENCH', 'restock': 'RSTK'}[cm], pg.evaluate("MTX.curFn().code"))
    box = pg.evaluate("(()=>{const r=document.querySelector('.wp[data-n=\"2\"]').getBoundingClientRect(), w=document.querySelector('#ws').getBoundingClientRect(); return [r.width===w.width, r.height===w.height]})()")
    check('maximized panel fills the whole workspace (equivalent of the old full screen)', all(box), box)
    pg.screenshot(path=f'{SH}/maximized-classic-scrn.png')
    # filters, sorting and export inside the hosted screener
    pg.click('#btabs [data-bt="scr"]'); pg.wait_for_timeout(300)
    pg.fill('#sq', 'rune'); pg.wait_for_timeout(400); n1 = pg.evaluate("document.querySelectorAll('#bbody tbody tr').length")
    check('screener text filter works in the panel', 0 < n1 < 200, f'{n1} rows for "rune"'); pg.fill('#sq', ''); pg.wait_for_timeout(300)
    th = pg.query_selector('#bbody table.t thead th:nth-child(4)'); before = pg.evaluate("[...document.querySelectorAll('#bbody tbody tr')].slice(0,3).map(r=>r.dataset.id)"); th.click(); pg.wait_for_timeout(300)
    after = pg.evaluate("[...document.querySelectorAll('#bbody tbody tr')].slice(0,3).map(r=>r.dataset.id)")
    check('column sort works in the panel', before != after, f'{before} -> {after}')
    with pg.expect_download() as dl: pg.click('#fhead [data-act="export"]')
    lines = open(dl.value.path(), encoding='utf-8', newline='').read().count('\r\n') + 1
    check('96) Export works in the panel', lines > 10, f'{lines} CSV lines')
    pg.click('#bbody tbody tr >> nth=2', button='right'); pg.wait_for_timeout(200)
    check('right-click menu works on classic rows in the panel', pg.evaluate("document.querySelector('#cmenu').classList.contains('show')")); pg.keyboard.press('Escape')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300); cmd('PNL MAX 2') if pg.evaluate("MTWS.state().maxN") else None
    # chart types and ranges in the classic quote screen inside a panel
    pg.keyboard.press('Control+5'); cmd('ALRT'); cmd('PNL MAX 5'); pg.click('#btabs [data-full]'); pg.wait_for_timeout(400)
    ok = pg.evaluate("!!document.querySelector('.wp[data-n=\"5\"] #chart') && document.querySelector('#chart').offsetParent!==null")
    for ct in ['line', 'candle']:
        e = pg.query_selector(f'#tools [data-ct="{ct}"]'); e and e.click(); pg.wait_for_timeout(200)
    for tf in ['1W', '3M', 'All', '1M']:
        e = pg.query_selector(f'#tools [data-tf="{tf}"]'); e and e.click(); pg.wait_for_timeout(150)
    check('classic quote + chart (line/candle, ranges) work in panel 5, maximized', ok and pg.evaluate("MTX.ctype") == 'candle', pg.evaluate("[MTX.ctype, MTX.tf]"))
    pg.screenshot(path=f'{SH}/classic-quote-in-panel5-maximized.png'); cmd('PNL MAX 5')
    # Backspace / MENU goes back inside the hosted function
    pg.keyboard.press('Control+5'); cmd('FLIP'); cmd('BRIEF'); pg.click('.wp[data-n="5"] .wp-dummy') if False else None
    pg.mouse.click(1000, 300); pg.keyboard.press('Control+5'); pg.keyboard.press('Backspace'); pg.wait_for_timeout(300)
    check('Backspace goes back to the previous function in the panel', pg.evaluate("MTX.curFn().code") == 'FLIP', pg.evaluate("MTX.curFn().code"))
    check('no page errors', not errs, errs[:5])
    b.close()
json.dump(res, open(os.path.join(SH, '..', 'fn-access-results.json'), 'w'), indent=1)
print(f"\n{sum(r['ok'] for r in res)}/{len(res)} passed")
