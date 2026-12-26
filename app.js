/* Olho na Rua: nota de exposição por trecho e por horário, rota a pé de ida e volta.
   Dados: data.json (ruas do OpenStreetMap já recortadas em trechos, com o entorno de cada um). */
(function () {
'use strict';

// ---------------------------------------------------------------- constantes do modelo
var TZ = -3;                       // Rio, sem horário de verão
var LAT = -23.02, LON = -43.47;    // para o cálculo do sol
var LV_COL = ['#0aac23', '#fbb315', '#f18a59', '#dc3c3d'];
var LV_NAME = ['baixa', 'moderada', 'alta', 'muito alta'];
var TH = [0.3, 0.5, 0.7];
var BETA = [0, 3, 10];             // quanto a rota paga para fugir de exposição: curta, equilibrada, protegida
var AVOID_MULT = 40;
var CLS_NAME = ['Avenida principal', 'Avenida', 'Rua coletora', 'Rua residencial', 'Rua de trânsito calmo', 'Via de serviço',
  'Calçadão', 'Passagem de pedestre', 'Ciclovia', 'Trilha', 'Estrada de terra', 'Escadaria'];
var CLSFLOW = [0.6, 0.8, 0.6, 0.25, 0.25, 0.12, 0.5, 0.2, 0.3, 0.08, 0.03, 0.1];
var DARKCLS = [0.25, 0.3, 0.4, 0.5, 0.5, 0.65, 0.4, 0.7, 0.5, 0.85, 0.95, 0.8];
var MOTOCLS = [0.5, 0.7, 0.85, 1, 0.9, 0.8, 0, 0, 0, 0, 0.6, 0];
var WCLASS = [2, 2, 2, 1, 1, 0, 1, 0, 0, 0, 0, 0];
var C_FLOW_WD = [[0, .06], [4, .04], [5, .25], [6, .6], [7, .9], [9, .9], [10, .8], [16, .8], [17, 1], [19, 1], [20, .8], [21, .6], [22, .4], [23, .2], [24, .06]];
var C_FLOW_WE = [[0, .1], [4, .04], [6, .3], [7, .55], [8, .75], [12, .85], [18, .85], [20, .7], [22, .45], [23, .25], [24, .1]];
var C_SHOP = [[0, 0], [7.5, 0], [9, 1], [19, 1], [21, .15], [22, 0], [24, 0]];
var C_FOOD = [[0, .15], [1, 0], [10.5, 0], [12, 1], [15, 1], [16, .6], [18, .6], [19, 1], [22.5, 1], [24, .15]];
var C_GYM = [[0, 0], [5.5, 0], [6.5, 1], [21.5, 1], [22.5, 0], [24, 0]];
var C_SCH = [[0, 0], [6.5, 0], [7, 1], [8, .4], [11.5, .4], [12, 1], [13, .6], [16.5, .4], [17, 1], [18.5, .3], [22, .2], [22.5, 0], [24, 0]];
var C_BEACH = [[0, .05], [4.5, .05], [5.5, .4], [6.5, 1], [10, 1], [16, .9], [18, .8], [19, .6], [20, .45], [21, .3], [22, .18], [23, .08], [24, .05]];
var EXAMPLE = [-23.0125, -43.4630];
var DOW = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
var LS_KEY = 'caminho-praia-v1';

function pw(c, h) {
  for (var i = 1; i < c.length; i++) if (h <= c[i][0]) {
    var a = c[i - 1], b = c[i];
    return a[1] + (b[1] - a[1]) * (h - a[0]) / (b[0] - a[0] || 1);
  }
  return c[c.length - 1][1];
}
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function $(id) { return document.getElementById(id); }
function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
function hhmm(min) { min = ((Math.round(min) % 1440) + 1440) % 1440; var h = Math.floor(min / 60), m = min % 60; return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m; }
function km(m) { return m < 1000 ? Math.round(m / 10) * 10 + ' m' : (m / 1000).toFixed(1).replace('.', ',') + ' km'; }
function lvOf(r) { return r < TH[0] ? 0 : r < TH[1] ? 1 : r < TH[2] ? 2 : 3; }
function norm(s) { return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }

// ---------------------------------------------------------------- tempo e sol
function rioToday() { var d = new Date(Date.now() + TZ * 3600e3); return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), min: d.getUTCHours() * 60 + d.getUTCMinutes() }; }
function sunElev(ms) {
  var rad = Math.PI / 180, d = (ms / 1000 - 946728000) / 86400;
  var g = (357.529 + 0.98560028 * d) * rad, q = 280.459 + 0.98564736 * d;
  var L = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * rad, e = (23.439 - 0.00000036 * d) * rad;
  var ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L));
  var gmst = (18.697374558 + 24.06570982441908 * d) % 24;
  var ha = (gmst * 15 + LON) * rad - ra;
  return Math.asin(Math.sin(LAT * rad) * Math.sin(dec) + Math.cos(LAT * rad) * Math.cos(dec) * Math.cos(ha)) / rad;
}
function msFor(day, min) { var t = rioToday(); return Date.UTC(t.y, t.m, t.d + day, 0, min) - TZ * 3600e3; }
function ctxFor(day, min) {
  var ms = msFor(day, min), loc = new Date(ms + TZ * 3600e3);
  var elev = sunElev(ms);
  return { h: loc.getUTCHours() + loc.getUTCMinutes() / 60, dow: loc.getUTCDay(), night: clamp((2 - elev) / 8, 0, 1) };
}
function sunTimes(day) {
  var rise = null, set = null, prev = sunElev(msFor(day, 0));
  for (var m = 2; m < 1440; m += 2) {
    var e = sunElev(msFor(day, m));
    if (prev < -0.83 && e >= -0.83) rise = m;
    if (prev >= -0.83 && e < -0.83) set = m;
    prev = e;
  }
  return { rise: rise, set: set };
}

// ---------------------------------------------------------------- estado
var state = {
  home: null, dest: null,          // [lat, lon]; dest null = melhor acesso automático
  profile: 2, stay: 60, wI: 100, wD: 100, wM: 100, wG: 100, vel: 48,
  marks: [],                       // [x, y, tipo] no ponto médio do trecho; tipo A, N ou T
  ts: 0,                           // quando a pessoa mexeu pela última vez (0 = nada salvo ainda)
  now: true, min: 0, day: 0        // horário: só vale na sessão
};
function persistObj(withUi) {
  var o = { home: state.home, dest: state.dest, profile: state.profile, stay: state.stay, wI: state.wI, wD: state.wD, wM: state.wM, wG: state.wG, vel: state.vel, marks: state.marks, ts: state.ts };
  if (withUi) { o.now = state.now; o.min = state.min; o.day = state.day; }
  return o;
}
function adopt(o) {
  if (!o || typeof o !== 'object') return;
  var okPt = function (p) { return Array.isArray(p) && p.length === 2 && isFinite(p[0]) && isFinite(p[1]); };
  if (okPt(o.home)) state.home = [+o.home[0], +o.home[1]]; else if (o.home === null) state.home = null;
  if (okPt(o.dest)) state.dest = [+o.dest[0], +o.dest[1]]; else if (o.dest === null) state.dest = null;
  ['profile', 'stay', 'wI', 'wD', 'wM', 'wG', 'vel', 'ts'].forEach(function (k) { if (isFinite(o[k])) state[k] = +o[k]; });
  state.profile = clamp(Math.round(state.profile), 0, 2);
  if (Array.isArray(o.marks)) state.marks = o.marks.filter(function (m) { return Array.isArray(m) && m.length === 3 && 'ANT'.indexOf(m[2]) >= 0; }).slice(0, 4000);
  if (typeof o.now === 'boolean') { state.now = o.now; if (isFinite(o.min)) state.min = +o.min; if (isFinite(o.day)) state.day = clamp(+o.day, 0, 6); }
}

// ---------------------------------------------------------------- armazenamento (conta, com reserva no aparelho)
var cloud = { ref: null, ready: false, busy: false, dirty: false };
var localOk = false;
function setSave() {
  var t = cloud.ref && cloud.ready ? 'salvo na sua conta' : localOk ? 'salvo neste aparelho' : 'sem salvar';
  if (!state.ts) t = cloud.ref && cloud.ready ? 'salva na sua conta' : localOk ? 'salva neste aparelho' : 'não salva';
  $('saveState').textContent = t;
}
function loadLocal() { try { var s = localStorage.getItem(LS_KEY); localOk = true; if (s) adopt(JSON.parse(s)); } catch (e) { localOk = false; } }
function saveLocal() { try { localStorage.setItem(LS_KEY, JSON.stringify(persistObj(false))); localOk = true; } catch (e) { localOk = false; } }
function cloudSave() {
  if (!cloud.ref || !cloud.ready) return;
  if (cloud.busy) { cloud.dirty = true; return; }
  cloud.busy = true; cloud.dirty = false;
  cloud.ref.set({ ts: state.ts, json: JSON.stringify(persistObj(false)) }).catch(function () { cloud.ref = null; setSave(); })
    .then(function () { cloud.busy = false; if (cloud.dirty) cloudSave(); });
}
var saveT = 0;
function touch() { state.ts = Date.now(); saveLocal(); clearTimeout(saveT); saveT = setTimeout(cloudSave, 1200); setSave(); }
function initCloud() {
  if (!window.claude || !window.claude.use) return;
  Promise.all([window.claude.use('user'), window.claude.use('db')]).then(function (r) {
    var user = r[0], db = r[1];
    if (!user || !db) return null;
    return user.id().then(function (uid) {
      if (!uid) return;
      cloud.ref = db.doc('data/users/' + uid + '/estado');
      cloud.ref.onSnapshot(function (snap) {
        if (snap.metadata.hasPendingWrites) return;
        var d = snap.exists ? snap.data() : null;
        if (d && d.ts > state.ts && typeof d.json === 'string') {
          try { adopt(JSON.parse(d.json)); saveLocal(); if (ready) afterAdopt(); } catch (e) { /* documento ilegível: fica o local */ }
        }
        if (!snap.metadata.fromCache) {
          var first = !cloud.ready; cloud.ready = true; setSave();
          if (first && state.ts && (!d || !(d.ts >= state.ts))) cloudSave();
        }
      }, function () { cloud.ref = null; cloud.ready = false; setSave(); });
    });
  }).catch(function () { });
}

// ---------------------------------------------------------------- dados
var D = {}, NN, NE, bbox;
var NLAT, NLON, NMX, NMY;                // nós
var EA, EB, EL, EC, ENAME, ESEQ, ELIT, EFL, EGM, ELL, EBB;   // trechos
var F = {};                              // colunas do entorno
var NAMES, isBeach, HAS_CN = false, HAS_ML = false;
var off, adjE, adjN;
var grid = new Map(), stamp, stampN = 0;
var POLY = {}, POIS = [];
var R, COMP, FCG;                        // nota por trecho no horário mostrado; COMP guarda as 5 partes; FCG = peso dos tiroteios por perto (0 a 1)
var markOf;                              // Uint8Array por trecho: 0 nada, 1 A, 2 N, 3 T
var ready = false;

