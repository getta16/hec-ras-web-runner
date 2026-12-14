// Compare this engine with results exported from HEC-RAS.
//
//   node tools/verify.js <project folder> [--plan p01] [--ref file.csv] [--tol 0.02] [--out diff.csv]
//
// Reference: HEC-RAS → Profile Output Table (Standard Table 1) → File → Copy to Clipboard (or Write to text file),
// pasted into a .csv/.txt file. Tab, comma or semicolon separated; the units row under the header is skipped.
// Columns used when present: River, Reach, River Sta, Profile, Q Total, Min Ch El, W.S. Elev, Crit W.S., E.G. Elev,
// E.G. Slope, Vel Chnl, Flow Area, Top Width, Froude # Chl, Q Left, Q Channel, Q Right. Without --ref, every file in <folder>/ref/ named after
// a plan (p01.csv, p01.txt, ...) is checked against that plan.
// Exit code 1 when any |ΔWS| is above --tol (default 0.02 m in SI, 0.06 ft in US units).
'use strict';
const fs = require('fs');
const path = require('path');
const { readFolder, project, runPlan, readRef, rsKey } = require('./lib/project');

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const dir = args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));
if (!dir) { console.log(fs.readFileSync(__filename, 'utf8').split('\n').filter(l => l.startsWith('//')).map(l => l.slice(3)).join('\n')); process.exit(2); }

const low = (s) => String(s || '').trim().toLowerCase();

function compare(mine, ref, tol, units) {
  const refProfs = [...new Set(ref.map(r => r.profile))], myProfs = [...new Set(mine.map(r => r.profile))];
  const known = new Set(myProfs.map(low));
  let profMap = (p) => p;
  if (refProfs.length && !refProfs.some(p => known.has(low(p)))) {
    if (refProfs.length !== myProfs.length) throw new Error(`profile names differ: HEC-RAS [${refProfs.join(', ')}] vs here [${myProfs.join(', ')}]`);
    console.log(`  profile names differ, matched by order: ${refProfs.map((p, i) => `${p} → ${myProfs[i]}`).join(', ')}`);
    profMap = (p) => myProfs[refProfs.indexOf(p)];
  }
  const useRiver = ref.some(r => r.river), useReach = ref.some(r => r.reach);
  const idx = new Map();
  const k = (r, prof) => [useRiver ? low(r.river) : '', useReach ? low(r.reach) : '', rsKey(r.rs), low(prof)].join('|');
  for (const r of mine) idx.set(k(r, r.profile), r);
  const pairs = [], missing = [];
  for (const r of ref) {
    const m = idx.get(k(r, profMap(r.profile)));
    if (m) pairs.push({ ref: r, mine: m }); else missing.push(r);
  }
  const stat = (f) => {
    const d = pairs.filter(p => Number.isFinite(p.ref[f]) && Number.isFinite(p.mine[f])).map(p => p.mine[f] - p.ref[f]);
    if (!d.length) return null;
    const abs = d.map(Math.abs);
    return { n: d.length, max: Math.max(...abs), mean: d.reduce((a, b) => a + b, 0) / d.length, rmse: Math.sqrt(d.reduce((a, b) => a + b * b, 0) / d.length) };
  };
  const u = units === 'SI' ? { len: 'm', v: 'm/s', q: 'm³/s' } : { len: 'ft', v: 'ft/s', q: 'cfs' };
  console.log(`  matched ${pairs.length} of ${ref.length} HEC-RAS rows` + (missing.length ? `, ${missing.length} without a section here (first: RS ${missing[0].rs} ${missing[0].profile})` : ''));
  const fields = [['ws', 'W.S. Elev', u.len, 3], ['eg', 'E.G. Elev', u.len, 3], ['crit', 'Crit W.S.', u.len, 3], ['vch', 'Vel Chnl', u.v, 3], ['fr', 'Froude # Chl', '', 3], ['A', 'Flow Area', '', 2], ['T', 'Top Width', u.len, 2], ['Q', 'Q Total', u.q, 3], ['sf', 'E.G. Slope', '', 6], ['qL', 'Q Left', u.q, 3], ['qC', 'Q Channel', u.q, 3], ['qR', 'Q Right', u.q, 3]];
  console.log('  ' + 'field'.padEnd(14) + 'n'.padStart(6) + 'max |Δ|'.padStart(12) + 'mean Δ'.padStart(12) + 'RMSE'.padStart(12));
  for (const [f, name, un, d] of fields) {
    const s = stat(f); if (!s) continue;
    console.log('  ' + `${name}${un ? ` (${un})` : ''}`.padEnd(14).slice(0, 18).padEnd(14) + String(s.n).padStart(6) + s.max.toFixed(d).padStart(12) + s.mean.toFixed(d).padStart(12) + s.rmse.toFixed(d).padStart(12));
  }
  const worst = pairs.filter(p => Number.isFinite(p.ref.ws)).sort((a, b) => Math.abs(b.mine.ws - b.ref.ws) - Math.abs(a.mine.ws - a.ref.ws)).slice(0, 8);
  if (worst.length) {
    console.log(`  largest W.S. differences:`);
    for (const p of worst) console.log(`    ${p.mine.river} ${p.mine.reach} RS ${String(p.mine.rs).padEnd(10)} ${String(p.mine.profile).padEnd(12)} HEC-RAS ${p.ref.ws.toFixed(3)}  here ${p.mine.ws.toFixed(3)}  Δ ${(p.mine.ws - p.ref.ws >= 0 ? '+' : '') + (p.mine.ws - p.ref.ws).toFixed(3)}`);
  }
  const over = pairs.filter(p => !(Math.abs(p.mine.ws - p.ref.ws) <= tol)).length; // a NaN WS is a failure
  return { pairs, over };
}

