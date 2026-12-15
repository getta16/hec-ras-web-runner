// Builds the sample HEC-RAS projects in data/<id>/ and the bundle data/samples.js (so the page also works from file://).
// node tools/make-samples.js
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', 'data');

const f = (v, w) => { let s = String(+(+v).toFixed(3)); if (s.length > w) s = String(+(+v).toFixed(1)); return s.padStart(w); };
const rows = (vals, per, w) => { const o = []; for (let i = 0; i < vals.length; i += per) o.push(vals.slice(i, i + per).map(v => f(v, w)).join('')); return o; };

// a reach polyline: points from upstream to downstream, sampled from fn(t) t∈[0,1]
function polyline(fn, n = 40) { const p = []; for (let i = 0; i <= n; i++) p.push(fn(i / n)); return p; }
function cumLen(p) { const d = [0]; for (let i = 1; i < p.length; i++) d.push(d[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1])); return d; }
function along(p, s) { // point + unit tangent at arclength s
  const d = cumLen(p); s = Math.max(0, Math.min(d[d.length - 1], s));
  let i = 1; while (i < d.length - 1 && d[i] < s) i++;
  const t = (s - d[i - 1]) / ((d[i] - d[i - 1]) || 1);
  const x = p[i - 1][0] + t * (p[i][0] - p[i - 1][0]), y = p[i - 1][1] + t * (p[i][1] - p[i - 1][1]);
  const L = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]) || 1;
  return [x, y, (p[i][0] - p[i - 1][0]) / L, (p[i][1] - p[i - 1][1]) / L];
}

