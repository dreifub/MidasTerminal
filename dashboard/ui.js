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
let tf = store.get('tf', '1M'), ctype = store.get('ctype', 'candle'), ov = Object.assign({ ma7: true, ma20: false, fair: true, bb: false, rsi: false, macd: false }, store.get('ov', {})), cmpId = null;
let leftTab = 'watch', bottomTab = store.get('bt', 'farm'), view = 'page', rtab = store.get('rtab', 'sum'), KS = null;
let srcOn = store.get('src', null), farmSort = store.get('farmSort', 'value');
let stars = store.get('stars', []), alerts = store.get('alerts', []);
let sorts = Object.assign({ pos: 'value', flip: 'profit', scr: 'score', craft: 'best', de: 'profit' }, store.get('sorts', {}));
let craftMode = store.get('craftMode', 'craft'), craftProfs = store.get('craftProfs', null), craftKnown = store.get('craftKnown', false);
let fired = {};
let palerts = store.get('palerts', []);   // profit alerts: { kind: 'flip' | 'de' | 'craft', id?: product, minP: copper, minRoi: 0-1 }
let events = store.get('events', []);     // chart events: { d: day index, label }
let wls = store.get('wls', null);
if (!wls || !wls.lists) wls = { active: 'Main', lists: { Main: stars.slice() } };
if (!wls.lists[wls.active]) wls.active = Object.keys(wls.lists)[0];
stars = wls.lists[wls.active];
const saveWls = () => { stars = wls.lists[wls.active]; store.set('wls', wls); };
Object.assign(MT.universe, store.get('univ', {}));
let theme = store.get('theme2', 'bbg'); document.documentElement.dataset.theme = theme === 'bbg' ? 'bbg' : '';
let slots = store.get('slots', [null, null, null, null]), activeSlot = 0, slotTf = store.get('slotTf', ['1M', '1W', '1M', '3D']);
let preset = store.get('preset', 'all'), tsOnlySel = false, prevCur = null, changed = {};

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
  if (!scope) { $('#empty').style.display = 'flex'; return; }
  selectScope(scope);
}
function fillScope() {
  const el = $('#scope'); if (!el || !M) return;
  const keys = Object.keys(M.scopes).filter(k => Object.keys(M.scopes[k].items).length), cur = store.get('scope', null);
  el.innerHTML = keys.map(k => `<option ${k === cur ? 'selected' : ''}>${esc(k)}</option>`).join('');
}
function selectScope(sc) {
  store.set('scope', sc); S = M.scopes[sc]; metrics = {}; newsCache = null; fillScope();
  $('#empty').style.display = 'none';
  Object.entries(S.items).forEach(([id, it]) => { const m = MT.analyze(it, S.last); if (m) { m.id = +id; metrics[id] = m; } });
  IX = MT.indices(S);
  if (!sel || !metrics[sel]) sel = +(store.get('sel', null) || 0);
  if (!metrics[sel]) sel = (farmList()[0] || Object.values(metrics)[0] || {}).id;
  checkAlerts(); renderFeed(); renderAll();
}
// ---------------------------------------------------------------- error log (collector / launcher / install + this dashboard)
const REPO = 'dreifub/MidasTerminal';
function jsErrors() { try { return JSON.parse(localStorage.getItem('mt.jserr') || '[]'); } catch (e) { return []; } }
function allErrors() { return [...(((window.MIDAS_STATUS || {}).errors) || []), ...jsErrors()].sort((a, b) => b.ts - a.ts); }
function renderErrPill() {
  const st = window.MIDAS_STATUS || {}, lr = st.lastRun, errs = allErrors();
  const since = lr && lr.ok ? lr.ts : 0;
  const recent = errs.filter(e => e.ts > since && e.ts > Date.now() / 1000 - 7 * 86400);
  const pill = $('#errpill');
  if (recent.length || (lr && lr.ok === false)) { pill.style.display = ''; pill.innerHTML = `&#9888; ${recent.length || 1} error${recent.length === 1 ? '' : 's'}`; pill.title = 'Open the Logs tab'; }
  else pill.style.display = 'none';
  $('#logstab').innerHTML = 'Logs' + (recent.length ? ` <span class="dn">(${recent.length})</span>` : '');
}
const mask = t => String(t).replace(/([A-Z]:\\Users\\)[^\\\s]+/gi, '$1<you>');
function reportUrl(extra) {
  const st = window.MIDAS_STATUS || {}, lr = st.lastRun || {}, errs = allErrors().slice(0, 25);
  const ver = lr.version || '?';
  const log = errs.map(e => `${new Date(e.ts * 1000).toLocaleString()}  [${e.src}] ${e.msg}`).join('\n');
  let body = `**What happened** (add anything you noticed):\n${extra || ''}\n\n**Version:** ${ver}  \n**Browser:** ${navigator.userAgent}  \n**Feed:** ${S && S.api ? 'Blizzard API, last pull ' + ago(S.api.updated) : 'Midas scans only'}  \n**Last collector run:** ${lr.ts ? new Date(lr.ts * 1000).toLocaleString() + (lr.ok ? ' OK' : ' FAILED: ' + lr.msg) : 'none'}\n\n**Error log**\n\`\`\`\n${log || '(empty)'}\n\`\`\``;
  body = mask(body); if (body.length > 6000) body = body.slice(0, 6000) + '\n...(trimmed)';
  const title = mask(`[Error report] v${ver} ` + ((errs[0] && errs[0].msg) || 'dashboard')).slice(0, 120);
  return `https://github.com/${REPO}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
}

function renderAll() {
  if (!S) return;
  $('#trade').style.display = view === 'trade' ? '' : 'none'; $('#trade').classList.toggle('full', view === 'trade' && full);
  $('#markets').style.display = view === 'markets' ? 'grid' : 'none'; $('#charts').style.display = view === 'charts' ? 'grid' : 'none'; $('#page').style.display = view === 'page' ? '' : 'none';
  $('#idx').style.display = view === 'page' && page.k === 'brief' ? 'none' : '';
  renderIdx(); renderErrPill(); renderFkeys(); renderUpd(); renderNewsbar();
  if (view === 'markets') renderMarkets(); else if (view === 'charts') renderCharts(); else if (view === 'page') renderPage(); else if (full) renderBottom(); else { renderWL(); renderQuote(); renderBottom(); }
  numberLines();
  if (window.MTWS) window.MTWS.afterRender();
}

function renderFeed() {
  const f = $('#feed'); let state = 'stale', txt;
  if (S.api) {
    const snap = S.api.snapshotAt || S.api.updated, now = Date.now() / 1000, mins = Math.min(60, Math.round((snap + 3600 - now) / 60));   // capped: a PC clock that's a bit off can't show nonsense
    state = now - snap < 2.5 * 3600 ? 'live' : 'stale';
    txt = `${state === 'live' ? 'LIVE' : 'DELAYED'} &middot; AH snapshot ${ago(snap)} &middot; ${mins > 0 ? 'next ~' + mins + 'm' : 'next due, checking every 5m'}`;
  }
  else { const age = Math.round((Date.now() - MT.dayDate(S.last).getTime()) / 864e5); txt = `Midas scans &middot; last ${fmtDay(S.last)}`; state = age <= 1 ? 'live' : 'stale'; }
  f.innerHTML = `<i class="dot ${state}"></i><span>${txt}</span>`;
  // Umbral Market's terms: a visible "Data by Umbral Market" link wherever its prices can appear
  const ub = $('#umbral'); if (ub) ub.style.display = S.umbral ? '' : 'none';
  f.title = S.api ? `Hourly auto-tracking is on (${(S.api.auctions || 0).toLocaleString()} auctions in the last pull)` : 'Auto-tracking is off: run "Midas Terminal - API setup" from the Start menu to turn on hourly updates';
}
setInterval(() => { const d = new Date(); $('#clock').textContent = d.toLocaleDateString([], { month: 'short', day: '2-digit' }) + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }); }, 1000);

// ---------------------------------------------------------------- sparkline
// many sparklines at once: measure them all first, then draw (measuring between draws re-lays out the page each time)
function sparks(list) { const sz = list.map(([cv]) => [cv.clientWidth, cv.clientHeight]); list.forEach(([cv, v, up], i) => spark(cv, v, up, sz[i][0], sz[i][1])); }
function spark(cv, vals, up, w, h) {
  if (!cv) return; const dpr = window.devicePixelRatio || 1, W = w != null ? w : cv.clientWidth, H = h != null ? h : cv.clientHeight;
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
  sparks([...el.querySelectorAll('canvas[data-ix]')].map(cv => { const s = IX[cv.dataset.ix]; return [cv, s.ser.map(p => p[1]), s.chg >= 0]; }));
}

// ---------------------------------------------------------------- watchlist
function wlRows() {
  const all = Object.values(metrics).filter(MT.inU);
  switch (leftTab) {
    case 'gain': return all.sort((a, b) => b.d1 - a.d1).slice(0, 80);
    case 'lose': return all.sort((a, b) => a.d1 - b.d1).slice(0, 80);
    case 'sq': return all.filter(m => m.days >= 3).sort((a, b) => a.supply - b.supply).slice(0, 80);
    case 'act': return activeRank(all).rows.slice(0, 80);
    default: {
      const ids = wls.active === 'Midas watch' ? M.watch : wls.lists[wls.active] || [];
      return ids.map(id => metrics[id]).filter(Boolean);
    }
  }
}
function rangeBar(m) {
  const it = S.items[m.id], w = it.candles.filter(c => c.d > S.last - 30); if (!w.length) return '';
  const lo = Math.min(...w.map(c => c.l)), hi = Math.max(...w.map(c => c.h)), x = hi > lo ? (m.cur - lo) / (hi - lo) * 100 : 50;
  return `<div class="rbar" title="30-day range ${mtx(lo)} - ${mtx(hi)}"><i style="left:calc(${Math.max(0, Math.min(100, x))}% - 1px)"></i></div>`;
}
function renderWL() {
  const rows = wlRows();
  const bar = leftTab === 'watch' ? `<div class="wlbar"><select id="wlsel" title="Watchlist">${[...Object.keys(wls.lists), ...(M.watch.length ? ['Midas watch'] : [])].map(n => `<option ${n === wls.active ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select><button class="btn2" data-wlact="new" title="New watchlist">+</button><button class="btn2" data-wlact="del" title="Delete this watchlist">&times;</button></div>` : '';
  $('#wl').innerHTML = bar + (rows.length ? rows.map(m => `<div class="wr ${m.id === sel ? 'on' : ''}" data-id="${m.id}">
      <span class="star ${stars.includes(m.id) ? 'on' : ''}" data-star="${m.id}" title="Add to / remove from ${esc(wls.active)}">${stars.includes(m.id) ? '&#9733;' : '&#9734;'}</span>
      <span class="nm"><span class="tk">${esc(tickOf(m.id))}</span><small>${esc(nameOf(m.id))}</small>${rangeBar(m)}</span>
      <canvas data-sp="${m.id}"></canvas>
      <span class="px">${mtx(m.cur)}<small>${leftTab === 'sq' ? pct(m.supply, true) : pct(m.d1)}</small></span></div>`).join('')
    : `<div class="hint">${leftTab === 'watch' ? 'Click &#9734; on any item to add it to this watchlist. Make more lists with +, or type <code>WL name</code>.' : 'Nothing passes the universe filter (UNIV) yet.'}</div>`);
  sparks([...$('#wl').querySelectorAll('canvas[data-sp]')].map(cv => { const m = metrics[cv.dataset.sp]; return [cv, m.spark, m.spark[m.spark.length - 1] >= m.spark[0]]; }));
  applyFlash($('#wl'));
}

// ---------------------------------------------------------------- quote header, tools, stats
// long-term history: hist/bNN.js written by the collector once a day, loaded only for items you open
const histState = {};
function refreshMetrics(ids) { ids.forEach(id => { const it = S.items[id]; if (!it) return; const m = MT.analyze(it, S.last); if (m) { m.id = +id; metrics[id] = m; } }); }
function ensureHist(id) {
  const b = MT.histBucket(S, id); if (b < 0) return;
  const today = MT.dayOfTs(Date.now() / 1000);
  if (histState.day !== today) { Object.keys(histState).forEach(k => delete histState[k]); histState.day = today; window.MT_HIST = {}; }   // files are rewritten at local midnight
  if (histState[b] === 'done') { const it = S.items[id]; if (it && it.histB !== b) refreshMetrics(MT.mergeHist(S, b)); return; }
  if (histState[b]) return;
  loadHist(b, today);
}
// A history file can be read while the collector is rewriting it: the browser then reports a bare
// "Script error." and the file registers nothing. Retry instead of giving up on that bucket for good.
const histTries = {};
function loadHist(b, today) {
  histState[b] = 'loading';
  const sc = document.createElement('script'); sc.src = 'hist/b' + String(b).padStart(2, '0') + '.js?d=' + today;
  const again = why => {
    sc.remove(); const n = histTries[b] = (histTries[b] || 0) + 1;
    if (n > 5) { histState[b] = 'none'; if (window.MT_logError) window.MT_logError('History file b' + String(b).padStart(2, '0') + ' could not be read after 6 tries (' + why + '). Charts for some items show less history until the page is reloaded.'); return; }
    if (n === 1 && window.MT_logError) window.MT_logError('History file b' + String(b).padStart(2, '0') + ' was busy (' + why + ') - the collector is probably rewriting it. Retrying; no action needed.');
    histState[b] = 'retry';   // truthy, so a re-render does not start a second load and burn the retries
    setTimeout(() => { if (histState[b] === 'retry' && histState.day === today) loadHist(b, today); }, 2000 * n);
  };
  sc.onload = () => {
    if (!(window.MT_HIST || {})[b]) return again('half-written');   // loaded but registered nothing
    histState[b] = 'done'; histTries[b] = 0; sc.remove(); const ids = MT.mergeHist(S, b); refreshMetrics(ids); if (window.MTWS) window.MTWS.histLoaded(ids);
    if (view === 'page' && page.k === 'hp' && ids.map(Number).includes(+page.id)) renderAll(); else if (ids.map(Number).includes(+sel) && view === 'trade') renderQuote(); else if (view === 'charts' && ids.map(Number).some(i => slots.includes(i))) renderCharts(); };
  sc.onerror = () => again('not there');   // being replaced right now, or no history file yet
  document.head.appendChild(sc);
}
function renderQuote() {
  if (view !== 'trade' || full) { store.set('sel', sel); return; }
  ensureHist(sel);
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
    <a class="btn2" style="text-decoration:none" target="_blank" rel="noopener" href="https://www.wowhead.com/classic/item=${sel}">Wowhead &#8599;</a>${S.umbral ? `<a class="btn2" style="text-decoration:none" target="_blank" rel="noopener" title="Price history on Umbral Market" href="https://umbralmarket.com/forever/item/${sel}">Umbral &#8599;</a>` : ''}`;
  const T = ['1D', '3D', '1W', '1M', '3M', 'All'];
  $('#tools').innerHTML = T.map(t => `<button class="tab ${tf === t ? 'on' : ''}" data-tf="${t}">${t}</button>`).join('') + '<span class="sep"></span>' +
    `<button class="tab ${ctype === 'candle' ? 'on' : ''}" data-ct="candle">Candles</button><button class="tab ${ctype === 'line' ? 'on' : ''}" data-ct="line">Line</button><span class="sep"></span>` +
    [['ma7', 'MA 7', '--ma1'], ['ma20', 'MA 20', '--ma2'], ['bb', 'Bollinger', '--info'], ['fair', 'Fair', '--gold'], ['rsi', 'RSI', '--ma2'], ['macd', 'MACD', '--ma1']].map(([k, l, c]) => `<button class="tab ov ${ov[k] ? 'on' : ''}" data-ov="${k}"><i style="background:var(${c})"></i>${l}</button>`).join('') +
    `<span class="sep"></span><input id="cmp" placeholder="Compare..." value="${cmpId ? esc(tickOf(cmpId)) : ''}" title="Type a symbol or name and press Enter">${cmpId ? '<button class="tab" data-act="nocmp">&times;</button>' : ''}`;
  KS = MT.keyStats(sel, S, m, IX);
  $('#perf').innerHTML = [['1D', '1 day'], ['5D', '5 days'], ['1M', '1 month'], ['3M', '3 months'], ['ALL', 'Since tracked']].map(([k, l]) => `<div>${l}<b>${KS.perf[k] == null ? '<span class="mut">-</span>' : pct(KS.perf[k])}</b></div>`).join('') +
    `<div>Fair value<b>${money(m.fair)}</b></div><div>Upside to fair<b>${pct(KS.upside)}</b></div><div>Rating<b class="${KS.score >= .15 ? 'up' : KS.score <= -.15 ? 'dn' : 'mut'}">${KS.rating}</b></div>`;
  drawChart(); renderRight();
}

// ---------------------------------------------------------------- main chart
let chartGeom = null;
function chartData(id, tfx) {
  tfx = tfx || tf;
  const it = S.items[id]; if (!it) return null;
  if (tfx === '1D' || tfx === '3D') {
    const hrs = tfx === '1D' ? 24 : 72, cutoff = Date.now() / 1000 - hrs * 3600;
    const pts = it.pts.filter(p => p[0] >= cutoff);
    if (pts.length >= 2) return { intraday: true, rows: pts.map(p => ({ t: p[0], o: p[1], h: p[1], l: p[1], c: p[1], q: p[2] })) };
  }
  const days = { '1W': 7, '1M': 31, '3M': 92, 'All': 9999 }[tfx] || 7;
  return { intraday: false, rows: it.candles.filter(c => c.d > S.last - days).map(c => ({ t: c.d, o: c.o, h: c.h, l: c.l, c: c.c, q: c.q, sold: c.sold || 0 })) };
}
function drawChart() { chartGeom = drawChartOn($('#chart'), sel, { tf, ctype, ov, cmp: cmpId, legend: true }); }
function drawChartOn(cv, id, o) {
  const dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
  cv.width = W * dpr; cv.height = H * dpr; const g = cv.getContext('2d'); g.scale(dpr, dpr);
  const D = chartData(id, o.tf);
  if (!D || !D.rows.length) { g.fillStyle = css('--mut'); g.font = '12px sans-serif'; g.fillText('No data for this range', 20, 30); return null; }
  const rows = D.rows, m = metrics[id], n = rows.length, daily = !D.intraday, ov = o.ov || {}, ctype = o.ctype || 'candle', cmpId = o.cmp;
  const it = S.items[id], allC = it.candles, first = allC.length - n;
  const subs = daily ? ['rsi', 'macd'].filter(k => ov[k]) : [];
  const padL = 10, padR = 70, padT = 26, padB = 22, subH = Math.max(50, H * .14);
  const volH = Math.max(26, H * .12), plotH = H - padT - padB - volH - 6 - subs.length * (subH + 8);
  const slot = (W - padL - padR) / Math.max(n, 1), X = i => padL + slot * (i + .5);
  g.font = '11px Inter, Segoe UI, sans-serif'; g.lineWidth = 1;
  // compare mode: both as % from first visible close
  let cmp = null;
  if (cmpId && S.items[cmpId] && cmpId !== id) {
    const cd = chartData(cmpId, o.tf); if (cd && cd.rows.length) {
      const map = new Map(cd.rows.map(r => [D.intraday ? Math.round(r.t / 3600) : r.t, r.c]));
      cmp = rows.map(r => map.get(D.intraday ? Math.round(r.t / 3600) : r.t) ?? null);
    }
  }
  const asPct = !!cmp, base0 = rows[0].c, cbase = cmp ? cmp.find(v => v != null) : null;
  const val = v => asPct ? (v / base0 - 1) : v;
  const bb = daily && ov.bb && !asPct ? MT.boll(allC).slice(first) : null;
  let lo = Infinity, hi = -Infinity;
  // scale to where the price normally trades: one troll listing or spike day can't flatten the chart
  const cs0 = rows.map(r => val(r.c)).filter(isFinite).sort((a, b) => a - b), pq = q => cs0[Math.min(cs0.length - 1, Math.max(0, Math.round(q * (cs0.length - 1))))];
  const ext = Math.max((pq(.95) - pq(.05)) * .6, Math.abs(pq(.5)) * .06), capLo = pq(.05) - ext, capHi = pq(.95) + ext;
  let clipped = false;
  rows.forEach(r => { let a = val(asPct ? r.c : r.l), b = val(asPct ? r.c : r.h); if (cs0.length >= 5) { if (a < capLo) { a = capLo; clipped = true; } if (b > capHi) { b = capHi; clipped = true; } } lo = Math.min(lo, a); hi = Math.max(hi, b); });
  if (cmp) cmp.forEach(v => { if (v != null) { const p = v / cbase - 1; lo = Math.min(lo, p); hi = Math.max(hi, p); } });
  if (bb) bb.forEach(b => { if (b) { lo = Math.min(lo, b.lo); hi = Math.max(hi, b.up); } });
  if (!asPct && ov.fair && m) { lo = Math.min(lo, m.fair); hi = Math.max(hi, m.fair); }
  if (hi === lo) { hi += Math.abs(hi) * .05 || 1; lo -= Math.abs(lo) * .05 || 1; }
  const pad = (hi - lo) * .08; hi += pad; lo -= pad; if (!asPct) lo = Math.max(0, lo);
  const Y = v => padT + (1 - (Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * plotH;   // off-scale values sit on the edge
  const tagY = Y(val(rows[n - 1].c));
  for (let k = 0; k <= 5; k++) {
    const v = lo + (hi - lo) * k / 5, y = Y(v);
    g.strokeStyle = css('--grid'); g.beginPath(); g.moveTo(padL, y); g.lineTo(W - padR, y); g.stroke();
    if (Math.abs(y - tagY) > 13) { g.fillStyle = css('--mut'); g.fillText(asPct ? (v * 100).toFixed(1) + '%' : mtx(v), W - padR + 6, y + 4); }   // the last-price tag covers labels near it
  }
  if (clipped) { g.fillStyle = css('--dim'); g.fillText('\u2195 spikes clipped to fit', padL + 4, padT + plotH - 6); }
  // Bollinger band
  if (bb) {
    g.beginPath(); let st = false; bb.forEach((b, i) => { if (!b) return; st ? g.lineTo(X(i), Y(b.up)) : (g.moveTo(X(i), Y(b.up)), st = true); });
    for (let i = n - 1; i >= 0; i--) if (bb[i]) g.lineTo(X(i), Y(bb[i].lo));
    g.closePath(); g.fillStyle = 'rgba(69,166,255,.08)'; g.fill();
    ['up', 'lo', 'mid'].forEach(k => { g.beginPath(); let s2 = false; bb.forEach((b, i) => { if (!b) return; s2 ? g.lineTo(X(i), Y(b[k])) : (g.moveTo(X(i), Y(b[k])), s2 = true); }); g.strokeStyle = k === 'mid' ? 'rgba(69,166,255,.5)' : 'rgba(69,166,255,.8)'; g.stroke(); });
  }
  // volume (units listed)
  const useSold = rows.some(r => r.sold > 0), vv = r => useSold ? (r.sold || 0) : (r.q || 0);
  const vTop = padT + plotH + 6, maxQ = Math.max(1, ...rows.map(vv));
  rows.forEach((r, i) => { if (!vv(r)) return; g.fillStyle = r.c >= r.o ? css('--upa') : css('--dna'); const h = vv(r) / maxQ * volH; g.fillRect(X(i) - Math.max(1, slot * .35), vTop + volH - h, Math.max(2, slot * .7), h); });
  g.fillStyle = css('--dim'); g.fillText((useSold ? 'Sold (est.) ' : 'Listed ') + maxQ.toLocaleString(), padL + 2, vTop + 10);
  if (!asPct && ov.fair && m) { g.setLineDash([4, 4]); g.strokeStyle = css('--gold'); g.beginPath(); g.moveTo(padL, Y(m.fair)); g.lineTo(W - padR, Y(m.fair)); g.stroke(); g.setLineDash([]); }
  const lineUp = rows[n - 1].c >= rows[0].c;
  if (ctype === 'candle' && !asPct && daily) {
    const bw = Math.max(2, Math.min(14, slot * .62));
    rows.forEach((r, i) => {
      const col = r.c >= r.o ? css('--up') : css('--dn'), x = X(i);
      g.strokeStyle = col; g.beginPath(); g.moveTo(x, Y(r.h)); g.lineTo(x, Y(r.l)); g.stroke();
      const y1 = Y(Math.max(r.o, r.c)), y2 = Y(Math.min(r.o, r.c)); g.fillStyle = col; g.fillRect(x - bw / 2, y1, bw, Math.max(1, y2 - y1));
    });
  } else {
    const col = asPct ? css('--tx') : (lineUp ? css('--up') : css('--dn'));
    if (!asPct) {
      const gr = g.createLinearGradient(0, padT, 0, padT + plotH); gr.addColorStop(0, lineUp ? css('--upa') : css('--dna')); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.beginPath(); rows.forEach((r, i) => i ? g.lineTo(X(i), Y(r.c)) : g.moveTo(X(i), Y(r.c))); g.lineTo(X(n - 1), padT + plotH); g.lineTo(X(0), padT + plotH); g.closePath(); g.fillStyle = gr; g.fill();
    }
    g.beginPath(); rows.forEach((r, i) => { const y = Y(val(r.c)); i ? g.lineTo(X(i), y) : g.moveTo(X(i), y); }); g.strokeStyle = col; g.lineWidth = 1.8; g.stroke(); g.lineWidth = 1;
  }
  if (!asPct && daily) [['ma7', 7, '--ma1'], ['ma20', 20, '--ma2']].forEach(([k, len, c]) => {
    if (!ov[k]) return; const ma = MT.sma(allC, len).slice(first);
    g.beginPath(); let st = false; ma.forEach((v, i) => { if (v == null) return; st ? g.lineTo(X(i), Y(v)) : (g.moveTo(X(i), Y(v)), st = true); });
    g.strokeStyle = css(c); g.lineWidth = 1.3; g.stroke(); g.lineWidth = 1;
  });
  if (cmp) { g.beginPath(); let st = false; cmp.forEach((v, i) => { if (v == null) return; const y = Y(v / cbase - 1); st ? g.lineTo(X(i), y) : (g.moveTo(X(i), y), st = true); }); g.strokeStyle = css('--cmp'); g.lineWidth = 1.8; g.stroke(); g.lineWidth = 1; }
  // chart events (EVENT command / Alerts tab): dashed line at the first bar on or after the event day
  if (events.length) {
    const dayOf = r => daily ? r.t : MT.dayOfTs(r.t), d0 = dayOf(rows[0]), d1 = dayOf(rows[n - 1]);
    g.save(); g.setLineDash([3, 4]); g.font = '10.5px Inter, Segoe UI, sans-serif';
    events.filter(ev => ev.d >= d0 && ev.d <= d1).forEach((ev, k) => {
      const i = rows.findIndex(r => dayOf(r) >= ev.d); if (i < 0) return;
      const x = Math.round(X(i) - (daily ? slot / 2 : 0)) + .5;
      g.strokeStyle = css('--gold'); g.globalAlpha = .7; g.beginPath(); g.moveTo(x, padT); g.lineTo(x, padT + plotH); g.stroke(); g.globalAlpha = 1;
      const lb = ev.label.length > 22 ? ev.label.slice(0, 21) + '\u2026' : ev.label, tw = g.measureText(lb).width + 8, lx = Math.min(x + 3, W - padR - tw);
      g.fillStyle = css('--p2'); g.fillRect(lx, padT + 2 + (k % 3) * 15, tw, 14); g.fillStyle = css('--gold'); g.fillText(lb, lx + 4, padT + 12 + (k % 3) * 15);
    });
    g.restore();
  }
  const lastV = val(rows[n - 1].c), ly = Y(lastV);
  g.fillStyle = lineUp ? css('--up') : css('--dn'); g.fillRect(W - padR + 1, ly - 9, padR - 2, 18);
  g.fillStyle = '#06110b'; g.font = 'bold 11px Inter, Segoe UI, sans-serif'; g.fillText(asPct ? (lastV * 100).toFixed(1) + '%' : mtx(lastV), W - padR + 6, ly + 4);
  g.font = '11px Inter, Segoe UI, sans-serif';
  // indicator sub-panes
  let top = vTop + volH + 8;
  subs.forEach(k => {
    const y0 = top, y1 = top + subH; top = y1 + 8;
    g.strokeStyle = css('--ln'); g.beginPath(); g.moveTo(padL, y0 - 4); g.lineTo(W - padR, y0 - 4); g.stroke();
    g.fillStyle = css('--mut');
    if (k === 'rsi') {
      const r = MT.rsi(allC).slice(first), Yr = v => y0 + (1 - v / 100) * subH;
      [30, 70].forEach(v => { g.setLineDash([3, 3]); g.strokeStyle = css('--dim'); g.beginPath(); g.moveTo(padL, Yr(v)); g.lineTo(W - padR, Yr(v)); g.stroke(); g.setLineDash([]); g.fillText(v, W - padR + 6, Yr(v) + 4); });
      const has = r.some(v => v != null);
      if (has) { g.beginPath(); let st = false; r.forEach((v, i) => { if (v == null) return; st ? g.lineTo(X(i), Yr(v)) : (g.moveTo(X(i), Yr(v)), st = true); }); g.strokeStyle = css('--ma2'); g.lineWidth = 1.4; g.stroke(); g.lineWidth = 1; }
      g.fillStyle = css('--mut'); g.fillText(has ? 'RSI 14' : 'RSI 14 - needs 15 days of data', padL + 2, y0 + 10);
    } else {
      const mc = MT.macd(allC).slice(first), vals = mc.flatMap(x => [x.macd, x.signal, x.hist]).filter(v => v != null);
      if (!vals.length) { g.fillText('MACD 12/26/9 - needs 35 days of data', padL + 2, y0 + 10); return; }
      const mx = Math.max(...vals.map(Math.abs)) || 1, Ym = v => y0 + subH / 2 - v / mx * subH / 2;
      mc.forEach((x, i) => { if (x.hist == null) return; g.fillStyle = x.hist >= 0 ? css('--upa') : css('--dna'); g.fillRect(X(i) - Math.max(1, slot * .3), Math.min(Ym(0), Ym(x.hist)), Math.max(2, slot * .6), Math.abs(Ym(x.hist) - Ym(0))); });
      [['macd', '--ma1'], ['signal', '--cmp']].forEach(([f, c]) => { g.beginPath(); let st = false; mc.forEach((x, i) => { if (x[f] == null) return; st ? g.lineTo(X(i), Ym(x[f])) : (g.moveTo(X(i), Ym(x[f])), st = true); }); g.strokeStyle = css(c); g.stroke(); });
      g.fillStyle = css('--mut'); g.fillText('MACD 12/26/9', padL + 2, y0 + 10);
    }
  });
  g.fillStyle = css('--mut');
  const step = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((W - padL - padR) / 70))));
  rows.forEach((r, i) => { if (i % step) return; const t = D.intraday ? new Date(r.t * 1000).toLocaleString([], { weekday: 'short', hour: 'numeric' }) : fmtDay(r.t); g.fillText(t, Math.max(padL, Math.min(W - padR - 50, X(i) - 20)), H - 6); });
  const geom = { rows, X, slot, padL, padR, padT, plotH, W, H, intraday: D.intraday, cmp, cbase, asPct, id };
  if (o.legend) { chartGeom = geom; legend(n - 1); }
  return geom;
}
function legend(i) {
  const G = chartGeom; if (!G) return; const r = G.rows[i];
  const useSold = G.rows.some(x => x.sold > 0);
  const when = G.intraday ? new Date(r.t * 1000).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : MT.dayDate(r.t).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  let h = `<b>${esc(tickOf(sel))}</b>${when} &nbsp; O <b>${mtx(r.o)}</b> H <b>${mtx(r.h)}</b> L <b>${mtx(r.l)}</b> C <b>${mtx(r.c)}</b> Listed <b>${r.q ? r.q.toLocaleString() : '-'}</b>${useSold ? ` Sold <b>${(r.sold || 0).toLocaleString()}</b>` : ''}`;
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

// ---------------------------------------------------------------- right column: summary / level 2 / ticket
function renderRight() {
  document.querySelectorAll('[data-rt]').forEach(b => b.classList.toggle('on', b.dataset.rt === rtab));
  $('#rsum').style.display = rtab === 'sum' ? '' : 'none';
  $('#l2').style.display = $('#depth').style.display = rtab === 'l2' ? '' : 'none';
  $('#tkt').style.display = rtab === 'tkt' ? '' : 'none';
  $('#l2age').textContent = '';
  if (rtab === 'sum') renderSummary(); else if (rtab === 'l2') renderL2(); else renderTicket();
}
// imported market history (Load file / drag and drop)
function importsHtml() {
  const fmt = d => d == null ? '?' : MT.dayDate(d).toLocaleDateString([], { month: 'short', day: 'numeric' });
  const rows = imports.map(x => `<tr><td class="l">${esc(x.file)}</td><td class="l">${x.kind === 'atr' ? 'Auctionator' : 'Midas'}</td><td class="l">${esc((x.info.realms || []).join(', '))}</td><td>${(x.info.items || 0).toLocaleString()}</td><td>${fmt(x.info.from)} - ${fmt(x.info.to)}</td><td>${new Date(x.added).toLocaleDateString()}</td><td><button class="btn2" data-delimp="${esc(x.key)}">Remove</button></td></tr>`).join('');
  return `<div class="ph"><h3>Imported market data</h3><span class="mut" style="font-size:10.5px">from friends' Midas.lua / Auctionator.lua - prices only, never their characters, gold or trades. Your own data always wins. Add more with <b>Load file</b> or by dropping a file here.</span></div>
    <table class="t"><thead><tr><th class="l">File</th><th class="l">From</th><th class="l">Realm</th><th>Items</th><th>Days</th><th>Added</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="7" class="mut">Nothing imported.</td></tr>'}</tbody></table>`;
}
// data coverage (missed hours) and storage, from the collector's snapshot times
function coverageHtml() {
  const cv = (S && S.coverage) || [], st = S && S.storage;
  if (!cv.length) return '';
  const now = Date.now() / 1000, gaps = [];
  for (let i = 1; i < cv.length; i++) { const d = cv[i] - cv[i - 1]; if (d > 100 * 60) gaps.push([cv[i - 1], cv[i], Math.round(d / 3600) - 1]); }
  const last = cv[cv.length - 1]; if (now - last > 100 * 60) gaps.push([last, now, Math.round((now - last) / 3600) - 1, true]);
  const win = h => { const from = now - h * 3600, got = cv.filter(t => t >= from).length, miss = gaps.reduce((a, g) => a + (g[1] > from ? Math.max(0, Math.round((Math.min(g[1], now) - Math.max(g[0], from)) / 3600) - (g[0] >= from ? 1 : 0)) : 0), 0);
    const tot = got + miss; return tot ? `<b class="${miss ? (got / tot > .95 ? 'warn' : 'dn') : 'up'}">${got}/${tot}</b> <span class="mut">(${(100 * got / tot).toFixed(0)}%)</span>` : '<span class="mut">-</span>'; };
  const fmt = t => new Date(t * 1000).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const gl = gaps.filter(g => g[2] > 0).slice(-6).reverse().map(g => `<li>${fmt(g[0])} &rarr; ${g[3] ? 'now' : fmt(g[1])}: <b>${g[2]}</b> hour${g[2] > 1 ? 's' : ''} missed${g[3] ? ' (collector not running?)' : ''}</li>`).join('');
  const mb = b => (b / 1048576).toFixed(1) + ' MB';
  return `<div class="covbox"><div><span class="mut">Snapshots captured</span> 24h ${win(24)} &middot; 7 days ${win(168)} &middot; 30 days ${win(720)} &middot; <span class="mut">since ${fmt(cv[0])}</span></div>
    ${st ? `<div><span class="mut">Storage</span> <b>${mb(st.bytes)}</b> of ${st.capMB} MB cap &middot; hourly detail kept ${st.hDays} days for ${(S.tracked || 0).toLocaleString()} tracked items <span class="mut" title="Set maxStorageMB in %LOCALAPPDATA%\\MidasTerminal\\config.json">(cap: maxStorageMB in config.json)</span></div>` : ''}
    ${S.umbral ? `<div><span class="mut">Umbral Market</span> ${S.umbral.backfilled ? `backfilled <b>${S.umbral.backfilled.toLocaleString()}</b> item-days on the last daily check` : (S.umbral.day ? 'daily backfill checked' + (S.umbral.day >= MT.dayOfTs(Date.now() / 1000) ? ' today' : ' ' + fmtDay(S.umbral.day)) + ' - nothing missing' : 'daily backfill not run yet')}${S.umbral.filled ? ` &middot; <b>${S.umbral.filled.toLocaleString()}</b> items filled this hour (Blizzard pull incomplete)` : ''} <a href="https://umbralmarket.com/forever" target="_blank" rel="noopener" class="mut">Data by Umbral Market</a></div>` : ''}
    ${gl ? `<ul class="gaps">${gl}</ul>` : '<div class="up">No missed hours. &#10003;</div>'}
    <div class="hint">Blizzard keeps no history, so a missed hour is gone for good. Keep the PC awake and signed in (a locked screen is fine).</div></div>`;
}
// price around your chart events: average close the 7 days before vs. the 7 days after (or since, if fewer)
function eventImpact() {
  const it = S.items[sel]; if (!events.length || !it) return '';
  const cs = it.candles, avg = a => a.length ? a.reduce((x, c) => x + c.c, 0) / a.length : null;
  const rows = [...events].sort((a, b) => b.d - a.d).slice(0, 4).map(ev => {
    const b = avg(cs.filter(c => c.d < ev.d && c.d >= ev.d - 7)), af = cs.filter(c => c.d >= ev.d && c.d < ev.d + 7), a = avg(af);
    const v = b && a ? a / b - 1 : null;
    return `<span title="${esc(ev.label)}: average price the 7 days before vs ${af.length < 7 ? 'the ' + af.length + ' day(s) since' : 'the 7 days after'}">${esc(ev.label.length > 24 ? ev.label.slice(0, 23) + '\u2026' : ev.label)} <span class="mut">${MT.dayDate(ev.d).toLocaleDateString([], { month: 'short', day: 'numeric' })}</span></span><b>${v == null ? '<span class="mut">not enough data</span>' : pct(v)}</b>`;
  }).join('');
  return `<div class="ksh">AROUND YOUR EVENTS <span class="mut" style="font-weight:400">&middot; avg price 7d before vs after</span></div><div class="ks">${rows}</div>`;
}
// best time to buy / sell from the collector's weekday x hour profile (your PC's local time)
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const hr = h => (h % 12 || 12) + (h < 12 ? ' AM' : ' PM');
function bestTime() {
  const P = (S.prof || {})[sel];
  if (!P) return `<div class="ksh">BEST TIME</div><div class="hint" style="padding:2px 10px 6px">${S.api ? 'Builds up after about a day of hourly data for stackable items (trade goods, reagents, consumables).' : 'Needs auto-tracking (Battle.net API key).'}</div>`;
  const n = P[0], H = P.slice(1, 25), W = P.slice(25, 32), SL = P.slice(32, 56);
  const idx = (a, f) => a.reduce((bi, v, i) => (v > 0 && (bi < 0 || f(v, a[bi]))) ? i : bi, -1);
  const lo = idx(H, (a, b) => a < b), hi = idx(H, (a, b) => a > b), wlo = idx(W, (a, b) => a < b), whi = idx(W, (a, b) => a > b), sh = idx(SL, (a, b) => a > b);
  const dv = v => { const x = v / 10 - 100; return `<span class="${x <= 0 ? 'up' : 'dn'}">${x > 0 ? '+' : ''}${x.toFixed(1)}%</span>`; };
  const row = (l, v, t) => `<span${t ? ` title="${esc(t)}"` : ''}>${l}</span><b>${v}</b>`;
  const mx = Math.max(...H.filter(v => v > 0)), mn = Math.min(...H.filter(v => v > 0)), span = Math.max(1, mx - mn);
  const bars = H.map((v, h) => `<i title="${hr(h)}: ${v ? (v / 10 - 100).toFixed(1) + '% vs average' : 'no data'}" style="height:${v ? 4 + 20 * (v - mn) / span : 1}px;background:${h === lo ? 'var(--up)' : h === hi ? 'var(--dn)' : 'var(--ln2,var(--ln))'}"></i>`).join('');
  const head = `<div class="ksh">BEST TIME <span class="mut" style="font-weight:400">&middot; ${n} hourly samples, your local time</span></div>`;
  const flat = mx - mn < 5 && (Math.max(...W.filter(v => v > 0)) - Math.min(...W.filter(v => v > 0))) < 5;
  if (flat) return head + `<div class="hint" style="padding:2px 10px 6px">No clear pattern yet: prices don't move more than 0.5% by hour or weekday so far.</div>`;
  return head + `<div class="ks">
    ${lo >= 0 ? row('Cheapest hour', `${hr(lo)} ${dv(H[lo])}`, 'Hour of day when the market value is lowest compared with its own recent average - a good time to buy') : ''}
    ${hi >= 0 ? row('Priciest hour', `${hr(hi)} ${dv(H[hi])}`, 'Hour of day when prices are highest - a good time to list') : ''}
    ${wlo >= 0 ? row('Cheapest day', `${DOW[wlo]} ${dv(W[wlo])}`) : ''}${whi >= 0 ? row('Priciest day', `${DOW[whi]} ${dv(W[whi])}`) : ''}
    ${sh >= 0 && SL[sh] > 0 ? row('Sells most at', `${hr(sh)} <span class="mut">(~${(SL[sh] / 10).toFixed(1)}/hr)</span>`, 'Hour of day with the most estimated sales') : ''}
  </div><div class="hbars" title="Price by hour of day (midnight to 11 PM): green = cheapest, red = priciest">${bars}</div>`;
}
function renderSummary() {
  const k = KS, m = metrics[sel]; if (!k) return;
  const na = (v, f) => v == null || !isFinite(v) ? '<span class="mut">n/a</span>' : f(v);
  const rg = r => r ? `${mtx(r[0])} - ${mtx(r[1])}` : '<span class="mut">n/a</span>';
  const row = (l, v, t) => `<span${t ? ` title="${esc(t)}"` : ''}>${l}</span><b>${v}</b>`;
  const mt = k.meta, c = CAT[sel];
  const gpos = MT.clamp((k.score + 1) / 2, 0, 1) * 100;
  const ap = (S.items[sel] || {}).apiPts || [], mvNow = ap.length ? ap[ap.length - 1][3] : null;
  $('#rsum').innerHTML = `
    <div class="ksh">KEY STATISTICS</div><div class="ks">
      ${row('Last', money(m.cur))}${row('Previous close', money(k.prevClose))}${row('Open', money(k.open))}
      ${row("Day's range", rg(k.dayRange))}${row('7-day range', rg(k.r7))}${row('30-day range', rg(k.r30))}${row('Tracked range', rg(k.rAll))}
      ${row('Ask &times; size', k.ask ? `${money(k.ask)} &times; ${k.askSize.toLocaleString()}` : '<span class="mut">n/a</span>', 'Cheapest listing and how many units are at that price')}
      ${row('Spread to next level', na(k.spread, v => (v * 100).toFixed(2) + '%'))}
      ${row('Vendor price (floor)', k.vendor ? money(k.vendor) : '<span class="mut">n/a</span>', 'What a vendor pays - the price can rarely sit below this for long')}
      ${row('Premium over vendor', k.vendor ? pct(m.cur / k.vendor - 1) : '<span class="mut">n/a</span>')}
      ${row('Volume (listed now)', m.qty.toLocaleString())}${row('Avg volume (10d)', na(k.avgVol10, v => Math.round(v).toLocaleString()))}
      ${row('Listed value', money(k.listedValue), 'Units listed x price - the AH version of market cap')}
      ${row('Est. sold 24h', na(k.cleared, v => v.toLocaleString()), 'Listings that disappeared between hourly snapshots while they still had time left, or stacks that shrank: almost always sales (a seller cancelling looks the same). Listings that ran out of time are not counted.')}
      ${row('VWAP 24h (est.)', na(k.vwap, money), 'Average price of the estimated sales')}
      ${row('Days of supply', na(k.daysSupply, v => v.toFixed(1)))}
      ${row('Market value (cheapest 15%)', mvNow ? money(mvNow) : '<span class="mut">n/a</span>', 'Average price to buy the cheapest 15% of what is listed. One odd cheap or overpriced listing cannot move it, unlike the lowest price.')}
    </div>
    ${bestTime()}${eventImpact()}
    <div class="ksh">VALUATION</div><div class="ks">
      ${row('Fair value (14d median)', money(k.fair))}${row('Upside to fair', pct(k.upside))}${row('Trend / day', pct(m.slope))}${row('Supply vs average', pct(m.supply, true))}
    </div>
    <div class="ksh">RISK</div><div class="ks">
      ${row('Volatility (daily, 30d)', na(k.vol, v => (v * 100).toFixed(1) + '%'))}${row('Volatility (annualized)', na(k.volAnn, v => (v * 100).toFixed(0) + '%'))}
      ${row('Beta vs MIDAS index', na(k.beta, v => v.toFixed(2)), 'How much this item moves with the whole market')}${row('ATR 14 (% of price)', na(k.atr, v => (v * 100).toFixed(1) + '%'))}
    </div>
    <div class="ksh">TECHNICALS &middot; <span class="${k.score >= .15 ? 'up' : k.score <= -.15 ? 'dn' : 'mut'}">${k.rating.toUpperCase()}</span></div>
    <div class="gauge"><i style="left:calc(${gpos}% - 1px)"></i></div><div class="rating"><span>Strong sell</span><span>Neutral</span><span>Strong buy</span></div>
    <div class="ks">
      ${row('RSI 14', na(k.rsi, v => v.toFixed(1)))}${row('MACD histogram', k.mac && k.mac.hist != null ? `<span class="${k.mac.hist >= 0 ? 'up' : 'dn'}">${mtx(k.mac.hist)}</span>` : '<span class="mut">n/a</span>')}
      ${row('SMA 7', na(k.s7, mtx))}${row('SMA 20', na(k.s20, mtx))}${row('Bollinger %B', na(k.bbPct, v => (v * 100).toFixed(0) + '%'))}
      ${k.votes.map(([l, v]) => row(l, v > 0 ? '<span class="up">Buy</span>' : v < 0 ? '<span class="dn">Sell</span>' : '<span class="mut">Neutral</span>')).join('')}
    </div>
    <div class="ksh">ITEM</div><div class="ks">
      ${mt ? row('Quality', esc(mt.quality)) + row('Type', esc([mt.cls, mt.sub].filter(Boolean).join(' / '))) + row('Item level', mt.ilvl || '-') + row('Required level', mt.req || '-') : row('Details', '<span class="mut">not in item data</span>')}
      ${row('Sector', MT.sector(sel) || 'Other')}${row('Days of data', k.candles + (S.api ? ' (+ hourly)' : ''))}
      ${c ? `<span>Where to farm</span><b style="text-align:left;grid-column:1/-1;font-weight:500">${esc(c[2])}</b>` : ''}
    </div><div style="height:10px"></div>`;
}

// ---------------------------------------------------------------- level 2 + depth + ticket
function bookOf(id) { return S.book[id] || []; }
function renderL2() {
  const b = bookOf(sel), m = metrics[sel];
  $('#l2age').textContent = S.api ? 'API ' + ago(S.api.updated) : (b.length ? 'from last full Midas scan' : '');
  if (!b.length) { $('#l2').innerHTML = '<div class="hint">No order book yet. It fills in from a full Midas scan or the hourly API.</div>'; spark($('#depth'), []); return; }
  const maxQ = Math.max(...b.map(l => l[1])); let cum = 0; const medQ = MT.median(b.map(l => l[1])), wallQ = Math.max(20, medQ * 3);
  $('#l2').innerHTML = `<table><tr><th>Ask</th><th>Units</th><th>Cum.</th></tr>${b.map(([p, q]) => { cum += q; const good = m && p < m.fair * .85;
    return `<tr><td><span class="${good ? 'up' : 'dn'}">${money(p)}</span></td><td><div class="lb" style="width:${q / maxQ * 100}%"></div><span>${q.toLocaleString()}${q >= wallQ ? '<span class="wall" title="Large listing - acts as a price ceiling">WALL</span>' : ''}</span></td><td><span class="mut">${cum.toLocaleString()}</span></td></tr>`; }).join('')}</table>`;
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
function th(key, label) { return `<th>${label}</th>`; }   // every column header is sortable by the table sorter below
function farmList() {
  const rows = Object.keys(CAT).map(id => metrics[id]).filter(m => m && srcOn && srcOn[srcOf(m.id)]);
  return rows.sort((a, b) => farmSort === 'trend' ? b.heat - a.heat : b.score - a.score);
}
function renderBottom() { renderBottom0(); applySorts($('#bbody')); applyFlash($('#bbody')); restoreKf($('#bbody')); renderFhead(); numberLines(); }
function renderBottom0() {
  document.querySelectorAll('[data-bt]').forEach(b => b.classList.toggle('on', b.dataset.bt === bottomTab));
  const el = $('#bbody'); store.set('bt', bottomTab);
  if (bottomTab === 'pos') {
    const P = MT.positions(S, metrics); const k = sorts.pos; P.sort((a, b) => (b[k] ?? -1e18) - (a[k] ?? -1e18));
    if (!P.length) { el.innerHTML = '<div class="hint">No holdings found for this market. Midas records your bags, bank, mail and auctions when you log in on each character.</div>'; return; }
    const tot = P.reduce((a, p) => ({ v: a.v + p.value, d: a.d + p.day, pl: a.pl + (p.pnl || 0) }), { v: 0, d: 0, pl: 0 });
    // realized P&L: logged AH sales minus what you paid (items you farmed cost nothing)
    const buys = {}; S.trades.forEach(t => { if (t.kind === 'bought' && t.count > 0 && t.gross > 0) { const b = buys[t.id] || (buys[t.id] = { u: 0, c: 0 }); b.u += t.count; b.c += t.gross; } });
    let realized = 0, salesN = 0; S.trades.forEach(t => { if (t.kind === 'sold' && t.net) { const b = buys[t.id]; realized += t.net - (b ? b.c / b.u * (t.count || 1) : 0); salesN++; } });
    const mine = (S.myAuctions || []).map(a => { const b = bookOf(a.id), best = b.length ? b[0][0] : null; const under = b.filter(l => l[0] < a.price).reduce((x, l) => x + l[1], 0); return Object.assign({ best, under }, a); });
    const undercut = mine.filter(a => a.under > 0);
    const sumbar = `<div class="bar"><span>Market value <b>${money(tot.v)}</b></span><span>Day P&amp;L <b class="${cls(tot.d)}">${money(tot.d)}</b></span><span>Unrealized <b class="${cls(tot.pl)}">${money(tot.pl)}</b></span><span title="Logged AH sales minus purchase cost (farmed items cost 0)">Realized (${salesN} sales) <b class="${cls(realized)}">${money(realized)}</b></span>${undercut.length ? `<span class="dn">&#9888; ${undercut.length} of your auctions undercut</span>` : (mine.length ? '<span class="up">Your auctions are cheapest</span>' : '')}</div>`;
    const auct = mine.length ? `<div class="ph"><h3>Your auctions</h3><span class="mut" style="font-size:10.5px">listing prices from Midas (last login) vs the current book</span></div><table class="t"><thead><tr><th>Symbol</th><th class="l">Character</th><th>Units</th><th>Your price</th><th>Best ask</th><th>Units cheaper</th><th>Status</th><th>Relist at</th></tr></thead><tbody>${mine.sort((a, b) => b.under - a.under).map(a => { const rl = MT.relist(a, metrics);
      return `<tr data-id="${a.id}"><td><span class="tk">${esc(tickOf(a.id))}</span> <span class="mut">${esc(nameOf(a.id))}</span></td><td class="l">${esc(a.char)}</td><td>${a.n}</td><td>${money(a.price)}</td><td>${a.best ? money(a.best) : '-'}</td><td>${a.under || '-'}</td><td>${a.under ? `<span class="dn">Undercut by ${money(a.price - a.best)}</span>` : '<span class="up">Cheapest</span>'}</td>
      <td>${rl.action === 'relist' ? `<b class="gold">${money(rl.at)}</b>` : rl.action === 'wait' ? `<span class="warn" title="${esc(rl.why)}">Wait</span> <span class="mut">${esc(rl.why)}</span>` : '<span class="mut">-</span>'}</td></tr>`; }).join('')}</tbody></table>` : '';
    el.innerHTML = sumbar + auct + `<div class="ph"><h3>Holdings</h3></div><table class="t"><thead><tr><th>Symbol</th><th>Qty</th><th>Where</th>${th('avg', 'Avg cost', 'pos')}<th>Last</th>${th('day', 'Day P&amp;L', 'pos')}${th('value', 'Mkt value', 'pos')}<th>Net (-5%)</th>${th('pnl', 'Unrealized', 'pos')}<th>Signal</th></tr></thead><tbody>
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
      ${F.slice(0, 1500).map(f => `<tr data-id="${f.id}"><td><span class="tk">${esc(tickOf(f.id))}</span> <span class="mut">${esc(nameOf(f.id))}</span></td><td>${money(f.buyAt)}</td><td>${money(f.sellAt)}</td><td>${f.units.toLocaleString()}</td><td>${money(f.cost)}</td><td class="up">${money(f.profit)}</td><td class="up">${(f.roi * 100).toFixed(0)}%</td><td class="mut">${metrics[f.id].days}d${f.conf < .6 ? ' (thin)' : ''}</td></tr>`).join('') || '<tr><td colspan="8" class="mut">No flips at these settings.</td></tr>'}</tbody></table>`;
  } else if (bottomTab === 'alert') {
    const m = metrics[sel];
    el.innerHTML = `<div class="bar"><b>${esc(tickOf(sel))}</b><span class="mut">${esc(nameOf(sel))} now ${m ? money(m.cur) : '-'}</span>
      <select id="aop"><option value="below">drops below</option><option value="above">rises above</option></select><input id="ap" type="number" step="0.01" min="0" placeholder="gold" style="width:90px" value="${m ? (m.cur / 10000).toFixed(2) : ''}">
      <button class="btn" data-act="addalert">Add alert</button><span class="mut">Checked every time new data arrives. In game: <code>/farm alert [item] below 5</code></span></div>
      <table class="t"><thead><tr><th>Symbol</th><th>Condition</th><th>Last</th><th>Status</th><th></th></tr></thead><tbody>
      ${alerts.map((a, i) => { const mm = metrics[a.id]; const hit = mm && (a.op === 'below' ? mm.cur <= a.price : mm.cur >= a.price);
        return `<tr data-id="${a.id}"><td><span class="tk">${esc(tickOf(a.id))}</span> <span class="mut">${esc(nameOf(a.id))}</span></td><td>${a.op} ${money(a.price)}</td><td>${mm ? money(mm.cur) : '-'}</td><td>${hit ? '<span class="warn">TRIGGERED</span>' : '<span class="mut">watching</span>'}</td><td><button class="btn2" data-delalert="${i}">Remove</button></td></tr>`; }).join('') || '<tr><td colspan="5" class="mut">No alerts yet.</td></tr>'}
      ${Object.entries(M.farmAlerts || {}).map(([id, a]) => `<tr data-id="${id}"><td><span class="tk">${esc(tickOf(id))}</span> <span class="mut">${esc(nameOf(id))}</span></td><td>${esc(a.op)} ${money(a.price)}</td><td>${metrics[id] ? money(metrics[id].cur) : '-'}</td><td class="mut">set in game</td><td></td></tr>`).join('')}</tbody></table>
      <div class="ph"><h3>Profit alerts</h3><span class="mut" style="font-size:10.5px">fire when a flip, disenchant or craft makes at least this much</span></div>
      <div class="bar"><select id="pk"><option value="flip">Any flip</option><option value="de">Any disenchant</option><option value="craftany">Any craft you know</option><option value="craft">Craft: ${esc(tickOf(sel))} ${esc(nameOf(sel))}</option></select>
        <label class="mut">profit &ge; <input id="pmin" type="number" min="0" step="0.5" value="10" style="width:70px">g</label><label class="mut">ROI &ge; <input id="proi" type="number" min="0" step="5" value="20" style="width:60px">%</label>
        <button class="btn" data-act="addpalert">Add profit alert</button><span class="mut">Or type <code>ALERT FLIP 20</code>, <code>ALERT DE 10</code>, <code>ALERT CRAFT 15</code>, <code>ALERT CRAFT MOON 15 30%</code></span></div>
      <table class="t"><thead><tr><th class="l">Condition</th><th>Matches now</th><th class="l">Best right now</th><th>Status</th><th></th></tr></thead><tbody>
      ${profitHits().map(x => `<tr${x.hits[0] ? ` data-id="${x.hits[0].id}"` : ''}><td class="l">${palertLabel(x.a)}</td><td>${x.hits.length}</td><td class="l">${x.hits[0] ? `<span class="tk">${esc(tickOf(x.hits[0].id))}</span> <span class="mut">${esc(nameOf(x.hits[0].id))}</span> <span class="up">+${money(x.hits[0].profit)}</span> <span class="mut">(${Math.round(x.hits[0].roi * 100)}%)</span>` : '<span class="mut">-</span>'}</td><td>${x.hits.length ? '<span class="warn">TRIGGERED</span>' : '<span class="mut">watching</span>'}</td><td><button class="btn2" data-delpalert="${x.i}">Remove</button></td></tr>`).join('') || '<tr><td colspan="5" class="mut">No profit alerts yet.</td></tr>'}</tbody></table>
      <div class="ph"><h3>Chart events</h3><span class="mut" style="font-size:10.5px">drawn as lines on every daily chart; the Summary panel shows the price change around them</span></div>
      <div class="bar"><input id="evd" type="date" value="${new Date().toISOString().slice(0, 10)}"><input id="evl" placeholder="e.g. Phase 3 launch, server reset" style="width:240px"><button class="btn" data-act="addevent">Add event</button><span class="mut">Or type <code>EVENT Phase 3</code> (today) or <code>EVENT 2026-12-01 Phase 3</code></span></div>
      <table class="t"><thead><tr><th class="l">Date</th><th class="l">Event</th><th></th></tr></thead><tbody>
      ${events.map((v, i) => [v, i]).sort((a, b) => b[0].d - a[0].d).map(([v, i]) => `<tr><td class="l">${MT.dayDate(v.d).toLocaleDateString()}</td><td class="l">${esc(v.label)}</td><td><button class="btn2" data-delevent="${i}">Remove</button></td></tr>`).join('') || '<tr><td colspan="3" class="mut">No events yet.</td></tr>'}</tbody></table>`;
  } else if (bottomTab === 'farm') {
    const rows = farmList().slice(0, 60);
    el.innerHTML = `<div class="bar"><div class="chips">${['drop', 'herb', 'mine', 'skin', 'fish'].map(s => `<button class="chip ${srcOn[s] ? 'on' : ''}" data-src="${s}">${SRC[s]}${M.profs[s] ? ' &#10003;' : ''}</button>`).join('')}</div>
      <span class="sep"></span><button class="tab ${farmSort === 'value' ? 'on' : ''}" data-fs="value">Best value</button><button class="tab ${farmSort === 'trend' ? 'on' : ''}" data-fs="trend">Hottest trend</button><span class="mut">&#10003; = a profession one of your characters has</span></div>
      <table class="t"><thead><tr><th>#</th><th class="l">Symbol</th><th class="l">Source</th><th>Last</th><th>Chg</th><th>Trend/d</th><th>Supply</th><th>Signal</th><th>Where</th></tr></thead><tbody>
      ${rows.map((m, i) => { const [sg, sc] = MT.signal(m); return `<tr data-id="${m.id}"><td class="mut">${i + 1}</td><td class="l"><span class="tk">${esc(tickOf(m.id))}</span> <span class="mut">${esc(nameOf(m.id))}</span></td><td class="mut l">${SRC[srcOf(m.id)]}</td><td>${money(m.cur)}</td><td>${pct(m.d1)}</td><td>${pct(m.slope)}</td><td>${pct(m.supply, true)}</td><td class="${sc}">${sg}</td><td class="mut" style="text-align:left;white-space:normal;min-width:220px">${esc(CAT[m.id][2])}</td></tr>`; }).join('')}</tbody></table>`;
  } else if (bottomTab === 'scr') {
    const f = store.get('scrf', { q: '', min: 0, qty: 3 });
    const k = sorts.scr, rc = {}, sold = soldMap();
    const rsiOf = id => (id in rc) ? rc[id] : (rc[id] = (r => r[r.length - 1])(MT.rsi(S.items[id].candles)));
    const PRE = {
      all: ['All', () => true], gain: ['Gainers', m => MT.inU(m) && m.d1 > 0.05, (a, b) => b.d1 - a.d1], lose: ['Losers', m => MT.inU(m) && m.d1 < -0.05, (a, b) => a.d1 - b.d1],
      over: ['Oversold (RSI < 30)', m => MT.inU(m) && rsiOf(m.id) != null && rsiOf(m.id) < 30], ob: ['Overbought (RSI > 70)', m => MT.inU(m) && rsiOf(m.id) != null && rsiOf(m.id) > 70],
      value: ['Below fair + supply falling', m => m.days >= 3 && m.vsFair < -0.1 && m.supply < -0.15 && m.qty >= 3], high: ['New tracked high', m => MT.inU(m) && m.days >= 4 && m.cur >= m.hi],
      vol: ['Selling fast (est. sold 24h)', m => (sold[m.id] || 0) > 0, (a, b) => (sold[b.id] || 0) * b.cur - (sold[a.id] || 0) * a.cur],
      under: ['Undervalued (30d, selling)', m => { const r = recentOf(m.id); const sp = r.perDay != null ? r.perDay : (sold[m.id] || 0); return r.avg30 && r.days30 >= 7 && m.cur < r.avg30 * 0.85 && sp >= 1 && m.qty >= 1; }, (a, b) => (a.cur / recentOf(a.id).avg30) - (b.cur / recentOf(b.id).avg30)],
      vend: ['Near vendor floor', m => { const mt = MT.meta(m.id); return m.qty >= 1 && mt && mt.sell > 0 && m.cur <= mt.sell * 1.15; }],
    };
    const rcc = {}, recentOf = id => rcc[id] || (rcc[id] = MT.recent(S.items[id], S.last));
    const P = PRE[preset] || PRE.all;
    let rows = Object.values(metrics).filter(m => m.cur >= f.min * 10000 && m.qty >= f.qty && P[1](m) && (!f.q || (nameOf(m.id) + ' ' + tickOf(m.id)).toLowerCase().includes(f.q.toLowerCase())));
    rows.sort(P[2] || ((a, b) => (b[k] || 0) - (a[k] || 0))); const total = rows.length; rows = rows.slice(0, 1500);
    const presetBar = `<div class="bar presets">${Object.entries(PRE).map(([key, v]) => `<button class="chip ${preset === key ? 'on' : ''}" data-pre="${key}">${v[0]}</button>`).join('')}${preset === 'over' || preset === 'ob' ? '<span class="mut">RSI needs 15+ days of data per item</span>' : ''}${preset === 'vol' && !S.tape ? '<span class="mut">needs hourly auto-tracking</span>' : ''}${preset === 'under' ? '<span class="mut">15%+ below its 30-day average market value, with 7+ days of data and at least 1 sale a day - real buy candidates, not dead items</span>' : ''}</div>`;
    el.innerHTML = presetBar + `<div class="bar"><input id="sq" placeholder="Filter name / symbol" value="${esc(f.q)}"><label class="mut">Min price <input id="smin" type="number" min="0" step="0.1" value="${f.min || ''}" style="width:70px">g</label><label class="mut">Min listed <input id="sqty" type="number" min="0" value="${f.qty}" style="width:60px"></label><span class="mut">${total.toLocaleString()} match &middot; showing ${rows.length}</span></div>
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
  } else if (bottomTab === 'craft') {
    const PROFS = ['Alchemy', 'Blacksmithing', 'Leatherworking', 'Tailoring', 'Engineering', 'Cooking', 'First Aid', 'Mining', 'Enchanting'];
    const ranks = {}; (S.crafters || []).forEach(c => Object.entries(c.prof || {}).forEach(([p, r]) => { if (!ranks[p] || ranks[p] < r) ranks[p] = r; }));
    if (!craftProfs) { craftProfs = {}; PROFS.forEach(p => craftProfs[p] = !!ranks[p]); if (!Object.values(craftProfs).some(Boolean)) PROFS.forEach(p => craftProfs[p] = true); }
    const modes = `<button class="tab ${craftMode === 'craft' ? 'on' : ''}" data-cm="craft">Crafting profit</button><button class="tab ${craftMode === 'de' ? 'on' : ''}" data-cm="de">Disenchant finder</button><button class="tab ${craftMode === 'ench' ? 'on' : ''}" data-cm="ench">Enchant costs</button><button class="tab ${craftMode === 'restock' ? 'on' : ''}" data-cm="restock">Restock</button>`;
    const partsTip = parts => parts.map(p => `${p.n} x ${nameOf(p.id)}: ${p.unit == null ? 'no price' : mtx(p.unit) + ' (' + p.src + ')'}`).join('\n');
    if (craftMode === 'craft') {
      const minP = store.get('craftMin', 1);
      let rows = MT.crafts(S, metrics, M.vendor).filter(c => craftProfs[c.prof] && c.profit >= minP * 10000 && (!craftKnown || c.known.length));
      const k = sorts.craft; rows.sort((a, b) => k === 'avgQ' ? b.m.avgQ - a.m.avgQ : (b[k] || 0) - (a[k] || 0));
      el.innerHTML = `<div class="bar">${modes}</div><div class="bar"><div class="chips">${PROFS.filter(p => p !== 'Enchanting').map(p => `<button class="chip ${craftProfs[p] ? 'on' : ''}" data-cp="${p}">${p}${ranks[p] ? ' ' + ranks[p] : ''}</button>`).join('')}</div>
        <label class="mut"><input type="checkbox" id="cknown" ${craftKnown ? 'checked' : ''}> Only recipes I know</label><label class="mut">Min profit <input id="cmin" type="number" min="0" value="${minP}" style="width:60px">g</label>
        <span class="mut">Mats priced at the cheaper of AH, vendor or crafting them yourself (cooldown crafts excluded as sources). Profit is after the 5% AH cut. Hover a row for the mats. Ranks/known recipes come from Midas when you open a profession window.</span></div>
        <table class="t"><thead><tr><th>Product</th><th class="l">Profession</th><th>Skill</th><th>Known by</th>${th('cost', 'Mats cost', 'craft')}${th('revenue', 'Sells for (net)', 'craft')}${th('profit', 'Profit', 'craft')}${th('roi', 'ROI', 'craft')}${th('avgQ', 'Avg listed', 'craft')}<th>Trend/d</th>${th('best', 'Score', 'craft')}</tr></thead><tbody>
        ${rows.slice(0, 1500).map(c => `<tr data-id="${c.id}" title="${esc(partsTip(c.parts))}"><td><span class="tk">${esc(tickOf(c.id))}</span> <span class="mut">${esc(nameOf(c.id))}</span>${c.yieldAvg > 1 ? ` <span class="mut">x${c.yieldAvg}</span>` : ''}${c.cd ? ' <span class="warn" title="Daily cooldown craft">CD</span>' : ''}</td><td class="l mut">${c.prof}</td><td>${c.yellow}</td><td>${c.known.length ? '<span class="up">&#10003; ' + esc(c.known.join(', ')) + '</span>' : '<span class="mut">-</span>'}</td>
          <td>${money(c.cost)}</td><td>${money(c.revenue)}</td><td class="${cls(c.profit)}">${money(c.profit)}</td><td class="${cls(c.roi)}">${(c.roi * 100).toFixed(0)}%</td><td>${Math.round(c.m.avgQ)}</td><td>${pct(c.m.slope)}</td><td>${mtx(c.best)}</td></tr>`).join('') || '<tr><td colspan="11" class="mut">No profitable crafts at these settings.</td></tr>'}</tbody></table>`;
    } else if (craftMode === 'restock') {
      const days = store.get('restockDays', 2), RS = MT.restock(S, metrics, MT.crafts(S, metrics, M.vendor), days, bookOf);
      const totCost = RS.buy.reduce((a, b) => a + b.cost, 0), totProfit = RS.plan.reduce((a, p) => a + p.profit, 0);
      el.innerHTML = `<div class="bar">${modes}</div><div class="bar"><span class="mut">Cover</span>${[1, 2, 3, 7].map(d => `<button class="chip ${days === d ? 'on' : ''}" data-rsd="${d}">${d} day${d > 1 ? 's' : ''}</button>`).join('')}<span class="mut">of sales for profitable recipes your characters know. Sales rate = estimated units sold per day (last 7 days). Stock counts bags, bank, mail and your auctions.</span>
        <span class="sep"></span><span>Mats to buy <b>${money(totCost)}</b></span><span>Expected profit <b class="up">${money(totProfit)}</b></span></div>
        <div class="ph"><h3>Craft</h3></div><table class="t"><thead><tr><th>Product</th><th>Sells/day</th><th>In stock</th><th>Target</th><th>Crafts</th><th>Makes</th><th>Profit each</th><th>Profit</th><th class="l">Known by</th></tr></thead><tbody>
        ${RS.plan.map(p => `<tr data-id="${p.id}" title="${esc(partsTip(p.parts))}"><td><span class="tk">${esc(tickOf(p.id))}</span> <span class="mut">${esc(nameOf(p.id))}</span></td><td>${p.rate.toFixed(1)}</td><td>${p.have}</td><td>${p.target}</td><td>${p.crafts}</td><td>${p.make}</td><td>${money(p.per)}</td><td class="up">${money(p.profit)}</td><td class="l mut">${esc(p.known.join(', '))}</td></tr>`).join('') || `<tr><td colspan="9" class="mut">${S.api ? 'Nothing to restock: either stock covers the next ' + days + ' day(s), or no known profitable recipe has sales data yet.' : 'Needs auto-tracking (sales come from the Blizzard API feed).'}</td></tr>`}</tbody></table>
        <div class="ph"><h3>Shopping list</h3><span class="mut" style="font-size:10.5px">mats needed minus what you hold; cost walks the current order book</span></div><table class="t"><thead><tr><th>Material</th><th>Needed</th><th>You have</th><th>Buy</th><th>Est. cost</th><th class="l">From</th></tr></thead><tbody>
        ${RS.buy.map(b => `<tr data-id="${b.id}"><td><span class="tk">${esc(tickOf(b.id))}</span> <span class="mut">${esc(nameOf(b.id))}</span></td><td>${b.units}</td><td>${b.have}</td><td>${b.toBuy ? '<b>' + b.toBuy + '</b>' : '<span class="up">&#10003;</span>'}</td><td>${b.toBuy ? money(b.cost) : '-'}</td><td class="l mut">${b.toBuy ? b.src + (b.short ? ' <span class="warn">(not enough listed)</span>' : '') : 'have it'}</td></tr>`).join('') || '<tr><td colspan="6" class="mut">-</td></tr>'}</tbody></table>`;
    } else if (craftMode === 'de') {
      const D = MT.disenchants(S, metrics, M.vendor); const k = sorts.de; D.sort((a, b) => b[k] - a[k]);
      el.innerHTML = `<div class="bar">${modes}</div><div class="bar"><span class="mut">Uncommon, rare and epic gear on the AH whose expected disenchant value (after the 5% cut on the mats) beats its price. Odds are the community-measured table Midas uses. Book from ${S.api ? 'the API, ' + ago(S.api.updated) : 'your last full Midas scan - check in game'}.</span></div>
        <table class="t"><thead><tr><th>Item</th><th>Quality</th><th>iLvl</th><th>Ask</th><th>DE value</th>${th('units', 'Units under value', 'de')}${th('cost', 'Cost', 'de')}${th('profit', 'Profit', 'de')}${th('roi', 'ROI', 'de')}<th class="l">Yields</th></tr></thead><tbody>
        ${D.slice(0, 1500).map(x => `<tr data-id="${x.id}"><td><span class="tk">${esc(tickOf(x.id))}</span> <span class="mut">${esc(nameOf(x.id))}</span></td><td>${esc(x.meta.quality)}</td><td>${x.meta.ilvl}</td><td>${money(x.ask)}</td><td>${money(x.value)}</td><td>${x.units}</td><td>${money(x.cost)}</td><td class="up">${money(x.profit)}</td><td class="up">${(x.roi * 100).toFixed(0)}%</td><td class="l mut">${x.res.map(r => `${Math.round(r.chance * 100)}% ${r.lo}${r.hi > r.lo ? '-' + r.hi : ''} ${esc(nameOf(r.id))}`).join(', ')}</td></tr>`).join('') || '<tr><td colspan="10" class="mut">Nothing below disenchant value right now.</td></tr>'}</tbody></table>`;
    } else {
      const E = MT.enchants(S, metrics, M.vendor, M.names, M.enchNames).sort((a, b) => (a.cost ?? 1e15) - (b.cost ?? 1e15) || a.yellow - b.yellow);
      el.innerHTML = `<div class="bar">${modes}</div><div class="bar"><span class="mut">Mat cost of every enchant at today's prices, for pricing your enchanting service. Names for the newer WoW Forever enchants come from the game: log in once with MidasFarm enabled and they fill in here.</span></div>
        <table class="t"><thead><tr><th>Enchant</th><th>Skill</th><th>Known by</th><th>Mat cost</th><th class="l">Mats</th></tr></thead><tbody>
        ${E.map(e => `<tr><td>${e.named ? esc(e.name) : `<a class="info" target="_blank" rel="noopener" href="https://www.wowhead.com/classic/spell=${e.spell}">${esc(e.name)} &#8599;</a>`}</td><td>${e.yellow}</td><td>${e.known.length ? '<span class="up">&#10003; ' + esc(e.known.join(', ')) + '</span>' : '<span class="mut">-</span>'}</td><td>${e.cost == null ? '<span class="mut">no price</span>' : money(e.cost)}</td><td class="l mut">${e.parts.map(p => `${p.n} ${esc(nameOf(p.id))}`).join(', ')}</td></tr>`).join('')}</tbody></table>`;
    }
  } else if (bottomTab === 'ts') {
    const tape = S.tape || [];
    if (!tape.length) { el.innerHTML = '<div class="hint">Time &amp; sales comes from hourly auto-tracking: each new Blizzard snapshot is compared with the last one, and listings that vanished at or below the lowest ask count as estimated sales. Turn it on with "Midas Terminal - API setup". It fills in after the second snapshot.</div>'; return; }
    const rows = (tsOnlySel ? tape.filter(t => t.id === sel) : tape).slice(0, 400);
    const agg = {}; tape.forEach(t => { const a = agg[t.id] || (agg[t.id] = { id: t.id, units: 0, value: 0 }); a.units += t.units; a.value += t.value; });
    const top = Object.values(agg).sort((a, b) => b.value - a.value).slice(0, 12), totV = tape.reduce((a, t) => a + t.value, 0);
    el.innerHTML = `<div class="bar"><span>Est. traded (24h) <b>${money(totV)}</b></span><span>${Object.keys(agg).length.toLocaleString()} items</span><label class="mut"><input type="checkbox" id="tssel" ${tsOnlySel ? 'checked' : ''}> Only ${esc(tickOf(sel))}</label><span class="mut">Estimated from listings that disappeared between hourly snapshots while they still had time left, or stacks that shrank (a seller cancelling looks the same; listings that ran out of time aren't counted)</span></div>
      <div style="display:grid;grid-template-columns:1.6fr 1fr;gap:12px"><table class="t"><thead><tr><th>Time</th><th>Symbol</th><th>Units</th><th>Avg price</th><th>Value</th><th>vs fair</th></tr></thead><tbody>
      ${rows.map(t => { const m = metrics[t.id], avg = t.value / t.units; return `<tr data-id="${t.id}"><td class="mut">${new Date(t.ts * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</td><td><span class="tk">${esc(tickOf(t.id))}</span> <span class="mut">${esc(nameOf(t.id))}</span></td><td>${t.units.toLocaleString()}</td><td>${money(avg)}</td><td>${money(t.value)}</td><td>${m ? pct(avg / m.fair - 1) : '-'}</td></tr>`; }).join('')}</tbody></table>
      <table class="t"><thead><tr><th>Most traded (24h)</th><th>Units</th><th>Value</th><th>VWAP</th></tr></thead><tbody>${top.map(a => `<tr data-id="${a.id}"><td><span class="tk">${esc(tickOf(a.id))}</span> <span class="mut">${esc(nameOf(a.id))}</span></td><td>${a.units.toLocaleString()}</td><td>${money(a.value)}</td><td>${money(a.value / a.units)}</td></tr>`).join('')}</tbody></table></div>`;
  } else if (bottomTab === 'rep') {
    const per = store.get('repPeriod', '7'), now = Date.now() / 1000, D = 86400;
    const P = { '7': ['Last 7 days', now - 7 * D, now + 1], 'p7': ['Previous 7 days', now - 14 * D, now - 7 * D], '30': ['Last 30 days', now - 30 * D, now + 1], 'all': ['All time', 0, now + 1] }[per] || ['Last 7 days', now - 7 * D, now + 1];
    const R = MT.report(S, P[1], P[2]), t = R.tot, mg = t.net ? t.profit / t.net : 0;
    const prev = per === '7' ? MT.report(S, now - 14 * D, now - 7 * D).tot : null;
    const vs = prev && prev.n ? ` <span class="${cls(t.profit - prev.profit)}" title="vs the 7 days before">${t.profit >= prev.profit ? '&#9650;' : '&#9660;'} ${money(Math.abs(t.profit - prev.profit))}</span>` : '';
    const top = [...R.sales].sort((a, b) => b.profit - a.profit), first = S.trades.length ? Math.min(...S.trades.map(x => x.ts)) : null;
    const symOf = (id, name) => typeof id === 'number' || /^\d+$/.test(id) ? `<span class="tk">${esc(tickOf(id))}</span> <span class="mut">${esc(name || nameOf(id))}</span>` : `<span class="mut">${esc(name || '?')}</span>`;
    const saleRow = x => `<tr${typeof x.id === 'number' ? ` data-id="${x.id}"` : ''}><td class="l">${new Date(x.ts * 1000).toLocaleDateString([], { month: 'short', day: 'numeric' })}</td><td>${symOf(x.id, x.name)}</td><td>${x.count}</td><td>${money(x.net)}</td><td>${x.farmed ? '<span class="mut">farmed</span>' : money(x.basis)}</td><td class="${cls(x.profit)}">${money(x.profit)}</td><td class="l mut">${esc(x.char)}</td></tr>`;
    el.innerHTML = `<div class="bar">${Object.entries({ '7': 'Last 7 days', 'p7': 'Previous 7 days', '30': 'Last 30 days', 'all': 'All time' }).map(([k, l]) => `<button class="chip ${per === k ? 'on' : ''}" data-rp="${k}">${l}</button>`).join('')}
      <span class="mut">From your Midas trade log${first ? ' (since ' + new Date(first * 1000).toLocaleDateString() + ')' : ''}. Profit = what a sale brought in after the AH cut, minus your average buy price for that item; items you never bought count as farmed (cost 0).</span></div>
      <div class="bar"><span>Sales <b>${t.n}</b></span><span>Gross <b>${money(t.gross)}</b></span><span>AH fees <b class="dn">${money(t.fee)}</b></span><span>Net <b>${money(t.net)}</b></span><span>Cost of goods <b>${money(t.basis)}</b></span>
        <span>Realized profit <b class="${cls(t.profit)}">${money(t.profit)}</b>${vs}</span><span>Margin <b>${(mg * 100).toFixed(0)}%</b></span><span class="sep"></span><span class="mut">Spent: AH ${money(t.spentAH)} &middot; vendor ${money(t.spentVendor)} &middot; ${t.returned} listing${t.returned === 1 ? '' : 's'} came back unsold</span></div>
      ${R.sales.length ? `<div class="repgrid"><div><div class="ph"><h3>By item</h3></div><table class="t"><thead><tr><th>Item</th><th>Sales</th><th>Units</th><th>Net</th><th>Cost</th><th>Profit</th><th>Margin</th></tr></thead><tbody>
        ${R.byItem.sort((a, b) => b.profit - a.profit).map(b => `<tr${typeof b.id === 'number' ? ` data-id="${b.id}"` : ''}><td>${symOf(b.id, b.name)}</td><td>${b.n}</td><td>${b.units}</td><td>${money(b.net)}</td><td>${b.farmed ? '<span class="mut">farmed</span>' : money(b.basis)}</td><td class="${cls(b.profit)}">${money(b.profit)}</td><td>${b.net ? ((b.profit / b.net) * 100).toFixed(0) + '%' : '-'}</td></tr>`).join('')}</tbody></table></div>
      <div><div class="ph"><h3>By category</h3></div><table class="t"><thead><tr><th class="l">Category</th><th>Items</th><th>Units</th><th>Net</th><th>Profit</th></tr></thead><tbody>
        ${R.byCat.sort((a, b) => b.profit - a.profit).map(c => `<tr><td class="l">${esc(c.cat)}</td><td>${c.items}</td><td>${c.units}</td><td>${money(c.net)}</td><td class="${cls(c.profit)}">${money(c.profit)}</td></tr>`).join('')}</tbody></table>
      <div class="ph"><h3>Best sales</h3></div><table class="t"><thead><tr><th class="l">Date</th><th>Item</th><th>Units</th><th>Net</th><th>Cost</th><th>Profit</th><th class="l">Character</th></tr></thead><tbody>${top.slice(0, 5).map(saleRow).join('')}</tbody></table>
      <div class="ph"><h3>Worst sales</h3></div><table class="t"><thead><tr><th class="l">Date</th><th>Item</th><th>Units</th><th>Net</th><th>Cost</th><th>Profit</th><th class="l">Character</th></tr></thead><tbody>${top.length > 5 ? top.slice(-5).reverse().map(saleRow).join('') : '<tr><td colspan="7" class="mut">Needs more than 5 sales in this period.</td></tr>'}</tbody></table></div></div>`
      : `<div class="hint" style="padding:12px">No AH sales in this period. Sales show up here after Midas logs them (it reads your AH sale mails).</div>`}`;
  } else if (bottomTab === 'logs') {
    const st = window.MIDAS_STATUS || {}, lr = st.lastRun, errs = allErrors();
    el.innerHTML = `<div class="bar"><b>Last collector run:</b> ${lr ? `${new Date(lr.ts * 1000).toLocaleString()} &middot; ${lr.ok ? '<span class="up">OK</span>' : '<span class="dn">FAILED</span> &middot; ' + esc(lr.msg || '')}${lr.ok ? ` &middot; ${(lr.auctions || 0).toLocaleString()} auctions, ${(lr.items || 0).toLocaleString()} items, ${lr.seconds}s` : ''} &middot; v${esc(lr.version || '?')}` : '<span class="mut">none yet (auto-tracking off, or the collector has not run)</span>'}
      <span style="flex:1"></span><a class="btn" target="_blank" rel="noopener" href="${esc(reportUrl(''))}" title="Opens a pre-filled GitHub issue for the developer. You review it and click Submit (needs a GitHub account). Your username is masked in file paths; your API secret is never in the log.">Report to developer</a>
      <button class="btn2" data-act="copylog">Copy log</button><button class="btn2" data-act="clearjs">Clear dashboard errors</button></div>
      ${importsHtml()}${coverageHtml()}
      <table class="t"><thead><tr><th>Time</th><th class="l">Source</th><th class="l">Error</th><th class="l">How to fix</th></tr></thead><tbody>
      ${errs.map(e => `<tr><td class="mut">${new Date(e.ts * 1000).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</td><td class="l">${esc(e.src)}</td><td class="l" style="white-space:normal">${esc(mask(e.msg))}</td><td class="l mut" style="white-space:normal">${esc(e.hint || '')}</td></tr>`).join('') || '<tr><td colspan="4" class="mut">No errors logged. &#10003;</td></tr>'}</tbody></table>
      <p class="hint">Collector, launcher and installer errors come from <code>%LOCALAPPDATA%\\MidasTerminal\\errors.log</code>. Dashboard errors are kept in this browser.</p>`;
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

// ---------------------------------------------------------------- markets overview
function renderMarkets() {
  const el = $('#markets'), B = MT.breadth(metrics);
  const all = Object.values(metrics).filter(MT.inU);
  const list = (title, rows, f) => `<div class="card"><h4>${title}</h4><div class="cb"><table class="t"><tbody>${rows.map(m => `<tr data-id="${m.id}" data-go="1"><td><span class="tk">${esc(tickOf(m.id))}</span> <span class="mut">${esc(nameOf(m.id)).slice(0, 22)}</span></td><td>${mtx(m.cur)}</td><td>${f(m)}</td></tr>`).join('')}</tbody></table></div></div>`;
  const tot = B.adv + B.dec + B.unch || 1;
  const p5 = ser => ser.length > 5 ? ser[ser.length - 1][1] / ser[ser.length - 6][1] - 1 : null;
  const secs = MT.SECTORS.filter(([k]) => IX[k] && k !== 'MIDAS');
  const maxAbs = Math.max(.01, ...secs.map(([k]) => Math.abs(IX[k].chg)));
  const news = newsItems().filter(n => n.id);
  el.innerHTML = MT.SECTORS.filter(([k]) => IX[k]).map(([k, label]) => `<div class="card icard"><div class="mut" style="font-size:10.5px;letter-spacing:.08em">${k} &middot; ${label}</div><div style="display:flex;align-items:baseline;gap:8px"><b style="font-size:18px">${IX[k].v.toFixed(2)}</b>${box(IX[k].chg)}</div><canvas data-mix="${k}"></canvas></div>`).join('') +
    `<div class="card span2"><h4>MARKET BREADTH</h4>
      <div class="brd"><span style="width:${B.adv / tot * 100}%;background:var(--up)"></span><span style="width:${B.unch / tot * 100}%;background:#3a4252"></span><span style="width:${B.dec / tot * 100}%;background:var(--dn)"></span></div>
      <div class="ks"><span>Advancing</span><b class="up">${B.adv.toLocaleString()}</b><span>Declining</span><b class="dn">${B.dec.toLocaleString()}</b><span>Unchanged</span><b>${B.unch.toLocaleString()}</b>
      <span>At tracked high / low</span><b>${B.hi.toLocaleString()} / ${B.lo.toLocaleString()}</b><span>Total listed value</span><b>${money(B.cap)}</b>
      <span>Feed</span><b>${S.api ? 'Blizzard API, ' + ago(S.api.updated) + ' (' + (S.api.auctions || 0).toLocaleString() + ' auctions)' : 'Midas scans, last ' + fmtDay(S.last)}</b></div></div>
    <div class="card span2"><h4>SECTOR PERFORMANCE &middot; 1 DAY / 5 DAYS</h4>${secs.map(([k, label]) => { const c = IX[k].chg, w = Math.abs(c) / maxAbs * 50, f = p5(IX[k].ser);
      return `<div class="secbar"><span>${label}</span><span class="trk"><i style="left:${c >= 0 ? 50 : 50 - w}%;width:${w}%;background:${c >= 0 ? 'var(--up)' : 'var(--dn)'}"></i></span><span style="text-align:right">${pct(c)}<small class="mut" style="display:block">${f == null ? '-' : (f > 0 ? '+' : '') + (f * 100).toFixed(1) + '%'}</small></span></div>`; }).join('')}</div>` +
    list('TOP GAINERS', [...all].sort((a, b) => b.d1 - a.d1).slice(0, 60), m => pct(m.d1)) +
    list('TOP LOSERS', [...all].sort((a, b) => a.d1 - b.d1).slice(0, 60), m => pct(m.d1)) +
    (A => list(A.label, A.rows.slice(0, 60), m => mtx(A.val(m))))(activeRank(all)) +
    list('SUPPLY SQUEEZE', all.filter(m => m.days >= 3).sort((a, b) => a.supply - b.supply).slice(0, 60), m => pct(m.supply, true)) +
    `<div class="card span4"><h4>UNUSUAL ACTIVITY</h4><div class="cb">${news.slice(0, 120).map(newsRow).join('') || '<div class="hint">Nothing unusual since the last close.</div>'}</div></div>`;
  sparks([...el.querySelectorAll('canvas[data-mix]')].map(cv => { const s2 = IX[cv.dataset.mix]; return [cv, s2.ser.map(p => p[1]), s2.chg >= 0]; }));
}

// ---------------------------------------------------------------- terminal shell (Bloomberg style): functions, command line, pages, history
// Every screen is a FUNCTION with a mnemonic. Type  TICKER FUNC <GO>  or just  FUNC <GO>  (Enter = GO),
// a line number + GO opens that line, MENU / Backspace goes back. Sector keys (yellow, F2-F9) open a sector.
let page = { k: 'brief', id: null }, full = false, navHist = [], itemFn = 'DES';
const SECKEYS = [['HERB', 'F2'], ['ORE', 'F3'], ['LEATH', 'F4'], ['CLOTH', 'F5'], ['ELEM', 'F6'], ['FISH', 'F7'], ['DROPS', 'F8'], ['MIDAS', 'F9']];
const secLabel = k => (MT.SECTORS.find(s => s[0] === k) || [k, k])[1];
const snap = () => ({ view, full, bottomTab, craftMode, page: Object.assign({}, page), sel, rtab, tf });
function pushHist() { const s = snap(), t = navHist[navHist.length - 1]; if (!t || JSON.stringify(t) !== JSON.stringify(s)) navHist.push(s); if (navHist.length > 60) navHist.shift(); }
function back() {
  const s = navHist.pop(); if (!s) { flash('Nothing to go back to'); return; }
  ({ view, full, bottomTab, craftMode, rtab, tf } = s); page = s.page; if (metrics[s.sel]) sel = s.sel; renderAll();
}
const go = v => { pushHist(); view = v; full = false; if (v !== 'page') store.set('view', v); renderAll(); };
const pg = (k, id, sec) => { pushHist(); view = 'page'; full = false; page = { k, id: id == null ? null : +id, sec: sec || null }; renderAll(); $('#page').scrollTop = 0; };
const fullTab = (t, cm) => { pushHist(); bottomTab = t; if (cm) { craftMode = cm; store.set('craftMode', cm); } view = 'trade'; full = true; renderAll(); };
const bt = t => fullTab(t);
const openItem = (id, how) => {   // DES / GP / GIP / BOOK / TKT for an item
  if (!metrics[id]) { flash('No price data for ' + nameOf(id)); return; }
  pushHist(); sel = +id; view = 'trade'; full = false; store.set('view', 'trade'); if (window.MTWS) window.MTWS.classicSel(+id);
  itemFn = how || 'DES'; if (how === 'BOOK') rtab = 'l2'; else if (how === 'TKT') rtab = 'tkt'; else rtab = 'sum';
  if (how === 'GIP') tf = '1D'; else if (how === 'GP' && (tf === '1D' || tf === '3D')) tf = '1M';
  store.set('rtab', rtab); store.set('tf', tf); renderAll();
};
// the function directory: code -> [title, group, needs an item?, run(id)]
const FN = {
  BRIEF: ['Daily brief - news, indicators, what to farm and make today', 'Market', 0, () => pg('brief')],
  TOP: ['Top news - market headlines', 'Market', 0, () => pg('top')],
  N: ['News for an item (or all news)', 'Market', 0, id => pg('top', id)],
  MKTS: ['Markets overview', 'Market', 0, () => go('markets')],
  WEI: ['Sector indices monitor', 'Market', 0, () => pg('wei')],
  MOST: ['Most active - gold traded', 'Market', 0, () => pg('most')],
  MOV: ['Movers - gainers and losers', 'Market', 0, () => pg('mov')],
  IMAP: ['Heatmap by sector', 'Market', 0, () => fullTab('heat')],
  FARM: ['What to farm today, by sector', 'Market', 0, () => pg('farm')],
  ECO: ['Calendar - resets, events, best days to sell', 'Market', 0, () => pg('eco')],
  MON: ['Watchlist monitor', 'Market', 0, () => pg('mon')],
  DES: ['Description - quote, key stats, fundamentals', 'Item', 1, id => openItem(id, 'DES')],
  GP: ['Price graph (daily)', 'Item', 1, id => openItem(id, 'GP')],
  GIP: ['Intraday price graph (hourly)', 'Item', 1, id => openItem(id, 'GIP')],
  HP: ['Historical prices table', 'Item', 1, id => pg('hp', id)],
  BOOK: ['Order book (level 2)', 'Item', 1, id => openItem(id, 'BOOK')],
  TKT: ['Trade ticket - buy/sell calculator', 'Item', 1, id => openItem(id, 'TKT')],
  TS: ['Time and sales (estimated sales tape)', 'Item', 0, id => { tsOnlySel = id != null; if (id != null) sel = +id; fullTab('ts'); }],
  G: ['Chart workspace (2x2)', 'Item', 0, id => { if (id != null) { slots[activeSlot] = +id; store.set('slots', slots); sel = +id; } go('charts'); }],
  PORT: ['Portfolio - holdings, P&L, your auctions', 'Trading', 0, () => fullTab('pos')],
  FLIP: ['Flip finder', 'Trading', 0, () => fullTab('flip')],
  CRFT: ['Crafting profit', 'Trading', 0, () => fullTab('craft', 'craft')],
  DE: ['Disenchant finder', 'Trading', 0, () => fullTab('craft', 'de')],
  ENCH: ['Enchant costs', 'Trading', 0, () => fullTab('craft', 'ench')],
  RSTK: ['Restock shopping list', 'Trading', 0, () => fullTab('craft', 'restock')],
  SCRN: ['Screener', 'Trading', 0, () => fullTab('scr')],
  ALRT: ['Alerts - price, profit, events', 'Trading', 0, id => { if (id != null) sel = +id; fullTab('alert'); }],
  REP: ['Trading report', 'Trading', 0, () => fullTab('rep')],
  ACCT: ['Account - characters, gold, professions', 'Trading', 0, () => fullTab('acct')],
  LOGS: ['Logs, data coverage, imports', 'Tools', 0, () => fullTab('logs')],
  UPD: ['Updates - version, what\'s new, download', 'Tools', 0, () => pg('upd')],
  HL: ['Function directory (this list)', 'Tools', 0, () => pg('fns')],
  HELP: ['Keys and commands', 'Tools', 0, () => showHelp()],
  THEME: ['Switch Bloomberg amber / dark theme', 'Tools', 0, () => toggleTheme()],
  UNIV: ['Universe filter for movers and screens', 'Tools', 0, () => toggleUniv()],
  MENU: ['Back to the previous screen', 'Tools', 0, () => back()],
};
const ALIAS = { MARKETS: 'MKTS', TRADE: 'DES', CHARTS: 'G', POS: 'PORT', CRAFT: 'CRFT', SCREEN: 'SCRN', TAPE: 'TS', QR: 'TS', ALERTS: 'ALRT', HEAT: 'IMAP', REPORT: 'REP', RESTOCK: 'RSTK', EVENTS: 'ALRT', NEWS: 'TOP', CN: 'N', BACK: 'MENU', GO: 'BRIEF', FUNC: 'HL', CAL: 'ECO', W: 'MON' };
// which function is on screen right now (for the header bar and the menu)
function curFn() {
  if (view === 'page') return { code: { brief: 'BRIEF', top: page.id ? 'N' : 'TOP', wei: 'WEI', most: 'MOST', mov: 'MOV', farm: 'FARM', eco: 'ECO', mon: 'MON', hp: 'HP', upd: 'UPD', fns: 'HL', sect: page.sec }[page.k] || 'BRIEF', id: page.k === 'hp' || page.k === 'top' ? page.id : null };
  if (view === 'markets') return { code: 'MKTS' };
  if (view === 'charts') return { code: 'G' };
  if (full) return { code: { pos: 'PORT', flip: 'FLIP', alert: 'ALRT', farm: 'FARM', scr: 'SCRN', ts: 'TS', heat: 'IMAP', rep: 'REP', acct: 'ACCT', logs: 'LOGS', craft: { craft: 'CRFT', de: 'DE', ench: 'ENCH', restock: 'RSTK' }[craftMode] || 'CRFT' }[bottomTab] || 'PORT', id: bottomTab === 'ts' && tsOnlySel ? sel : null };
  return { code: rtab === 'l2' ? 'BOOK' : rtab === 'tkt' ? 'TKT' : (tf === '1D' || tf === '3D') ? 'GIP' : itemFn === 'GP' || itemFn === 'GIP' ? 'GP' : 'DES', id: sel };
}
function renderFhead() {
  const c = curFn(), f = FN[c.code], sec = MT.SECTORS.find(s => s[0] === c.code);
  const title = sec ? secLabel(c.code) + ' sector' : f ? f[0] : c.code;
  const it = c.id && metrics[c.id] ? `<span class="fsec"><b>${esc(tickOf(c.id))}</b> ${esc(nameOf(c.id))}</span>` : '';
  $('#fhead').innerHTML = `<span class="fcode">${esc(c.code)}</span>${it}<span class="ftitle">${esc(title)}</span><span class="sp"></span>
    <span class="fact"><button data-act="back" title="Back (Backspace)">95) Back</button><button data-act="export" title="Download the table on screen as a CSV file">96) Export</button><button data-cmd="HL">97) Functions</button><button data-cmd="HELP">98) Help</button></span>`;
  document.querySelectorAll('#fkeys [data-fn]').forEach(b => b.classList.toggle('on', b.dataset.fn === c.code));
}
function renderFkeys() {
  if ($('#fkeys').childElementCount) { renderFhead(); return; }
  const groups = [['BRIEF', 'TOP', 'MKTS', 'WEI', 'MOST', 'MOV', 'FARM', 'ECO', 'MON'], ['DES', 'GP', 'HP', 'BOOK', 'G'], ['PORT', 'FLIP', 'CRFT', 'DE', 'SCRN', 'ALRT', 'REP'], ['IMAP', 'LOGS']];
  $('#fkeys').innerHTML = SECKEYS.map(([k, f]) => `<button class="skey" data-sec="${k}" title="${esc(secLabel(k))} sector (${f})">${k}</button>`).join('') + '<span class="fsep"></span>' +
    groups.map(g => g.map(k => `<button data-fn="${k}" title="${esc(FN[k][0])}">${k}</button>`).join('')).join('<span class="fsep"></span>') +
    `<span class="sp"></span><select id="scope" title="Market"></select><div id="univw" style="position:relative"><button class="btn2" id="univbtn" title="Universe: which items count as liquid enough for movers, ticker and screens">UNIV &#9662;</button><div id="univ" class="pop"></div></div><button class="btn2" data-cmd="THEME" title="Bloomberg amber or dark">THEME</button><button class="btn2" id="loadbtn" title="Import market history from a friend's Midas.lua or Auctionator.lua (prices only - never their characters). Saved until you remove it on the Logs tab.">LOAD</button>`;
  fillScope(); renderFhead();
}
function profitCmd(t) {   // ALERT FLIP 20 | ALERT DE 10 30% | ALERT CRAFT 15 | ALERT CRAFT MOON 15 30%
  const m = t.match(/^ALERT\s+(FLIP|DE|CRAFT)\s+(?:(.+?)\s+)?([\d.]+)\s*G?(?:\s+([\d.]+)\s*%?)?$/i); if (!m) return false;
  const kind = m[1].toUpperCase() === 'FLIP' ? 'flip' : m[1].toUpperCase() === 'DE' ? 'de' : 'craft';
  let id = null; if (m[2]) { if (kind !== 'craft') return false; id = findItem(m[2]); if (!id) { flash('No match for ' + m[2]); return true; } id = +id; }
  palerts.push({ kind, id, minP: toCopper(m[3]), minRoi: m[4] ? +m[4] / 100 : 0 }); store.set('palerts', palerts); checkAlerts();
  flash(`Profit alert: ${PKIND[kind]}${id ? ' ' + tickOf(id) : ''} >= ${m[3]}g`); return true;
}
function eventCmd(t) {   // EVENT Phase 3 | EVENT 2026-12-01 Phase 3 | EVENT 12/1 Phase 3
  const m = t.match(/^EVENT\s+(?:(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)\s+)?(.+)$/i); if (!m) return false;
  let dt = new Date(); if (m[1]) { if (m[1].includes('-')) { const [y, mo, d] = m[1].split('-').map(Number); dt = new Date(y, mo - 1, d); } else { const [mo, d, y] = m[1].split('/').map(Number); dt = new Date(y ? (y < 100 ? 2000 + y : y) : new Date().getFullYear(), mo - 1, d); } }
  dt.setHours(0, 0, 0, 0); events.push({ d: Math.round((dt - new Date(2020, 0, 1)) / 864e5), label: m[2].trim() }); store.set('events', events);
  renderAll(); flash('Event added: ' + m[2].trim()); return true;
}
const fnCode = w => { w = (w || '').toUpperCase(); return FN[w] ? w : ALIAS[w] || null; };
function runFn(code, id) {
  if (window.MTWS && window.MTWS.on() && window.MTWS.fn(code, id) === true) return true;
  if (MT.SECTORS.some(s => s[0] === code)) { pg('sect', null, code); return true; }
  const f = FN[code]; if (!f) return false;
  // like Bloomberg's loaded security: on an item screen, N / TS / G / ALRT apply to that item too
  if (id == null && (f[2] || (['N', 'TS', 'G', 'ALRT'].includes(code) && curFn().id))) id = curFn().id || sel;
  f[3](id == null ? null : +id); return true;
}
function runCommand(txt) {
  const t = txt.trim(), U = t.toUpperCase(); if (!t) return false;
  if (window.MTWS && window.MTWS.on() && window.MTWS.route(t) === true) return true;
  if (/^\d{1,3}$/.test(t)) { openLine(+t); return true; }
  if (MT.SECTORS.some(s => s[0] === U)) return runFn(U);
  const c = fnCode(U); if (c) return runFn(c);
  if (profitCmd(t) || eventCmd(t)) return true;
  let m = U.match(/^ALERT\s+(.+?)\s*([<>])\s*([\d.]+)\s*G?$/);
  if (m) { const id = findItem(m[1]); if (!id) { flash('No match for ' + m[1]); return true; } alerts.push({ id: +id, op: m[2] === '<' ? 'below' : 'above', price: toCopper(m[3]) }); store.set('alerts', alerts); checkAlerts(); flash(`Alert: ${tickOf(id)} ${m[2] === '<' ? 'below' : 'above'} ${m[3]}g`); return true; }
  m = t.match(/^WL\s+(.+)$/i);
  if (m) { const n = m[1].trim(); if (!wls.lists[n] && n !== 'Midas watch') wls.lists[n] = []; wls.active = n; saveWls(); leftTab = 'watch'; pg('mon'); flash('Watchlist: ' + n); return true; }
  m = t.match(/^(.+?)\s+(\S+)$/);   // TICKER FUNCTION
  if (m && fnCode(m[2])) { const id = findItem(m[1]); if (id) return runFn(fnCode(m[2]), id); }
  const id = findItem(t); if (id) { runFn('DES', id); return true; }
  flash('Unknown ticker or function: ' + t + '  (HL <GO> lists functions)'); return true;
}
// numbered lines: every row you can open on the current screen gets "1)", "2)", ... - type the number + GO
let LINES = [];
function lineRoot() { return view === 'page' ? $('#page') : view === 'markets' ? $('#markets') : view === 'trade' ? $('#bbody') : null; }
function numberLines() {
  document.querySelectorAll('[data-ln]').forEach(e => e.removeAttribute('data-ln'));
  LINES = []; const root = lineRoot(); if (!root) return;
  // read every row's visibility first, then write the numbers: mixing the two forced a full re-layout per row
  // (a 1,500-row screener took seconds to open)
  const all = root.querySelectorAll('tbody tr[data-id], tbody tr[data-sec], tbody tr[data-fnl], .news[data-id], .tile[data-id]');
  for (let i = 0; i < all.length && LINES.length < 999; i++) if (all[i].offsetParent) LINES.push(all[i]);
  LINES.forEach((e, i) => (e.tagName === 'TR' ? e.cells[0] : e).setAttribute('data-ln', i + 1));
}
function openLine(n) {
  const e = LINES[n - 1]; if (!e || !document.contains(e)) { flash('No line ' + n + ' on this screen'); return; }
  if (e.dataset.sec) runFn(e.dataset.sec); else if (e.dataset.fnl) runFn(e.dataset.fnl); else if (e.dataset.id) runFn('DES', +e.dataset.id);
}
// CSV export of the main table on screen
function exportCsv() {
  const root = lineRoot() || document; const t = (navOk() && root.contains(navTable) ? navTable : null) || [...root.querySelectorAll('table.t')].find(x => x.offsetParent);
  if (!t) { flash('No table on this screen to export'); return; }
  const q = v => /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  const csv = [...t.rows].filter(r => r.offsetParent).map(r => [...r.cells].map(c => q(c.innerText.replace(/\s+/g, ' ').trim())).join(',')).join('\r\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `midas-${curFn().code.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); flash('Exported ' + a.download);
}
function showHelp() {
  $('#helpbox').innerHTML = `<h3>MIDAS TERMINAL - HOW IT WORKS</h3>
    <p class="mut">Works like a Bloomberg terminal: every screen is a <b>function</b>. Just start typing - it goes into the command line - then press <kbd>Enter</kbd> (= <kbd>&lt;GO&gt;</kbd>).</p>
    <table><tr><td><code>BRIEF</code></td><td>Daily brief (opens first): news, indicators, what to farm and make gold on today</td></tr>
    <tr><td><code>RUNE</code> / <code>RUNE GP</code> / <code>RUNE HP</code></td><td>An item: description, price graph, historical prices. Any item function: <code>DES GP GIP HP BOOK TKT TS N ALRT G</code></td></tr>
    <tr><td><code>HERB</code> <code>ORE</code> ... or <kbd>F2</kbd>-<kbd>F9</kbd></td><td>Sector keys (yellow): the sector index and every item in it</td></tr>
    <tr><td><code>12</code> <kbd>Enter</kbd></td><td>Open line 12 on the current screen (the amber numbers)</td></tr>
    <tr><td><kbd>Backspace</kbd> / <code>MENU</code></td><td>Back to the previous screen</td></tr>
    <tr><td><kbd>PgUp</kbd> <kbd>PgDn</kbd></td><td>Page back / forward through the screen</td></tr>
    <tr><td><code>N</code> <code>TS</code> <code>HP</code> ...</td><td>On an item screen, a function on its own applies to that item (like a loaded security)</td></tr>
    <tr><td><code>HL</code></td><td>Every function with a description</td></tr>
    <tr><td><kbd>&uarr;</kbd> <kbd>&darr;</kbd> <kbd>Enter</kbd></td><td>Move through the rows of the table you last clicked; Enter opens the item. <b>Right-click</b> a row for quick actions</td></tr>
    <tr><td><kbd>F1</kbd> / <kbd>?</kbd></td><td>This help</td></tr><tr><td><kbd>Esc</kbd></td><td>Cancel: clear the command line / close this</td></tr></table>
    <h3 style="margin-top:14px">COMMANDS</h3><table>
    <tr><td><code>ALERT RUNE &lt; 5</code></td><td>Price alert in gold (<code>&gt;</code> for above)</td></tr>
    <tr><td><code>ALERT FLIP 20</code> / <code>ALERT DE 10</code> / <code>ALERT CRAFT MOON 15 30%</code></td><td>Profit alert: any flip, disenchant, or craft making at least 20g (optional min ROI)</td></tr>
    <tr><td><code>EVENT Phase 3</code> / <code>EVENT 2026-12-01 Reset</code></td><td>Mark an event on every chart and the ECO calendar</td></tr>
    <tr><td><code>WL Flips</code></td><td>Switch to (or create) the watchlist "Flips"</td></tr></table>
    <h3 style="margin-top:14px">SORTING</h3><p class="mut">Click a column header to sort, again to flip. <b>Shift+click</b> more headers to sort by them next (ROI then Cost). <b>96) Export</b> downloads the table as CSV.</p>`;
  $('#help').classList.add('show');
}
function toggleTheme() { theme = theme === 'bbg' ? 'dark' : 'bbg'; store.set('theme2', theme); document.documentElement.dataset.theme = theme === 'bbg' ? 'bbg' : ''; renderAll(); }
function univCount() { const n = $('#u_n'); if (n) n.textContent = `${Object.values(metrics).filter(MT.inU).length.toLocaleString()} of ${Object.keys(metrics).length.toLocaleString()} items pass`; }
function toggleUniv() {
  const u = MT.universe, el = $('#univ');
  el.innerHTML = `<b>Universe filter</b><p class="mut" style="margin:4px 0 8px">Only items passing these count in movers, breadth, the ticker and screens.</p>
    <label>Min price (silver)<input id="u_p" type="number" min="0" step="1" value="${u.minPrice}"></label><label>Min listed<input id="u_q" type="number" min="0" value="${u.minListed}"></label><label>Min days of data<input id="u_d" type="number" min="1" value="${u.minDays}"></label>
    <p class="mut" style="margin:6px 0 0" id="u_n"></p>`;
  univCount();
  el.classList.toggle('show');
}

// ---------------------------------------------------------------- news, pages (BRIEF TOP WEI MOST MOV FARM ECO MON HP sector UPD HL)
let newsCache = null, pageFilter = {};
const SEC_SRC = { HERB: 'herb', ORE: 'mine', LEATH: 'skin', FISH: 'fish' };
const secIds = k => k === 'MIDAS' ? Object.keys(CAT) : Object.keys(CAT).filter(id => MT.sector(id) === k);
const rcCache = {};
function rcOf(id) { const k = S.last + ':' + id; return rcCache[k] || (rcCache[k] = MT.recent(S.items[id], S.last)); }
function perDayOf(id, sm) { const r = rcOf(id); return r.perDay != null ? r.perDay : (sm && sm[id] != null ? sm[id] : null); }
function chgN(id, n) {
  const it = S.items[id], m = metrics[id]; if (!it || !m) return null;
  for (let i = it.candles.length - 1; i >= 0; i--) if (it.candles[i].d <= S.last - n) return it.candles[i].c ? m.cur / it.candles[i].c - 1 : null;
  return null;
}
function ixChg(k, n) {
  const s = IX[k] && IX[k].ser; if (!s || s.length < 2) return null; const L = s[s.length - 1];
  for (let i = s.length - 1; i >= 0; i--) if (s[i][0] <= L[0] - n) return L[1] / s[i][1] - 1;
  return null;
}
// average weekday pattern of a sector from the hourly profiles: % vs its own average for Sun..Sat
function secDow(k) {
  const P = S.prof || {}, acc = [0, 0, 0, 0, 0, 0, 0], n = [0, 0, 0, 0, 0, 0, 0];
  secIds(k).forEach(id => { const p = P[id]; if (!p || p[0] < 24) return; for (let d = 0; d < 7; d++) { const v = p[25 + d]; if (v > 0) { acc[d] += v / 1000 - 1; n[d]++; } } });
  return n.some(Boolean) ? acc.map((a, i) => n[i] ? a / n[i] : null) : null;
}
const pctS = v => v == null ? '<span class="mut">-</span>' : pct(v);
const nowHm = () => { const t = S.api ? (S.api.snapshotAt || S.api.updated) * 1000 : Date.now(); return new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }); };
const tkn = id => `<span class="tk">${esc(tickOf(id))}</span> <span class="mut">${esc(nameOf(id))}</span>`;

function newsItems() {
  if (newsCache) return newsCache;
  const out = [], all = Object.values(metrics).filter(MT.inU), sm = soldMap(), B = MT.breadth(metrics);
  const T = m => `<b>${esc(tickOf(m.id))}</b> ${esc(nameOf(m.id))}`;
  if (IX.MIDAS) { const c = IX.MIDAS.chg; out.push({ s: .95, h: `<b>MIDAS COMPOSITE ${c >= 0 ? 'UP' : 'DOWN'} ${Math.abs(c * 100).toFixed(2)}%</b> at ${IX.MIDAS.v.toFixed(2)}; ${B.adv.toLocaleString()} items advancing, ${B.dec.toLocaleString()} declining`, id: null, c: cls(c), sec: 'MIDAS' }); }
  MT.SECTORS.forEach(([k, label]) => {
    const x = IX[k]; if (!x || k === 'MIDAS' || Math.abs(x.chg) < .015) return;
    const mem = secIds(k).map(id => metrics[id]).filter(m => m && m.days >= 2), up = mem.filter(m => m.d1 > .005).length;
    const lead = [...mem].filter(m => m.d1 < 3 && m.d1 > -.9).sort((a, b) => x.chg >= 0 ? b.d1 - a.d1 : a.d1 - b.d1)[0];
    out.push({ s: 1 + Math.abs(x.chg) * 10, h: `<b>${label.toUpperCase()} ${x.chg >= 0 ? 'RISE' : 'FALL'} ${Math.abs(x.chg * 100).toFixed(1)}%</b>: ${up} of ${mem.length} up${lead ? `, led by ${esc(tickOf(lead.id))} ${esc(nameOf(lead.id))} ${lead.d1 > 0 ? '+' : ''}${(lead.d1 * 100).toFixed(0)}%` : ''}`, id: lead ? lead.id : null, c: x.chg >= 0 ? 'up' : 'dn', sec: k });
  });
  // a move only counts against the item's typical price over the past week (median close), so one 1c
  // listing yesterday doesn't make a "+26000%" headline; moves past 8x either way are treated as mispricings
  const base = id => { const v = (S.items[id].candles || []).filter(c => c.d < S.last && c.d >= S.last - 7 && c.c > 0).map(c => c.c).sort((a, b) => a - b); return v.length >= 3 ? v[v.length >> 1] : null; };
  all.forEach(m => {
    // bigger markets rank higher: a 3s seashell doubling matters less than Arcane Crystal moving 20%
    const w = MT.clamp(Math.log10(m.cur * m.qty / 10000 + 1) / 3, .15, 1), sec = MT.sector(m.id) || 'OTHER', add = (s, h, c) => out.push({ s: s * w, h, id: m.id, c, sec });
    const b = base(m.id); if (!b || m.cur < 500) return;
    const mv = m.cur / b - 1; if (mv > 7 || mv < -.875) return;
    if (mv > .25 && m.d1 > .1 && m.qty >= 10) add(Math.min(mv, 2), `${T(m)} up ${(mv * 100).toFixed(0)}% vs its week to ${mtx(m.cur)}${m.supply < -.15 ? ` as listings fall ${(-m.supply * 100).toFixed(0)}%` : ''}`, 'up');
    else if (mv < -.25 && m.d1 < -.1 && m.qty >= 10) add(Math.min(-mv, 2), `${T(m)} down ${(-mv * 100).toFixed(0)}% vs its week to ${mtx(m.cur)}${m.supply > .3 ? ` on ${(m.supply * 100).toFixed(0)}% more supply` : ''}`, 'dn');
    else if (m.supply < -.4 && m.days >= 3 && m.qty >= 10) add(-m.supply * .8, `${T(m)} supply squeeze: listings down ${(-m.supply * 100).toFixed(0)}% vs average`, 'info');
    if (m.cur >= m.hi && m.days >= 4 && m.qty >= 10 && m.d1 > .03) add(.3 + Math.min(mv, 1), `${T(m)} hits a new tracked high at ${mtx(m.cur)}`, 'up');
    else if (m.cur <= m.lo && m.days >= 4 && m.qty >= 10 && m.d1 < -.03) add(.3 + Math.min(-mv, 1), `${T(m)} falls to a tracked low at ${mtx(m.cur)}`, 'dn');
    const s24 = sm[m.id] || 0;
    if (s24 >= 20) { const pd = rcOf(m.id).perDay; if (pd && s24 > 2.5 * pd) add(.4 + Math.min(1, s24 / pd / 10), `${T(m)} trades ${(s24 / pd).toFixed(1)}x its usual volume: ~${s24.toLocaleString()} sold in 24h`, 'info'); }
  });
  out.sort((a, b) => b.s - a.s);
  return (newsCache = out);
}
const newsRow = n => `<div class="news"${n.id ? ` data-id="${n.id}" data-go="1"` : ''}><span class="ntime">${nowHm()}</span><span class="${n.c}">&#9679;</span> ${n.h}</div>`;
let nbLast = '';
function renderNewsbar() {
  const el = $('#newsbar'); if (!el || !S) return;
  const N = newsItems().slice(0, 18), html = N.map(n => `<span${n.id ? ` data-id="${n.id}" data-go="1"` : ''}><span class="${n.c}">&#9679;</span> ${n.h}</span>`).join('<i>&#9670;</i>');
  if (html === nbLast) return; nbLast = html;
  el.innerHTML = `<b class="nbl">TOP NEWS</b><div class="nbt"><div class="nbm" style="transform:translateX(${nbX}px)">${html}<i>&#9670;</i>${html}</div></div>`;
}
// the ticker is moved by script, not a CSS animation: it keeps its place when headlines update and still runs
// when Windows animations are turned off. ~60 px per second; pauses while the mouse is over it.
let nbX = 0, nbT = 0, nbHover = false;
setInterval(() => {
  const now = performance.now(), dt = nbT ? Math.min(250, now - nbT) : 0; nbT = now;
  const m = document.querySelector('#newsbar .nbm'); if (!m || nbHover || document.hidden) return;
  const half = m.scrollWidth / 2; if (!half) return;
  nbX -= dt * 0.06; if (-nbX >= half) nbX += half; if (nbX > 0) nbX = 0;
  m.style.transform = `translateX(${nbX.toFixed(1)}px)`;
}, 30);
$('#newsbar').addEventListener('mouseenter', () => { nbHover = true; });
$('#newsbar').addEventListener('mouseleave', () => { nbHover = false; });

function card(title, body, extra) { return `<div class="card ${extra || ''}"><h4>${title}</h4><div class="cb">${body}</div></div>`; }   // .cb scrolls inside the panel
function chips(key, opts, def) { const cur = pageFilter[key] ?? def; return `<div class="bar presets">${opts.map(([v, l]) => `<button class="chip ${cur === v ? 'on' : ''}" data-pf="${v}">${l}</button>`).join('')}</div>`; }
function farmPicks(k, n, sm) {
  return secIds(k).map(id => metrics[id]).filter(m => m && m.days >= 2 && m.cur >= 100).map(m => {
    const pd = perDayOf(m.id, sm), liq = pd != null ? Math.min(1, pd / 20) : Math.min(1, m.avgQ / 60);
    return { m, pd, v: m.score * (0.35 + 0.65 * liq) };
  }).filter(x => x.m.avgQ >= 5 || (x.pd || 0) >= 2).sort((a, b) => b.v - a.v).slice(0, n);
}
const pdTxt = v => v == null ? '<span class="mut">-</span>' : v >= 10 ? Math.round(v).toLocaleString() : v.toFixed(1);
function sparkAll(root) { sparks([...[...root.querySelectorAll('canvas[data-bix]')].filter(cv => IX[cv.dataset.bix]).map(cv => { const x = IX[cv.dataset.bix]; return [cv, x.ser.map(p => p[1]), x.chg >= 0]; }), ...[...root.querySelectorAll('canvas[data-isp]')].filter(cv => metrics[cv.dataset.isp]).map(cv => { const m = metrics[cv.dataset.isp]; return [cv, m.spark, m.d1 >= 0]; })]); }

function renderPage() {
  const el = $('#page'); if (!S) return;
  const R = { brief: pBrief, top: pTop, wei: pWei, most: pMost, mov: pMov, farm: pFarm, eco: pEco, mon: pMon, hp: pHp, sect: pSect, upd: pUpd, fns: pFns }[page.k] || pBrief;
  el.classList.toggle('fit', page.k === 'brief' || page.k === 'top'); el.innerHTML = R(); applySorts(el); sparkAll(el); restoreKf(el);
}
function pBrief() {
  const sm = soldMap(), B = MT.breadth(metrics), now = new Date(), dow = now.getDay(), tape = S.tape || [];
  const traded = tape.reduce((a, t) => a + t.value, 0), units = tape.reduce((a, t) => a + t.units, 0), tot = B.adv + B.dec + B.unch || 1;
  const feed = S.api ? `AH snapshot ${ago(S.api.snapshotAt || S.api.updated)} &middot; ${(S.api.auctions || 0).toLocaleString()} auctions` : `Midas scans, last ${fmtDay(S.last)}`;
  let h = `<div class="bhead"><div><span class="btitle">MIDAS DAILY BRIEF</span><span class="bdate">${now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</span></div><div class="mut">${esc(store.get('scope', ''))} &middot; ${feed} &middot; ${Object.keys(metrics).length.toLocaleString()} items priced</div></div>`;
  if (updNewer()) h += `<div class="ubar" data-fn="UPD">&#9650; <b>Midas Terminal v${esc(updInfo.latest)} is out</b> (you have v${esc(MYVER())}). Type <code>UPD</code> &lt;GO&gt; for what's new and the download.</div>`;
  else if (justUpdated()) h += `<div class="ubar" data-fn="UPD">&#10003; <b>Updated to v${esc(MYVER())}.</b> Type <code>UPD</code> &lt;GO&gt; to see what's new.</div>`;
  // indicators
  h += `<div class="bind">${MT.SECTORS.filter(([k]) => IX[k]).map(([k, label]) => `<div class="bix" data-sec="${k}" title="${esc(label)}: ${IX[k].n} items, chain-linked daily, base 100 - click for the sector"><small>${k}</small><b>${IX[k].v.toFixed(2)}</b>${box(IX[k].chg)}<span class="mut">5D ${pctS(ixChg(k, 5))} &middot; 1M ${pctS(ixChg(k, 29))}</span><canvas data-bix="${k}"></canvas></div>`).join('')}
    <div class="bix wide"><small>BREADTH</small><div class="brd" style="margin:4px 0"><span style="width:${B.adv / tot * 100}%;background:var(--up)"></span><span style="width:${B.unch / tot * 100}%;background:#444"></span><span style="width:${B.dec / tot * 100}%;background:var(--dn)"></span></div><span><b class="up">${B.adv}</b> up &middot; <b class="dn">${B.dec}</b> down &middot; ${B.hi} highs / ${B.lo} lows</span>
    <span class="mut">${tape.length ? `Traded 24h <b class="gold">${mtx(traded)}</b> &middot; ${units.toLocaleString()} units` : 'Sales estimates need hourly auto-tracking'} &middot; Listed ${mtx(B.cap)}</span></div></div>`;
  // what to farm, by sector
  const secs = ['HERB', 'ORE', 'LEATH', 'CLOTH', 'ELEM', 'FISH', 'DROPS'].filter(k => IX[k]);
  const picksBy = {}; secs.forEach(k => { picksBy[k] = farmPicks(k, 8, sm); });
  const best = secs.map(k => picksBy[k][0] && Object.assign({ k }, picksBy[k][0])).filter(Boolean).sort((a, b) => b.v - a.v)[0];
  const DOWN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const farm = `${best ? `<div class="bpick">TOP PICK TODAY: ${tkn(best.m.id)} <span class="mut">(${esc(secLabel(best.k))})</span> ${money(best.m.cur)} ${pct(best.m.d1)} &middot; ${esc(MT.signal(best.m)[0])}</div>` : ''}
    <table class="t"><thead><tr><th>Item</th><th>Last</th><th>1D</th><th>7D</th><th>Sold/d</th><th>Signal</th></tr></thead>${secs.map(k => {
    const dw = secDow(k), bd = dw ? dw.reduce((bi, v, i) => v != null && (bi < 0 || v > dw[bi]) ? i : bi, -1) : -1, prof = SEC_SRC[k] && M.profs[SEC_SRC[k]];
    return `<tbody class="bsec"><tr class="sh"><td colspan="6"><b data-sec="${k}" style="cursor:pointer">${esc(secLabel(k).toUpperCase())}</b> ${box(IX[k].chg)}${prof ? ' <span class="up" title="One of your characters has this profession">&#10003;</span>' : ''}${bd >= 0 && dw[bd] > .003 ? ` <span class="mut">sells best ${DOWN[bd]} (+${(dw[bd] * 100).toFixed(1)}%)${bd === dow ? ' <b class="gold">= today</b>' : ''}</span>` : ''}</td></tr>
      ${picksBy[k].map(p => { const [sg, sc] = MT.signal(p.m); return `<tr data-id="${p.m.id}"><td>${tkn(p.m.id)}</td><td>${mtx(p.m.cur)}</td><td>${pct(p.m.d1)}</td><td>${pctS(chgN(p.m.id, 7))}</td><td>${pdTxt(p.pd)}</td><td class="${sc}">${sg}</td></tr>`; }).join('') || '<tr><td colspan="6" class="mut">Not enough data yet</td></tr>'}</tbody>`;
  }).join('')}</table>`;
  // make gold today
  const crafts = MT.crafts(S, metrics, M.vendor).filter(c => c.profit > 0 && c.m.avgQ >= 3 && !c.cd).sort((a, b) => (b.known.length ? 1 : 0) - (a.known.length ? 1 : 0) || b.best - a.best).slice(0, 40);
  const flips = MT.flips(S, metrics, { minRoi: .15 }).filter(f => metrics[f.id].avgQ >= 3 && f.profit >= 5000).slice(0, 40);
  const des = MT.disenchants(S, metrics, M.vendor).filter(d => d.profit >= 5000).slice(0, 25);
  const P = MT.positions(S, metrics), pv = P.reduce((a, p) => a + p.value, 0), pd = P.reduce((a, p) => a + p.day, 0);
  const under = undercutAuctions(), hits = profitHits().filter(x => x.hits.length).length + alerts.filter(a => { const mm = metrics[a.id]; return mm && (a.op === 'below' ? mm.cur <= a.price : mm.cur >= a.price); }).length;
  const gold = `<table class="t"><thead><tr><th>Crafts</th><th>Profit</th><th>ROI</th></tr></thead><tbody>${crafts.map(c => `<tr data-id="${c.id}"><td>${tkn(c.id)}${c.known.length ? ' <span class="up" title="Known by ' + esc(c.known.join(', ')) + '">&#10003;</span>' : ''}</td><td class="up">${mtx(c.profit)}</td><td>${(c.roi * 100).toFixed(0)}%</td></tr>`).join('') || '<tr><td colspan="3" class="mut">No profitable crafts right now</td></tr>'}</tbody></table>
    <table class="t"><thead><tr><th>Flips</th><th>Profit</th><th>ROI</th></tr></thead><tbody>${flips.map(f => `<tr data-id="${f.id}"><td>${tkn(f.id)} <span class="mut">x${f.units}</span></td><td class="up">${mtx(f.profit)}</td><td>${(f.roi * 100).toFixed(0)}%</td></tr>`).join('') || `<tr><td colspan="3" class="mut">${S.book && Object.keys(S.book).length ? 'No flips over 15% ROI right now' : 'Needs an order book (API or a full Midas scan)'}</td></tr>`}</tbody></table>
    <table class="t"><thead><tr><th>Disenchant</th><th>Profit</th><th>ROI</th></tr></thead><tbody>${des.map(d => `<tr data-id="${d.id}"><td>${tkn(d.id)}</td><td class="up">${mtx(d.profit)}</td><td>${(d.roi * 100).toFixed(0)}%</td></tr>`).join('') || '<tr><td colspan="3" class="mut">Nothing worth disenchanting right now</td></tr>'}</tbody></table>
    <table class="t"><thead><tr><th>Your book</th><th></th></tr></thead><tbody>
      <tr data-fnl="PORT"><td>Portfolio value <span class="mut">(PORT)</span></td><td>${mtx(pv)} <span class="${cls(pd)}">${pd >= 0 ? '+' : ''}${mtx(pd)}</span></td></tr>
      <tr data-fnl="PORT"><td>Your auctions undercut</td><td class="${under.length ? 'dn' : 'up'}">${under.length}</td></tr>
      <tr data-fnl="ALRT"><td>Alerts triggered <span class="mut">(ALRT)</span></td><td class="${hits ? 'warn' : 'mut'}">${hits}</td></tr>
      <tr data-fnl="RSTK"><td>Restock list <span class="mut">(RSTK)</span></td><td class="mut">open</td></tr></tbody></table>`;
  // calendar
  const cal = ecoDays(7).slice(0, 7).map(d => `<div class="calr${d.today ? ' on' : ''}"><b>${d.label}</b><span>${d.items.join(' &middot; ') || '<span class="mut">-</span>'}</span></div>`).join('');
  h += `<div class="bgrid">
    ${card('TOP STORIES <span class="mut">&middot; TOP &lt;GO&gt; for all</span>', newsItems().slice(0, 80).map(newsRow).join('') || '<div class="hint">Quiet market: nothing unusual since the last close.</div>')}
    ${card('WHAT TO FARM TODAY <span class="mut">&middot; FARM &lt;GO&gt;</span>', farm)}
    ${card('MAKE GOLD TODAY <span class="mut">&middot; CRFT FLIP DE</span>', gold)}
    ${card('THIS WEEK <span class="mut">&middot; ECO &lt;GO&gt;</span>', cal, 'span3')}
  </div><p class="hint">Type a function and press Enter: <code>TOP</code> news &middot; <code>FARM</code> &middot; <code>CRFT</code> &middot; <code>FLIP</code> &middot; <code>WEI</code> indices &middot; <code>MOV</code> movers &middot; <code>HL</code> every function. Type a line number (the amber numbers) to open that line.</p>`;
  return h;
}
function pTop() {
  const id = page.id, f = pageFilter.top || 'ALL';
  let N = newsItems();
  if (id) { const sec = MT.sector(id); N = N.filter(n => n.id === id || (sec && n.sec === sec && !n.id)); }
  else if (f !== 'ALL') N = N.filter(n => n.sec === f);
  const head = id ? `<div class="bar"><b>${tkn(id)}</b><span class="mut">News for this item and its sector.</span><button class="btn2" data-pf="ALL" data-fn="TOP">All news</button></div>` : chips('top', [['ALL', 'All'], ...MT.SECTORS.map(([k, l]) => [k, l])], 'ALL');
  return head + `<div class="card"><div class="cb">${N.slice(0, 300).map(newsRow).join('') || '<div class="hint">No headlines here since the last close.</div>'}</div></div><p class="hint">Headlines are generated from the market data each time it updates: big moves, new highs and lows, supply squeezes, unusual volume and sector moves.</p>`;
}
function pWei() {
  const DOWN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return `<table class="t"><thead><tr><th>Index</th><th class="l">Sector</th><th>Last</th><th>1D</th><th>5D</th><th>1M</th><th>Items</th><th>Adv</th><th>Dec</th><th class="l">Leader</th><th class="l">Laggard</th><th>Sells best</th><th class="l">30 days</th></tr></thead><tbody>${MT.SECTORS.filter(([k]) => IX[k]).map(([k, l]) => {
    const mem = secIds(k).map(id => metrics[id]).filter(m => m && m.days >= 2).sort((a, b) => b.d1 - a.d1), dw = secDow(k), bd = dw ? dw.reduce((bi, v, i) => v != null && (bi < 0 || v > dw[bi]) ? i : bi, -1) : -1;
    return `<tr data-sec="${k}"><td><b class="tk">${k}</b></td><td class="l">${esc(l)}</td><td>${IX[k].v.toFixed(2)}</td><td>${pct(IX[k].chg)}</td><td>${pctS(ixChg(k, 5))}</td><td>${pctS(ixChg(k, 29))}</td><td>${IX[k].n}</td><td class="up">${mem.filter(m => m.d1 > .005).length}</td><td class="dn">${mem.filter(m => m.d1 < -.005).length}</td>
      <td class="l">${mem[0] ? `${esc(tickOf(mem[0].id))} ${pct(mem[0].d1)}` : '-'}</td><td class="l">${mem.length ? `${esc(tickOf(mem[mem.length - 1].id))} ${pct(mem[mem.length - 1].d1)}` : '-'}</td><td>${bd >= 0 ? DOWN[bd] : '<span class="mut">-</span>'}</td><td class="l"><canvas data-bix="${k}" style="width:120px;height:22px"></canvas></td></tr>`; }).join('')}</tbody></table>
    <p class="hint">Chain-linked daily indices, base 100 thirty days ago. Click a line (or press a yellow sector key, F2-F9) for every item in the sector. "Sells best" = weekday with the highest prices vs average, from hourly data.</p>`;
}
function pMost() {
  const all = Object.values(metrics).filter(MT.inU), A = activeRank(all), sm = soldMap();
  return `<table class="t"><thead><tr><th>Item</th><th>Last</th><th>Chg</th><th>${A.label.includes('TRADED') ? 'Gold traded 24h' : 'Listed value'}</th><th>Sold 24h</th><th>Sold/d (7d)</th><th>Listed</th><th>Signal</th></tr></thead><tbody>${A.rows.slice(0, 100).map(m => { const [sg, sc] = MT.signal(m);
    return `<tr data-id="${m.id}"><td>${tkn(m.id)}</td><td>${money(m.cur)}</td><td>${pct(m.d1)}</td><td class="gold">${mtx(A.val(m))}</td><td>${sm[m.id] ? sm[m.id].toLocaleString() : '<span class="mut">-</span>'}</td><td>${pdTxt(perDayOf(m.id))}</td><td>${m.qty.toLocaleString()}</td><td class="${sc}">${sg}</td></tr>`; }).join('')}</tbody></table>
    <p class="hint">${A.label.includes('TRADED') ? 'Ranked by estimated gold traded in the last 24 hours (listings that disappeared before expiring).' : 'Ranked by listed value until there is a day of hourly sales data.'}</p>`;
}
function pMov() {
  const f = pageFilter.mov || 'ALL', all = Object.values(metrics).filter(m => MT.inU(m) && (f === 'ALL' || MT.sector(m.id) === f));
  const t = (title, rows) => card(title, `<table class="t"><thead><tr><th>Item</th><th>Last</th><th>1D</th><th>7D</th><th>Listed</th><th>Supply</th></tr></thead><tbody>${rows.map(m => `<tr data-id="${m.id}"><td>${tkn(m.id)}</td><td>${mtx(m.cur)}</td><td>${pct(m.d1)}</td><td>${pctS(chgN(m.id, 7))}</td><td>${m.qty.toLocaleString()}</td><td>${pct(m.supply, true)}</td></tr>`).join('') || '<tr><td colspan="6" class="mut">None</td></tr>'}</tbody></table>`);
  return chips('mov', [['ALL', 'All'], ...MT.SECTORS.filter(s => s[0] !== 'MIDAS')], 'ALL') + `<div class="g2">${t('TOP GAINERS', [...all].filter(m => m.d1 > 0).sort((a, b) => b.d1 - a.d1).slice(0, 40))}${t('TOP LOSERS', [...all].filter(m => m.d1 < 0).sort((a, b) => a.d1 - b.d1).slice(0, 40))}</div>`;
}
function pFarm() {
  const sm = soldMap();
  return `<div class="g2 wide">${['HERB', 'ORE', 'LEATH', 'CLOTH', 'ELEM', 'FISH', 'DROPS'].filter(k => IX[k]).map(k => { const prof = SEC_SRC[k] && M.profs[SEC_SRC[k]];
    return card(`<span data-sec="${k}" style="cursor:pointer">${esc(secLabel(k).toUpperCase())}</span> ${box(IX[k].chg)}${prof ? ' <span class="up">&#10003; you have this profession</span>' : ''}`, `<table class="t"><thead><tr><th>Item</th><th>Last</th><th>1D</th><th>7D</th><th>Sold/d</th><th>Signal</th><th class="l">Where</th></tr></thead><tbody>${farmPicks(k, 10, sm).map(p => { const [sg, sc] = MT.signal(p.m);
      return `<tr data-id="${p.m.id}"><td>${tkn(p.m.id)}</td><td>${money(p.m.cur)}</td><td>${pct(p.m.d1)}</td><td>${pctS(chgN(p.m.id, 7))}</td><td>${pdTxt(p.pd)}</td><td class="${sc}">${sg}</td><td class="l mut wrap">${esc(CAT[p.m.id][2] || '')}</td></tr>`; }).join('') || '<tr><td colspan="7" class="mut">Not enough data yet</td></tr>'}</tbody></table>`); }).join('')}</div>
    <p class="hint">Ranked by price, trend, falling supply and how fast it sells (sold per day), so a pricey item nobody buys doesn't top the list. Sold/d is estimated from listings that disappear before expiring.</p>`;
}
// calendar days: weekly reset, your events, weekday buy/sell tendencies by sector
function ecoDays(n) {
  const DOWN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], out = [], t0 = new Date(); t0.setHours(0, 0, 0, 0);
  const dws = MT.SECTORS.filter(s => s[0] !== 'MIDAS').map(([k]) => [k, secDow(k)]).filter(x => x[1]);
  for (let i = 0; i < n; i++) {
    const dt = new Date(t0); dt.setDate(t0.getDate() + i); const dd = Math.round((dt - new Date(2020, 0, 1)) / 864e5), w = dt.getDay(), items = [];
    if (w === 2) items.push('<b class="warn">Weekly reset</b> (raid lockouts)');
    events.filter(v => v.d === dd).forEach(v => items.push(`<b class="gold">${esc(v.label)}</b>`));
    const sell = dws.filter(([, d]) => d[w] != null && d[w] >= .005).map(([k, d]) => `${k} +${(d[w] * 100).toFixed(1)}%`), buy = dws.filter(([, d]) => d[w] != null && d[w] <= -.005).map(([k, d]) => `${k} ${(d[w] * 100).toFixed(1)}%`);
    if (sell.length) items.push(`<span class="up">sell</span> ${sell.join(', ')}`); if (buy.length) items.push(`<span class="dn">buy</span> ${buy.join(', ')}`);
    out.push({ dt, today: i === 0, label: (i === 0 ? 'TODAY ' : '') + DOWN[w] + ' ' + dt.toLocaleDateString([], { month: 'short', day: 'numeric' }), items });
  }
  return out;
}
function pEco() {
  const DOWN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], w = new Date().getDay();
  const rows = MT.SECTORS.filter(s => s[0] !== 'MIDAS').map(([k, l]) => [k, l, secDow(k)]).filter(x => x[2]);
  const ser = IX.MIDAS ? IX.MIDAS.ser : [], at = d => { let v = null; ser.forEach(p => { if (p[0] <= d) v = p[1]; }); return v; };
  const past = events.map(v => { const a = at(v.d - 3), b = at(v.d + 3); return [v, a && b ? b / a - 1 : null]; }).sort((a, b) => b[0].d - a[0].d);
  return `<div class="g2">${card('NEXT 14 DAYS', `<table class="t"><thead><tr><th>Day</th><th class="l">What's on</th></tr></thead><tbody>${ecoDays(14).map(d => `<tr${d.today ? ' class="kf2"' : ''}><td>${d.label}</td><td class="l wrap">${d.items.join(' &middot; ') || '<span class="mut">-</span>'}</td></tr>`).join('')}</tbody></table>`)}
    ${card('WEEKDAY PATTERN BY SECTOR <span class="mut">&middot; price vs its weekly average</span>', rows.length ? `<table class="t"><thead><tr><th>Sector</th>${DOWN.map((d, i) => `<th${i === w ? ' class="on"' : ''}>${d}</th>`).join('')}</tr></thead><tbody>${rows.map(([k, l, d]) => { const mx = Math.max(...d.filter(v => v != null)), mn = Math.min(...d.filter(v => v != null));
      return `<tr data-sec="${k}"><td>${esc(l)}</td>${d.map(v => `<td class="${v == null ? 'mut' : v === mx ? 'up' : v === mn ? 'dn' : ''}">${v == null ? '-' : (v > 0 ? '+' : '') + (v * 100).toFixed(1) + '%'}</td>`).join('')}</tr>`; }).join('')}</tbody></table><p class="hint">Green = the priciest day (sell), red = the cheapest (buy). Built from hourly auto-tracking; it sharpens every week.</p>` : '<div class="hint">Needs a few days of hourly auto-tracking.</div>')}</div>
    ${card('YOUR EVENTS <span class="mut">&middot; add with EVENT Phase 3, or EVENT 2026-12-01 Reset</span>', `<table class="t"><thead><tr><th class="l">Date</th><th class="l">Event</th><th>Composite &plusmn;3 days</th></tr></thead><tbody>${past.map(([v, c]) => `<tr><td class="l">${MT.dayDate(v.d).toLocaleDateString()}</td><td class="l">${esc(v.label)}</td><td>${pctS(c)}</td></tr>`).join('') || '<tr><td colspan="3" class="mut">No events yet</td></tr>'}</tbody></table>`)}`;
}
function pMon() {
  const names = Object.keys(wls.lists), cur = pageFilter.mon && wls.lists[pageFilter.mon] ? pageFilter.mon : wls.active, ids = (wls.lists[cur] || []).filter(id => metrics[id]);
  return chips('mon', names.map(n => [n, esc(n)]), cur) + `<table class="t"><thead><tr><th>Item</th><th>Last</th><th>1D</th><th>7D</th><th>30D</th><th>Fair</th><th>vs fair</th><th>Listed</th><th>Sold/d</th><th>Low</th><th>High</th><th>Signal</th><th class="l">14 days</th></tr></thead><tbody>${ids.map(id => { const m = metrics[id], [sg, sc] = MT.signal(m);
    return `<tr data-id="${id}"><td>${tkn(id)}</td><td>${money(m.cur)}</td><td>${pct(m.d1)}</td><td>${pctS(chgN(id, 7))}</td><td>${pctS(chgN(id, 30))}</td><td>${mtx(m.fair)}</td><td>${pct(m.vsFair)}</td><td>${m.qty.toLocaleString()}</td><td>${pdTxt(perDayOf(id))}</td><td>${mtx(m.lo)}</td><td>${mtx(m.hi)}</td><td class="${sc}">${sg}</td><td class="l"><canvas data-isp="${id}" style="width:110px;height:20px"></canvas></td></tr>`; }).join('') || '<tr><td colspan="13" class="mut">This watchlist is empty. Right-click any row and choose "Add to ' + esc(cur) + '".</td></tr>'}</tbody></table>
    <p class="hint">Switch or create lists with <code>WL name</code> &lt;GO&gt;. Right-click any item anywhere to add it.</p>`;
}
function pHp() {
  const id = page.id, m = metrics[id], it = S.items[id]; if (!m || !it) return '<div class="hint">No price data for this item.</div>';
  ensureHist(id);
  const per = pageFilter.hp || '3M', days = { '1M': 31, '3M': 92, '1Y': 366, ALL: 1e9 }[per];
  const cs = it.candles.filter(c => c.d > S.last - days).slice().reverse();
  return `<div class="bar"><b>${tkn(id)}</b> ${money(m.cur)} ${pct(m.d1)}<span class="sep"></span>${['1M', '3M', '1Y', 'ALL'].map(p => `<button class="chip ${per === p ? 'on' : ''}" data-pf="${p}">${p}</button>`).join('')}<span class="mut">${cs.length} days &middot; daily OHLC of the cheapest listing, market value = average of the cheapest 15% of units</span></div>
    <table class="t"><thead><tr><th>Date</th><th>Open</th><th>High</th><th>Low</th><th>Close</th><th>Chg</th><th>Market value</th><th>Listed</th><th>Sold (est.)</th></tr></thead><tbody>${cs.map((c, i) => { const p = cs[i + 1];
    return `<tr><td>${MT.dayDate(c.d).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: '2-digit' })}</td><td>${mtx(c.o)}</td><td>${mtx(c.h)}</td><td>${mtx(c.l)}</td><td><b>${mtx(c.c)}</b></td><td>${p && p.c ? pct(c.c / p.c - 1) : '<span class="mut">-</span>'}</td><td>${c.mv ? mtx(c.mv) : '<span class="mut">-</span>'}</td><td>${c.q ? c.q.toLocaleString() : '-'}</td><td>${c.sold != null ? c.sold.toLocaleString() : '<span class="mut">-</span>'}</td></tr>`; }).join('')}</tbody></table>`;
}
function pSect() {
  const k = page.sec, sm = soldMap(), x = IX[k]; if (!x) return '<div class="hint">No data for this sector yet.</div>';
  const mem = secIds(k).map(id => metrics[id]).filter(Boolean).sort((a, b) => b.cur * b.qty - a.cur * a.qty);
  return `<div class="bar"><b class="tk" style="font-size:16px">${k}</b><span>${esc(secLabel(k))} index</span><b style="font-size:16px">${x.v.toFixed(2)}</b>${box(x.chg)}<span class="mut">5D ${pctS(ixChg(k, 5))} &middot; 1M ${pctS(ixChg(k, 29))} &middot; ${x.n} items</span></div>
    <div class="sectchart"><canvas data-bix="${k}"></canvas></div>
    <table class="t"><thead><tr><th>Item</th><th>Last</th><th>1D</th><th>7D</th><th>30D</th><th>Listed</th><th>Supply</th><th>Sold/d</th><th>Signal</th><th class="l">Where</th></tr></thead><tbody>${mem.map(m => { const [sg, sc] = MT.signal(m);
    return `<tr data-id="${m.id}"><td>${tkn(m.id)}</td><td>${money(m.cur)}</td><td>${pct(m.d1)}</td><td>${pctS(chgN(m.id, 7))}</td><td>${pctS(chgN(m.id, 30))}</td><td>${m.qty.toLocaleString()}</td><td>${pct(m.supply, true)}</td><td>${pdTxt(perDayOf(m.id, sm))}</td><td class="${sc}">${sg}</td><td class="l mut wrap">${esc((CAT[m.id] || [])[2] || '')}</td></tr>`; }).join('')}</tbody></table>`;
}
function mdLite(t) {   // release notes: headings, bullets, bold, code
  return esc(t || '').split(/\r?\n/).map(l => {
    l = l.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`(.+?)`/g, '<code>$1</code>').replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    if (/^#{1,4} /.test(l)) return `<h4 class="mdh">${l.replace(/^#+ /, '')}</h4>`;
    if (/^\s*[-*] /.test(l)) return `<div class="mdli">&bull; ${l.replace(/^\s*[-*] /, '')}</div>`;
    if (/^-{3,}$/.test(l.trim())) return '<hr>';
    return l.trim() ? `<p>${l}</p>` : '';
  }).join('');
}
function pUpd() {
  const v = MYVER(), u = updInfo; if (v) store.set('seenVer', v);
  const n = updNewer();
  return `<div class="g2">${card('VERSION', `<div class="ks"><span>Installed</span><b>${v ? 'v' + esc(v) : '<span class="mut">unknown</span>'}</b><span>Latest release</span><b>${u ? 'v' + esc(u.latest) + (u.published ? ' <span class="mut">(' + new Date(u.published).toLocaleDateString() + ')</span>' : '') : '<span class="mut">not checked yet</span>'}</b><span>Status</span><b>${n ? '<span class="warn">Update available</span>' : u ? '<span class="up">Up to date</span>' : '-'}</b><span>Last checked</span><b>${u && u.checked ? ago(u.checked) : '-'}</b></div>
    <div class="bar">${n && u.zip ? `<a class="btn" href="${esc(u.zip)}" target="_blank" rel="noopener">Download v${esc(u.latest)}</a>` : ''}${u && u.url ? `<a class="btn2" href="${esc(u.url)}" target="_blank" rel="noopener">Release page &#8599;</a>` : ''}<button class="btn2" data-upd="check">Check now</button></div>
    ${n ? '<p class="hint">To update: download the zip, unzip it, and double-click <b>Install.bat</b>. Your API key, history and settings are kept. This window reloads by itself when the new version is installed.</p>' : '<p class="hint">Checked against GitHub every hour. When a new version is pushed, an <b class="warn">&#9650; UPDATE</b> tag shows in the top bar, the tray icon pops a notice, and the daily brief says so.</p>'}`)}
    ${card(u ? `WHAT'S NEW IN v${esc(u.latest)}` : "WHAT'S NEW", u && u.notes ? `<div class="md">${mdLite(u.notes)}</div>` : '<div class="hint">Release notes appear here after the first update check.</div>')}</div>`;
}
function pFns() {
  const ex = { DES: 'RUNE DES', GP: 'RUNE GP', GIP: 'RUNE GIP', HP: 'RUNE HP', BOOK: 'RUNE BOOK', TKT: 'RUNE TKT', TS: 'RUNE TS', N: 'RUNE N', G: 'RUNE G', ALRT: 'RUNE ALRT' };
  const grp = ['Market', 'Item', 'Trading', 'Tools'];
  return `<div class="g2">${grp.map(g => card(g.toUpperCase() + (g === 'Item' ? ' <span class="mut">&middot; type the ticker first, e.g. RUNE GP</span>' : ''), `<table class="t"><tbody>${Object.entries(FN).filter(([, f]) => f[1] === g).map(([k, f]) => `<tr data-fnl="${k}"><td><b class="fcd">${k}</b></td><td class="l">${esc(f[0])}</td><td class="mut">${esc(ex[k] || k)} &lt;GO&gt;</td></tr>`).join('')}</tbody></table>`)).join('')}
    ${card('SECTOR KEYS <span class="mut">&middot; F2-F9</span>', `<table class="t"><tbody>${SECKEYS.map(([k, f]) => `<tr data-sec="${k}"><td><b class="skey">${k}</b></td><td class="l">${esc(secLabel(k))}</td><td class="mut">${f}</td></tr>`).join('')}</tbody></table>`)}</div>`;
}

// ---------------------------------------------------------------- updates: tell the user when a new version is pushed
const BOOT_VER = window.MT_VERSION || null;
const MYVER = () => window.MT_VERSION || ((window.MIDAS_STATUS || {}).lastRun || {}).version || null;
let updInfo = store.get('upd', null);
const vcmp = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0 ? 1 : -1; } return 0; };
const updNewer = () => !!(updInfo && updInfo.latest && MYVER() && vcmp(updInfo.latest, MYVER()) > 0);
const justUpdated = () => { const v = MYVER(), s = store.get('seenVer', null); if (v && !s) { store.set('seenVer', v); return false; } return !!(v && s && vcmp(v, s) > 0); };
async function checkUpdate(force) {
  const L = window.MIDAS_UPDATE;   // written by the tray app (no browser network needed)
  if (L && L.latest && (!updInfo || (L.checked || 0) > (updInfo.checked || 0))) { updInfo = L; store.set('upd', updInfo); }
  if (force || !updInfo || Date.now() / 1000 - (updInfo.checked || 0) > 3600) {
    try {
      const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { cache: 'no-store' }); if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json(), z = (j.assets || []).find(a => /\.zip$/i.test(a.name));
      updInfo = { latest: String(j.tag_name || '').replace(/^v/i, ''), url: j.html_url, zip: z ? z.browser_download_url : j.html_url, notes: j.body || '', published: j.published_at, checked: Math.floor(Date.now() / 1000) };
      store.set('upd', updInfo);
      if (force) flash(updNewer() ? 'Update available: v' + updInfo.latest : 'Up to date (v' + (MYVER() || '?') + ')');
    } catch (e) { if (force) flash('Could not reach GitHub to check for updates'); }
  }
  renderUpd(); if (view === 'page' && (page.k === 'upd' || page.k === 'brief')) { renderPage(); numberLines(); }
}
function renderUpd() {
  const p = $('#updpill'); if (!p) return;
  if (updNewer()) { p.style.display = ''; p.innerHTML = `&#9650; UPDATE v${esc(updInfo.latest)}`; p.title = `Version ${updInfo.latest} was released - click for what's new and the download`; }
  else if (justUpdated()) { p.style.display = ''; p.innerHTML = `&#10003; NEW v${esc(MYVER())}`; p.title = "You just updated - click to see what's new"; }
  else p.style.display = 'none';
  const v = $('#ver'); if (v) v.textContent = MYVER() ? 'v' + MYVER() : '';
}

// ---------------------------------------------------------------- charts workspace (2x2, linked to search)
function renderCharts() {
  const el = $('#charts');
  const fill = [sel, ...(wls.lists[wls.active] || []), ...Object.values(metrics).filter(MT.inU).sort((a, b) => b.qty * b.cur - a.qty * a.cur).map(m => m.id)].filter(id => metrics[id]);
  for (let i = 0; i < 4; i++) if (!slots[i] || !metrics[slots[i]]) slots[i] = fill.find(id => !slots.includes(id)) || fill[0];
  store.set('slots', slots);
  slots.forEach(id => id && ensureHist(id));
  el.innerHTML = slots.map((id, i) => { const m = metrics[id]; return `<div class="cslot ${i === activeSlot ? 'on' : ''}" data-slot="${i}"><div class="ch"><b>${esc(tickOf(id))}</b><span class="mut">${esc(nameOf(id))}</span><span>${money(m.cur)}</span>${pct(m.d1)}<span style="flex:1"></span>${['1D', '3D', '1W', '1M', '3M', 'All'].map(t => `<button class="tab ${slotTf[i] === t ? 'on' : ''}" data-stf="${i}:${t}">${t}</button>`).join('')}<button class="tab" data-open="${id}" title="Open in Trade">&#8599;</button></div><div class="cv"><canvas></canvas></div></div>`; }).join('');
  el.querySelectorAll('.cslot').forEach((d, i) => drawChartOn(d.querySelector('canvas'), slots[i], { tf: slotTf[i], ctype, ov: { ma7: true, fair: true } }));
}

// ---------------------------------------------------------------- estimated sales map, price flash, generic column sort
function soldMap() { const m = {}; (S.tape || []).forEach(t => { m[t.id] = (m[t.id] || 0) + t.units; }); return m; }
// gold actually traded in the last 24 h (estimated sales); falls back to listed value before there's sales data
function tradedMap() { const m = {}; (S.tape || []).forEach(t => { m[t.id] = (m[t.id] || 0) + t.value; }); return m; }
function activeRank(all) {
  const tv = tradedMap();
  if (Object.keys(tv).length >= 10) return { rows: [...all].filter(m => tv[m.id]).sort((a, b) => tv[b.id] - tv[a.id]), val: m => tv[m.id], label: 'MOST ACTIVE (GOLD TRADED 24H)' };
  return { rows: [...all].sort((a, b) => b.qty * b.cur - a.qty * a.cur), val: m => m.qty * m.cur, label: 'MOST ACTIVE (LISTED VALUE)' };
}
function applyFlash(root) {
  if (!Object.keys(changed).length) return;
  (root || document).querySelectorAll('[data-id]').forEach(r => { const c = changed[r.dataset.id]; if (c) { r.classList.remove('flu', 'fld'); void r.offsetWidth; r.classList.add(c > 0 ? 'flu' : 'fld'); } });
}
function cellVal(td) {
  if (td.dataset.v != null) return +td.dataset.v;
  let t = td.textContent.trim().replace(/,/g, '');
  if (t === '' || t === '-' || /^(n\/a|no price)$/i.test(t)) return null;          // blanks always sort last
  let m = t.match(/^([+-]?[\d.]+)%/); if (m) return +m[1];
  const neg = /^[-−]/.test(t); t = t.replace(/^[-+−]/, '');
  const re = /([\d.]+)(k?)\s*([gsc])\b/g; let v = 0, hit = false, x;
  while ((x = re.exec(t))) { hit = true; v += parseFloat(x[1]) * (x[2] ? 1000 : 1) * ({ g: 10000, s: 100, c: 1 }[x[3]]); }
  if (hit) return neg ? -v : v;
  m = t.match(/^[\d.]+(?=\s|$|x|d\b|h\b|m\b)/); if (m) return (neg ? -1 : 1) * parseFloat(m[0]);
  return td.textContent.trim().toLowerCase();
}
// Table sorting, like a trading terminal: click a header to sort (click again to flip),
// Shift+click more headers to add them as 2nd/3rd sort keys (e.g. ROI, then Cost).
// The sort is remembered per table and re-applied whenever the data refreshes.
let tsorts = store.get('tsorts', {});
const headLabel = h => h.textContent.replace(/\s*[▲▼]\d?$/, '').trim();
function tableKey(table) {
  const hs = [...table.tHead.rows[0].cells].map(headLabel);
  return (bottomTab || '') + '|' + hs.join('|');
}
function cmpCells(x, y) {
  if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
  const nx = typeof x === 'number', ny = typeof y === 'number';
  if (nx && ny) return x - y;
  if (nx !== ny) return nx ? -1 : 1;
  return String(x).localeCompare(String(y));
}
function sortTable(table) {
  if (!table.tHead || !table.tBodies[0]) return;
  const ths = [...table.tHead.rows[0].cells], keys = tsorts[tableKey(table)] || [];
  ths.forEach(h => { h.textContent = headLabel(h); h.classList.remove('on'); h.classList.add('s'); });
  const spec = keys.map(([label, dir]) => [ths.findIndex(h => headLabel(h) === label), dir]).filter(k => k[0] >= 0);
  spec.forEach(([i, dir], n) => { ths[i].classList.add('on'); ths[i].textContent += ' ' + (dir === 'desc' ? '▼' : '▲') + (spec.length > 1 ? n + 1 : ''); });
  if (!spec.length) return;
  const body = table.tBodies[0], rows = [...body.rows], data = rows.filter(r => r.cells.length >= ths.length), rest = rows.filter(r => r.cells.length < ths.length);
  const vals = new Map(data.map(r => [r, spec.map(([i]) => cellVal(r.cells[i]))]));
  data.sort((a, b) => {
    const va = vals.get(a), vb = vals.get(b);
    for (let k = 0; k < spec.length; k++) {
      const x = va[k], y = vb[k];
      if (x === null || y === null) { if (x !== y) return x === null ? 1 : -1; continue; }   // blanks last either way
      const c = cmpCells(x, y); if (c) return spec[k][1] === 'desc' ? -c : c;
    }
    return 0;
  });
  data.concat(rest).forEach(r => body.appendChild(r));
}
function applySorts(root) { (root || document).querySelectorAll('table.t').forEach(t => { if (t.tHead && t.tHead.rows.length) sortTable(t); }); }
document.addEventListener('click', e => {
  const th = e.target.closest('table.t thead th'); if (!th) return;
  const table = th.closest('table'), key = tableKey(table), label = headLabel(th);
  let keys = (tsorts[key] || []).slice(); const at = keys.findIndex(k => k[0] === label);
  const text = cellVal(table.tBodies[0] && table.tBodies[0].rows[0] && table.tBodies[0].rows[0].cells[th.cellIndex] || th);
  const first = typeof text === 'string' ? 'asc' : 'desc';           // numbers start high-to-low, names A-Z
  if (e.shiftKey) {
    if (at >= 0) keys[at] = [label, keys[at][1] === 'desc' ? 'asc' : 'desc']; else keys.push([label, first]);
  } else {
    keys = [[label, at === 0 ? (keys[0][1] === 'desc' ? 'asc' : 'desc') : first]];   // click the primary column again to flip it
  }
  tsorts[key] = keys.slice(0, 3); store.set('tsorts', tsorts);
  sortTable(table); numberLines();
  e.preventDefault();
});
document.addEventListener('mousedown', e => { if (e.shiftKey && e.target.closest('table.t thead th')) e.preventDefault(); });   // no text selection on Shift+click

// ---------------------------------------------------------------- table keyboard cursor + right-click menu
let navTable = null, navId = null;
const navOk = () => navTable && document.contains(navTable) && navTable.offsetParent && navTable.tBodies[0];
function setKf(tr, noScroll) {
  document.querySelectorAll('tr.kf').forEach(r => r.classList.remove('kf'));
  if (!tr) { navTable = null; navId = null; return; }
  tr.classList.add('kf'); navTable = tr.closest('table'); navId = +tr.dataset.id;
  if (!noScroll) tr.scrollIntoView({ block: 'nearest' });
}
function restoreKf(root) {   // tables re-render when data arrives: keep the cursor on the same item
  if (navId == null || !root || !navTable || document.contains(navTable)) return;
  const tr = root.querySelector(`table.t tbody tr[data-id="${navId}"]`); if (tr) { tr.classList.add('kf'); navTable = tr.closest('table'); }
}
function hideMenu() { const m = $('#cmenu'); if (m) m.classList.remove('show'); }
function openMenu(id, x, y) {
  const L = wls.lists[wls.active] || [], inWl = L.includes(id), craftable = (window.MIDAS_CRAFT || { rec: [] }).rec.some(r => r[0] === id);
  const it = [['open', 'Open in Trade', 'Enter'], ['chart', 'Chart in the active panel'], ['wl', (inWl ? 'Remove from ' : 'Add to ') + esc(wls.active)], ['alert', 'Set a price alert'],
    ...(craftable ? [['palert', 'Craft profit alert']] : []), ['ts', 'Time &amp; sales'], ['wh', 'Open on Wowhead &#8599;'], ...(S.umbral ? [['um', 'Open on Umbral Market &#8599;']] : []), ['copy', 'Copy name']];
  const m = $('#cmenu');
  m.innerHTML = `<div class="ch"><b>${esc(tickOf(id))}</b> ${esc(nameOf(id))}${metrics[id] ? ' &middot; ' + mtx(metrics[id].cur) : ''}</div>` + it.map(([k, l, kb]) => `<button data-cma="${k}" data-cid="${id}">${l}${kb ? `<kbd>${kb}</kbd>` : ''}</button>`).join('');
  m.classList.add('show'); menuAt = Date.now();
  const r = m.getBoundingClientRect(); m.style.left = Math.max(4, Math.min(x, innerWidth - r.width - 6)) + 'px'; m.style.top = Math.max(4, Math.min(y, innerHeight - r.height - 6)) + 'px';
}
function menuAct(k, id) {
  if (window.MTWS && window.MTWS.on() && window.MTWS.menu(k, id) === true) return;
  const have = !!metrics[id];
  if (k === 'open') { if (!have) { flash('No price data for ' + nameOf(id)); return; } sel = id; if (view !== 'trade') go('trade'); else select(id); }
  else if (k === 'chart') { if (!have) { flash('No price data for ' + nameOf(id)); return; } slots[activeSlot] = id; store.set('slots', slots); sel = id; go('charts'); }
  else if (k === 'wl') { const L = wls.lists[wls.active], i = L.indexOf(id); if (i >= 0) L.splice(i, 1); else L.push(id); saveWls(); renderWL(); flash((i >= 0 ? 'Removed from ' : 'Added to ') + wls.active); }
  else if (k === 'alert' || k === 'palert') { if (!have) { flash('No price data for ' + nameOf(id)); return; } sel = id; bottomTab = 'alert'; if (view !== 'trade') go('trade'); else { renderWL(); renderQuote(); renderBottom(); }
    setTimeout(() => { if (k === 'palert' && $('#pk')) { $('#pk').value = 'craft'; $('#pmin').focus(); } else if ($('#ap')) $('#ap').focus(); }, 30); }
  else if (k === 'ts') { tsOnlySel = true; sel = id; bt('ts'); }
  else if (k === 'wh') window.open('https://www.wowhead.com/classic/item=' + id, '_blank', 'noopener');
  else if (k === 'um') window.open('https://umbralmarket.com/forever/item/' + id, '_blank', 'noopener');
  else if (k === 'copy') { const n = nameOf(id); try { navigator.clipboard.writeText(n).then(() => flash('Copied: ' + n), () => flash('Copy failed')); } catch (e) { flash('Copy failed'); } }
}
document.addEventListener('contextmenu', e => {
  const el = e.target.closest('[data-id]'); if (!el || e.target.closest('input,textarea,select')) return;
  const id = +el.dataset.id; if (!id) return;
  e.preventDefault();
  const tr = el.closest('table.t tbody tr[data-id]'); if (tr) setKf(tr, true);
  openMenu(id, e.clientX, e.clientY);
});
let menuAt = 0; addEventListener('scroll', () => { if (Date.now() - menuAt > 250) hideMenu(); }, true); addEventListener('resize', hideMenu);   // ignore the scroll that brings the row into view

// ---------------------------------------------------------------- alerts
const PKIND = { flip: 'Flip', de: 'Disenchant', craft: 'Craft' };
function palertLabel(a) { return `${PKIND[a.kind]}${a.kind === 'craft' ? (a.id ? ' ' + tickOf(a.id) : ' (any recipe you know)') : ''} profit &ge; ${mtx(a.minP)}${a.minRoi ? ', ROI &ge; ' + Math.round(a.minRoi * 100) + '%' : ''}`; }
function profitHits() {
  if (!palerts.length || !S) return [];
  let F, D, C;
  return palerts.map((a, i) => {
    let h = [];
    if (a.kind === 'flip') { F = F || MT.flips(S, metrics, { minRoi: 0.05 }); h = F.filter(f => metrics[f.id] && metrics[f.id].avgQ >= 3).map(f => ({ id: f.id, profit: f.profit, roi: f.roi })); }
    else if (a.kind === 'de') { D = D || MT.disenchants(S, metrics, M.vendor); h = D.map(d => ({ id: d.id, profit: d.profit, roi: d.roi })); }
    else { C = C || MT.crafts(S, metrics, M.vendor); h = C.filter(c => !c.cd && (a.id ? c.id === a.id : c.known.length)).map(c => ({ id: c.id, profit: c.profit, roi: c.roi })); }
    h = h.filter(x => x.profit >= a.minP && x.roi >= (a.minRoi || 0)).sort((x, y) => y.profit - x.profit);
    return { a, i, hits: h };
  });
}
function undercutAuctions() {
  return (S && S.myAuctions || []).map(a => { const b = bookOf(a.id).filter(l => l[0] < a.price); return b.length ? Object.assign({ best: b[0][0] }, a) : null; }).filter(Boolean);
}
function checkAlerts() {
  const hits = alerts.filter(a => { const m = metrics[a.id]; return m && (a.op === 'below' ? m.cur <= a.price : m.cur >= a.price); });
  const ph = profitHits().filter(x => x.hits.length), uc = undercutAuctions();
  const bn = $('#banner');
  if (!hits.length && !ph.length && !uc.length) { bn.style.display = 'none'; return; }
  bn.style.display = 'block';
  bn.innerHTML = '&#128276; ' + [
    ...hits.map(a => `<b data-id="${a.id}" style="cursor:pointer">${esc(tickOf(a.id))}</b> ${a.op} ${mtx(a.price)} (now ${mtx(metrics[a.id].cur)})`),
    ...ph.map(x => `<b data-id="${x.hits[0].id}" style="cursor:pointer">${PKIND[x.a.kind]}: ${esc(tickOf(x.hits[0].id))} +${mtx(x.hits[0].profit)}</b> <span class="mut">(${Math.round(x.hits[0].roi * 100)}%)</span>${x.hits.length > 1 ? ` <span class="mut">+${x.hits.length - 1} more</span>` : ''}`),
    ...(uc.length ? [`<b data-bt="pos" style="cursor:pointer">${uc.length} of your auctions undercut</b>`] : []),
  ].join(' &nbsp;&middot;&nbsp; ');
  const keys = [...hits.map(a => 'p' + a.id + a.op + a.price), ...ph.map(x => 'x' + x.i + ':' + x.hits[0].id)];
  const fresh = keys.filter(k => !fired[k]); keys.forEach(k => fired[k] = 1);
  if (window.MTWS && fresh.length) window.MTWS.alertHits(fresh, [...hits.map(a => ({ k: 'p' + a.id + a.op + a.price, id: a.id, txt: tickOf(a.id) + ' ' + a.op + ' ' + mtx(a.price) + ' (now ' + mtx(metrics[a.id].cur) + ')' })), ...ph.map(x => ({ k: 'x' + x.i + ':' + x.hits[0].id, id: x.hits[0].id, txt: PKIND[x.a.kind] + ': ' + tickOf(x.hits[0].id) + ' +' + mtx(x.hits[0].profit) }))]);
  if (fresh.length) beep();
  if (fresh.length && 'Notification' in window) {
    try {
      const send = () => new Notification('Midas Terminal', { body: bn.textContent.replace(/^\W+/, '').slice(0, 240) });
      if (Notification.permission === 'granted') send(); else if (Notification.permission !== 'denied') Notification.requestPermission().then(p => { if (p === 'granted') send(); });
    } catch (e) { /* not available here */ }
  }
}

function beep() {   // short two-tone chime when a new alert fires
  try { const ac = new (window.AudioContext || window.webkitAudioContext)(); [880, 1320].forEach((f, i) => { const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = f; g.gain.setValueAtTime(.06, ac.currentTime + i * .14); g.gain.exponentialRampToValueAtTime(.0001, ac.currentTime + i * .14 + .22); o.connect(g).connect(ac.destination); o.start(ac.currentTime + i * .14); o.stop(ac.currentTime + i * .14 + .25); }); } catch (e) { }
}

// ---------------------------------------------------------------- search
let qi = -1;
function search(q) {
  const box2 = $('#qres'); q = q.trim().toLowerCase(); qi = -1;
  if (!q) { box2.style.display = 'none'; return; }
  const fnRow = (code, d, id) => `<div class="fnr" data-fnx="${code}"${id != null ? ` data-fid="${id}"` : ''}><span class="fcd">${code}</span><span>${esc(d)}</span><span class="mut">${id != null ? esc(tickOf(id)) + ' ' : ''}&lt;GO&gt;</span><span></span></div>`;
  if (/^\d{1,3}$/.test(q)) { const e = LINES[+q - 1]; box2.innerHTML = e ? `<div class="mut" style="display:block">Line ${+q} &lt;GO&gt;: ${esc((e.innerText || '').replace(/\s+/g, ' ').slice(0, 70))}</div>` : `<div class="mut" style="display:block">No line ${+q} on this screen</div>`; box2.style.display = 'block'; return; }
  const sp = q.match(/^(.+?)\s+(\S*)$/), tid = sp ? findItem(sp[1]) : null;
  if (tid) {   // "rune g" -> item functions for RUNE
    const P = sp[2].toUpperCase(), F = Object.entries(FN).filter(([k, f]) => (f[2] || ['TS', 'N', 'ALRT', 'G'].includes(k)) && k.startsWith(P));
    if (F.length) { box2.innerHTML = F.map(([k, f]) => fnRow(k, f[0], tid)).join(''); box2.style.display = 'block'; return; }
  }
  const U = q.toUpperCase(), fh = [...MT.SECTORS.filter(s => s[0].startsWith(U)).map(s => [s[0], secLabel(s[0]) + ' sector']), ...Object.entries(FN).filter(([k, f]) => k.startsWith(U) || (q.length >= 3 && f[0].toLowerCase().includes(q))).map(([k, f]) => [k, f[0]])].slice(0, 6);
  const hits = Object.values(metrics).map(m => { const t = tickOf(m.id).toLowerCase(), n = nameOf(m.id).toLowerCase(); const s = t === q ? 3 : t.startsWith(q) ? 2 : n.includes(q) ? 1 : 0; return [s, m]; })
    .filter(x => x[0]).sort((a, b) => b[0] - a[0] || b[1].cur * b[1].qty - a[1].cur * a[1].qty).slice(0, 14).map(x => x[1]);
  box2.innerHTML = fh.map(([k, d]) => fnRow(k, d)).join('') + hits.map(m => `<div data-id="${m.id}"><span class="tk">${esc(tickOf(m.id))}</span><span>${esc(nameOf(m.id))}</span><span>${mtx(m.cur)}</span>${box(m.d1)}</div>`).join('') || '<div class="mut">No match</div>';
  box2.style.display = 'block';
}
function findItem(q) {
  q = q.trim().toLowerCase(); if (!q) return null;
  const all = Object.values(metrics);
  return (all.find(m => tickOf(m.id).toLowerCase() === q) || all.find(m => nameOf(m.id).toLowerCase() === q) || all.find(m => nameOf(m.id).toLowerCase().includes(q)) || {}).id;
}

// ---------------------------------------------------------------- events
function select(id) { id = +id; if (!metrics[id]) return; $('#qres').style.display = 'none'; if (window.MTWS) window.MTWS.classicSel(id);
  if (view === 'charts') { sel = id; slots[activeSlot] = id; store.set('slots', slots); renderCharts(); return; }
  if (view !== 'trade' || full) { openItem(id, 'DES'); return; }
  sel = id; renderWL(); renderQuote(); renderFhead(); if (['alert'].includes(bottomTab)) renderBottom(); }
document.addEventListener('click', e => {
  const t = e.target.closest('[data-fnx],[data-fn],[data-sec],[data-fnl],[data-full],[data-pf],[data-upd],[data-cmd],[data-slot],[data-stf],[data-open],[data-wlact],[data-pre],[data-cm],[data-cp],[data-view],[data-rt],[data-star],[data-id],[data-src],[data-fs],[data-tf],[data-ct],[data-ov],[data-lt],[data-bt],[data-sort],[data-act],[data-delalert],[data-delpalert],[data-delevent],[data-rsd],[data-rp],[data-cma],[data-delimp]');
  if (!e.target.closest('#univw')) $('#univ').classList.remove('show');
  if (!e.target.closest('#cmenu')) hideMenu();
  const ktr = e.target.closest('table.t tbody tr[data-id]'); if (ktr) setKf(ktr, true); else if (e.target.closest('#wl')) setKf(null);   // watchlist clicks give the arrows back to the watchlist
  if (e.target.id === 'help') { $('#help').classList.remove('show'); return; }
  if (!t) { if (!e.target.closest('#sw')) $('#qres').style.display = 'none'; return; }
  const ds = t.dataset;
  if (ds.cma) { menuAct(ds.cma, +ds.cid); hideMenu(); return; }
  if (ds.delimp) { removeImport(ds.delimp); return; }
  if (ds.fnx) { $('#q').value = ''; $('#qres').style.display = 'none'; runFn(ds.fnx, ds.fid ? +ds.fid : undefined); return; }
  if (ds.fn) { runFn(ds.fn, ds.fid != null ? +ds.fid : undefined); return; }
  if (ds.sec && !ds.id) { runFn(ds.sec); return; }
  if (ds.fnl) { runFn(ds.fnl); return; }
  if (ds.full != null) { pushHist(); full = !full; renderAll(); return; }
  if (ds.pf != null) { pageFilter[page.k] = ds.pf; renderPage(); numberLines(); return; }
  if (ds.upd === 'check') { checkUpdate(true); return; }
  if (ds.act === 'back') { back(); return; }
  if (ds.act === 'export') { exportCsv(); return; }
  if (ds.cmd) { runCommand(ds.cmd); return; }
  if (ds.stf) { const [i, v] = ds.stf.split(':'); slotTf[+i] = v; activeSlot = +i; store.set('slotTf', slotTf); renderCharts(); return; }
  if (ds.open) { openItem(+ds.open, 'GP'); return; }
  if (ds.slot != null && !ds.id) { activeSlot = +ds.slot; document.querySelectorAll('.cslot').forEach((c, i) => c.classList.toggle('on', i === activeSlot)); sel = slots[activeSlot]; return; }
  if (ds.wlact === 'new') { const n = prompt0('New watchlist name'); return; }
  if (ds.wlact === 'del') { if (wls.active === 'Midas watch') return; if (Object.keys(wls.lists).length < 2) { flash('Keep at least one watchlist'); return; } delete wls.lists[wls.active]; wls.active = Object.keys(wls.lists)[0]; saveWls(); renderWL(); return; }
  if (ds.pre) { preset = ds.pre; store.set('preset', preset); renderBottom(); return; }
  if (ds.rt) { rtab = ds.rt; store.set('rtab', rtab); renderRight(); return; }
  if (ds.id && ds.go) { openItem(+ds.id, 'DES'); return; }
  if (ds.star) { const id = +ds.star, L = wls.lists[wls.active], k = L.indexOf(id); if (k >= 0) L.splice(k, 1); else L.push(id); saveWls(); renderWL(); if (view === 'trade') renderQuote(); flash((k >= 0 ? 'Removed from ' : 'Added to ') + wls.active); return; }
  if (ds.src) { srcOn[ds.src] = !srcOn[ds.src]; store.set('src', srcOn); renderBottom(); return; }
  if (ds.fs) { farmSort = ds.fs; store.set('farmSort', farmSort); renderBottom(); return; }
  if (ds.tf) { tf = ds.tf; store.set('tf', tf); renderQuote(); return; }
  if (ds.ct) { ctype = ds.ct; store.set('ctype', ctype); renderQuote(); return; }
  if (ds.ov) { ov[ds.ov] = !ov[ds.ov]; store.set('ov', ov); renderQuote(); return; }
  if (ds.lt) { leftTab = ds.lt; document.querySelectorAll('[data-lt]').forEach(b => b.classList.toggle('on', b === t)); renderWL(); return; }
  if (ds.bt) { bottomTab = ds.bt; if (view !== 'trade') fullTab(ds.bt); else renderBottom(); return; }
  if (ds.sort) { const [tab, key] = ds.sort.split(':'); sorts[tab] = key; store.set('sorts', sorts); renderBottom(); return; }
  if (ds.delalert != null) { alerts.splice(+ds.delalert, 1); store.set('alerts', alerts); checkAlerts(); renderBottom(); renderQuote(); return; }
  if (ds.act === 'alert') { bottomTab = 'alert'; renderBottom(); $('#ap') && $('#ap').focus(); return; }
  if (ds.act === 'addalert') { const p = toCopper($('#ap').value); if (p > 0) { alerts.push({ id: sel, op: $('#aop').value, price: p }); store.set('alerts', alerts); checkAlerts(); renderBottom(); renderQuote(); flash('Alert added'); } return; }
  if (ds.act === 'nocmp') { cmpId = null; renderQuote(); return; }
  if (ds.cm) { craftMode = ds.cm; store.set('craftMode', craftMode); renderBottom(); return; }
  if (ds.act === 'addpalert') { const k = $('#pk').value, minP = toCopper($('#pmin').value), roi = (+$('#proi').value || 0) / 100;
    if (!(minP > 0)) { flash('Enter a minimum profit'); return; }
    palerts.push({ kind: k === 'craftany' ? 'craft' : k, id: k === 'craft' ? sel : null, minP, minRoi: roi }); store.set('palerts', palerts); checkAlerts(); renderBottom(); flash('Profit alert added'); return; }
  if (ds.delpalert != null) { palerts.splice(+ds.delpalert, 1); store.set('palerts', palerts); checkAlerts(); renderBottom(); return; }
  if (ds.act === 'addevent') { const dv = $('#evd').value, lb = $('#evl').value.trim(); if (!dv || !lb) { flash('Pick a date and type a label'); return; }
    const [y, mo, da] = dv.split('-').map(Number); events.push({ d: Math.round((new Date(y, mo - 1, da) - new Date(2020, 0, 1)) / 864e5), label: lb }); store.set('events', events); renderBottom(); if (view === 'trade') renderQuote(); flash('Event added'); return; }
  if (ds.delevent != null) { events.splice(+ds.delevent, 1); store.set('events', events); renderBottom(); if (view === 'trade') renderQuote(); return; }
  if (ds.rsd) { store.set('restockDays', +ds.rsd); renderBottom(); return; }
  if (ds.rp) { store.set('repPeriod', ds.rp); renderBottom(); return; }
  if (ds.cp) { craftProfs[ds.cp] = !craftProfs[ds.cp]; store.set('craftProfs', craftProfs); renderBottom(); return; }
  if (ds.act === 'copylog') { const txt = mask(allErrors().map(e => `${new Date(e.ts * 1000).toLocaleString()} [${e.src}] ${e.msg}${e.hint ? ' | ' + e.hint : ''}`).join('\n')) || 'No errors'; try { navigator.clipboard.writeText(txt).then(() => flash('Log copied'), () => flash('Copy failed')); } catch (e) { flash('Copy failed'); } return; }
  if (ds.act === 'clearjs') { try { localStorage.removeItem('mt.jserr'); } catch (e) {} renderErrPill(); renderBottom(); return; }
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
  if (id === 'cmin') { store.set('craftMin', +e.target.value || 0); renderBottom(); const n = document.getElementById(id); n.focus(); }
  if (id === 'fr' || id === 'fp') { store.set('flipRoi', (+$('#fr').value || 0) / 100); store.set('flipMin', +$('#fp').value || 0); renderBottom(); const n = document.getElementById(id); n.focus(); }
});
document.addEventListener('change', e => { if (e.target.id === 'tc') calcTicket(); if (e.target.id === 'cknown') { craftKnown = e.target.checked; store.set('craftKnown', craftKnown); renderBottom(); } });
document.addEventListener('keydown', e => {
  const q = $('#q'), inField = ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName);
  if (e.key === 'F1') { e.preventDefault(); showHelp(); return; }
  const sk = SECKEYS.find(x => x[1] === e.key); if (sk) { e.preventDefault(); runFn(sk[0]); return; }
  if (e.key === 'Escape') { $('#help').classList.remove('show'); $('#univ').classList.remove('show'); if (document.activeElement && document.activeElement.closest('#univ')) document.activeElement.blur(); }
  if (e.key === '/' && !inField) { e.preventDefault(); q.focus(); q.select(); return; }
  if (e.key === '?' && !inField) { showHelp(); return; }
  if (e.key === 'Backspace' && !inField) { e.preventDefault(); back(); return; }
  // Bloomberg style: just start typing anywhere - letters and numbers go into the command line
  if (!inField && e.key.length === 1 && /[A-Za-z0-9]/.test(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey && !$('#cmenu').classList.contains('show')) { $('#help').classList.remove('show'); q.focus(); return; }
  if (document.activeElement === q) {
    const items = [...document.querySelectorAll('#qres div[data-id], #qres div[data-fnx]')];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); qi = Math.max(0, Math.min(items.length - 1, qi + (e.key === 'ArrowDown' ? 1 : -1))); items.forEach((d, i) => d.classList.toggle('on', i === qi)); }
    if (e.key === 'Enter') {
      const v = q.value; q.value = ''; q.blur(); $('#qres').style.display = 'none';
      const it = qi >= 0 && items[qi];
      if (it && it.dataset.fnx) runFn(it.dataset.fnx, it.dataset.fid ? +it.dataset.fid : undefined); else if (it) runFn('DES', +it.dataset.id); else runCommand(v);
    }
    if (e.key === 'Escape') { $('#qres').style.display = 'none'; if (q.value) q.value = ''; else q.blur(); }
    return;
  }
  if (e.target.id === 'cmp' && e.key === 'Enter') { const id = findItem(e.target.value); if (id) { cmpId = +id; renderQuote(); } else flash('No match for ' + e.target.value); return; }
  if (document.activeElement.tagName === 'INPUT') return;
  if ($('#cmenu').classList.contains('show')) {   // context menu open: arrows pick, Enter runs, Esc closes
    const bs = [...document.querySelectorAll('#cmenu button')], i = bs.findIndex(b => b.classList.contains('on'));
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const j = (i + (e.key === 'ArrowDown' ? 1 : -1) + bs.length) % bs.length; bs.forEach((b, k) => b.classList.toggle('on', k === j)); return; }
    if (e.key === 'Enter' && i >= 0) { e.preventDefault(); bs[i].click(); return; }
    if (e.key === 'Escape') { hideMenu(); return; }
  }
  if (navOk() && ['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End', 'Enter', 'Escape'].includes(e.key)) {
    const rows = [...navTable.tBodies[0].rows].filter(r => r.dataset.id && r.offsetParent), i = rows.findIndex(r => r.classList.contains('kf'));
    if (e.key === 'Escape') { setKf(null); return; }
    if (e.key === 'Enter') { e.preventDefault(); if (navId != null) select(navId); return; }
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10, Home: -1e9, End: 1e9 }[e.key];
    const j = Math.max(0, Math.min(rows.length - 1, (i < 0 ? 0 : i + step))); e.preventDefault();
    if (rows[j]) { setKf(rows[j]); if (view === 'trade' && !full && metrics[navId]) { sel = navId; renderWL(); renderQuote(); } }
    return;
  }
  if ((e.key === 'PageDown' || e.key === 'PageUp') && !e.ctrlKey) {   // page forward / back through the screen
    const r = view === 'trade' && !full ? $('#bbody') : view === 'trade' ? $('#bbody') : view === 'page' ? $('#page') : view === 'markets' ? $('#markets') : null;
    if (r) { e.preventDefault(); r.scrollBy({ top: (e.key === 'PageDown' ? 1 : -1) * r.clientHeight * 0.9 }); }
    return;
  }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    const ids = [...document.querySelectorAll('#wl .wr')].map(r => +r.dataset.id); const i = ids.indexOf(sel);
    const n = ids[Math.max(0, Math.min(ids.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]; if (n) { e.preventDefault(); select(n); }
  }
});
renderFkeys();
$('#scope').addEventListener('change', e => selectScope(e.target.value));
$('#univbtn').addEventListener('click', e => { e.stopPropagation(); toggleUniv(); });
document.addEventListener('change', e => {
  if (e.target.id === 'wlsel') { wls.active = e.target.value; if (wls.active !== 'Midas watch') saveWls(); else store.set('wls', wls); renderWL(); }
  if (e.target.id === 'tssel') { tsOnlySel = e.target.checked; renderBottom(); }
});
document.addEventListener('input', e => {
  if (['u_p', 'u_q', 'u_d'].includes(e.target.id)) {
    MT.universe.minPrice = +$('#u_p').value || 0; MT.universe.minListed = +$('#u_q').value || 0; MT.universe.minDays = Math.max(1, +$('#u_d').value || 1);
    store.set('univ', MT.universe); univCount(); newsCache = null; if (view === 'markets' || view === 'page') renderAll(); else if (view === 'trade') { if (!full) renderWL(); renderBottom(); }
  }
});
// new watchlist: inline name box (browser prompt() is blocked in some app windows)
function prompt0(label) {
  const bar = $('#wl .wlbar'); if (!bar) return;
  bar.innerHTML = `<input id="wlnew" placeholder="${esc(label)}" style="flex:1"><button class="btn2" id="wlok">Add</button>`;
  const inp = $('#wlnew'); inp.focus();
  const done = () => { const n = inp.value.trim(); if (n && n !== 'Midas watch') { if (!wls.lists[n]) wls.lists[n] = []; wls.active = n; saveWls(); } renderWL(); };
  $('#wlok').onclick = done; inp.onkeydown = ev => { if (ev.key === 'Enter') done(); if (ev.key === 'Escape') renderWL(); };
}
setInterval(() => { if (S) renderFeed(); }, 30000);
$('#chart').addEventListener('mousemove', chartMove);
$('#chart').addEventListener('mouseleave', () => drawChart());
$('#loadbtn').addEventListener('click', () => $('#file').click());
$('#gobtn').addEventListener('click', () => { const q = $('#q'), v = q.value; q.value = ''; $('#qres').style.display = 'none'; if (v.trim()) runCommand(v); else q.focus(); });
$('#file').addEventListener('change', e => readFiles(e.target.files));
window.addEventListener('dragover', e => { e.preventDefault(); document.body.classList.add('drag'); });
window.addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('drag'); });
window.addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('drag'); readFiles(e.dataTransfer.files); });
let rt; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (S) renderAll(); }, 150); });
function flash(t) { const f = $('#flash'); f.textContent = t; f.classList.add('show'); setTimeout(() => f.classList.remove('show'), 2500); }

