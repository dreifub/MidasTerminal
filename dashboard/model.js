/* Midas Terminal - data layer: Lua parsing, Midas + Blizzard API merge, analytics */
(function () {
'use strict';
const MT = window.MT = window.MT || {};

// ---------------------------------------------------------------- Lua SavedVariables parser
MT.parseLua = function parseLua(src) {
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
  const idRe = /[A-Za-z_][A-Za-z0-9_]*/y;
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
};

// ---------------------------------------------------------------- Midas compact stores (Data.lua 1.3.8+)
const d36 = s => parseInt(s, 36);
// intraday tail: "<base>|<dts>,<low>,<qty>[,w..];..." -> [[ts, low, qty], ...]
function decodeTail(s) {
  const out = []; let base = null, body = s;
  const bar = s.indexOf('|');
  if (bar > 0) { base = d36(s.slice(0, bar)); body = s.slice(bar + 1); }
  let prev = 0;
  for (const seg of body.split(';')) {
    const p = seg.split(','); if (p.length < 3) continue;
    const ts = (base != null ? base : prev) + (d36(p[0]) || 0);
    out.push([ts, Math.max(1, d36(p[1]) || 1), d36(p[2]) || 0]); prev = ts;
  }
  return out;
}
// offer book: "<auctions>,<listed>,<p1>:<q1>:<n1>,<dp2>:<q2>:<n2>,..." -> [[price, units], ...]
function decodeBook(s) {
  const out = []; let p = 0; const parts = s.split(',');
  for (let k = 2; k < parts.length; k++) {
    const m = parts[k].split(':'); if (m.length < 3) continue;
    p += d36(m[0]) || 0; out.push([p, d36(m[1]) || 0]);
  }
  return out;
}
MT.decodeTail = decodeTail; MT.decodeBook = decodeBook;

// ---------------------------------------------------------------- catalog, tickers
const CAT = MT.CAT = window.MIDAS_CATALOG || {};
const SRC = MT.SRC = { drop: 'Mob drops', herb: 'Herbalism', mine: 'Mining', skin: 'Skinning', fish: 'Fishing', other: 'Other' };
const ELEM = /Elemental|Essence|Heart of|Core of|Globe of|Breath of|Ichor|Living Essence|Righteous Orb|Guardian Stone|Blood of the Mountain|Fiery Core|Lava Core|Dark Rune|Demonic Rune|Powerful Mojo/;
MT.sector = id => {
  const c = CAT[id]; if (!c) return null;
  if (c[1] === 'drop') return /Cloth|Felcloth/.test(c[0]) ? 'CLOTH' : ELEM.test(c[0]) ? 'ELEM' : /Meat|Egg|Clam/.test(c[0]) ? 'FOOD' : 'DROPS';
  return { herb: 'HERB', mine: 'ORE', skin: 'LEATH', fish: 'FISH' }[c[1]];
};
MT.SECTORS = [['MIDAS', 'Composite'], ['CLOTH', 'Cloth'], ['HERB', 'Herbs'], ['ORE', 'Ore & gems'], ['LEATH', 'Leather'], ['ELEM', 'Elementals'], ['FISH', 'Fish'], ['DROPS', 'Mob drops']];

function makeTickers(names) {
  const used = {}, out = {};
  const ids = Object.keys(names).sort((a, b) => (CAT[b] ? 1 : 0) - (CAT[a] ? 1 : 0) || a - b);
  for (const id of ids) {
    const w = String(names[id]).toUpperCase().replace(/[^A-Z0-9 ]/g, '').split(/\s+/).filter(x => x && !['OF', 'THE', 'A'].includes(x));
    if (!w.length) continue;
    let t = w.length === 1 ? w[0].slice(0, 4) : (w.slice(0, -1).map(x => x[0]).join('') + w[w.length - 1]).slice(0, 4);
    let k = t, n = 2; while (used[k]) k = t.slice(0, 3) + n++;
    used[k] = id; out[id] = k;
  }
  return out;
}

// ---------------------------------------------------------------- model
// API houses -> Midas scope names
const HOUSES = { 110: ['PvP', 'Alliance'], 113: ['PvP', 'Horde'], 116: ['PvP', 'Blackwater'], 111: ['PvE', 'Alliance'], 114: ['PvE', 'Horde'], 117: ['PvE', 'Blackwater'] };

MT.buildModel = function buildModel(files, api) {
  const db = files.midas || {}, farm = files.farm || {};
  const names = {};
  const IT = window.MIDAS_ITEMS || {}, NM = window.MIDAS_NAMES || {};
  Object.entries(IT).forEach(([k, v]) => names[k] = v[0]);
  Object.entries(NM).forEach(([k, v]) => { if (v && v[0]) names[k] = v[0]; });
  Object.entries(CAT).forEach(([k, v]) => names[k] = v[0]);
  Object.entries(db.names || {}).forEach(([k, v]) => names[k] = v);
  Object.values((db.trade || {}).log || {}).forEach(e => { if (e && e.id && e.name) names[e.id] = e.name; });
  Object.entries(farm.items || {}).forEach(([k, v]) => { if (v && v.n) names[k] = v.n; });
  (files.imports || []).forEach(imp => Object.entries(imp.names || {}).forEach(([k, v]) => { if (v && !names[k]) names[k] = v; }));

  const scopes = {};
  const scopeOf = name => scopes[name] || (scopes[name] = { name, items: {}, book: {}, nw: [], trades: [], hold: {}, api: false });

  Object.entries(db.realms || {}).forEach(([scope, items]) => {
    const S = scopeOf(scope);
    const tails = ((db.intra2 || {})[scope]) || {};
    Object.entries(items).forEach(([key, s]) => {
      if (!/^\d+$/.test(key)) return;               // skip random-suffix gear keys
      const daily = [];
      Object.entries(s).forEach(([d, v]) => { if (v && v.low > 0) daily.push([+d, v.low, v.qty || 0, v.cur || v.low, v.ts || 0]); });
      if (!daily.length) return;
      daily.sort((a, b) => a[0] - b[0]);
      const it = S.items[key] = { daily, pts: [] };
      if (typeof tails[key] === 'string') it.pts = decodeTail(tails[key]);
    });
    const bk = ((db.book || {})[scope] || {}).items || {};
    Object.entries(bk).forEach(([id, v]) => { if (typeof v === 'string') S.book[id] = decodeBook(v); });
    S.nw = Object.values((db.nwi || {})[scope] || {}).filter(x => x && x.ts).sort((a, b) => a.ts - b.ts).map(x => ({ ts: x.ts, t: x.t, c: x.c || {} }));
    S.trades = Object.values((db.trade || {}).log || {}).filter(e => e && e.realm === scope).sort((a, b) => b.ts - a.ts);
  });

  // holdings from every character in each scope
  Object.entries(db.chars || {}).forEach(([ck, c]) => {
    if (!c || !c.scope || !scopes[c.scope]) return;
    const H = scopes[c.scope].hold;
    const add = (id, q, where) => { if (!(q > 0)) return; const h = H[id] || (H[id] = { qty: 0, where: {} }); h.qty += q; h.where[where] = (h.where[where] || 0) + q; };
    ['bags', 'bank', 'mail'].forEach(w => Object.entries(c[w] || {}).forEach(([id, q]) => add(id, +q, w)));
    Object.entries(c.auctions || {}).forEach(([id, a]) => {
      add(id, +(a && a.qty) || 0, 'AH');
      Object.entries((a && a.lv) || {}).forEach(([price, n]) => (scopes[c.scope].myAuctions = scopes[c.scope].myAuctions || []).push({ id: +id, price: +price, n: +n, char: ck.split('-')[0] }));
    });
  });

  // Blizzard API data (hourly collector)
  if (api && api.hourlyTs) {
    (api.houses || []).forEach(h => {
      const m = HOUSES[h]; if (!m) return;
      const want = new RegExp('^Forever ' + (api.region || 'us').toUpperCase() + ' ' + m[0] + ' ' + m[1]);
      const name = Object.keys(scopes).find(k => want.test(k)) || ('Forever ' + (api.region || 'us').toUpperCase() + ' ' + m[0] + ' ' + m[1]);
      const S = scopeOf(name); S.api = { updated: api.updated, auctions: api.auctions, snapshotAt: api.snapshotAt || api.updated, prevSnapshotAt: api.prevSnapshotAt || 0 };
      S.prof = api.prof || {}; S.coverage = api.coverage || []; S.storage = api.storage || null; S.histBuckets = api.histBuckets || 0; S.tracked = api.tracked || 0; S.umbral = api.umbral || null;
      S.tape = (api.tape || []).map(t => ({ ts: t[0], id: t[1], units: t[2], value: t[3] })).sort((a, b) => b.ts - a.ts);
      const ts = api.hourlyTs;
      Object.entries(api.hourly || {}).forEach(([id, arr]) => {
        const it = S.items[id] || (S.items[id] = { daily: [], pts: [] });
        it.apiPts = arr.map(p => [ts[p[0]], p[1], p[2], p[3] || p[1], p[4] || 0]); it.apiPts.forEach(p => it.pts.push(p));   // [ts, low, units, market value, sold]
      });
      Object.entries(api.candles || {}).forEach(([id, days]) => {
        const it = S.items[id] || (S.items[id] = { daily: [], pts: [] });
        it.apiC = days;
      });
      Object.entries(api.book || {}).forEach(([id, flat]) => {
        const b = []; for (let k = 0; k + 1 < flat.length; k += 2) b.push([flat[k], flat[k + 1]]); S.book[id] = b;
      });
    });
  }

  // Auctionator price history (files.atr from MT.parseAuctionator): fills the days Midas and the
  // Blizzard feed don't have - often weeks before either was set up
  // imported market history (Load file / drag and drop; saved in the browser): fills only days and items
  // your own data doesn't have - never touches characters, gold or trades
  const atrAll = {};
  const addAtr = A => Object.entries(A || {}).forEach(([realm, R]) => { const T = atrAll[realm] || (atrAll[realm] = {}); Object.entries(R).forEach(([id, days]) => { const D = T[id] || (T[id] = {}); Object.entries(days).forEach(([d, v]) => { if (!D[d]) D[d] = v; }); }); });
  addAtr(files.atr);
  (files.imports || []).forEach(imp => {
    if (imp.kind === 'atr') { addAtr(imp.atr); return; }
    Object.entries(imp.realms || {}).forEach(([scope, items]) => {
      const S = scopeOf(scope), tails = (imp.intra2 || {})[scope] || {};
      Object.entries(items).forEach(([key, s]) => {
        if (!/^\d+$/.test(key) || !s || typeof s !== 'object') return;
        const it = S.items[key] || (S.items[key] = { daily: [], pts: [] });
        const have = new Set(it.daily.map(r => r[0])); let added = false;
        Object.entries(s).forEach(([d, v]) => { if (v && v.low > 0 && !have.has(+d)) { it.daily.push([+d, v.low, v.qty || 0, v.cur || v.low, v.ts || 0]); added = true; } });
        if (added) it.daily.sort((a, b) => a[0] - b[0]);
        if (typeof tails[key] === 'string') { const hv = new Set(it.pts.map(p => p[0])); decodeTail(tails[key]).forEach(p => { if (!hv.has(p[0])) it.pts.push(p); }); }
      });
    });
  });
  if (Object.keys(atrAll).length) Object.entries(atrAll).forEach(([realm, R]) => {
    if (!Object.keys(R).length) return;
    const name = MT.atrScope(realm, Object.keys(scopes)) || (Object.keys(scopes).length ? null : realm);
    if (!name) return;
    const S = scopeOf(name); S.atr = Object.keys(R).length;
    Object.entries(R).forEach(([id, days]) => { const it = S.items[id] || (S.items[id] = { daily: [], pts: [] }); it.atrC = days; });
  });

  // finish every item: sorted points + daily candles
  Object.values(scopes).forEach(S => {
    let last = 0;
    Object.values(S.items).forEach(it => {
      it.pts.sort((a, b) => a[0] - b[0]);
      it.candles = buildCandles(it);
      const lc = it.candles[it.candles.length - 1]; if (lc && lc.d > last) last = lc.d;
    });
    S.last = last;
  });
  const profs = {};
  Object.values(farm.chars || {}).forEach(c => Object.keys((c && c.profs) || {}).forEach(p => profs[p] = true));
  // crafting: which recipes each character knows, and their profession ranks (Midas reads these when a profession window opens)
  Object.values(scopes).forEach(S => { S.crafters = []; });
  Object.entries(db.crafts || {}).forEach(([ck, c]) => {
    const ch = (db.chars || {})[ck]; const S = ch && scopes[ch.scope]; if (!S || !c) return;
    S.crafters.push({ name: ck.split('-')[0], items: c.items || {}, ench: c.ench || {}, prof: c.prof || {} });
  });
  Object.entries(farm.chars || {}).forEach(([ck, c]) => {
    const S = Object.values(scopes).find(x => x.crafters && x.crafters.some(a => ck.startsWith(a.name)));
    if (S && c && c.ranks) { const a = S.crafters.find(x => ck.startsWith(x.name)); Object.entries(c.ranks).forEach(([p, r]) => { if (!a.prof[p] || a.prof[p] < r) a.prof[p] = r; }); }
  });
  return { names, tickers: makeTickers(names), scopes, profs, vendor: db.vendor || {}, enchNames: farm.ench || {}, watch: Object.keys(db.watch || {}).filter(k => db.watch[k]), farmAlerts: farm.alerts || {}, loadedAt: Date.now() };
};

const DAY0 = new Date(2020, 0, 1).getTime();
MT.dayOfTs = ts => { const d = new Date(ts * 1000); return Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - DAY0) / 864e5); };
MT.dayDate = d => new Date(2020, 0, 1 + d);

