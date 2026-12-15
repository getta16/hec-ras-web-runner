// Engine checks: analytic answers, ineffective flow areas, and a regression baseline of the sample projects.
//   node tools/test.js            run all checks
//   node tools/test.js --update   rewrite tools/baseline/*.json from the current engine (after an intended change)
'use strict';
const fs = require('fs');
const path = require('path');
const { R, readFolder, project, runPlan } = require('./lib/project');

const SI = { g: 9.81, kn: 1, tol: 0.0003, sys: 'SI' };
let pass = 0, fail = 0;
function check(name, ok, detail = '') { if (ok) pass++; else fail++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' · ' + detail : ''}`); }
const near = (name, got, want, tol) => check(name, Math.abs(got - want) <= tol, `got ${got.toFixed(5)}, want ${want.toFixed(5)}`);
const bisect = (f, a, b) => { for (let i = 0; i < 200; i++) { const m = (a + b) / 2; if (f(a) * f(m) <= 0) b = m; else a = m; } return (a + b) / 2; };

// a cross section object as readGeom makes it
const xsOf = (pts, opt = {}) => Object.assign({ rs: opt.rs || '1', lenL: 0, lenC: 0, lenR: 0, sta: pts.map(p => p[0]), elev: pts.map(p => p[1]),
  mann: [[pts[0][0], 0.03]], bankL: pts[0][0], bankR: pts[pts.length - 1][0], exp: 0.3, cnt: 0.1, ineff: [], block: [], levee: null }, opt);

// ---------- 1. analytic: rectangular and trapezoidal channels ----------
{
  const b = 10, n = 0.03, Q = 20, S = 0.001, z = 100;
  const x = xsOf([[0, z + 20], [0, z], [b, z], [b, z + 20]], { mann: [[0, n]] });
  const yn = bisect(y => (1 / n) * b * y * Math.pow(b * y / (b + 2 * y), 2 / 3) * Math.sqrt(S) - Q, 1e-6, 20);
  near('rectangular normal depth (Manning)', R.normalWS(x, Q, S, SI) - z, yn, 1e-3);
  const yc = Math.cbrt((Q / b) ** 2 / 9.81);
  near('rectangular critical depth (q²/g)^⅓', R.critWS(x, Q, SI) - z, yc, 1e-3);
  const p = R.sectionProps(x, z + 1.5, SI);
  near('rectangular area', p.A, b * 1.5, 1e-9);
  near('rectangular conveyance', p.K, (1 / n) * 15 * Math.pow(15 / 13, 2 / 3), 1e-6);
}
{
  const bw = 6, m = 2, n = 0.025, Q = 35, S = 0.0005, z = 50;
  const x = xsOf([[0, z + 10], [m * 10, z], [m * 10 + bw, z], [2 * m * 10 + bw, z + 10]], { mann: [[0, n]] });
  const K = (y) => { const A = (bw + m * y) * y, P = bw + 2 * y * Math.sqrt(1 + m * m); return (1 / n) * A * Math.pow(A / P, 2 / 3); };
  near('trapezoidal normal depth', R.normalWS(x, Q, S, SI) - z, bisect(y => K(y) * Math.sqrt(S) - Q, 1e-6, 10), 1e-3);
  near('trapezoidal critical depth', R.critWS(x, Q, SI) - z, bisect(y => Q * Q * (bw + 2 * m * y) / (9.81 * ((bw + m * y) * y) ** 3) - 1, 0.01, 10), 1e-3);
}

// ---------- 2. standard step on a long prismatic reach ----------
// geometry text written like HEC-RAS: the water surface must sit at normal depth from a normal-depth boundary,
// and an M2 curve from a critical-depth boundary must rise to normal depth far upstream
function prismGeom(nXS, dx, S0, extra = () => []) {
  const L = ['Geom Title=prism', 'River Reach=Test            ,Main            '];
  for (let i = 0; i < nXS; i++) {
    const z = (nXS - 1 - i) * dx * S0, rs = (nXS - 1 - i) * dx;
    L.push(`Type RM Length L Ch R = 1 ,${rs},${i < nXS - 1 ? dx : 0},${i < nXS - 1 ? dx : 0},${i < nXS - 1 ? dx : 0}`);
    const pts = [[0, z + 20], [0, z], [10, z], [10, z + 20]];
    L.push(`#Sta/Elev= ${pts.length} `, pts.flat().map(v => String(+v.toFixed(4)).padStart(8)).join(''));
    L.push('#Mann= 1 , 0 , 0 ', ['0', '.03', '0'].map(v => v.padStart(8)).join(''), 'Bank Sta=0,10', 'Exp/Cntr=0.3,0.1', ...extra(i));
  }
  return L.join('\r\n');
}
const flowOf = (Q, dn) => R.readFlow([`Flow Title=t`, 'Number of Profiles= 1 ', 'Profile Names=PF 1', 'River Rch & RM=Test            ,Main            ,9999',
  String(Q).padStart(8), 'Boundary for River Rch & Prof#=Test            ,Main            , 1 ', 'Up Type= 0 ', ...dn].join('\r\n'));
{
  const G = R.readGeom(prismGeom(41, 100, 0.001));
  const yn = bisect(y => (1 / 0.03) * 10 * y * Math.pow(10 * y / (10 + 2 * y), 2 / 3) * Math.sqrt(0.001) - 20, 1e-6, 20);
  const out = R.compute(G, flowOf(20, ['Dn Type= 3 ', 'Dn Slope=0.001']), { units: 'SI', regime: 'sub' });
  const res = out.reaches[0].res, depth = (i) => res[i].p[0].ws - res[i].x.elev[1];
  const maxDev = Math.max(...res.map((s, i) => Math.abs(depth(i) - yn)));
  check('uniform flow stays at normal depth along the reach', maxDev < 2e-3, `max |y − yn| ${maxDev.toFixed(5)} m`);
  const out2 = R.compute(G, flowOf(20, ['Dn Type= 2 ']), { units: 'SI', regime: 'sub' });
  const r2 = out2.reaches[0].res, d2 = (i) => r2[i].p[0].ws - r2[i].x.elev[1];
  const yc = Math.cbrt(4 / 9.81);
  near('M2 curve: critical depth at the outfall', d2(r2.length - 1), yc, 2e-3);
  check('M2 curve rises monotonically upstream', r2.every((s, i) => i === 0 || d2(i - 1) >= d2(i) - 1e-6));
  near('M2 curve reaches normal depth 4 km upstream', d2(0), yn, 5e-3);
}