function mx(lon) { return (lon + 180) / 360; }
function my(lat) { var p = lat * Math.PI / 180; return (1 - Math.log(Math.tan(p) + 1 / Math.cos(p)) / Math.PI) / 2; }
function toLL(x, y) { return [bbox[0] + y / 1e5, bbox[1] + x / 1e5]; }

function prepare(recs) {
  recs.forEach(function (r) { D[r.k] = r.k === 'meta' ? r : r.v; });
  bbox = D.meta.bbox; NN = D.meta.n_nodes; NE = D.meta.n_edges;
  NLAT = new Float64Array(NN); NLON = new Float64Array(NN); NMX = new Float64Array(NN); NMY = new Float64Array(NN);
  var i, e, ll;
  for (i = 0; i < NN; i++) { ll = toLL(D.nodes[2 * i], D.nodes[2 * i + 1]); NLAT[i] = ll[0]; NLON[i] = ll[1]; NMX[i] = mx(ll[1]); NMY[i] = my(ll[0]); }
  EA = Int32Array.from(D.e_a); EB = Int32Array.from(D.e_b); EL = Float32Array.from(D.e_l); EC = Uint8Array.from(D.e_c);
  ENAME = Int32Array.from(D.e_n); ESEQ = Int32Array.from(D.e_s); ELIT = Int8Array.from(D.e_lit); EFL = Uint8Array.from(D.e_fl);
  ['shop', 'food', 'c24', 'gym', 'sch', 'gate', 'bus', 'bld', 'apt', 'vac', 'wat', 'park'].forEach(function (k) { F[k] = Float32Array.from(D['e_' + k]); });
  // colunas do cadastro de endereços do Censo 2022 (IBGE); se o data.json for antigo, ficam zeradas
  HAS_CN = !!D.meta.cnefe;
  // postes de luz detectados em fotos de rua (Mapillary): quantidade por trecho e quanto do trecho foi fotografado (0 a 10)
  HAS_ML = !!D.meta.mapillary;
  ['mln', 'mlc', 'l12', 'lpd'].forEach(function (k) { F[k] = D['e_' + k] ? Float32Array.from(D['e_' + k]) : new Float32Array(NE); });
  ['cdom', 'cport', 'cshop', 'cfood', 'cc24', 'cgym', 'csch', 'cobra', 'clot', 'cdead'].forEach(function (k) { F[k] = D['e_' + k] ? Float32Array.from(D['e_' + k]) : new Float32Array(NE); });
  NAMES = D.names;
  EGM = new Array(NE); ELL = new Array(NE); EBB = new Float64Array(NE * 4);
  var deg = new Int32Array(NN + 1);
  for (e = 0; e < NE; e++) {
    var g = D.e_g[e], n = g.length / 2 + 2, m = new Float64Array(n * 2), lls = new Array(n);
    lls[0] = [NLAT[EA[e]], NLON[EA[e]]]; m[0] = NMX[EA[e]]; m[1] = NMY[EA[e]];
    for (i = 0; i < g.length / 2; i++) { ll = toLL(g[2 * i], g[2 * i + 1]); lls[i + 1] = ll; m[2 * i + 2] = mx(ll[1]); m[2 * i + 3] = my(ll[0]); }
    lls[n - 1] = [NLAT[EB[e]], NLON[EB[e]]]; m[2 * n - 2] = NMX[EB[e]]; m[2 * n - 1] = NMY[EB[e]];
    EGM[e] = m; ELL[e] = lls;
    var x0 = 1, y0 = 1, x1 = 0, y1 = 0;
    for (i = 0; i < n; i++) { if (m[2 * i] < x0) x0 = m[2 * i]; if (m[2 * i] > x1) x1 = m[2 * i]; if (m[2 * i + 1] < y0) y0 = m[2 * i + 1]; if (m[2 * i + 1] > y1) y1 = m[2 * i + 1]; }
    EBB[4 * e] = x0; EBB[4 * e + 1] = y0; EBB[4 * e + 2] = x1; EBB[4 * e + 3] = y1;
    for (var cx = Math.floor(x0 * 32768); cx <= Math.floor(x1 * 32768); cx++) for (var cy = Math.floor(y0 * 32768); cy <= Math.floor(y1 * 32768); cy++) {
      var key = cx * 65536 + cy, arr = grid.get(key); if (!arr) grid.set(key, arr = []); arr.push(e);
    }
    deg[EA[e] + 1]++; deg[EB[e] + 1]++;
  }
  off = new Int32Array(NN + 1); for (i = 0; i < NN; i++) off[i + 1] = off[i] + deg[i + 1];
  adjE = new Int32Array(2 * NE); adjN = new Int32Array(2 * NE); var fill = off.slice(0, NN);
  for (e = 0; e < NE; e++) { adjE[fill[EA[e]]] = e; adjN[fill[EA[e]]++] = EB[e]; adjE[fill[EB[e]]] = e; adjN[fill[EB[e]]++] = EA[e]; }
  isBeach = new Uint8Array(NN); D.beach_nodes.forEach(function (n) { isBeach[n] = 1; });
  stamp = new Int32Array(NE); R = new Float32Array(NE); COMP = new Float32Array(NE * NC); FCG = new Float32Array(NE); markOf = new Uint8Array(NE);
  ['sea', 'beach', 'water', 'wild', 'park'].forEach(function (k) {
    POLY[k] = D['poly_' + k].map(function (rings) {
      var bb = [1, 1, 0, 0];
      var rs = rings.map(function (r) {
        var a = new Float64Array(r.length);
        for (var j = 0; j < r.length; j += 2) { var p = toLL(r[j], r[j + 1]); a[j] = mx(p[1]); a[j + 1] = my(p[0]); if (a[j] < bb[0]) bb[0] = a[j]; if (a[j] > bb[2]) bb[2] = a[j]; if (a[j + 1] < bb[1]) bb[1] = a[j + 1]; if (a[j + 1] > bb[3]) bb[3] = a[j + 1]; }
        return a;
      });
      return { rings: rs, bb: bb };
    });
  });
  POLY.canal = D.lines_canal.map(function (r) { var a = new Float64Array(r.length); for (var j = 0; j < r.length; j += 2) { var p = toLL(r[j], r[j + 1]); a[j] = mx(p[1]); a[j + 1] = my(p[0]); } return a; });
  POIS = D.pois.map(function (p) { var q = toLL(p[0], p[1]); return { x: mx(q[1]), y: my(q[0]), cat: p[2], name: String(p[3]) }; });
  D.e_g = null; D.nodes = null;
}

function gather(x0, y0, x1, y1) {       // trechos cujas células tocam o retângulo (mercator)
  var out = []; stampN++;
  for (var cx = Math.floor(x0 * 32768); cx <= Math.floor(x1 * 32768); cx++) for (var cy = Math.floor(y0 * 32768); cy <= Math.floor(y1 * 32768); cy++) {
    var arr = grid.get(cx * 65536 + cy); if (!arr) continue;
    for (var i = 0; i < arr.length; i++) { var e = arr[i]; if (stamp[e] !== stampN) { stamp[e] = stampN; if (EBB[4 * e] <= x1 && EBB[4 * e + 2] >= x0 && EBB[4 * e + 1] <= y1 && EBB[4 * e + 3] >= y0) out.push(e); } }
  }
  return out;
}
function nearestEdge(lat, lon, maxMerc) {
  var px = mx(lon), py = my(lat), best = -1, bd = maxMerc * maxMerc;
  var c = gather(px - maxMerc, py - maxMerc, px + maxMerc, py + maxMerc);
  for (var i = 0; i < c.length; i++) {
    var m = EGM[c[i]];
    for (var j = 0; j + 3 < m.length; j += 2) {
      var ax = m[j], ay = m[j + 1], bx = m[j + 2], by = m[j + 3], dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
      var t = l2 ? clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1) : 0, qx = ax + t * dx - px, qy = ay + t * dy - py, d = qx * qx + qy * qy;
      if (d < bd) { bd = d; best = c[i]; }
    }
  }
  return best;
}
function nearestNode(lat, lon) {
  var e = nearestEdge(lat, lon, 400 / 4.0e7), px = mx(lon), py = my(lat);
  if (e >= 0) { var a = EA[e], b = EB[e]; return Math.hypot(NMX[a] - px, NMY[a] - py) <= Math.hypot(NMX[b] - px, NMY[b] - py) ? a : b; }
  var best = 0, bd = Infinity;
  for (var i = 0; i < NN; i++) { var d = (NMX[i] - px) * (NMX[i] - px) + (NMY[i] - py) * (NMY[i] - py); if (d < bd) { bd = d; best = i; } }
  return best;
}
function edgeMid(e) { var l = ELL[e], a = l[Math.floor((l.length - 1) / 2)], b = l[Math.ceil((l.length - 1) / 2)]; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; }
function edgeName(e) { return ENAME[e] >= 0 ? NAMES[ENAME[e]] : CLS_NAME[EC[e]] + ' sem nome'; }

function applyMarks() {
  markOf.fill(0);
  state.marks.forEach(function (m) {
    var ll = toLL(m[0], m[1]), e = nearestEdge(ll[0], ll[1], 25 / 4.0e7);
    if (e >= 0) markOf[e] = m[2] === 'A' ? 1 : m[2] === 'N' ? 2 : 3;
  });
}
function marksFromArray() {
  var out = [];
  for (var e = 0; e < NE; e++) if (markOf[e]) { var m = edgeMid(e); out.push([Math.round((m[1] - bbox[1]) * 1e5), Math.round((m[0] - bbox[0]) * 1e5), 'ANT'[markOf[e] - 1]]); }
  state.marks = out;
}