// xs: {rs, lenL, lenC, lenR, pts:[[sta,el]], mann:[[sta,n]], bankL, bankR, exp, cnt, desc}
function reachText(river, reach, xy, xsList) {
  const L = [`River Reach=${river.padEnd(16)},${reach.padEnd(16)}`, `Reach XY= ${xy.length} `];
  L.push(...rows(xy.flat(), 4, 16));
  const len = cumLen(xy), total = len[len.length - 1];
  const chainTotal = xsList.slice(0, -1).reduce((a, x) => a + x.lenC, 0);
  let fromUp = 0;
  L.push(`Rch Text X Y=${xy[Math.floor(xy.length / 2)].join(',')}`, 'Reverse River Text= 0 ');
  for (const x of xsList) {
    const [cx, cy, tx, ty] = along(xy, fromUp / (chainTotal || 1) * total);
    const w = x.pts[x.pts.length - 1][0] - x.pts[0][0], mid = (x.bankL + x.bankR) / 2;
    const nx = -ty, ny = tx; // left of the downstream direction
    const a = [cx + nx * (mid - x.pts[0][0]), cy + ny * (mid - x.pts[0][0])], b = [a[0] - nx * w, a[1] - ny * w];
    L.push('', `Type RM Length L Ch R = 1 ,${String(x.rs).padEnd(8)},${x.lenL},${x.lenC},${x.lenR}`);
    L.push('BEGIN DESCRIPTION:', x.desc || '', 'END DESCRIPTION:');
    L.push('XS GIS Cut Line=2', ...rows([...a, ...b], 4, 16));
    L.push('Node Last Edited Time=Dec/04/2026 09:00:00');
    L.push(`#Sta/Elev= ${x.pts.length} `, ...rows(x.pts.flat(), 10, 8));
    L.push(`#Mann= ${x.mann.length} , 0 , 0 `, ...rows(x.mann.flatMap(([s, n]) => [s, n, 0]), 9, 8));
    L.push(`Bank Sta=${x.bankL},${x.bankR}`, 'XS Rating Curve= 0 ,0', 'XS HTab Starting El and Incr=' + (x.pts.reduce((m, p) => Math.min(m, p[1]), 1e9) + 0.3).toFixed(2) + ',0.3, 100 ', 'XS HTab Horizontal Distribution= 0 , 0 , 0 ');
    L.push(`Exp/Cntr=${x.exp ?? 0.3},${x.cnt ?? 0.1}`);
    fromUp += x.lenC;
  }
  return L;
}
function geomText(title, reaches, junctions = []) {
  const L = [`Geom Title=${title}`, 'Program Version=6.50', 'Viewing Rectangle= 0 , 1 , 1 , 0 ', ''];
  for (const j of junctions) {
    L.push(`Junct Name=${j.name.padEnd(16)}`, 'Junct Desc=, 0 , 0 ,-1 ,0', `Junct X Y & Text X Y=${j.xy.join(',')},${j.xy.join(',')}`);
    for (const u of j.up) L.push(`Up River,Reach=${u[0].padEnd(16)},${u[1].padEnd(16)}`);
    for (const d of j.dn) L.push(`Dn River,Reach=${d[0].padEnd(16)},${d[1].padEnd(16)}`);
    for (const d of j.len) L.push(`Junc L&A=${d},0`);
    L.push('Junc Method= 0 ,0 ,0', '');
  }
  for (const r of reaches) L.push(...reachText(r.river, r.reach, r.xy, r.xs), '');
  L.push('LCMann Time=Dec/30/1899 00:00:00', 'Chan Stop Cuts=-1', '', 'Use User Specified Reach Order=0', 'GIS Ratio Cuts To Invert=-1');
  return L.join('\r\n') + '\r\n';
}
function flowText(title, profiles, changes, bounds) {
  const L = [`Flow Title=${title}`, 'Program Version=6.50', `Number of Profiles= ${profiles.length} `, `Profile Names=${profiles.join(',')}`];
  for (const c of changes) L.push(`River Rch & RM=${c.river.padEnd(16)},${c.reach.padEnd(16)},${c.rs}`, ...rows(c.q, 10, 8));
  for (const b of bounds) for (let p = 0; p < profiles.length; p++) {
    L.push(`Boundary for River Rch & Prof#=${b.river.padEnd(16)},${b.reach.padEnd(16)}, ${p + 1} `);
    const code = { none: 0, known: 1, critical: 2, normal: 3 };
    for (const [E, s] of [['Up', b.up], ['Dn', b.dn]]) {
      const v = typeof s.value === 'function' ? s.value(p) : s.value;
      L.push(`${E} Type= ${code[s.type]} `);
      if (s.type === 'normal') L.push(`${E} Slope=${v}`);
      if (s.type === 'known') L.push(`${E} Known WS=${v}`);
    }
  }
  L.push('DSS Import StartDate=', 'DSS Import StartTime=', 'DSS Import EndDate=', 'DSS Import EndTime=', 'DSS Import GetInterval= 0 ', 'DSS Import Interval=', 'DSS Import GetPeak= 0 ', 'DSS Import FillOption= 0 ');
  return L.join('\r\n') + '\r\n';
}
function planText(title, short, g, fl, regime) {
  return [`Plan Title=${title}`, 'Program Version=6.50', `Short Identifier=${short}`, 'Simulation Date=,,,', `Geom File=${g}`, `Flow File=${fl}`,
    regime === 'mixed' ? 'Mixed Flow' : regime === 'super' ? 'Supercritical Flow' : 'Subcritical Flow',
    'Run HTab= 1 ', 'Run UNet= 0 ', 'Run Sediment= 0 ', 'Run PostProcess= 0 ', 'Run WQNet= 0 ', 'UNET Use Existing IB Tables=-1 ', 'PS Cores=-1', ''].join('\r\n');
}
function prjText(title, units, cur, files) {
  const L = [`Proj Title=${title}`, `Current Plan=${cur}`, 'Default Exp/Contr=0.3,0.1', units === 'SI' ? 'SI Units' : 'English Units'];
  for (const g of files.g) L.push(`Geom File=${g}`);
  for (const q of files.f) L.push(`Flow File=${q}`);
  for (const p of files.p) L.push(`Plan File=${p}`);
  L.push('Y Axis Title=Elevation', 'X Axis Title(PF)=Main Channel Distance', 'X Axis Title(XS)=Station', 'BEGIN DESCRIPTION:', 'END DESCRIPTION:', 'DSS Start Date=', 'DSS Start Time=', 'DSS End Date=', 'DSS End Time=');
  return L.join('\r\n') + '\r\n';
}

// compound channel: floodplain elevation fp, bed elevation bed, channel bottom width b, floodplain half-widths
function compound({ bed, depth = 3, b = 30, side = 2, lf = 120, rf = 120, lift = 3 }) {
  const fp = bed + depth, x0 = lf, xs = [];
  xs.push([0, fp + lift], [lf * 0.3, fp + 0.8], [lf * 0.85, fp + 0.2], [x0, fp]);
  xs.push([x0 + depth * side, bed], [x0 + depth * side + b, bed]);
  const xr = x0 + 2 * depth * side + b;
  xs.push([xr, fp], [xr + rf * 0.15, fp + 0.15], [xr + rf * 0.7, fp + 0.9], [xr + rf, fp + lift]);
  return { pts: xs.map(([s, e]) => [+s.toFixed(2), +e.toFixed(3)]), bankL: x0, bankR: +xr.toFixed(2) };
}

