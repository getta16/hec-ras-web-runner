// Node helpers shared by tools/test.js and tools/verify.js: load the engine, read a HEC-RAS project folder,
// run a plan and flatten the results into one row per section and profile (like HEC-RAS's Profile Output Table).
'use strict';
const fs = require('fs');
const path = require('path');

require(path.join(__dirname, '..', '..', 'engine.js'));
const R = globalThis.MiniRAS;

// read every HEC-RAS text file of a project folder
function readFolder(dir) {
  const files = {};
  for (const n of fs.readdirSync(dir)) {
    const p = path.join(dir, n);
    if (fs.statSync(p).isFile() && (/\.prj$/i.test(n) || R.extOf(n))) files[n] = fs.readFileSync(p, 'latin1');
  }
  return files;
}

// same choices as buildProject in app.js: the RAS .prj (it has "Proj Title="), its own g/f/u/p files first
function project(files) {
  const names = Object.keys(files);
  const prjName = names.find(n => /\.prj$/i.test(n) && /^Proj Title=/m.test(files[n]));
  if (!prjName) throw new Error('no HEC-RAS .prj file');
  const prj = R.readPrj(files[prjName]);
  const stem = prjName.replace(/\.prj$/i, '');
  const byExt = {};
  for (const n of names) {
    const e = R.extOf(n); if (!e) continue;
    if (!byExt[e] || n.replace(/\.[a-z]\d\d$/i, '') === stem) byExt[e] = n;
  }
  const plans = Object.keys(byExt).filter(e => e[0] === 'p').sort().map(e => Object.assign(R.readPlan(files[byExt[e]]), { ext: e }));
  return { files, prj, byExt, plans };
}

function runPlan(P, planExt, opt = {}) {
  const pl = P.plans.find(p => p.ext === planExt) || P.plans[0];
  if (!pl) throw new Error('project has no plan');
  const gExt = P.byExt[pl.geom] ? pl.geom : Object.keys(P.byExt).find(e => e[0] === 'g');
  const fExt = P.byExt[pl.flow] ? pl.flow : Object.keys(P.byExt).find(e => e[0] === 'f' || e[0] === 'u');
  const G = R.readGeom(P.files[P.byExt[gExt]]);
  const fText = P.files[P.byExt[fExt]];
  const F = fExt[0] === 'u' ? R.readUnsteady(fText, pl.start) : R.readFlow(fText);
  const out = R.compute(G, F, Object.assign({ units: P.prj.units, regime: opt.regime || pl.regime || 'sub', maxTrials: pl.maxTrials, maxErr: pl.maxErr, critMulti: pl.critMulti, optLat: pl.optLat, optJunc: pl.optJunc }, opt.compute));
  return { plan: pl, out, rows: rows(out) };
}

// one row per section × profile, upstream → downstream, with HEC-RAS column meanings
function rows(out) {
  const L = [];
  for (const o of out.reaches) for (const s of o.res) s.p.forEach((st, p) => L.push({
    river: o.river, reach: o.reach, rs: s.rs, profile: out.profiles[p],
    Q: st.Q, minEl: st.minEl, ws: st.ws, crit: st.crit, eg: st.eg, sf: st.sf, vch: st.vch, A: st.A, T: st.Ttot, fr: st.fr, qL: st.q[0], qC: st.q[1], qR: st.q[2],
  }));
  return L;
}

// ---------- HEC-RAS profile tables ----------
// column name → field
const COLS = [
  [/^river$/, 'river'], [/^reach$/, 'reach'], [/^riversta(tion)?$|^rs$/, 'rs'], [/^profile$|^prof$/, 'profile'],
  [/^qtotal$/, 'Q'], [/^minchel$/, 'minEl'], [/^wselev$/, 'ws'], [/^critws$/, 'crit'], [/^egelev$/, 'eg'],
  [/^egslope$/, 'sf'], [/^velchnl$/, 'vch'], [/^flowarea$/, 'A'], [/^topwidth$/, 'T'], [/^froudechl$/, 'fr'],
  [/^qleft$/, 'qL'], [/^qchannel$/, 'qC'], [/^qright$/, 'qR'],
];
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
function readRef(file) {
  const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  // the separator is sniffed on the header line, since a title line may come first
  const hi = lines.findIndex(l => /(^|[\t;,"])\s*w\.?s\.? ?elev|\s{2}w\.?s\.? ?elev/i.test(l));
  const sep = ['\t', ';', ','].find(c => hi >= 0 && lines[hi].includes(c)) || /\s{2,}/;
  const split = (l) => l.split(sep).map(s => s.trim().replace(/^"|"$/g, ''));
  if (hi < 0) throw new Error(`${file}: no "W.S. Elev" column header`);
  const head = split(lines[hi]).map(h => (COLS.find(([re]) => re.test(norm(h))) || [])[1] || null);
  const out = [];
  for (const l of lines.slice(hi + 1)) {
    const c = split(l), r = {};
    // HEC-RAS writes 3.4E+38 (or leaves a blank) for values it did not compute, such as Crit W.S. on most sections
    head.forEach((f, i) => { if (!f) return; if (['river', 'reach', 'rs', 'profile'].includes(f)) r[f] = c[i]; else { const v = parseFloat(c[i]); r[f] = Math.abs(v) < 1e30 ? v : NaN; } });
    if (r.rs == null || !Number.isFinite(r.ws)) continue; // units row, structures, blank results
    out.push(r);
  }
  return out;
}

const rsKey = (rs) => { const v = R.rsNum(rs); return Number.isFinite(v) ? String(+v.toFixed(4)) : String(rs).trim(); };

module.exports = { R, readFolder, project, runPlan, rows, readRef, rsKey };