// ---------------------------------------------------------------- nota de exposição
// postes por 100 m; a contagem inclui 18 m além de cada ponta do trecho
function lampDens(e) { return F.mln[e] * 100 / (EL[e] + 36); }
var NC = 5, FC_GAIN = 0.6;                // partes da nota; quanto um trecho cercado de tiroteios sobe (fração do que falta até 100)
function computeR(ctx, out, comp) {
  var h = ctx.h, we = ctx.dow === 0 || ctx.dow === 6, sun = ctx.dow === 0, night = ctx.night;
  var flow = pw(we ? C_FLOW_WE : C_FLOW_WD, h);
  var shopF = pw(C_SHOP, h) * (sun ? 0.45 : (ctx.dow === 6 && h > 14 ? 0.75 : 1));
  var foodF = Math.min(1, pw(C_FOOD, h) * (we ? 1.1 : 1)), gymF = pw(C_GYM, h) * (sun ? 0.5 : 1), schF = we ? 0 : pw(C_SCH, h);
  var beachF = Math.min(1.2, pw(C_BEACH, h) * (we ? 1.15 : 1));
  var wI = state.wI / 100, wD = state.wD / 100, wM = state.wM / 100, wG = state.wG / 100;
  var dayI = 0.7 + 0.3 * night, dayM = 0.6 + 0.4 * night, dayT = 0.55 + 0.45 * night;
  for (var e = 0; e < NE; e++) {
    var c = EC[e], fl = EFL[e], orla = fl & 8 ? 1 : 0;
    // comércio: vale a fonte que enxergou mais (mapa ou Censo); moradia e portaria vêm do Censo quando ele existe
    var shop = Math.max(F.shop[e], F.cshop[e]), food = Math.max(F.food[e], F.cfood[e]), c24 = Math.max(F.c24[e], F.cc24[e]);
    var gym = Math.max(F.gym[e], F.cgym[e]), sch = Math.max(F.sch[e], F.csch[e]);
    var port = Math.max(Math.min(F.gate[e], 4), Math.min(F.cport[e], 4));
    var res = HAS_CN ? 0.6 * (1 - Math.exp(-F.cdom[e] / 30)) * (0.4 + 0.6 * flow)
      : Math.min(F.apt[e], 5) * 0.12 + Math.min(F.bld[e], 12) * 0.025 * (0.5 + 0.5 * flow);
    var E = shop * 0.45 * shopF + food * 0.55 * foodF + c24 * 0.8 + gym * 0.4 * gymF + sch * 0.5 * schF
      + port * 0.3 + res + Math.min(F.cobra[e], 3) * 0.12 * shopF
      + F.bus[e] * 0.3 * flow + CLSFLOW[c] * flow + orla * 1.3 * beachF + (fl & 16 ? 0.5 : 0) + (fl & 32 ? 0.4 * beachF : 0);
    var A = 1 - Math.exp(-E);
    var vac = Math.min(1, F.vac[e] / 10 + F.park[e] / 10 * (0.2 + 0.6 * night)
      + Math.min(F.clot[e], 2) * 0.25 + Math.min(F.cdead[e], 4) * 0.06 + Math.min(F.cobra[e], 3) * 0.1 * night);
    var I = clamp(((1 - A) * (1 + 0.25 * vac) + 0.2 * vac * A + 0.1 * F.wat[e] / 10) * dayI, 0, 1);
    // luz: vale o que está mapeado; sem isso, os postes vistos em fotos; sem foto, estimativa pelo tipo de via
    var dark = ELIT[e] === 1 ? 0.12 : ELIT[e] === 0 ? 1
      : F.mlc[e] >= 7 ? 0.85 - 0.7 * Math.min(1, lampDens(e) / 4)
        : (orla ? Math.min(0.3, DARKCLS[c]) : DARKCLS[c]);
    // pedidos de reparo de iluminação (1746): quem pede reparo tem luminária por perto, mas ela falha.
    // l12 = pedidos em 12 meses no quarteirão; lpd = pedidos dos últimos 6 meses ainda sem conserto
    if (ELIT[e] !== 0 && (F.l12[e] > 0 || F.lpd[e] > 0)) {
      if (ELIT[e] !== 1) dark = Math.min(dark, 0.45);
      dark += (1 - dark) * Math.min(0.5, 0.3 * (1 - Math.exp(-F.l12[e] / 8)) + 0.3 * Math.min(1, F.lpd[e] / 2));
    }
    if (fl & 4) dark = Math.min(1, dark + 0.15);
    var Dk = night * dark;
    var Mo = MOTOCLS[c] > 0 ? MOTOCLS[c] * (0.3 + 0.7 * (1 - A)) * dayM : 0.15 * (1 - A) * dayM;
    var T = Math.max(fl & 1 ? 0.7 : 0, fl & 2 ? 1 : 0, c === 11 ? 0.5 : 0, c === 9 ? 0.55 : 0, c === 10 ? 0.7 : 0, (c === 7 || c === 8) ? 0.15 + 0.4 * vac : 0) * dayT;
    var a = clamp(I * wI, 0, 1), b = clamp(Dk * wD, 0, 1), m = clamp(Mo * wM, 0, 1);
    var r = 0.5 * Math.max(a, b, m, T) + 0.5 * (a + b + m + T) / 4;
    // tiroteios registrados por perto: não entram na média (a maioria das ruas não tem nenhum); sobem a nota por cima
    var g = clamp(FCG[e] * wG, 0, 1); if (g > 0) r += (1 - r) * FC_GAIN * g;
    var mk = markOf[e];
    if (mk === 1 || (mk === 2 && night > 0.5)) r = 1; else if (mk === 3) r *= 0.35;
    out[e] = r;
    if (comp) { comp[NC * e] = I; comp[NC * e + 1] = Dk; comp[NC * e + 2] = Mo; comp[NC * e + 3] = T; comp[NC * e + 4] = FCG[e]; }
  }
}
function avoided(e, night) { return markOf[e] === 1 || (markOf[e] === 2 && night > 0.5); }
function costFrom(Rarr, beta, night, out) {
  for (var e = 0; e < NE; e++) out[e] = EL[e] * (1 + beta * Rarr[e] * Rarr[e]) * (beta > 0 && avoided(e, night) ? AVOID_MULT : 1);
  return out;
}

// ---------------------------------------------------------------- rota
var dist, prevE, hN = [], hC = [];
function hpush(n, c) { var i = hN.length; hN.push(n); hC.push(c); while (i > 0) { var p = (i - 1) >> 1; if (hC[p] <= c) break; hN[i] = hN[p]; hC[i] = hC[p]; i = p; } hN[i] = n; hC[i] = c; }
function hpop() {
  var n = hN[0], ln = hN.pop(), lc = hC.pop(), len = hN.length;
  if (len) { var i = 0; for (; ;) { var l = 2 * i + 1; if (l >= len) break; var r = l + 1, s = r < len && hC[r] < hC[l] ? r : l; if (hC[s] >= lc) break; hN[i] = hN[s]; hC[i] = hC[s]; i = s; } hN[i] = ln; hC[i] = lc; }
  return n;
}
function dijkstra(src, isT, single, cost) {
  dist.fill(Infinity); prevE.fill(-1); hN.length = 0; hC.length = 0; dist[src] = 0; hpush(src, 0);
  while (hN.length) {
    var d = hC[0], u = hpop();
    if (d > dist[u]) continue;
    if (isT ? isT[u] : u === single) return u;
    for (var k = off[u]; k < off[u + 1]; k++) { var v = adjN[k], nd = d + cost[adjE[k]]; if (nd < dist[v]) { dist[v] = nd; prevE[v] = adjE[k]; hpush(v, nd); } }
  }
  return -1;
}
function pathTo(src, t) {
  var es = [], fw = [];
  while (t !== src && t >= 0) { var e = prevE[t]; if (e < 0) return null; es.push(e); fw.push(EB[e] === t); t = EB[e] === t ? EA[e] : EB[e]; }
  es.reverse(); fw.reverse(); return { e: es, fw: fw };
}
function statsOf(p, Rarr) {
  var len = 0, sum = 0, by = [0, 0, 0, 0];
  for (var i = 0; i < p.e.length; i++) { var e = p.e[i]; len += EL[e]; sum += EL[e] * Rarr[e]; by[lvOf(Rarr[e])] += EL[e]; }
  p.len = len; p.idx = len ? sum / len * 100 : 0; p.by = by; p.min = len / (state.vel / 10 * 1000 / 60);
  return p;
}
var Rw1, Rw2, costW;
function plan(day, min, beta, homeN, destN) {       // ida no horário dado; volta depois da caminhada e do tempo na praia
  var c1 = ctxFor(day, min); computeR(c1, Rw1);
  costFrom(Rw1, beta, c1.night, costW);
  var t = dijkstra(homeN, destN < 0 ? isBeach : null, destN, costW); if (t < 0) return null;
  var ida = pathTo(homeN, t); if (!ida) return null; statsOf(ida, Rw1); ida.t0 = min; ida.t1 = min + ida.min; ida.end = t;
  var m2 = ida.t1 + state.stay, c2 = ctxFor(day, m2); computeR(c2, Rw2);
  costFrom(Rw2, beta, c2.night, costW);
  var t2 = dijkstra(t, null, homeN, costW); var volta = t2 < 0 ? null : pathTo(t, homeN); if (!volta) return null;
  statsOf(volta, Rw2); volta.t0 = m2; volta.t1 = m2 + volta.min;
  return { ida: ida, volta: volta, idx: (ida.idx * ida.len + volta.idx * volta.len) / (ida.len + volta.len || 1), c1: c1, c2: c2 };
}

