/* Midas Terminal - workstation: numbered panels, workspaces, linked selection, command routing.
   CLASSIC is the untouched single-screen terminal (WS CLASSIC or Alt+0); the workstation never rewrites
   the classic settings - it keeps its own versioned keys: mt.ws (workspaces), mt.cmdh (command history),
   mt.wsalog (alert triggers seen). Prototype scope: TRADER layout. */
(function () {
'use strict';
const X = window.MTX, MT = window.MT; if (!X || !MT) return;
const $ = s => document.querySelector(s), esc = X.esc;
const KEY = 'mt.ws', VER = 1, RH = 20, NARROW = 1400;
const KINDS = { GRID: 'Market grid', DETAIL: 'Item detail', WATCH: 'Watchlist', MARKET: 'Market', ALERTS: 'Alerts', ACTIVITY: 'Activity', TAPE: 'Time & sales' };
const LINKS = ['A', 'B', 'C'];
const ITEMFN = ['DES', 'GP', 'GIP', 'BOOK'];
const GLOBALFN = ['HELP', 'THEME', 'UNIV'];
const ls = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage full or blocked */ } } };

// ------------------------------------------------------------------ workspaces (mt.ws)
const GDEF = () => ({ cols: ['ln', 'tk', 'nm', 'cur', 'd1', 'slope', 'fair', 'vs', 'qty', 'supply', 'days', 'sig', 'spark', 'sec'], w: {}, sort: [['val', -1]], q: '', sec: '', sig: '', minp: 0, univ: false });
function traderDef() {
  return { name: 'TRADER', L: null, R: null, B: null, bf: [0.9, 1.6, 1], NR: null, NB: null, ntab: 6, focus: 2,
    panels: [
      { n: 1, kind: 'MARKET', link: null },
      { n: 2, kind: 'GRID', link: 'A', grid: GDEF() },
      { n: 3, kind: 'DETAIL', link: 'A', tab: 'GP', tfG: '1M', tfI: '1D', item: null },
      { n: 4, kind: 'WATCH', link: 'A', wl: null },
      { n: 5, kind: 'ALERTS', link: null },
      { n: 6, kind: 'ACTIVITY', link: null, af: 'ALL' },
      { n: 7, kind: 'TAPE', link: 'A', only: false, item: null }] };
}
function validDef(d) { return d && Array.isArray(d.panels) && d.panels.length === 7 && d.panels.every((p, i) => p && p.n === i + 1 && (KINDS[p.kind] || p.kind === 'FN')); }
function load() {
  let v = null, raw = null;
  try { raw = localStorage.getItem(KEY); v = raw ? JSON.parse(raw) : null; } catch (e) { v = null; }
  if (raw && (!v || v.v !== VER || !v.list || typeof v.list !== 'object')) { try { localStorage.setItem(KEY + '.bad', raw); } catch (e) { /* ignore */ } v = null; }   // set aside, never thrown away
  if (!v) v = { v: VER, active: 'TRADER', list: {} };
  Object.keys(v.list).forEach(k => { if (!validDef(v.list[k])) delete v.list[k]; });
  if (!v.list.TRADER) v.list.TRADER = traderDef();
  Object.values(v.list).forEach(d => d.panels.forEach(p => { if (p.kind === 'FN') { p.kind = p.prev || 'GRID'; delete p.prev; } if (p.kind === 'GRID') p.grid = Object.assign(GDEF(), p.grid || {}); }));   // a classic function is never restored into a panel on start
  if (v.active !== 'CLASSIC' && !v.list[v.active]) v.active = 'TRADER';
  return v;
}
let WS = load(), saveT = 0;
const save = () => { clearTimeout(saveT); saveT = setTimeout(() => { saveT = 0; ls.set(KEY, WS); }, 500); };
const flush = () => { if (saveT) { clearTimeout(saveT); saveT = 0; ls.set(KEY, WS); } };
addEventListener('pagehide', flush); addEventListener('beforeunload', flush); document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
const D = () => WS.list[WS.active] || WS.list.TRADER || (WS.list.TRADER = traderDef());   // never undefined: CLASSIC has no entry of its own
const P = n => D().panels[n - 1];
const focused = () => P(D().focus || 2);
let alog = ls.get('mt.wsalog', []);
let cmdh = ls.get('mt.cmdh', []), hi = -1;

