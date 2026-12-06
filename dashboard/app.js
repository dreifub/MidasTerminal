/* Midas Terminal - market dashboard for Midas AH scans */
(function () {
'use strict';

// ---------------------------------------------------------------- Lua parser
// Parses WoW SavedVariables files (name = { ... }) into JS objects.
function parseLua(src) {
  let i = 0; const n = src.length;
  function ws() {
    for (;;) {
      while (i < n) { const c = src.charCodeAt(i); if (c === 32 || c === 9 || c === 10 || c === 13) i++; else break; }
      if (src.startsWith('--', i)) { const e = src.indexOf('\n', i); i = e < 0 ? n : e + 1; } else return;
    }
  }
  function str() {
    const q = src[i++]; let out = '';
    for (;;) {
      const j = src.indexOf(q, i);
      let b = -1;
      for (let k = i; k < j; k++) if (src.charCodeAt(k) === 92) { b = k; break; }
      if (b >= 0) {
        out += src.slice(i, b); const c = src[b + 1];
        if (c === 'n') out += '\n'; else if (c === 't') out += '\t'; else if (c === 'r') out += '\r';
        else if (c >= '0' && c <= '9') { const m = /^\d{1,3}/.exec(src.slice(b + 1, b + 4)); out += String.fromCharCode(+m[0]); i = b + 1 + m[0].length; continue; }
        else out += c;
        i = b + 2;
      } else { out += src.slice(i, j); i = j + 1; return out; }
    }
  }
  const numRe = /-?(?:0x[0-9a-fA-F]+|\d+\.?\d*(?:[eE][-+]?\d+)?|\.\d+)/y;
  function val() {
    ws(); const c = src[i];
    if (c === '{') { i++; return table(); }
    if (c === '"' || c === "'") return str();
    numRe.lastIndex = i; const m = numRe.exec(src);
    if (m) { i = numRe.lastIndex; return Number(m[0]); }
    if (src.startsWith('true', i)) { i += 4; return true; }
    if (src.startsWith('false', i)) { i += 5; return false; }
    if (src.startsWith('nil', i)) { i += 3; return null; }
    throw new Error('Lua parse error at ' + i);
  }
  const idRe = /[A-Za-z_][A-Za-z0-9_]*/y;
  function table() {
    const t = {}; let arr = 1;
    for (;;) {
      ws(); const c = src[i];
      if (c === '}') { i++; return t; }
      if (c === ',' || c === ';') { i++; continue; }
      if (c === '[') { i++; const k = val(); ws(); i++; ws(); i++; t[k] = val(); continue; }
      idRe.lastIndex = i; const m = idRe.exec(src);
      if (m && !['true', 'false', 'nil'].includes(m[0])) {
        const save = i; i = idRe.lastIndex; ws();
        if (src[i] === '=') { i++; t[m[0]] = val(); continue; }
        i = save;
      }
      t[arr++] = val();
    }
  }
  const out = {};
  for (;;) {
    ws(); if (i >= n) break;
    idRe.lastIndex = i; const m = idRe.exec(src); if (!m) break;
    i = idRe.lastIndex; ws(); i++; out[m[0]] = val();
  }
  return out;
}

// ---------------------------------------------------------------- model
const CAT = window.MIDAS_CATALOG || {};
const SRC = { drop: 'Mob drops', herb: 'Herbalism', mine: 'Mining', skin: 'Skinning', fish: 'Fishing', other: 'Other' };
const PROF_SRC = ['herb', 'mine', 'skin', 'fish'];

function buildModel(files) {
  // files: { midas: MidasDB, farm: MidasFarmDB? }
  const db = files.midas || {};
  const names = {};
  Object.entries(db.names || {}).forEach(([k, v]) => names[k] = v);
  Object.values((db.trade || {}).log || {}).forEach(e => { if (e && e.id && e.name) names[e.id] = names[e.id] || e.name; });
  const farm = files.farm || {};
  Object.entries(farm.items || {}).forEach(([k, v]) => { if (v && v.n) names[k] = v.n; });
  Object.entries(CAT).forEach(([k, v]) => { names[k] = names[k] || v[0]; });

  const scopes = {};
  Object.entries(db.realms || {}).forEach(([scope, items]) => {
    let last = 0;
    Object.values(items).forEach(s => Object.keys(s).forEach(d => { if (+d > last) last = +d; }));
    if (!last) return;
    const out = {};
    Object.entries(items).forEach(([key, s]) => {
      if (!/^\d+$/.test(key)) return;               // skip random-suffix gear keys
      const h = [];
      Object.entries(s).forEach(([d, v]) => { if (v && v.low > 0 && +d > last - 60) h.push([+d, v.low, v.qty || 0, v.cur || v.low]); });
      if (!h.length) return;
      h.sort((a, b) => a[0] - b[0]);
      out[key] = h;
    });
    const nw = Object.values((db.nwi || {})[scope] || {}).filter(x => x && x.ts).sort((a, b) => a.ts - b.ts)
      .map(x => ({ ts: x.ts, t: x.t, c: x.c || {} }));
    const trades = Object.values((db.trade || {}).log || {}).filter(e => e && e.realm === scope)
      .sort((a, b) => b.ts - a.ts).slice(0, 300)
      .map(e => ({ ts: e.ts, id: e.id, name: e.name, kind: e.kind, count: e.count, gross: e.gross, net: e.net, char: e.char }));
    scopes[scope] = { last, items: out, nw, trades };
  });
  const profs = {};
  Object.values(farm.chars || {}).forEach(c => Object.keys((c && c.profs) || {}).forEach(p => profs[p] = true));
  const watch = Object.keys(db.watch || {}).filter(k => db.watch[k]);
  return { names, scopes, profs, watch, loadedAt: Date.now() };
}

// ---------------------------------------------------------------- analysis (same math as the addon)
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function median(a) { const s = [...a].sort((x, y) => x - y); const n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; }

function analyze(h, last, window = 14) {
  const pts = h.filter(p => p[0] > last - window);
  if (!pts.length) return null;
  const lp = pts[pts.length - 1];
  if (lp[0] < last - 3) return null;
  const cur = lp[3] || lp[1];
  const fair = median(pts.map(p => p[1]));
  const d1 = pts.length >= 2 ? cur / pts[pts.length - 2][1] - 1 : 0;
  let slope = 0;
  if (pts.length >= 3) {
    const xs = pts.map(p => p[0]), ys = pts.map(p => Math.log(p[1]));
    const mx = xs.reduce((a, b) => a + b) / xs.length, my = ys.reduce((a, b) => a + b) / ys.length;
    let num = 0, den = 0; xs.forEach((x, k) => { num += (x - mx) * (ys[k] - my); den += (x - mx) ** 2; });
    slope = den ? num / den : 0;
  }
  const qs = pts.filter(p => p[2] > 0).map(p => p[2]);
  let supply = 0;
  if (qs.length >= 2) { const base = qs.slice(0, -1).reduce((a, b) => a + b) / (qs.length - 1); supply = base ? qs[qs.length - 1] / base - 1 : 0; }
  const qty = qs.length ? qs[qs.length - 1] : 0;
  const conf = Math.min(1, pts.length / 7), vsFair = cur / fair - 1;
  const score = cur * (1 + 3 * clamp(slope, -.15, .15)) * (1 + .6 * clamp(-supply, -.5, .5)) * (1 + .5 * clamp(vsFair, -.3, .3)) * (.5 + .5 * conf);
  const heat = clamp(slope, -.15, .15) * 4 + clamp(-supply, -.5, .5) + clamp(d1, -.5, .5) * .5;
  const all = h.map(p => p[1]);
  return { cur, fair, d1, slope, supply, qty, days: pts.length, conf, vsFair, score, heat, hi: Math.max(...all), lo: Math.min(...all) };
}

function signal(m) {
  if (m.days < 3) return ['New data', 'mut'];
  if (m.slope > .03 && m.supply < -.1) return ['Strong buy-side', 'up'];
  if (m.slope > .02) return ['Rising', 'up'];
  if (m.supply < -.25) return ['Supply drying up', 'info'];
  if (m.slope < -.03 && m.supply > .25) return ['Flooded', 'dn'];
  if (m.slope < -.02) return ['Falling', 'dn'];
  if (m.vsFair > .15) return ['Above fair - sell now', 'warn'];
  if (m.vsFair < -.15) return ['Below fair - hold', 'mut'];
  return ['Steady', 'mut'];
}

// ---------------------------------------------------------------- formatting
function money(c, short) {
  c = Math.round(c || 0); const g = Math.floor(c / 10000), s = Math.floor(c / 100) % 100, cp = c % 100;
  if (g >= 1000 && short) return `<span class="g">${(g / 1000).toFixed(1)}k</span>`;
  if (g > 0) return `<span class="g">${g.toLocaleString()}g</span> <span class="s">${String(s).padStart(2, '0')}s</span>`;
  if (s > 0) return `<span class="s">${s}s</span> <span class="c">${String(cp).padStart(2, '0')}c</span>`;
  return `<span class="c">${cp}c</span>`;
}
const moneyTxt = c => { c = Math.round(c || 0); const g = c / 10000; return g >= 1 ? g.toFixed(g >= 100 ? 0 : 2) + 'g' : (c >= 100 ? (c / 100).toFixed(0) + 's' : c + 'c'); };
const pct = (v, inv) => { const x = (v || 0) * 100; const cls = Math.abs(x) < 1 ? 'mut' : ((x > 0) !== !!inv ? 'up' : 'dn'); return `<span class="${cls}">${x > 0 ? '+' : ''}${x.toFixed(1)}%</span>`; };
const dayDate = d => new Date(2020, 0, 1 + d);
const fmtDay = d => dayDate(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const $ = s => document.querySelector(s);

// ---------------------------------------------------------------- state
const store = {
  get(k, d) { try { const v = localStorage.getItem('midasterm.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('midasterm.' + k, JSON.stringify(v)); } catch (e) {} },
};
let M = null, scope = null, S = null, metrics = {}, sel = null, range = store.get('range', 14);
let farmSort = store.get('farmSort', 'value'), leftTab = 'watch', bottomTab = 'heat';
let srcOn = store.get('src', null);
let stars = store.get('stars', []);

function nameOf(id) { return M.names[id] || ('Item ' + id); }
function srcOf(id) { return CAT[id] ? CAT[id][1] : 'other'; }

function setModel(model) {
  M = model;
  const keys = Object.keys(M.scopes);
  const pref = store.get('scope', null);
  scope = keys.includes(pref) ? pref : (keys.find(k => /Forever US PvP/.test(k)) || keys.sort((a, b) => M.scopes[b].last - M.scopes[a].last)[0]);
  if (!srcOn) { srcOn = { drop: true }; PROF_SRC.forEach(p => srcOn[p] = !!M.profs[p]); }
  const ss = $('#scope'); ss.innerHTML = keys.map(k => `<option ${k === scope ? 'selected' : ''}>${esc(k)}</option>`).join('');
  selectScope(scope);
}

function selectScope(sc) {
  scope = sc; store.set('scope', sc); S = M.scopes[sc]; metrics = {};
  if (!S) { $('#empty').style.display = 'flex'; return; }
  $('#empty').style.display = 'none';
  Object.entries(S.items).forEach(([id, h]) => { const m = analyze(h, S.last); if (m) { m.id = +id; metrics[id] = m; } });
  const ageDays = Math.round((Date.now() - dayDate(S.last).getTime()) / 864e5);
  $('#lastscan').innerHTML = `Last scan <b>${fmtDay(S.last)}</b>${ageDays > 2 ? ` <span class="dn">(${ageDays} days old - scan at the AH)</span>` : ''}`;
  if (!sel || !metrics[sel]) sel = (farmList()[0] || {}).id || +Object.keys(metrics)[0];
  renderAll();
}

// ---------------------------------------------------------------- lists
function farmList() {
  const rows = Object.keys(CAT).map(id => metrics[id]).filter(m => m && srcOn[srcOf(m.id)]);
  rows.sort((a, b) => farmSort === 'trend' ? b.heat - a.heat : b.score - a.score);
  return rows;
}
function leftRows() {
  const all = Object.values(metrics).filter(m => m.cur >= 100 && m.days >= 2);
  const liquid = all.filter(m => m.qty >= 5);
  switch (leftTab) {
    case 'gain': return liquid.sort((a, b) => b.d1 - a.d1).slice(0, 60);
    case 'lose': return liquid.sort((a, b) => a.d1 - b.d1).slice(0, 60);
    case 'sq': return liquid.filter(m => m.days >= 3).sort((a, b) => a.supply - b.supply).slice(0, 60);
    case 'act': return all.sort((a, b) => b.qty * b.cur - a.qty * a.cur).slice(0, 60);
    default: {
      const ids = [...new Set([...stars.map(String), ...M.watch])];
      return ids.map(id => metrics[id]).filter(Boolean);
    }
  }
}

// ---------------------------------------------------------------- render
function renderAll() { renderTape(); renderLeft(); renderFarm(); renderItem(); renderBottom(); }

function renderTape() {
  const rows = Object.keys(CAT).map(id => metrics[id]).filter(m => m && m.days >= 2 && m.cur >= 100 && m.qty >= 20).sort((a, b) => Math.abs(b.d1) - Math.abs(a.d1)).slice(0, 24);
  const html = rows.map(m => `<span class="tk" data-id="${m.id}"><b>${esc(nameOf(m.id))}</b> ${moneyTxt(m.cur)} ${pct(m.d1)}</span>`).join('');
  $('#tape').innerHTML = `<div class="tape-in">${html}${html}</div>`;
}

function rowHTML(m, extra) {
  const star = stars.includes(m.id) ? '&#9733;' : '&#9734;';
  return `<div class="li ${m.id === sel ? 'on' : ''}" data-id="${m.id}">
    <span class="star" data-star="${m.id}">${star}</span>
    <span class="nm">${esc(nameOf(m.id))}<small>${extra || SRC[srcOf(m.id)]}</small></span>
    <span class="px">${moneyTxt(m.cur)}<small>${pct(leftTab === 'sq' ? m.supply : m.d1, leftTab === 'sq')}</small></span></div>`;
}

function renderLeft() {
  const rows = leftRows();
  $('#left-list').innerHTML = rows.length ? rows.map(m => rowHTML(m, leftTab === 'sq' ? 'Supply vs earlier' : leftTab === 'act' ? (m.qty.toLocaleString() + ' listed') : null)).join('')
    : `<div class="hint">${leftTab === 'watch' ? 'Star items (&#9734;) to add them here. Your Midas watch list shows up automatically.' : 'Not enough scans yet.'}</div>`;
}

function renderFarm() {
  $('#chips').innerHTML = ['drop', ...PROF_SRC].map(s => `<button class="chip ${srcOn[s] ? 'on' : ''}" data-src="${s}">${SRC[s]}${M.profs[s] ? ' &#10003;' : ''}</button>`).join('');
  $('#farmsort').innerHTML = `<button class="seg ${farmSort === 'value' ? 'on' : ''}" data-fs="value">Best value</button><button class="seg ${farmSort === 'trend' ? 'on' : ''}" data-fs="trend">Hottest trend</button>`;
  const rows = farmList().slice(0, 40);
  $('#farm-list').innerHTML = rows.length ? rows.map((m, k) => {
    const [sig, cls] = signal(m);
    return `<div class="fr ${m.id === sel ? 'on' : ''}" data-id="${m.id}"><span class="rk">${k + 1}</span>
      <span class="nm">${esc(nameOf(m.id))}<small class="${cls}">${sig}</small></span>
      <span class="px">${moneyTxt(m.cur)}<small>${pct(m.slope)}/d</small></span></div>`;
  }).join('') : '<div class="hint">Turn on at least one source above.</div>';
}

function renderItem() {
  const m = metrics[sel]; if (!m) return;
  const h = S.items[sel]; const c = CAT[sel]; const [sig, cls] = signal(m);
  const isStar = stars.includes(m.id);
  $('#ihead').innerHTML = `
    <div class="t1"><span class="iname">${esc(nameOf(sel))}</span><span class="tag">${SRC[srcOf(sel)]}</span>
      <button class="starbtn" data-star="${sel}">${isStar ? '&#9733; Watching' : '&#9734; Watch'}</button>
      <a class="wh" target="_blank" rel="noopener" href="https://www.wowhead.com/classic/item=${sel}">Wowhead &#8599;</a></div>
    <div class="t2"><span class="big">${money(m.cur)}</span> ${pct(m.d1)} <span class="mut">since last scan</span> <span class="sig ${cls}">${sig}</span></div>`;
  $('#ranges').innerHTML = [[7, '1W'], [14, '2W'], [30, '1M'], [999, 'All']].map(([d, l]) => `<button class="seg ${range === d ? 'on' : ''}" data-range="${d}">${l}</button>`).join('');
  const st = [
    ['Fair price', money(m.fair)], ['vs fair', pct(m.vsFair)], ['Trend / day', pct(m.slope)], ['Supply change', pct(m.supply, true)],
    ['Listed now', m.qty.toLocaleString()], ['Range high', money(m.hi)], ['Range low', money(m.lo)], ['Days of data', m.days + (m.days < 4 ? ' <span class="mut">(low)</span>' : '')],
  ];
  $('#stats').innerHTML = st.map(([k, v]) => `<div class="st"><small>${k}</small><b>${v}</b></div>`).join('') +
    (c ? `<div class="where"><small>Where to farm</small>${esc(c[2])}</div>` : '');
  drawChart(h.filter(p => p[0] > S.last - range), m.fair);
}

// ---------------------------------------------------------------- price chart (canvas)
let chartPts = [];
function drawChart(pts, fair) {
  const cv = $('#chart'); const dpr = window.devicePixelRatio || 1;
  const W = cv.clientWidth, H = cv.clientHeight; cv.width = W * dpr; cv.height = H * dpr;
  const g = cv.getContext('2d'); g.scale(dpr, dpr); g.clearRect(0, 0, W, H);
  chartPts = [];
  if (!pts.length) return;
  const css = getComputedStyle(document.documentElement);
  const col = k => css.getPropertyValue(k).trim();
  const padL = 8, padR = 64, padT = 12, volH = H * .2, priceH = H - volH - 34;
  const d0 = pts[0][0], d1 = pts[pts.length - 1][0];
  const xs = d => padL + (d1 === d0 ? (W - padL - padR) / 2 : (d - d0) / (d1 - d0) * (W - padL - padR));
  let lo = Math.min(...pts.map(p => p[1]), fair), hi = Math.max(...pts.map(p => p[1]), fair);
  if (hi === lo) { hi *= 1.05; lo *= .95; } const pad = (hi - lo) * .12; hi += pad; lo = Math.max(0, lo - pad);
  const ys = v => padT + (1 - (v - lo) / (hi - lo)) * priceH;
  // grid + axis labels
  g.font = '11px ui-sans-serif, system-ui, sans-serif'; g.fillStyle = col('--mut'); g.strokeStyle = col('--grid'); g.lineWidth = 1;
  for (let k = 0; k <= 4; k++) { const v = lo + (hi - lo) * k / 4, y = ys(v); g.beginPath(); g.moveTo(padL, y); g.lineTo(W - padR, y); g.stroke(); g.fillText(moneyTxt(v), W - padR + 6, y + 4); }
  // volume
  const maxQ = Math.max(1, ...pts.map(p => p[2])); const bw = Math.max(3, Math.min(18, (W - padL - padR) / pts.length * .5));
  pts.forEach((p, k) => {
    if (!p[2]) return; const up = k === 0 || p[1] >= pts[k - 1][1];
    g.fillStyle = up ? col('--upa') : col('--dna'); const bh = p[2] / maxQ * volH;
    g.fillRect(xs(p[0]) - bw / 2, H - 22 - bh, bw, bh);
  });
  // fair line
  g.setLineDash([4, 4]); g.strokeStyle = col('--gold'); g.beginPath(); g.moveTo(padL, ys(fair)); g.lineTo(W - padR, ys(fair)); g.stroke(); g.setLineDash([]);
  g.fillStyle = col('--gold'); g.fillText('fair', W - padR + 6, ys(fair) - 6);
  // price area + line
  const up = pts[pts.length - 1][1] >= pts[0][1]; const lc = up ? col('--up') : col('--dn');
  const grad = g.createLinearGradient(0, padT, 0, padT + priceH); grad.addColorStop(0, up ? col('--upa') : col('--dna')); grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.beginPath(); pts.forEach((p, k) => k ? g.lineTo(xs(p[0]), ys(p[1])) : g.moveTo(xs(p[0]), ys(p[1])));
  g.lineTo(xs(d1), padT + priceH); g.lineTo(xs(d0), padT + priceH); g.closePath(); g.fillStyle = grad; g.fill();
  g.beginPath(); pts.forEach((p, k) => k ? g.lineTo(xs(p[0]), ys(p[1])) : g.moveTo(xs(p[0]), ys(p[1]))); g.strokeStyle = lc; g.lineWidth = 2; g.stroke();
  pts.forEach(p => { g.beginPath(); g.arc(xs(p[0]), ys(p[1]), 2.5, 0, 7); g.fillStyle = lc; g.fill(); chartPts.push({ x: xs(p[0]), y: ys(p[1]), p }); });
  // date labels
  g.fillStyle = col('--mut'); const step = Math.ceil(pts.length / 7);
  pts.forEach((p, k) => { if (k % step === 0 || k === pts.length - 1) { const t = fmtDay(p[0]); g.fillText(t, Math.min(W - padR - 40, Math.max(padL, xs(p[0]) - 18)), H - 6); } });
}
function chartHover(ev) {
  const tip = $('#ctip'); const r = ev.target.getBoundingClientRect(); const x = ev.clientX - r.left;
  let best = null; chartPts.forEach(c => { if (!best || Math.abs(c.x - x) < Math.abs(best.x - x)) best = c; });
  if (!best || Math.abs(best.x - x) > 40) { tip.style.display = 'none'; return; }
  const p = best.p;
  tip.innerHTML = `<b>${dayDate(p[0]).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</b><br>Low ${money(p[1])}${p[2] ? `<br>${p[2].toLocaleString()} listed` : '<br><span class="mut">qty unknown (imported)</span>'}`;
  tip.style.display = 'block'; tip.style.left = Math.min(best.x + 12, r.width - 150) + 'px'; tip.style.top = Math.max(0, best.y - 30) + 'px';
}

// ---------------------------------------------------------------- bottom tabs
function renderBottom() {
  document.querySelectorAll('[data-bt]').forEach(b => b.classList.toggle('on', b.dataset.bt === bottomTab));
  const el = $('#bottom-body');
  if (bottomTab === 'heat') {
    el.innerHTML = ['drop', 'herb', 'mine', 'skin', 'fish'].map(s => {
      const rows = Object.entries(CAT).filter(([, v]) => v[1] === s).map(([id]) => metrics[id]).filter(Boolean).sort((a, b) => b.cur - a.cur);
      if (!rows.length) return '';
      return `<div class="hg"><h4>${SRC[s]}</h4><div class="tiles">${rows.map(m => {
        const t = clamp(m.slope / .08, -1, 1); const bg = t >= 0 ? `rgba(38,194,129,${.15 + .7 * t})` : `rgba(240,80,80,${.15 + .7 * -t})`;
        return `<div class="tile" data-id="${m.id}" style="background:${bg}" title="${esc(nameOf(m.id))}"><b>${esc(nameOf(m.id))}</b><span>${moneyTxt(m.cur)} &middot; ${(m.slope * 100).toFixed(1)}%/d</span></div>`;
      }).join('')}</div></div>`;
    }).join('') + '<p class="hint">Tile color = price trend per day over the last 2 weeks (green up, red down). Click any tile to chart it.</p>';
  } else if (bottomTab === 'port') {
    const nw = S.nw;
    if (!nw.length) { el.innerHTML = '<div class="hint">No net-worth snapshots for this realm yet.</div>'; return; }
    const lastNw = nw[nw.length - 1], first = nw[0];
    const cats = Object.entries(lastNw.c).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    const tot = cats.reduce((a, [, v]) => a + v, 0) || 1;
    const colors = ['#e8b44a', '#26c281', '#4aa3f0', '#b77cf2', '#f08a4a', '#f05a7e', '#8a96a8'];
    const sold = S.trades.filter(t => t.kind === 'sold').reduce((a, t) => a + (t.net || 0), 0);
    const bought = S.trades.filter(t => t.kind === 'bought').reduce((a, t) => a + (t.gross || 0), 0);
    el.innerHTML = `<div class="port">
      <div class="pv"><small>Account value</small><div class="big">${money(lastNw.t)}</div>${pct(lastNw.t / first.t - 1)} <span class="mut">since ${new Date(first.ts * 1000).toLocaleDateString()}</span>
        <canvas id="nwchart"></canvas></div>
      <div class="alloc"><small>Allocation</small><div class="abar">${cats.map(([k, v], i) => `<span style="width:${v / tot * 100}%;background:${colors[i % 7]}"></span>`).join('')}</div>
        ${cats.map(([k, v], i) => `<div class="arow"><i style="background:${colors[i % 7]}"></i>${esc(k)}<b>${money(v)}</b><span class="mut">${(v / tot * 100).toFixed(1)}%</span></div>`).join('')}
        <div class="arow" style="margin-top:10px">AH sales (net, logged)<b>${money(sold)}</b></div><div class="arow">AH buys (logged)<b>${money(bought)}</b></div></div>
      <div class="orders"><small>Recent activity</small><table><tr><th>When</th><th>Type</th><th>Item</th><th>Qty</th><th>Value</th></tr>
        ${S.trades.slice(0, 60).map(t => `<tr data-id="${t.id}"><td>${new Date(t.ts * 1000).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</td><td><span class="k ${t.kind}">${t.kind}</span></td><td>${esc(t.name || nameOf(t.id))}</td><td>${t.count || ''}</td><td>${t.gross ? money(t.kind === 'sold' ? t.net : t.gross) : '<span class="mut">-</span>'}</td></tr>`).join('')}</table></div></div>`;
    drawNw(nw);
  } else {
    const focusId = ['scr-q', 'scr-min', 'scr-qty'].includes((document.activeElement || {}).id) ? document.activeElement.id : null;
    const q = ($('#scr-q') || {}).value || '';
    const minG = +(($('#scr-min') || {}).value || 0);
    const minQ = +((($('#scr-qty') || {}).value) ?? 3) || 0;
    const key = store.get('scrSort', 'score');
    let rows = Object.values(metrics).filter(m => m.cur >= minG * 10000 && m.qty >= minQ && (!q || nameOf(m.id).toLowerCase().includes(q.toLowerCase())));
    rows.sort((a, b) => (b[key] || 0) - (a[key] || 0)); rows = rows.slice(0, 200);
    const cols = [['Item', null], ['Price', 'cur'], ['1 scan', 'd1'], ['Trend/d', 'slope'], ['Supply', 'supply'], ['Listed', 'qty'], ['vs fair', 'vsFair'], ['Days', 'days'], ['Score', 'score']];
    el.innerHTML = `<div class="scrbar"><input id="scr-q" placeholder="Filter by name" value="${esc(q)}"><label>Min price <input id="scr-min" type="number" min="0" step="0.1" value="${minG || ''}" placeholder="0">g</label><label>Min listed <input id="scr-qty" type="number" min="0" value="${minQ}"></label><span class="mut">${rows.length} shown (top 200) &middot; click a header to sort</span></div>
      <table class="scr"><tr>${cols.map(([l, k]) => `<th ${k ? `data-sort="${k}"` : ''} class="${k === key ? 'on' : ''}">${l}</th>`).join('')}</tr>
      ${rows.map(m => `<tr data-id="${m.id}"><td>${esc(nameOf(m.id))} <span class="mut">${SRC[srcOf(m.id)]}</span></td><td>${money(m.cur)}</td><td>${pct(m.d1)}</td><td>${pct(m.slope)}</td><td>${pct(m.supply, true)}</td><td>${m.qty.toLocaleString()}</td><td>${pct(m.vsFair)}</td><td>${m.days}</td><td>${moneyTxt(m.score)}</td></tr>`).join('')}</table>`;
    if (focusId) { const f = document.getElementById(focusId); if (f) { f.focus(); if (f.type === 'text') f.setSelectionRange(f.value.length, f.value.length); } }
  }
}
function drawNw(nw) {
  const cv = $('#nwchart'); if (!cv) return; const dpr = window.devicePixelRatio || 1;
  const W = cv.clientWidth, H = cv.clientHeight; cv.width = W * dpr; cv.height = H * dpr;
  const g = cv.getContext('2d'); g.scale(dpr, dpr);
  const t0 = nw[0].ts, t1 = nw[nw.length - 1].ts || t0 + 1; const vals = nw.map(x => x.t);
  const lo = Math.min(...vals) * .97, hi = Math.max(...vals) * 1.02;
  const xs = t => 4 + (t - t0) / ((t1 - t0) || 1) * (W - 8), ys = v => 6 + (1 - (v - lo) / ((hi - lo) || 1)) * (H - 12);
  const up = vals[vals.length - 1] >= vals[0]; const c = up ? '#26c281' : '#f05050';
  g.beginPath(); nw.forEach((x, k) => k ? g.lineTo(xs(x.ts), ys(x.t)) : g.moveTo(xs(x.ts), ys(x.t))); g.strokeStyle = c; g.lineWidth = 2; g.stroke();
}

// ---------------------------------------------------------------- search
function doSearch(q) {
  const box = $('#sres'); q = q.trim().toLowerCase();
  if (!q) { box.style.display = 'none'; return; }
  const hits = Object.values(metrics).filter(m => nameOf(m.id).toLowerCase().includes(q)).sort((a, b) => b.cur * b.qty - a.cur * a.qty).slice(0, 12);
  box.innerHTML = hits.map(m => `<div data-id="${m.id}">${esc(nameOf(m.id))}<span>${moneyTxt(m.cur)} ${pct(m.d1)}</span></div>`).join('') || '<div class="mut">No match</div>';
  box.style.display = 'block';
}

// ---------------------------------------------------------------- loading files
async function readFiles(fileList) {
  const files = {};
  for (const f of fileList) {
    const txt = await f.text();
    if (/MidasFarmDB\s*=/.test(txt)) files.farm = parseLua(txt).MidasFarmDB;
    else if (/MidasDB\s*=/.test(txt)) files.midas = parseLua(txt).MidasDB;
  }
  if (!files.midas && !files.farm) { alert('That does not look like Midas.lua or MidasFarm.lua (WTF\\Account\\<name>\\SavedVariables).'); return; }
  if (!files.midas && M) { M.profs = buildModel({ farm: files.farm }).profs; srcOn = null; setModel(M); return; }
  setModel(buildModel(files));
  flash('Loaded ' + Object.keys(files).map(k => k === 'midas' ? 'Midas.lua' : 'MidasFarm.lua').join(' + '));
}
function flash(t) { const f = $('#flash'); f.textContent = t; f.classList.add('show'); setTimeout(() => f.classList.remove('show'), 2500); }

// ---------------------------------------------------------------- events
function select(id) { if (!metrics[id]) return; sel = +id; renderLeft(); renderFarm(); renderItem(); $('#sres').style.display = 'none'; }
document.addEventListener('click', e => {
  const t = e.target.closest('[data-star],[data-id],[data-src],[data-fs],[data-range],[data-lt],[data-bt],[data-sort]');
  if (!t) { if (!e.target.closest('#search')) $('#sres').style.display = 'none'; return; }
  if (t.dataset.star) { const id = +t.dataset.star; stars = stars.includes(id) ? stars.filter(x => x !== id) : [...stars, id]; store.set('stars', stars); renderLeft(); renderItem(); return; }
  if (t.dataset.src) { srcOn[t.dataset.src] = !srcOn[t.dataset.src]; store.set('src', srcOn); renderFarm(); return; }
  if (t.dataset.fs) { farmSort = t.dataset.fs; store.set('farmSort', farmSort); renderFarm(); return; }
  if (t.dataset.range) { range = +t.dataset.range; store.set('range', range); renderItem(); return; }
  if (t.dataset.lt) { leftTab = t.dataset.lt; document.querySelectorAll('[data-lt]').forEach(b => b.classList.toggle('on', b === t)); renderLeft(); return; }
  if (t.dataset.bt) { bottomTab = t.dataset.bt; renderBottom(); return; }
  if (t.dataset.sort) { store.set('scrSort', t.dataset.sort); renderBottom(); return; }
  if (t.dataset.id) select(t.dataset.id);
});
document.addEventListener('input', e => {
  if (e.target.id === 'search') doSearch(e.target.value);
  if (['scr-q', 'scr-min', 'scr-qty'].includes(e.target.id)) renderBottom();
});
$('#scope').addEventListener('change', e => selectScope(e.target.value));
$('#chart').addEventListener('mousemove', chartHover);
$('#chart').addEventListener('mouseleave', () => $('#ctip').style.display = 'none');
$('#loadbtn').addEventListener('click', () => $('#file').click());
$('#file').addEventListener('change', e => readFiles(e.target.files));
window.addEventListener('dragover', e => { e.preventDefault(); document.body.classList.add('drag'); });
window.addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('drag'); });
window.addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('drag'); readFiles(e.dataTransfer.files); });
let rt; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (S) { renderItem(); if (bottomTab === 'port') drawNw(S.nw); } }, 120); });