// ---------------------------------------------------------------- mapa
var map, baseLayer, roadLayer, haloIda, haloVolta, marksLayer, flashLayer, pinHome, pinDest, haloRenderer;
var fontsReady = false;
function shortName(s) { return s.replace(/^Avenida /, 'Av. ').replace(/^Rua /, 'R. ').replace(/^Estrada /, 'Estr. ').replace(/^Praça /, 'Pç. ').replace(/^Travessa /, 'Tv. ').replace(/^Vereador /, 'Ver. '); }
function setupCanvas(cv, size) { var dpr = Math.min(window.devicePixelRatio || 1, 2); cv.width = size * dpr; cv.height = size * dpr; var c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); return c; }
function drawBase(cv, co) {
  var c = setupCanvas(cv, 256), sc = 256 * Math.pow(2, co.z), ox = co.x * 256, oy = co.y * 256;
  var x0 = ox / sc, y0 = oy / sc, x1 = (ox + 256) / sc, y1 = (oy + 256) / sc;
  c.fillStyle = '#19212a'; c.fillRect(0, 0, 256, 256);
  [['sea', '#0d2536'], ['wild', '#172a22'], ['park', '#1d3527'], ['water', '#12303f'], ['beach', '#6b5f3c']].forEach(function (k) {
    c.fillStyle = k[1]; c.beginPath(); var any = false;
    POLY[k[0]].forEach(function (p) {
      if (p.bb[0] > x1 || p.bb[2] < x0 || p.bb[1] > y1 || p.bb[3] < y0) return; any = true;
      p.rings.forEach(function (r) { c.moveTo(r[0] * sc - ox, r[1] * sc - oy); for (var j = 2; j < r.length; j += 2) c.lineTo(r[j] * sc - ox, r[j + 1] * sc - oy); c.closePath(); });
    });
    if (any) c.fill('evenodd');
  });
  c.strokeStyle = '#17405a'; c.lineWidth = co.z >= 16 ? 3 : 1.5; c.lineJoin = 'round'; c.beginPath();
  POLY.canal.forEach(function (r) { c.moveTo(r[0] * sc - ox, r[1] * sc - oy); for (var j = 2; j < r.length; j += 2) c.lineTo(r[j] * sc - ox, r[j + 1] * sc - oy); });
  c.stroke();
}
function drawRoads(cv, co) {
  var c = setupCanvas(cv, 256), z = co.z, sc = 256 * Math.pow(2, z), ox = co.x * 256, oy = co.y * 256, mg = 110;
  c.clearRect(0, 0, 256, 256);
  var es = gather((ox - mg) / sc, (oy - mg) / sc, (ox + 256 + mg) / sc, (oy + 256 + mg) / sc);
  var base = z <= 13 ? 1 : z === 14 ? 1.35 : z === 15 ? 1.9 : z === 16 ? 2.8 : z === 17 ? 4.2 : 5.6;
  var bat = []; for (var i = 0; i < 12; i++) bat.push([]);
  for (i = 0; i < es.length; i++) bat[WCLASS[EC[es[i]]] * 4 + lvOf(R[es[i]])].push(es[i]);
  c.lineCap = 'round'; c.lineJoin = 'round';
  for (var b = 0; b < 12; b++) {
    if (!bat[b].length) continue;
    var wc = b >> 2, lv = b & 3;
    c.strokeStyle = LV_COL[lv]; c.globalAlpha = wc === 0 ? (z <= 14 ? 0.45 : 0.8) : 1;
    c.lineWidth = base * (wc === 2 ? 1.5 : wc === 0 ? 0.62 : 1) * (1 + lv * 0.12);
    c.beginPath();
    for (i = 0; i < bat[b].length; i++) { var m = EGM[bat[b][i]]; c.moveTo(m[0] * sc - ox, m[1] * sc - oy); for (var j = 2; j < m.length; j += 2) c.lineTo(m[j] * sc - ox, m[j + 1] * sc - oy); }
    c.stroke();
  }
  c.globalAlpha = 1;
  if (z >= 14) {                                       // nomes das ruas, ao longo do trecho
    var fs = z <= 15 ? 11.5 : z === 16 ? 12.5 : z === 17 ? 13.5 : 15;
    c.font = '600 ' + fs + 'px ' + (fontsReady ? '"Barlow Condensed",' : '') + '"Arial Narrow",Arial,sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineWidth = 3.2; c.strokeStyle = '#0e1318'; c.fillStyle = '#e3eaf0';
    var pick = labelPick(z);
    for (i = 0; i < es.length; i++) {
      var e = es[i]; if (ENAME[e] < 0) continue;
      if (!pick[e]) continue;
      var g = EGM[e], n = g.length / 2, a = Math.floor((n - 1) / 2), bb = Math.min(n - 1, a + 1);
      var ax = g[2 * a] * sc - ox, ay = g[2 * a + 1] * sc - oy, bx = g[2 * bb] * sc - ox, by = g[2 * bb + 1] * sc - oy;
      var cx = (ax + bx) / 2, cy = (ay + by) / 2; if (cx < -mg || cx > 256 + mg || cy < -mg || cy > 256 + mg) continue;
      var ang = Math.atan2(g[2 * n - 1] - g[1], g[2 * n - 2] - g[0]); if (ang > Math.PI / 2) ang -= Math.PI; if (ang < -Math.PI / 2) ang += Math.PI;
      var txt = shortName(NAMES[ENAME[e]]);
      c.save(); c.translate(cx, cy); c.rotate(ang); c.strokeText(txt, 0, -fs * 0.75); c.fillText(txt, 0, -fs * 0.75); c.restore();
    }
  }
  if (z >= 16) {                                       // pontos de referência com nome
    c.font = '500 10.5px "IBM Plex Sans",system-ui,sans-serif'; c.textAlign = 'left'; c.lineWidth = 3;
    for (i = 0; i < POIS.length; i++) {
      var p = POIS[i], px = p.x * sc - ox, py = p.y * sc - oy; if (px < -mg || px > 256 + mg || py < -10 || py > 266) continue;
      c.fillStyle = '#8695a3'; c.beginPath(); c.arc(px, py, 2.3, 0, 6.3); c.fill();
      if (z >= 17) { c.strokeStyle = '#19212a'; c.strokeText(p.name, px + 5, py); c.fillStyle = '#a9b6c2'; c.fillText(p.name, px + 5, py); }
    }
  }
}
var pickCache = {};
function labelPick(z) {                 // um nome por rua a cada quadro de ~300 px, igual em todos os ladrilhos
  if (pickCache[z]) return pickCache[z];
  var out = new Uint8Array(NE), seen = new Map(), sc = 256 * Math.pow(2, z);
  for (var pass = 2; pass >= 0; pass--) for (var e = 0; e < NE; e++) {
    if (ENAME[e] < 0 || WCLASS[EC[e]] !== pass) continue;
    if (z <= 15 && pass < 2) continue; if (z === 16 && pass < 1) continue;
    var m = EGM[e], n = m.length / 2, len = Math.hypot(m[2 * n - 2] - m[0], m[2 * n - 1] - m[1]) * sc;
    if (len < 26) continue;
    var cell = z <= 14 ? 420 : z === 15 ? 340 : 300;
    var key = ENAME[e] + ':' + Math.floor((m[0] + m[2 * n - 2]) / 2 * sc / cell) + ':' + Math.floor((m[1] + m[2 * n - 1]) / 2 * sc / cell);
    if (seen.has(key)) continue; seen.set(key, 1); out[e] = 1;
  }
  return pickCache[z] = out;
}
function repaintRoads() { if (!roadLayer) return; var t = roadLayer._tiles; for (var k in t) if (t[k].el && t[k].coords) drawRoads(t[k].el, t[k].coords); }
var repaintQ = 0;
function queueRepaint() { if (repaintQ) return; repaintQ = requestAnimationFrame(function () { repaintQ = 0; repaintRoads(); }); }

function initMap() {
  var S = bbox[0], W = bbox[1], N = bbox[2], E = bbox[3];
  map = L.map('map', { minZoom: 13, maxZoom: 18, zoomControl: false, maxBounds: [[S - 0.01, W - 0.01], [N + 0.01, E + 0.01]], maxBoundsViscosity: 0.9, attributionControl: true });
  map.attributionControl.setPrefix(false).addAttribution('Ruas: © <a href="https://www.openstreetmap.org/copyright">colaboradores do OpenStreetMap</a> · Endereços: IBGE, Censo 2022 · Postes: © <a href="https://www.mapillary.com">Mapillary</a> · Reparos: 1746, Prefeitura do Rio');
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  map.createPane('base').style.zIndex = 100; map.createPane('halo').style.zIndex = 150;
  var Grid = L.GridLayer.extend({ createTile: function (co) { var cv = document.createElement('canvas'); this.options.draw(cv, co); return cv; } });
  baseLayer = new Grid({ pane: 'base', draw: drawBase, minZoom: 13, maxZoom: 18, keepBuffer: 1 }).addTo(map);
  roadLayer = new Grid({ draw: drawRoads, minZoom: 13, maxZoom: 18, keepBuffer: 1, updateWhenZooming: false }).addTo(map);
  haloRenderer = L.svg({ pane: 'halo' });
  haloIda = L.polyline([], { renderer: haloRenderer, color: '#4db2ff', weight: 17, opacity: 0.62, interactive: false, lineCap: 'round', lineJoin: 'round' }).addTo(map);
  haloVolta = L.polyline([], { renderer: haloRenderer, color: '#c79bff', weight: 8, opacity: 0.95, interactive: false, lineCap: 'round', lineJoin: 'round' }).addTo(map);
  marksLayer = L.layerGroup().addTo(map); flashLayer = L.layerGroup().addTo(map);
  pinHome = L.marker([0, 0], { icon: L.divIcon({ className: '', html: '<span class="pin" id="pinHomeTxt">casa</span>', iconSize: [0, 0] }), interactive: false, keyboard: false });
  pinDest = L.marker([0, 0], { icon: L.divIcon({ className: '', html: '<span class="pin praia">praia</span>', iconSize: [0, 0] }), interactive: false, keyboard: false });
  map.on('click', onMapClick);
  map.setView(EXAMPLE, 15);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { fontsReady = true; queueRepaint(); });
}
function routeLL(p) {
  var out = [];
  for (var i = 0; i < p.e.length; i++) { var l = ELL[p.e[i]], j; if (p.fw[i]) for (j = out.length ? 1 : 0; j < l.length; j++) out.push(l[j]); else for (j = l.length - (out.length ? 2 : 1); j >= 0; j--) out.push(l[j]); }
  return out;
}
function drawMarks() {
  marksLayer.clearLayers();
  for (var e = 0; e < NE; e++) if (markOf[e]) {
    var t = markOf[e];
    L.polyline(ELL[e], { color: t === 3 ? '#8df0b0' : '#ffffff', weight: 6, opacity: 0.95, dashArray: t === 1 ? '1 9' : t === 2 ? '1 16' : '8 8', lineCap: 'round', interactive: false }).addTo(marksLayer);
  }
  var n = state.marks.length; $('marksN').textContent = n ? n + (n === 1 ? ' trecho' : ' trechos') : 'nenhuma ainda';
}