// ---------- 3. ineffective flow areas ----------
{
  // compound section: channel 40–60 at 0, overbanks at 3 out to 0 and 100
  const pts = [[0, 6], [0.01, 3], [38, 3], [40, 0], [60, 0], [62, 3], [99.99, 3], [100, 6]];
  const base = { mann: [[0, 0.06], [40, 0.03], [60, 0.06]], bankL: 40, bankR: 60 };
  const plain = xsOf(pts, base);
  const right = (el, perm) => xsOf(pts, Object.assign({}, base, { ineff: [{ a: 62, b: 100, el, perm }] }));
  const ws = 4;
  const p0 = R.sectionProps(plain, ws, SI), pBelow = R.sectionProps(right(5, false), ws, SI), pAbove = R.sectionProps(right(3.5, false), ws, SI), pPerm = R.sectionProps(right(3.5, true), ws, SI);
  near('ineffective area above WS removes the right overbank flow area', p0.A - pBelow.A, 1 * (99.99 - 62) + 0.01 / 3 / 2, 1e-6);
  near('ineffective area: right overbank keeps only the bank slope 60–62', pBelow.z[2].A, 2 * (4 + 1) / 2, 1e-9);
  check('ineffective area: left overbank and channel unchanged', Math.abs(pBelow.z[0].K - p0.z[0].K) < 1e-9 && Math.abs(pBelow.z[1].K - p0.z[1].K) < 1e-9);
  check('ineffective area: total top width still counts its water', Math.abs(pBelow.Ttot - p0.T) < 1e-6 && pBelow.T < p0.T);
  check('ineffective area below WS turns effective', Math.abs(pAbove.A - p0.A) < 1e-9 && Math.abs(pAbove.K - p0.K) < 1e-6);
  check('permanent ineffective area stays ineffective above its elevation', Math.abs(pPerm.A - pBelow.A) < 1e-9);
  // a block inside the left overbank only takes its own part out
  const blk = xsOf(pts, Object.assign({}, base, { ineff: [{ a: 10, b: 20, el: 5, perm: false }] }));
  near('block 10–20 removes 10 m × 1 m of area', p0.A - R.sectionProps(blk, ws, SI).A, 10, 1e-6);

  // parsed from geometry text the way HEC-RAS writes it
  const L = ['Geom Title=ineff', 'River Reach=R               ,A               ', 'Type RM Length L Ch R = 1 ,100,0,0,0',
    `#Sta/Elev= ${pts.length} `, pts.flat().map(v => String(v).padStart(8)).join(''),
    '#Mann= 3 , 0 , 0 ', ['0', '.06', '0', '40', '.03', '0', '60', '.06', '0'].map(v => v.padStart(8)).join(''), 'Bank Sta=40,60',
    '#XS Ineff= 2 , 0 ', ['0', '30', '5', '70', '100', '3.5'].map(v => v.padStart(8)).join(''), 'Permanent Ineff=', '       F       T', 'Exp/Cntr=0.3,0.1'];
  const x = R.readGeom(L.join('\r\n')).reaches[0].xs[0];
  check('parse #XS Ineff triplets', JSON.stringify(x.ineff.map(b => [b.a, b.b, b.el])) === '[[0,30,5],[70,100,3.5]]');
  check('parse Permanent Ineff flags', x.ineff[0].perm === false && x.ineff[1].perm === true);
  check('parse keeps the records after the ineffective block', x.exp === 0.3 && x.bankR === 60);
}