// ---------------------------------------------------------------- boot
// 1) data.js written by the desktop launcher (raw SavedVariables text), 2) embedded snapshot
try {
  if (window.MIDAS_RAW && window.MIDAS_RAW.midas) {
    const files = { midas: parseLua(window.MIDAS_RAW.midas).MidasDB };
    if (window.MIDAS_RAW.farm) files.farm = parseLua(window.MIDAS_RAW.farm).MidasFarmDB;
    setModel(buildModel(files));
    if (window.MIDAS_RAW.loadedAt) $('#source').textContent = 'Live from your WoW folder (' + window.MIDAS_RAW.loadedAt + ')';
  } else if (window.MIDAS_MODEL) {
    setModel(window.MIDAS_MODEL);
    $('#source').textContent = 'Snapshot ' + new Date(window.MIDAS_MODEL.loadedAt).toLocaleString() + ' - drop a newer Midas.lua to refresh';
  } else {
    $('#empty').style.display = 'flex';
  }
} catch (err) {
  console.error(err); $('#empty').style.display = 'flex'; $('#empty-msg').textContent = 'Could not read the Midas data: ' + err.message;
}
// Desktop mode: the launcher keeps data.js fresh while this window is open; poll it.
if (window.MIDAS_RAW && location.protocol === 'file:') {
  setInterval(() => {
    const prev = window.MIDAS_RAW && window.MIDAS_RAW.loadedAt;
    const s = document.createElement('script');
    s.src = 'data.js?t=' + Date.now();
    s.onload = () => {
      s.remove();
      const R = window.MIDAS_RAW;
      if (!R || !R.midas || R.loadedAt === prev) return;
      try {
        const files = { midas: parseLua(R.midas).MidasDB };
        if (R.farm) files.farm = parseLua(R.farm).MidasFarmDB;
        const keepSel = sel; setModel(buildModel(files)); if (metrics[keepSel]) select(keepSel);
        $('#source').textContent = 'Live from your WoW folder (' + R.loadedAt + ')';
        flash('New Midas scan loaded');
      } catch (err) { console.error(err); }
    };
    s.onerror = () => s.remove();
    document.body.appendChild(s);
  }, 30000);
}
window.MidasTerminal = { parseLua, buildModel, analyze };
})();