const samples = [];
function emit(id, name, files) {
  const dir = path.join(ROOT, id);
  fs.mkdirSync(dir, { recursive: true });
  for (const [n, t] of Object.entries(files)) fs.writeFileSync(path.join(dir, n), t);
  samples.push({ id, name, files });
}

// ---- 1. single compound reach, subcritical, 3 return periods (SI)
{
  const river = 'Khlong Tha', reach = 'Main';
  const xs = [];
  for (let i = 0; i <= 20; i++) {
    const rs = 4000 - i * 200;
    const bed = 10 + rs * 0.0008;
    const narrow = rs <= 2400 && rs >= 1800; // bridge-less constriction: floodplains squeezed by road fill
    const c = compound({ bed, depth: 3 + (i % 3) * 0.15, b: 28 + (i % 4) * 2, lf: narrow ? 35 : 130, rf: narrow ? 30 : 110 + (i % 5) * 8 });
    const bend = Math.sin(i / 3);
    xs.push({ rs, lenL: i === 20 ? 0 : Math.round(200 + 25 * bend), lenC: i === 20 ? 0 : 200, lenR: i === 20 ? 0 : Math.round(200 - 25 * bend),
      ...c, mann: [[0, narrow ? 0.045 : 0.06], [c.bankL, 0.035], [c.bankR, narrow ? 0.045 : 0.08]],
      exp: narrow || rs === 1600 ? 0.5 : 0.3, cnt: narrow || rs === 2600 ? 0.3 : 0.1,
      desc: narrow ? 'Floodplain narrowed by road embankments' : '' });
  }
  const xy = polyline(t => [1000 + 3200 * t + 260 * Math.sin(t * 9), 5000 - 1800 * t + 300 * Math.cos(t * 7)]);
  emit('khlong_tha', 'Khlong Tha · single reach (SI)', {
    'KhlongTha.prj': prjText('Khlong Tha floodplain study', 'SI', 'p01', { g: ['g01'], f: ['f01'], p: ['p01'] }),
    'KhlongTha.g01': geomText('Existing channel', [{ river, reach, xy, xs }]),
    'KhlongTha.f01': flowText('Design floods', ['Q2', 'Q10', 'Q100'], [
      { river, reach, rs: 4000, q: [120, 260, 520] }, { river, reach, rs: 2000, q: [140, 300, 600] }],
      [{ river, reach, up: { type: 'none' }, dn: { type: 'normal', value: 0.0008 } }]),
    'KhlongTha.p01': planText('Steady design floods', 'Design', 'g01', 'f01', 'sub'),
  });
}

// ---- 2. steep reach onto a mild one, mixed regime with a hydraulic jump (SI)
{
  const river = 'Huai Chan', reach = 'Gorge';
  const xs = []; let bed = 0;
  const rsList = []; for (let i = 0; i <= 24; i++) rsList.push(2400 - i * 100);
  const beds = {}; bed = 100;
  for (let i = rsList.length - 1; i >= 0; i--) { beds[rsList[i]] = bed; if (i > 0) bed += (rsList[i] >= 1200 ? 0.02 : 0.0015) * 100; }
  for (const rs of rsList) {
    const b = beds[rs];
    const pts = [[0, b + 6], [10, b + 5], [18, b + 0.4], [20, b], [40, b], [42, b + 0.4], [50, b + 5], [60, b + 6]];
    xs.push({ rs, lenL: rs === 0 ? 0 : 100, lenC: rs === 0 ? 0 : 100, lenR: rs === 0 ? 0 : 100, pts, bankL: 10, bankR: 50,
      mann: [[0, 0.05], [10, 0.03], [50, 0.05]], exp: 0.3, cnt: 0.1, desc: rs >= 1300 ? 'Steep concrete-lined chute' : '' });
  }
  const xy = polyline(t => [500 + 2400 * t, 2000 - 200 * Math.sin(t * 3)]);
  emit('huai_chan', 'Huai Chan · steep → mild, mixed flow (SI)', {
    'HuaiChan.prj': prjText('Huai Chan spillway channel', 'SI', 'p01', { g: ['g01'], f: ['f01'], p: ['p01', 'p02'] }),
    'HuaiChan.g01': geomText('Chute and outlet channel', [{ river, reach, xy, xs }]),
    'HuaiChan.f01': flowText('Spillway flows', ['Low', 'Design', 'PMF'], [{ river, reach, rs: 2400, q: [40, 150, 320] }],
      [{ river, reach, up: { type: 'critical' }, dn: { type: 'normal', value: 0.0015 } }]),
    'HuaiChan.p01': planText('Mixed flow regime', 'Mixed', 'g01', 'f01', 'mixed'),
    'HuaiChan.p02': planText('Subcritical only', 'Sub', 'g01', 'f01', 'sub'),
  });
}