// ---------- 4. regression baseline of the sample projects ----------
{
  const BASE = path.join(__dirname, 'baseline'), DATA = path.join(__dirname, '..', 'data');
  const update = process.argv.includes('--update');
  if (update) fs.mkdirSync(BASE, { recursive: true });
  for (const id of fs.readdirSync(DATA).filter(n => fs.statSync(path.join(DATA, n)).isDirectory())) {
    const P = project(readFolder(path.join(DATA, id)));
    for (const pl of P.plans) {
      const name = `${id}.${pl.ext}`, file = path.join(BASE, name + '.json');
      const now = runPlan(P, pl.ext).rows.map(r => [r.river, r.reach, r.rs, r.profile, +r.ws.toFixed(4), +r.eg.toFixed(4), +r.vch.toFixed(4)]);
      if (update) { fs.writeFileSync(file, JSON.stringify(now) + '\n'); console.log(`wrote ${path.relative(process.cwd(), file)}`); continue; }
      if (!fs.existsSync(file)) { check(`baseline ${name}`, false, 'missing: run node tools/test.js --update'); continue; }
      const old = JSON.parse(fs.readFileSync(file, 'utf8'));
      let worst = 0, at = '';
      if (old.length !== now.length) { check(`baseline ${name}`, false, `${old.length} rows before, ${now.length} now`); continue; }
      // a NaN (an engine failure, stored as null) counts as an infinite difference
      old.forEach((o, i) => { const d = Math.abs(o[4] - now[i][4]); if (!(d <= worst)) { worst = Number.isFinite(d) ? d : Infinity; at = `RS ${o[2]} ${o[3]}`; } });
      check(`baseline ${name} unchanged`, worst <= 1e-3, worst ? `max ΔWS ${worst.toFixed(4)} at ${at}` : `${now.length} rows`);
    }
  }
}

// ---------- 5. against HEC-RAS 7.0.2 ----------
// tools/hecras/ref/<sample>/pNN.csv: profile tables computed by HEC-RAS 7.0.2 (tools/hecras/run-hecras.ps1) from
// data/<sample> (or, for the models of tools/hecras/make-models.js, from that folder alone), with the other files of that folder copied over the project first (Kraseaw: a steady plan p02
// with the Peak/Mean/Min flows this page derives from the unsteady file). Every |ΔWS| must stay within 2 cm,
// except the known differences below, which must not grow.
{
  const { readRef, rsKey } = require('./lib/project');
  const KNOWN = {
    // RS 50000 (Min): the first trial lies below critical depth, HEC-RAS restarts its trials from critical depth,
    // uses all 20 and defaults to critical depth, although the energy balance has a subcritical root (39.845);
    // RS 51000–52000 follow. (RS 235 Peak agrees since the parabolic critical-depth method.)
    'kraseaw.p02': [{ rows: (r) => /^Min/.test(r.profile) && R.rsNum(r.rs) >= 50000 && R.rsNum(r.rs) <= 52000, max: 0.23 }],
    // steep loop, mixed flow. South RS 100 (PF 1, PF 2): HEC-RAS's log finds that subcritical flow controls there, as this
    // engine does, but its tables show the supercritical answer. Lower, PF 1: no supercritical answer exists at RS 600;
    // HEC-RAS keeps its minimum-error trial, this engine uses critical depth
    'loop.p02': [{ rows: (r) => r.river === 'South' && r.rs === '100' && r.profile !== 'PF 3', max: 0.83 }, { rows: (r) => r.reach === 'Lower' && r.profile === 'PF 1', max: 0.025 }],
  };
  KNOWN['kraseaw1.p02'] = KNOWN['kraseaw.p02']; // the same model with four lower sections deepened
  const REF = path.join(__dirname, 'hecras', 'ref'), DATA = path.join(__dirname, '..', 'data');
  for (const id of fs.existsSync(REF) ? fs.readdirSync(REF) : []) {
    const files = Object.assign(fs.existsSync(path.join(DATA, id)) ? readFolder(path.join(DATA, id)) : {}, readFolder(path.join(REF, id)));
    const P = project(files);
    for (const n of fs.readdirSync(path.join(REF, id)).filter(n => /^p\d\d\.csv$/.test(n))) {
      const name = `${id}.${n.slice(0, 3)}`, known = KNOWN[name];
      const mine = new Map(runPlan(P, n.slice(0, 3)).rows.map(r => [`${r.river}|${r.reach}|${rsKey(r.rs)}|${r.profile}`, r]));
      const worstKnown = (known || []).map(() => 0);
      let worst = 0, at = '', matched = 0, missing = 0;
      for (const h of readRef(path.join(REF, id, n))) {
        const m = mine.get(`${h.river}|${h.reach}|${rsKey(h.rs)}|${h.profile}`);
        if (!m) { missing++; continue; }
        matched++;
        const d = Number.isFinite(m.ws) ? Math.abs(m.ws - h.ws) : Infinity;
        const kn = (known || []).findIndex(e => e.rows(h));
        if (kn >= 0) worstKnown[kn] = Math.max(worstKnown[kn], d);
        else if (d > worst) { worst = d; at = `RS ${h.rs} ${h.profile}`; }
      }
      check(`HEC-RAS ${name}: ${matched} rows, |ΔWS| ≤ 0.02`, !missing && matched > 0 && worst <= 0.02, `max ${worst.toFixed(4)}${at ? ' at ' + at : ''}${missing ? `, ${missing} rows not found` : ''}`);
      (known || []).forEach((e, i) => check(`HEC-RAS ${name}: known differences no larger than ${e.max}`, worstKnown[i] <= e.max, `max ${worstKnown[i].toFixed(4)}`));
    }
  }
}