// ---------------------------------------------------------------- loading
let files = {};
// a file's bytes as a string of char codes 0-255: Auctionator's price data is binary inside the .lua file,
// so it can't go through a UTF-8 (or "latin1" = windows-1252) text decoder
async function fileBytes(f) {
  const b = new Uint8Array(await f.arrayBuffer()); let s = '';
  for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768));
  return s;
}
// ---------------------------------------------------------------- imported market data
// Load file / drag and drop = import someone's MARKET history (Midas.lua or Auctionator.lua). Only prices are
// kept - never their characters, gold or trades - and it is saved in this browser (IndexedDB) so it is merged
// in every time the terminal opens, until removed on the Logs tab. Your own data always wins.
const IDB = { db: null,
  open() { return this.db || (this.db = new Promise((ok, no) => { const r = indexedDB.open('midas-terminal', 1); r.onupgradeneeded = () => r.result.createObjectStore('imports', { keyPath: 'key' }); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); })); },
  async tx(mode, fn) { const db = await this.open(); return new Promise((ok, no) => { const t = db.transaction('imports', mode), st = t.objectStore('imports'); const r = fn(st); t.oncomplete = () => ok(r && r.result); t.onerror = () => no(t.error); }); },
  all() { return this.tx('readonly', st => st.getAll()); }, put(v) { return this.tx('readwrite', st => st.put(v)); }, del(k) { return this.tx('readwrite', st => st.delete(k)); },
};
let imports = [];
async function loadImports() { try { imports = (await IDB.all()) || []; } catch (e) { imports = []; if (window.MT_logError) window.MT_logError('Reading imported data: ' + e.message); } files.imports = imports; }
async function readFiles(list) {
  const done = [];
  for (const f of list) {
    try {
      const raw = await fileBytes(f);
      let imp = null;
      if (/AUCTIONATOR_PRICE_DATABASE\s*=/.test(raw)) imp = { kind: 'atr', atr: MT.parseAuctionator(raw) };
      else {
        const txt = new TextDecoder('utf-8').decode(Uint8Array.from(raw, c => c.charCodeAt(0)));
        if (/MidasDB\s*=/.test(txt) && !/MidasFarmDB\s*=/.test(txt)) imp = MT.marketOnly(MT.parseLua(txt).MidasDB || {});
        else if (/MidasFarmDB\s*=/.test(txt)) { flash('MidasFarm.lua holds characters and recipes, not market data - nothing to import'); continue; }
      }
      if (!imp) { flash(f.name + ' is not Midas.lua or Auctionator.lua'); continue; }
      const info = MT.importInfo(imp);
      if (!info.items) { flash(f.name + ' has no market history in it'); continue; }
      Object.assign(imp, { key: imp.kind + ':' + f.name + ':' + info.from + '-' + info.to, file: f.name, added: Date.now(), info });
      imports = imports.filter(x => x.key !== imp.key); imports.push(imp);
      try { await IDB.put(imp); } catch (e) { flash('Could not save the import: ' + e.message); }
      done.push(`${f.name}: ${info.items.toLocaleString()} items, ${MT.dayDate(info.from).toLocaleDateString([], { month: 'short', day: 'numeric' })} - ${MT.dayDate(info.to).toLocaleDateString([], { month: 'short', day: 'numeric' })}`);
    } catch (e) { flash('Could not read ' + f.name + ': ' + e.message); }
  }
  if (!done.length) return;
  files.imports = imports; rebuild();
  flash('Imported market history (no characters): ' + done.join('; '));
}
async function removeImport(key) { imports = imports.filter(x => x.key !== key); files.imports = imports; try { await IDB.del(key); } catch (e) { } rebuild(); renderBottom(); flash('Import removed'); }
function rebuild() {
  const keep = sel;
  prevCur = {}; Object.values(metrics).forEach(m => { prevCur[m.id] = m.cur; });
  if (files.midas || files.atr || (files.imports && files.imports.length) || window.MIDAS_API) setModel(MT.buildModel(files, window.MIDAS_API || null));
  else if (window.MIDAS_MODEL) setModel(window.MIDAS_MODEL);
  if (keep && metrics[keep]) select(keep);
  changed = {}; Object.values(metrics).forEach(m => { const p = prevCur[m.id]; if (p && p !== m.cur) changed[m.id] = m.cur > p ? 1 : -1; });
  applyFlash(); setTimeout(() => { changed = {}; }, 3000);
}
// Parse into a candidate first and only swap it in once it is whole: a refresh that fails
// (half-written file, WoW folder gone) must never replace good data with bad or empty data.
function loadRaw() {
  const R = window.MIDAS_RAW;
  if (!R || (!R.midas && !R.auctionator)) {   // the tray app found no WoW scan files this time
    if (R && (files.midas || files.atr) && window.MT_logError) window.MT_logError('The new data file held no scans. Keeping the data already loaded.');
    return false;
  }
  const next = { midas: files.midas, farm: files.farm, atr: files.atr };
  try {
    if (R.midas) next.midas = MT.parseLua(R.midas).MidasDB;
    if (R.farm) next.farm = MT.parseLua(R.farm).MidasFarmDB;
  } catch (e) {
    if (window.MT_logError) window.MT_logError('Could not read the new scan data (' + e.message + '). Keeping the data already loaded; it will try again on the next refresh.');
    return false;
  }
  if (R.auctionator) { try { next.atr = MT.parseAuctionator(R.auctionator); } catch (e) { if (window.MT_logError) window.MT_logError('Reading Auctionator data: ' + e.message); } }
  if (!next.midas && !next.atr) {
    if (files.midas || files.atr) { if (window.MT_logError) window.MT_logError('The new data file held no scans. Keeping the data already loaded.'); return false; }
    return false;
  }
  files.midas = next.midas; files.farm = next.farm; files.atr = next.atr;
  return true;
}
try {
  loadRaw();
  if (files.midas || files.atr || window.MIDAS_API) setModel(MT.buildModel(files, window.MIDAS_API || null));
  else if (window.MIDAS_MODEL) { // web snapshot: model was built ahead of time
    const W = window.MIDAS_MODEL; setModel(MT.buildModel(W.files || {}, W.api || null));
  } else $('#empty').style.display = 'flex';
} catch (err) { console.error(err); if (window.MT_logError) window.MT_logError('Loading data: ' + err.message); $('#empty').style.display = 'flex'; $('#empty-msg').textContent = 'Could not read the data: ' + err.message; }
// saved imports (market history from friends' files) load in the background, then merge in
loadImports().then(() => { if (imports.length) { $('#empty').style.display = 'none'; rebuild(); } });