// ---------------------------------------------------------------- telas
var cur = null, homeN = -1, destN = -1, selEdge = -1, brush = null, lastNowBucket = -1;
function curMin() { return state.now ? rioToday().min : state.min; }
function curDay() { return state.now ? 0 : state.day; }
function resolvePoints() {
  var h = state.home || EXAMPLE; homeN = nearestNode(h[0], h[1]);
  destN = state.dest ? nearestNode(state.dest[0], state.dest[1]) : -1;
  $('exBanner').hidden = !!state.home;
  $('destTxt').textContent = state.dest ? 'Chegada: ponto que você escolheu.' : 'Chegada: o acesso à praia menos exposto a partir do seu ponto. Para fixar outro, toque no mapa e escolha Chegar aqui.';
  $('destAuto').hidden = !state.dest;
}
function card(elm, lab, p) {
  elm.textContent = '';
  elm.appendChild(el('div', 'lab', lab));
  var big = el('div', 'big', Math.round(p.min) + ' min'); big.appendChild(el('small', null, km(p.len))); elm.appendChild(big);
  elm.appendChild(el('div', 'sub', hhmm(p.t0) + ' → ' + hhmm(p.t1)));
  var lv = lvOf(p.idx / 100), pill = el('span', 'pill', 'exposição ' + LV_NAME[lv] + ' · ' + Math.round(p.idx)); pill.dataset.lv = lv; elm.appendChild(pill);
  var meter = el('div', 'meter'); meter.style.gap = '2px'; meter.setAttribute('role', 'img');
  var parts = [];
  p.by.forEach(function (m, i) { if (m > 0) { var s = el('i'); s.style.flex = m + ' 0 0'; s.style.background = LV_COL[i]; meter.appendChild(s); parts.push(km(m) + ' ' + LV_NAME[i]); } });
  meter.setAttribute('aria-label', parts.join(', ')); meter.title = parts.join(' · '); elm.appendChild(meter);
}
function reasons(e) {
  var v = [['deserto', COMPtmp[0]], ['escuro', COMPtmp[1]], ['moto', COMPtmp[2]], ['ponto de emboscada', COMPtmp[3]], ['tiroteios registrados por perto', COMPtmp[4] * state.wG / 100]].filter(function (x) { return x[1] >= 0.45; }).sort(function (a, b) { return b[1] - a[1]; });
  return v.slice(0, 2).map(function (x) { return x[0]; });
}
var COMPtmp = [0, 0, 0, 0, 0], compW;
function spotsOf(p, ctx, lab) {
  computeR(ctx, Rw1, compW);
  var out = [], run = null;
  for (var i = 0; i < p.e.length; i++) {
    var e = p.e[i], r = Rw1[e];
    if (r >= TH[1]) {
      if (run && ENAME[run.es[0]] === ENAME[e]) { run.es.push(e); run.len += EL[e]; run.w += EL[e] * r; if (r > run.max) { run.max = r; run.worst = e; } }
      else { run = { es: [e], len: EL[e], w: EL[e] * r, max: r, worst: e, lab: lab }; out.push(run); }
    } else run = null;
  }
  out.forEach(function (s) {
    for (var k = 0; k < NC; k++) COMPtmp[k] = compW[NC * s.worst + k];
    var rs = avoided(s.worst, ctx.night) ? ['você marcou para evitar'] : reasons(s.worst);
    s.why = rs.length ? rs.join(' e ') : 'soma de fatores';
  });
  return out;
}
function render() {
  if (!ready) return;
  var day = curDay(), min = curMin();
  $('clock').textContent = hhmm(min); $('legT').textContent = hhmm(min) + (day ? ' (' + DOW[ctxFor(day, min).dow] + ')' : '');
  $('btnNow').setAttribute('aria-pressed', state.now ? 'true' : 'false');
  $('hora').value = Math.floor(min / 15) * 15;
  var st = sunTimes(day); $('sunTxt').textContent = st.rise != null && st.set != null ? 'sol ' + hhmm(st.rise) + '–' + hhmm(st.set) : '';
  Array.prototype.forEach.call($('days').children, function (b, i) { b.setAttribute('aria-pressed', i === day ? 'true' : 'false'); });
  Array.prototype.forEach.call($('perfil').children, function (b) { b.setAttribute('aria-pressed', +b.dataset.p === state.profile ? 'true' : 'false'); });

  cur = plan(day, min, BETA[state.profile], homeN, destN);
  var ctx = ctxFor(day, min); computeR(ctx, R, COMP); queueRepaint();
  pinHome.setLatLng([NLAT[homeN], NLON[homeN]]).addTo(map);
  var pt = $('pinHomeTxt'); if (pt) { pt.textContent = state.home ? 'casa' : 'exemplo'; pt.className = 'pin' + (state.home ? '' : ' ex'); }
  if (!cur) {
    $('cIda').textContent = 'Não achei caminho a pé entre esses pontos.'; $('cVolta').textContent = ''; $('cmp').textContent = ''; $('spots').textContent = '';
    haloIda.setLatLngs([]); haloVolta.setLatLngs([]); pinDest.remove(); return;
  }
  haloIda.setLatLngs(routeLL(cur.ida)); haloVolta.setLatLngs(routeLL(cur.volta));
  pinDest.setLatLng([NLAT[cur.ida.end], NLON[cur.ida.end]]).addTo(map);
  card($('cIda'), 'Ida', cur.ida); card($('cVolta'), 'Volta', cur.volta);
  $('rotaSub').textContent = Math.round(cur.ida.min + cur.volta.min) + ' min andando no total';

  var other = plan(day, min, state.profile === 0 ? BETA[2] : 0, homeN, destN), cmp = $('cmp'); cmp.textContent = '';
  if (other) {
    var dMin = Math.round(cur.ida.min + cur.volta.min) - Math.round(other.ida.min + other.volta.min);
    if (state.profile === 0) {
      cmp.append('Esta é a rota mais curta, com exposição ', el('b', null, String(Math.round(cur.idx))), '. A mais protegida leva ',
        el('b', null, (dMin < 0 ? -dMin : 0) + ' min'), ' a mais e baixa para ', el('b', null, String(Math.round(other.idx))), '.');
    } else if (dMin <= 0 && Math.round(other.idx) <= Math.round(cur.idx)) {
      cmp.append('Nesta hora a rota mais curta já é a menos exposta.');
    } else {
      cmp.append('A rota mais curta teria exposição ', el('b', null, String(Math.round(other.idx))), '. Esta acrescenta ',
        el('b', null, Math.max(0, dMin) + ' min'), ' no total e fica em ', el('b', null, String(Math.round(cur.idx))), '.');
    }
  }
  // trechos de atenção
  var sp = spotsOf(cur.ida, cur.c1, 'ida').concat(spotsOf(cur.volta, cur.c2, 'volta')).sort(function (a, b) { return b.w - a.w; }).slice(0, 5);
  var ul = $('spots'); ul.textContent = '';
  if (!sp.length) ul.appendChild(el('li', 'empty', 'Nenhum trecho de exposição alta nesta rota e horário.'));
  sp.forEach(function (s) {
    var li = el('li'), b = el('button'); b.type = 'button';
    var dot = el('span', 'dot'); dot.style.background = LV_COL[lvOf(s.max)]; b.appendChild(dot);
    var nm = el('span', 'nm', edgeName(s.worst)); nm.appendChild(el('small', null, s.lab + ' · ' + LV_NAME[lvOf(s.max)] + ' · ' + s.why)); b.appendChild(nm);
    b.appendChild(el('span', 'm', km(s.len)));
    b.addEventListener('click', function () {
      var pts = []; s.es.forEach(function (e) { pts = pts.concat(ELL[e]); });
      map.fitBounds(L.latLngBounds(pts).pad(0.6), { maxZoom: 17 }); flash(s.es); openSheet(s.worst);
    });
    li.appendChild(b); ul.appendChild(li);
  });
  if (selEdge >= 0 && !$('sheet').hidden) fillSheet(selEdge);
  highlightStrip(); fcRender();
}
function flash(es) {
  flashLayer.clearLayers();
  es.forEach(function (e) { L.polyline(ELL[e], { color: '#ffffff', weight: 11, opacity: 0.55, interactive: false }).addTo(flashLayer); });
  setTimeout(function () { flashLayer.clearLayers(); }, 2600);
}
function fitRoute() { if (!cur) return; var pts = routeLL(cur.ida).concat(routeLL(cur.volta)); if (pts.length) map.fitBounds(L.latLngBounds(pts).pad(0.18), { maxZoom: 17 }); }

// faixa de 24 h
var stripData = null, stripT = 0;
function buildStrip() {
  var day = curDay(), vals = [];
  for (var h = 0; h < 24; h++) { var p = plan(day, h * 60, BETA[state.profile], homeN, destN); vals.push(p ? { idx: p.idx, ida: p.ida.min, volta: p.volta.min, night: p.c1.night } : null); }
  stripData = vals;
  var box = $('strip'); box.textContent = '';
  vals.forEach(function (v, h) {
    var b = el('button'); b.type = 'button'; b.dataset.h = h;
    if (v) {
      var bar = el('i'); bar.style.height = Math.max(4, v.idx) + '%'; bar.style.background = LV_COL[lvOf(v.idx / 100)]; b.appendChild(bar);
      if (v.night > 0.5) b.className = 'nite';
      b.setAttribute('aria-label', 'Sair às ' + h + ' h: exposição ' + Math.round(v.idx) + ', ' + LV_NAME[lvOf(v.idx / 100)]);
    }
    box.appendChild(b);
  });
  $('stripDay').textContent = day === 0 ? 'hoje' : day === 1 ? 'amanhã' : DOW[ctxFor(day, 720).dow];
  highlightStrip(); stripTip(-1);
}
function queueStrip() { clearTimeout(stripT); stripT = setTimeout(buildStrip, 120); }
function highlightStrip() { var h = Math.floor(curMin() / 60); Array.prototype.forEach.call($('strip').children, function (b, i) { b.setAttribute('aria-pressed', i === h ? 'true' : 'false'); }); }
function stripTip(h) {
  var tip = $('stripTip'); tip.textContent = ''; if (!stripData) return;
  if (h >= 0 && stripData[h]) {
    var v = stripData[h];
    tip.append(el('b', null, 'Saindo às ' + h + ' h: '), 'exposição ' + Math.round(v.idx) + ' (' + LV_NAME[lvOf(v.idx / 100)] + '), ' + Math.round(v.ida + v.volta) + ' min andando.');
    return;
  }
  var best = -1; stripData.forEach(function (v, i) { if (v && (best < 0 || v.idx < stripData[best].idx)) best = i; });
  if (best >= 0) tip.append('Menor exposição: ', el('b', null, 'saindo às ' + best + ' h'), ' (' + Math.round(stripData[best].idx) + '). Barras sombreadas saem no escuro.');
}