// ---------- 6. reading HEC-RAS profile tables ----------
// a title line above the header (as HEC-RAS writes with "Write to text file") and a units row under it
{
  const { readRef } = require('./lib/project');
  const os = require('os'), f = path.join(os.tmpdir(), `hecras-web-runner-ref-${process.pid}.txt`);
  fs.writeFileSync(f, 'HEC-RAS Plan: p01, Profile Output Table\r\nReach\tRiver Sta\tProfile\tW.S. Elev\tQ Left\r\n\t\t\t(m)\t(m3/s)\r\nMain\t100\tQ2\t12.5\t3.4E+38\r\n');
  let rows = null; try { rows = readRef(f); } catch (e) { rows = e.message; } finally { fs.unlinkSync(f); }
  check('profile table with a title line', Array.isArray(rows) && rows.length === 1 && rows[0].ws === 12.5 && rows[0].rs === '100' && Number.isNaN(rows[0].qL), JSON.stringify(rows));
  // comma + space separated
  fs.writeFileSync(f, 'River, Reach, River Sta, Profile, Q Total, W.S. Elev\nR, Main, 100, Q2, 10, 12.5\n');
  rows = null; try { rows = readRef(f); } catch (e) { rows = e.message; } finally { fs.unlinkSync(f); }
  check('profile table separated by comma and space', Array.isArray(rows) && rows.length === 1 && rows[0].ws === 12.5 && rows[0].reach === 'Main', JSON.stringify(rows));
}

// ---------- 7. writing edits back to the files ----------
{
  // edits whose record is missing from the .g## (Bank Sta, Exp/Cntr at their defaults) are written as new records
  const g = fs.readFileSync(path.join(__dirname, '..', 'data', 'khlong_tha', 'KhlongTha.g01'), 'latin1');
  const lines = g.split(/\r?\n/), drop = [lines.findIndex(l => l.startsWith('Bank Sta=')), lines.findIndex(l => l.startsWith('Exp/Cntr='))];
  const G = R.readGeom(lines.filter((l, i) => !drop.includes(i)).join('\r\n'));
  const x = G.reaches[0].xs.find(x => x.ref.bank == null && x.ref.exp == null);
  x.bankL = x.sta[1]; x.exp = 0.5; x.cnt = 0.3;
  const back = R.readGeom(R.writeGeom(G)), y = back.reaches[0].xs.find(y => y.rs === x.rs);
  check('edited Bank Sta and Exp/Cntr without a record are written', y.bankL === x.sta[1] && y.exp === 0.5 && y.cnt === 0.3 && y.sta.length === x.sta.length && y.mann.length === x.mann.length,
    `RS ${x.rs}: bank ${y.bankL}, exp/cntr ${y.exp}/${y.cnt}`);
  const others = back.reaches[0].xs.filter(z => z.rs !== x.rs), same = others.every(z => !R.xsEdited(z) && G.reaches[0].xs.find(w => w.rs === z.rs).orig === z.orig);
  check('other sections unchanged after writing', same);
  // hydrograph interval in seconds
  const u = fs.readFileSync(path.join(__dirname, '..', 'data', 'kraseaw', 'Kraseaw.u01'), 'latin1').replace(/^Interval=1DAY/m, 'Interval=30SEC');
  const F = R.readUnsteady(u, '01JAN2025,,26DEC2025,');
  check('unsteady interval in seconds', F.hydro.interval === 30e3, `${F.hydro.interval} ms`);
}

