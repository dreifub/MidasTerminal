/* Midas Terminal - interface */
(function () {
'use strict';
const MT = window.MT, CAT = MT.CAT, SRC = MT.SRC;
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const css = k => getComputedStyle(document.documentElement).getPropertyValue(k).trim();

// ---------------------------------------------------------------- formatting
function money(c) {
  c = Math.round(c || 0); const neg = c < 0; c = Math.abs(c);
  const g = Math.floor(c / 10000), s = Math.floor(c / 100) % 100, cp = c % 100, sg = neg ? '-' : '';
  if (g > 0) return `${sg}<span class="g">${g.toLocaleString()}g</span> <span class="s">${String(s).padStart(2, '0')}s</span>`;
  if (s > 0) return `${sg}<span class="s">${s}s</span> <span class="c">${String(cp).padStart(2, '0')}c</span>`;
  return `${sg}<span class="c">${cp}c</span>`;
}
const mtx = c => { c = Math.round(c || 0); const a = Math.abs(c), g = a / 10000; const s = c < 0 ? '-' : ''; return g >= 1 ? s + (g >= 1000 ? (g / 1000).toFixed(1) + 'k' : g.toFixed(g >= 100 ? 0 : 2)) + 'g' : a >= 100 ? s + (a / 100).toFixed(a >= 1000 ? 0 : 1) + 's' : s + a + 'c'; };
const cls = (v, inv) => Math.abs(v || 0) < 0.005 ? 'mut' : ((v > 0) !== !!inv ? 'up' : 'dn');
const pct = (v, inv) => `<span class="${cls(v, inv)}">${v > 0 ? '+' : ''}${((v || 0) * 100).toFixed(1)}%</span>`;
const box = (v, inv) => `<span class="chgbox ${cls(v, inv)}">${v > 0 ? '+' : ''}${((v || 0) * 100).toFixed(2)}%</span>`;
const fmtDay = d => MT.dayDate(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const ago = ts => { const m = Math.round((Date.now() / 1000 - ts) / 60); return m < 1 ? 'just now' : m < 60 ? m + 'm ago' : m < 2880 ? Math.round(m / 60) + 'h ago' : Math.round(m / 1440) + 'd ago'; };
const toCopper = g => Math.round(parseFloat(g || 0) * 10000);

// ---------------------------------------------------------------- state
const store = {
  get(k, d) { try { const v = localStorage.getItem('mt.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('mt.' + k, JSON.stringify(v)); } catch (e) {} },
};
let M = null, S = null, metrics = {}, sel = null, IX = {};
let tf = store.get('tf', '1M'), ctype = store.get('ctype', 'candle'), ov = store.get('ov', { ma7: true, ma20: false, fair: true }), cmpId = null;
let leftTab = 'watch', bottomTab = store.get('bt', 'farm');
let srcOn = store.get('src', null), farmSort = store.get('farmSort', 'value');
let stars = store.get('stars', []), alerts = store.get('alerts', []);
let sorts = store.get('sorts', { pos: 'value', flip: 'profit', scr: 'score' });
let fired = {};

const nameOf = id => M.names[id] || ('Item ' + id);
const tickOf = id => M.tickers[id] || ('#' + id);
const srcOf = id => CAT[id] ? CAT[id][1] : 'other';

// ---------------------------------------------------------------- model load
function setModel(model) {
  M = model;
  const keys = Object.keys(M.scopes).filter(k => Object.keys(M.scopes[k].items).length);
  const pref = store.get('scope', null);
  const scope = keys.includes(pref) ? pref : (keys.find(k => /Forever US PvP Horde/.test(k)) || keys[0]);
  if (!srcOn) { srcOn = { drop: true }; ['herb', 'mine', 'skin', 'fish'].forEach(p => srcOn[p] = !!M.profs[p]); }
  $('#scope').innerHTML = keys.map(k => `<option ${k === scope ? 'selected' : ''}>${esc(k)}</option>`).join('');
  if (!scope) { $('#empty').style.display = 'flex'; return; }
  selectScope(scope);
}
function selectScope(sc) {
  store.set('scope', sc); S = M.scopes[sc]; metrics = {};
  $('#empty').style.display = 'none';
  Object.entries(S.items).forEach(([id, it]) => { const m = MT.analyze(it, S.last); if (m) { m.id = +id; metrics[id] = m; } });
  IX = MT.indices(S);
  if (!sel || !metrics[sel]) sel = +(store.get('sel', null) || 0);
  if (!metrics[sel]) sel = (farmList()[0] || Object.values(metrics)[0] || {}).id;
  checkAlerts(); renderFeed(); renderAll();
}
function renderAll() { renderIdx(); renderWL(); renderQuote(); renderBottom(); }

function renderFeed() {
  const f = $('#feed'); let state = 'stale', txt;
  if (S.api) { const age = Date.now() / 1000 - S.api.updated; state = age < 2.5 * 3600 ? 'live' : 'stale'; txt = `Blizzard API &middot; ${ago(S.api.updated)}`; }
  else { const age = Math.round((Date.now() - MT.dayDate(S.last).getTime()) / 864e5); txt = `Midas scans &middot; last ${fmtDay(S.last)}`; state = age <= 1 ? 'live' : 'stale'; }
  f.innerHTML = `<i class="dot ${state}"></i><span>${txt}</span>`;
  f.title = S.api ? `Hourly auto-tracking is on (${(S.api.auctions || 0).toLocaleString()} auctions in the last pull)` : 'Auto-tracking is off: run "Midas Terminal - API setup" from the Start menu to turn on hourly updates';
}
setInterval(() => { $('#clock').textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); }, 1000);

// ---------------------------------------------------------------- sparkline
function spark(cv, vals, up) {
  if (!cv) return; const dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
  cv.width = W * dpr; cv.height = H * dpr; const g = cv.getContext('2d'); g.scale(dpr, dpr);
  if (!vals || vals.length < 2) return;
  const lo = Math.min(...vals), hi = Math.max(...vals), r = hi - lo || 1;
  g.beginPath(); vals.forEach((v, i) => { const x = i / (vals.length - 1) * (W - 2) + 1, y = H - 2 - (v - lo) / r * (H - 4); i ? g.lineTo(x, y) : g.moveTo(x, y); });
  g.strokeStyle = up ? css('--up') : css('--dn'); g.lineWidth = 1.4; g.stroke();
}

// ---------------------------------------------------------------- index strip
function renderIdx() {
  const el = $('#idx');
  el.innerHTML = MT.SECTORS.filter(([k]) => IX[k]).map(([k, label]) => `<div class="ix" title="${esc(label)} index: ${IX[k].n} items, chain-linked daily, base 100"><small>${k}</small><b>${IX[k].v.toFixed(2)}</b>${box(IX[k].chg)}<canvas data-ix="${k}"></canvas></div>`).join('');
  el.querySelectorAll('canvas[data-ix]').forEach(cv => { const s = IX[cv.dataset.ix]; spark(cv, s.ser.map(p => p[1]), s.chg >= 0); });
}

// ---------------------------------------------------------------- watchlist
function wlRows() {
  const all = Object.values(metrics).filter(m => m.cur >= 100 && m.days >= 2);
  const liquid = all.filter(m => m.qty >= 5);
  switch (leftTab) {
    case 'gain': return liquid.sort((a, b) => b.d1 - a.d1).slice(0, 80);
    case 'lose': return liquid.sort((a, b) => a.d1 - b.d1).slice(0, 80);
    case 'sq': return liquid.filter(m => m.days >= 3).sort((a, b) => a.supply - b.supply).slice(0, 80);
    case 'act': return all.sort((a, b) => b.qty * b.cur - a.qty * a.cur).slice(0, 80);
    default: return [...new Set([...stars.map(String), ...M.watch])].map(id => metrics[id]).filter(Boolean);
  }
}
function renderWL() {
  const rows = wlRows();
  $('#wl').innerHTML = rows.length ? rows.map(m => `<div class="wr ${m.id === sel ? 'on' : ''}" data-id="${m.id}">
      <span class="star ${stars.includes(m.id) ? 'on' : ''}" data-star="${m.id}" title="Watch">${stars.includes(m.id) ? '&#9733;' : '&#9734;'}</span>
      <span class="nm"><span class="tk">${esc(tickOf(m.id))}</span><small>${esc(nameOf(m.id))}</small></span>
      <canvas data-sp="${m.id}"></canvas>
      <span class="px">${mtx(m.cur)}<small>${leftTab === 'sq' ? pct(m.supply, true) : pct(m.d1)}</small></span></div>`).join('')
    : `<div class="hint">${leftTab === 'watch' ? 'Click &#9734; on any item to add it to your watchlist. Items on your Midas watch list show up here too.' : 'Not enough scans yet.'}</div>`;
  $('#wl').querySelectorAll('canvas[data-sp]').forEach(cv => { const m = metrics[cv.dataset.sp]; spark(cv, m.spark, m.spark[m.spark.length - 1] >= m.spark[0]); });
}

// ---------------------------------------------------------------- quote header, tools, stats
function renderQuote() {
  const m = metrics[sel]; if (!m) return;
  store.set('sel', sel);
  const [sig, sc] = MT.signal(m), it = S.items[sel], lc = it.candles[it.candles.length - 1];
  const hasAlert = alerts.some(a => a.id === sel);
  $('#qhead').innerHTML = `
    <div><div class="sym">${esc(tickOf(sel))} <span class="star ${stars.includes(sel) ? 'on' : ''}" data-star="${sel}" style="font-size:16px;cursor:pointer">${stars.includes(sel) ? '&#9733;' : '&#9734;'}</span></div><div class="nm">${esc(nameOf(sel))} &middot; ${SRC[srcOf(sel)]}</div></div>
    <div><div class="last">${money(m.cur)}</div><div>${pct(m.d1)} <span class="mut">${money(m.cur - m.prevClose)} today</span></div></div>
    <div class="qx">Open<b>${mtx(lc.o)}</b></div><div class="qx">High<b>${mtx(lc.h)}</b></div><div class="qx">Low<b>${mtx(lc.l)}</b></div><div class="qx">Prev close<b>${mtx(m.prevClose)}</b></div>
    <div class="qx">Listed<b>${m.qty.toLocaleString()}</b></div>
    <span class="sig ${sc}">${sig}</span>
    <span style="flex:1"></span>
    <button class="btn2" data-act="alert" title="Set a price alert">${hasAlert ? '&#128276; Alert set' : '&#128276; Alert'}</button>
    <a class="btn2" style="text-decoration:none" target="_blank" rel="noopener" href="https://www.wowhead.com/classic/item=${sel}">Wowhead &#8599;</a>`;
  const T = ['1D', '3D', '1W', '1M', '3M', 'All'];
  $('#tools').innerHTML = T.map(t => `<button class="tab ${tf === t ? 'on' : ''}" data-tf="${t}">${t}</button>`).join('') + '<span class="sep"></span>' +
    `<button class="tab ${ctype === 'candle' ? 'on' : ''}" data-ct="candle">Candles</button><button class="tab ${ctype === 'line' ? 'on' : ''}" data-ct="line">Line</button><span class="sep"></span>` +
    [['ma7', 'MA 7', '--ma1'], ['ma20', 'MA 20', '--ma2'], ['fair', 'Fair', '--gold']].map(([k, l, c]) => `<button class="tab ov ${ov[k] ? 'on' : ''}" data-ov="${k}"><i style="background:var(${c})"></i>${l}</button>`).join('') +
    `<span class="sep"></span><input id="cmp" placeholder="Compare..." value="${cmpId ? esc(tickOf(cmpId)) : ''}" title="Type a symbol or name and press Enter">${cmpId ? '<button class="tab" data-act="nocmp">&times;</button>' : ''}`;
  const c = CAT[sel];
  const st = [['Fair (14d median)', money(m.fair)], ['vs fair', pct(m.vsFair)], ['Trend / day', pct(m.slope)], ['Supply vs avg', pct(m.supply, true)], ['Range', `${mtx(m.lo)} - ${mtx(m.hi)}`], ['Data', `${m.days} days${S.api ? ' + hourly' : ''}`]];
  $('#stats').innerHTML = st.map(([k, v]) => `<div class="st"><small>${k}</small><b>${v}</b></div>`).join('') + (c ? `<div class="st" style="grid-column:1/-1;border-top:1px solid var(--ln)"><small>Where to farm</small><b>${esc(c[2])}</b></div>` : '');
  drawChart(); renderL2(); renderTicket();
}

// ---------------------------------------------------------------- main chart
let chartGeom = null;
function chartData(id) {
  const it = S.items[id]; if (!it) return null;
  if (tf === '1D' || tf === '3D') {
    const hrs = tf === '1D' ? 24 : 72, cutoff = Date.now() / 1000 - hrs * 3600;
    const pts = it.pts.filter(p => p[0] >= cutoff);
    if (pts.length >= 2) return { intraday: true, rows: pts.map(p => ({ t: p[0], o: p[1], h: p[1], l: p[1], c: p[1], q: p[2] })) };
  }
  const days = { '1W': 7, '1M': 31, '3M': 92, 'All': 9999 }[tf] || 7;
  return { intraday: false, rows: it.candles.filter(c => c.d > S.last - days).map(c => ({ t: c.d, o: c.o, h: c.h, l: c.l, c: c.c, q: c.q })) };
}
function drawChart() {
  const cv = $('#chart'), dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
  cv.width = W * dpr; cv.height = H * dpr; const g = cv.getContext('2d'); g.scale(dpr, dpr);
  const D = chartData(sel); chartGeom = null;
  if (!D || !D.rows.length) { g.fillStyle = css('--mut'); g.font = '12px sans-serif'; g.fillText('No data for this range', 20, 30); return; }
  const rows = D.rows, m = metrics[sel];
  const padL = 10, padR = 70, padT = 26, padB = 22, volH = Math.max(30, H * .16), plotH = H - padT - padB - volH - 6;
  const n = rows.length, slot = (W - padL - padR) / Math.max(n, 1);
  const X = i => padL + slot * (i + .5);
  // compare mode: both as % from first visible close
  let cmp = null;
  if (cmpId && S.items[cmpId] && cmpId !== sel) {
    const cd = chartData(cmpId); if (cd && cd.rows.length) {
      const map = new Map(cd.rows.map(r => [D.intraday ? Math.round(r.t / 3600) : r.t, r.c]));
      cmp = rows.map(r => map.get(D.intraday ? Math.round(r.t / 3600) : r.t) ?? null);
    }
  }
  const asPct = !!cmp, base0 = rows[0].c, cbase = cmp ? cmp.find(v => v != null) : null;
  const val = v => asPct ? (v / base0 - 1) : v;
  let lo = Infinity, hi = -Infinity;
  rows.forEach(r => { const a = val(asPct ? r.c : r.l), b = val(asPct ? r.c : r.h); lo = Math.min(lo, a); hi = Math.max(hi, b); });
  if (cmp) cmp.forEach(v => { if (v != null) { const p = v / cbase - 1; lo = Math.min(lo, p); hi = Math.max(hi, p); } });
  if (!asPct && ov.fair && m) { lo = Math.min(lo, m.fair); hi = Math.max(hi, m.fair); }
  if (hi === lo) { hi += Math.abs(hi) * .05 || 1; lo -= Math.abs(lo) * .05 || 1; }
  const pad = (hi - lo) * .08; hi += pad; lo -= pad; if (!asPct) lo = Math.max(0, lo);
  const Y = v => padT + (1 - (v - lo) / (hi - lo)) * plotH;
  // grid + right axis
  g.font = '11px Inter, Segoe UI, sans-serif'; g.lineWidth = 1;
  for (let k = 0; k <= 5; k++) {
    const v = lo + (hi - lo) * k / 5, y = Y(v);
    g.strokeStyle = css('--grid'); g.beginPath(); g.moveTo(padL, y); g.lineTo(W - padR, y); g.stroke();
    g.fillStyle = css('--mut'); g.fillText(asPct ? (v * 100).toFixed(1) + '%' : mtx(v), W - padR + 6, y + 4);
  }
  // volume (units listed)
  const maxQ = Math.max(1, ...rows.map(r => r.q || 0)), vb = H - padB;
  rows.forEach((r, i) => { if (!r.q) return; const up = r.c >= r.o; g.fillStyle = up ? css('--upa') : css('--dna'); const h = r.q / maxQ * volH; g.fillRect(X(i) - Math.max(1, slot * .35), vb - h, Math.max(2, slot * .7), h); });
  g.fillStyle = css('--dim'); g.fillText('Listed ' + maxQ.toLocaleString(), padL + 2, vb - volH + 10);
  // fair line
  if (!asPct && ov.fair && m) { g.setLineDash([4, 4]); g.strokeStyle = css('--gold'); g.beginPath(); g.moveTo(padL, Y(m.fair)); g.lineTo(W - padR, Y(m.fair)); g.stroke(); g.setLineDash([]); }
  // price
  const lineUp = rows[n - 1].c >= rows[0].c;
  if (ctype === 'candle' && !asPct && !D.intraday) {
    const bw = Math.max(2, Math.min(14, slot * .62));
    rows.forEach((r, i) => {
      const up = r.c >= r.o, col = up ? css('--up') : css('--dn'), x = X(i);
      g.strokeStyle = col; g.beginPath(); g.moveTo(x, Y(r.h)); g.lineTo(x, Y(r.l)); g.stroke();
      const y1 = Y(Math.max(r.o, r.c)), y2 = Y(Math.min(r.o, r.c));
      g.fillStyle = col; g.fillRect(x - bw / 2, y1, bw, Math.max(1, y2 - y1));
    });
  } else {
    const col = asPct ? css('--tx') : (lineUp ? css('--up') : css('--dn'));
    if (!asPct) {
      const gr = g.createLinearGradient(0, padT, 0, padT + plotH); gr.addColorStop(0, lineUp ? css('--upa') : css('--dna')); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.beginPath(); rows.forEach((r, i) => i ? g.lineTo(X(i), Y(r.c)) : g.moveTo(X(i), Y(r.c))); g.lineTo(X(n - 1), padT + plotH); g.lineTo(X(0), padT + plotH); g.closePath(); g.fillStyle = gr; g.fill();
    }
    g.beginPath(); rows.forEach((r, i) => { const y = Y(val(r.c)); i ? g.lineTo(X(i), y) : g.moveTo(X(i), y); }); g.strokeStyle = col; g.lineWidth = 1.8; g.stroke(); g.lineWidth = 1;
  }
  // moving averages (daily only)
  if (!asPct && !D.intraday) {
    const it = S.items[sel], allC = it.candles, first = allC.length - n;
    [['ma7', 7, '--ma1'], ['ma20', 20, '--ma2']].forEach(([k, len, c]) => {
      if (!ov[k]) return; const ma = MT.sma(allC, len).slice(first);
      g.beginPath(); let started = false; ma.forEach((v, i) => { if (v == null) return; started ? g.lineTo(X(i), Y(v)) : (g.moveTo(X(i), Y(v)), started = true); });
      g.strokeStyle = css(c); g.lineWidth = 1.3; g.stroke(); g.lineWidth = 1;
    });
  }
  if (cmp) { g.beginPath(); let st = false; cmp.forEach((v, i) => { if (v == null) return; const y = Y(v / cbase - 1); st ? g.lineTo(X(i), y) : (g.moveTo(X(i), y), st = true); }); g.strokeStyle = css('--cmp'); g.lineWidth = 1.8; g.stroke(); g.lineWidth = 1; }
  // last price tag
  const lastV = val(rows[n - 1].c), ly = Y(lastV);
  g.fillStyle = lineUp ? css('--up') : css('--dn'); g.fillRect(W - padR + 1, ly - 9, padR - 2, 18);
  g.fillStyle = '#06110b'; g.font = 'bold 11px Inter, Segoe UI, sans-serif'; g.fillText(asPct ? (lastV * 100).toFixed(1) + '%' : mtx(lastV), W - padR + 6, ly + 4);
  // x labels
  g.font = '11px Inter, Segoe UI, sans-serif'; g.fillStyle = css('--mut');
  const step = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((W - padL - padR) / 70))));
  rows.forEach((r, i) => { if (i % step) return; const t = D.intraday ? new Date(r.t * 1000).toLocaleString([], { weekday: 'short', hour: 'numeric' }) : fmtDay(r.t); g.fillText(t, Math.max(padL, Math.min(W - padR - 50, X(i) - 20)), H - 6); });
  chartGeom = { rows, X, slot, padL, padR, padT, plotH, W, H, intraday: D.intraday, cmp, cbase, asPct };
  legend(n - 1);
}
function legend(i) {
  const G = chartGeom; if (!G) return; const r = G.rows[i];
  const when = G.intraday ? new Date(r.t * 1000).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : MT.dayDate(r.t).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  let h = `<b>${esc(tickOf(sel))}</b>${when} &nbsp; O <b>${mtx(r.o)}</b> H <b>${mtx(r.h)}</b> L <b>${mtx(r.l)}</b> C <b>${mtx(r.c)}</b> Listed <b>${r.q ? r.q.toLocaleString() : '-'}</b>`;
  if (G.cmp && G.cmp[i] != null) h += ` &nbsp; <span style="color:var(--cmp)">${esc(tickOf(cmpId))} ${mtx(G.cmp[i])} (${((G.cmp[i] / G.cbase - 1) * 100).toFixed(1)}%)</span>`;
  $('#legend').innerHTML = h;
}
function chartMove(e) {
  const G = chartGeom; if (!G) return; const r = e.target.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  const i = Math.max(0, Math.min(G.rows.length - 1, Math.floor((x - G.padL) / G.slot)));
  drawChart(); legend(i);
  const g = $('#chart').getContext('2d'); g.save(); g.setLineDash([3, 3]); g.strokeStyle = '#8894a8';
  g.beginPath(); g.moveTo(G.X(i), G.padT); g.lineTo(G.X(i), G.H - 22); g.moveTo(G.padL, y); g.lineTo(G.W - G.padR, y); g.stroke(); g.restore();
}

// ---------------------------------------------------------------- level 2 + depth + ticket
function bookOf(id) { return S.book[id] || []; }
function renderL2() {
  const b = bookOf(sel), m = metrics[sel];
  $('#l2age').textContent = S.api ? 'API ' + ago(S.api.updated) : (b.length ? 'last full Midas scan' : '');
  if (!b.length) { $('#l2').innerHTML = '<div class="hint">No order book yet. It fills in from a full Midas scan or the hourly API.</div>'; spark($('#depth'), []); return; }
  const maxQ = Math.max(...b.map(l => l[1])); let cum = 0;
  $('#l2').innerHTML = `<table><tr><th>Ask</th><th>Units</th><th>Cum.</th></tr>${b.map(([p, q]) => { cum += q; const good = m && p < m.fair * .85;
    return `<tr><td><span class="${good ? 'up' : 'dn'}">${money(p)}</span></td><td><div class="lb" style="width:${q / maxQ * 100}%"></div><span>${q.toLocaleString()}</span></td><td><span class="mut">${cum.toLocaleString()}</span></td></tr>`; }).join('')}</table>`;
  // depth: cumulative units vs price
  const cv = $('#depth'), dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight; cv.width = W * dpr; cv.height = H * dpr;
  const g = cv.getContext('2d'); g.scale(dpr, dpr);
  const p0 = b[0][0], p1 = b[b.length - 1][0] || p0 + 1; let c = 0; const tot = b.reduce((a, l) => a + l[1], 0);
  const xp = p => 4 + (p - p0) / ((p1 - p0) || 1) * (W - 8);
  g.beginPath(); g.moveTo(xp(p0), H);
  b.forEach(([p, q]) => { g.lineTo(xp(p), H - 4 - c / tot * (H - 10)); c += q; g.lineTo(xp(p), H - 4 - c / tot * (H - 10)); });
  g.lineTo(W - 4, H - 4 - (H - 10)); g.lineTo(W - 4, H); g.closePath(); g.fillStyle = css('--dna'); g.fill(); g.strokeStyle = css('--dn'); g.stroke();
  if (m && m.fair >= p0 && m.fair <= p1) { g.setLineDash([3, 3]); g.strokeStyle = css('--gold'); g.beginPath(); g.moveTo(xp(m.fair), 0); g.lineTo(xp(m.fair), H); g.stroke(); g.setLineDash([]); }
}
function renderTicket() {
  const m = metrics[sel], b = bookOf(sel); if (!m) return;
  const buy = b.length ? b[0][0] : m.cur;
  $('#tkt').innerHTML = `<label>Buy at (g)<input id="tb" type="number" step="0.0001" min="0" value="${(buy / 10000).toFixed(4)}"></label>
    <label>Units<input id="tq" type="number" min="1" value="20"></label>
    <label>Sell at (g)<input id="ts" type="number" step="0.0001" min="0" value="${(m.fair / 10000).toFixed(4)}"></label>
    <label>AH cut<select id="tc"><option value="0.05">Faction 5%</option><option value="0.15">Blackwater 15%</option></select></label>
    <div class="res" id="tres"></div>`;
  calcTicket();
}
function calcTicket() {
  const bp = toCopper($('#tb').value), q = Math.max(0, parseInt($('#tq').value) || 0), sp = toCopper($('#ts').value), cut = +$('#tc').value;
  const cost = bp * q, net = sp * q * (1 - cut), profit = net - cost;
  // what the buy would actually cost walking the book
  let left = q, walk = 0; for (const [p, u] of bookOf(sel)) { const t = Math.min(left, u); walk += t * p; left -= t; if (!left) break; }
  $('#tres').innerHTML = `<span class="mut">Cost</span><b>${money(cost)}</b>
    ${walk && !left ? `<span class="mut">Cost walking the book</span><b>${money(walk)}</b>` : ''}
    <span class="mut">Net after ${(cut * 100).toFixed(0)}% cut</span><b>${money(net)}</b>
    <span class="mut">Profit</span><b class="${cls(profit)}">${money(profit)} (${cost ? (profit / cost * 100).toFixed(1) : '0'}%)</b>
    <span class="mut">Break-even sell</span><b>${money(bp / (1 - cut))}</b>`;
}

// ---------------------------------------------------------------- bottom tabs
function th(key, label, tab) { return `<th class="s ${sorts[tab] === key ? 'on' : ''}" data-sort="${tab}:${key}">${label}</th>`; }
function farmList() {
  const rows = Object.keys(CAT).map(id => metrics[id]).filter(m => m && srcOn && srcOn[srcOf(m.id)]);
  return rows.sort((a, b) => farmSort === 'trend' ? b.heat - a.heat : b.score - a.score);
}
function renderBottom() {
  document.querySelectorAll('[data-bt]').forEach(b => b.classList.toggle('on', b.dataset.bt === bottomTab));
  const el = $('#bbody'); store.set('bt', bottomTab);
  if (bottomTab === 'pos') {
    const P = MT.positions(S, metrics); const k = sorts.pos; P.sort((a, b) => (b[k] ?? -1e18) - (a[k] ?? -1e18));
    if (!P.length) { el.innerHTML = '<div class="hint">No holdings found for this market. Midas records your bags, bank, mail and auctions when you log in on each character.</div>'; return; }
    const tot = P.reduce((a, p) => ({ v: a.v + p.value, d: a.d + p.day, pl: a.pl + (p.pnl || 0) }), { v: 0, d: 0, pl: 0 });
    el.innerHTML = `<table class="t"><thead><tr><th>Symbol</th><th>Qty</th><th>Where</th>${th('avg', 'Avg cost', 'pos')}<th>Last</th>${th('day', 'Day P&amp;L', 'pos')}${th('value', 'Mkt value', 'pos')}<th>Net (-5%)</th>${th('pnl', 'Unrealized', 'pos')}<th>Signal</th></tr></thead><tbody>
      ${P.map(p => { const [sg, sc] = MT.signal(p.m); const sell = p.m.vsFair > .1 ? 'Sell - above fair' : p.m.slope < -.02 ? 'Sell - falling' : null;
        return `<tr data-id="${p.id}"><td><span class="tk">${esc(tickOf(p.id))}</span> <span class="mut">${esc(nameOf(p.id))}</span></td><td>${p.qty.toLocaleString()}</td><td class="mut">${Object.entries(p.where).map(([w, q]) => w + ' ' + q).join(', ')}</td>
        <td>${p.avg != null ? money(p.avg) : '<span class="mut">farmed</span>'}</td><td>${money(p.m.cur)}</td><td class="${cls(p.day)}">${money(p.day)}</td><td>${money(p.value)}</td><td>${money(p.net)}</td>
        <td>${p.pnl != null ? `<span class="${cls(p.pnl)}">${money(p.pnl)}</span>` : '<span class="mut">-</span>'}</td><td>${sell ? `<span class="warn">${sell}</span>` : `<span class="${sc}">${sg}</span>`}</td></tr>`; }).join('')}
      </tbody><tfoot><tr><td>Total (${P.length})</td><td></td><td></td><td></td><td></td><td class="${cls(tot.d)}">${money(tot.d)}</td><td>${money(tot.v)}</td><td>${money(tot.v * .95)}</td><td class="${cls(tot.pl)}">${money(tot.pl)}</td><td></td></tr></tfoot></table>`;
  } else if (bottomTab === 'flip') {
    const minRoi = store.get('flipRoi', 0.15), minP = store.get('flipMin', 1);
    const F = MT.flips(S, metrics, { minRoi }).filter(f => f.profit >= minP * 10000 && metrics[f.id].avgQ >= 3);
    const k = sorts.flip; F.sort((a, b) => b[k] - a[k]);
    el.innerHTML = `<div class="bar"><label class="mut">Min ROI <input id="fr" type="number" min="0" step="5" value="${Math.round(minRoi * 100)}" style="width:60px">%</label><label class="mut">Min profit <input id="fp" type="number" min="0" step="1" value="${minP}" style="width:60px">g</label><span class="mut">Buys listings under the 14-day fair price, relists at fair after the 5% cut. Capped at a quarter of normal supply. ${S.api ? 'Book from the API, ' + ago(S.api.updated) : 'Book from your last full Midas scan - verify in game'}.</span></div>
      <table class="t"><thead><tr><th>Symbol</th><th>Buy from</th><th>Sell at (fair)</th>${th('units', 'Units', 'flip')}${th('cost', 'Cost', 'flip')}${th('profit', 'Profit', 'flip')}${th('roi', 'ROI', 'flip')}<th>Data</th></tr></thead><tbody>
      ${F.slice(0, 150).map(f => `<tr data-id="${f.id}"><td><span class="tk">${esc(tickOf(f.id))}</span> <span class="mut">${esc(nameOf(f.id))}</span></td><td>${money(f.buyAt)}</td><td>${money(f.sellAt)}</td><td>${f.units.toLocaleString()}</td><td>${money(f.cost)}</td><td class="up">${money(f.profit)}</td><td class="up">${(f.roi * 100).toFixed(0)}%</td><td class="mut">${metrics[f.id].days}d${f.conf < .6 ? ' (thin)' : ''}</td></tr>`).join('') || '<tr><td colspan="8" class="mut">No flips at these settings.</td></tr>'}</tbody></table>`;
  } else if (bottomTab === 'alert') {
    const m = metrics[sel];
    el.innerHTML = `<div class="bar"><b>${esc(tickOf(sel))}</b><span class="mut">${esc(nameOf(sel))} now ${m ? money(m.cur) : '-'}</span>
      <select id="aop"><option value="below">drops below</option><option value="above">rises above</option></select><input id="ap" type="number" step="0.01" min="0" placeholder="gold" style="width:90px" value="${m ? (m.cur / 10000).toFixed(2) : ''}">
      <button class="btn" data-act="addalert">Add alert</button><span class="mut">Checked every time new data arrives. In game: <code>/farm alert [item] below 5</code></span></div>
      <table class="t"><thead><tr><th>Symbol</th><th>Condition</th><th>Last</th><th>Status</th><th></th></tr></thead><tbody>
      ${alerts.map((a, i) => { const mm = metrics[a.id]; const hit = mm && (a.op === 'below' ? mm.cur <= a.price : mm.cur >= a.price);
        return `<tr data-id="${a.id}"><td><span class="tk">${esc(tickOf(a.id))}</span> <span class="mut">${esc(nameOf(a.id))}</span></td><td>${a.op} ${money(a.price)}</td><td>${mm ? money(mm.cur) : '-'}</td><td>${hit ? '<span class="warn">TRIGGERED</span>' : '<span class="mut">watching</span>'}</td><td><button class="btn2" data-delalert="${i}">Remove</button></td></tr>`; }).join('') || '<tr><td colspan="5" class="mut">No alerts yet.</td></tr>'}
      ${Object.entries(M.farmAlerts || {}).map(([id, a]) => `<tr data-id="${id}"><td><span class="tk">${esc(tickOf(id))}</span> <span class="mut">${esc(nameOf(id))}</span></td><td>${esc(a.op)} ${money(a.price)}</td><td>${metrics[id] ? money(metrics[id].cur) : '-'}</td><td class="mut">set in game</td><td></td></tr>`).join('')}</tbody></table>`;
  } else if (bottomTab === 'farm') {
    const rows = farmList().slice(0, 60);
    el.innerHTML = `<div class="bar"><div class="chips">${['drop', 'herb', 'mine', 'skin', 'fish'].map(s => `<button class="chip ${srcOn[s] ? 'on' : ''}" data-src="${s}">${SRC[s]}${M.profs[s] ? ' &#10003;' : ''}</button>`).join('')}</div>
      <span class="sep"></span><button class="tab ${farmSort === 'value' ? 'on' : ''}" data-fs="value">Best value</button><button class="tab ${farmSort === 'trend' ? 'on' : ''}" data-fs="trend">Hottest trend</button><span class="mut">&#10003; = a profession one of your characters has</span></div>
      <table class="t"><thead><tr><th>#</th><th class="l">Symbol</th><th class="l">Source</th><th>Last</th><th>Chg</th><th>Trend/d</th><th>Supply</th><th>Signal</th><th>Where</th></tr></thead><tbody>
      ${rows.map((m, i) => { const [sg, sc] = MT.signal(m); return `<tr data-id="${m.id}"><td class="mut">${i + 1}</td><td class="l"><span class="tk">${esc(tickOf(m.id))}</span> <span class="mut">${esc(nameOf(m.id))}</span></td><td class="mut l">${SRC[srcOf(m.id)]}</td><td>${money(m.cur)}</td><td>${pct(m.d1)}</td><td>${pct(m.slope)}</td><td>${pct(m.supply, true)}</td><td class="${sc}">${sg}</td><td class="mut" style="text-align:left;white-space:normal;min-width:220px">${esc(CAT[m.id][2])}</td></tr>`; }).join('')}</tbody></table>`;
  } else if (bottomTab === 'scr') {
    const f = store.get('scrf', { q: '', min: 0, qty: 3 });
    const k = sorts.scr;
    let rows = Object.values(metrics).filter(m => m.cur >= f.min * 10000 && m.qty >= f.qty && (!f.q || (nameOf(m.id) + ' ' + tickOf(m.id)).toLowerCase().includes(f.q.toLowerCase())));
    rows.sort((a, b) => (b[k] || 0) - (a[k] || 0)); const total = rows.length; rows = rows.slice(0, 250);
    el.innerHTML = `<div class="bar"><input id="sq" placeholder="Filter name / symbol" value="${esc(f.q)}"><label class="mut">Min price <input id="smin" type="number" min="0" step="0.1" value="${f.min || ''}" style="width:70px">g</label><label class="mut">Min listed <input id="sqty" type="number" min="0" value="${f.qty}" style="width:60px"></label><span class="mut">${total.toLocaleString()} match &middot; showing ${rows.length}</span></div>
      <table class="t"><thead><tr><th>Symbol</th>${th('cur', 'Last', 'scr')}${th('d1', 'Chg', 'scr')}${th('slope', 'Trend/d', 'scr')}${th('supply', 'Supply', 'scr')}${th('qty', 'Listed', 'scr')}${th('vsFair', 'vs fair', 'scr')}${th('days', 'Days', 'scr')}${th('score', 'Score', 'scr')}</tr></thead><tbody>
      ${rows.map(m => `<tr data-id="${m.id}"><td><span class="tk">${esc(tickOf(m.id))}</span> <span class="mut">${esc(nameOf(m.id))}</span></td><td>${money(m.cur)}</td><td>${pct(m.d1)}</td><td>${pct(m.slope)}</td><td>${pct(m.supply, true)}</td><td>${m.qty.toLocaleString()}</td><td>${pct(m.vsFair)}</td><td>${m.days}</td><td>${mtx(m.score)}</td></tr>`).join('')}</tbody></table>`;
  } else if (bottomTab === 'heat') {
    el.innerHTML = MT.SECTORS.filter(([k]) => k !== 'MIDAS').map(([k, label]) => {
      const rows = Object.keys(CAT).filter(id => MT.sector(id) === k).map(id => metrics[id]).filter(Boolean).sort((a, b) => b.cur * b.qty - a.cur * a.qty);
      if (!rows.length) return '';
      return `<div class="ph"><h3>${label} ${IX[k] ? box(IX[k].chg) : ''}</h3></div><div class="tiles">${rows.map(m => { const t = MT.clamp(m.d1 / .1, -1, 1);
        const bg = t >= 0 ? `rgba(31,199,126,${.12 + .6 * t})` : `rgba(255,77,94,${.12 + .6 * -t})`;
        return `<div class="tile" data-id="${m.id}" style="background:${bg}"><b>${esc(tickOf(m.id))}</b><span>${esc(nameOf(m.id))}</span><span>${mtx(m.cur)} ${(m.d1 * 100).toFixed(1)}%</span></div>`; }).join('')}</div>`;
    }).join('') + '<p class="hint">Tile colour = change since the previous close (green up, red down).</p>';
  } else {
    const nw = S.nw;
    if (!nw.length) { el.innerHTML = '<div class="hint">No account snapshots for this market yet.</div>'; return; }
    const L = nw[nw.length - 1], F0 = nw[0];
    const cats = Object.entries(L.c).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]); const tot = cats.reduce((a, [, v]) => a + v, 0) || 1;
    const colors = ['#f0b840', '#1fc77e', '#45a6ff', '#c17cff', '#ff9f43', '#ff4d5e', '#8a96a8'];
    const sold = S.trades.filter(t => t.kind === 'sold').reduce((a, t) => a + (t.net || 0), 0), bought = S.trades.filter(t => t.kind === 'bought').reduce((a, t) => a + (t.gross || 0), 0);
    el.innerHTML = `<div class="acct"><div><div class="mut" style="font-size:10.5px">ACCOUNT VALUE</div><div style="font-size:24px;font-weight:700">${money(L.t)}</div>${pct(L.t / F0.t - 1)} <span class="mut">since ${new Date(F0.ts * 1000).toLocaleDateString()}</span><canvas id="nwc" style="width:100%;height:110px;display:block;margin-top:8px"></canvas></div>
      <div><div class="mut" style="font-size:10.5px">ALLOCATION</div><div style="display:flex;height:10px;border-radius:5px;overflow:hidden;margin:6px 0 8px">${cats.map(([, v], i) => `<span style="width:${v / tot * 100}%;background:${colors[i % 7]}"></span>`).join('')}</div>
        <table class="t">${cats.map(([k2, v], i) => `<tr><td><span style="display:inline-block;width:9px;height:9px;border-radius:2px;background:${colors[i % 7]}"></span> ${esc(k2)}</td><td>${money(v)}</td><td class="mut">${(v / tot * 100).toFixed(1)}%</td></tr>`).join('')}
        <tr><td>AH sales, net (logged)</td><td>${money(sold)}</td><td></td></tr><tr><td>AH buys (logged)</td><td>${money(bought)}</td><td></td></tr></table></div>
      <div><div class="mut" style="font-size:10.5px">ORDER HISTORY</div><table class="t"><thead><tr><th>Time</th><th>Side</th><th>Symbol</th><th>Qty</th><th>Value</th></tr></thead><tbody>${S.trades.slice(0, 80).map(t => `<tr data-id="${t.id}"><td class="mut">${new Date(t.ts * 1000).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</td><td class="${t.kind === 'sold' ? 'up' : t.kind === 'bought' ? 'info' : 'mut'}">${esc(t.kind)}</td><td>${esc(tickOf(t.id))} <span class="mut">${esc(t.name || nameOf(t.id))}</span></td><td>${t.count || ''}</td><td>${t.gross ? money(t.kind === 'sold' ? t.net : t.gross) : '<span class="mut">-</span>'}</td></tr>`).join('')}</tbody></table></div></div>`;
    const cv = $('#nwc'); spark(cv, nw.map(x => x.t), L.t >= F0.t);
  }
}

// ---------------------------------------------------------------- alerts
function checkAlerts() {
  const hits = alerts.filter(a => { const m = metrics[a.id]; return m && (a.op === 'below' ? m.cur <= a.price : m.cur >= a.price); });
  const bn = $('#banner');
  if (!hits.length) { bn.style.display = 'none'; return; }
  bn.style.display = 'block';
  bn.innerHTML = '&#128276; ' + hits.map(a => `<b data-id="${a.id}" style="cursor:pointer">${esc(tickOf(a.id))}</b> ${a.op} ${mtx(a.price)} (now ${mtx(metrics[a.id].cur)})`).join(' &nbsp;&middot;&nbsp; ');
  const fresh = hits.filter(a => !fired[a.id + a.op + a.price]); hits.forEach(a => fired[a.id + a.op + a.price] = 1);
  if (fresh.length && 'Notification' in window) {
    try {
      const send = () => new Notification('Midas Terminal', { body: fresh.map(a => `${nameOf(a.id)} ${a.op} ${mtx(a.price)}`).join('\n') });
      if (Notification.permission === 'granted') send(); else if (Notification.permission !== 'denied') Notification.requestPermission().then(p => { if (p === 'granted') send(); });
    } catch (e) { /* not available here */ }
  }
}

// ---------------------------------------------------------------- search
let qi = -1;
function search(q) {
  const box2 = $('#qres'); q = q.trim().toLowerCase(); qi = -1;
  if (!q) { box2.style.display = 'none'; return; }
  const hits = Object.values(metrics).map(m => { const t = tickOf(m.id).toLowerCase(), n = nameOf(m.id).toLowerCase(); const s = t === q ? 3 : t.startsWith(q) ? 2 : n.includes(q) ? 1 : 0; return [s, m]; })
    .filter(x => x[0]).sort((a, b) => b[0] - a[0] || b[1].cur * b[1].qty - a[1].cur * a[1].qty).slice(0, 14).map(x => x[1]);
  box2.innerHTML = hits.map(m => `<div data-id="${m.id}"><span class="tk">${esc(tickOf(m.id))}</span><span>${esc(nameOf(m.id))}</span><span>${mtx(m.cur)}</span>${box(m.d1)}</div>`).join('') || '<div class="mut">No match</div>';
  box2.style.display = 'block';
}
function findItem(q) {
  q = q.trim().toLowerCase(); if (!q) return null;
  const all = Object.values(metrics);
  return (all.find(m => tickOf(m.id).toLowerCase() === q) || all.find(m => nameOf(m.id).toLowerCase() === q) || all.find(m => nameOf(m.id).toLowerCase().includes(q)) || {}).id;
}

// ---------------------------------------------------------------- events
function select(id) { id = +id; if (!metrics[id]) return; sel = id; $('#qres').style.display = 'none'; renderWL(); renderQuote(); if (['alert'].includes(bottomTab)) renderBottom(); }
document.addEventListener('click', e => {
  const t = e.target.closest('[data-star],[data-id],[data-src],[data-fs],[data-tf],[data-ct],[data-ov],[data-lt],[data-bt],[data-sort],[data-act],[data-delalert]');
  if (!t) { if (!e.target.closest('#sw')) $('#qres').style.display = 'none'; return; }
  const ds = t.dataset;
  if (ds.star) { const id = +ds.star; stars = stars.includes(id) ? stars.filter(x => x !== id) : [...stars, id]; store.set('stars', stars); renderWL(); renderQuote(); return; }
  if (ds.src) { srcOn[ds.src] = !srcOn[ds.src]; store.set('src', srcOn); renderBottom(); return; }
  if (ds.fs) { farmSort = ds.fs; store.set('farmSort', farmSort); renderBottom(); return; }
  if (ds.tf) { tf = ds.tf; store.set('tf', tf); renderQuote(); return; }
  if (ds.ct) { ctype = ds.ct; store.set('ctype', ctype); renderQuote(); return; }
  if (ds.ov) { ov[ds.ov] = !ov[ds.ov]; store.set('ov', ov); renderQuote(); return; }
  if (ds.lt) { leftTab = ds.lt; document.querySelectorAll('[data-lt]').forEach(b => b.classList.toggle('on', b === t)); renderWL(); return; }
  if (ds.bt) { bottomTab = ds.bt; renderBottom(); return; }
  if (ds.sort) { const [tab, key] = ds.sort.split(':'); sorts[tab] = key; store.set('sorts', sorts); renderBottom(); return; }
  if (ds.delalert != null) { alerts.splice(+ds.delalert, 1); store.set('alerts', alerts); checkAlerts(); renderBottom(); renderQuote(); return; }
  if (ds.act === 'alert') { bottomTab = 'alert'; renderBottom(); $('#ap') && $('#ap').focus(); return; }
  if (ds.act === 'addalert') { const p = toCopper($('#ap').value); if (p > 0) { alerts.push({ id: sel, op: $('#aop').value, price: p }); store.set('alerts', alerts); checkAlerts(); renderBottom(); renderQuote(); flash('Alert added'); } return; }
  if (ds.act === 'nocmp') { cmpId = null; renderQuote(); return; }
  if (ds.id) select(ds.id);
});
document.addEventListener('input', e => {
  const id = e.target.id;
  if (id === 'q') search(e.target.value);
  if (['tb', 'tq', 'ts', 'tc'].includes(id)) calcTicket();
  if (['sq', 'smin', 'sqty'].includes(id)) {
    store.set('scrf', { q: $('#sq').value, min: +$('#smin').value || 0, qty: +$('#sqty').value || 0 });
    const caret = e.target.selectionStart; renderBottom(); const n = document.getElementById(id); n.focus(); if (n.type === 'text') n.setSelectionRange(caret, caret);
  }
  if (id === 'fr' || id === 'fp') { store.set('flipRoi', (+$('#fr').value || 0) / 100); store.set('flipMin', +$('#fp').value || 0); renderBottom(); const n = document.getElementById(id); n.focus(); }
});
document.addEventListener('change', e => { if (e.target.id === 'tc') calcTicket(); });
document.addEventListener('keydown', e => {
  const q = $('#q');
  if (e.key === '/' && document.activeElement.tagName !== 'INPUT') { e.preventDefault(); q.focus(); q.select(); return; }
  if (document.activeElement === q) {
    const items = [...document.querySelectorAll('#qres div[data-id]')];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); qi = Math.max(0, Math.min(items.length - 1, qi + (e.key === 'ArrowDown' ? 1 : -1))); items.forEach((d, i) => d.classList.toggle('on', i === qi)); }
    if (e.key === 'Enter') { const id = (items[qi] || items[0] || {}).dataset ? (items[qi] || items[0]).dataset.id : findItem(q.value); if (id) { select(id); q.value = ''; q.blur(); } }
    if (e.key === 'Escape') { $('#qres').style.display = 'none'; q.blur(); }
    return;
  }
  if (e.target.id === 'cmp' && e.key === 'Enter') { const id = findItem(e.target.value); if (id) { cmpId = +id; renderQuote(); } else flash('No match for ' + e.target.value); return; }
  if (document.activeElement.tagName === 'INPUT') return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    const ids = [...document.querySelectorAll('#wl .wr')].map(r => +r.dataset.id); const i = ids.indexOf(sel);
    const n = ids[Math.max(0, Math.min(ids.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]; if (n) { e.preventDefault(); select(n); }
  }
});
$('#scope').addEventListener('change', e => selectScope(e.target.value));
$('#chart').addEventListener('mousemove', chartMove);
$('#chart').addEventListener('mouseleave', () => drawChart());
$('#loadbtn').addEventListener('click', () => $('#file').click());
$('#file').addEventListener('change', e => readFiles(e.target.files));
window.addEventListener('dragover', e => { e.preventDefault(); document.body.classList.add('drag'); });
window.addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('drag'); });
window.addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('drag'); readFiles(e.dataTransfer.files); });
let rt; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (S) { renderIdx(); renderWL(); renderQuote(); if (bottomTab === 'acct') renderBottom(); } }, 150); });
function flash(t) { const f = $('#flash'); f.textContent = t; f.classList.add('show'); setTimeout(() => f.classList.remove('show'), 2500); }

