"""Screenshots of the TRADER prototype at one resolution. D=<dir> SHOTS=<dir> python3 shots.py W H"""
import os, sys
from playwright.sync_api import sync_playwright
D = os.environ['D']; SH = os.environ['SHOTS']; W, H = int(sys.argv[1]), int(sys.argv[2]); os.makedirs(SH, exist_ok=True); tag = f'{W}x{H}'
def cmd(pg, c): pg.fill('#q', c); pg.press('#q', 'Enter'); pg.wait_for_timeout(350)
info = []
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': W, 'height': H}); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto('file://' + D + '/index.html'); pg.wait_for_function("window.MTWS && MTWS.state().on && document.querySelectorAll('#ws .vr').length>0", timeout=20000); pg.wait_for_timeout(800)
    cmd(pg, 'ALERT RUNE < 4.5'); cmd(pg, 'ALERT BLOT > 12'); cmd(pg, 'RUNE GP'); pg.keyboard.press('Control+2'); pg.wait_for_timeout(400)
    pg.screenshot(path=f'{SH}/{tag}-01-main-workspace.png')
    fs = pg.evaluate("Math.min(...[...document.querySelectorAll('#ws .vr div, #ws .wt2 td, #ws .ev')].filter(e=>e.offsetParent).slice(0,400).map(e=>parseFloat(getComputedStyle(e).fontSize)))")
    vis = pg.evaluate("[...document.querySelectorAll('#ws .wp')].filter(e=>e.offsetParent&&e.getBoundingClientRect().width>0).map(e=>e.dataset.n)")
    info.append(f'{tag}: narrow layout={pg.evaluate("MTWS.state().narrow")}, panels on screen {vis}, smallest data text {fs}px')
    cmd(pg, 'PNL MAX 2'); pg.screenshot(path=f'{SH}/{tag}-02-market-grid-large-data.png'); cmd(pg, 'PNL MAX 2')
    cmd(pg, 'PNL MAX 3'); pg.wait_for_timeout(300); pg.screenshot(path=f'{SH}/{tag}-03-selected-item-detail.png'); cmd(pg, 'PNL MAX 3')
    pg.fill('#q', 'rune g'); pg.wait_for_timeout(400); pg.screenshot(path=f'{SH}/{tag}-04-command-interface.png'); pg.fill('#q', ''); pg.keyboard.press('Escape')
    cmd(pg, 'PNL MAX 4'); pg.screenshot(path=f'{SH}/{tag}-05-watchlist.png'); cmd(pg, 'PNL MAX 4')
    cmd(pg, 'PNL 5'); pg.wait_for_timeout(300); pg.screenshot(path=f'{SH}/{tag}-06-alerts.png')
    pg.keyboard.press('Control+2'); cmd(pg, 'FLIP'); pg.wait_for_timeout(600); pg.screenshot(path=f'{SH}/{tag}-07-classic-function-in-panel.png'); pg.click('.wp[data-n="2"] [data-wsa="unhost:2"]')
    cmd(pg, 'WS SAVE HERBS'); cmd(pg, 'PNL 1 WATCH'); cmd(pg, 'PNL 1'); pg.select_option('.wp[data-n="1"] select', '@gain'); pg.select_option('.wp[data-n="2"] select[data-wsi="sec:2"]', 'HERB'); cmd(pg, 'PNL 4 MARKET'); cmd(pg, 'MOON GP')
    pg.wait_for_timeout(400); pg.screenshot(path=f'{SH}/{tag}-08-alternate-workspace.png')
    cmd(pg, 'WS TRADER'); cmd(pg, 'WS DEL HERBS'); cmd(pg, 'WS CLASSIC'); pg.wait_for_timeout(500); pg.screenshot(path=f'{SH}/{tag}-09-classic-fallback.png')
    info.append(f'{tag}: page errors: {errs or "none"}')
    b.close()
print('\n'.join(info))