// ---------- 8. critical depth corner cases, HEC-RAS log reader ----------
{
  // lowest point at an end (one-sided slope): the parabolic start would sit on the bed; Q²T/(gA³) = 1 gives 1.2668 m
  const x = { sta: [0, 50, 100], elev: [0, 5, 10], mann: [[0, 0.03]], bankL: 0, bankR: 100, ineff: [], block: [], levee: null };
  const c = R.critWS(x, 20, { g: 9.81, kn: 1, sys: 'SI' });
  check('critical depth with the lowest point at an end', Math.abs(c - 1.2668) < 0.002, c.toFixed(4));
  // a slot under a wide flat: the first minimum the parabolic method reaches, as HEC-RAS (Kraseaw RS 235, Peak: 11.030 m,
  // lowest energy at 11.074 m); HEC-RAS started from another point there, so within 0.01 m
  const G = R.readGeom(fs.readFileSync(path.join(__dirname, '..', 'data', 'kraseaw', 'Kraseaw.g01'), 'latin1'));
  const s = G.reaches[0].xs.find(x => x.rs === '235'), cs = R.critWS(s, 22.569, { g: 9.81, kn: 1, sys: 'SI' });
  check('critical depth like HEC-RAS on a kinked energy curve', Math.abs(cs - 11.030) < 0.01, cs.toFixed(4));

  const { execFileSync } = require('child_process');
  const out = JSON.parse(execFileSync(process.execPath, [path.join(__dirname, 'hecras', 'read-log.js'), path.join(__dirname, 'hecras', 'ref', 'kraseaw', 'p02.sample.log')], { encoding: 'utf8' }));
  const a = out.steps.find(t => t.rs === '50000'), b = out.steps.find(t => t.rs === '70000');
  check('read-log.js: trials and critical-depth searches', a && a.trials.length === 21 && !a.final && a.n === 20 && out.crits[a.crit[0]].final === 129.99 && b && b.final && b.trials.length === 21,
    a ? `RS 50000: ${a.trials.length} trials, converged ${a.final}` : 'RS 50000 not found');
}