const median0 = a => { const s = [...a].sort((x, y) => x - y); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : 0; };
// daily OHLC of the lowest buyout: Midas daily rows, intraday tails, API hourly + API candles
function buildCandles(it) {
  const D = {};
  const touch = (d, ts, p, q) => {
    let c = D[d];
    if (!c) { D[d] = { d, o: p, h: p, l: p, c: p, q, ot: ts, ct: ts }; return; }
    if (ts < c.ot) { c.o = p; c.ot = ts; }
    if (ts >= c.ct) { c.c = p; c.ct = ts; if (q) c.q = q; }
    if (p > c.h) c.h = p; if (p < c.l) c.l = p;
    if (!c.q && q) c.q = q;
  };
  it.daily.forEach(r => touch(r[0], r[4] || (r[0] * 86400 + 43200), r[3] || r[1], r[2]));
  const byDay = {};
  it.pts.forEach(p => { const d = MT.dayOfTs(p[0]); (byDay[d] = byDay[d] || []).push(p); });
  Object.entries(byDay).forEach(([d, ps]) => {
    let keep = ps;
    if (ps.length >= 3) { const med = median0(ps.map(p => p[1])); keep = ps.filter(p => p[1] <= med * 3 && p[1] >= med / 3); it.spikes = (it.spikes || 0) + ps.length - keep.length; }
    keep.forEach(p => touch(+d, p[0], p[1], p[2]));
  });
  if (it.apiC) Object.entries(it.apiC).forEach(([d, v]) => {
    const c = D[d];
    if (!c) D[d] = { d: +d, o: v[0], h: v[1], l: v[2], c: v[3], q: v[4], ot: 0, ct: 0 };
    else { c.h = Math.max(c.h, v[1]); c.l = Math.min(c.l, v[2]); }
    if (v.length >= 7 && v[5] > 0) { D[d].sold = v[5]; D[d].soldVal = v[6]; }
    if (v.length >= 8 && v[7] > 0) D[d].mv = v[7];
    if (it.weekly && it.weekly[d]) D[d].wk = true;   // older history rolled up into weekly candles
  });
  // Auctionator only knows the day's lowest and highest low price and the most listed: used for days nothing else covers
  if (it.atrC) Object.entries(it.atrC).forEach(([d, v]) => { if (!D[d]) D[d] = { d: +d, o: v[0], h: v[1], l: v[0], c: v[0], q: v[2], ot: 0, ct: 0, atr: true }; });
  return Object.values(D).sort((a, b) => a.d - b.d);
}