function writeDiff(file, pairs) {
  const F = ['Q', 'ws', 'eg', 'crit', 'sf', 'vch', 'fr', 'A', 'T', 'qL', 'qC', 'qR'];
  const L = [['River', 'Reach', 'River Sta', 'Profile', ...F.flatMap(f => [`${f} HEC-RAS`, `${f} here`, `${f} diff`])].join(',')];
  for (const { ref, mine } of pairs) L.push([mine.river, mine.reach, mine.rs, mine.profile, ...F.flatMap(f => {
    const a = ref[f], b = mine[f];
    return Number.isFinite(a) ? [a, +b.toFixed(4), +(b - a).toFixed(4)] : ['', +b.toFixed(4), ''];
  })].join(','));
  fs.writeFileSync(file, L.join('\n') + '\n');
  console.log(`  differences written to ${file}`);
}

const P = project(readFolder(dir));
const tol = opt('--tol') != null ? +opt('--tol') : P.prj.units === 'SI' ? 0.02 : 0.06;
let jobs;
if (opt('--ref')) jobs = [{ plan: opt('--plan') || P.prj.currentPlan || P.plans[0].ext, file: opt('--ref') }];
else {
  const rd = path.join(dir, 'ref');
  jobs = fs.existsSync(rd) ? fs.readdirSync(rd).filter(n => /^p\d\d\.(csv|txt|tsv)$/i.test(n)).map(n => ({ plan: n.slice(0, 3).toLowerCase(), file: path.join(rd, n) })) : [];
  if (opt('--plan')) jobs = jobs.filter(j => j.plan === opt('--plan'));
  if (!jobs.length) { console.error(`no reference results: put HEC-RAS profile tables in ${rd}${path.sep}p01.csv (one per plan) or pass --ref`); process.exit(2); }
}
let fail = 0;
for (const j of jobs) {
  const { plan, out, rows } = runPlan(P, j.plan);
  console.log(`\n${P.prj.title || dir} · plan ${plan.ext} (${plan.title}) · ${out.regime} · vs ${path.basename(j.file)}`);
  for (const w of out.warnings) console.log(`  warning: ${w.code}${w.kinds ? ` (${w.kinds})` : ''}`);
  const { pairs, over } = compare(rows, readRef(j.file), tol, P.prj.units);
  if (opt('--out')) writeDiff(jobs.length > 1 ? opt('--out').replace(/(\.\w+)?$/, `.${plan.ext}$1`) : opt('--out'), pairs);
  console.log(over ? `  FAIL: ${over} rows with |ΔWS| > ${tol}` : `  OK: every |ΔWS| ≤ ${tol}`);
  if (over || !pairs.length) fail++;
}
process.exit(fail ? 1 : 0);