// ---------- 9. blocked obstructions, levees, multiple critical depths, flow splits ----------
{
  // channel 40–60 at 0, overbanks at 3; water at 4
  const pts = [[0, 6], [0.01, 3], [38, 3], [40, 0], [60, 0], [62, 3], [99.99, 3], [100, 6]], base = { mann: [[0, 0.06], [40, 0.03], [60, 0.06]], bankL: 40, bankR: 60 };
  const mk = (o) => xsOf(pts, Object.assign({}, base, o)), p0 = R.sectionProps(mk({}), 4, SI);
  const bl = R.sectionProps(mk({ block: [{ a: 10, b: 20, el: 5 }] }), 4, SI), lowBl = R.sectionProps(mk({ block: [{ a: 10, b: 20, el: 3.5 }] }), 4, SI);
  near('obstruction above WS takes its area out', p0.A - bl.A, 10, 1e-6);
  near('obstruction above WS: both sides wetted, its ground not', bl.P - p0.P, 2 - 10, 1e-6);
  near('overtopped obstruction: area', p0.A - lowBl.A, 5, 1e-6);
  near('overtopped obstruction: both sides wetted', lowBl.P - p0.P, 1, 1e-6);
  const same = R.sectionProps(mk({ block: [{ a: 5, b: 30, el: 2 }] }), 4, SI);
  check('obstruction below the ground changes nothing', Math.abs(same.A - p0.A) < 1e-9 && Math.abs(same.K - p0.K) < 1e-9);
  near('obstruction raises the minimum channel elevation', R.minEl(mk({ block: [{ a: 39, b: 61, el: 1 }] })), 1, 1e-9);
  const lv = (el) => R.sectionProps(mk({ levee: { l: { sta: 20, el }, r: null } }), 4, SI);
  near('levee above WS keeps the land behind it dry', p0.A - lv(4.5).A, 20 - 0.01 / 3 - 0.01 / 3 / 2, 1e-2);
  check('water exactly at the levee does not pass', Math.abs(lv(4).A - lv(4.5).A) < 1e-9);
  near('overtopped levee: full area', lv(3.5).A, p0.A, 1e-9);
  near('overtopped levee: both faces wetted', lv(3.5).P - p0.P, 1, 1e-6);

  // records as HEC-RAS writes them, and kept by writeGeom
  const text = ['Geom Title=x', 'River Reach=R               ,A               ', 'Type RM Length L Ch R = 1 ,100,0,0,0', '#Sta/Elev= 4 ', '       0      10       0       0      50       0      50      10',
    '#Mann= 1 , 0 , 0 ', '       0     .03       0', '#Block Obstruct= 2 ,-1 ', '       5      10       3      20      25     4.5', 'Bank Sta=0,50', 'Levee=-1,3,6,0,,,,', 'Exp/Cntr=0.3,0.1'].join('\r\n');
  const G = R.readGeom(text), x = G.reaches[0].xs[0];
  check('parse #Block Obstruct and Levee', JSON.stringify(x.block.map(b => [b.a, b.b, b.el])) === '[[5,10,3],[20,25,4.5]]' && x.levee.l.sta === 3 && x.levee.l.el === 6 && x.levee.r === null && x.bankR === 50);
  x.bankR = 40; const y = R.readGeom(R.writeGeom(G)).reaches[0].xs[0];
  check('obstructions and levees kept when another value is edited', y.bankR === 40 && y.block.length === 2 && y.levee.l.el === 6);

  // critical depths of HEC-RAS's own tables (plans with critical depth at every section)
  const { readRef } = require('./lib/project'), REF = path.join(__dirname, 'hecras', 'ref', 'forms');
  // within 2 cm; up to 10 cm where the energy curve is flat and kinked (overbanks filling), where both answers have nearly the same energy
  for (const [pl, g, multi, few] of [['p02', 'g02', false, 4], ['p03', 'g01', true, 3], ['p04', 'g02', true, 4]]) {
    const gg = R.readGeom(fs.readFileSync(path.join(REF, 'Forms.' + g), 'latin1')), U = Object.assign({ critMulti: multi }, SI);
    const d = readRef(path.join(REF, pl + '.csv')).map(r => Math.abs(R.critWS(gg.reaches[0].xs.find(x => x.rs === r.rs), r.Q, U) - r.crit));
    const over = d.filter(v => !(v <= 0.02)).length;
    check(`HEC-RAS forms.${pl}: critical depth`, over <= few && Math.max(...d) <= 0.1, `${d.length} sections, ${over} above 0.02, max ${Math.max(...d).toFixed(3)}`);
  }
  // a split without flows for its branches must not double the flow
  const P = project(readFolder(path.join(__dirname, 'hecras', 'ref', 'loop'))), F = R.readFlow(P.files['Loop.f01']), L = R.readGeom(P.files['Loop.g01']);
  F.changes = F.changes.filter(c => c.reach !== 'North');
  let msg = ''; try { R.compute(L, F, { units: 'SI', regime: 'sub' }); } catch (e) { msg = e.message; }
  check('branch of a flow split without a flow is an error', /flow split/.test(msg), msg);
  const opt = runPlan(P, 'p03').out, eg = (n) => opt.reaches.find(r => r.reach === n).res[0].p, q = (n, i) => opt.reaches.find(r => r.reach === n).res[0].p[i].Q;
  check('split flow optimization: equal energies, flow conserved', [0, 1, 2].every(i => Math.abs(eg('North')[i].eg - eg('Branch')[i].eg) < 1e-3 && Math.abs(q('North', i) + q('Branch', i) - q('Upper', i)) < 1e-6 && Math.abs(q('Lower', i) - q('Upper', i)) < 1e-6));
}