MT.buildCandles = buildCandles;
// long-term history from the collector's hist/bNN.js files (loaded when an item is opened)
MT.histBucket = (S, id) => S && S.histBuckets ? (+id) % S.histBuckets : -1;
MT.mergeHist = function mergeHist(S, b) {
  const H = (window.MT_HIST || {})[b]; if (!H || !S) return [];
  const ids = new Set([...Object.keys(H.d || {}), ...Object.keys(H.w || {}), ...Object.keys(H.h || {})]);
  ids.forEach(id => {
    const it = S.items[id] || (S.items[id] = { daily: [], pts: [] });
    if (it.histB === b) return; it.histB = b;
    const C = it.apiC || (it.apiC = {});
    Object.entries((H.d || {})[id] || {}).forEach(([d, v]) => { if (!C[d]) C[d] = v; });
    Object.entries((H.w || {})[id] || {}).forEach(([d, v]) => { if (!C[d]) { C[d] = v; (it.weekly = it.weekly || {})[d] = true; } });
    const have = new Set(it.pts.map(p => p[0]));
    ((H.h || {})[id] || []).forEach(r => { if (!have.has(r[0])) it.pts.push([r[0], r[1], r[2], r[3], r[4]]); });
    it.pts.sort((a, c) => a[0] - c[0]);
    it.candles = buildCandles(it);
  });
  return [...ids];
};

