"""Data-integrity and recovery tests for v2.1.0 (defects A, B, C).
Proves: no partial file is ever accepted, no history bucket stays stuck, a failed refresh never
replaces good data, concurrent requests for one bucket are deduplicated, and retries are bounded.

  D=<dashboard dir with real data> python3 integrity_test.py
The dashboard dir is copied first, so the files it damages are copies, never the original.
"""
import os, json, shutil, time, threading, tempfile
from playwright.sync_api import sync_playwright

SRC = os.environ['D']
WORK = tempfile.mkdtemp(prefix='mt-integrity-')
D = os.path.join(WORK, 'dashboard')
shutil.copytree(SRC, D)
GOOD = os.path.join(WORK, 'good')
os.makedirs(GOOD)
for f in ['data.js', 'api_data.js']:
    shutil.copy(os.path.join(D, f), GOOD)
for b in ['05', '13', '21', '37']:
    shutil.copy(os.path.join(D, 'hist', f'b{b}.js'), GOOD)

R = []
def check(name, ok, detail=''):
    R.append({'test': name, 'ok': bool(ok), 'detail': str(detail)})
    print(('PASS ' if ok else 'FAIL ') + name + (' | ' + str(detail) if detail != '' else ''), flush=True)

def truncate(path, frac=0.6):
    d = open(path, 'rb').read()
    open(path, 'wb').write(d[:int(len(d) * frac)])