// ---------- 10. structures ----------
{
  const ref = (n) => project(readFolder(path.join(__dirname, 'hecras', 'ref', n)));
  const at = (out, river, rs) => out.reaches.find(r => r.river === river).res.find(r => r.rs === String(rs)).p;
  const note = (s) => (s.notes.find(n => n.code === 'struct') || {}).info;
  const warn = (out, c) => out.warnings.find(w => w.code === c);

  // lateral weirs: the flow below is the flow above less the weir flow; only where the plan optimizes it
  const L = ref('laterals'), lat = runPlan(L, 'p01').out, i = 4;
  const up = at(lat, 'Level', 500)[i], dn = at(lat, 'Level', 400)[i];
  near('lateral weir: flow conserved', dn.Q + note(up).Q, up.Q, 1e-6);
  // level crest at 12.2, 80 m long, 10 m below RS 500; the energy line is straight between the sections
  const hd = (s) => up.eg + (dn.eg - up.eg) * s / 100 - 12.2; let sum = 0; for (let k = 0; k < 800; k++) sum += 1.1 * Math.max(0, hd(10 + (k + 0.5) * 0.1)) ** 1.5 * 0.1;
  near('lateral weir: Q = ∫ C·h^1.5 dx along the crest', note(up).Q, sum, 0.01);
  check('lateral weir: less flow also below the junction', at(lat, 'Stem', 400)[i].Q < 200 - 1);
  check('lateral weir not optimized: no flow taken out, with a warning', at(lat, 'Idle', 100)[i].Q === 180 && warn(lat, 'latIdle').rs === '490');

  // bridges: the method the file selects, reported with the result
  const B = ref('bridges'), br = runPlan(B, 'p01').out, m = (r) => at(br, r, 300).map(s => note(s).method);
  check('bridge: methods reported', m('Deck').includes('energy') && m('Deck').includes('pressure') && m('Deck').includes('pressureWeir') && m('Yarnell').includes('yarnell') && m('Momentum').includes('momentum') && m('Energy').every(v => v === 'energy'));

  // what cannot be computed is skipped with its reason, and the reasons of one run do not stay for the next
  const G = R.readGeom(B.files[B.byExt.g01]), F = R.readFlow(B.files[B.byExt.f01]), go = (g, o) => R.compute(g, F, Object.assign({ units: 'SI', regime: 'sub' }, o));
  G.reaches[0].structs[0].no.push('WSPRO');
  const sk = go(G); check('unsupported bridge skipped with its reason', /Bridge.*: WSPRO/.test((warn(sk, 'skipped') || {}).kinds || '') && !at(sk, G.reaches[0].river, 300).some(note), JSON.stringify(sk.warnings));
  check('bridge in a supercritical or mixed run is warned about', !!warn(go(G, { regime: 'mixed' }), 'bridgeSuper') && !warn(go(G), 'bridgeSuper'));
  const LG = R.readGeom(L.files[L.byExt.g01]), LF = R.readFlow(L.files[L.byExt.f01]), opt = { units: 'SI', optLat: ['Level|Main|490'] };
  const mix = R.compute(LG, LF, { ...opt, regime: 'mixed' }), again = R.compute(LG, LF, { ...opt, regime: 'sub' });
  check('lateral weir: skipped in mixed flow, computed again in subcritical', /subcritical/.test((warn(mix, 'skipped') || {}).kinds || '') && !warn(again, 'skipped') && at(again, 'Level', 100)[i].Q < 180);
  const two = R.readGeom(B.files[B.byExt.g01]), s0 = two.reaches[0].structs[0]; two.reaches[0].structs.push(Object.assign({}, s0, { rs: '240', rsN: 240, no: [] }));
  check('second structure between two sections is warned about', /RS 240.*second structure/.test((warn(go(two), 'skipped') || {}).kinds || ''));
}