// ficha do trecho
function openSheet(e) { selEdge = e; $('shWhole').checked = false; fillSheet(e); $('sheet').hidden = false; }
function fillSheet(e) {
  $('shName').textContent = edgeName(e);
  $('shKind').textContent = CLS_NAME[EC[e]] + ' · trecho de ' + km(EL[e]);
  var r = R[e], lv = lvOf(r), pill = $('shPill'); pill.dataset.lv = lv; pill.textContent = 'exposição ' + LV_NAME[lv] + ' · ' + Math.round(r * 100) + ' às ' + hhmm(curMin());
  var comp = $('shComp'); comp.textContent = '';
  ['Deserto', 'Escuro', 'Moto', 'Emboscada', 'Tiroteios'].forEach(function (n, k) {
    if (k === 4 && !fc.ts) return;
    var v = COMP[NC * e + k]; comp.appendChild(el('span', null, n));
    var bar = el('div', 'bar'), fill = el('i'); fill.style.width = Math.round(v * 100) + '%'; bar.appendChild(fill); comp.appendChild(bar);
    comp.appendChild(el('span', null, String(Math.round(v * 100))));
  });
  var f = $('shFacts'); f.textContent = ''; var fl = EFL[e];
  var add = function (t) { f.appendChild(el('li', null, t)); };
  add('Iluminação: ' + (ELIT[e] === 1 ? 'mapeada como iluminada' : ELIT[e] === 0 ? 'mapeada como sem luz'
    : F.mlc[e] >= 7 ? (F.mln[e] ? 'postes de luz vistos em fotos de rua: ' + F.mln[e] + (F.mln[e] >= 15 ? ' ou mais' : '') : 'rua fotografada, nenhum poste de luz detectado')
      : 'sem dado, estimada pelo tipo de via'));
  if (F.l12[e] > 0 || F.lpd[e] > 0) add('Pedidos de reparo de iluminação no quarteirão (1746), em 12 meses: ' + Math.max(1, Math.round(F.l12[e]))
    + (F.lpd[e] ? ' · ' + F.lpd[e] + (F.lpd[e] >= 9 ? ' ou mais' : '') + ' sem conserto nos últimos 6 meses' : ''));
  var com = Math.max(F.shop[e], F.cshop[e]) + Math.max(F.food[e], F.cfood[e]) + Math.max(F.c24[e], F.cc24[e]) + Math.max(F.gym[e], F.cgym[e]);
  add(com ? 'Comércio e serviços por perto: ' + Math.round(com) : 'Nenhum comércio registrado por perto');
  if (HAS_CN) add(F.cdom[e] ? 'Moradias por perto (Censo 2022): ' + (F.cdom[e] >= 400 ? '400 ou mais' : F.cdom[e]) : 'Nenhuma moradia registrada por perto');
  if (F.cport[e]) add('Prédios ou condomínios com 10 ou mais moradias: ' + F.cport[e]);
  else if (F.gate[e]) add('Portões ou portarias por perto: ' + F.gate[e]);
  var x = []; if (F.vac[e] >= 3) x.push('beira de mato ou terreno vazio'); if (F.clot[e]) x.push('terreno baldio registrado'); if (F.cobra[e]) x.push('obra ou reforma por perto'); if (F.cdead[e] >= 2) x.push('imóveis vagos ou fechados'); if (F.wat[e] >= 3) x.push('beira de canal ou lagoa'); if (F.park[e] >= 3) x.push('ao lado de praça ou parque');
  if (fl & 1) x.push('passarela ou ponte'); if (fl & 2) x.push('túnel'); if (fl & 4) x.push('sem calçamento'); if (fl & 8) x.push('orla'); if (fl & 16) x.push('polícia a menos de 250 m');
  if (x.length) add(x.join(' · ').replace(/^./, function (ch) { return ch.toUpperCase(); }));
  if (fc.ts) add('Tiroteios registrados a até ' + FC_NEAR + ' m (Fogo Cruzado): ' + fcPhrase(fcNear(ELL[e])));
  var mk = markOf[e]; if (mk) add('Sua marcação: ' + (mk === 1 ? 'evitar sempre' : mk === 2 ? 'evitar à noite' : 'confio'));
  Array.prototype.forEach.call($('shMarks').children, function (b) { b.classList.toggle('on', 'ANT'[mk - 1] === b.dataset.b); });
}
function setMark(e, type, whole) {
  var v = type === 'A' ? 1 : type === 'N' ? 2 : type === 'T' ? 3 : 0, list = [e];
  if (whole && ENAME[e] >= 0) { list = []; for (var i = 0; i < NE; i++) if (ENAME[i] === ENAME[e]) list.push(i); }
  list.forEach(function (i) { markOf[i] = v; });
  marksFromArray(); drawMarks(); touch(); render(); queueStrip();
}
function onMapClick(ev) {
  var e = nearestEdge(ev.latlng.lat, ev.latlng.lng, 26 / (256 * Math.pow(2, map.getZoom())));
  if (e < 0) { if (!brush) $('sheet').hidden = true; return; }
  if (brush) { setMark(e, markOf[e] === ' ANT'.indexOf(brush) && brush !== 'X' ? 'X' : brush, false); return; }
  sheetClick = ev.latlng; openSheet(e);
}
var sheetClick = null;
function setBrush(b) {
  brush = b;
  Array.prototype.forEach.call($('brushes').children, function (x) { x.setAttribute('aria-pressed', x.dataset.b === b ? 'true' : 'false'); });
  $('paintbar').hidden = !b; $('sheet').hidden = b ? true : $('sheet').hidden;
  $('paintTxt').textContent = b ? ({ A: 'Evitar sempre', N: 'Evitar à noite', T: 'Confio', X: 'Apagar' })[b] + ': toque nos trechos' : '';
  $('map').style.cursor = b ? 'crosshair' : '';
}
var gpsOk = !window.claude && window.top === window.self && 'geolocation' in navigator && window.isSecureContext;
var meMarker = null, meCircle = null, watchId = null;
function gpsMsg(t) { var m = $('gpsMsg'); m.textContent = t || ''; m.hidden = !t; }
function inArea(la, lo) { return la >= bbox[0] && la <= bbox[2] && lo >= bbox[1] && lo <= bbox[3]; }
function gpsErr(e) {
  gpsMsg(e && e.code === 1 ? 'O navegador negou o acesso à localização. Libere a permissão de localização para este site e tente de novo.'
    : e && e.code === 3 ? 'O GPS demorou demais para responder. Tente de novo em área aberta.' : 'Não consegui obter a posição.');
}
function showMe(pos) {
  var ll = [pos.coords.latitude, pos.coords.longitude], acc = pos.coords.accuracy || 30;
  if (!meMarker) {
    meCircle = L.circle(ll, { radius: acc, color: '#ffffff', weight: 1, opacity: 0.5, fillColor: '#ffffff', fillOpacity: 0.12, interactive: false }).addTo(map);
    meMarker = L.circleMarker(ll, { radius: 7, color: '#0e1318', weight: 2.5, fillColor: '#ffffff', fillOpacity: 1, interactive: false }).addTo(map);
  } else { meMarker.setLatLng(ll); meCircle.setLatLng(ll).setRadius(acc); }
}
function hideMe() { if (meMarker) { meMarker.remove(); meCircle.remove(); meMarker = meCircle = null; } }
// ---------------------------------------------------------------- tiroteios (Fogo Cruzado)
// O data.json traz uma cópia dos registros da área (D.fc). No site próprio dá para atualizar: o aparelho entra na
// conta do usuário no Fogo Cruzado, pede os registros da cidade inteira (assim o serviço não fica sabendo de que
// rua se trata) e guarda só os que caem na área do mapa. A senha não é guardada.
// Os registros sobem a nota das ruas em volta (fcScore) e aparecem no mapa. O local é aproximado.
var fcOk = !window.claude && window.top === window.self;
var FC_API = (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).get('fcapi')) || 'https://api-service.fogocruzado.org.br/api/v2';
var FC_KEY = 'olho-na-rua-fc-v1', FC_NEAR = 250, FC_DAYS = 365;
var fc = { ts: 0, show: true, own: false, items: [] };      // items: [lat, lon, ms, marcas (1 ação policial, 2 com vítima), motivo]
var fcBase = { ts: 0, items: [] }, fcLayer = null, fcBusy = false;
function fcUseBase() { fc.ts = fcBase.ts; fc.items = fcBase.items; fc.own = false; }
// Peso dos tiroteios para cada trecho, de 0 a 1. Como o local do registro é aproximado, o alcance é largo:
// vale inteiro até 80 m do trecho e some por volta de 300 m. Registro recente pesa mais que antigo; com vítima, um pouco mais.
function fcScore() {
  if (!FCG) return; FCG.fill(0);
  var now = Date.now(), its = [];
  fc.items.forEach(function (it) {
    var age = (now - it[2]) / 864e5; if (age > 400) return;
    its.push([it[0], it[1], (age <= 90 ? 1 : Math.max(0.3, 1 - 0.7 * (age - 90) / 275)) * (it[3] & 2 ? 1.25 : 1)]);
  });
  if (!its.length) return;
  for (var e = 0; e < NE; e++) {
    var l = ELL[e], la = l[0][0], lo = l[0][1], s = 0;
    for (var i = 0; i < its.length; i++) {
      var it = its[i]; if (Math.abs(it[0] - la) > 0.0045 || Math.abs(it[1] - lo) > 0.0045) continue;
      var d = distToLine(it[0], it[1], l); if (d > 330) continue;
      s += it[2] * (d <= 80 ? 1 : Math.exp(-Math.pow((d - 80) / 110, 2)));
    }
    if (s > 0) FCG[e] = 1 - Math.exp(-s / 1.5);
  }
}
function fcLoad() {
  if (Array.isArray(D.fc) && D.meta.fc_date) fcBase = { ts: Date.parse(D.meta.fc_date + 'T23:59:59-03:00'), items: D.fc };
  fcUseBase();
  if (!fcOk) return;
  try {
    var o = JSON.parse(localStorage.getItem(FC_KEY)); if (!o) return;
    fc.show = o.show !== false;
    if (Array.isArray(o.items) && +o.ts > fcBase.ts) { fc.ts = +o.ts; fc.items = o.items; fc.own = true; }
  } catch (e) { }
}
function fcInit() { fcLoad(); fcScore(); }
function fcSave() { if (!fcOk) return; try { localStorage.setItem(FC_KEY, JSON.stringify(fc.own ? { ts: fc.ts, show: fc.show, items: fc.items } : { ts: 0, show: fc.show, items: [] })); } catch (e) { } }
function fcMsg(t) { var m = $('fcMsg'); m.textContent = t || ''; m.hidden = !t; }
function dmy(ms, withYear) { var d = new Date(ms + TZ * 3600e3), p = function (n) { return (n < 10 ? '0' : '') + n; }; return p(d.getUTCDate()) + '/' + p(d.getUTCMonth() + 1) + (withYear ? '/' + d.getUTCFullYear() : ''); }
function ymd(ms) { var d = new Date(ms + TZ * 3600e3), p = function (n) { return (n < 10 ? '0' : '') + n; }; return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate()); }
function fcCall(path, token, body) {
  var h = {}; if (token) h.Authorization = 'Bearer ' + token; if (body) h['Content-Type'] = 'application/json';
  return fetch(FC_API + path, { method: body ? 'POST' : 'GET', headers: h, body: body ? JSON.stringify(body) : undefined }).then(function (r) {
    return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j && j.msg ? String(j.msg) : 'HTTP ' + r.status); e.status = r.status; throw e; } return j; });
  });
}
function fcList(j) { return j && Array.isArray(j.data) ? j.data : Array.isArray(j) ? j : []; }
function fcFetchAll(email, pass, progress) {
  var token, idState, idCity, got = [], take = 200, now = Date.now();
  function page(p) {
    // mesmos parâmetros que a página de busca do próprio Fogo Cruzado usa
    var q = '/occurrences?initialdate=' + ymd(now - FC_DAYS * 864e5) + '&finaldate=' + ymd(now) + '&idState=' + idState + '&idCities[]=' + idCity + '&typeOccurrence=all&page=' + p + '&take=' + take;
    return fcCall(q, token).catch(function (e) {
      if (e.status === 400 && take > 50 && p === 1) { take = 50; return page(1).then(function () { return null; }); }
      throw e;
    }).then(function (j) {
      if (!j) return null;
      fcList(j).forEach(function (o) {
        var la = parseFloat(o.latitude), lo = parseFloat(o.longitude), ms = Date.parse(o.date);
        if (!(la >= bbox[0] && la <= bbox[2] && lo >= bbox[1] && lo <= bbox[3]) || isNaN(ms)) return;
        var why = o.contextInfo && o.contextInfo.mainReason && o.contextInfo.mainReason.name;
        got.push([+la.toFixed(5), +lo.toFixed(5), ms, (o.policeAction ? 1 : 0) | (o.victims && o.victims.length ? 2 : 0), why ? String(why).slice(0, 60) : '']);
      });
      var pm = j.pageMeta || {}, pages = pm.pageCount || p;
      progress('Buscando registros… página ' + p + ' de ' + pages);
      if (pm.hasNextPage && p < 100) return new Promise(function (ok) { setTimeout(ok, 700); }).then(function () { return page(p + 1); });
      return null;
    });
  }
  progress('Entrando no Fogo Cruzado…');
  return fcCall('/auth/login', null, { email: email, password: pass }).then(function (j) {
    token = j && j.data && j.data.accessToken; if (!token) throw new Error('resposta sem chave de acesso');
    return fcCall('/states', token);
  }).then(function (j) {
    var s = fcList(j).filter(function (x) { return norm(String(x.name || '')) === 'rio de janeiro'; })[0];
    if (!s) throw new Error('não achei o estado do Rio na lista do serviço'); idState = s.id;
    return fcCall('/cities?stateId=' + idState, token);
  }).then(function (j) {
    var c = fcList(j).filter(function (x) { return norm(String(x.name || '')) === 'rio de janeiro'; })[0];
    if (!c) throw new Error('não achei a cidade do Rio na lista do serviço'); idCity = c.id;
    return page(1);
  }).then(function () {
    var seen = {}; return got.filter(function (g) { var k = g[0] + ',' + g[1] + ',' + g[2]; if (seen[k]) return false; seen[k] = 1; return true; }).sort(function (a, b) { return b[2] - a[2]; });
  });
}
// distância em metros de um ponto a uma linha de [lat, lon]
function mXY(la, lo) { return [(lo - LON) * 102460, (la - LAT) * 110540]; }
function distToLine(la, lo, line) {
  var p = mXY(la, lo), best = Infinity, a = mXY(line[0][0], line[0][1]);
  if (line.length === 1) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  for (var i = 1; i < line.length; i++) {
    var b = mXY(line[i][0], line[i][1]), dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
    var t = L2 ? clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2, 0, 1) : 0, d = Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
    if (d < best) best = d; a = b;
  }
  return best;
}
function fcNear(line) { return fc.items.filter(function (it) { return distToLine(it[0], it[1], line) <= FC_NEAR; }); }
function fcPhrase(list) {
  if (!list.length) return 'nenhum nos últimos 12 meses';
  var n30 = list.filter(function (it) { return Date.now() - it[2] <= 30 * 864e5; }).length;
  return list.length + ' nos últimos 12 meses' + (n30 ? ', ' + n30 + ' nos últimos 30 dias' : '') + '; o mais recente em ' + dmy(list[0][2], true);
}
function fcDraw() {
  if (!fcLayer) return;
  fcLayer.clearLayers(); $('legFc').hidden = !(fc.ts && fc.show && fc.items.length);
  if (!fc.ts || !fc.show) return;
  fc.items.forEach(function (it) {
    var age = (Date.now() - it[2]) / 864e5;
    var m = L.circleMarker([it[0], it[1]], { pane: 'fcPane', radius: 6, color: '#fff', weight: 1.5, fillColor: '#ff4fd8', fillOpacity: age <= 30 ? 1 : age <= 90 ? 0.7 : 0.4, opacity: age <= 90 ? 1 : 0.6, bubblingMouseEvents: false });
    var box = el('div', 'fcpop'); box.appendChild(el('b', null, 'Tiroteio registrado')); box.appendChild(el('div', null, 'em ' + dmy(it[2], true)));
    var x = []; if (it[4]) x.push(it[4]); if ((it[3] & 1) && norm(it[4]) !== 'acao policial') x.push('ação policial'); if (it[3] & 2) x.push('com vítima');
    if (x.length) box.appendChild(el('div', null, x.join(' · '))); box.appendChild(el('small', null, 'Local aproximado. Fonte: Fogo Cruzado'));
    m.bindPopup(box, { maxWidth: 220 }); m.addTo(fcLayer);
  });
}
function fcRender() {
  if (!fcLayer || !ready) return;
  var has = !!fc.ts, days = has ? Math.floor((Date.now() - fc.ts) / 864e5) : 0, form = $('fcForm');
  $('fcSub').textContent = has ? fc.items.length + ' na área · ' + (fc.own ? 'atualizado em ' + dmy(fc.ts) : 'registros até ' + dmy(fc.ts, true)) : '';
  $('fcActions').hidden = !has; $('fcUpdate').hidden = !fcOk; $('fcClear').hidden = !fc.own; $('fcAcct').hidden = !fcOk;
  form.hidden = !fcOk || (has && !fcBusy && !form.dataset.open);
  $('fcShow').setAttribute('aria-pressed', fc.show ? 'true' : 'false');
  var r = $('fcRoute'); r.hidden = !has;
  if (has && cur) {
    var near = fcNear(routeLL(cur.ida).concat(routeLL(cur.volta)));
    r.textContent = 'A até ' + FC_NEAR + ' m desta rota: ' + fcPhrase(near) + '.' + (days >= 14 ? ' Os registros têm ' + days + ' dias' + (fcOk ? '; toque em Atualizar.' : '.') : '');
    r.dataset.hot = near.some(function (it) { return Date.now() - it[2] <= 30 * 864e5; }) ? '1' : '';
  }
}
function wireFc() {
  fcInit(); if (!fc.ts && !fcOk) return;
  $('fcBlock').hidden = false;
  map.createPane('fcPane').style.zIndex = 620; fcLayer = L.layerGroup().addTo(map);
  var form = $('fcForm');
  $('fcShow').addEventListener('click', function () { fc.show = !fc.show; fcSave(); fcDraw(); fcRender(); });
  fcDraw(); if (!fcOk) return;
  form.addEventListener('submit', function (ev) {
    ev.preventDefault(); if (fcBusy) return;
    var email = $('fcEmail').value.trim(), pass = $('fcPass').value; if (!email || !pass) return;
    fcBusy = true; $('fcGo').disabled = true;
    fcFetchAll(email, pass, fcMsg).then(function (items) {
      fc.items = items; fc.ts = Date.now(); fc.own = true; fcSave(); fcScore(); $('fcPass').value = ''; delete form.dataset.open;
      fcMsg(items.length ? '' : 'O Fogo Cruzado não tem nenhum registro dentro da área do mapa nos últimos 12 meses.');
    }).catch(function (e) {
      fcMsg(e.status === 401 || e.status === 403 || /unauthor/i.test(e.message) ? 'O Fogo Cruzado não aceitou esse e-mail e senha. Confira os dois; a conta é a criada no site deles.'
        : e.status === 429 ? 'O Fogo Cruzado pediu para esperar um pouco. Tente de novo em alguns minutos; os registros anteriores foram mantidos.'
          : e instanceof TypeError ? 'Não consegui falar com o Fogo Cruzado. Veja se há sinal e tente de novo.'
            : 'A busca no Fogo Cruzado falhou (' + e.message + '). Os registros anteriores foram mantidos.');
    }).then(function () { fcBusy = false; $('fcGo').disabled = false; fcDraw(); render(); queueStrip(); if (selEdge >= 0 && !$('sheet').hidden) fillSheet(selEdge); });
  });
  $('fcUpdate').addEventListener('click', function () { form.dataset.open = '1'; form.hidden = false; ($('fcEmail').value ? $('fcPass') : $('fcEmail')).focus(); });
  $('fcClear').addEventListener('click', function () { fcUseBase(); fcSave(); fcScore(); delete form.dataset.open; fcMsg(''); fcDraw(); render(); queueStrip(); });
}
function afterAdopt() {
  applyMarks(); drawMarks(); resolvePoints(); syncInputs(); render(); queueStrip(); setSave();
}
function syncInputs() {
  $('fica').value = String(state.stay);
  [['wI', 'oI'], ['wD', 'oD'], ['wM', 'oM'], ['wG', 'oG']].forEach(function (p) { $(p[0]).value = state[p[0]]; $(p[1]).textContent = (state[p[0]] / 100).toFixed(1).replace('.', ','); });
  $('vel').value = state.vel; $('oV').textContent = (state.vel / 10).toFixed(1).replace('.', ',');
}