// ------------------------------------------------------------------ freshness (never call cached data LIVE)
function freshApi() {
  const S = X.S, now = Date.now() / 1000, lr = (window.MIDAS_STATUS || {}).lastRun || null;
  if (!S || !S.api) return { k: 'N/A', c: 'na', at: null, tip: 'No hourly auto-tracking data. Prices come from your in-game scans only.' };
  const snap = S.api.snapshotAt || S.api.updated, age = now - snap, ran = lr && lr.ts ? now - lr.ts : null;
  const k = age <= 70 * 60 && ran != null && ran <= 20 * 60 ? 'LIVE' : age <= 3 * 3600 ? 'RECENT' : age <= 24 * 3600 ? 'CACHED' : 'STALE';
  const tip = `Blizzard auction snapshot from ${new Date(snap * 1000).toLocaleString()}. ` + (ran != null ? `Collector last ran ${Math.round(ran / 60)} min ago. ` : 'Collector run time unknown. ') +
    'LIVE = newest hourly snapshot and the collector ran in the last 20 min; RECENT < 3 h; CACHED < 24 h; STALE older.';
  return { k, c: k.toLowerCase(), at: snap, tip };
}
function freshScan() {
  const S = X.S; if (!S) return { k: 'N/A', c: 'na', tip: 'No in-game scan loaded' };
  const days = MT.dayOfTs(Date.now() / 1000) - S.last;
  const k = days <= 1 ? 'RECENT' : days <= 3 ? 'CACHED' : 'STALE';
  return { k, c: k.toLowerCase(), day: S.last, tip: `Newest day of price data: ${MT.dayDate(S.last).toLocaleDateString()}. In-game scans are never shown as LIVE.` };
}
const hm = ts => new Date(ts * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
const asOf = () => { const f = freshApi(); return f.at ? `as of ${hm(f.at)} · ${f.k}` : `scan ${MT.dayDate(X.S.last).toLocaleDateString([], { month: 'short', day: 'numeric' })}`; };

// ------------------------------------------------------------------ DOM: enter / leave
const STAGE = ['fhead', 'idx', 'trade', 'markets', 'charts', 'page'];
let on = false, root = null, bar = null, stage = null, stash = null, els = {}, rt = {}, maxN = 0, narrow = false, lastS = null, busy = false, built = false;
function build() {
  if (built) return; built = true;
  stage = document.createElement('div'); stage.id = 'cstage';
  stash = document.createElement('div'); stash.id = 'cstash'; document.body.appendChild(stash);   // the classic screen waits here (hidden, still in the page) while no panel shows it
  bar = document.createElement('div'); bar.id = 'wsbar'; $('#fkeys').after(bar);
  root = document.createElement('div'); root.id = 'ws';
}
function enter(name) {
  build();
  if (name) WS.active = name;
  if (!on) {
    STAGE.forEach(id => stage.appendChild(document.getElementById(id))); stash.appendChild(stage);
    $('#banner').after(root); document.body.classList.add('ws'); on = true;
  }
  maxN = 0; layout(true); renderBar(); renderAllPanels(); save();
}
function leave(persist) {
  if (persist === undefined) persist = true;
  if (!on) { if (persist) { WS.active = 'CLASSIC'; save(); } return; }
  const ban = $('#banner'), nb = $('#newsbar');
  ban.before(document.getElementById('fhead'));
  ['idx', 'trade', 'markets', 'charts', 'page'].forEach(id => nb.before(document.getElementById(id)));
  root.remove(); stash.appendChild(stage); document.body.classList.remove('ws'); on = false;
  const h = D().panels.find(p => p.kind === 'FN'); if (h) { h.kind = h.prev; delete h.prev; }
  if (persist) { WS.active = 'CLASSIC'; save(); }   // a crash-fallback does not save, so the next start tries again
  renderBar(); X.renderAll();
}

// ------------------------------------------------------------------ layout
function layout(force) {
  const d = D(), nw = innerWidth < NARROW;
  if (!force && nw === narrow && root.childElementCount) { applySizes(); return; }
  narrow = nw; stash.appendChild(stage); root.innerHTML = ''; els = {};
  d.panels.forEach(p => { els[p.n] = panelEl(p); });
  if (!narrow) {
    root.className = 'wide';
    [[1, 'mk'], [2, 'g'], [3, 'd'], [4, 'wl']].forEach(([n, a]) => { els[n].style.gridArea = a; root.appendChild(els[n]); });
    const b = document.createElement('div'); b.className = 'wbot'; b.style.gridArea = 'b';
    [5, 6, 7].forEach(n => b.appendChild(els[n])); root.appendChild(b);
    handle(els[1], 'r', 'L'); handle(els[3], 'l', 'R'); handle(els[2], 'b', 'B'); handle(els[5], 'r', 'bf0'); handle(els[6], 'r', 'bf1');
  } else {
    root.className = 'narrow';
    els[2].style.gridArea = 'g'; els[3].style.gridArea = 'd'; root.appendChild(els[2]); root.appendChild(els[3]);
    const b = document.createElement('div'); b.className = 'wtabs'; b.style.gridArea = 'b';
    const tabs = [1, 4, 5, 6, 7]; if (!tabs.includes(d.ntab)) d.ntab = 6;
    b.innerHTML = `<div class="wtb">${tabs.map(n => `<button data-wsa="ntab:${n}" class="${d.ntab === n ? 'on' : ''}">${n} ${esc(title(P(n)))}</button>`).join('')}</div>`;
    tabs.forEach(n => { els[n].style.display = d.ntab === n ? '' : 'none'; b.appendChild(els[n]); });
    root.appendChild(b); handle(els[3], 'l', 'NR'); handle(els[2], 'b', 'NB');
  }
  applySizes(); markFocus();
}
function applySizes() {
  const d = D(), vh = root.clientHeight || innerHeight * 0.8, W = innerWidth;
  // sizes stay automatic (they scale with the screen) until you drag a divider or press Ctrl+Shift+arrows
  const auto = { L: clamp(W * 0.16, 260, 480), R: clamp(W * 0.26, 380, 760), B: clamp(vh * 0.24, 160, 360), NR: clamp(W * 0.3, 340, 520), NB: clamp(vh * 0.3, 150, 300) };
  const v = k => d[k] != null ? d[k] : auto[k];
  if (!narrow) {
    const L = clamp(v('L'), 200, 640), R = clamp(v('R'), 300, 960), B = clamp(v('B'), 110, vh * 0.65); if (d.L != null) d.L = L; if (d.R != null) d.R = R; if (d.B != null) d.B = B;
    root.style.gridTemplateColumns = `${L}px minmax(0,1fr) ${R}px`; root.style.gridTemplateRows = `minmax(0,1fr) ${B}px`;
    const b = root.querySelector('.wbot'); if (b) b.style.gridTemplateColumns = d.bf.map(f => `minmax(0,${f}fr)`).join(' ');
  } else {
    const NR = clamp(v('NR'), 300, Math.max(320, W - 420)), NB = clamp(v('NB'), 110, vh * 0.6); if (d.NR != null) d.NR = NR; if (d.NB != null) d.NB = NB;
    root.style.gridTemplateColumns = `minmax(0,1fr) ${NR}px`; root.style.gridTemplateRows = `minmax(0,1fr) ${NB}px`;
  }
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, +v || a));
const eff = k => { const d = D(); if (d[k] == null) { const el = { L: els[1], R: els[3], B: els[5] || els[6], NR: els[3], NB: root.querySelector('.wtabs') }[k]; const r = el ? el.getBoundingClientRect() : null; d[k] = r ? Math.round(/B$/.test(k) ? r.height : r.width) : 300; } return d[k]; };
function handle(el, side, key) { const h = document.createElement('i'); h.className = 'rz rz' + side; h.dataset.rz = key; el.appendChild(h); }
let drag = null;
document.addEventListener('pointerdown', e => {
  const h = e.target.closest && e.target.closest('#ws .rz'); if (!h) return;
  e.preventDefault(); const d = D(), k = h.dataset.rz;
  drag = { k, x: e.clientX, y: e.clientY, v: k.startsWith('bf') ? d.bf.slice() : eff(k), w: h.parentElement.parentElement.clientWidth };
  h.setPointerCapture(e.pointerId);
});
document.addEventListener('pointermove', e => {
  if (!drag) return; const d = D(), dx = e.clientX - drag.x, dy = e.clientY - drag.y, k = drag.k;
  if (k === 'L') d.L = drag.v + dx; else if (k === 'R' || k === 'NR') d[k] = drag.v - dx; else if (k === 'B' || k === 'NB') d[k] = drag.v - dy;
  else { const i = +k.slice(2), tot = drag.v.reduce((a, b) => a + b, 0), f = dx / drag.w * tot; d.bf[i] = Math.max(0.3, drag.v[i] + f); d.bf[i + 1] = Math.max(0.3, drag.v[i + 1] - f); }
  applySizes(); reflow();
});
document.addEventListener('pointerup', () => { if (drag) { drag = null; save(); reflow(true); } });
let rfT = 0;
function reflow(now) { cancelAnimationFrame(rfT); rfT = requestAnimationFrame(() => D().panels.forEach(p => { if (p.kind === 'GRID') gridPaint(p, true); if (p.kind === 'DETAIL' && now) drawDetail(p); })); if (now) setTimeout(() => D().panels.forEach(p => p.kind === 'DETAIL' && drawDetail(p)), 0); }
let rsT = 0; addEventListener('resize', () => { if (!on) return; clearTimeout(rsT); rsT = setTimeout(() => { const was = narrow; layout(false); if (was !== narrow) renderAllPanels(); else reflow(true); }, 120); });

// ------------------------------------------------------------------ panels
const title = p => p.kind === 'FN' ? 'Function' : KINDS[p.kind];
function panelEl(p) {
  const el = document.createElement('section'); el.className = 'wp'; el.dataset.n = p.n;
  el.innerHTML = `<h3><span class="no">${p.n}</span><b class="wt"></b><span class="ws2"></span><span class="sp"></span><span class="wa"></span></h3><div class="wpb"></div>`;
  return el;
}
function head(p, sub) {
  const el = els[p.n]; if (!el) return;
  const lk = p.link ? `<button class="lk lk${p.link}" data-wsa="link:${p.n}" title="Linked to group ${p.link}: selecting an item here updates the other ${p.link} panels, and they update this one. Click to change group or unlink.">${p.link}</button>` : `<button class="lk" data-wsa="link:${p.n}" title="Not linked: this panel ignores selections in other panels. Click to link it.">&#9675;</button>`;
  el.querySelector('.wt').textContent = p.kind === 'FN' ? (X.curFn().code + ' · classic') : KINDS[p.kind].toUpperCase();
  el.querySelector('.ws2').innerHTML = sub || '';
  el.querySelector('.wa').innerHTML = lk + (p.kind === 'FN' ? `<button data-wsa="unhost:${p.n}" title="Close the function and go back to ${esc(KINDS[p.prev] || '')}">&#10005;</button>` : `<button data-wsa="kind:${p.n}" title="Show something else in this panel">&#9662;</button>`) +
    `<button data-wsa="max:${p.n}" title="${maxN === p.n ? 'Restore (Esc)' : 'Maximize (Ctrl+Enter)'}">${maxN === p.n ? '&#10530;' : '&#10529;'}</button>`;
  el.classList.toggle('fn', p.kind === 'FN'); el.classList.toggle('max', maxN === p.n);
}
function showTab(n) {   // narrow screens: panels 1, 4-7 share the bottom row as tabs
  const d = D(); d.ntab = n;
  root.querySelectorAll('.wtb button').forEach(b => b.classList.toggle('on', b.dataset.wsa === 'ntab:' + n));
  [1, 4, 5, 6, 7].forEach(k => { if (els[k]) els[k].style.display = k === n ? '' : 'none'; });
  renderPanel(P(n)); save();
}
function markFocus() { const f = D().focus; Object.entries(els).forEach(([n, el]) => el.classList.toggle('foc', +n === f)); renderFootFocus(); }
function setFocus(n) {
  const d = D(); if (!P(n)) return; d.focus = n;
  if (narrow && [1, 4, 5, 6, 7].includes(n) && d.ntab !== n) showTab(n);
  markFocus(); save();
}
function renderAllPanels() {
  if (!on || !X.S) return; lastS = X.S;
  const g = firstOf('GRID'); if (g && g.link && !D().panels.some(q => q.link === g.link && q.item && X.metrics[q.item])) { const r0 = gridRows(g)[0]; if (r0) { D().panels.forEach(q => { if (q.link === g.link) q.item = r0.id; }); rt[g.n].cursor = 0; } }
  D().panels.forEach(renderPanel); renderBar();
}
function renderPanel(p) {
  if (!on || !els[p.n] || !X.S) return;
  const b = els[p.n].querySelector('.wpb');
  if (p.kind === 'FN') { head(p, ''); if (stage.parentElement !== b) { b.innerHTML = ''; b.appendChild(stage); } return; }
  if (stage.parentElement === b) stash.appendChild(stage);
  try { ({ GRID: rGrid, DETAIL: rDetail, WATCH: rWatch, MARKET: rMarket, ALERTS: rAlerts, ACTIVITY: rActivity, TAPE: rTape })[p.kind](p, b); }
  catch (e) { b.innerHTML = `<div class="wempty">This panel hit an error: ${esc(e.message)}. The rest of the terminal still works; WS CLASSIC switches back to the classic screen.</div>`; if (window.MT_logError) window.MT_logError('Workstation panel ' + p.n + ': ' + e.message); }
}
const spk = (vals, w, h) => { vals = (vals || []).filter(v => v != null); if (vals.length < 2) return ''; const lo = Math.min(...vals), r = (Math.max(...vals) - lo) || 1;
  return `<svg class="spk" width="${w}" height="${h}"><polyline points="${vals.map((v, i) => `${(i * (w - 2) / (vals.length - 1) + 1).toFixed(1)},${(h - 1 - (v - lo) / r * (h - 2)).toFixed(1)}`).join(' ')}" fill="none" stroke="var(--${vals[vals.length - 1] >= vals[0] ? 'up' : 'dn'})" stroke-width="1"/></svg>`; };