// ---------- 11. section editing, HEC-RAS results, export ----------
async function phase4() {
  const E = R.edit, code = (fn) => { try { fn(); } catch (e) { return e.code; } return null; };
  const read = () => { const P = project(readFolder(path.join(__dirname, '..', 'data', 'khlong_tha'))); return { G: R.readGeom(P.files[P.byExt.g01]), F: R.readFlow(P.files[P.byExt.f01]), text: P.files[P.byExt.g01] }; };
  {
    const { G, F, text } = read(), r = G.reaches[0], x = r.xs[3], n = x.sta.length, len = r.xs.reduce((s, q) => s + q.lenC, 0);
    check('edit: an untouched geometry is written as it was read', !R.geomEdited(G) && R.writeGeom(G).replace(/\s+$/, "") === text.replace(/\s+$/, ""));
    check('edit: a point needs its place', code(() => E.addPoint(x, x.sta[0] - 10, 0)) === 'outside' && code(() => E.removePoint(x, x.sta.indexOf(x.bankL))) === 'bankPoint' && x.sta.length === n);
    { const y = structuredClone(x); E.movePoint(y, 1, 1e4, 7); check('edit: a moved point stops at its neighbour', y.sta[1] === x.sta[2] && y.elev[1] === 7); }
    const i = E.addPoint(x, (x.sta[0] + x.sta[1]) / 2, 5); check('edit: point added', x.sta.length === n + 1 && x.elev[i] === 5);
    const a = r.xs[5], b = r.xs[6], m0 = Math.min(...a.elev), m1 = Math.min(...b.elev);
    E.insertXS(r, 5, 1); const c = r.xs[6];
    near('edit: inserted section lies halfway (invert)', Math.min(...c.elev), (m0 + m1) / 2, 0.01);
    near('edit: lengths of the reach are kept', r.xs.reduce((s, q) => s + q.lenC, 0), len, 0.05);
    check('edit: inserted section is named between its neighbours', c.rs.endsWith('*') && c.rsN < a.rsN && c.rsN > b.rsN, c.rs);
    E.removeXS(G, F, r, 2); const back = R.readGeom(R.writeGeom(G)).reaches[0].xs;
    check('edit: added and removed sections survive writing and reading', back.length === r.xs.length && back.every((q, j) => q.rs.trim() === r.xs[j].rs.trim() && q.sta.length === r.xs[j].sta.length && q.elev.every((z, k) => Math.abs(z - r.xs[j].elev[k]) < 0.006)));
  }
  {
    const dir = path.join(__dirname, 'hecras', 'ref', 'edited'), b = fs.readFileSync(path.join(dir, 'Edited.p03.hdf'));
    const h = await RasResults.fromHdf(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), t = RasResults.parseTable(fs.readFileSync(path.join(dir, 'p03.csv'), 'utf8')), out = runPlan(project(readFolder(dir)), 'p03').out;
    check('HDF: plan, units and rows', h.plan === 'p03' && h.units === 'SI' && h.rows.length === t.length, `${h.plan}, ${h.units}, ${h.rows.length} rows`);
    const mh = RasResults.match(h.rows, out), mt = RasResults.match(t, out); let d = 0, w = 0, n = 0;
    for (const o of out.reaches) o.res.forEach((r, i) => r.p.forEach((s, p) => { const u = mh.get(o.key, i, p), v = mt.get(o.key, i, p); n++; d = Math.max(d, Math.abs(u.ws - v.ws), Math.abs(u.Q - v.Q)); w = Math.max(w, Math.abs(u.ws - s.ws)); }));
    check('HDF: the same values as the table HEC-RAS gives', mh.n === n && d < 1e-3, `${n} rows, max ${d.toExponential(1)}`);
    check('HDF: compared with this engine', w <= 0.02, `max |ΔWS| ${w.toFixed(4)}`);
    let c = ''; try { await RasResults.fromHdf(new ArrayBuffer(64)); } catch (e) { c = e.message; } check('HDF: a file of another kind is an error', !!c, c);
    const r = out.reaches[0], k = R.sectionChecks(out, r, 2, 0, false).map(q => q.code);
    check('section checks: divided flow and conveyance ratio', k.includes('divided') && k.includes('kRatio') && !R.sectionChecks(out, r, 2, 0, true).some(q => q.code === 'kRatio'), k.join(', '));
    check('section checks: wet parts agree with divided flow', R.wetParts(r.res[2].x, r.res[2].p[0].ws).length === R.sectionChecks(out, r, 2, 0, false).find(q => q.code === 'divided').v);
  }
  {
    const b = Buffer.from(MiniXlsx.build([{ name: 'a/b', freeze: 1, rows: [['x & <y>', { v: 1.5, s: 'n3' }, NaN, null]] }, { name: 'ก', rows: [[1]] }]));
    // the parts are stored uncompressed: every CRC must fit its data
    const crc = (d) => { let c = -1; for (const v of d) { c ^= v; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xEDB88320 : 0); } return (c ^ -1) >>> 0; };
    let at = 0, ok = true; const parts = {};
    while (b.readUInt32LE(at) === 0x04034b50) { const size = b.readUInt32LE(at + 18), nl = b.readUInt16LE(at + 26), from = at + 30 + nl + b.readUInt16LE(at + 28), d = b.subarray(from, from + size); parts[b.toString('utf8', at + 30, at + 30 + nl)] = d.toString('utf8'); ok = ok && crc(d) === b.readUInt32LE(at + 14); at = from + size; }
    const s1 = parts['xl/worksheets/sheet1.xml'] || '';
    check('Excel: zip parts, escaping, no NaN', ok && Object.keys(parts).length >= 6 && s1.includes('x &amp; &lt;y&gt;') && !s1.includes('NaN') && !/name="a\/b"/.test(parts['xl/workbook.xml']), Object.keys(parts).join(', '));
  }
}

// ---------- 12. the page script parses (it needs a browser to run) ----------
{
  let msg = ''; try { new (require('vm').Script)(fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8')); } catch (e) { msg = e.message; }
  check('app.js parses', !msg, msg);
}

phase4().catch(e => check('phase 4 checks', false, e.stack)).then(() => {
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
});