// ---- 3. tributary confluence with a junction, known downstream stage (SI)
{
  const A = 'Mae Nam Sai', B = 'Khlong Lek';
  const mk = (rsTop, n, step, bedDn, slope, b, lf, rf, nCh) => {
    const out = [];
    for (let i = 0; i <= n; i++) {
      const rs = rsTop - i * step, bed = bedDn + (rs - (rsTop - n * step)) * slope;
      const c = compound({ bed, depth: 3.2, b, lf, rf });
      out.push({ rs, lenL: i === n ? 0 : step * 1.05, lenC: i === n ? 0 : step, lenR: i === n ? 0 : step * 0.95, ...c,
        mann: [[0, 0.07], [c.bankL, nCh], [c.bankR, 0.07]] });
    }
    return out;
  };
  const up = mk(6000, 10, 250, 20 + 3500 * 0.0006, 0.0006, 40, 150, 150, 0.033);
  const trib = mk(2500, 10, 250, 20 + 3500 * 0.0006, 0.0012, 18, 80, 80, 0.04);
  const low = mk(3500, 14, 250, 20, 0.0006, 55, 180, 180, 0.032);
  const J = [3000, 3000];
  const xyUp = polyline(t => [J[0] - 2500 * (1 - t) + 150 * Math.sin(t * 6) * (1 - t), J[1] + 1200 * (1 - t)]);
  const xyTr = polyline(t => [J[0] + 300 * (1 - t) * Math.sin(t * 4), J[1] - 2500 * (1 - t)]);
  const xyLo = polyline(t => [J[0] + 3500 * t, J[1] + 400 * Math.sin(t * 5)]);
  emit('mae_nam_sai', 'Mae Nam Sai · confluence with junction (SI)', {
    'MaeNamSai.prj': prjText('Mae Nam Sai confluence', 'SI', 'p01', { g: ['g01'], f: ['f01'], p: ['p01'] }),
    'MaeNamSai.g01': geomText('Confluence 2026', [
      { river: A, reach: 'Upper', xy: xyUp, xs: up }, { river: B, reach: 'Tributary', xy: xyTr, xs: trib }, { river: A, reach: 'Lower', xy: xyLo, xs: low }],
      [{ name: 'Sai Junction', xy: J, up: [[A, 'Upper'], [B, 'Tributary']], dn: [[A, 'Lower']], len: [0, 0] }]),
    'MaeNamSai.f01': flowText('Flood 2011 and design', ['Q25', 'Q100', 'Flood2011'], [
      { river: A, reach: 'Upper', rs: 6000, q: [380, 560, 640] },
      { river: B, reach: 'Tributary', rs: 2500, q: [110, 170, 230] },
      { river: A, reach: 'Lower', rs: 3500, q: [490, 730, 870] }],
      [{ river: A, reach: 'Lower', up: { type: 'none' }, dn: { type: 'known', value: (p) => [24.2, 25.1, 25.6][p] } }]),
    'MaeNamSai.p01': planText('Confluence steady', 'Steady', 'g01', 'f01', 'sub'),
  });
}

// ---- real project files copied as they are (text model files only)
for (const [id, name] of [['kraseaw', 'Kraseaw · HEC-RAS project (SI, unsteady → steady)'], ['kraseaw1', 'Kraseaw1 · lower sections deepened, 14 Dec 2026 (SI, unsteady → steady)']]) {
  const dir = path.join(ROOT, id), files = {};
  for (const n of fs.readdirSync(dir).sort()) files[n] = fs.readFileSync(path.join(dir, n), 'utf8');
  samples.unshift({ id, name, files });
}

const bundle = 'window.RAS_SAMPLES = ' + JSON.stringify(samples) + ';\n';
fs.writeFileSync(path.join(ROOT, 'samples.js'), '// generated by tools/make-samples.js — do not edit\n' + bundle);
console.log('wrote', samples.map(s => s.id).join(', '));