// ---------------------------------------------------------------- Auctionator import
// Auctionator keeps a daily price history per item in AUCTIONATOR_PRICE_DATABASE[realm], saved as CBOR
// chunks (binary strings) - each chunk is a map dbKey -> { l = lowest low by day, h = highest low by day,
// a = most listed by day, m = last seen price }. Its day numbers count from 1 Jan 2020 like ours.
// The file must be read byte-for-byte (latin1), not as UTF-8, or the binary chunks break.
function cborDecode(s) {
  let i = 0;
  const u8 = () => s.charCodeAt(i++);
  const uint = n => { let v = 0; for (let k = 0; k < n; k++) v = v * 256 + u8(); return v; };
  const arg = info => info < 24 ? info : info === 24 ? u8() : info === 25 ? uint(2) : info === 26 ? uint(4) : info === 27 ? uint(8) : -1;
  const utf8 = new TextDecoder('utf-8');
  const bytes = n => { const b = new Uint8Array(n); for (let k = 0; k < n; k++) b[k] = s.charCodeAt(i + k) & 255; i += n; return b; };
  function item() {
    const ib = u8(), mt = ib >> 5, info = ib & 31;
    if (mt === 7) {
      if (info === 20) return false; if (info === 21) return true; if (info === 22 || info === 23) return null;
      if (info === 25) { const h = uint(2), e = (h >> 10) & 31, f = h & 1023, sg = h >> 15 ? -1 : 1; return sg * (e === 0 ? f * 2 ** -24 : e === 31 ? (f ? NaN : Infinity) : (1 + f / 1024) * 2 ** (e - 15)); }
      if (info === 26 || info === 27) { const n = info === 26 ? 4 : 8, dv = new DataView(new ArrayBuffer(n)); for (let k = 0; k < n; k++) dv.setUint8(k, u8()); return n === 4 ? dv.getFloat32(0) : dv.getFloat64(0); }
      throw new Error('CBOR simple ' + info);
    }
    const len = arg(info);
    if (len < 0) throw new Error('CBOR indefinite length not supported');
    switch (mt) {
      case 0: return len;
      case 1: return -1 - len;
      case 2: { const b = bytes(len); return String.fromCharCode.apply(null, b); }
      case 3: return utf8.decode(bytes(len));
      case 4: { const a = []; for (let k = 0; k < len; k++) a.push(item()); return a; }
      case 5: { const o = {}; for (let k = 0; k < len; k++) { const key = item(); o[key] = item(); } return o; }
      case 6: return item();   // tag: ignore it, keep the value
    }
  }
  return item();
}
MT.cborDecode = cborDecode;
// -> { realm: { itemID: { day: [low, high, listed] } } }   (gear with random suffixes merged per item ID)
MT.parseAuctionator = function parseAuctionator(text) {
  const t = MT.parseLua(text), P = t && t.AUCTIONATOR_PRICE_DATABASE;
  if (!P || typeof P !== 'object') return null;
  const out = {};
  const parts = v => { if (typeof v === 'string') return [cborDecode(v)]; if (Array.isArray(v)) return v.flatMap(parts); if (v && typeof v === 'object') { if (v.l || v.h || v.m != null) return [v]; const ks = Object.keys(v).filter(k => /^\d+$/.test(k)); return ks.length && ks.every(k => typeof v[k] === 'string' || Array.isArray(v[k]) || (v[k] && typeof v[k] === 'object')) && !Object.keys(v).some(k => /^(gr?|p|\d+)[:]/.test(k)) ? ks.sort((a, b) => a - b).flatMap(k => parts(v[k])) : [v]; } return []; };
  Object.entries(P).forEach(([realm, raw]) => {
    if (realm === '__dbversion' || !raw) return;
    let db = {};
    try { parts(raw).forEach(o => { if (o && typeof o === 'object') Object.assign(db, o); }); } catch (e) { console.warn('Auctionator realm ' + realm + ': ' + e.message); return; }
    const R = out[realm] = {};
    Object.entries(db).forEach(([key, v]) => {
      if (!v || typeof v !== 'object' || !v.h) return;
      const m = /^(?:gr?:)?(\d+)/.exec(key); if (!m) return;   // "12345", "g:12345:ilvl", "gr:12345:suffix"; pets ("p:") skipped
      const id = +m[1], D = R[id] || (R[id] = {});
      Object.keys(v.h).forEach(d => {
        const hi = +v.h[d], lo = v.l && v.l[d] != null ? +v.l[d] : hi, q = v.a && v.a[d] != null ? +v.a[d] : 0;
        if (!(hi > 0)) return;
        const e = D[d];
        if (!e) D[d] = [lo, hi, q]; else { e[0] = Math.min(e[0], lo); e[1] = Math.max(e[1], hi); e[2] += q; }
      });
    });
  });
  return out;
};
// market-only copy of someone's Midas data for importing: price history, intraday scans and item names.
// Characters, gold, bags, bank, mail, auctions, trades and net worth are left out on purpose.
MT.marketOnly = function marketOnly(db) {
  const realms = {}, intra2 = {};
  Object.entries(db.realms || {}).forEach(([scope, items]) => { const o = realms[scope] = {}; Object.entries(items || {}).forEach(([k, v]) => { if (/^\d+$/.test(k) && v && typeof v === 'object') o[k] = v; }); });
  Object.entries(db.intra2 || {}).forEach(([scope, t]) => { intra2[scope] = t; });
  return { kind: 'midas', realms, intra2, names: db.names || {} };
};
// summary of an import for the Logs tab: realms, items, first and last day
MT.importInfo = function importInfo(imp) {
  let lo = 1e9, hi = 0, items = 0; const realms = [];
  const scan = (realm, R, dayKeys) => { realms.push(realm); Object.values(R).forEach(v => { items++; dayKeys(v).forEach(d => { d = +d; if (d < lo) lo = d; if (d > hi) hi = d; }); }); };
  if (imp.kind === 'atr') Object.entries(imp.atr || {}).forEach(([r, R]) => { if (Object.keys(R).length) scan(r, R, v => Object.keys(v)); });
  else Object.entries(imp.realms || {}).forEach(([r, R]) => { if (Object.keys(R).length) scan(r, R, v => Object.keys(v).filter(k => /^\d+$/.test(k))); });
  return { realms, items, from: lo < 1e9 ? lo : null, to: hi || null };
};
// Auctionator realm names ("PvP Horde") -> our scope names ("Forever US PvP Horde")
MT.atrScope = (realm, scopes) => scopes.find(sc => sc === realm || sc.endsWith(' ' + realm)) || null;

// ---------------------------------------------------------------- analytics
const clamp = MT.clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const median = MT.median = a => { const s = [...a].sort((x, y) => x - y); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : 0; };

MT.analyze = function analyze(it, last, window = 14) {
  const cs = it.candles.filter(c => c.d > last - window);
  if (!cs.length) return null;
  const lc = cs[cs.length - 1];
  if (lc.d < last - 3) return null;
  const lp = it.pts[it.pts.length - 1];
  const cur = lp && MT.dayOfTs(lp[0]) >= lc.d ? lp[1] : lc.c;
  const fair = median(cs.map(c => c.c));
  const prevClose = cs.length >= 2 ? cs[cs.length - 2].c : lc.o;
  const d1 = prevClose ? cur / prevClose - 1 : 0;
  let slope = 0;
  if (cs.length >= 3) {
    const xs = cs.map(c => c.d), ys = cs.map(c => Math.log(c.c));
    const mx = xs.reduce((a, b) => a + b) / xs.length, my = ys.reduce((a, b) => a + b) / ys.length;
    let num = 0, den = 0; xs.forEach((x, k) => { num += (x - mx) * (ys[k] - my); den += (x - mx) ** 2; });
    slope = den ? num / den : 0;
  }
  const qs = cs.filter(c => c.q > 0).map(c => c.q);
  let supply = 0;
  if (qs.length >= 2) { const base = qs.slice(0, -1).reduce((a, b) => a + b) / (qs.length - 1); supply = base ? qs[qs.length - 1] / base - 1 : 0; }
  const qty = (lp && lp[2]) || (qs.length ? qs[qs.length - 1] : 0);
  const avgQ = qs.length ? qs.reduce((a, b) => a + b) / qs.length : 0;
  const conf = Math.min(1, cs.length / 7), vsFair = cur / fair - 1;
  const score = cur * (1 + 3 * clamp(slope, -.15, .15)) * (1 + .6 * clamp(-supply, -.5, .5)) * (1 + .5 * clamp(vsFair, -.3, .3)) * (.5 + .5 * conf);
  const heat = clamp(slope, -.15, .15) * 4 + clamp(-supply, -.5, .5) + clamp(d1, -.5, .5) * .5;
  const all = it.candles;
  return { cur, fair, prevClose, d1, slope, supply, qty, avgQ, days: cs.length, conf, vsFair, score, heat,
    hi: Math.max(...all.map(c => c.h)), lo: Math.min(...all.map(c => c.l)), spark: cs.map(c => c.c) };
};