// ---------------------------------------------------------------- loading
let files = {};
async function readFiles(list) {
  const got = {};
  for (const f of list) {
    const txt = await f.text();
    if (/MidasFarmDB\s*=/.test(txt)) got.farm = MT.parseLua(txt).MidasFarmDB;
    else if (/MidasDB\s*=/.test(txt)) got.midas = MT.parseLua(txt).MidasDB;
  }
  if (!got.midas && !got.farm) { flash('That is not Midas.lua or MidasFarm.lua'); return; }
  files = Object.assign({}, files, got);
  rebuild(); flash('Loaded ' + Object.keys(got).map(k => k === 'midas' ? 'Midas.lua' : 'MidasFarm.lua').join(' + '));
}
function rebuild() {
  const keep = sel;
  if (files.midas || window.MIDAS_API) setModel(MT.buildModel(files, window.MIDAS_API || null));
  else if (window.MIDAS_MODEL) setModel(window.MIDAS_MODEL);
  if (keep && metrics[keep]) select(keep);
}
function loadRaw() {
  const R = window.MIDAS_RAW; if (!R || !R.midas) return false;
  files.midas = MT.parseLua(R.midas).MidasDB;
  if (R.farm) files.farm = MT.parseLua(R.farm).MidasFarmDB;
  return true;
}
try {
  loadRaw();
  if (files.midas || window.MIDAS_API) setModel(MT.buildModel(files, window.MIDAS_API || null));
  else if (window.MIDAS_MODEL) { // web snapshot: model was built ahead of time
    const W = window.MIDAS_MODEL; setModel(MT.buildModel(W.files || {}, W.api || null));
  } else $('#empty').style.display = 'flex';
} catch (err) { console.error(err); $('#empty').style.display = 'flex'; $('#empty-msg').textContent = 'Could not read the data: ' + err.message; }

// desktop mode: the launcher refreshes data.js on every WoW save and the collector writes api_data.js hourly
if (location.protocol === 'file:') {
  const reload = (src, key, after) => {
    const prev = JSON.stringify((window[key] || {}).loadedAt || (window[key] || {}).updated || '');
    const s = document.createElement('script'); s.src = src + '?t=' + Date.now();
    s.onload = () => { s.remove(); const now = JSON.stringify((window[key] || {}).loadedAt || (window[key] || {}).updated || ''); if (now !== prev) { try { after(); rebuild(); flash('New market data loaded'); } catch (e) { console.error(e); } } };
    s.onerror = () => s.remove(); document.body.appendChild(s);
  };
  setInterval(() => { reload('data.js', 'MIDAS_RAW', loadRaw); reload('api_data.js', 'MIDAS_API', () => {}); }, 30000);
}
window.MTUI = { select, rebuild };
})();