function wire() {
  var days = $('days'), t = rioToday(), dow0 = new Date(Date.UTC(t.y, t.m, t.d)).getUTCDay();
  for (var i = 0; i < 7; i++) (function (i) {
    var b = el('button', 'btn', i === 0 ? 'hoje' : i === 1 ? 'amanhã' : DOW[(dow0 + i) % 7]); b.type = 'button';
    b.addEventListener('click', function () { if (state.now) { state.min = rioToday().min; state.now = false; } state.day = i; render(); queueStrip(); });
    days.appendChild(b);
  })(i);
  var ax = $('axis'); for (i = 0; i < 24; i++) ax.appendChild(el('span', null, i % 3 === 0 ? i + 'h' : ''));
  $('hora').addEventListener('input', function () { if (state.now) state.day = 0; state.now = false; state.min = +this.value; render(); });
  $('btnNow').addEventListener('click', function () { var dayWas = curDay(); state.now = true; state.day = 0; render(); if (dayWas) queueStrip(); });
  $('fica').addEventListener('change', function () { state.stay = +this.value; touch(); render(); queueStrip(); });
  $('perfil').addEventListener('click', function (ev) { var b = ev.target.closest('button'); if (!b) return; state.profile = +b.dataset.p; touch(); render(); queueStrip(); });
  $('strip').addEventListener('click', function (ev) { var b = ev.target.closest('button'); if (!b) return; if (state.now) state.day = 0; state.now = false; state.min = +b.dataset.h * 60; render(); });
  $('strip').addEventListener('pointerover', function (ev) { var b = ev.target.closest('button'); if (b) stripTip(+b.dataset.h); });
  $('strip').addEventListener('focusin', function (ev) { var b = ev.target.closest('button'); if (b) stripTip(+b.dataset.h); });
  $('strip').addEventListener('pointerleave', function () { stripTip(-1); });
  [['wI', 'oI'], ['wD', 'oD'], ['wM', 'oM'], ['wG', 'oG'], ['vel', 'oV']].forEach(function (p) {
    $(p[0]).addEventListener('input', function () { state[p[0]] = +this.value; $(p[1]).textContent = (state[p[0]] / (p[0] === 'vel' ? 10 : 100)).toFixed(1).replace('.', ','); render(); });
    $(p[0]).addEventListener('change', function () { touch(); queueStrip(); });
  });
  $('brushes').addEventListener('click', function (ev) { var b = ev.target.closest('button'); if (b) setBrush(brush === b.dataset.b ? null : b.dataset.b); });
  $('paintDone').addEventListener('click', function () { setBrush(null); });
  var cm = $('clearMarks'), armT = 0;
  cm.addEventListener('click', function () {
    if (cm.dataset.arm !== '1') { cm.dataset.arm = '1'; cm.textContent = 'Confirmar: apagar todas'; armT = setTimeout(function () { cm.dataset.arm = ''; cm.textContent = 'Apagar todas as marcações'; }, 4000); return; }
    clearTimeout(armT); cm.dataset.arm = ''; cm.textContent = 'Apagar todas as marcações';
    markOf.fill(0); marksFromArray(); drawMarks(); touch(); render(); queueStrip();
  });
  $('shClose').addEventListener('click', function () { $('sheet').hidden = true; });
  $('shHome').addEventListener('click', function () { var p = sheetClick || L.latLng(edgeMid(selEdge)); var n = nearestNode(p.lat, p.lng); state.home = [+NLAT[n].toFixed(5), +NLON[n].toFixed(5)]; touch(); resolvePoints(); $('sheet').hidden = true; render(); queueStrip(); fitRoute(); });
  $('shDest').addEventListener('click', function () { var p = sheetClick || L.latLng(edgeMid(selEdge)); var n = nearestNode(p.lat, p.lng); state.dest = [+NLAT[n].toFixed(5), +NLON[n].toFixed(5)]; touch(); resolvePoints(); $('sheet').hidden = true; render(); queueStrip(); fitRoute(); });
  $('destAuto').addEventListener('click', function () { state.dest = null; touch(); resolvePoints(); render(); queueStrip(); fitRoute(); });
  $('shMarks').addEventListener('click', function (ev) { var b = ev.target.closest('button'); if (!b || selEdge < 0) return; setMark(selEdge, b.dataset.b, $('shWhole').checked); });
  // busca de rua
  var inp = $('busca'), sug = $('sug'), keys = NAMES.map(function (n, i) { return { n: n, k: norm(n), i: i }; });
  function parseCoords(s) {              // coordenadas coladas do app de mapas: decimal, com vírgula decimal, graus-minutos-segundos ou link
    var m = s.match(/(\d{1,2})\s*°\s*(\d{1,2})\s*['′]\s*([\d.,]+)\s*["″]?\s*([NS])[\s,;]+(\d{1,3})\s*°\s*(\d{1,2})\s*['′]\s*([\d.,]+)\s*["″]?\s*([WOEL])/i);
    if (m) return [(+m[1] + m[2] / 60 + parseFloat(m[3].replace(',', '.')) / 3600) * (/s/i.test(m[4]) ? -1 : 1), (+m[5] + m[6] / 60 + parseFloat(m[7].replace(',', '.')) / 3600) * (/[wo]/i.test(m[8]) ? -1 : 1)];
    m = s.match(/(-?\d{1,2}\.\d{3,})\s*(?:[,;\s]|%2C|!4d)\s*(-?\d{1,3}\.\d{3,})/i);
    if (m) return [+m[1], +m[2]];
    m = s.match(/(-?\d{1,2}),(\d{3,})\s*[;,\s]\s*(-?\d{1,3}),(\d{3,})/);
    if (m) return [parseFloat(m[1] + '.' + m[2]), parseFloat(m[3] + '.' + m[4])];
    return null;
  }
  function showSug() {
    var q = norm(inp.value.trim()); sug.textContent = '';
    var cc = parseCoords(inp.value);
    if (cc) {
      var b0 = el('button'); b0.type = 'button';
      if (!(cc[0] >= bbox[0] && cc[0] <= bbox[2] && cc[1] >= bbox[1] && cc[1] <= bbox[3])) { b0.textContent = 'Esse ponto fica fora da área do mapa (só o Recreio está carregado).'; b0.disabled = true; sug.appendChild(b0); return; }
      b0.textContent = 'Sair deste ponto (' + cc[0].toFixed(5) + ', ' + cc[1].toFixed(5) + ')';
      b0.addEventListener('click', function () {
        var n = nearestNode(cc[0], cc[1]); state.home = [+NLAT[n].toFixed(5), +NLON[n].toFixed(5)];
        touch(); resolvePoints(); sug.textContent = ''; inp.value = ''; render(); queueStrip(); fitRoute();
      });
      sug.appendChild(b0); return;
    }
    if (q.length < 2) return;
    keys.filter(function (x) { return x.k.indexOf(q) >= 0; }).sort(function (a, b) { return a.k.indexOf(q) - b.k.indexOf(q) || a.n.length - b.n.length; }).slice(0, 7).forEach(function (x) {
      var b = el('button', null, x.n); b.type = 'button'; b.setAttribute('role', 'option');
      b.addEventListener('click', function () {
        var es = [], pts = []; for (var e = 0; e < NE; e++) if (ENAME[e] === x.i) { es.push(e); pts = pts.concat(ELL[e]); }
        sug.textContent = ''; inp.value = x.n; if (!pts.length) return;
        map.fitBounds(L.latLngBounds(pts).pad(0.25), { maxZoom: 17 }); flash(es);
      });
      sug.appendChild(b);
    });
  }
  inp.addEventListener('input', showSug);
  inp.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); var f = sug.querySelector('button'); if (f) f.click(); } if (ev.key === 'Escape') sug.textContent = ''; });
  document.addEventListener('click', function (ev) { if (!ev.target.closest('.search')) sug.textContent = ''; });
  // GPS: só existe quando a página roda num site próprio; dentro do Claude a localização é bloqueada
  if (gpsOk) {
    $('gpsRow').hidden = false;
    $('pasteHint').textContent = 'A posição é usada só neste aparelho, nada é enviado. Também dá para colar coordenadas no campo acima.';
    $('gpsHome').addEventListener('click', function () {
      gpsMsg('Buscando sua posição…');
      navigator.geolocation.getCurrentPosition(function (pos) {
        var la = pos.coords.latitude, lo = pos.coords.longitude;
        if (!inArea(la, lo)) { gpsMsg('Você está fora da área do mapa (só o Recreio está carregado).'); return; }
        showMe(pos); var n = nearestNode(la, lo); state.home = [+NLAT[n].toFixed(5), +NLON[n].toFixed(5)];
        touch(); resolvePoints(); render(); queueStrip(); fitRoute();
        gpsMsg(pos.coords.accuracy > 80 ? 'Precisão de uns ' + Math.round(pos.coords.accuracy / 10) * 10 + ' m. Confira no mapa se o ponto de saída ficou na rua certa.' : '');
      }, gpsErr, { enableHighAccuracy: true, timeout: 20000, maximumAge: 10000 });
    });
    $('gpsWatch').addEventListener('click', function () {
      if (watchId != null) { navigator.geolocation.clearWatch(watchId); watchId = null; hideMe(); this.setAttribute('aria-pressed', 'false'); gpsMsg(''); return; }
      var first = true, btn = this; btn.setAttribute('aria-pressed', 'true'); gpsMsg('Buscando sua posição…');
      watchId = navigator.geolocation.watchPosition(function (pos) {
        showMe(pos); gpsMsg(inArea(pos.coords.latitude, pos.coords.longitude) ? '' : 'Você está fora da área do mapa.');
        if (first && inArea(pos.coords.latitude, pos.coords.longitude)) { first = false; map.setView([pos.coords.latitude, pos.coords.longitude], Math.max(map.getZoom(), 16)); }
      }, function (e) { gpsErr(e); if (e && e.code === 1) { navigator.geolocation.clearWatch(watchId); watchId = null; btn.setAttribute('aria-pressed', 'false'); } }, { enableHighAccuracy: true, maximumAge: 5000 });
    });
  }
  // mapa maior no celular
  var mq = window.matchMedia('(max-width:820px)'), mb = $('mapBig');
  function mqSync() { mb.hidden = !mq.matches; if (!mq.matches) $('app').classList.remove('mapbig'); if (map) map.invalidateSize(); }
  mq.addEventListener('change', mqSync); mqSync();
  mb.addEventListener('click', function () { var on = $('app').classList.toggle('mapbig'); mb.textContent = on ? 'Mapa menor' : 'Mapa maior'; setTimeout(function () { map.invalidateSize(); }, 30); });
  window.addEventListener('resize', function () { if (map) map.invalidateSize(); });
  setInterval(function () { if (!state.now || !ready) return; var b = Math.floor(rioToday().min / 5); if (b !== lastNowBucket) { lastNowBucket = b; render(); } else $('clock').textContent = hhmm(rioToday().min); }, 20000);
}