MT.signal = function signal(m) {
  if (m.days < 3) return ['New data', 'mut'];
  if (m.slope > .03 && m.supply < -.1) return ['Strong buy-side', 'up'];
  if (m.slope > .02) return ['Rising', 'up'];
  if (m.supply < -.25) return ['Supply drying up', 'info'];
  if (m.slope < -.03 && m.supply > .25) return ['Flooded', 'dn'];
  if (m.slope < -.02) return ['Falling', 'dn'];
  if (m.vsFair > .15) return ['Above fair - sell now', 'warn'];
  if (m.vsFair < -.15) return ['Below fair - hold', 'mut'];
  return ['Steady', 'mut'];
};

// item fundamentals: [name, quality, class, subclass, vendor sell price, item level, required level]
const QUAL = ['Poor', 'Common', 'Uncommon', 'Rare', 'Epic', 'Legendary', 'Artifact', 'Heirloom'];
MT.meta = id => { const v = (window.MIDAS_NAMES || {})[id] || (window.MIDAS_ITEMS || {})[id]; return v ? { name: v[0], q: v[1], quality: QUAL[v[1]] || '', cls: v[2], sub: v[3], sell: v[4], ilvl: v[5], req: v[6] } : null; };

// moving average over candle closes
MT.sma = (cs, n) => cs.map((c, i) => i + 1 < n ? null : cs.slice(i + 1 - n, i + 1).reduce((a, x) => a + x.c, 0) / n);

// ---- technical indicators over candle closes (arrays aligned with candles; null until warmed up)
MT.ema = (vals, n) => { const k = 2 / (n + 1); let e = null; return vals.map((v, i) => { if (i + 1 < n) return null; e = e == null ? vals.slice(0, n).reduce((a, b) => a + b) / n : v * k + e * (1 - k); return e; }); };
MT.rsi = (cs, n = 14) => {
  const out = cs.map(() => null); if (cs.length <= n) return out;
  let g = 0, l = 0;
  for (let i = 1; i <= n; i++) { const d = cs[i].c - cs[i - 1].c; if (d > 0) g += d; else l -= d; }
  g /= n; l /= n; out[n] = l ? 100 - 100 / (1 + g / l) : 100;
  for (let i = n + 1; i < cs.length; i++) { const d = cs[i].c - cs[i - 1].c; g = (g * (n - 1) + Math.max(d, 0)) / n; l = (l * (n - 1) + Math.max(-d, 0)) / n; out[i] = l ? 100 - 100 / (1 + g / l) : 100; }
  return out;
};
MT.macd = cs => {
  const c = cs.map(x => x.c), e12 = MT.ema(c, 12), e26 = MT.ema(c, 26);
  const line = c.map((_, i) => e12[i] != null && e26[i] != null ? e12[i] - e26[i] : null);
  const first = line.findIndex(v => v != null), sig = line.map(() => null);
  if (first >= 0) { const s9 = MT.ema(line.slice(first), 9); s9.forEach((v, i) => sig[first + i] = v); }
  return line.map((v, i) => ({ macd: v, signal: sig[i], hist: v != null && sig[i] != null ? v - sig[i] : null }));
};
MT.boll = (cs, n = 20, k = 2) => cs.map((_, i) => {
  if (i + 1 < n) return null; const w = cs.slice(i + 1 - n, i + 1).map(x => x.c); const m = w.reduce((a, b) => a + b) / n;
  const sd = Math.sqrt(w.reduce((a, b) => a + (b - m) ** 2, 0) / n); return { mid: m, up: m + k * sd, lo: m - k * sd };
});
const stdev = a => { if (a.length < 2) return null; const m = a.reduce((x, y) => x + y) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1)); };

// everything a quote page shows: performance, ranges, volume, risk, technicals, fundamentals
MT.keyStats = function keyStats(id, S, m, IX) {
  const it = S.items[id], cs = it.candles, n = cs.length, lc = cs[n - 1], cur = m.cur;
  const closeAgo = days => { const t = cs.filter(c => c.d <= S.last - days); return t.length ? t[t.length - 1].c : null; };
  const perf = {}; [['1D', 1], ['5D', 5], ['1M', 30], ['3M', 90]].forEach(([k, d]) => { const c = closeAgo(d); perf[k] = c ? cur / c - 1 : null; });
  perf.ALL = cs[0] ? cur / cs[0].c - 1 : null;
  const win = d => cs.filter(c => c.d > S.last - d);
  const rng = d => { const w = win(d); return w.length ? [Math.min(...w.map(c => c.l)), Math.max(...w.map(c => c.h))] : null; };
  const rets = []; for (let i = 1; i < n; i++) if (cs[i].d > S.last - 30) rets.push(Math.log(cs[i].c / cs[i - 1].c));
  const vol = stdev(rets);
  let beta = null;
  const ix = IX && IX.MIDAS && IX.MIDAS.ser; if (ix) {
    const im = {}; ix.forEach(([d, v], i) => { if (i) im[d] = Math.log(v / ix[i - 1][1]); });
    const pairs = []; for (let i = 1; i < n; i++) if (cs[i].d - cs[i - 1].d === 1 && im[cs[i].d] != null) pairs.push([Math.log(cs[i].c / cs[i - 1].c), im[cs[i].d]]);
    if (pairs.length >= 4) { const mx = pairs.reduce((a, p) => a + p[1], 0) / pairs.length, my = pairs.reduce((a, p) => a + p[0], 0) / pairs.length;
      const cov = pairs.reduce((a, p) => a + (p[0] - my) * (p[1] - mx), 0), vr = pairs.reduce((a, p) => a + (p[1] - mx) ** 2, 0); beta = vr ? cov / vr : null; }
  }
  const sma = len => n >= len ? cs.slice(n - len).reduce((a, c) => a + c.c, 0) / len : null;
  const rsi = MT.rsi(cs)[n - 1], mac = MT.macd(cs)[n - 1], bb = MT.boll(cs)[n - 1];
  const atr = n >= 2 ? cs.slice(-14).reduce((a, c, i, arr) => a + (c.h - c.l), 0) / Math.min(14, n) / cur : null;
  // units that left the AH between hourly points in the last 24h (sold, cancelled or expired)
  let cleared = null; const pts = (it.apiPts || []).filter(p => p[0] > Date.now() / 1000 - 86400);
  if (pts.length >= 2) { cleared = 0; for (let i = 1; i < pts.length; i++) { const d = pts[i - 1][2] - pts[i][2]; if (d > 0) cleared += d; } }
  const book = S.book[id] || [], meta = MT.meta(id);
  const tp = (S.tape || []).filter(t => t.id === +id && t.ts > Date.now() / 1000 - 86400);
  const sold24 = tp.length ? tp.reduce((a, t) => a + t.units, 0) : null, vwap = tp.length ? tp.reduce((a, t) => a + t.value, 0) / sold24 : null;
  if (sold24 != null) cleared = sold24;
  const avgVol10 = (() => { const w = cs.slice(-10).filter(c => c.q); return w.length ? w.reduce((a, c) => a + c.q, 0) / w.length : null; })();
  // technical rating: each indicator votes buy (+1), sell (-1) or neutral
  const votes = [];
  const s7 = sma(7), s20 = sma(20);
  if (s7) votes.push(['Price vs SMA 7', cur > s7 ? 1 : -1]);
  if (s20) votes.push(['Price vs SMA 20', cur > s20 ? 1 : -1]);
  if (s7 && s20) votes.push(['SMA 7 vs SMA 20', s7 > s20 ? 1 : -1]);
  if (rsi != null) votes.push(['RSI 14', rsi < 30 ? 1 : rsi > 70 ? -1 : 0]);
  if (mac && mac.hist != null) votes.push(['MACD', mac.hist > 0 ? 1 : -1]);
  if (perf['5D'] != null) votes.push(['5-day momentum', perf['5D'] > .02 ? 1 : perf['5D'] < -.02 ? -1 : 0]);
  if (m.days >= 3) votes.push(['Supply trend', m.supply < -.1 ? 1 : m.supply > .2 ? -1 : 0]);
  votes.push(['Price vs fair', m.vsFair < -.1 ? 1 : m.vsFair > .15 ? -1 : 0]);
  const score = votes.length ? votes.reduce((a, v) => a + v[1], 0) / votes.length : 0;
  const rating = score >= .5 ? 'Strong buy' : score >= .15 ? 'Buy' : score <= -.5 ? 'Strong sell' : score <= -.15 ? 'Sell' : 'Neutral';
  return { sold24, vwap, perf, open: lc.o, dayRange: [lc.l, lc.h], r7: rng(7), r30: rng(30), rAll: [m.lo, m.hi], prevClose: m.prevClose,
    volume: m.qty, avgVol10, listedValue: m.qty * cur, cleared, daysSupply: cleared ? m.qty / cleared : null,
    vol, volAnn: vol != null ? vol * Math.sqrt(365) : null, beta, atr, rsi, mac, bb, bbPct: bb ? (cur - bb.lo) / ((bb.up - bb.lo) || 1) : null, s7, s20,
    ask: book[0] ? book[0][0] : null, askSize: book[0] ? book[0][1] : null, bookUnits: book.reduce((a, l) => a + l[1], 0), spread: book[1] ? book[1][0] / book[0][0] - 1 : null,
    vendor: meta && meta.sell ? meta.sell : null, meta, fair: m.fair, upside: m.fair / cur - 1, votes, score, rating, candles: n };
};