with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={'width': 1920, 'height': 1080})
    reqs = []
    pg.on('request', lambda r: reqs.append(r.url.split('/')[-1].split('?')[0]) if '/hist/' in r.url else None)
    hard = []
    pg.on('pageerror', lambda e: hard.append(str(e)[:150]))
    pg.goto('file://' + D + '/index.html')
    pg.wait_for_function("window.MTWS && MTWS.state().on && document.querySelectorAll('#ws .vr').length>0", timeout=60000)
    pg.wait_for_timeout(1500)
    base_items = pg.evaluate("Object.keys(MTX.metrics).length")
    check('01 loads the real dataset', base_items > 7000, f'{base_items} items')

    # ---- B: 25+ selections, each pulling history; concurrent requests for one bucket are deduplicated
    ids = pg.evaluate("Object.keys(MTX.metrics).map(Number).slice(0,30)")
    reqs.clear()
    for i in ids:
        pg.evaluate("i=>MTX.runCommand(MTX.tickOf(i)+' GP')", i)
        pg.wait_for_timeout(120)
    pg.wait_for_timeout(2500)
    dupes = {f: reqs.count(f) for f in set(reqs) if reqs.count(f) > 1}
    check('02 thirty item selections load history without repeat downloads', not dupes, f'{len(reqs)} history requests for {len(set(reqs))} files; repeats: {dupes or "none"}')
    stuck = pg.evaluate("(()=>{const h=window.MT_HIST||{}; return Object.keys(h).length})()")
    check('03 history actually arrived', stuck > 0, f'{stuck} buckets loaded')

    # ---- B: a bucket that is half-written while we read it recovers on its own
    for bk in ['05', '13']:
        truncate(os.path.join(D, 'hist', f'b{bk}.js'))
    pg.evaluate("""()=>{ for (const b of ['5','13']) delete (window.MT_HIST||{})[b]; MT_DEBUG(); }""")
    pg.reload(); pg.wait_for_function("window.MTWS && MTWS.state().on && document.querySelectorAll('#ws .vr').length>0", timeout=60000)
    pg.wait_for_timeout(800)
    dmg = pg.evaluate("Object.keys(MTX.metrics).map(Number).filter(i=>[5,13].includes(i%64)).slice(0,4)")
    for i in dmg:
        pg.evaluate("i=>MTX.runCommand(MTX.tickOf(i)+' GP')", i); pg.wait_for_timeout(250)
    pg.wait_for_timeout(1200)
    check('04 a half-written history file is not accepted', pg.evaluate("[5,13].filter(b=>(window.MT_HIST||{})[String(b)]).length") == 0, 'neither bucket registered')
    for bk in ['05', '13']:                       # the collector finishes its write
        shutil.copy(os.path.join(GOOD, f'b{bk}.js'), os.path.join(D, 'hist', f'b{bk}.js'))
    t0 = time.time()
    ok = False
    while time.time() - t0 < 25:
        if pg.evaluate("[5,13].every(b=>(window.MT_HIST||{})[String(b)])"): ok = True; break
        pg.wait_for_timeout(500)
    check('05 it retries and recovers with no page reload', ok, f'both buckets loaded {time.time()-t0:.1f}s after the file was completed')
    log = pg.evaluate("JSON.parse(localStorage.getItem('mt.jserr')||'[]')")
    check('06 the Logs tab explains it instead of only "Script error."',
          any('was busy' in e['msg'] for e in log) and any(e.get('hint') for e in log if e['msg'].startswith('Script error')),
          [e['msg'][:60] for e in log if 'busy' in e['msg']][:1])

    # ---- B: a bucket that is missing retries a bounded number of times and then stops
    miss = os.path.join(D, 'hist', 'b37.js')
    os.remove(miss)
    pg.evaluate("()=>{ delete (window.MT_HIST||{})['37']; }")
    reqs.clear()
    i37 = pg.evaluate("Object.keys(MTX.metrics).map(Number).find(i=>i%64===37)")
    pg.evaluate("i=>MTX.runCommand(MTX.tickOf(i)+' GP')", i37)
    pg.wait_for_timeout(1000)
    early = len([r for r in reqs if 'b37' in r])
    pg.wait_for_timeout(32000)
    tries = len([r for r in reqs if 'b37' in r])
    check('07 a missing history file retries, then gives up instead of looping forever', 1 < tries <= 7, f'{tries} attempts in 33s (was {early} in the first second)')
    n_before = len([r for r in reqs if 'b37' in r])
    pg.wait_for_timeout(8000)
    check('08 no runaway background task afterwards', len([r for r in reqs if 'b37' in r]) == n_before, 'no further requests')
    shutil.copy(os.path.join(GOOD, 'b37.js'), miss)

    # ---- C: a failed data refresh must never replace good data
    items_before = pg.evaluate("Object.keys(MTX.metrics).length")
    sel_before = pg.evaluate("MTX.sel")
    truncate(os.path.join(D, 'data.js'), 0.45)    # launcher caught mid-write (the old, non-atomic way)
    pg.evaluate("MTUI && void 0")
    pg.wait_for_timeout(100)
    pg.evaluate("""async()=>{ await new Promise(r=>{ const s=document.createElement('script'); s.src='data.js?t='+Date.now();
        s.onload=()=>{s.remove();r()}; s.onerror=()=>{s.remove();r()}; document.body.appendChild(s); }); }""")
    pg.wait_for_timeout(1500)
    check('09 a half-written data.js leaves the loaded market untouched',
          pg.evaluate("Object.keys(MTX.metrics).length") == items_before and pg.evaluate("MTX.sel") == sel_before,
          f'{items_before} items before and after')

    # an empty data.js (launcher could not find the WoW files) must not blank the terminal
    open(os.path.join(D, 'data.js'), 'w').write('window.MIDAS_RAW = {"midas":"","farm":"","auctionator":"","loadedAt":"empty test"};')
    pg.evaluate("""async()=>{ await new Promise(r=>{ const s=document.createElement('script'); s.src='data.js?t='+Date.now();
        s.onload=()=>{s.remove();r()}; s.onerror=()=>{s.remove();r()}; document.body.appendChild(s); }); window.MT_RELOAD_TEST=1; }""")
    accepted = pg.evaluate("()=>MTX.loadRaw()")   # exactly what the 30-second poll calls
    pg.wait_for_timeout(1200)
    check('10 an empty data.js is refused, so the loaded market stays',
          accepted is False and pg.evaluate("Object.keys(MTX.metrics).length") == items_before,
          f'refresh refused ({accepted}), {pg.evaluate("Object.keys(MTX.metrics).length")} items still loaded')
    log2 = pg.evaluate("JSON.parse(localStorage.getItem('mt.jserr')||'[]')")
    check('11 and says so in the Logs tab', any('Keeping the data already loaded' in e['msg'] for e in log2),
          [e['msg'][:70] for e in log2 if 'Keeping' in e['msg']][:1])
    shutil.copy(os.path.join(GOOD, 'data.js'), os.path.join(D, 'data.js'))

    # a half-written api_data.js must not wipe auto-tracking either
    api_before = pg.evaluate("!!(MTX.S.api && MTX.S.api.auctions)")
    truncate(os.path.join(D, 'api_data.js'), 0.4)
    pg.evaluate("""async()=>{ await new Promise(r=>{ const s=document.createElement('script'); s.src='api_data.js?t='+Date.now();
        s.onload=()=>{s.remove();r()}; s.onerror=()=>{s.remove();r()}; document.body.appendChild(s); }); }""")
    pg.wait_for_timeout(1200)
    check('12 a half-written api_data.js leaves auto-tracking data in place',
          api_before and pg.evaluate("!!(MTX.S.api && MTX.S.api.auctions)"), 'snapshot still loaded')

    # ---- the terminal is still fully usable after all of that
    pg.evaluate("MTX.runCommand('FLIP')"); pg.wait_for_timeout(800)
    usable = pg.evaluate("document.querySelector('#bbody') && document.querySelector('#bbody').innerText.length > 50")
    pg.evaluate("MTX.runCommand('WS TRADER')"); pg.wait_for_timeout(600)
    rows = pg.evaluate("MTWS.state().rows(2).length")
    check('13 the terminal still works normally after every failure above', usable and rows == items_before, f'FLIP renders, grid holds {rows} rows')
    induced = [e for e in hard if any(t in e for t in ('Unexpected end of input', 'Unexpected token', 'Invalid or unexpected token'))]
    other = [e for e in hard if e not in induced]
    check('14 the only uncaught errors are the parse errors this test deliberately caused',
          not other, f'{len(induced)} induced parse errors (expected), {len(other)} others: {other[:3] or "none"}')
    b.close()

print(f"\n{sum(r['ok'] for r in R)}/{len(R)} passed")
json.dump(R, open(os.path.join(WORK, 'integrity-results.json'), 'w'), indent=1)
print('work dir:', WORK)
