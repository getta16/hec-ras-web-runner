/* MiniRAS — reads HEC-RAS text project files (.prj, .g##, .f##, .p##) and computes
   1D steady gradually-varied flow with the standard step method, in the browser.
   Method follows the HEC-RAS Hydraulic Reference Manual, chapter 2 (steady flow). */
(function (root) {
  'use strict';

  // ---------- small helpers ----------
  const num = (s) => { const v = parseFloat(String(s).trim()); return Number.isFinite(v) ? v : NaN; };
  const fixed = (line, w) => { const out = []; for (let i = 0; i < line.length; i += w) { const s = line.slice(i, i + w).trim(); if (s !== '') out.push(num(s)); } return out; };
  const splitKV = (line) => { const i = line.indexOf('='); return i < 0 ? [line, ''] : [line.slice(0, i), line.slice(i + 1)]; };
  const extOf = (name) => { const m = /\.([a-z])(\d\d)$/i.exec(name); return m ? (m[1].toLowerCase() + m[2]) : null; };
  const rsNum = (rs) => num(String(rs).replace('*', ''));
  const key = (river, reach) => `${river}|${reach}`;

  // fit a number into an 8-column HEC-RAS field
  function f8(v, w = 8) {
    if (!Number.isFinite(v)) return ''.padStart(w);
    let s = String(+v.toPrecision(10));
    if (s.length > w) {
      for (let d = 6; d >= 0; d--) { s = String(+v.toFixed(d)); if (s.length <= w) break; }
      if (s.startsWith('0.')) s = s.slice(1); else if (s.startsWith('-0.')) s = '-' + s.slice(2);
    } else if (s.startsWith('0.') && s.length === w) s = s.slice(1);
    return s.padStart(w);
  }
  function fixedLines(vals, perLine, w = 8) {
    const out = [];
    for (let i = 0; i < vals.length; i += perLine) out.push(vals.slice(i, i + perLine).map(v => f8(v, w)).join(''));
    return out;
  }

  // ---------- project (.prj) ----------
  function readPrj(text) {
    const P = { title: '', units: 'EN', currentPlan: null, geoms: [], flows: [], plans: [], unsteady: [] };
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (/^SI Units/i.test(line)) P.units = 'SI';
      else if (/^English Units/i.test(line)) P.units = 'EN';
      const [k, v] = splitKV(line);
      const val = v.trim();
      if (k === 'Proj Title') P.title = val;
      else if (k === 'Current Plan') P.currentPlan = val.toLowerCase();
      else if (k === 'Geom File') P.geoms.push(val.toLowerCase());
      else if (k === 'Flow File') P.flows.push(val.toLowerCase());
      else if (k === 'Plan File') P.plans.push(val.toLowerCase());
      else if (k === 'Unsteady File') P.unsteady.push(val.toLowerCase());
    }
    return P;
  }

  // ---------- plan (.p##) ----------
  function readPlan(text) {
    const p = { title: '', short: '', geom: null, flow: null, regime: 'sub', unsteady: false, optJunc: [] };
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      const [k, v] = splitKV(line);
      const val = v.trim();
      if (k === 'Plan Title') p.title = val;
      else if (k === 'Short Identifier') p.short = val;
      else if (k === 'Simulation Date') { p.start = val; p.sim = simWindow(val); }
      else if (k === 'Geom File') p.geom = val.toLowerCase();
      else if (k === 'Flow File') p.flow = val.toLowerCase();
      else if (k === 'Unsteady File') { p.flow = val.toLowerCase(); p.unsteady = true; }
      else if (k === 'Std Step Tol') p.stepTol = num(val);
      else if (k === 'Critical Tol') p.critTol = num(val);
      else if (k === 'Num of Std Step Trials') p.maxTrials = parseInt(val, 10);
      else if (k === 'Max Error Tol') p.maxErr = num(val);
      else if (k === 'Optimized Junction') p.optJunc.push(val);
      else if (/^Parabolic Critical Depth$/i.test(line)) p.critMulti = false;
      else if (/^Secant Critical Depth$/i.test(line)) p.critMulti = true;
      else if (/^Subcritical Flow$/i.test(line)) p.regime = 'sub';
      else if (/^Supercritical Flow$/i.test(line)) p.regime = 'super';
      else if (/^Mixed Flow$/i.test(line)) p.regime = 'mixed';
    }
    return p;
  }

  // ---------- geometry (.g##) ----------
  const XS_TYPES = { 1: 'XS', 2: 'Culvert', 3: 'Bridge', 4: 'Multiple Opening', 5: 'Inline Structure', 6: 'Lateral Structure' };
  function readGeom(text) {
    const lines = text.split(/\r?\n/);
    const G = { title: '', reaches: [], junctions: [], skipped: [], lines };
    let reach = null, xs = null, jn = null;
    const readVals = (i, count, w, perLine) => {
      const vals = []; let j = i + 1;
      while (vals.length < count && j < lines.length) {
        if (lines[j].includes('=')) break;
        const row = fixed(lines[j], w);
        if (!row.length && lines[j].trim() !== '') break;
        vals.push(...row); j++;
        if (perLine && row.length < perLine) { /* short line = end of block */ if (vals.length >= count) break; }
      }
      return { vals: vals.slice(0, count), end: j };
    };
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const [k, v] = splitKV(line);
      if (k === 'Geom Title') G.title = v.trim();
      else if (k === 'River Reach') {
        const [river, rch] = v.split(',');
        reach = { river: (river || '').trim(), reach: (rch || '').trim(), xy: [], xs: [] };
        G.reaches.push(reach); xs = null; jn = null;
      } else if (k === 'Reach XY' && reach) {
        const n = parseInt(v, 10) || 0;
        const r = readVals(i, n * 2, 16);
        for (let q = 0; q + 1 < r.vals.length; q += 2) reach.xy.push([r.vals[q], r.vals[q + 1]]);
        i = r.end - 1;
      } else if (k === 'Junct Name') {
        jn = { name: v.trim(), up: [], dn: [], len: [], method: 'energy' }; G.junctions.push(jn); reach = null; xs = null;
      } else if (jn && k === 'Junc L&A') {
        jn.len.push(num(v.split(',')[0]) || 0);
      } else if (jn && k === 'Junc Method') {
        jn.method = parseInt(v, 10) === 1 ? 'momentum' : 'energy';
      } else if (jn && (k === 'Up River,Reach' || k === 'Dn River,Reach')) {
        const [river, rch] = v.split(',');
        jn[k[0] === 'U' ? 'up' : 'dn'].push(key((river || '').trim(), (rch || '').trim()));
      } else if (k.startsWith('Type RM Length L Ch R') && reach) {
        const f = v.split(',');
        const type = parseInt(f[0], 10);
        if (type !== 1) { G.skipped.push({ river: reach.river, reach: reach.reach, rs: (f[1] || '').trim(), type: XS_TYPES[type] || String(type) }); xs = null; continue; }
        xs = { rs: (f[1] || '').trim(), lenL: num(f[2]) || 0, lenC: num(f[3]) || 0, lenR: num(f[4]) || 0,
          sta: [], elev: [], mann: [], bankL: NaN, bankR: NaN, exp: 0.3, cnt: 0.1, cut: [], desc: '', ineff: [], block: [], levee: null,
          ref: { type: i } };
        xs.rsN = rsNum(xs.rs);
        reach.xs.push(xs);
      } else if (!xs) continue;
      else if (k === 'BEGIN DESCRIPTION:') {
        const d = []; let j = i + 1;
        while (j < lines.length && !lines[j].startsWith('END DESCRIPTION:')) d.push(lines[j++]);
        xs.desc = d.join('\n').trim(); i = j;
      } else if (k === 'XS GIS Cut Line') {
        const n = parseInt(v, 10) || 0;
        const r = readVals(i, n * 2, 16);
        for (let q = 0; q + 1 < r.vals.length; q += 2) xs.cut.push([r.vals[q], r.vals[q + 1]]);
        i = r.end - 1;
      } else if (k === '#Sta/Elev') {
        const n = parseInt(v, 10) || 0;
        const r = readVals(i, n * 2, 8);
        for (let q = 0; q + 1 < r.vals.length; q += 2) { xs.sta.push(r.vals[q]); xs.elev.push(r.vals[q + 1]); }
        xs.ref.staEnd = r.end;
        i = r.end - 1;
      } else if (k === '#Mann') {
        const f = v.split(',');
        const n = parseInt(f[0], 10) || 0;
        xs.mannFlag = (f[1] || ' 0 ').trim();
        const r = readVals(i, n * 3, 8);
        for (let q = 0; q + 2 < r.vals.length + 1 && q + 1 < r.vals.length; q += 3) xs.mann.push([r.vals[q], r.vals[q + 1]]);
        xs.ref.mann = [i, r.end];
        i = r.end - 1;
      } else if (k === 'Bank Sta') {
        const f = v.split(','); xs.bankL = num(f[0]); xs.bankR = num(f[1]); xs.ref.bank = i;
      } else if (k === 'Exp/Cntr') {
        const f = v.split(','); xs.exp = num(f[0]); xs.cnt = num(f[1]); xs.ref.exp = i;
        if (!Number.isFinite(xs.exp)) xs.exp = 0.3; if (!Number.isFinite(xs.cnt)) xs.cnt = 0.1;
      } else if (k === '#XS Ineff') {
        // ineffective flow areas: triplets (start station, end station, elevation).
        // Normal (left/right) areas and multiple blocks are stored alike and behave alike in a steady run.
        const f = v.split(',');
        const n = parseInt(f[0], 10) || 0;
        xs.ineffMode = parseInt(f[1], 10) === -1 ? 'blocks' : 'normal';
        const r = readVals(i, n * 3, 8);
        xs.ineff = [];
        for (let q = 0; q + 2 < r.vals.length; q += 3) xs.ineff.push({ a: r.vals[q], b: r.vals[q + 1], el: r.vals[q + 2], perm: false });
        i = r.end - 1;
      } else if (k === 'Permanent Ineff') {
        // one T/F per area on the following line(s): T = stays ineffective above its elevation
        const flags = []; let j = i + 1;
        while (flags.length < xs.ineff.length && j < lines.length && !lines[j].includes('=') && lines[j].trim()) { flags.push(...lines[j].trim().split(/\s+/)); j++; }
        flags.forEach((t, q) => { if (xs.ineff[q]) xs.ineff[q].perm = /^t/i.test(t); });
        i = j - 1;
      } else if (k === 'Levee') {
        // left flag (-1 = set), station, elevation, right flag, station, elevation
        const f = v.split(','), side = (q) => parseInt(f[q], 10) === -1 && Number.isFinite(num(f[q + 1])) && Number.isFinite(num(f[q + 2])) ? { sta: num(f[q + 1]), el: num(f[q + 2]) } : null;
        const l = side(0), r = side(3);
        if (l || r) xs.levee = { l, r };
      } else if (k === '#Block Obstruct') {
        // blocked obstructions: triplets like the ineffective areas; normal (left/right) and multiple blocks behave alike
        const n = parseInt(v, 10) || 0, r = readVals(i, n * 3, 8);
        xs.block = [];
        for (let q = 0; q + 2 < r.vals.length; q += 3) if (r.vals[q + 1] > r.vals[q]) xs.block.push({ a: r.vals[q], b: r.vals[q + 1], el: r.vals[q + 2] });
        i = r.end - 1;
      }
    }
    for (const r of G.reaches) {
      r.xs.sort((a, b) => b.rsN - a.rsN); // upstream → downstream
      for (const x of r.xs) {
        if (!Number.isFinite(x.bankL)) x.bankL = x.sta[0];
        if (!Number.isFinite(x.bankR)) x.bankR = x.sta[x.sta.length - 1];
        if (!x.mann.length) x.mann = [[x.sta[0], 0.035]];
        x.orig = snapXS(x);
      }
    }
    return G;
  }
  const snapXS = (x) => JSON.stringify([x.lenL, x.lenC, x.lenR, x.mann, x.bankL, x.bankR, x.exp, x.cnt, x.sta, x.elev]);
  const xsEdited = (x) => snapXS(x) !== x.orig;

  // write the geometry back, replacing only the records this page can edit; an edited value whose record is not in
  // the file (#Mann, Bank Sta, Exp/Cntr left at their defaults) gets a new record after #Sta/Elev
  function writeGeom(G) {
    const out = G.lines.slice();
    const repl = []; // [start, end, newLines]
    const fmt = (v) => String(+(+v).toFixed(6));
    for (const r of G.reaches) for (const x of r.xs) {
      if (!xsEdited(x)) continue;
      const o = JSON.parse(x.orig), add = [];
      const tl = out[x.ref.type]; const f = splitKV(tl)[1].split(',');
      f[2] = fmt(x.lenL); f[3] = fmt(x.lenC); f[4] = fmt(x.lenR);
      repl.push([x.ref.type, x.ref.type + 1, [splitKV(tl)[0] + '=' + f.join(',')]]);
      if (x.ref.mann) {
        const vals = []; x.mann.forEach(([s, n]) => vals.push(s, n, 0));
        repl.push([x.ref.mann[0], x.ref.mann[1], [`#Mann= ${x.mann.length} , ${x.mannFlag || 0} , 0 `, ...fixedLines(vals, 9)]]);
      } else if (JSON.stringify(x.mann) !== JSON.stringify(o[3])) {
        const vals = []; x.mann.forEach(([s, n]) => vals.push(s, n, 0));
        add.push(`#Mann= ${x.mann.length} , 0 , 0 `, ...fixedLines(vals, 9));
      }
      const bank = `Bank Sta=${fmt(x.bankL)},${fmt(x.bankR)}`, exp = `Exp/Cntr=${fmt(x.exp)},${fmt(x.cnt)}`;
      if (x.ref.bank != null) repl.push([x.ref.bank, x.ref.bank + 1, [bank]]);
      else if (x.bankL !== o[4] || x.bankR !== o[5]) add.push(bank);
      if (x.ref.exp != null) repl.push([x.ref.exp, x.ref.exp + 1, [exp]]);
      else if (x.exp !== o[6] || x.cnt !== o[7]) add.push(exp);
      if (add.length) { const at = x.ref.staEnd != null ? x.ref.staEnd : x.ref.type + 1; repl.push([at, at, add]); }
    }
    // from the end of the file; at the same line a replacement goes first, so an insertion there lands above it
    repl.sort((a, b) => b[0] - a[0] || (b[1] - b[0]) - (a[1] - a[0]));
    for (const [s, e, nl] of repl) out.splice(s, e - s, ...nl);
    return out.join('\r\n');
  }

  // ---------- steady flow (.f##) ----------
  const BC = { 0: 'none', 1: 'known', 2: 'critical', 3: 'normal', 4: 'rating' };
  function readFlow(text) {
    const lines = text.split(/\r?\n/);
    const F = { title: '', version: '', profiles: [], changes: [], bounds: [], extra: [] };
    let nProf = 0, cur = null;
    for (let i = 0; i < lines.length; i++) {
      const [k, v] = splitKV(lines[i]);
      if (k === 'Flow Title') F.title = v.trim();
      else if (k === 'Program Version') F.version = v.trim();
      else if (k === 'Number of Profiles') nProf = parseInt(v, 10) || 0;
      else if (k === 'Profile Names') F.profiles = v.split(',').map(s => s.trim());
      else if (k === 'River Rch & RM') {
        const f = v.split(',');
        const vals = []; let j = i + 1;
        while (vals.length < nProf && j < lines.length && !lines[j].includes('=')) { vals.push(...fixed(lines[j], 8)); j++; }
        F.changes.push({ river: (f[0] || '').trim(), reach: (f[1] || '').trim(), rs: (f[2] || '').trim(), q: vals.slice(0, nProf) });
        i = j - 1;
      } else if (k === 'Boundary for River Rch & Prof#') {
        const f = v.split(',');
        cur = { river: (f[0] || '').trim(), reach: (f[1] || '').trim(), prof: (parseInt(f[2], 10) || 1) - 1,
          up: { type: 'none', value: NaN }, dn: { type: 'none', value: NaN } };
        F.bounds.push(cur);
      } else if (cur && k === 'Up Type') cur.up.type = BC[parseInt(v, 10)] || 'none';
      else if (cur && k === 'Dn Type') cur.dn.type = BC[parseInt(v, 10)] || 'none';
      else if (cur && (k === 'Up Slope' || k === 'Up Known WS')) cur.up.value = num(v);
      else if (cur && (k === 'Dn Slope' || k === 'Dn Known WS')) cur.dn.value = num(v);
    }
    while (F.profiles.length < nProf) F.profiles.push('PF ' + (F.profiles.length + 1));
    F.profiles = F.profiles.slice(0, nProf || F.profiles.length);
    F.changes.forEach(c => { c.rsN = rsNum(c.rs); while (c.q.length < F.profiles.length) c.q.push(c.q[c.q.length - 1] || 0); });
    return F;
  }
  function writeFlow(F) {
    const code = { none: 0, known: 1, critical: 2, normal: 3, rating: 4 };
    const L = [`Flow Title=${F.title}`, `Program Version=${F.version || '6.00'}`,
      `Number of Profiles= ${F.profiles.length} `, `Profile Names=${F.profiles.join(',')}`];
    for (const c of F.changes) {
      L.push(`River Rch & RM=${c.river.padEnd(16)},${c.reach.padEnd(16)},${c.rs}`);
      L.push(...fixedLines(c.q, 10));
    }
    for (const b of F.bounds) {
      L.push(`Boundary for River Rch & Prof#=${b.river.padEnd(16)},${b.reach.padEnd(16)}, ${b.prof + 1} `);
      for (const end of ['up', 'dn']) {
        const s = b[end], E = end === 'up' ? 'Up' : 'Dn';
        L.push(`${E} Type= ${code[s.type] || 0} `);
        if (s.type === 'normal') L.push(`${E} Slope=${s.value}`);
        if (s.type === 'known') L.push(`${E} Known WS=${s.value}`);
      }
    }
    L.push('DSS Import StartDate=', 'DSS Import StartTime=', 'DSS Import EndDate=', 'DSS Import EndTime=', 'DSS Import GetInterval= 0 ', 'DSS Import Interval=', 'DSS Import GetPeak= 0 ', 'DSS Import FillOption= 0 ');
    return L.join('\r\n') + '\r\n';
  }

  // ---------- unsteady flow (.u##) → steady profiles ----------
  // The hydrographs are reduced to steady profiles (peak, mean, minimum of the upstream inflow),
  // so a steady run gives the envelope-type water surface that the unsteady boundary data imply.
  const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  function rasDate(s) { const m = /^(\d{1,2})([A-Z]{3})(\d{4})/i.exec((s || '').trim()); if (!m) return null; const mo = MON.indexOf(m[2].toUpperCase()); return mo < 0 ? null : Date.UTC(+m[3], mo, +m[1]); }
  // "01JAN2025,0000,26DEC2025,2400" → { t0, t1 } in ms (UTC); times (HHMM) are optional, a missing end time means end of day
  function hhmm(s) { const m = /^(\d{1,2})(\d{2})$/.exec((s || '').trim()); return m ? (+m[1] * 60 + +m[2]) * 60e3 : null; }
  function simWindow(val) {
    const f = (val || '').split(',').map(x => x.trim());
    const a = rasDate(f[0]), b = rasDate(f[2]);
    if (a == null) return null;
    const ta = hhmm(f[1]), tb = hhmm(f[3]);
    return { t0: a + (ta || 0), t1: b == null ? null : b + (tb == null ? 86400e3 : tb), from: [f[0], f[1]].filter(Boolean).join(' ').toUpperCase(), to: [f[2], f[3]].filter(Boolean).join(' ').toUpperCase() };
  }
  // RAS-style date label: 15AUG2025, plus " 1300" when not at midnight
  function rasLabel(t) {
    const d = new Date(t), hm = d.getUTCHours() * 100 + d.getUTCMinutes();
    return `${String(d.getUTCDate()).padStart(2, '0')}${MON[d.getUTCMonth()]}${d.getUTCFullYear()}` + (hm ? ` ${String(hm).padStart(4, '0')}` : '');
  }
  function intervalMs(s) {
    const m = /^(\d+)\s*(SEC|MIN|HOUR|DAY|WEEK|MON|YEAR)/i.exec((s || '').trim()); if (!m) return 86400000;
    return +m[1] * { SEC: 1e3, MIN: 60e3, HOUR: 3600e3, DAY: 86400e3, WEEK: 7 * 86400e3, MON: 30 * 86400e3, YEAR: 365 * 86400e3 }[m[2].toUpperCase()];
  }
  function readUnsteady(text, startDate) {
    const lines = text.split(/\r?\n/);
    const U = { title: '', locs: [] };
    let cur = null;
    const series = (i, n) => { const vals = []; let j = i + 1; while (vals.length < n && j < lines.length && !lines[j].includes('=')) { vals.push(...fixed(lines[j], 8)); j++; } return { vals: vals.slice(0, n).filter(Number.isFinite), end: j }; };
    for (let i = 0; i < lines.length; i++) {
      const [k, v] = splitKV(lines[i]);
      if (k === 'Flow Title') U.title = v.trim();
      else if (k === 'Boundary Location') {
        const f = v.split(',').map(s => s.trim());
        cur = { river: f[0], reach: f[1], rs: f[2], storage: f[5] || '', interval: 86400000, kind: null, vals: [], slope: NaN };
        U.locs.push(cur);
      } else if (!cur) continue;
      else if (k === 'Interval') cur.interval = intervalMs(v);
      else if (/^(Flow Hydrograph|Lateral Inflow Hydrograph|Uniform Lateral Inflow Hydrograph|Stage Hydrograph)$/.test(k)) {
        const r = series(i, parseInt(v, 10) || 0); cur.kind = k; cur.vals = r.vals; i = r.end - 1;
      } else if (k === 'Friction Slope') { cur.kind = cur.kind || 'Friction Slope'; cur.slope = num(v.split(',')[0]); }
      else if (k === 'Rating Curve') cur.kind = cur.kind || 'Rating Curve';
    }
    // profiles from the main inflow hydrograph
    const inflows = U.locs.filter(l => l.kind === 'Flow Hydrograph' && l.vals.length);
    const main = inflows[0];
    if (!main) throw new Error('unsteady flow file has no flow hydrograph');
    const sim = simWindow(startDate), t0 = sim ? sim.t0 : null;
    const when = (i) => t0 == null ? `#${i + 1}` : rasLabel(t0 + i * main.interval);
    const q = main.vals;
    let ip = 0, im = 0; q.forEach((v, i) => { if (v > q[ip]) ip = i; if (v < q[im]) im = i; });
    const mean = q.reduce((a, b) => a + b, 0) / q.length;
    const pick = (vals) => [vals[Math.min(ip, vals.length - 1)], vals.reduce((a, b) => a + b, 0) / vals.length, vals[Math.min(im, vals.length - 1)]];
    const F = { title: `Steady from ${U.title || 'unsteady flow'} · peak ${when(ip)}`, version: '6.00',
      profiles: [`Peak ${when(ip)}`, 'Mean', `Min ${when(im)}`], changes: [], bounds: [], extra: [], fromUnsteady: true,
      hydro: { q, interval: main.interval, t0, t1: sim ? sim.t1 : null, sim, tEnd: t0 == null ? null : t0 + (q.length - 1) * main.interval,
        peak: ip, min: im, mean, inflows: [], stages: [], dateProf: -1 } };
    // inflows and lateral inflows become flow change locations (accumulated downstream within a reach)
    const byReach = new Map();
    for (const l of U.locs) {
      if (!/Flow Hydrograph|Lateral Inflow/.test(l.kind || '') || !l.vals.length || !l.reach) continue;
      const kk = key(l.river, l.reach);
      if (!byReach.has(kk)) byReach.set(kk, []);
      byReach.get(kk).push({ rs: l.rs, rsN: rsNum(l.rs), add: pick(l.vals), river: l.river, reach: l.reach });
      F.hydro.inflows.push({ river: l.river, reach: l.reach, rsN: rsNum(l.rs), vals: l.vals, interval: l.interval });
    }
    for (const list of byReach.values()) {
      list.sort((a, b) => b.rsN - a.rsN);
      let acc = [0, 0, 0];
      for (const c of list) { acc = acc.map((v, i) => v + c.add[i]); F.changes.push({ river: c.river, reach: c.reach, rs: c.rs, rsN: c.rsN, q: acc.map(v => +v.toFixed(4)) }); }
    }
    // downstream boundaries
    for (const l of U.locs) {
      if (!l.reach || /Flow Hydrograph|Lateral/.test(l.kind || '')) continue;
      if (l.kind === 'Stage Hydrograph' && l.vals.length) F.hydro.stages.push({ river: l.river, reach: l.reach, vals: l.vals, interval: l.interval });
      for (let p = 0; p < 3; p++) {
        const dn = l.kind === 'Friction Slope' && l.slope > 0 ? { type: 'normal', value: l.slope }
          : l.kind === 'Stage Hydrograph' && l.vals.length ? { type: 'known', value: pick(l.vals)[p] }
          : { type: 'critical', value: NaN };
        F.bounds.push({ river: l.river, reach: l.reach, prof: p, up: { type: 'none', value: NaN }, dn });
      }
    }
    return F;
  }
  // value of a hydrograph at time t: linear between ordinates, held at the ends
  function valAt(vals, interval, t0, t) {
    const x = Math.max(0, Math.min(vals.length - 1, (t - t0) / interval)), i = Math.floor(x), f = x - i;
    return i + 1 < vals.length ? vals[i] + f * (vals[i + 1] - vals[i]) : vals[i];
  }
  // add (or replace) the profile read from the hydrographs at time t; returns its index
  function setDateProfile(F, t) {
    const H = F.hydro; if (!H || H.t0 == null) return -1;
    let p = H.dateProf;
    if (p < 0) { p = F.profiles.length; H.dateProf = p; F.profiles.push(''); }
    F.profiles[p] = rasLabel(t); H.dateT = t;
    // flow changes: inflows accumulate downstream within a reach, as in readUnsteady
    for (const c of F.changes) {
      let q = 0;
      for (const l of H.inflows) if (l.river === c.river && l.reach === c.reach && l.rsN >= c.rsN - 1e-9) q += valAt(l.vals, l.interval, H.t0, t);
      c.q[p] = +q.toFixed(4);
    }
    // boundaries: same as the first profile, stage hydrographs read at t
    for (const b of F.bounds.filter(b => b.prof === 0)) {
      const st = H.stages.find(s => s.river === b.river && s.reach === b.reach);
      const dn = st && b.dn.type === 'known' ? { type: 'known', value: +valAt(st.vals, st.interval, H.t0, t).toFixed(3) } : { ...b.dn };
      const nb = { river: b.river, reach: b.reach, prof: p, up: { ...b.up }, dn };
      const k = F.bounds.findIndex(x => x.river === b.river && x.reach === b.reach && x.prof === p);
      if (k >= 0) F.bounds[k] = nb; else F.bounds.push(nb);
    }
    return p;
  }

  // ---------- section hydraulics ----------
  // The ground line with the blocked obstructions on it: inside [a, b] the ground is raised to the block's elevation, with
  // vertical sides, so water against a block adds wetted perimeter. Cached per section; new arrays make a new line.
  const groundCache = new WeakMap();
  function ground(x) {
    if (!x.block || !x.block.length) return x;
    const c = groundCache.get(x);
    if (c && c.s === x.sta && c.z === x.elev && c.b === x.block) return c;
    let S = x.sta, Z = x.elev;
    for (const { a, b, el } of x.block) {
      const s = [], z = [], n = S.length, put = (q, v) => { const k = s.length - 1; if (k >= 0 && s[k] === q && z[k] === v) return; s.push(q); z.push(v); };
      for (let i = 0; i < n; i++) {
        const sa = S[i], za = Z[i];
        put(sa, sa > a && sa < b ? Math.max(za, el) : za);
        if (i + 1 === n) break;
        const sb = S[i + 1], zb = Z[i + 1]; if (!(sb > sa)) continue;
        const at = (q) => za + (zb - za) * (q - sa) / (sb - sa), pts = [];
        if (a >= sa && a < sb) pts.push([a, 0]);
        if (b > sa && b <= sb) pts.push([b, 2]);
        const qc = (el - za) * (sb - sa) / (zb - za) + sa; // where the ground crosses the top of the block
        if (qc > Math.max(a, sa) && qc < Math.min(b, sb)) pts.push([qc, 1]);
        pts.sort((u, v) => u[0] - v[0] || u[1] - v[1]);
        for (const [q, kind] of pts) { const g = at(q), t = Math.max(g, el); if (kind === 0) { put(q, g); put(q, t); } else if (kind === 2) { put(q, t); put(q, g); } else put(q, g); }
      }
      S = s; Z = z;
    }
    const g = { sta: S, elev: Z, s: x.sta, z: x.elev, b: x.block };
    groundCache.set(x, g);
    return g;
  }
  // elevation of a ground line at a station
  function elevAt(g, s) {
    const S = g.sta, Z = g.elev; let z = Infinity;
    for (let i = 0; i + 1 < S.length; i++) if (s >= S[i] && s <= S[i + 1]) z = Math.min(z, S[i + 1] > S[i] ? Z[i] + (Z[i + 1] - Z[i]) * (s - S[i]) / (S[i + 1] - S[i]) : Math.min(Z[i], Z[i + 1]));
    return z;
  }
  // properties of a cross section at water surface ws: per subsection (LOB / channel / ROB) area, perimeter, conveyance
  function sectionProps(x, ws, U) {
    const gr = ground(x), S = gr.sta, Z = gr.elev, n = S.length;
    // n value at a station: mann rows apply from their station rightwards
    const nAt = (s) => { let v = x.mann[0][1]; for (const [ms, mv] of x.mann) { if (s >= ms - 1e-9) v = mv; else break; } return v; };
    const breaks = new Set([x.bankL, x.bankR]); x.mann.forEach(([s]) => breaks.add(s));
    // ineffective flow areas hold water but carry no flow while the water surface is below their elevation
    // (permanent ones at any stage): their water adds no area, perimeter, top width or conveyance, and their
    // edges add no wetted perimeter. Their edges split the ground line like n-value breaks.
    const dead = x.ineff.length ? x.ineff.filter(b => b.perm || ws < b.el) : [];
    for (const b of dead) { breaks.add(b.a); breaks.add(b.b); }
    // levees: no water outside a levee while the water surface is not above it; the water against it adds wetted perimeter
    const lv = x.levee, lvL = lv && lv.l && ws <= lv.l.el ? lv.l.sta : -Infinity, lvR = lv && lv.r && ws <= lv.r.el ? lv.r.sta : Infinity;
    if (lvL > -Infinity) breaks.add(lvL); if (lvR < Infinity) breaks.add(lvR);
    const isDead = (s) => dead.some(b => s > b.a && s < b.b);
    const cuts = [...breaks].filter(b => b > S[0] && b < S[n - 1]).sort((a, b) => a - b);
    // walk the ground line, split at cuts, accumulate per subarea keyed by left station
    // Water separated by dry ground (an island, a block above the water) has its own conveyance, as in HEC-RAS.
    const sub = new Map(); // key → {zone, n, A, P, T, M}
    let piece = 0, gap = false, any = false; const spans = [];
    const at = (k, q) => k + (cuts.length + 1) * q; // subsection k of piece q
    const subMid = (k) => ((k ? cuts[k - 1] : S[0]) + (k < cuts.length ? cuts[k] : S[n - 1])) / 2;
    const wetPiece = () => { if (gap && any) piece++; gap = false; any = true; };
    let Tdead = 0; // top width over ineffective water
    const zoneOf = (s) => s < x.bankL - 1e-9 ? 0 : s > x.bankR + 1e-9 ? 2 : 1;
    const acc = (xa, za, xb, zb) => {
      const mid = (xa + xb) / 2;
      if (mid < lvL || mid > lvR) return;
      const da = ws - za, db = ws - zb, w = xb - xa;
      if (da <= 0 && db <= 0) { if (w > 0) gap = true; return; }
      // a vertical wall on a break belongs to the side its water is on
      const k = cuts.length ? cuts.filter(c => w > 0 || db > da ? c <= mid : c < mid).length : 0;
      if (da < 0 && w > 0) gap = true;
      wetPiece();
      if (db < 0 && w > 0) gap = true;
      const key = at(k, piece);
      const sp = spans[spans.length - 1]; if (sp && sp.q === piece) sp.b = xb; else spans.push({ q: piece, a: xa, b: xb });
      let A, P, T, M;
      if (da >= 0 && db >= 0) { A = w * (da + db) / 2; P = Math.hypot(w, zb - za); T = w; M = w * (da * da + da * db + db * db) / 6; }
      else {
        const d = Math.max(da, db), f = d / (Math.abs(da) + Math.abs(db)), wi = w * f;
        A = wi * d / 2; P = Math.hypot(wi, d); T = wi; M = wi * d * d / 6;
      }
      if (dead.length && isDead(mid)) { Tdead += T; return; }
      let g = sub.get(key);
      if (!g) { const m = subMid(k); g = { zone: zoneOf(m), n: nAt(m), A: 0, P: 0, T: 0, M: 0 }; sub.set(key, g); }
      g.A += A; g.P += P; g.T += T; g.M += M;
    };
    for (let i = 0; i + 1 < n; i++) {
      let xa = S[i], za = Z[i];
      const xb = S[i + 1], zb = Z[i + 1];
      for (const c of cuts) {
        if (c > xa && c < xb) { const zc = za + (zb - za) * (c - xa) / (xb - xa); acc(xa, za, c, zc); xa = c; za = zc; }
      }
      acc(xa, za, xb, zb);
    }
    // vertical walls when the water is above the end points
    const pieceAt = (st) => { const p = spans.find(v => st >= v.a && st <= v.b); return p ? p.q : piece; };
    const wall = (k, h, q = piece) => { if (h > 0) { const g = sub.get(at(k, q)); if (g) g.P += h; } };
    if (lvL > S[0]) wall(cuts.filter(c => c <= lvL).length, ws - elevAt(gr, lvL), 0); else wall(0, ws - Z[0], 0);
    if (lvR < S[n - 1]) wall(cuts.filter(c => c < lvR).length, ws - elevAt(gr, lvR)); else wall(cuts.length, ws - Z[n - 1]);
    // an overtopped levee stands in the water as a thin wall: both its faces stay wetted
    for (const l of lv ? [lv.l, lv.r] : []) if (l && ws > l.el && l.sta > S[0] && l.sta < S[n - 1]) {
      const h = l.el - elevAt(x, l.sta); // HEC-RAS measures it from the ground without obstructions
      if (!(h > 0)) continue;
      const q = pieceAt(l.sta);
      wall(cuts.filter(c => c < l.sta).length, h, q); wall(cuts.filter(c => c <= l.sta).length, h, q);
    }
    const Z3 = [0, 1, 2].map(() => ({ A: 0, P: 0, T: 0, K: 0, M: 0, nP: 0 }));
    for (const g of sub.values()) {
      if (g.A <= 0) continue;
      const z = Z3[g.zone];
      z.A += g.A; z.P += g.P; z.T += g.T; z.M += g.M;
      if (g.zone === 1) z.nP += g.P * Math.pow(g.n, 1.5); // composite channel n
      else z.K += U.kn / g.n * g.A * Math.pow(g.A / Math.max(g.P, 1e-9), 2 / 3);
    }
    const ch = Z3[1];
    if (ch.A > 0) { const nc = Math.pow(ch.nP / Math.max(ch.P, 1e-9), 2 / 3) || nAt((x.bankL + x.bankR) / 2); ch.n = nc; ch.K = U.kn / nc * ch.A * Math.pow(ch.A / Math.max(ch.P, 1e-9), 2 / 3); }
    const A = Z3[0].A + ch.A + Z3[2].A, K = Z3[0].K + ch.K + Z3[2].K;
    let s3 = 0; for (const z of Z3) if (z.A > 0) s3 += z.K ** 3 / z.A ** 2;
    const alpha = A > 0 && K > 0 ? Math.max(1, A * A * s3 / K ** 3) : 1;
    const T = Z3[0].T + ch.T + Z3[2].T;
    return { A, K, alpha, T, Ttot: T + Tdead, P: Z3[0].P + ch.P + Z3[2].P, M: Z3[0].M + ch.M + Z3[2].M, z: Z3 };
  }
  const minEl = (x) => { let m = Infinity; const { sta: S, elev: Z } = ground(x); for (let i = 0; i < S.length; i++) if (S[i] >= x.bankL - 1e-9 && S[i] <= x.bankR + 1e-9) m = Math.min(m, Z[i]); return Number.isFinite(m) ? m : Math.min(...Z); };
  const lowEl = (x) => Math.min(...ground(x).elev);
  const energy = (x, ws, Q, U) => { const p = sectionProps(x, ws, U); return p.A > 0 ? ws + p.alpha * (Q / p.A) ** 2 / (2 * U.g) : Infinity; };

  // Critical WS by HEC-RAS's parabolic method, as traced in HEC-RAS 7.0.2 logs (run-hecras.ps1 -Log): start 20% of the
  // way from the lowest point (+0.01 ft) to the lower end point; three points 5% of the depth apart; go to the vertex of
  // the parabola through them. A vertex with less energy is the next start, and the answer when it moved the WS or the
  // energy less than 0.01 ft. A vertex with more energy is pulled back to 30% of the way, until it has less energy (the
  // next start) or moved less than 0.01 ft (the answer). Like HEC-RAS it stops at the first minimum it reaches, which
  // on a sharply kinked energy curve (a slot under a wide flat) is not exactly the lowest energy. Null if it fails.
  // HEC-RAS sometimes starts elsewhere (a depth found before), which can move the answer by up to about 0.01 ft.
  function critParabolic(x, Q, U) {
    const ft = U.sys === 'SI' ? 0.3048 : 1, tol = 0.01 * ft, z = lowEl(x), base = z + 0.01 * ft;
    // with the lowest point at an end the 20% start would sit on the bed (HEC-RAS's start there is unknown): not used
    const span = Math.min(x.elev[0], x.elev[x.elev.length - 1]) - z; if (!(span >= 0.1 * ft)) return null;
    let p0 = base + 0.2 * span, e0 = energy(x, p0, Q, U);
    for (let it = 0; it < 60; it++) {
      const h = 0.05 * (p0 - base); if (!(h > 0) || !Number.isFinite(e0)) return null;
      const e1 = energy(x, p0 + h, Q, U), e2 = energy(x, p0 + 2 * h, Q, U), den = 2 * (e0 - 2 * e1 + e2);
      if (!(den > 0)) return null;
      let v = p0 + h + h * (e0 - e2) / den; if (!(v > base)) v = base + 0.5 * (p0 - base);
      let ev = energy(x, v, Q, U);
      if (ev < e0) { if (Math.abs(ev - e0) < tol || Math.abs(v - p0) < tol) return v; p0 = v; e0 = ev; continue; }
      let k = 0;
      do { v = p0 - 0.3 * (p0 - v); ev = energy(x, v, Q, U); if (Math.abs(v - p0) < tol) return v; } while (!(ev < e0) && ++k < 30);
      if (!(ev < e0)) return null; p0 = v; e0 = ev;
    }
    return null;
  }
  // golden-section search for the lowest specific energy between a and b
  function goldenMin(x, Q, U, a, b) {
    const r = (Math.sqrt(5) - 1) / 2;
    let c = b - r * (b - a), d = a + r * (b - a), fc = energy(x, c, Q, U), fd = energy(x, d, Q, U);
    for (let i = 0; i < 50 && b - a > 1e-5; i++) {
      if (fc < fd) { b = d; d = c; fd = fc; c = b - r * (b - a); fc = energy(x, c, Q, U); }
      else { a = c; c = d; fc = fd; d = a + r * (b - a); fd = energy(x, d, Q, U); }
    }
    return (a + b) / 2;
  }
  // Multiple critical depth search ("Secant Critical Depth" in the plan), as traced in HEC-RAS 7.0.2 logs. HEC-RAS uses it
  // on its own for every section with levees or ineffective areas, whatever the plan says. The specific energy is
  // computed at slices from the lowest point to the higher end point, with a division at 1.5 times the height of the
  // higher bank and one at (and 0.01 ft above) every levee and ineffective-area elevation, where the flow area jumps.
  // Every local minimum is a critical depth; the lowest energy is used, but one that sits at such a jump normally loses
  // to the others even when its energy is lower. HEC-RAS's rule for the exceptions is not known: it took the jump where
  // the mean velocity head drops across it by more than about 0.57 of the velocity head at the other critical depth
  // (an experiment with 38 levee heights and 10 flows agrees in 374 of 380 cases). → [{ ws, e, jump }], the used one first
  function critAll(x, Q, U) {
    const ft = U.sys === 'SI' ? 0.3048 : 1, eps = 0.01 * ft, g = ground(x), z = lowEl(x), base = z + eps;
    const jumps = [...new Set([...x.ineff.filter(b => !b.perm).map(b => b.el), ...(x.levee ? [x.levee.l, x.levee.r].filter(Boolean).map(l => l.el) : [])])].filter(e => e > base + eps).sort((a, b) => a - b);
    const bank = Math.max(elevAt(g, x.bankL), elevAt(g, x.bankR)), mid = z + 1.5 * (bank - z);
    let top = Math.max(g.elev[0], g.elev[g.elev.length - 1], ...jumps.map(e => e + ft));
    const e = (w) => energy(x, w, Q, U);
    // the energy must be rising again at the top
    for (let i = 0; i < 8 && e(top) < e(top - 0.02 * (top - z)); i++) top += top - z;
    const stops = [...jumps.map(w => ({ w, jump: true }))];
    if (mid > base + eps && mid < top && jumps.every(w => Math.abs(w - mid) > 3 * ft)) stops.push({ w: mid });
    stops.push({ w: top }); stops.sort((a, b) => a.w - b.w);
    const W = [];
    let a = base;
    for (const s of stops) {
      // numbers of slices as in the logs
      const n = !jumps.length ? 40 : a === base ? Math.max(5, Math.min(35, Math.floor(35 * (s.w - base) / (mid - base)))) || 35 : a < mid - eps ? 20 : 15;
      for (let i = W.length ? 1 : 0; i <= n; i++) { const w = a + (s.w - a) * i / n; W.push({ w, e: e(w), j: null }); }
      a = s.w;
      if (s.jump) { a += eps; W.push({ w: a, e: e(a), j: s.w }); }
    }
    const L = [];
    for (let i = 1; i + 1 < W.length; i++) {
      const p = W[i]; if (!(p.e < W[i - 1].e && p.e <= W[i + 1].e)) continue;
      if (p.j != null && !(e(p.w + eps) < p.e)) { L.push({ ws: p.j, e: p.e, jump: true }); continue; }
      // the bracket stays on this side of a jump
      const ws = goldenMin(x, Q, U, p.j != null ? p.w : W[i - 1].w, W[i + 1].j != null ? p.w : W[i + 1].w); L.push({ ws, e: e(ws), jump: false });
    }
    L.sort((a, b) => a.jump - b.jump || a.e - b.e);
    const v = L[0], k = L.findIndex(m => m.jump), j = L[k];
    if (k > 0 && j.e < v.e) {
      const vh = (w) => (Q / sectionProps(x, w, U).A) ** 2 / (2 * U.g);
      if (vh(j.ws) - vh(j.ws + eps) > 0.57 * (v.e - v.ws)) { L.splice(k, 1); L.unshift(j); }
    }
    return L;
  }
  // critical WS: minimum specific energy (scan then golden-section refine)
  function critWS(x, Q, U) {
    if (U.critMulti || x.levee || x.ineff.length) { const m = critAll(x, Q, U); if (m.length) return m[0].ws; }
    const pc = critParabolic(x, Q, U); if (pc != null) return pc;
    // otherwise the lowest specific energy:
    const lo = lowEl(x) + 1e-4, top = Math.max(...x.elev);
    let hi = top + (top - lo) * 0.25 + 0.5;
    // make sure the minimum is inside the scan
    for (let g = 0; g < 6 && energy(x, hi, Q, U) < energy(x, hi - (hi - lo) * 0.02, Q, U); g++) hi += (hi - lo);
    const N = 80; let best = lo, bestE = Infinity, bi = 0;
    for (let i = 0; i <= N; i++) { const w = lo + (hi - lo) * i / N, e = energy(x, w, Q, U); if (e < bestE) { bestE = e; best = w; bi = i; } }
    return goldenMin(x, Q, U, lo + (hi - lo) * Math.max(0, bi - 1) / N, lo + (hi - lo) * Math.min(N, bi + 1) / N);
  }
  // normal depth WS for friction slope S
  function normalWS(x, Q, S, U) {
    const f = (w) => sectionProps(x, w, U).K * Math.sqrt(S) - Q;
    let lo = lowEl(x) + 1e-4, hi = Math.max(...x.elev);
    for (let g = 0; g < 30 && f(hi) < 0; g++) hi += (hi - lo);
    for (let i = 0; i < 80 && hi - lo > 1e-5; i++) { const m = (lo + hi) / 2; if (f(m) < 0) lo = m; else hi = m; }
    return (lo + hi) / 2;
  }

  // full result record at one section
  function state(x, ws, Q, U, notes) {
    const p = sectionProps(x, ws, U);
    const z = p.z, Qt = Q;
    const qz = z.map(s => p.K > 0 ? Qt * s.K / p.K : 0);
    const vch = z[1].A > 0 ? qz[1] / z[1].A : 0;
    const dh = z[1].T > 0 ? z[1].A / z[1].T : 0;
    const hv = p.A > 0 ? p.alpha * (Q / p.A) ** 2 / (2 * U.g) : 0;
    return { Q, ws, eg: ws + hv, hv, alpha: p.alpha, A: p.A, T: p.T, Ttot: p.Ttot, K: p.K, sf: p.K > 0 ? (Q / p.K) ** 2 : 0,
      vch, vavg: p.A > 0 ? Q / p.A : 0, fr: dh > 0 ? vch / Math.sqrt(U.g * dh) : 0, q: qz, Az: z.map(s => s.A), M: Q * Q / (U.g * Math.max(p.A, 1e-9)) + p.M,
      minEl: minEl(x), notes: notes || [] };
  }

  // energy balance between downstream section d (known) and upstream section u
  function headLoss(xu, su, sd, U) {
    // discharge-weighted reach length (lengths stored on the upstream section)
    const qs = [0, 1, 2].map(i => (su.q[i] + sd.q[i]) / 2), qt = qs[0] + qs[1] + qs[2];
    const L = qt > 0 ? (xu.lenL * qs[0] + xu.lenC * qs[1] + xu.lenR * qs[2]) / qt : xu.lenC;
    const sf = ((su.Q + sd.Q) / (su.K + sd.K)) ** 2;
    const dhv = su.hv - sd.hv;
    const C = dhv > 0 ? xu.exp : xu.cnt; // velocity head larger upstream → flow expands going downstream
    return { L, sf, hf: L * sf, ho: C * Math.abs(dhv) };
  }

  // solve for WS at `x` (flow Q) given the known section state `k`; dir +1 = stepping upstream, -1 = downstream.
  // Trial procedure of the HEC-RAS Hydraulic Reference Manual (ch. 2, "Computation Procedure"), so the same root is
  // found to the same tolerance: trial 1 projects the depth of the known section, trial 2 adds 70% of the error,
  // later trials use the secant method with each change limited to 50% of the assumed depth. Without a balance
  // after the allowed trials, the trial with the smallest error is kept when that error is within the maximum error
  // tolerance, otherwise critical depth. A balanced WS on the wrong side of critical depth (Froude check) defaults to critical.
  function stepSection(x, Q, k, xk, dir, U) {
    const xu = dir > 0 ? x : xk, lo = lowEl(x) + 1e-6;
    const calc = (w) => {
      const s = state(x, w, Q, U);
      const h = dir > 0 ? headLoss(xu, s, k, U) : headLoss(xu, k, s, U);
      return (dir > 0 ? k.eg + h.hf + h.ho : k.eg - h.hf - h.ho) - s.hv;
    };
    const clamp = (w, from) => {
      const d = from - lo, lim = 0.5 * Math.max(d, 1e-3);
      if (from != null && Math.abs(w - from) > lim) w = from + Math.sign(w - from) * lim;
      return Number.isFinite(w) && w > lo ? w : lo + 0.5 * Math.max(d, 1e-3);
    };
    let w0 = clamp(minEl(x) + (k.ws - k.minEl)), e0 = calc(w0) - w0;
    let best = { w: w0, e: Math.abs(e0) }, ws = Math.abs(e0) < U.tol ? w0 : null, trials = 1;
    if (ws == null) {
      let w1 = clamp(w0 + 0.7 * e0, w0);
      for (trials = 2; trials <= U.trials; trials++) {
        const e1 = calc(w1) - w1;
        if (Math.abs(e1) < best.e) best = { w: w1, e: Math.abs(e1) };
        if (Math.abs(e1) < U.tol) { ws = w1; break; }
        const de = e1 - e0;
        const w2 = clamp(Math.abs(de) > 1e-12 ? w1 - e1 * (w1 - w0) / de : w1 + 0.7 * e1, w1);
        w0 = w1; e0 = e1; w1 = w2;
      }
    }
    const notes = [];
    const crit = critWS(x, Q, U);
    if (ws == null && best.e <= U.maxErr) { ws = best.w; notes.push({ code: 'noBal', err: best.e }); }
    // Froude check on the whole section: subcritical answers above 0.94, supercritical below 1.06, are compared with critical depth
    const wrongSide = (w) => {
      const p = sectionProps(x, w, U), fr = p.A > 0 && p.T > 0 ? (Q / p.A) / Math.sqrt(U.g * p.A / p.T) : 0;
      return dir > 0 ? fr > 0.94 && w < crit : fr < 1.06 && w > crit;
    };
    if (ws != null && !wrongSide(ws)) return { ws, crit, defaulted: false, notes, trials };
    // the trials found no answer or the root on the other side of critical depth: look for the root on this side
    // (between critical depth and the ground for supercritical flow, above critical depth for subcritical flow);
    // there is none when even critical depth carries too little energy, and the section defaults to critical
    const r = bracketRoot(x, Q, k, xu, dir, U, crit);
    if (r != null) return { ws: r, crit, defaulted: false, notes: [] };
    return { ws: crit, crit, defaulted: true, notes: ws == null ? [{ code: 'noBalCrit', err: best.e }] : notes };
  }
  // energy balance root on the regime's side of critical depth, by bracketing (null when there is none)
  function bracketRoot(x, Q, k, xu, dir, U, crit) {
    const f = (w) => {
      const s = state(x, w, Q, U);
      const h = dir > 0 ? headLoss(xu, s, k, U) : headLoss(xu, k, s, U);
      return dir > 0 ? s.eg - (k.eg + h.hf + h.ho) : (s.eg + h.hf + h.ho) - k.eg;
    };
    const tol = Math.min(U.tol, 1e-3), fc = f(crit);
    if (dir > 0) {
      if (fc >= 0) return null;
      let a = crit, fa = fc, step = Math.max(0.1, k.ws - k.minEl) * 0.5, b = Math.max(crit + tol, k.ws + (minEl(x) - k.minEl)), fb = f(b);
      for (let g = 0; g < 40 && fb < 0; g++) { a = b; fa = fb; b += step; step *= 1.6; fb = f(b); }
      return fb >= 0 ? solve(f, a, fa, b, fb, tol) : null;
    }
    if (fc > 0) return null;
    const a = lowEl(x) + 1e-4, fa = f(a);
    return fa > 0 ? solve(f, a, fa, crit, fc, tol) : null;
  }
  // Illinois regula falsi on a sign-changing bracket
  function solve(f, a, fa, b, fb, tol) {
    let side = 0;
    for (let i = 0; i < 100; i++) {
      const c = (a * fb - b * fa) / (fb - fa);
      const fc = f(c);
      if (Math.abs(b - a) < tol || Math.abs(fc) < tol * 0.01) return c;
      if (fc * fb > 0) { b = c; fb = fc; if (side === -1) fa /= 2; side = -1; }
      else { a = c; fa = fc; if (side === 1) fb /= 2; side = 1; }
    }
    return (a + b) / 2;
  }

  // flow at every section of a reach for profile p
  function reachFlows(r, F, p, inflow) {
    const ch = F.changes.filter(c => c.river === r.river && c.reach === r.reach).sort((a, b) => b.rsN - a.rsN);
    return r.xs.map(x => {
      let q = null;
      for (const c of ch) if (c.rsN >= x.rsN - 1e-9) q = c.q[p];
      if (q == null && ch.length) q = ch[0].q[p];
      if (q == null) q = inflow;
      return q;
    });
  }

  // ---------- compute a whole plan ----------
  function compute(G, F, opt) {
    // Num of Std Step Trials and Max Error Tol come from the HEC-RAS plan (HEC-RAS defaults otherwise). The balance
    // itself is solved tighter than the plan's Std Step Tol: compared with HEC-RAS 7.0.2 runs of the sample projects,
    // 0.0003 m agrees to about 1 mm, the nominal 0.003 m only to about 1 cm, so HEC-RAS converges tighter than it states.
    // opt.stepTol overrides it.
    const si = opt.units === 'SI';
    const U = { critMulti: !!opt.critMulti, g: si ? 9.81 : 32.174, kn: si ? 1 : 1.486, sys: si ? 'SI' : 'EN',
      tol: opt.stepTol > 0 ? opt.stepTol : si ? 0.0003 : 0.001, trials: opt.maxTrials > 0 ? opt.maxTrials : 20, maxErr: opt.maxErr > 0 ? opt.maxErr : si ? 0.1 : 0.3 };
    const regime = opt.regime || 'sub';
    const scale = opt.flowScale ?? 1;
    const warnings = [];
    const reaches = G.reaches.filter(r => r.xs.length);
    const byKey = new Map(reaches.map(r => [key(r.river, r.reach), r]));
    // junction topology
    const dnOf = new Map(), upOf = new Map();
    for (const j of G.junctions) {
      for (const u of j.up) dnOf.set(u, { j, list: j.dn.filter(k => byKey.has(k)) });
      for (const d of j.dn) upOf.set(d, { j, list: j.up.filter(k => byKey.has(k)) });
    }
    for (const r of reaches) for (const x of r.xs) {
      if (x.sta.length < 2) throw new Error(`RS ${x.rs}: station/elevation data missing`);
      for (let i = 1; i < x.sta.length; i++) if (x.sta[i] < x.sta[i - 1]) throw new Error(`RS ${x.rs}: stations must increase left to right`);
      if (x.mann.some(m => !(m[1] > 0))) throw new Error(`RS ${x.rs}: Manning's n must be greater than 0`);
      if (!(x.bankL <= x.bankR)) throw new Error(`RS ${x.rs}: left bank station is right of the right bank`);
    }
    const skipped = G.skipped.length;
    if (skipped) warnings.push({ code: 'skipped', n: skipped, kinds: [...new Set(G.skipped.map(s => s.type))].join(', ') });
    const mom = G.junctions.filter(j => j.method === 'momentum').map(j => j.name);
    if (mom.length) warnings.push({ code: 'juncMomentum', names: mom.join(', ') });

    // the optimization balances the subcritical energy of two branches
    const wantOpt = G.junctions.filter(j => (opt.optJunc || []).includes(j.name) && j.dn.length > 1);
    const noOpt = wantOpt.filter(j => regime === 'super' || j.dn.filter(k => byKey.has(k)).length !== 2).map(j => j.name);
    if (noOpt.length) warnings.push({ code: 'splitSkip', names: noOpt.join(', ') });

    const out = { units: U.sys, regime, profiles: F.profiles.slice(), reaches: reaches.map(r => ({ river: r.river, reach: r.reach, key: key(r.river, r.reach), res: [] })), warnings };
    const outBy = new Map(out.reaches.map(o => [o.key, o]));

    for (let p = 0; p < F.profiles.length; p++) {
      // flows: reaches without a flow entry take the sum of the reaches flowing into them
      const flows = new Map();
      const flowOf = (k, seen = new Set()) => {
        if (flows.has(k)) return flows.get(k);
        if (seen.has(k)) return [];
        seen.add(k);
        const r = byKey.get(k);
        const ups = upOf.get(k);
        let inflow = 0;
        if (ups) for (const u of ups.list) { const f = flowOf(u, seen); inflow += f[f.length - 1] || 0; }
        const has = F.changes.some(c => c.river === r.river && c.reach === r.reach);
        // the flows of the branches of a split are input, as in HEC-RAS
        if (!has && ups && ups.j.dn.length > 1) throw new Error(`${r.river} ${r.reach}: a reach below a flow split needs its own flow (profile ${F.profiles[p]})`);
        if (!has && !ups) throw new Error(`${r.river} ${r.reach}: no flow given for profile ${F.profiles[p]}`);
        const f = reachFlows(r, F, p, inflow).map(q => q * scale);
        flows.set(k, f);
        return f;
      };
      for (const r of reaches) flowOf(key(r.river, r.reach));
      const bnd = (k, end) => {
        const r = byKey.get(k);
        const b = F.bounds.find(b => b.river === r.river && b.reach === r.reach && b.prof === p) || F.bounds.find(b => b.river === r.river && b.reach === r.reach);
        return b ? b[end] : { type: 'none', value: NaN };
      };
      const boundWS = (x, Q, b, which) => {
        if (b.type === 'known' && Number.isFinite(b.value)) return { ws: b.value, how: 'known' };
        if (b.type === 'normal' && b.value > 0) return { ws: normalWS(x, Q, b.value, U), how: 'normal' };
        if (b.type === 'critical' || which === 'up') return { ws: critWS(x, Q, U), how: 'critical' };
        // missing downstream boundary: assume critical depth, like a free outfall
        return { ws: critWS(x, Q, U), how: 'critical', missing: true };
      };

      // --- subcritical sweep (downstream → upstream, reaches in topological order)
      let sub = new Map();
      const doneSub = (k) => sub.has(k);
      const runSub = (k) => {
        if (doneSub(k)) return sub.get(k);
        const r = byKey.get(k), Qs = flows.get(k), N = r.xs.length, res = new Array(N);
        const last = r.xs[N - 1];
        const dn = dnOf.get(k);
        let start;
        if (dn && dn.list.length) {
          const notes = [{ code: 'junction', j: dn.j.name }];
          {
            // junction, energy method (HEC-RAS default): energy balance from the upstream section of the downstream reach
            // over the junction length of this reach, with this section's contraction / expansion coefficients.
            // Flow split: the balance is with the downstream reach of the greatest specific force, over its length
            const d = dn.list.reduce((a, b) => runSub(b)[0].M > runSub(a)[0].M ? b : a);
            const i = dn.j.dn.length > 1 ? dn.j.dn.indexOf(d) : dn.j.up.indexOf(k), L = (dn.j.len && dn.j.len[i]) || 0;
            const s = stepSection(Object.assign({}, last, { lenL: L, lenC: L, lenR: L }), Qs[N - 1], runSub(d)[0], byKey.get(d).xs[0], +1, U);
            start = state(last, s.ws, Qs[N - 1], U, notes.concat(s.notes, s.defaulted ? [{ code: 'crit' }] : [])); start.crit = s.crit;
          }
        } else {
          const b = bnd(k, 'dn');
          const w = boundWS(last, Qs[N - 1], b, 'dn');
          const crit = critWS(last, Qs[N - 1], U);
          const notes = [{ code: 'bc', how: w.how }];
          if (w.missing) notes.push({ code: 'noBC' });
          let ws = w.ws;
          if (ws < crit - U.tol) { ws = crit; notes.push({ code: 'crit' }); }
          start = state(last, ws, Qs[N - 1], U, notes); start.crit = crit;
        }
        res[N - 1] = start;
        for (let i = N - 2; i >= 0; i--) {
          const s = stepSection(r.xs[i], Qs[i], res[i + 1], r.xs[i + 1], +1, U);
          const st = state(r.xs[i], s.ws, Qs[i], U, s.notes.concat(s.defaulted ? [{ code: 'crit' }] : []));
          st.crit = s.crit; res[i] = st;
        }
        sub.set(k, res);
        return res;
      };
      // Split flow optimization (Optimized Junction in the plan): the flow is moved between the two branches of a split until
      // the energy lines at their first sections agree. The change goes on to the reaches below, until the branches meet.
      const shift = (k, d, seen = new Set()) => {
        if (seen.has(k)) return; seen.add(k);
        flows.set(k, flows.get(k).map(q => q + d));
        const dn = dnOf.get(k); if (dn && dn.list.length === 1) shift(dn.list[0], d, seen);
      };
      const optJ = regime === 'super' ? [] : wantOpt.filter(j => j.dn.filter(k => byKey.has(k)).length === 2);
      for (let sweep = 0; sweep < (optJ.length > 1 ? 10 : 1); sweep++) {
        let moved = 0;
        for (const j of optJ) {
          const [a, b] = j.dn, Q0 = flows.get(a)[0], Qt = Q0 + flows.get(b)[0];
          const f = (q) => { const d = q - flows.get(a)[0]; shift(a, d); shift(b, -d); sub = new Map(); return runSub(a)[0].eg - runSub(b)[0].eg; };
          const lo = 1e-3 * Qt, hi = Qt - lo, fl = f(lo), fh = f(hi);
          // one branch takes (nearly) all the flow when its energy line stays below the other's
          const q = fl >= 0 ? lo : fh <= 0 ? hi : solve(f, lo, fl, hi, fh, 1e-5 * Qt);
          const left = f(q); moved = Math.max(moved, Math.abs(q - Q0) / Qt);
          if (Math.abs(left) > 0.02 * (si ? 0.3048 : 1)) warnings.push({ code: 'splitOpt', j: j.name, prof: F.profiles[p] });
        }
        if (moved < 1e-4) break;
      }
      for (const r of reaches) runSub(key(r.river, r.reach));

      let fin = sub;
      if (regime !== 'sub') {
        // --- supercritical sweep (upstream → downstream)
        const sup = new Map();
        const runSup = (k) => {
          if (sup.has(k)) return sup.get(k);
          const r = byKey.get(k), Qs = flows.get(k), N = r.xs.length, res = new Array(N);
          const first = r.xs[0];
          const up = upOf.get(k);
          const crit = critWS(first, Qs[0], U);
          let ws, notes;
          if (up && up.list.length) {
            // junction: standard step downstream over the junction length, from the incoming reach of the greatest specific force
            const ends = up.list.map(u => { const a = runSup(u); return { u, s: a[a.length - 1] }; }), t = ends.reduce((a, b) => b.s.M > a.s.M ? b : a);
            const i = up.j.dn.length > 1 ? up.j.dn.indexOf(k) : up.j.up.indexOf(t.u), L = (up.j.len && up.j.len[i]) || 0, ux = byKey.get(t.u).xs;
            const s = stepSection(first, Qs[0], t.s, Object.assign({}, ux[ux.length - 1], { lenL: L, lenC: L, lenR: L }), -1, U);
            ws = s.ws; notes = [{ code: 'junction', j: up.j.name }, ...s.notes, ...(s.defaulted ? [{ code: 'crit' }] : [])];
          } else {
            const b = bnd(k, 'up');
            const w = boundWS(first, Qs[0], b, 'up');
            ws = w.ws; notes = [{ code: 'bc', how: w.how }];
            if (ws > crit + U.tol) { ws = crit; notes.push({ code: 'crit' }); }
          }
          res[0] = state(first, ws, Qs[0], U, notes); res[0].crit = crit; res[0].defaulted = notes.some(n => n.code === 'crit');
          for (let i = 1; i < N; i++) {
            const s = stepSection(r.xs[i], Qs[i], res[i - 1], r.xs[i - 1], -1, U);
            const st = state(r.xs[i], s.ws, Qs[i], U, s.notes.concat(s.defaulted ? [{ code: 'crit' }] : []));
            st.crit = s.crit; st.defaulted = s.defaulted; res[i] = st;
          }
          sup.set(k, res);
          return res;
        };
        for (const r of reaches) runSup(key(r.river, r.reach));
        if (regime === 'super') fin = sup;
        else {
          // mixed: where the supercritical solution carries more specific force it controls (no hydraulic jump yet)
          fin = new Map();
          for (const [k, a] of sub) {
            const b = sup.get(k);
            fin.set(k, a.map((s, i) => {
              const t = b[i];
              if (!t.defaulted && t.fr > 1 && t.M > s.M) return Object.assign(t, { notes: t.notes.filter(n => n.code !== 'crit').concat([{ code: 'superCtl' }]) });
              return s;
            }));
            // mark the hydraulic jumps
            const f = fin.get(k);
            for (let i = 0; i + 1 < f.length; i++) if (f[i].fr > 1 && f[i + 1].fr <= 1 && f[i].notes.some(n => n.code === 'superCtl')) f[i + 1].notes.push({ code: 'jump' });
          }
        }
      }
      for (const [k, a] of fin) {
        const o = outBy.get(k), r = byKey.get(k);
        a.forEach((s, i) => { if (!o.res[i]) o.res[i] = { rs: r.xs[i].rs, x: r.xs[i], p: [] }; o.res[i].p[p] = s; });
      }
    }
    // reach-wide stats: distance from the downstream end along the channel
    for (const o of out.reaches) {
      let d = 0;
      for (let i = o.res.length - 1; i >= 0; i--) { o.res[i].dist = d; if (i > 0) d += o.res[i - 1].x.lenC; }
    }
    return out;
  }

  root.MiniRAS = { ground, setDateProfile, rasLabel, readPrj, readPlan, readGeom, writeGeom, readFlow, writeFlow, readUnsteady, compute, sectionProps, critWS, critAll, normalWS, minEl, extOf, rsNum, key, xsEdited, snapXS };
})(typeof window !== 'undefined' ? window : globalThis);