// ---- crafting ----------------------------------------------------------------------
const CR = () => window.MIDAS_CRAFT || { rec: [], ench: [], vend: {}, prof: {}, teach: {}, de: {} };
MT.CRAFT_PROFS = { 171: 'Alchemy', 164: 'Blacksmithing', 165: 'Leatherworking', 197: 'Tailoring', 202: 'Engineering', 185: 'Cooking', 129: 'First Aid', 186: 'Mining', 333: 'Enchanting', 40: 'Poisons' };
// crafts on a daily cooldown (transmutes, Mooncloth, salt): fine to sell, but never an unlimited cheap source of mats
MT.COOLDOWN = { 171: [12360, 7076, 7078, 7080, 7082, 12803, 12808, 3577, 6037], 197: [14342], 165: [15409] };
MT.isCooldown = (product, skill) => (MT.COOLDOWN[skill] || []).includes(product);
// cheapest way to get one unit: AH, vendor, or (up to 2 levels deep) crafting it
MT.coster = function coster(metrics, vendorDb) {
  const C = CR(), byProduct = {};
  C.rec.forEach(r => { (byProduct[r[0]] = byProduct[r[0]] || []).push(r); });
  const memo = {};
  const unit = (id, depth = 0) => {
    const key = id + ':' + depth; if (key in memo) return memo[key];
    memo[key] = null;
    const opts = [];
    const m = metrics[id]; if (m && m.qty > 0) opts.push({ v: m.cur, src: 'AH' });
    const vp = C.vend[id] || (vendorDb && vendorDb[id]); if (vp) opts.push({ v: vp, src: 'vendor' });
    if (depth < 2 && byProduct[id]) byProduct[id].forEach(r => {
      if (MT.isCooldown(r[0], r[3])) return;
      const c = matsCost(r[7], depth + 1); if (c.ok) opts.push({ v: c.total / ((r[1] + r[2]) / 2), src: 'craft' });
    });
    const best = opts.sort((a, b) => a.v - b.v)[0] || null;
    return (memo[key] = best);
  };
  const matsCost = (reagents, depth = 0) => {
    let total = 0, ok = true; const parts = [];
    reagents.forEach(([id, n]) => { const u = unit(id, depth); if (!u) { ok = false; parts.push({ id, n, unit: null }); } else { total += u.v * n; parts.push({ id, n, unit: u.v, src: u.src }); } });
    return { total, ok, parts };
  };
  return { unit, matsCost, byProduct };
};
MT.crafts = function crafts(S, metrics, vendorDb, cut = 0.05) {
  const C = CR(), K = MT.coster(metrics, vendorDb), out = [];
  C.rec.forEach(r => {
    const [product, y1, y2, skill, yellow, grey, spell, reag] = r;
    if (!MT.CRAFT_PROFS[skill]) return;
    const m = metrics[product]; if (!m) return;
    const mc = K.matsCost(reag); if (!mc.ok) return;
    const yieldAvg = (y1 + y2) / 2, revenue = m.cur * yieldAvg * (1 - cut), profit = revenue - mc.total;
    const known = (S.crafters || []).filter(c => c.items[product]).map(c => c.name);
    const liq = Math.min(1, (m.avgQ || 0) / 10);   // how readily it sells: thin markets count for less
    out.push({ id: product, spell, skill, prof: MT.CRAFT_PROFS[skill], yellow, grey, yieldAvg, cost: mc.total, parts: mc.parts, revenue, profit, roi: mc.total ? profit / mc.total : 0, m, known,
      cd: MT.isCooldown(product, skill), best: profit > 0 ? profit * (0.25 + 0.75 * liq) * (0.5 + 0.5 * m.conf) : profit });
  });
  // one row per product: keep the cheapest recipe
  const best = {}; out.forEach(c => { if (!best[c.id] || c.cost < best[c.id].cost) best[c.id] = c; });
  return Object.values(best);
};
// enchant mat costs (for pricing enchanting services); names come from the Formula items that teach them
MT.enchants = function enchants(S, metrics, vendorDb, names, enchNames) {
  const C = CR(), K = MT.coster(metrics, vendorDb), bySpell = {};
  Object.entries(C.teach).forEach(([item, spell]) => { const n = names[item]; if (n && /^Formula: /.test(n)) bySpell[spell] = n.replace(/^Formula: /, ''); });
  return C.ench.map(([spell, skill, yellow, grey, reag]) => {
    const mc = K.matsCost(reag);
    const nm = (enchNames && enchNames[spell]) || (window.MIDAS_SPELLS || {})[spell] || bySpell[spell];
    return { spell, name: nm || ('WoW Forever enchant (skill ' + yellow + ')'), named: !!nm, yellow, cost: mc.ok ? mc.total : null, parts: mc.parts, known: (S.crafters || []).filter(c => c.ench[spell]).map(c => c.name) };
  });
};
// disenchant finder: gear on the AH whose expected disenchant value beats its price
MT.disenchants = function disenchants(S, metrics, vendorDb, cut = 0.05) {
  const C = CR(), K = MT.coster(metrics, vendorDb), out = [];
  Object.entries(S.book).forEach(([id, levels]) => {
    const meta = MT.meta(id); if (!meta || !levels.length) return;
    if (!/^(Armor|Weapon)$/.test(meta.cls) || meta.q < 2 || meta.q > 4) return;
    const band = (C.de[meta.q] || []).find(b => meta.ilvl >= b[0] && meta.ilvl <= b[1]); if (!band) return;
    const swap = meta.cls === 'Weapon' && meta.q === 2 && band[2].length >= 2;
    let value = 0, ok = true; const res = [];
    band[2].forEach((r, i) => {
      const chance = swap && i < 2 ? band[2][1 - i][1] : r[1], avg = (r[2] + r[3]) / 2, u = K.unit(r[0]);
      if (!u) { ok = false; return; } value += chance * avg * u.v; res.push({ id: r[0], chance, lo: r[2], hi: r[3], unit: u.v });
    });
    if (!ok) return;
    const net = value * (1 - cut);
    let units = 0, cost = 0; for (const [p, q] of levels) { if (p >= net) break; units += q; cost += p * q; }
    if (!units) return;
    out.push({ id: +id, ask: levels[0][0], value: net, units, cost, profit: units * net - cost, roi: (units * net - cost) / cost, res, meta });
  });
  return out.sort((a, b) => b.profit - a.profit);
};