// ---------------------------------------------------------------- início
function start(hotData) {
  loadLocal();
  if (hotData && typeof hotData === 'object' && hotData.ts !== undefined) adopt(hotData);
  fetch('data.json').then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (recs) {
    prepare(recs);
    dist = new Float64Array(NN); prevE = new Int32Array(NN); Rw1 = new Float32Array(NE); Rw2 = new Float32Array(NE); costW = new Float32Array(NE); compW = new Float32Array(NE * NC);
    $('osmDate').textContent = 'cópia de ' + D.meta.osm_date.split('-').reverse().join('/'); $('litCov').textContent = String(Math.round(D.meta.light_cov || D.meta.lit_cov));
    $('c1746').textContent = D.meta.c1746 ? D.meta.c1746.split('-').reverse().join('/') : 'data não informada';
    initMap(); wire(); wireFc(); applyMarks(); drawMarks(); resolvePoints(); syncInputs();
    ready = true; lastNowBucket = Math.floor(rioToday().min / 5);
    render(); buildStrip(); fitRoute(); setSave();
    $('loading').hidden = true;
    initCloud();
  }).catch(function (err) {
    $('loading').textContent = 'Não consegui carregar as ruas (' + (err && err.message ? err.message : 'erro') + '). Recarregue a página para tentar de novo.';
  });
}
if (!window.claude && window.top === window.self && 'serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(function () { });
// para conferência: quantos km de via caem em cada nível no horário mostrado
window.olhoNiveis = function () { var by = [0, 0, 0, 0]; for (var e = 0; e < NE; e++) by[lvOf(R[e])] += EL[e]; return by.map(function (m) { return Math.round(m / 100) / 10; }); };
// para conferência: efeito dos tiroteios na nota no horário mostrado (compara com o peso zerado)
window.olhoTiros = function () {
  var keep = state.wG, ctx = ctxFor(curDay(), curMin()), a = new Float32Array(NE), z = new Float32Array(NE), o = { trechos: NE, tocados: 0, pctComprimento: 0, fortes: 0, subiramDeNivel: 0, maiorAumento: 0, ondeMaior: -1 }, len = 0, tot = 0;
  state.wG = 100; computeR(ctx, a); state.wG = 0; computeR(ctx, z); state.wG = keep;
  for (var e = 0; e < NE; e++) {
    tot += EL[e]; if (FCG[e] > 0.02) { o.tocados++; len += EL[e]; if (FCG[e] > 0.6) o.fortes++; }
    if (lvOf(a[e]) > lvOf(z[e])) o.subiramDeNivel++;
    if (a[e] - z[e] > o.maiorAumento) { o.maiorAumento = a[e] - z[e]; o.ondeMaior = e; }
  }
  o.pctComprimento = Math.round(100 * len / tot); o.maiorAumento = Math.round(o.maiorAumento * 100);
  return o;
};
var hot = window.claude && window.claude.hot;
if (hot && hot.snapshot) hot.snapshot(function () { return persistObj(true); });
if (hot && hot.ready) hot.ready(start); else start((hot && hot.data) || {});
})();
