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
  mann: [[pts[0][0], 0.03]], bankL: pts[0][0], bankR: pts[pts.length - 1][0], exp: 0.3, cnt: 0.1, ineff: [] }, opt);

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
// data/<sample>, with the other files of that folder copied over the project first (Kraseaw: a steady plan p02
// with the Peak/Mean/Min flows this page derives from the unsteady file). Every |ΔWS| must stay within 2 cm,
// except the known differences below, which must not grow.
{
  const { readRef, rsKey } = require('./lib/project');
  const KNOWN = {
    // RS 50000 (Min): the first trial lies below critical depth, HEC-RAS restarts its trials from critical depth,
    // uses all 20 and defaults to critical depth, although the energy balance has a subcritical root (39.845);
    // RS 51000–52000 follow. (RS 235 Peak agrees since the parabolic critical-depth method.)
    'kraseaw.p02': { rows: (r) => /^Min/.test(r.profile) && R.rsNum(r.rs) >= 50000 && R.rsNum(r.rs) <= 52000, max: 0.23 },
  };
  const REF = path.join(__dirname, 'hecras', 'ref'), DATA = path.join(__dirname, '..', 'data');
  for (const id of fs.existsSync(REF) ? fs.readdirSync(REF) : []) {
    const files = Object.assign(readFolder(path.join(DATA, id)), readFolder(path.join(REF, id)));
    const P = project(files);
    for (const n of fs.readdirSync(path.join(REF, id)).filter(n => /^p\d\d\.csv$/.test(n))) {
      const name = `${id}.${n.slice(0, 3)}`, known = KNOWN[name];
      const mine = new Map(runPlan(P, n.slice(0, 3)).rows.map(r => [`${r.river}|${r.reach}|${rsKey(r.rs)}|${r.profile}`, r]));
      let worst = 0, at = '', worstKnown = 0, matched = 0, missing = 0;
      for (const h of readRef(path.join(REF, id, n))) {
        const m = mine.get(`${h.river}|${h.reach}|${rsKey(h.rs)}|${h.profile}`);
        if (!m) { missing++; continue; }
        matched++;
        const d = Number.isFinite(m.ws) ? Math.abs(m.ws - h.ws) : Infinity;
        if (known && known.rows(h)) worstKnown = Math.max(worstKnown, d);
        else if (d > worst) { worst = d; at = `RS ${h.rs} ${h.profile}`; }
      }
      check(`HEC-RAS ${name}: ${matched} rows, |ΔWS| ≤ 0.02`, !missing && matched > 0 && worst <= 0.02, `max ${worst.toFixed(4)}${at ? ' at ' + at : ''}${missing ? `, ${missing} rows not found` : ''}`);
      if (known) check(`HEC-RAS ${name}: known differences no larger than ${known.max}`, worstKnown <= known.max, `max ${worstKnown.toFixed(4)}`);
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
  const x = { sta: [0, 50, 100], elev: [0, 5, 10], mann: [[0, 0.03]], bankL: 0, bankR: 100, ineff: [] };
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

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