// the "universe": items liquid enough to show in movers, ticker and screens (set in the UNIV menu)
MT.universe = { minPrice: 1, minListed: 10, minDays: 2 };   // price in silver
MT.inU = m => m && m.cur >= MT.universe.minPrice * 100 && m.qty >= MT.universe.minListed && m.days >= MT.universe.minDays;

// market breadth and movers for the overview page
MT.breadth = (metrics) => {
  let adv = 0, dec = 0, unch = 0, hi = 0, lo = 0, cap = 0;
  Object.values(metrics).forEach(m => { if (!MT.inU(m)) return; if (m.d1 > .005) adv++; else if (m.d1 < -.005) dec++; else unch++; if (m.cur >= m.hi) hi++; if (m.cur <= m.lo) lo++; cap += m.cur * m.qty; });
  return { adv, dec, unch, hi, lo, cap };
};

// chain-linked sector indices (base 100) over the last `span` days
MT.indices = function indices(S, span = 30) {
  const groups = {};
  Object.keys(CAT).forEach(id => {
    const it = S.items[id]; if (!it) return;
    const sec = MT.sector(id); [sec, 'MIDAS'].forEach(g => (groups[g] = groups[g] || []).push(it));
  });
  const out = {};
  Object.entries(groups).forEach(([g, items]) => {
    // daily moves are capped at ~2x per item, so one mispriced listing (1c -> 30g) can't swing a whole index
    const start = S.last - span;
    const byDay = items.map(it => { const m = {}; it.candles.forEach(c => { if (c.d >= start) m[c.d] = c.c; }); return m; });
    let v = 100; const ser = [];
    for (let d = start; d <= S.last; d++) {
      let sum = 0, n = 0;
      byDay.forEach(m => { if (m[d] && m[d - 1]) { sum += clamp(Math.log(m[d] / m[d - 1]), -0.7, 0.7); n++; } else if (m[d] && !m[d - 1]) { /* carried */ } });
      const has = byDay.some(m => m[d]);
      if (!has) continue;
      if (n) v *= Math.exp(sum / n);
      ser.push([d, v]);
    }
    if (ser.length) {
      const last = ser[ser.length - 1][1], prev = ser.length > 1 ? ser[ser.length - 2][1] : last;
      out[g] = { v: last, chg: last / prev - 1, ser, n: items.length };
    }
  });
  return out;
};

// flips: buy listings well under fair, relist at fair minus the 5% AH cut
MT.flips = function flips(S, metrics, opt = {}) {
  const cut = 0.05, minRoi = opt.minRoi ?? 0.12;
  const out = [];
  Object.entries(S.book).forEach(([id, levels]) => {
    const m = metrics[id]; if (!m || m.days < 3 || !levels.length || m.fair < 100) return;
    const sell = m.fair * (1 - cut);
    const cap = Math.max(1, Math.round(m.avgQ * 0.25));     // don't buy more than ~a quarter of normal supply
    let units = 0, cost = 0;
    for (const [p, q] of levels) {
      if (p * (1 + minRoi) > sell) break;
      const take = Math.min(q, cap - units); if (take <= 0) break;
      units += take; cost += take * p;
    }
    if (!units) return;
    const profit = units * sell - cost;
    out.push({ id: +id, units, cost, profit, roi: profit / cost, buyAt: levels[0][0], sellAt: m.fair, conf: m.conf });
  });
  return out.sort((a, b) => b.profit - a.profit);
};

// ---------------------------------------------------------------- trading tools
// recent daily stats from candles: 30-day average market value and units sold per day (7 days)
MT.recent = function recent(it, last) {
  const cs = (it && it.candles) || [];
  const c30 = cs.filter(c => c.d > last - 30 && c.d <= last), c7 = cs.filter(c => c.d > last - 7 && c.d <= last);
  const avg30 = c30.length ? c30.reduce((a, c) => a + (c.mv || c.c), 0) / c30.length : null;
  const sold7 = c7.reduce((a, c) => a + (c.sold || 0), 0), soldDays = c7.filter(c => c.sold != null).length;
  return { avg30, days30: c30.length, sold7, perDay: soldDays ? sold7 / Math.max(soldDays, 1) : null };
};