// desktop mode: the launcher refreshes data.js on every WoW save and the collector writes api_data.js hourly
if (location.protocol === 'file:') {
  const reload = (src, key, after) => {
    const prev = JSON.stringify((window[key] || {}).loadedAt || (window[key] || {}).updated || '');
    const s = document.createElement('script'); s.src = src + '?t=' + Date.now();
    s.onload = () => {
      s.remove(); const now = JSON.stringify((window[key] || {}).loadedAt || (window[key] || {}).updated || '');
      if (now === prev) return;                      // same file, nothing to do
      try { if (after() === false) return; } catch (e) { if (window.MT_logError) window.MT_logError('New data from ' + src + ' could not be read (' + e.message + '). Keeping what is already loaded.'); return; }
      try { rebuild(); flash('New market data loaded'); } catch (e) { if (window.MT_logError) window.MT_logError('Redrawing after new data failed: ' + e.message); }
    };
    s.onerror = () => s.remove(); document.body.appendChild(s);
  };
  // a refresh only counts if the new auto-tracking file actually holds items
  const apiOk = () => { const A = window.MIDAS_API; const n = o => o && Object.keys(o).length;
    return !!(A && A.snapshotAt && (n(A.candles) || n(A.hourly)));   // keys the collector really writes
  };
  setInterval(() => { reload('data.js', 'MIDAS_RAW', loadRaw); reload('api_data.js', 'MIDAS_API', apiOk); }, 30000);
  const poll = (src, after) => { const s3 = document.createElement('script'); s3.src = src + '?t=' + Date.now(); s3.onload = () => { s3.remove(); after(); }; s3.onerror = () => s3.remove(); document.body.appendChild(s3); };
  poll('update.js', () => checkUpdate(false));
  setInterval(() => {
    poll('update.js', () => checkUpdate(false));
    // a new version was installed while this window was open: reload into it
    poll('version.js', () => { if (BOOT_VER && window.MT_VERSION && window.MT_VERSION !== BOOT_VER) { flash('Midas Terminal updated to v' + window.MT_VERSION + ' - reloading'); setTimeout(() => location.reload(), 1500); } });
  }, 60000);
  setInterval(() => { const s2 = document.createElement('script'); s2.src = 'status.js?t=' + Date.now(); s2.onload = () => { s2.remove(); renderErrPill(); if (bottomTab === 'logs' && view === 'trade') renderBottom(); if (view === 'page' && page.k === 'upd') renderPage(); }; s2.onerror = () => s2.remove(); document.body.appendChild(s2); }, 60000);
}
setTimeout(() => checkUpdate(false), 1500); setInterval(() => checkUpdate(false), 3600 * 1000);
window.MTUI = { select, rebuild };
// read-only view of the terminal's state for the workstation (ws.js); the classic screen does not depend on it
window.MTX = {
  get S() { return S; }, get M() { return M; }, get metrics() { return metrics; }, get IX() { return IX; }, get sel() { return sel; }, get view() { return view; }, get full() { return full; },
  get alerts() { return alerts; }, get palerts() { return palerts; }, get wls() { return wls; }, get imports() { return imports; }, get tf() { return tf; }, get ctype() { return ctype; }, get ov() { return ov; }, get LINES() { return LINES; },
  setSel(id) { if (metrics[id]) sel = +id; }, loadRaw, store, esc, money, mtx, pct, nameOf, tickOf, srcOf, findItem, runFn, runCommand, FN, ALIAS, fnCode, curFn, drawChartOn, ensureHist, bookOf, newsItems,
  allErrors, palertLabel, flash, renderAll, openMenu, hideMenu, openLine, numberLines, select, showHelp, rcOf, perDayOf,
};
window.MT_DEBUG = () => ({ S, metrics, wls, palerts, events, sel, checkAlerts, renderBottom, runCommand, view, page, full, LINES, newsItems, updInfo });   // for testing / troubleshooting from the dev console
})();