const pc = (v, inv) => v == null || !isFinite(v) ? '<span class="mut">–</span>' : `<span class="${Math.abs(v) < 0.0005 ? 'mut' : ((v > 0) !== !!inv ? 'up' : 'dn')}">${v > 0.0005 ? '&#9650;' : v < -0.0005 ? '&#9660;' : '&#8226;'} ${v > 0 ? '+' : ''}${(v * 100).toFixed(1)}%</span>`;
const tk = id => esc(X.tickOf(id)), nm = id => esc(X.nameOf(id));

// ---------------------------------------------------------------- GRID (virtual: only the rows on screen exist)
const SIGS = () => [...new Set(Object.values(X.metrics).map(m => MT.signal(m)[0]))].sort();
const GC = {
  ln: { h: '#', w: 46, v: (m, i) => i, f: (m, i) => `<span class="lnn">${i + 1})</span>`, ns: 1 },
  tk: { h: 'Ticker', w: 76, l: 1, v: m => X.tickOf(m.id), f: m => `<b class="tkr">${tk(m.id)}</b>` },
  nm: { h: 'Name', w: 220, l: 1, v: m => X.nameOf(m.id), f: m => `<span class="mut">${nm(m.id)}</span>` },
  cur: { h: 'Last', w: 86, v: m => m.cur, f: m => X.money(m.cur) },
  d1: { h: '1D', w: 76, v: m => m.d1, f: m => pc(m.d1) },
  slope: { h: 'Trend/day', w: 82, v: m => m.slope, f: m => pc(m.slope) },
  fair: { h: 'Fair', w: 86, v: m => m.fair, f: m => X.money(m.fair) },
  vs: { h: 'vs Fair', w: 78, v: m => m.fair ? m.cur / m.fair - 1 : null, f: m => pc(m.fair ? m.cur / m.fair - 1 : null, 1) },
  lo: { h: 'Range low', w: 86, v: m => m.lo, f: m => X.money(m.lo) },
  hi: { h: 'Range high', w: 86, v: m => m.hi, f: m => X.money(m.hi) },
  qty: { h: 'Listed', w: 70, v: m => m.qty, f: m => (m.qty || 0).toLocaleString() },
  val: { h: 'Listed value', w: 96, v: m => m.cur * m.qty, f: m => X.mtx(m.cur * m.qty) },
  supply: { h: 'Supply', w: 78, v: m => m.supply, f: m => pc(m.supply, 1) },
  days: { h: 'Days', w: 46, v: m => m.days, f: m => m.days },
  sig: { h: 'Signal', w: 120, l: 1, v: m => MT.signal(m)[0], f: m => { const [s, c] = MT.signal(m); return `<span class="${c}">${esc(s)}</span>`; } },
  spark: { h: 'Trend', w: 72, l: 1, ns: 1, f: m => spk(m.spark, 62, 14) },
  sec: { h: 'Sector', w: 64, l: 1, v: m => MT.sector(m.id) || '', f: m => `<span class="mut">${MT.sector(m.id) || '–'}</span>` },
  src: { h: 'Source', w: 70, l: 1, v: m => X.srcOf(m.id), f: m => `<span class="mut">${esc(X.srcOf(m.id))}</span>` },
};
const colW = (g, k) => g.w[k] || GC[k].w;
function gridRows(p) {
  const g = p.grid, r = rt[p.n] || (rt[p.n] = {}), key = JSON.stringify([g.q, g.sec, g.sig, g.minp, g.univ, g.sort, Object.keys(X.metrics).length, lastS && lastS.last, MT.universe]);
  if (r.key === key && r.rows && r.met === X.metrics) return r.rows;
  const q = g.q.trim().toLowerCase(), minp = g.minp * 10000;
  let rows = Object.values(X.metrics).filter(m => (!q || X.tickOf(m.id).toLowerCase().includes(q) || X.nameOf(m.id).toLowerCase().includes(q)) && (!g.sec || MT.sector(m.id) === g.sec) && (!g.sig || MT.signal(m)[0] === g.sig) && m.cur >= minp && (!g.univ || MT.inU(m)));
  const S = g.sort.length ? g.sort : [['val', -1]], acc = S.map(([k, d]) => [(GC[k] || GC.val).v, d]);
  rows.sort((a, b) => { for (const [v, d] of acc) { const x = v(a), y = v(b); if (x === y) continue; if (x == null) return 1; if (y == null) return -1; return (x < y ? -1 : 1) * d; } return a.id - b.id; });
  r.rows = rows; r.key = key; r.met = X.metrics; r.cursor = Math.min(r.cursor == null ? -1 : r.cursor, rows.length - 1);
  return rows;
}
function rGrid(p, b) {
  const g = p.grid, rows = gridRows(p), sigs = SIGS();
  head(p, `${rows.length.toLocaleString()} of ${Object.keys(X.metrics).length.toLocaleString()} items · ${esc(asOf())}`);
  b.className = 'wpb flexc';
  b.innerHTML = `<div class="wflt"><input class="wq" data-wsi="q:${p.n}" value="${esc(g.q)}" placeholder="filter: name or ticker" spellcheck="false">
    <select data-wsi="sec:${p.n}"><option value="">All sectors</option>${MT.SECTORS.filter(s => s[0] !== 'MIDAS').map(([k, l]) => `<option value="${k}" ${g.sec === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
    <select data-wsi="sig:${p.n}"><option value="">Any signal</option>${sigs.map(s => `<option ${g.sig === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>
    <label class="mut">Min <input class="wmin" data-wsi="minp:${p.n}" value="${g.minp || ''}" placeholder="0">g</label>
    <label class="mut" title="Only items in the universe filter (UNIV): liquid enough for movers and screens"><input type="checkbox" data-wsi="univ:${p.n}" ${g.univ ? 'checked' : ''}> UNIV</label>
    <span class="sp"></span><button class="wbtn" data-wsa="cols:${p.n}">Columns &#9662;</button><button class="wbtn" data-wsa="csv:${p.n}" title="Download every row that matches the filter (not just the ones on screen)">Export</button></div>
    <div class="vgw"><div class="vgv" data-vg="${p.n}"><div class="vgh"></div><div class="vgb"></div></div></div>`;
  const v = b.querySelector('.vgv'), r = rt[p.n];
  v.addEventListener('scroll', () => { if (!r.raf) r.raf = requestAnimationFrame(() => { r.raf = 0; gridPaint(p); }); });
  gridHead(p); gridPaint(p, true);
  if (r.scrollTop) v.scrollTop = r.scrollTop;
}
function gridHead(p) {
  const g = p.grid, v = els[p.n].querySelector('.vgv'); if (!v) return;
  const tot = g.cols.reduce((a, k) => a + colW(g, k), 0);
  v.style.setProperty('--gc', g.cols.map(k => colW(g, k) + 'px').join(' ')); v.style.setProperty('--gw', tot + 'px');
  v.querySelector('.vgh').innerHTML = g.cols.map(k => { const s = g.sort.findIndex(x => x[0] === k), c = GC[k];
    return `<div class="${c.l ? 'l' : ''}" data-wsa="${c.ns ? '' : 'sort:' + p.n + ':' + k}" title="${c.ns ? '' : 'Sort (Shift+click adds a second sort)'}">${esc(c.h)}${s >= 0 ? `<span class="so">${g.sort[s][1] > 0 ? '&#9650;' : '&#9660;'}${g.sort.length > 1 ? s + 1 : ''}</span>` : ''}<i class="cr" data-cr="${p.n}:${k}"></i></div>`; }).join('');
}
function gridPaint(p, measure) {
  const el = els[p.n]; if (!el) return; const v = el.querySelector('.vgv'); if (!v) return;
  const r = rt[p.n], rows = r.rows || gridRows(p), g = p.grid;
  if (measure || !r.vh) r.vh = v.clientHeight;
  const st = v.scrollTop; r.scrollTop = st;
  const a = Math.max(0, Math.floor(st / RH) - 8), z = Math.min(rows.length, a + Math.ceil(r.vh / RH) + 16);
  const body = v.querySelector('.vgb'); body.style.height = rows.length * RH + 'px';
  const selId = p.item;
  let h = '';
  for (let i = a; i < z; i++) { const m = rows[i];
    h += `<div class="vr${i === r.cursor ? ' cur' : ''}${m.id === selId ? ' sel' : ''}" style="top:${i * RH}px" data-id="${m.id}" data-wrow="${p.n}:${i}">${g.cols.map(k => `<div${GC[k].l ? ' class="l"' : ''}>${GC[k].f(m, i)}</div>`).join('')}</div>`; }
  body.innerHTML = h;
  r.a = a; r.z = z;
}
function gridMove(p, to, broadcast) {
  const r = rt[p.n], rows = r.rows || []; if (!rows.length) return;
  r.cursor = Math.max(0, Math.min(rows.length - 1, to));
  const v = els[p.n].querySelector('.vgv'), y = r.cursor * RH, hh = 22;
  if (y < v.scrollTop) v.scrollTop = y; else if (y + RH > v.scrollTop + r.vh - hh) v.scrollTop = y + RH - r.vh + hh;
  if (broadcast) pick(p, rows[r.cursor].id); else gridPaint(p);
}
function gridCsv(p) {
  const g = p.grid, rows = gridRows(p), cols = g.cols.filter(k => k !== 'spark');
  const txt = h => { const d = document.createElement('div'); d.innerHTML = h; return d.textContent.replace(/[▲▼•]\s?/g, '').trim(); };
  const q = s => /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  const csv = [cols.map(k => q(GC[k].h)).join(','), ...rows.map((m, i) => cols.map(k => q(String(txt(String(GC[k].f(m, i)))))).join(','))].join('\r\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `midas-grid-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); X.flash(`Exported ${rows.length.toLocaleString()} rows: ${a.download}`);
  return csv;
}
function colsPop(p, btn) {
  const g = p.grid, pop = $('#wspop');
  pop.innerHTML = `<div class="ph2">Columns · panel ${p.n}</div>` + Object.keys(GC).filter(k => k !== 'ln').map(k => `<label><input type="checkbox" data-wsi="col:${p.n}:${k}" ${g.cols.includes(k) ? 'checked' : ''}> ${esc(GC[k].h)}</label>`).join('') +
    `<button class="wbtn" data-wsa="colreset:${p.n}">Default columns</button>`;
  showPop(btn);
}
function showPop(btn) { const pop = $('#wspop'), r = btn.getBoundingClientRect(); pop.classList.add('show'); const w = pop.offsetWidth; pop.style.left = Math.max(4, Math.min(r.right - w, innerWidth - w - 6)) + 'px'; pop.style.top = (r.bottom + 2) + 'px'; }
const hidePop = () => { const p = $('#wspop'); if (p) p.classList.remove('show'); };
let crDrag = null;
document.addEventListener('pointerdown', e => {
  const c = e.target.closest && e.target.closest('#ws .cr'); if (!c) return; e.preventDefault(); e.stopPropagation();
  const [n, k] = c.dataset.cr.split(':'), p = P(+n); crDrag = { p, k, x: e.clientX, w: colW(p.grid, k) }; c.setPointerCapture(e.pointerId);
}, true);
document.addEventListener('pointermove', e => { if (!crDrag) return; crDrag.p.grid.w[crDrag.k] = Math.max(34, Math.round(crDrag.w + e.clientX - crDrag.x)); gridHead(crDrag.p); gridPaint(crDrag.p); });
document.addEventListener('pointerup', () => { if (crDrag) { crDrag = null; save(); } }, true);

// ---------------------------------------------------------------- DETAIL
function rDetail(p, b) {
  const id = p.item && X.metrics[p.item] ? p.item : null;
  b.className = 'wpb flexc';
  if (!id) { head(p, ''); b.innerHTML = `<div class="wempty">No item loaded. Click a row in a linked panel, or type a ticker and Enter (for example <code>RUNE</code> or <code>RUNE GP</code>).</div>`; return; }
  const m = X.metrics[id], [sig, sc] = MT.signal(m), tab = p.tab || 'GP', tfs = tab === 'GIP' ? ['1D', '3D'] : ['1W', '1M', '3M', 'All'], tf = tab === 'GIP' ? p.tfI : p.tfG;
  head(p, `${tk(id)} · ${esc(asOf())}`);
  const kv = [['Fair', X.money(m.fair)], ['vs fair', pc(m.fair ? m.cur / m.fair - 1 : null, 1)], ['Range', X.money(m.lo) + ' – ' + X.money(m.hi)], ['Listed', (m.qty || 0).toLocaleString()],
    ['Supply vs avg', pc(m.supply, 1)], ['Trend/day', pc(m.slope)], ['Days of data', m.days], ['Signal', `<span class="${sc}">${esc(sig)}</span>`]];
  const tabs = ITEMFN.map(t => `<button class="${t === tab ? 'on' : ''}" data-wsa="dtab:${p.n}:${t}">${t}</button>`).join('') + '<span class="sp"></span>' +
    (tab === 'GP' || tab === 'GIP' || tab === 'DES' ? tfs.map(t => `<button class="${t === tf ? 'on' : ''}" data-wsa="dtf:${p.n}:${t}">${t}</button>`).join('') : '');
  let main;
  if (tab === 'BOOK') {
    const bk = X.bookOf(id).slice(0, 40), mx = Math.max(1, ...bk.map(x => x[1]));
    main = bk.length ? `<div class="wsub">Cheapest listings · Blizzard snapshot ${X.S.api ? hm(X.S.api.snapshotAt || X.S.api.updated) : ''}</div><div class="wscroll"><table class="wt2"><thead><tr><th>Price</th><th>Qty</th><th></th></tr></thead><tbody>${bk.map(([pr, q]) => `<tr><td>${X.money(pr)}</td><td>${q.toLocaleString()}</td><td class="l"><div class="dbar" style="width:${Math.max(2, q / mx * 100).toFixed(0)}%"></div></td></tr>`).join('')}</tbody></table></div>`
      : '<div class="wempty">No order book: the listing-by-price view needs hourly auto-tracking.</div>';
  } else main = `<div class="wch"><canvas data-dch="${p.n}"></canvas></div>`;
  b.innerHTML = `<div class="dh"><b class="tkr big">${tk(id)}</b> <span class="mut">${nm(id)}</span><span class="sp"></span><b class="big">${X.money(m.cur)}</b> ${pc(m.d1)}</div>
    <div class="dkv">${kv.map(([k, v]) => `<span>${k}</span><b>${v}</b>`).join('')}</div><div class="dtabs">${tabs}</div>${main}`;
  X.ensureHist(id);
  requestAnimationFrame(() => drawDetail(p));
}
function drawDetail(p) {
  const el = els[p.n]; if (!el || p.kind !== 'DETAIL') return; const cv = el.querySelector('canvas[data-dch]'); if (!cv || !p.item || !X.metrics[p.item]) return;
  const tf = p.tab === 'GIP' ? p.tfI : p.tfG;
  try { X.drawChartOn(cv, p.item, { tf, ctype: X.ctype, ov: Object.assign({}, X.ov, { rsi: false, macd: false }), legend: false }); } catch (e) { if (window.MT_logError) window.MT_logError('Workstation chart: ' + e.message); }
}

// ---------------------------------------------------------------- WATCH
function rWatch(p, b) {
  const W = X.wls, mw = (X.M && X.M.watch) || [], all = () => Object.values(X.metrics).filter(MT.inU);
  const opts = [...Object.keys(W.lists), ...(mw.length ? ['Midas watch'] : [])], dyn = { '@gain': 'Gainers (UNIV)', '@lose': 'Losers (UNIV)', '@sq': 'Squeeze: supply falling (UNIV)' };
  let name = p.wl && (opts.includes(p.wl) || dyn[p.wl]) ? p.wl : W.active;
  if (!p.wl && !(W.lists[name] || []).some(id => X.metrics[id]) && mw.length) name = 'Midas watch';
  const ids = name === '@gain' ? all().sort((a, b) => b.d1 - a.d1).slice(0, 80).map(m => m.id) : name === '@lose' ? all().sort((a, b) => a.d1 - b.d1).slice(0, 80).map(m => m.id)
    : name === '@sq' ? all().filter(m => m.days >= 3).sort((a, b) => a.supply - b.supply).slice(0, 80).map(m => m.id) : (name === 'Midas watch' ? mw : (W.lists[name] || [])).filter(id => X.metrics[id]);
  head(p, `${ids.length} items`);
  b.className = 'wpb flexc';
  b.innerHTML = `<div class="wflt"><select data-wsi="wl:${p.n}">${opts.map(k => `<option ${k === name ? 'selected' : ''}>${esc(k)}</option>`).join('')}${Object.entries(dyn).map(([k, l]) => `<option value="${k}" ${k === name ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select><span class="mut">Add or remove: right-click any row</span></div>
    <div class="wscroll"><table class="wt2"><thead><tr><th></th><th class="l">Ticker</th><th>Last</th><th>1D</th><th class="l">Trend</th></tr></thead><tbody>${ids.map((id, i) => { const m = X.metrics[id];
      return `<tr data-id="${id}" data-wrow="${p.n}:${i}" class="${id === p.item ? 'sel' : ''}${i === (rt[p.n] || {}).cursor ? ' cur' : ''}"><td class="lnn">${i + 1})</td><td class="l"><b class="tkr">${tk(id)}</b></td><td>${X.money(m.cur)}</td><td>${pc(m.d1)}</td><td class="l">${spk(m.spark, 50, 12)}</td></tr>`; }).join('') || '<tr><td colspan="5" class="mut l">This watchlist is empty.</td></tr>'}</tbody></table></div>`;
  (rt[p.n] = rt[p.n] || {}).ids = ids;
}

// ---------------------------------------------------------------- MARKET
function rMarket(p, b) {
  const IX = X.IX, B = MT.breadth(X.metrics), tot = (B.adv + B.dec + B.unch) || 1;
  head(p, esc(asOf()));
  b.className = 'wpb';
  b.innerHTML = `<table class="wt2"><thead><tr><th class="l">Index</th><th>Last</th><th>1D</th><th class="l">Trend</th><th>Items</th></tr></thead><tbody>${MT.SECTORS.filter(([k]) => IX[k]).map(([k, l]) =>
      `<tr data-wsec="${k}" title="${esc(l)} index: chain-linked daily, base 100. Click to open the sector page."><td class="l"><b class="tkr">${k}</b></td><td>${IX[k].v.toFixed(2)}</td><td>${pc(IX[k].chg)}</td><td class="l">${spk(IX[k].ser.map(x => x[1]), 60, 12)}</td><td class="mut">${IX[k].n}</td></tr>`).join('')}</tbody></table>
    <div class="brd" title="Items in the universe (UNIV) that are up, flat and down today"><span style="width:${(B.adv / tot * 100).toFixed(1)}%;background:var(--up)"></span><span style="width:${(B.unch / tot * 100).toFixed(1)}%;background:var(--ln)"></span><span style="width:${(B.dec / tot * 100).toFixed(1)}%;background:var(--dn)"></span></div>
    <div class="dkv k2"><span>Advancing / declining</span><b><span class="up">${B.adv.toLocaleString()}</span> / <span class="dn">${B.dec.toLocaleString()}</span></b><span>At range high / low</span><b>${B.hi} / ${B.lo}</b><span>Listed value</span><b>${X.mtx(B.cap)}</b></div>`;
}

// ---------------------------------------------------------------- ALERTS
function rAlerts(p, b) {
  const A = X.alerts, PA = X.palerts, met = X.metrics;
  const hit = a => { const m = met[a.id]; return m && (a.op === 'below' ? m.cur <= a.price : m.cur >= a.price); };
  head(p, `${A.length + PA.length} set · ${A.filter(hit).length} met now`);
  b.className = 'wpb';
  b.innerHTML = (A.length || PA.length ? `<table class="wt2"><thead><tr><th class="l">Alert</th><th>Target</th><th>Now</th><th class="l">Status</th></tr></thead><tbody>
      ${A.map(a => { const m = met[a.id]; return `<tr data-id="${a.id}"><td class="l"><b class="tkr">${tk(a.id)}</b> ${a.op}</td><td>${X.money(a.price)}</td><td>${m ? X.money(m.cur) : '–'}</td><td class="l">${hit(a) ? '<b class="up">MET</b>' : '<span class="mut">waiting</span>'}</td></tr>`; }).join('')}
      ${PA.map(a => `<tr><td class="l" colspan="3">${X.palertLabel(a)}</td><td class="l mut">profit alert</td></tr>`).join('')}</tbody></table>`
    : `<div class="wempty">No alerts set on this computer.<br><code>ALERT RUNE &lt; 4.5</code> price alert · <code>ALERT FLIP 20</code> profit alert</div>`) +
    `<div class="wsub">Triggered (seen by this terminal)</div>` + (alog.length ? `<table class="wt2"><tbody>${alog.slice(0, 30).map(x => `<tr${x.id ? ` data-id="${x.id}"` : ''}><td class="l mut">${new Date(x.ts * 1000).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })}</td><td class="l">${esc(x.txt)}</td></tr>`).join('')}</tbody></table>` : '<div class="wempty">None yet.</div>') +
    `<div class="wfoot"><button class="wbtn" data-wsa="fn:${p.n}:ALRT">Manage alerts (ALRT)</button></div>`;
}

// ---------------------------------------------------------------- ACTIVITY: every row says where it came from
const AT = { COLL: ['COLL', 'Collector event (from status.js, written by the collector on your PC)'], GEN: ['GEN', 'Generated headline: computed from price data, not news from anywhere else'], IMPT: ['IMPT', 'Market data you imported'], ERR: ['ERR', 'Error from the collector or the dashboard'], ALERT: ['ALERT', 'An alert you set was met'] };
function activityRows() {
  const st = window.MIDAS_STATUS || {}, lr = st.lastRun, S = X.S, out = [];
  if (lr && lr.ts) out.push({ ts: lr.ts, t: 'COLL', h: `Collector run ${lr.ok ? 'OK' : 'FAILED'}${lr.auctions ? ' · ' + lr.auctions.toLocaleString() + ' auctions' : ''}${lr.houses ? ' · house ' + esc(lr.houses) : ''}${lr.seconds ? ' · ' + lr.seconds + ' s' : ''}${lr.ok ? '' : ' · ' + esc(lr.msg || '')}` });
  if (S && S.api && S.api.snapshotAt) out.push({ ts: S.api.snapshotAt, t: 'COLL', h: `Blizzard auction snapshot published${S.api.auctions ? ' · ' + S.api.auctions.toLocaleString() + ' auctions' : ''}` });
  X.allErrors().slice(0, 30).forEach(e => out.push({ ts: e.ts, t: 'ERR', h: `<span class="dn">${esc(e.src || '')}</span> ${esc(e.msg)}${e.hint ? ` <span class="mut">${esc(e.hint)}</span>` : ''}` }));
  (X.imports || []).forEach(x => out.push({ ts: Math.floor((x.added || 0) / (x.added > 1e11 ? 1000 : 1)), t: 'IMPT', h: `Imported ${esc(x.file)} (${x.kind === 'atr' ? 'Auctionator' : 'Midas'}, ${(x.info && x.info.items || 0).toLocaleString()} items) - prices only` }));
  alog.forEach(x => out.push({ ts: x.ts, t: 'ALERT', h: esc(x.txt), id: x.id }));
  const gts = S && S.api ? (S.api.snapshotAt || S.api.updated) : null;
  try { X.newsItems().slice(0, 40).forEach(n => out.push({ ts: gts, t: 'GEN', h: n.h, id: n.id })); } catch (e) { /* no headlines without data */ }
  return out.sort((a, b) => (b.ts || 0) - (a.ts || 0));
}
function rActivity(p, b) {
  const rows = activityRows(), f = p.af || 'ALL', shown = f === 'ALL' ? rows : rows.filter(r => r.t === f);
  head(p, `${shown.length} rows`);
  b.className = 'wpb flexc';
  b.innerHTML = `<div class="wflt">${['ALL', 'COLL', 'GEN', 'IMPT', 'ERR', 'ALERT'].map(k => `<button class="chip2 ${k === f ? 'on' : ''}" data-wsa="af:${p.n}:${k}" title="${k === 'ALL' ? 'Everything' : AT[k][1]}">${k}</button>`).join('')}</div>
    <div class="wscroll">${shown.map(r => `<div class="ev"${r.id ? ` data-id="${r.id}"` : ''}><span class="et">${r.ts ? hm(r.ts) : '--:--'}</span><span class="tag t${r.t}" title="${AT[r.t][1]}">${r.t}</span> ${r.h}</div>`).join('') || '<div class="wempty">Nothing to show.</div>'}</div>`;
}

// ---------------------------------------------------------------- TAPE (estimated)
function rTape(p, b) {
  const tape = X.S.tape || [], only = p.only && p.item, rows = (only ? tape.filter(t => t.id === p.item) : tape).slice(0, 300);
  head(p, `<span class="warn">ESTIMATED</span> · 24h`);
  b.className = 'wpb flexc';
  if (!tape.length) { b.innerHTML = '<div class="wempty">Time and sales needs hourly auto-tracking. It fills in after the second Blizzard snapshot.</div>'; return; }
  b.innerHTML = `<div class="wflt"><label class="mut"><input type="checkbox" data-wsi="only:${p.n}" ${p.only ? 'checked' : ''}> Only ${p.item ? tk(p.item) : 'the linked item'}</label><span class="mut" title="Listings that vanished between hourly snapshots at or near the lowest price are counted as sales. Some were cancelled or expired. These are not confirmed transactions.">estimates, not confirmed sales &#9432;</span></div>
    <div class="wscroll"><table class="wt2"><thead><tr><th class="l">Time</th><th class="l">Ticker</th><th>Units</th><th>Avg</th><th>Value</th></tr></thead><tbody>${rows.map((t, i) => `<tr data-id="${t.id}" data-wrow="${p.n}:${i}"><td class="l mut">${hm(t.ts)}</td><td class="l"><b class="tkr">${tk(t.id)}</b></td><td>${t.units.toLocaleString()}</td><td>${X.money(t.value / t.units)}</td><td>${X.money(t.value)}</td></tr>`).join('') || '<tr><td colspan="5" class="l mut">No estimated sales for this item in the last 24 hours.</td></tr>'}</tbody></table></div>`;
}

// ------------------------------------------------------------------ linking
function pick(src, id) {   // a panel picked an item: it and every panel in its link group follow
  id = +id; if (!X.metrics[id]) return;
  src.item = id; setItem(src, id);
  if (src.link) D().panels.forEach(q => { if (q !== src && q.link === src.link) setItem(q, id); });
  save();
}
function setItem(q, id) {
  q.item = id;
  if (q.kind === 'GRID') { const r = rt[q.n]; if (r && r.rows) { const i = r.rows.findIndex(m => m.id === id); if (i >= 0) r.cursor = i; } gridPaint(q); }
  else if (q.kind === 'DETAIL' || q.kind === 'WATCH' || q.kind === 'TAPE') renderPanel(q);
  else if (q.kind === 'FN') { busy = true; try { X.setSel(id); if (X.view === 'trade' && !X.full) X.select(id); } finally { busy = false; } }
}
const firstOf = (kind, grp) => D().panels.find(q => q.kind === kind && (grp === undefined || q.link === grp));

// ------------------------------------------------------------------ hosting classic functions in a panel
function hostIn(p) {
  if (p.kind === 'FN') return;
  const h = D().panels.find(q => q.kind === 'FN');
  if (h) { h.kind = h.prev; delete h.prev; renderPanel(h); }
  p.prev = p.kind; p.kind = 'FN'; renderPanel(p); save();
}
function unhost(p) { if (p.kind !== 'FN') return; p.kind = p.prev || 'GRID'; delete p.prev; if (maxN === p.n) maxN = 0; renderPanel(p); save(); }

// ------------------------------------------------------------------ hooks called by ui.js
const API = {
  on: () => on,
  afterRender() {
    if (!on) return;
    const h = D().panels.find(q => q.kind === 'FN'); if (h) head(h, '');
    if (X.S && X.S !== lastS) renderAllPanels(); else renderBar();
  },
  histLoaded(ids) { if (!on) return; const s = new Set(ids.map(Number)); D().panels.forEach(q => { if (q.kind === 'DETAIL' && s.has(q.item)) renderPanel(q); if (q.kind === 'GRID') { delete (rt[q.n] || {}).key; gridRows(q); gridPaint(q); } }); },
  classicSel(id) { if (!on || busy) return; const h = D().panels.find(q => q.kind === 'FN'); if (h && h.link) { busy = true; try { D().panels.forEach(q => { if (q !== h && q.link === h.link) setItem(q, id); }); } finally { busy = false; } } },
  alertHits(fresh, list) {
    const now = Math.floor(Date.now() / 1000); list.filter(x => fresh.includes(x.k)).forEach(x => alog.unshift({ ts: now, txt: x.txt, id: x.id }));
    alog = alog.slice(0, 50); ls.set('mt.wsalog', alog);
    if (on) D().panels.forEach(q => { if (q.kind === 'ALERTS' || q.kind === 'ACTIVITY') renderPanel(q); });
  },
  fn(code, id) {   // a classic function is about to run (from a key, a click or a command)
    if (busy || GLOBALFN.includes(code)) { if (code === 'HELP') setTimeout(addHelp, 0); return false; }
    const f = focused();
    if (ITEMFN.includes(code) && f.kind !== 'FN') {
      const tgt = f.kind === 'DETAIL' ? f : (f.link && firstOf('DETAIL', f.link)) || firstOf('DETAIL');
      const iid = id != null ? +id : (tgt && tgt.item) || f.item || X.sel;
      if (tgt && iid && X.metrics[iid]) { tgt.tab = code; if (code === 'GIP' && !['1D', '3D'].includes(tgt.tfI)) tgt.tfI = '1D'; pick(tgt, iid); renderPanel(tgt); if (maxN && maxN !== tgt.n) { maxN = 0; layout(true); renderAllPanels(); } return true; }
    }
    hostIn(f); return false;
  },
  route(t) {   // commands that only exist in the workstation
    const U = t.trim().toUpperCase(), w = U.split(/\s+/), f = focused();
    if (/^\d{1,4}$/.test(U) && f.kind !== 'FN') {
      const n = +U;
      if (f.kind === 'GRID') { const rows = gridRows(f); if (n < 1 || n > rows.length) { X.flash('No line ' + n + ' in panel ' + f.n); return true; } gridMove(f, n - 1, true); return true; }
      if (f.kind === 'WATCH' || f.kind === 'TAPE') { const row = els[f.n].querySelector(`[data-wrow="${f.n}:${n - 1}"]`); if (!row) { X.flash('No line ' + n + ' in panel ' + f.n); return true; } pick(f, +row.dataset.id); return true; }
      X.flash(`Panel ${f.n} has no numbered lines`); return true;
    }
    if (w[0] === 'WS' || w[0] === 'WORKSPACE') return wsCmd(w.slice(1), t.trim().split(/\s+/).slice(1));
    if (w[0] === 'PNL') return pnlCmd(w.slice(1));
    if (w[0] === 'LINK') { const n = +w[1], g = w[2]; if (!P(n) || !(LINKS.includes(g) || g === 'OFF')) { X.flash('Use LINK <panel 1-7> <A|B|C|OFF>'); return true; } P(n).link = g === 'OFF' ? null : g; renderPanel(P(n)); save(); X.flash(`Panel ${n} ${g === 'OFF' ? 'unlinked' : 'linked to ' + g}`); return true; }
    if (w[0] === 'SRCH' || w[0] === 'SEARCH') {
      const g = f.kind === 'GRID' ? f : firstOf('GRID'); if (!g) { X.flash('No market grid in this workspace: PNL ' + f.n + ' GRID adds one'); return true; }
      g.grid.q = t.trim().split(/\s+/).slice(1).join(' '); setFocus(g.n); renderPanel(g); save(); return true;
    }
    if (U === 'COLS') { const g = f.kind === 'GRID' ? f : firstOf('GRID'); if (!g) { X.flash('No market grid in this workspace'); return true; } setFocus(g.n); colsPop(g, els[g.n].querySelector('[data-wsa^="cols"]')); return true; }
    if (U === 'WATCHLIST' || U === 'ACTIVITY') { const k = U === 'WATCHLIST' ? 'WATCH' : 'ACTIVITY', q = firstOf(k); if (q) { setFocus(q.n); renderPanel(q); } else { f.kind = k; renderPanel(f); save(); } return true; }
    if (U === 'MARKET') { X.runFn('MKTS'); return true; }
    if (w[0] === 'HISTORY') { X.runCommand(w.length > 1 ? t.trim().split(/\s+/).slice(1).join(' ') + ' HP' : 'HP'); return true; }
    return false;
  },
  menu(k, id) {   // right-click menu in the workstation
    if (k === 'open' || k === 'chart') { const f = focused(), tgt = f.kind === 'DETAIL' ? f : (f.link && firstOf('DETAIL', f.link)) || firstOf('DETAIL'); if (!tgt || !X.metrics[id]) return false; tgt.tab = k === 'chart' ? 'GP' : 'DES'; pick(tgt, id); renderPanel(tgt); return true; }
    if (k === 'ts') { const q = firstOf('TAPE'); if (!q) return false; q.only = true; pick(q, id); renderPanel(q); setFocus(q.n); return true; }
    if (k === 'alert' || k === 'palert') { hostIn(focused()); return false; }
    return false;
  },
  state: () => ({ on, active: WS.active, focus: D().focus, maxN, narrow, panels: D().panels.map(p => ({ n: p.n, kind: p.kind, prev: p.prev, link: p.link, item: p.item })), rt, WS, csv: n => gridCsv(P(n)), rows: n => gridRows(P(n)), stageIn: stage && stage.parentElement && stage.parentElement.parentElement && stage.parentElement.parentElement.dataset.n }),
};
window.MTWS = API;

function wsCmd(w, raw) {
  const a = w[0] || '', nm2 = (raw.slice(1).join(' ') || '').toUpperCase();
  if (!a || a === 'LIST') { X.flash('Workspaces: CLASSIC, ' + Object.keys(WS.list).join(', ') + ' · now ' + WS.active); return true; }
  if (a === 'CLASSIC') { leave(); X.flash('CLASSIC screen. WS TRADER (or Alt+1) goes back to the workstation'); return true; }
  if (a === 'SAVE') { if (!nm2 || nm2 === 'CLASSIC' || !/^[A-Z0-9_-]{1,16}$/.test(nm2)) { X.flash('Use WS SAVE <name>: letters, digits, - or _'); return true; } if (!on) { X.flash('Switch to a workstation first (WS TRADER)'); return true; } const c = JSON.parse(JSON.stringify(D())); c.name = nm2; c.panels.forEach(p => { if (p.kind === 'FN') { p.kind = p.prev; delete p.prev; } }); WS.list[nm2] = c; WS.active = nm2; enter(); X.flash('Saved workspace ' + nm2); return true; }
  if (a === 'DEL') { if (!WS.list[nm2] || nm2 === 'TRADER') { X.flash(nm2 === 'TRADER' ? 'TRADER is built in: WS RESET restores it' : 'No workspace ' + nm2); return true; } delete WS.list[nm2]; if (WS.active === nm2) { if (on) enter('TRADER'); else WS.active = 'CLASSIC'; } save(); renderBar(); X.flash('Deleted workspace ' + nm2); return true; }
  if (a === 'RESET') { const k = on ? WS.active : 'TRADER'; const t = traderDef(); t.name = k; WS.list[k] = t; rt = {}; enter(k); X.flash('Workspace ' + k + ' reset to its defaults'); return true; }
  if (WS.list[a]) { enter(a); return true; }
  X.flash('No workspace ' + a + '. WS LIST shows them'); return true;
}
function pnlCmd(w) {
  const a = w[0], n = +w[1] || +w[0], d = D();
  if (a === 'MAX') { if (!P(n)) { X.flash('Use PNL MAX <1-7>'); return true; } toggleMax(n); return true; }
  if (a === 'RESET') { if (!P(n)) { X.flash('Use PNL RESET <1-7>'); return true; } const p = P(n); if (p.kind === 'FN') unhost(p); else { const t = traderDef().panels[n - 1]; d.panels[n - 1] = t; delete rt[n]; layout(true); renderAllPanels(); } save(); return true; }
  if (a === 'SWAP') { const x = +w[1], y = +w[2]; if (!P(x) || !P(y) || x === y) { X.flash('Use PNL SWAP <a> <b>'); return true; } const A = d.panels[x - 1], B = d.panels[y - 1]; d.panels[x - 1] = Object.assign(B, { n: x }); d.panels[y - 1] = Object.assign(A, { n: y }); rt = {}; maxN = 0; layout(true); renderAllPanels(); save(); return true; }
  if (/^\d$/.test(a) && w[1] && KINDS[w[1]]) { const p = P(+a); if (!p) { X.flash('No panel ' + a); return true; } if (p.kind === 'FN') unhost(p); p.kind = w[1]; if (p.kind === 'GRID') p.grid = Object.assign(GDEF(), p.grid || {}); delete rt[p.n]; renderPanel(p); save(); return true; }
  if (/^\d$/.test(a) && !w[1]) { setFocus(+a); return true; }
  X.flash('PNL <n> · PNL <n> ' + Object.keys(KINDS).join('|') + ' · PNL MAX <n> · PNL SWAP <a> <b> · PNL RESET <n>'); return true;
}
function toggleMax(n) { maxN = maxN === n ? 0 : n; if (maxN) setFocus(n); if (narrow && maxN && [1, 4, 5, 6, 7].includes(n)) D().ntab = n; layout(true); renderAllPanels(); if (P(n) && P(n).kind === 'FN') X.renderAll(); }

// ------------------------------------------------------------------ bar: workspaces + data freshness
function renderBar() {
  if (!bar) return;
  const a = freshApi(), s = freshScan(), names = Object.keys(WS.list);
  bar.innerHTML = `<button class="wsk ${!on ? 'on' : ''}" data-wsa="ws:CLASSIC" title="The classic single-screen terminal (Alt+0)">0 CLASSIC</button>` +
    names.map((k, i) => `<button class="wsk ${on && WS.active === k ? 'on' : ''}" data-wsa="ws:${esc(k)}" title="Alt+${i + 1}">${i + 1} ${esc(k)}</button>`).join('') +
    `<span class="sp"></span>${on ? `<span class="mut" id="wsfoc"></span>` : ''}<span class="fr ${a.c}" title="${esc(a.tip)}">API ${a.at ? hm(a.at) + ' · ' : ''}${a.k}</span><span class="fr ${s.c}" title="${esc(s.tip)}">SCAN ${X.S ? MT.dayDate(X.S.last).toLocaleDateString([], { month: 'short', day: 'numeric' }) + ' · ' : ''}${s.k}</span>`;
  renderFootFocus();
}
function renderFootFocus() { const e = $('#wsfoc'); if (e && on) { const f = focused(); e.textContent = `focus ${f.n} ${f.kind === 'FN' ? X.curFn().code : f.kind} · Ctrl+1-7 panels · Ctrl+Enter max · F1 help`; } }
setInterval(() => { if (bar) renderBar(); }, 60000);
function addHelp() {
  const hb = $('#helpbox'); if (!hb || !on || hb.querySelector('.wshelp')) return;
  hb.insertAdjacentHTML('afterbegin', `<div class="wshelp"><h3>Workstation</h3><table class="t"><tbody>
    <tr><td class="l"><code>WS TRADER</code> · <code>WS CLASSIC</code> · <code>WS SAVE name</code> · <code>WS DEL name</code> · <code>WS RESET</code></td><td class="l">Switch, save, delete or reset workspaces (Alt+1-9, Alt+0 = CLASSIC)</td></tr>
    <tr><td class="l"><code>PNL 3</code> · <code>PNL 3 GRID</code> · <code>PNL MAX 3</code> · <code>PNL SWAP 3 4</code> · <code>PNL RESET 3</code></td><td class="l">Focus a panel, change what it shows, maximize, swap, reset</td></tr>
    <tr><td class="l"><code>LINK 3 A</code> · <code>LINK 3 OFF</code></td><td class="l">Linked panels follow each other's selected item; unlinked panels never change on their own</td></tr>
    <tr><td class="l"><code>SEARCH text</code> · <code>COLS</code> · <code>WATCHLIST</code> · <code>ACTIVITY</code> · <code>MARKET</code> · <code>HISTORY item</code></td><td class="l">Filter the market grid, choose its columns, jump to a panel</td></tr>
    <tr><td class="l">Any classic function (<code>FLIP</code>, <code>BRIEF</code>, <code>RUNE HP</code> ...)</td><td class="l">Opens in the focused panel; &#10005; in its header goes back. Item functions DES, GP, GIP, BOOK load the linked detail panel.</td></tr>
    <tr><td class="l">Ctrl+1-7 · Tab · Ctrl+Enter · Esc · Ctrl+Shift+arrows · Up/Down in the command line</td><td class="l">Focus panel · next panel · maximize · restore · resize · command history</td></tr></tbody></table></div>`);
}

// ------------------------------------------------------------------ mouse
document.addEventListener('pointerdown', e => { if (!on) return; const w = e.target.closest && e.target.closest('#ws .wp'); if (w && +w.dataset.n !== D().focus) setFocus(+w.dataset.n); }, true);
document.addEventListener('click', e => {
  const pop = e.target.closest('#wspop'); if (!pop && !e.target.closest('[data-wsa^="cols"]')) hidePop();
  const a = e.target.closest('[data-wsa]'); const inWs = e.target.closest('#ws,#wsbar,#wspop');
  if (a && inWs && a.dataset.wsa) {
    e.stopPropagation();
    try { act(a.dataset.wsa, e, a); }
    catch (err) { if (window.MT_logError) window.MT_logError('Workstation control "' + a.dataset.wsa + '" failed: ' + err.message); X.flash('That control hit an error - see the Logs tab'); }
    return;
  }
  if (!on || !inWs) return;
  const sec = e.target.closest('[data-wsec]'); if (sec) { e.stopPropagation(); X.runFn(sec.dataset.wsec); return; }
  const row = e.target.closest('.wp:not(.fn) [data-id]');
  if (row) { e.stopPropagation(); X.hideMenu(); const pn = +row.closest('.wp').dataset.n, p = P(pn), wr = row.dataset.wrow;
    if (wr && p.kind === 'GRID') { (rt[pn] = rt[pn] || {}).cursor = +wr.split(':')[1]; } else if (wr) (rt[pn] = rt[pn] || {}).cursor = +wr.split(':')[1];
    pick(p, +row.dataset.id); if (p.kind === 'WATCH' || p.kind === 'TAPE') renderPanel(p); }
}, true);
document.addEventListener('dblclick', e => { if (!on) return; const row = e.target.closest('#ws .wp:not(.fn) [data-id]'); if (!row) return; const p = P(+row.closest('.wp').dataset.n); const t = (p.link && firstOf('DETAIL', p.link)) || firstOf('DETAIL'); if (t) { t.tab = 'DES'; pick(t, +row.dataset.id); renderPanel(t); } }, true);
function act(s, e, el) {
  const [k, a, b] = s.split(':');
  if (k === 'ws') { if (a === 'CLASSIC') leave(); else enter(a); return; }   // works from CLASSIC, where there is no panel to look up
  const p = P(+a);
  if (k === 'ntab') { showTab(+a); setFocus(+a); return; }
  if (k === 'link') { const i = p.link ? LINKS.indexOf(p.link) : -1; p.link = i < LINKS.length - 1 ? LINKS[i + 1] : null; head(p, els[p.n].querySelector('.ws2').innerHTML); save(); X.flash(`Panel ${p.n} ${p.link ? 'linked to group ' + p.link : 'unlinked'}`); return; }
  if (k === 'max') { toggleMax(+a); return; }
  if (k === 'unhost') { unhost(p); return; }
  if (k === 'kind') { const pop = $('#wspop'); pop.innerHTML = `<div class="ph2">Panel ${p.n} shows</div>` + Object.entries(KINDS).map(([kk, l]) => `<button class="wbtn wide ${p.kind === kk ? 'on' : ''}" data-wsa="setkind:${p.n}:${kk}">${esc(l)}</button>`).join('') + `<div class="mut" style="padding:4px 2px;max-width:220px">Classic functions: click the panel, then type FLIP, BRIEF, PORT ...</div>`; showPop(el); return; }
  if (k === 'setkind') { hidePop(); pnlCmd([a, b]); return; }
  if (k === 'sort') { const g = p.grid, i = g.sort.findIndex(x => x[0] === b); if (e.shiftKey) { if (i >= 0) g.sort[i][1] *= -1; else g.sort.push([b, -1]); } else g.sort = [[b, i === 0 && g.sort.length === 1 ? -g.sort[0][1] : (GC[b].l ? 1 : -1)]]; delete rt[p.n].key; gridRows(p); gridHead(p); gridPaint(p); save(); return; }
  if (k === 'cols') { colsPop(p, el); return; }
  if (k === 'colreset') { p.grid.cols = GDEF().cols; p.grid.w = {}; hidePop(); renderPanel(p); save(); return; }
  if (k === 'csv') { gridCsv(p); return; }
  if (k === 'dtab') { p.tab = b; renderPanel(p); save(); return; }
  if (k === 'dtf') { if (p.tab === 'GIP') p.tfI = b; else p.tfG = b; renderPanel(p); save(); return; }
  if (k === 'af') { p.af = b; renderPanel(p); save(); return; }
  if (k === 'fn') { setFocus(p.n); X.runFn(b); return; }
}
document.addEventListener('input', e => {
  const s = e.target.dataset && e.target.dataset.wsi; if (!s) return; const [k, a, b] = s.split(':'), p = P(+a);
  if (k === 'q' || k === 'minp') { p.grid[k] = k === 'q' ? e.target.value : (+e.target.value || 0); clearTimeout(p._t); p._t = setTimeout(() => { delete (rt[p.n] || {}).key; gridRows(p); head(p, `${rt[p.n].rows.length.toLocaleString()} of ${Object.keys(X.metrics).length.toLocaleString()} items · ${esc(asOf())}`); const v = els[p.n].querySelector('.vgv'); v.scrollTop = 0; gridPaint(p); save(); }, 120); }
});
document.addEventListener('change', e => {
  const s = e.target.dataset && e.target.dataset.wsi; if (!s) return; const [k, a, b] = s.split(':'), p = P(+a);
  if (k === 'sec' || k === 'sig') { p.grid[k] = e.target.value; renderPanel(p); }
  else if (k === 'univ') { p.grid.univ = e.target.checked; renderPanel(p); }
  else if (k === 'col') { const c = p.grid.cols; if (e.target.checked && !c.includes(b)) { const order = Object.keys(GC); c.push(b); c.sort((x, y) => order.indexOf(x) - order.indexOf(y)); } else if (!e.target.checked) p.grid.cols = c.filter(x => x !== b); gridHead(p); gridPaint(p); }
  else if (k === 'wl') { p.wl = e.target.value; renderPanel(p); }
  else if (k === 'only') { p.only = e.target.checked; renderPanel(p); }
  save();
});

// ------------------------------------------------------------------ keyboard (runs before the classic handler)
addEventListener('keydown', e => {
  const q = $('#q'), ae = document.activeElement, inField = ae && ['INPUT', 'SELECT', 'TEXTAREA'].includes(ae.tagName);
  const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
  // workspaces are reachable from CLASSIC too, so the fallback is never a dead end
  if (e.altKey && !e.ctrlKey && /^[0-9]$/.test(e.key)) { const names = Object.keys(WS.list); if (e.key === '0') { stop(); leave(); return; } const nmx = names[+e.key - 1]; if (nmx) { stop(); enter(nmx); } return; }
  if (ae === q && e.key === 'Enter') {
    const v = q.value.trim();
    if (v) { cmdh = [v, ...cmdh.filter(x => x !== v)].slice(0, 50); ls.set('mt.cmdh', cmdh); hi = -1; }
    if (!on && /^(WS|WORKSPACE)\b/i.test(v) && $('#qres').style.display !== 'block') { stop(); q.value = ''; q.blur(); wsCmd(v.toUpperCase().split(/\s+/).slice(1), v.split(/\s+/).slice(1)); return; }
    return;
  }
  if (!on) return;
  if (e.key === 'F1') { setTimeout(addHelp, 0); return; }
  if (ae === q && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && $('#qres').style.display !== 'block' && cmdh.length) {
    stop(); hi = Math.max(-1, Math.min(cmdh.length - 1, hi + (e.key === 'ArrowUp' ? 1 : -1))); q.value = hi < 0 ? '' : cmdh[hi]; return;
  }
  if (e.ctrlKey && !e.shiftKey && !e.altKey && /^[1-7]$/.test(e.key)) { stop(); setFocus(+e.key); if (ae === q) q.blur(); return; }
  if (e.ctrlKey && e.key === 'Enter' && ae !== q) { stop(); toggleMax(D().focus); return; }
  if (inField) return;
  if (e.key === 'Escape' && maxN && !$('#cmenu').classList.contains('show') && !$('#help').classList.contains('show')) { stop(); toggleMax(maxN); return; }
  if (e.key === 'Tab') { stop(); const order = narrow ? [2, 3, D().ntab] : [1, 2, 3, 4, 5, 6, 7], i = order.indexOf(D().focus); setFocus(order[(i + (e.shiftKey ? -1 : 1) + order.length) % order.length]); return; }
  if (e.ctrlKey && e.shiftKey && e.key.startsWith('Arrow')) {
    stop(); ['L', 'R', 'B', 'NR', 'NB'].forEach(eff); const d = D(), f = d.focus, st = 24, dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1;
    if (narrow) { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') d.NR -= dir * st * (f === 3 ? 1 : -1); else d.NB -= dir * st * (f === 2 || f === 3 ? -1 : 1); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { if (f === 1 || f === 4) d.L += dir * st; else if (f === 3) d.R -= dir * st; else if (f >= 5) { const i = f - 5, j = i < 2 ? i + 1 : i - 1, df = dir * 0.15 * (i < 2 ? 1 : -1); d.bf[i] = Math.max(.3, d.bf[i] + (i < 2 ? df : -df)); d.bf[j] = Math.max(.3, d.bf[j] - (i < 2 ? df : -df)); } else d.R += dir * st; }
    else { if (f >= 4) d.B -= dir * st; else d.B += dir * st; }
    applySizes(); reflow(true); save(); return;
  }
  const f = focused();
  if (f.kind !== 'FN' && !['GRID', 'WATCH', 'TAPE'].includes(f.kind) && ['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End'].includes(e.key) && !$('#cmenu').classList.contains('show')) {   // keep the keys in this panel
    stop(); const sc = els[f.n].querySelector('.wscroll') || els[f.n].querySelector('.wpb'); const dy = { ArrowDown: 40, ArrowUp: -40, PageDown: sc.clientHeight * .9, PageUp: -sc.clientHeight * .9, Home: -1e9, End: 1e9 }[e.key]; sc.scrollBy({ top: dy }); return;
  }
  if ($('#cmenu').classList.contains('show') || !['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End', 'Enter'].includes(e.key)) return;
  if (f.kind === 'GRID') {
    const r = rt[f.n] || {}, page = Math.max(1, Math.floor((r.vh || 400) / RH) - 2), cur = r.cursor == null || r.cursor < 0 ? -1 : r.cursor;
    stop(); if (e.key === 'Enter') { const rows = r.rows || []; if (rows[cur]) pick(f, rows[cur].id); return; }
    gridMove(f, { ArrowDown: cur + 1, ArrowUp: cur - 1, PageDown: cur + page, PageUp: cur - page, Home: 0, End: 1e9 }[e.key], true); return;
  }
  if (f.kind === 'WATCH' || f.kind === 'TAPE') {
    const rows = [...els[f.n].querySelectorAll('[data-wrow]')]; if (!rows.length) return; stop();
    const r = rt[f.n] = rt[f.n] || {}, cur = r.cursor == null ? -1 : r.cursor;
    if (e.key === 'Enter') { if (rows[cur]) pick(f, +rows[cur].dataset.id); return; }
    r.cursor = Math.max(0, Math.min(rows.length - 1, { ArrowDown: cur + 1, ArrowUp: cur - 1, PageDown: cur + 10, PageUp: cur - 10, Home: 0, End: 1e9 }[e.key]));
    pick(f, +rows[r.cursor].dataset.id); if (f.kind !== 'WATCH') renderPanel(f);
    const row = els[f.n].querySelector(`[data-wrow="${f.n}:${r.cursor}"]`); if (row) row.scrollIntoView({ block: 'nearest' }); return;
  }
}, true);

// ------------------------------------------------------------------ start
const pop = document.createElement('div'); pop.id = 'wspop'; document.body.appendChild(pop);
build(); renderBar();
try { if (WS.active !== 'CLASSIC') enter(); }
catch (e) {   // never leave the user without a working screen
  if (window.MT_logError) window.MT_logError('Workstation failed to start: ' + e.message);
  try { leave(false); } catch (e2) { /* classic DOM was never moved */ }
  X.flash('The workstation could not start this time, so the CLASSIC screen is shown. Press Alt+1 or click 1 TRADER to try again. Details are on the Logs tab.');
}
})();