// what to relist an undercut auction at: 1c under the cheapest competitor, but never below the vendor
// price and never chasing a competitor more than 20% under fair value (wait for them to sell out instead)
MT.relist = function relist(a, metrics) {
  const m = metrics[a.id], meta = MT.meta(a.id), floor = Math.max(meta && meta.sell ? Math.ceil(meta.sell / 0.95) : 1, 1);
  if (!a.best || a.best >= a.price) return { action: 'ok' };
  const fair = m ? m.fair : null;
  if (fair && a.best < fair * 0.8) return { action: 'wait', why: 'cheapest is ' + Math.round((1 - a.best / fair) * 100) + '% under fair - let it sell out' };
  const at = Math.max(a.best - 1, floor);
  if (at >= a.price) return { action: 'ok' };
  if (at === floor && a.best - 1 < floor) return { action: 'wait', why: 'undercut is below vendor price' };
  return { action: 'relist', at };
};

// restock: crafts you know that sell, how many to make to cover `days` of sales, and the mats to buy
MT.restock = function restock(S, metrics, crafts, days = 2, bookOf) {
  const plan = [], need = {};
  crafts.filter(c => c.known.length && c.profit > 0 && !c.cd).forEach(c => {
    const r = MT.recent(S.items[c.id], S.last), rate = r.perDay;
    if (!rate || rate <= 0) return;
    const have = (S.hold[c.id] || {}).qty || 0, target = Math.ceil(rate * days), short = target - have;
    if (short <= 0) return;
    const n = Math.ceil(short / c.yieldAvg);
    plan.push({ id: c.id, rate, have, target, crafts: n, make: Math.round(n * c.yieldAvg), profit: c.profit * n, per: c.profit, known: c.known, parts: c.parts });
    c.parts.forEach(p => { need[p.id] = (need[p.id] || 0) + p.n * n; });
  });
  const buy = Object.entries(need).map(([id, units]) => {
    const have = (S.hold[id] || {}).qty || 0, toBuy = Math.max(0, units - have);
    let cost = 0, got = 0; const lv = bookOf ? bookOf(+id) : [];
    for (const [p, q] of lv) { if (got >= toBuy) break; const t = Math.min(q, toBuy - got); got += t; cost += t * p; }
    const m = metrics[id], vend = CR().vend[id];
    if (got < toBuy) { const u = vend || (m && m.cur) || 0; cost += (toBuy - got) * u; }
    return { id: +id, units, have, toBuy, cost, src: vend && (!m || vend <= m.cur) ? 'vendor' : 'AH', short: got < toBuy && !vend };
  }).filter(b => b.units > 0).sort((a, b) => b.cost - a.cost);
  return { plan: plan.sort((a, b) => b.profit - a.profit), buy };
};

// trading report from the Midas trade log: realized profit per sale against your average buy cost
let nameIdx = null;   // item name -> ID, for trade-log entries Midas saved without an item ID
MT.idByName = n => { if (!n) return null; if (!nameIdx) { nameIdx = {}; [window.MIDAS_ITEMS, window.MIDAS_NAMES].forEach(src => Object.entries(src || {}).forEach(([id, v]) => { if (v && v[0] && !nameIdx[v[0]]) nameIdx[v[0]] = +id; })); } return nameIdx[n] || null; };
MT.report = function report(S, from, to) {
  const T = (S.trades || []).map(t => t.id ? t : Object.assign({}, t, { id: MT.idByName(t.name) || ('n:' + (t.name || '?')) })), cost = {};
  T.forEach(t => { if (t.kind === 'bought' && t.count > 0 && t.gross > 0) { const c = cost[t.id] || (cost[t.id] = { u: 0, g: 0 }); c.u += t.count; c.g += t.gross; } });
  const avg = id => cost[id] ? cost[id].g / cost[id].u : null;
  const inP = t => t.ts >= from && t.ts < to;
  const sales = T.filter(t => t.kind === 'sold' && inP(t)).map(t => {
    const a = avg(t.id), basis = a != null ? a * t.count : 0, net = t.net != null ? t.net : t.gross - (t.fee || 0);
    return { ts: t.ts, id: t.id, name: t.name, count: t.count, gross: t.gross, fee: t.fee || 0, net, basis, farmed: a == null, profit: net - basis, char: (t.char || '').split('-')[0] };
  });
  const buys = T.filter(t => t.kind === 'bought' && inP(t));
  const byItem = {};
  sales.forEach(s => { const b = byItem[s.id] || (byItem[s.id] = { id: s.id, name: s.name, units: 0, n: 0, net: 0, basis: 0, profit: 0, farmed: s.farmed }); b.units += s.count; b.n++; b.net += s.net; b.basis += s.basis; b.profit += s.profit; });
  const byCat = {};
  Object.values(byItem).forEach(b => { const mt = MT.meta(b.id), k = mt ? (mt.cls || 'Other') : 'Other'; const c = byCat[k] || (byCat[k] = { cat: k, units: 0, net: 0, profit: 0, items: 0 }); c.units += b.units; c.net += b.net; c.profit += b.profit; c.items++; });
  const sum = f => sales.reduce((a, s) => a + f(s), 0);
  return {
    sales, byItem: Object.values(byItem), byCat: Object.values(byCat),
    tot: { gross: sum(s => s.gross), fee: sum(s => s.fee), net: sum(s => s.net), basis: sum(s => s.basis), profit: sum(s => s.profit), n: sales.length,
      spentAH: buys.filter(b => b.src !== 'vendor').reduce((a, b) => a + b.gross, 0), spentVendor: buys.filter(b => b.src === 'vendor').reduce((a, b) => a + b.gross, 0),
      returned: T.filter(t => t.kind === 'returned' && inP(t)).length },
  };
};

// positions from holdings + your AH buy log
MT.positions = function positions(S, metrics) {
  const buys = {};
  S.trades.forEach(t => { if (t.kind === 'bought' && t.count > 0 && t.gross > 0) { const b = buys[t.id] || (buys[t.id] = { u: 0, c: 0 }); b.u += t.count; b.c += t.gross; } });
  const out = [];
  Object.entries(S.hold).forEach(([id, h]) => {
    const m = metrics[id]; if (!m) return;
    const b = buys[id]; const avg = b ? b.c / b.u : null;
    const value = h.qty * m.cur, net = value * 0.95;
    out.push({ id: +id, qty: h.qty, where: h.where, avg, cost: avg != null ? avg * h.qty : null, value, net,
      pnl: avg != null ? net - avg * h.qty : null, day: h.qty * (m.cur - m.prevClose), m });
  });
  return out.sort((a, b) => b.value - a.value);
};
})();
