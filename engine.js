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
    const p = { title: '', short: '', geom: null, flow: null, regime: 'sub', unsteady: false, optJunc: [], optLat: [] };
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
      else if (k === 'Optimized Weir') p.optLat.push(val.split(',').map(s => s.trim()).join('|')); // river|reach|station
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
    let reach = null, xs = null, jn = null, st = null; // st: structure being read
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
    // deck of a bridge or culvert from line i: stations, high chords, low chords of the upstream, then the downstream side;
    // blank chords are NaN. → points [station, high, low]
    const readDeck = (i, nU, nD) => {
      const col = (n) => { const a = []; while (a.length < n) { const l = lines[i++] || ''; for (let q = 0; q < 10 && a.length < n; q++) a.push(num(l.slice(q * 8, q * 8 + 8))); } return a; };
      const side = (n) => { const s = col(n), h = col(n), l = col(n); return s.map((q, j) => [q, h[j], l[j]]); };
      const up = side(nU), dn = side(nD); return { up, dn, end: i };
    };
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const [k, v] = splitKV(line);
      if (k === 'Geom Title') G.title = v.trim();
      else if (k === 'River Reach') {
        const [river, rch] = v.split(',');
        reach = { river: (river || '').trim(), reach: (rch || '').trim(), xy: [], xs: [], structs: [] };
        G.reaches.push(reach); xs = null; jn = null; st = null;
      } else if (k === 'Reach XY' && reach) {
        const n = parseInt(v, 10) || 0;
        const r = readVals(i, n * 2, 16);
        for (let q = 0; q + 1 < r.vals.length; q += 2) reach.xy.push([r.vals[q], r.vals[q + 1]]);
        i = r.end - 1;
      } else if (k === 'Junct Name') {
        jn = { name: v.trim(), up: [], dn: [], len: [], method: 'energy' }; G.junctions.push(jn); reach = null; xs = null; st = null;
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
        st = null;
        if (type !== 1) {
          xs = null;
          st = { type, rs: (f[1] || '').trim(), rsN: rsNum(f[1]), no: [] }; // no: what the engine cannot compute in it
          if (type === 5) { Object.assign(st, { se: [], coef: NaN, maxSub: 0.95, ogee: false, desHd: NaN }); reach.structs.push(st); }
          else if (type === 2 || type === 3) { Object.assign(st, { deck: null, groups: [], piers: [] }); reach.structs.push(st); }
          else if (type === 6) { Object.assign(st, { se: [], pos: 0, dist: 0, coef: NaN, useWS: false }); (reach.lats = reach.lats || []).push(st); }
          else G.skipped.push({ river: reach.river, reach: reach.reach, rs: st.rs, type: XS_TYPES[type] || String(type) });
          continue;
        }
        xs = { rs: (f[1] || '').trim(), lenL: num(f[2]) || 0, lenC: num(f[3]) || 0, lenR: num(f[4]) || 0,
          sta: [], elev: [], mann: [], bankL: NaN, bankR: NaN, exp: 0.3, cnt: 0.1, cut: [], desc: '', ineff: [], block: [], levee: null,
          ref: { type: i } };
        xs.rsN = rsNum(xs.rs);
        reach.xs.push(xs);
      } else if (st && st.type === 6) {
        // lateral structure: a weir along the reach, starting dist below the section upstream of it
        if (k === 'Lateral Weir SE') {
          const n = parseInt(v, 10) || 0, r = readVals(i, n * 2, 8);
          for (let q = 0; q + 1 < r.vals.length; q += 2) st.se.push([r.vals[q], r.vals[q + 1]]);
          i = r.end - 1;
        } else if (k === 'Lateral Weir Pos') st.pos = parseInt(v, 10) || 0; // left overbank, beside the left bank, beside the right bank, right overbank
        else if (k === 'Lateral Weir Distance') st.dist = num(v) || 0;
        else if (k === 'Lateral Weir Coef') st.coef = num(v);
        else if (k === 'Lateral Weir WSCriteria') st.useWS = !!num(v);
        else if (k === 'Lateral Weir End') { if (v.replace(/[,\s]/g, '')) st.no.push('connected to ' + v.split(',').map(s => s.trim()).filter(Boolean).join(' ')); }
        else if (/^Lateral Weir (Is Ogee|Is Sharp|Is ZeroHeight|Hagers EQN|Type|Flap Gates)$/.test(k)) { if (num(v)) st.no.push({ O: 'ogee crest', S: 'sharp crest', Z: 'zero height' }[k[16]] || k.slice(13)); }
        else if (/^(LW Gate Name|LW Culv=?$|LW OutletRC Name|LW Div RC|LW Outlet Time)/.test(k)) st.no.push({ G: 'gates', C: 'culverts' }[k[3]] || 'outlets');
      } else if (st && st.type === 5) {
        // inline structure: the weir (crest line, coefficient); gates, culverts and outlets in it are not computed
        if (k === '#Inline Weir SE') {
          const n = parseInt(v, 10) || 0, r = readVals(i, n * 2, 8);
          for (let q = 0; q + 1 < r.vals.length; q += 2) st.se.push([r.vals[q], r.vals[q + 1]]);
          i = r.end - 1;
        } else if (k.startsWith('IW Dist,WD,Coef')) {
          const f = (lines[++i] || '').split(',');
          st.coef = num(f[2]); st.maxSub = num(f[4]) || 0.95; st.ogee = parseInt(f[6], 10) === -1; st.desHd = num(f[8]);
          if (num(f[3])) st.no.push('skew');
        } else if (k.startsWith('IW Gate Name')) st.no.push('gates');
        else if (k.startsWith('IW Culv')) st.no.push('culverts');
        else if (/^IW Outlet/.test(k)) st.no.push('outlets');
      } else if (st && (st.type === 2 || st.type === 3)) {
        if (k.startsWith('Deck Dist Width WeirC')) {
          // distance from the section upstream, width, weir coefficient, skew, points up/down, low chord, high chord, submergence limit, ogee
          const f = (lines[i + 1] || '').split(','), nU = parseInt(f[4], 10) || 0, nD = parseInt(f[5], 10) || 0;
          const r = readDeck(i + 2, nU, nD); i = r.end - 1;
          st.deck = { dist: num(f[0]), width: num(f[1]), coef: num(f[2]), maxSub: num(f[8]) || 0.95, ogee: parseInt(f[9], 10) === -1, desHd: num(f[11]), up: r.up, dn: r.dn };
          if (num(f[3])) st.no.push('skew');
        } else if (k === 'Culvert' || k === 'Multiple Barrel Culv') {
          // shape, rise, span, length, n, entrance and exit loss, FHWA chart and scale, inverts (a single barrel has its stations between), barrels
          const f = v.split(','), many = k[0] === 'M';
          st.groups.push({ shape: parseInt(f[0], 10), rise: num(f[1]), span: num(f[2]), len: num(f[3]), n: num(f[4]), ke: num(f[5]) || 0, kx: num(f[6]), chart: parseInt(f[7], 10), scale: parseInt(f[8], 10),
            zu: num(f[9]), zd: num(f[many ? 10 : 11]), barrels: many ? parseInt(f[11], 10) || 1 : 1, name: (f[many ? 12 : 13] || '').trim() });
        } else if (k.startsWith('Pier Skew, UpSta')) {
          // skew, station and number of points upstream, the same downstream; then widths and elevations of both sides
          const f = v.split(','), nU = parseInt(f[2], 10) || 0, nD = parseInt(f[4], 10) || 0; let at = i + 1;
          const col = (n) => { const a = []; while (a.length < n) a.push(...fixed(lines[at++] || 'x', 8)); return a.slice(0, n); };
          const side = (s, n) => { const w = col(n), z = col(n); return { sta: num(s), w: w.map((q, j) => [z[j], q]) }; };
          st.piers.push({ up: side(f[1], nU), dn: side(f[3], nD) }); i = at - 1;
          if (num(f[0])) st.no.push('pier skew');
        } else if (k === 'BR Coef') {
          // methods for low flow: energy, momentum, Yarnell and its K, WSPRO; coefficients of a sealed inlet and of a full
          // opening; high flow (0: pressure and weir, otherwise energy); drag coefficient; method used as the answer
          // (highest energy when 0); elevation where pressure flow starts
          const f = v.split(','), on = (j) => num(f[j]) !== 0 && Number.isFinite(num(f[j]));
          Object.assign(st, { useE: on(0), useM: on(1), useY: on(2), yarnK: num(f[3]), sluiceC: num(f[6]), orifC: num(f[7]), pressure: num(f[8]) === 0, cd: num(f[9]), answer: { 2: 'yarnell', 6: 'momentum' }[num(f[10])] || (num(f[10]) ? 'energy' : null), minPress: num(f[11]) });
          if (on(4)) st.no.push('WSPRO');
        } else if (k.startsWith('Bridge Culvert')) { const f = k.slice(15).split(',').map(num); st.friction = !!f[0]; st.weight = !!f[1]; }
        else if (/^(BR [UD] |Abutment Skew|Pilot)/.test(k)) st.no.push(k.startsWith('BR') ? 'own bridge sections' : 'abutments');
        else if (/^Culvert (Bottom Depth|Depth Blocked)$/.test(k) && num(v) > 0) st.no.push(k.toLowerCase());
        else if (k === 'Culvert Bottom n' && st.groups.length && num(v) > 0 && num(v) !== st.groups[st.groups.length - 1].n) st.no.push('culvert bottom n');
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
        xs.ref.se = i; xs.ref.staEnd = r.end;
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
      } else if (k.startsWith('XS HTab Starting El')) { xs.ref.htab = i;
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
      for (const s of r.structs) s.no = [...new Set(s.no)];
      r.xs.sort((a, b) => b.rsN - a.rsN); // upstream → downstream
      for (const x of r.xs) {
        if (!Number.isFinite(x.bankL)) x.bankL = x.sta[0];
        if (!Number.isFinite(x.bankR)) x.bankR = x.sta[x.sta.length - 1];
        if (!x.mann.length) x.mann = [[x.sta[0], 0.035]];
        x.orig = snapXS(x);
        x.ref.end = blockEnd(lines, x.ref.type);
      }
      r.n0 = r.xs.length;
    }
    G.removed = []; // line ranges of deleted sections
    return G;
  }
  const snapXS = (x) => JSON.stringify([x.lenL, x.lenC, x.lenR, x.mann, x.bankL, x.bankR, x.exp, x.cnt, x.sta, x.elev]);
  const xsEdited = (x) => !!x.added || snapXS(x) !== x.orig;
  const geomEdited = (G) => G.removed.length > 0 || G.reaches.some(r => r.xs.some(xsEdited));
  // end of the records of the section that starts at line i: the next node or other block, or the blank line after them
  function blockEnd(lines, i) {
    for (let j = i + 1; j < lines.length; j++) {
      if (lines[j].startsWith('BEGIN DESCRIPTION:')) { while (j < lines.length && !lines[j].startsWith('END DESCRIPTION:')) j++; continue; }
      if (!lines[j].trim()) return j + 1;
      if (/^(Type RM Length|River Reach=|Junct Name=|Storage Area=|Connection=|LCMann|Chan Stop Cuts|BreakLine|IC Point|Pump Station)/.test(lines[j])) return j;
    }
    return lines.length;
  }
  // records of a section made on this page
  function xsLines(x) {
    const s = (v) => String(+(+v).toFixed(6)), L = [`Type RM Length L Ch R = 1 ,${x.rs.padEnd(8)},${s(x.lenL)},${s(x.lenC)},${s(x.lenR)}`];
    if (x.desc) L.push('BEGIN DESCRIPTION:', ...x.desc.split('\n'), 'END DESCRIPTION:');
    if (x.cut.length > 1) L.push(`XS GIS Cut Line=${x.cut.length}`, ...fixedLines(x.cut.flat(), 4, 16));
    L.push(`#Sta/Elev= ${x.sta.length} `, ...fixedLines(x.sta.flatMap((v, i) => [v, x.elev[i]]), 10), `#Mann= ${x.mann.length} , 0 , 0 `, ...fixedLines(x.mann.flatMap(([a, n]) => [a, n, 0]), 9));
    if (x.ineff.length) L.push(`#XS Ineff= ${x.ineff.length} ,-1 `, ...fixedLines(x.ineff.flatMap(b => [b.a, b.b, b.el]), 9), 'Permanent Ineff=', ...Array.from({ length: Math.ceil(x.ineff.length / 10) }, (_, i) => x.ineff.slice(i * 10, i * 10 + 10).map(b => (b.perm ? 'T' : 'F').padStart(8)).join('')));
    if (x.block.length) L.push(`#Block Obstruct= ${x.block.length} ,-1 `, ...fixedLines(x.block.flatMap(b => [b.a, b.b, b.el]), 9));
    L.push(`Bank Sta=${s(x.bankL)},${s(x.bankR)}`);
    if (x.levee) { const f = (l) => l ? `-1,${s(l.sta)},${s(l.el)}` : '0,,'; L.push(`Levee=${f(x.levee.l)},${f(x.levee.r)},,`); }
    L.push('XS Rating Curve= 0 ,0', `XS HTab Starting El and Incr=${(Math.min(...x.elev) + 0.3).toFixed(2)},0.3, 100 `, 'XS HTab Horizontal Distribution= 0 , 0 , 0 ', `Exp/Cntr=${s(x.exp)},${s(x.cnt)}`, '');
    return L;
  }

  // write the geometry back, replacing only the records this page can edit (and adding or leaving out whole sections); an edited value whose record is not in
  // the file (#Mann, Bank Sta, Exp/Cntr left at their defaults) gets a new record after #Sta/Elev
  function writeGeom(G) {
    const out = G.lines.slice();
    const repl = []; // [start, end, newLines]
    const fmt = (v) => String(+(+v).toFixed(6));
    for (const [a, b] of G.removed) repl.push([a, b, []]);
    for (const r of G.reaches) {
      // added sections go before the next section of the file, at the end of the reach after the last one
      let fresh = [], last = null;
      for (const x of r.xs) {
        if (x.added) { fresh.push(...xsLines(x)); continue; }
        if (fresh.length) repl.push([x.ref.type, x.ref.type, fresh]); fresh = []; last = x;
      }
      if (fresh.length) repl.push([last.ref.end, last.ref.end, fresh]);
    }
    for (const r of G.reaches) for (const x of r.xs) {
      if (x.added || !xsEdited(x)) continue;
      const o = JSON.parse(x.orig), add = [];
      const tl = out[x.ref.type]; const f = splitKV(tl)[1].split(',');
      f[2] = fmt(x.lenL); f[3] = fmt(x.lenC); f[4] = fmt(x.lenR);
      repl.push([x.ref.type, x.ref.type + 1, [splitKV(tl)[0] + '=' + f.join(',')]]);
      if (x.ref.se != null && (JSON.stringify(x.sta) !== JSON.stringify(o[8]) || JSON.stringify(x.elev) !== JSON.stringify(o[9]))) {
        repl.push([x.ref.se, x.ref.staEnd, [`#Sta/Elev= ${x.sta.length} `, ...fixedLines(x.sta.flatMap((v, i) => [v, x.elev[i]]), 10)]]);
        // the hydraulic table starts as far above the new lowest point as it did above the old one
        const d = Math.min(...x.elev) - Math.min(...o[9]);
        if (d && x.ref.htab != null) { const [hk, hv] = splitKV(out[x.ref.htab]), h = hv.split(','); if (Number.isFinite(num(h[0]))) { h[0] = fmt((num(h[0]) + d).toFixed(3)); repl.push([x.ref.htab, x.ref.htab + 1, [hk + '=' + h.join(',')]]); } }
      }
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
    if (x.open) return openProps(x, ws, U);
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
  // part of a pier between the ground and elevation top: area, first moment about water surface ws, length of its sides,
  // ground covered and width at the top. The ground is followed over the whole width of the pier.
  function pierCut(g, p, ws, top) {
    const W = p.w.slice().sort((a, b) => a[0] - b[0]), N = 20, r = { A: 0, M: 0, sides: 0, bed: 0, T: 0 }, w0 = interp(W, elevAt(g, p.sta));
    // ground across a width w, kept for one bridge computation (bridgeSections)
    const line = (w) => { let l = p.at && p.at.get(w); if (!l) { l = Array.from({ length: N + 1 }, (_, j) => elevAt(g, p.sta + w * (j / N - 0.5))); if (p.at) p.at.set(w, l); } return l; };
    const at = (w, j) => line(w)[j], low = Math.min(...Array.from({ length: N + 1 }, (_, j) => at(Math.max(w0, interp(W, top)), j)));
    if (!(top > low)) return r;
    const zs = [low, ...W.map(q => q[0]).filter(z => z > low && z < top), top];
    for (let i = 0; i + 1 < zs.length; i++) {
      const w = (interp(W, zs[i]) + interp(W, zs[i + 1])) / 2;
      for (let j = 0; j < N; j++) { const z = Math.max(zs[i], (at(w, j) + at(w, j + 1)) / 2), h = zs[i + 1] - z; if (h > 0) { const a = h * w / N; r.A += a; r.M += a * (ws - (z + zs[i + 1]) / 2); } }
    }
    r.sides = Math.max(0, top - at(w0, 0)) + Math.max(0, top - at(w0, N));
    for (let j = 0; j < N; j++) if ((at(w0, j) + at(w0, j + 1)) / 2 < top) r.bed += Math.hypot(w0 / N, at(w0, j + 1) - at(w0, j));
    const wt = interp(W, top); for (let j = 0; j < N; j++) if ((at(wt, j) + at(wt, j + 1)) / 2 < top) r.T += wt / N;
    return r;
  }
  // Properties of a section inside a bridge: x.open = { deck: [[sta, high, low]...], piers: [{ sta, w: [[elevation, width]...] }] }.
  // The ground line is cut into strips, each with water up to the low chord and above the high chord; every solid surface in
  // the water (ground, both chords, the vertical sides of the deck and the piers) is wetted perimeter.
  function openProps(x, ws, U) {
    const gr = ground(x), S = gr.sta, Z = gr.elev, n = S.length, { deck, piers } = x.open;
    const nAt = (s) => { let v = x.mann[0][1]; for (const [ms, mv] of x.mann) { if (s >= ms - 1e-9) v = mv; else break; } return v; };
    const lin = (P, i, s, q) => P[i][q] + (P[i + 1][q] - P[i][q]) * (s - P[i][0]) / (P[i + 1][0] - P[i][0]);
    const cuts = new Set([...S, ...deck.map(p => p[0]), x.bankL, x.bankR, ...x.mann.map(m => m[0])]), G = S.map((s, i) => [s, Z[i]]);
    const dead = x.ineff.filter(b => b.perm || ws < b.el); for (const b of dead) { cuts.add(b.a); cuts.add(b.b); }
    const C = [...cuts].filter(s => s >= S[0] && s <= S[n - 1]).sort((a, b) => a - b);
    const seg = (P, m) => { for (let i = 0; i + 1 < P.length; i++) if (P[i][0] < m && P[i + 1][0] > m) return i; return -1; };
    const groups = new Map(), zoneOf = (s) => s < x.bankL ? 0 : s > x.bankR ? 2 : 1;
    let Tdead = 0, prev = null; // prev: water columns at the right side of the strip before
    const grp = (m) => { const k = zoneOf(m) + '|' + nAt(m); let g = groups.get(k); if (!g) { g = { zone: zoneOf(m), n: nAt(m), A: 0, P: 0, T: 0, M: 0 }; groups.set(k, g); } return g; };
    // length of the water columns a that has no water beside it in b
    const open = (a, b) => a.reduce((s, [lo, hi]) => { let l = Math.max(0, hi - lo); for (const [p, q] of b) l -= Math.max(0, Math.min(hi, q) - Math.max(lo, p)); return s + l; }, 0);
    for (let i = 0; i + 1 < C.length; i++) {
      const a0 = C[i], b0 = C[i + 1], m0 = (a0 + b0) / 2; if (!(b0 > a0)) continue;
      const gi = seg(G, m0), di = seg(deck, m0); if (gi < 0) continue;
      // split where the surfaces cross each other or the water surface
      const f = [(s) => lin(G, gi, s, 1)]; if (di >= 0) f.push((s) => Number.isFinite(deck[di][2]) && Number.isFinite(deck[di + 1][2]) ? lin(deck, di, s, 2) : -Infinity, (s) => lin(deck, di, s, 1));
      const t = new Set([a0, b0]), cross = (u, v) => { const da = u(a0) - v(a0), db = u(b0) - v(b0); if (da * db < 0) t.add(a0 + (b0 - a0) * da / (da - db)); };
      for (let u = 0; u < f.length; u++) { cross(f[u], () => ws); for (let v = u + 1; v < f.length; v++) if (Number.isFinite(f[v](m0))) cross(f[u], f[v]); }
      const T = [...t].sort((a, b) => a - b);
      for (let j = 0; j + 1 < T.length; j++) {
        const a = T[j], b = T[j + 1], m = (a + b) / 2, w = b - a; if (w < 1e-9) continue;
        const g = grp(m), off = dead.some(d => m > d.a && m < d.b), g0 = f[0](a), g1 = f[0](b), solid = di >= 0, lo0 = solid ? f[1](a) : 0, lo1 = solid ? f[1](b) : 0, hi0 = solid ? f[2](a) : 0, hi1 = solid ? f[2](b) : 0;
        const under = !solid || (lo0 + lo1) > (g0 + g1), L = [], R = [];
        const layer = (z0, z1, t0, t1, top) => { // water between z and t; top: its upper side is a solid surface
          const h0 = t0 - z0, h1 = t1 - z1; if (h0 + h1 <= 1e-12) return;
          L.push([z0, t0]); R.push([z1, t1]); if (off) return;
          g.A += w * (h0 + h1) / 2; g.P += Math.hypot(w, z1 - z0) + (top ? Math.hypot(w, t1 - t0) : 0); if (!top) g.T += w;
          const d = (h) => ws - h; g.M += w * ((d(z0) ** 2 + d(z0) * d(z1) + d(z1) ** 2) - (d(t0) ** 2 + d(t0) * d(t1) + d(t1) ** 2)) / 6;
        };
        if (!solid) layer(g0, g1, ws, ws, false);
        else {
          if (under) layer(g0, g1, Math.min(ws, lo0), Math.min(ws, lo1), lo0 + lo1 < 2 * ws);
          const h0 = under ? hi0 : Math.max(g0, hi0), h1 = under ? hi1 : Math.max(g1, hi1); if (h0 + h1 < 2 * ws) layer(h0, h1, ws, ws, false);
        }
        if (off && L.length) Tdead += w;
        // vertical sides against the strip before; at the ends of the section the wall above its end point
        const wl = prev ? open(L, prev.R) : open(L, []); if (!off) g.P += wl; if (prev && !prev.off) prev.g.P += open(prev.R, L);
        prev = { R, g, off };
      }
    }
    if (prev && !prev.off) prev.g.P += open(prev.R, []);
    for (const p of piers) {
      // the pier from the ground to the low chord: its area out, both its sides wetted
      const di = seg(deck, p.sta + 1e-9), top = Math.min(ws, di >= 0 ? lin(deck, di, p.sta, 2) : Infinity), c = pierCut(gr, p, ws, top), g = grp(p.sta); if (!(c.A > 0)) continue;
      g.A -= c.A; g.M -= c.M; g.P += c.sides - c.bed; if (top >= ws) g.T -= c.T; else g.P -= c.T;
    }
    const Z3 = [0, 1, 2].map(() => ({ A: 0, P: 0, T: 0, K: 0, M: 0, nP: 0 }));
    for (const g of groups.values()) {
      if (!(g.A > 0)) continue;
      const z = Z3[g.zone]; z.A += g.A; z.P += g.P; z.T += g.T; z.M += g.M;
      if (g.zone === 1) z.nP += g.P * g.n ** 1.5; else z.K += U.kn / g.n * g.A * (g.A / Math.max(g.P, 1e-9)) ** (2 / 3);
    }
    const ch = Z3[1]; if (ch.A > 0) { ch.n = (ch.nP / Math.max(ch.P, 1e-9)) ** (2 / 3); ch.K = U.kn / ch.n * ch.A * (ch.A / Math.max(ch.P, 1e-9)) ** (2 / 3); }
    const sum = (q) => Z3[0][q] + Z3[1][q] + Z3[2][q], A = sum('A'), K = sum('K'); let s3 = 0; for (const z of Z3) if (z.A > 0) s3 += z.K ** 3 / z.A ** 2;
    return { A, K, alpha: A > 0 && K > 0 ? Math.max(1, A * A * s3 / K ** 3) : 1, T: sum('T'), Ttot: sum('T') + Tdead, P: sum('P'), M: sum('M'), z: Z3 };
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
  // Critical WS inside a bridge: the local minimum of the specific energy with the least energy. A minimum at a low chord,
  // where the water surface closes while the flow is still supercritical, does not count: HEC-RAS goes on to the one above
  // the road. Null if there is none.
  function critOpen(x, Q, U) {
    const lo = lowEl(x) + 1e-4, hi = Math.max(...x.elev, ...x.open.deck.map(p => p[1]).filter(Number.isFinite)) + 2, N = 160, E = Array.from({ length: N + 1 }, (_, i) => energy(x, lo + (hi - lo) * i / N, Q, U));
    let best = null;
    for (let i = 1; i < N; i++) {
      if (!(E[i] < E[i - 1] && E[i] <= E[i + 1])) continue;
      const ws = goldenMin(x, Q, U, lo + (hi - lo) * (i - 1) / N, lo + (hi - lo) * (i + 1) / N), e = energy(x, ws, Q, U);
      if (!(sectionProps(x, ws + 1e-3, U).T > 0)) continue; // the opening closes here
      if (!best || e < best.e) best = { ws, e };
    }
    return best && best.ws;
  }
  // critical WS: minimum specific energy (scan then golden-section refine)
  function critWS(x, Q, U) {
    if (x.open) { const m = x.open.crit, c = m && m.Q === Q ? m.ws : critOpen(x, Q, U); x.open.crit = { Q, ws: c }; if (c != null) return c; } // kept: one bridge asks for it several times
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
      if (x.open && dir > 0) return w < crit - 1e-4; // also where the opening is full and has no free surface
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

  // Where a rising function changes sign between a and b, to within tol: regula falsi (Illinois), and a bisection whenever
  // it has not halved the bracket, so that jumps of the function do no harm
  function cross0(f, a, b, tol) {
    let fa = f(a), fb = f(b), side = 0; if (fa >= 0) return a; if (fb <= 0) return b;
    for (let i = 0; i < 100 && b - a > tol; i++) {
      const w = b - a; let c = (a * fb - b * fa) / (fb - fa); c = Math.min(b - tol / 4, Math.max(a + tol / 4, c));
      for (let half = 0; half < 2; half++) {
        const fc = f(c); if (fc === 0) return c;
        if (fc > 0) { b = c; fb = fc; if (side > 0) fa /= 2; side = 1; } else { a = c; fa = fc; if (side < 0) fb /= 2; side = -1; }
        if (b - a <= tol || half || (i % 3 < 2)) break;
        if (b - a <= w / 2) break; c = (a + b) / 2;
      }
    }
    return (a + b) / 2;
  }

  // ---------- inline structures ----------
  const interp = (T, v) => { if (v <= T[0][0]) return T[0][1]; for (let i = 1; i < T.length; i++) if (v <= T[i][0]) return T[i - 1][1] + (T[i][1] - T[i - 1][1]) * (v - T[i - 1][0]) / (T[i][0] - T[i - 1][0]); return T[T.length - 1][1]; };
  // Curves measured from HEC-RAS 7.0.2 (tools/hecras/make-models.js, model "weirs"; the manual has them only as figures):
  // flow reduction of a broad-crested weir and of an ogee weir by submergence (tailwater / headwater above the crest),
  // and the ogee coefficient relative to the one at the design head, by head / design head
  const SUB_BROAD = [[0.76, 1], [0.8, 0.9925], [0.84, 0.9856], [0.86, 0.9731], [0.88, 0.959], [0.9, 0.9303], [0.91, 0.9041], [0.92, 0.8837], [0.93, 0.8489], [0.94, 0.8204], [0.95, 0.7713], [0.96, 0.718], [0.97, 0.6499], [0.98, 0.5728], [0.99, 0.4338], [0.997, 0.2846], [1, 0]];
  const SUB_OGEE = [[0.15, 1], [0.2, 0.9952], [0.3, 0.9899], [0.4, 0.9798], [0.5, 0.9716], [0.6, 0.9533], [0.7, 0.9256], [0.75, 0.919], [0.8, 0.8416], [0.85, 0.734], [0.9, 0.6326], [0.92, 0.5713], [0.94, 0.449], [0.96, 0.3101], [1, 0]];
  const OGEE_C = [[0.02, 0.7658], [0.05, 0.8064], [0.1, 0.8203], [0.2, 0.8522], [0.3, 0.8767], [0.4, 0.8974], [0.5, 0.9157], [0.6, 0.9371], [0.7, 0.9528], [0.8, 0.9678], [0.9, 0.9829], [1, 1], [1.1, 1.0101], [1.2, 1.0212], [1.3, 1.0327], [1.4, 1.0451], [1.5, 1.0567], [1.6, 1.0692]];
  // Crest line of a weir, raised to the ground where that is higher. Its segments are those of the crest itself: the points
  // of the ground under it do not divide them.
  function crestLine(se, x) {
    const g = ground(x), lo = Math.max(se[0][0], g.sta[0]), hi = Math.min(se[se.length - 1][0], g.sta[g.sta.length - 1]);
    const at = (S, Z, i, s) => Z[i] + (Z[i + 1] - Z[i]) * (s - S[i]) / (S[i + 1] - S[i]);
    const A = se.map(p => p[0]), B = se.map(p => p[1]), cuts = [...new Set([...A, ...g.sta])].filter(s => s >= lo && s <= hi).sort((a, b) => a - b), L = [];
    for (let i = 0; i + 1 < cuts.length; i++) {
      const a = cuts[i], b = cuts[i + 1], m = (a + b) / 2, k = A.findIndex((s, j) => s < m && A[j + 1] > m), q = g.sta.findIndex((s, j) => s < m && g.sta[j + 1] > m);
      if (k < 0 || q < 0) continue;
      const wa = at(A, B, k, a), wb = at(A, B, k, b), ga = at(g.sta, g.elev, q, a), gb = at(g.sta, g.elev, q, b), da = wa - ga, db = wb - gb;
      const add = (a, za, b, zb, weir) => { const t = L[L.length - 1]; if (weir && t && t[4] === k && t[2] === a) { t[2] = b; t[3] = zb; } else L.push([a, za, b, zb, weir ? k : -1]); };
      if (da * db < 0) { const c = a + (b - a) * da / (da - db), z = wa + (wb - wa) * (c - a) / (b - a); add(a, Math.max(wa, ga), c, z, da > 0); add(c, z, b, Math.max(wb, gb), db > 0); }
      else add(a, Math.max(wa, ga), b, Math.max(wb, gb), da + db >= 0);
    }
    return L;
  }
  // flow over a crest line at energy elevation eg with tailwater tw: the weir equation on every segment of the crest,
  // with the mean head and the submergence of that segment
  // (tailwater: the water surface below; above 95% submergence it goes over to the energy line, reached at 99%)
  function weirFlow(L, w, eg, tw, hv = 0) {
    let Q = 0, A = 0, subQ = 0, free = 0;
    for (const [a, za, b, zb] of L) {
      let ha = eg - za, hb = eg - zb, len = b - a; if (ha <= 0 && hb <= 0) continue;
      if (ha < 0 || hb < 0) { const h = Math.max(ha, hb); len *= h / (Math.abs(ha) + Math.abs(hb)); ha = h; hb = 0; }
      const hm = (ha + hb) / 2, I = len * hm ** 1.5; // mean head of the segment, as HEC-RAS
      const s0 = Math.max(0, (tw - (eg - hm)) / hm), s = s0 + Math.max(0, Math.min(1, (s0 - 0.95) / 0.04)) * hv / hm, c = w.ogee ? w.coef * interp(OGEE_C, hm / w.desHd) : w.coef, f = c * I;
      Q += f * interp(w.ogee ? SUB_OGEE : SUB_BROAD, s); A += len * hm; free += f; subQ += f * s;
    }
    return { Q, A, sub: free > 0 ? subQ / free : 0 };
  }
  // subcritical WS at a section for a given energy elevation; critical depth when the energy is below the minimum
  function wsOfEnergy(x, eg, Q, U) {
    const crit = critWS(x, Q, U); if (energy(x, crit, Q, U) >= eg) return { ws: crit, crit, defaulted: true };
    let a = crit, b = eg; for (let i = 0; i < 60 && b - a > 1e-6; i++) { const m = (a + b) / 2; if (energy(x, m, Q, U) < eg) a = m; else b = m; }
    return { ws: (a + b) / 2, crit, defaulted: false };
  }
  // step across an inline structure from the section below it (state k) to the section above it. When the weir is
  // submerged more than its limit the energy balance between the two sections without the weir is used if it is higher.
  function inlineStep(st, x, Q, k, xk, U) {
    const L = crestLine(st.se, x), low = Math.min(...L.map(l => Math.min(l[1], l[3])));
    let a = low, b = Math.max(low, k.ws) + 1; const f = (e) => weirFlow(L, st, e, k.ws, k.hv).Q - Q;
    for (let i = 0; i < 40 && f(b) < 0; i++) b += b - low;
    for (let i = 0; i < 80 && b - a > 1e-6; i++) { const m = (a + b) / 2; if (f(m) < 0) a = m; else b = m; }
    const eg = (a + b) / 2, w = weirFlow(L, st, eg, k.ws, k.hv), info = { kind: 'weir', Q, sub: w.sub, A: w.A, eg, crest: low };
    const s = wsOfEnergy(x, eg, Q, U);
    if (w.sub > st.maxSub) { const t = stepSection(x, Q, k, xk, +1, U); if (t.ws > s.ws) { info.energy = true; return Object.assign(t, { info }); } }
    return Object.assign(s, { notes: [], info });
  }

  // ---------- culverts ----------
  // Inlet control of FHWA HDS-5 by chart and scale: form, K, M, c, Y (checked against E.G. IC of HEC-RAS 7.0.2)
  const CHARTS = {
    1: [[1, 0.0098, 2, 0.0398, 0.67], [1, 0.0078, 2, 0.0292, 0.74], [1, 0.0045, 2, 0.0317, 0.69]],
    2: [[1, 0.0078, 2, 0.0379, 0.69], [1, 0.021, 1.33, 0.0463, 0.75], [1, 0.034, 1.5, 0.0553, 0.54]],
    3: [[1, 0.0018, 2.5, 0.03, 0.74], [1, 0.0018, 2.5, 0.0243, 0.83]],
    8: [[1, 0.026, 1, 0.0347, 0.81], [1, 0.061, 0.75, 0.04, 0.8], [1, 0.061, 0.75, 0.0423, 0.82]],
    9: [[2, 0.51, 0.667, 0.0309, 0.8], [2, 0.486, 0.667, 0.0249, 0.83]],
    10: [[2, 0.515, 0.667, 0.0375, 0.79], [2, 0.495, 0.667, 0.0314, 0.82], [2, 0.486, 0.667, 0.0252, 0.865]],
    11: [[2, 0.545, 0.667, 0.04505, 0.68], [2, 0.533, 0.667, 0.0425, 0.705], [2, 0.522, 0.667, 0.0402, 0.73], [2, 0.498, 0.667, 0.0327, 0.75]],
    12: [[2, 0.497, 0.667, 0.0339, 0.803], [2, 0.493, 0.667, 0.0361, 0.806], [2, 0.495, 0.667, 0.0386, 0.71]],
    13: [[2, 0.497, 0.667, 0.0302, 0.835], [2, 0.495, 0.667, 0.0252, 0.881], [2, 0.493, 0.667, 0.0227, 0.897]],
  };
  const culvertOK = (c) => (c.shape === 1 && c.chart <= 3 || c.shape === 2 && c.chart >= 8 && c.span > 0) && !!(CHARTS[c.chart] || [])[c.scale - 1] && c.rise > 0 && c.len > 0 && c.n > 0 && Number.isFinite(c.zu) && Number.isFinite(c.zd);
  // area, perimeter, top width and first moment of area of the barrel at depth y
  function barrel(c, y) {
    if (c.shape === 2) return y >= c.rise ? { A: c.rise * c.span, P: 2 * (c.rise + c.span), T: 0, M: c.span * c.rise * (y - c.rise / 2) } : { A: y * c.span, P: c.span + 2 * y, T: c.span, M: c.span * y * y / 2 };
    const D = c.rise, r = D / 2; if (y >= D) return { A: Math.PI * r * r, P: Math.PI * D, T: 0, M: Math.PI * r * r * (y - r) };
    const t = 2 * Math.acos(1 - y / r), A = (t - Math.sin(t)) * r * r / 2; return { A, P: t * r, T: D * Math.sin(t / 2), M: A * (y - r) + 2 / 3 * (r * Math.sin(t / 2)) ** 3 };
  }
  // critical depth of a barrel; HEC-RAS takes a circular one as full above 0.936 of its diameter
  function barrelCrit(c, q, U) {
    const f = (y) => { const b = barrel(c, y); return q * q * b.T / (U.g * b.A ** 3) - 1; };
    let a = 1e-5, b = c.rise * (c.shape === 2 ? 1 - 1e-9 : 0.936); if (f(b) > 0) return c.rise;
    return cross0((y) => -f(y), a, b, 1e-10 * c.rise);
  }
  // Energy elevation needed above a culvert for flow q in one barrel; k: section below (ws, eg, hv, M).
  // Inlet and outlet control are computed as the HEC-RAS manual says; the higher one is used, with exceptions found from
  // HEC-RAS 7.0.2 logs and an experiment with 850 cases. They concern a supercritical profile from the inlet, which gets to
  // the outlet only without a hydraulic jump in the barrel:
  //   inlet sealed (head over 1.5 times the rise): with a jump the barrel fills and outlet control is used;
  //   inlet not sealed: outlet control if its profile fills the barrel at the inlet; critical depth at the inlet counts as
  //   outlet control only without a jump, otherwise inlet control is used
  function culvertEG(c, q, k, U) {
    const g2 = 2 * U.g, D = c.rise, S0 = (c.zu - c.zd) / c.len, full = barrel(c, D), dc = barrelCrit(c, q, U), hvD = (q / full.A) ** 2 / g2, hv = (y) => (q / barrel(c, y).A) ** 2 / g2;
    const sf = (y) => { const b = barrel(c, y); return (q * c.n / (U.kn * b.A)) ** 2 / (b.A / b.P) ** (4 / 3); };
    // inlet control: HDS-5 in feet; between its ranges (Q/AD^0.5 of 3.5 and 4) both equations are weighted
    const ft = U.sys === 'SI' ? 0.3048 : 1, [form, K, M, cc, Y] = CHARTS[c.chart][c.scale - 1], slope = form === 2 ? 0 : c.chart === 2 && c.scale === 2 ? 0.7 * S0 : -0.5 * S0, x = q / (full.A * Math.sqrt(D * ft));
    const un = () => (form === 2 ? 0 : (dc + hv(dc)) / D) + K * x ** M + slope, su = () => cc * x * x + Y + slope, t = Math.max(0, Math.min(1, (x - 3.5) / 0.5));
    const ic = c.zu + D * ((t < 1 ? (1 - t) * un() : 0) + (t > 0 ? t * su() : 0));
    // outlet control: exit loss, then the water surface profile in the barrel up to the inlet, then the entrance loss
    const r0 = k.eg - c.kx * k.hv - c.zd, fo = (y) => y + (1 - c.kx) * hv(y) - r0;
    let y, e, left = c.len, critIn = false;
    if (fo(D) <= 0) { e = k.eg + c.kx * (hvD - k.hv); y = Math.max(D, e - hvD - c.zd); }
    else { if (dc >= D || fo(dc) >= 0) y = dc; else { y = cross0(fo, dc, D, 1e-10 * D); } e = c.zd + y + hv(y); }
    const tailFull = k.ws >= c.zd + D && y > 0.968 * D; if (tailFull && y < D) { y = D; e = c.zd + D + hvD; }
    const yo = y;
    if (y >= D) {
      // full while the pressure line is above the crown
      const s = sf(D), L = s >= S0 ? left : Math.min(left, (y - D) / (S0 - s)); e += s * L; left -= L; y += (s - S0) * L; if (left > 1e-9) y = D * (1 - 1e-6);
    }
    if (left > 1e-9) {
      const N = 60, dx = left / N; let z = c.zd + (c.len - left) * S0;
      for (let i = 0; i < N; i++) {
        z += S0 * dx;
        // the depth that balances the energy of this step, above critical depth
        const sy = sf(y), f = (d) => z + d + hv(d) - e - dx * (sf(d) + sy) / 2;
        let a = dc, b = D * (1 - 1e-6);
        if (f(a) >= 0) { if (sf(dc) < S0) { critIn = true; y = dc; e = c.zu + dc + hv(dc); break; } y = dc; e = z + y + hv(y); continue; } // steep: critical depth at the inlet
        if (f(b) < 0) { e += sf(D) * (N - i) * dx; y = Math.max(D, e - c.zu - hvD); break; } // fills up
        y = cross0(f, a, b, 1e-9 * D); e = z + y + hv(y);
      }
    }
    const yi = Math.min(y, D), oc = e + c.ke * hv(yi), out = { ic, oc, dc, yi, yo: Math.min(yo, D), jet: false };
    if (ic > oc || critIn) {
      // supercritical profile from the inlet
      let d = dc, z = c.zu; const sealed = ic - c.zu >= 1.5 * D, ei = sealed ? ic - c.ke * hvD - c.zu : 0;
      if (dc >= D || dc + hv(dc) < ei) { let a = 1e-3 * D, b = Math.min(dc, D * (1 - 1e-6)); if (b + hv(b) < ei) for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (m + hv(m) > ei) a = m; else b = m; } d = b; }
      const N = 60, dx = c.len / N; out.jet = true; let ej = z + d + hv(d);
      for (let i = 0; i < N && out.jet; i++) {
        z -= S0 * dx; const sd = sf(d), f = (w) => z + w + hv(w) + dx * (sf(w) + sd) / 2 - ej;
        let a = 1e-3 * D, b = Math.min(dc, D * (1 - 1e-6)); if (f(b) > 0) { if (d >= dc * 0.995 && sf(dc) <= S0) { d = b; ej = z + d + hv(d); continue; } out.jet = false; break; }
        d = cross0((w) => -f(w), a, b, 1e-9 * D); ej = z + d + hv(d);
      }
      if (out.jet) {
        // it gets out when its momentum is more than that of the water at the outlet: in the barrel, or, when the barrel is
        // full there, in the section below
        const m = (w) => { const p = barrel(c, w); return q * q / (U.g * p.A) + p.M; };
        out.jet = yo >= D ? c.barrels * m(d) > k.M : m(d) > m(yo);
        if (out.jet) out.yo = d;
      }
      if (sealed && ic > oc && !out.jet && tailFull) out.oc = k.eg + c.kx * Math.max(0, hvD - k.hv) + sf(D) * c.len + c.ke * hvD;
      out.eg = ic > oc ? ((sealed ? !out.jet : yi >= D) ? out.oc : ic) : out.jet ? oc : ic;
    } else out.eg = oc;
    out.inlet = out.eg === ic;
    return out;
  }
  // step across culverts and the road over them: the energy elevation above at which the barrels and the weir carry the flow
  function culvertStep(st, x, Q, k, xk, U) {
    const road = st.deck && st.deck.coef > 0 ? st.deck.up.filter(p => Number.isFinite(p[1])) : [], L = road.length > 1 ? crestLine(road, x) : [];
    const low = L.length ? Math.min(...L.map(l => Math.min(l[1], l[3]))) : Infinity, over = (e) => e > low ? weirFlow(L, st.deck, e, k.ws, k.hv) : { Q: 0, A: 0, sub: 0 };
    // flow of one barrel of a group at energy elevation e
    const qAt = (c, e) => { let a = 1e-6 * Q, b = Q / c.barrels; if (culvertEG(c, a, k, U).eg >= e) return 0; if (culvertEG(c, b, k, U).eg <= e) return b; return cross0((q) => culvertEG(c, q, k, U).eg - e, a, b, 1e-9 * Q); };
    const G = st.groups; let eg = G.length === 1 ? culvertEG(G[0], Q / G[0].barrels, k, U).eg : null;
    if (eg == null || eg > low) {
      const f = (e) => G.reduce((s, c) => s + c.barrels * qAt(c, e), 0) + over(e).Q - Q;
      let a = k.eg, b = Math.max(k.eg, ...G.map(c => culvertEG(c, Q / c.barrels, k, U).eg)) + 1e-3;
      eg = cross0(f, a, b, 1e-5);
    }
    const w = over(eg), info = { kind: 'culvert', Q, Qw: w.Q, sub: w.sub, eg, crest: low, groups: G.map(c => { const q = G.length === 1 ? (Q - w.Q) / c.barrels : qAt(c, eg), r = culvertEG(c, q, k, U); return { name: c.name, q: q * c.barrels, ic: r.ic, oc: r.oc, inlet: r.inlet, dc: r.dc, yi: r.yi, yo: r.yo }; }) };
    return Object.assign(wsOfEnergy(x, eg, Q, U), { notes: [], info });
  }

  // ---------- bridges ----------
  // the two sections inside a bridge: the sections next to it with the deck and the piers in them
  function bridgeSections(st, xu, xd) {
    const d = st.deck, dn = xu.lenC - d.dist - d.width, side = (x, deck, q, len) => Object.assign({}, x, { open: { deck, piers: st.piers.map(p => ({ ...p[q], at: new Map() })) }, lenL: len, lenC: len, lenR: len, exp: xu.exp, cnt: xu.cnt });
    return { bu: side(xu, d.up, 'up', d.width), bd: side(xd, d.dn, 'dn', Math.max(0, dn)) };
  }
  // discharge coefficient of the opening when only its upstream side is sealed, by depth above the bed / opening height
  // (measured from HEC-RAS 7.0.2; the manual has it as a figure)
  const SLUICE = [[1, 0.21], [1.05, 0.29], [1.1, 0.371], [1.15, 0.4175], [1.2, 0.4426], [1.25, 0.4612], [1.3, 0.4735], [1.4, 0.4849], [1.5, 0.4939], [1.6, 0.4967], [1.7, 0.4997], [1.8, 0.5]];
  // momentum coefficient, and momentum (pressure + flux) per unit weight at water surface ws
  const momCoef = (p) => p.K > 0 ? p.z.reduce((s, z) => s + (z.A > 0 ? z.K * z.K / z.A : 0), 0) * p.A / (p.K * p.K) : 1;
  const momFlux = (p, Q, U) => p.M + momCoef(p) * Q * Q / (U.g * p.A);
  // area and first moment of the piers below water surface ws
  function pierArea(x, ws, top) {
    const g = ground(x); let A = 0, M = 0;
    for (const p of x.open.piers) { const c = pierCut(g, p, ws, Math.min(ws, top)); A += c.A; M += c.M; }
    return { A, M };
  }
  // Low flow by the momentum method: balances from the section below into the bridge, through it and out to the section
  // above. null where there is no subcritical answer or the water in the bridge reaches the low chord. With less energy
  // above the bridge than in it the weight force is left out, and if that does not help the answer is not used.
  function bridgeMomentum(st, x, Q, k, xk, U, bu, bd, low, weight = st.weight) {
    const cut = (p, x1, q, x2, L) => (st.friction ? (p.A + q.A) / 2 * L * (2 * Q / (p.K + q.K)) ** 2 : 0) - (weight ? (p.A + q.A) / 2 * (minEl(x2) - minEl(x1)) : 0);
    const balance = (xx, f) => {
      let a = critWS(xx, Q, U), b = Math.max(a, k.ws) + 1; const g = (w) => f(w, sectionProps(xx, w, U)); if (g(a) > 0) return null;
      for (let i = 0; i < 20 && g(b) < 0; i++) b += 1; for (let i = 0; i < 40 && b - a > 1e-6; i++) { const m = (a + b) / 2; if (g(m) < 0) a = m; else b = m; }
      return (a + b) / 2;
    };
    const p2 = sectionProps(xk, k.ws, U), F2 = momFlux(p2, Q, U);
    const wd = balance(bd, (w, p) => momFlux(p, Q, U) + pierArea(bd, w, low).M - F2 - cut(p2, xk, p, bd, bd.lenC)); if (wd == null || wd > low) return null;
    const pd = sectionProps(bd, wd, U), Fd = momFlux(pd, Q, U), wu = balance(bu, (w, p) => momFlux(p, Q, U) - Fd - cut(pd, bd, p, bu, bu.lenC)); if (wu == null || wu > low) return null;
    const pu = sectionProps(bu, wu, U), Fu = momFlux(pu, Q, U) + pierArea(bu, wu, low).M;
    const ws = balance(x, (w, p) => momFlux(p, Q, U) - Fu - st.cd / 2 * pierArea(bu, w, low).A / p.A * Q * Q / (U.g * p.A) - cut(pu, bu, p, x, st.deck.dist));
    const loss = ws == null ? 0 : energy(x, ws, Q, U) - energy(bu, wu, Q, U);
    if (loss < 0 && weight) return bridgeMomentum(st, x, Q, k, xk, U, bu, bd, low, false);
    if (loss < (U.sys === 'SI' ? -0.01 : -0.03)) return null; // a smaller deficit is accepted, as HEC-RAS does
    return ws == null ? null : { ws, bu: wu, bd: wd };
  }
  // Low flow by Yarnell's equation; the velocity head is compared with the hydraulic depth
  function bridgeYarnell(st, x, Q, k, xk, U, bd, chord, low) {
    const p = sectionProps(xk, k.ws, U), hv = (Q / p.A) ** 2 / (2 * U.g), a = pierArea(bd, k.ws, chord).A / p.A, K = st.yarnK;
    const ws = k.ws + 2 * K * (K + 10 * hv / (p.A / p.T) - 0.6) * (a + 15 * a ** 4) * hv;
    return ws < critWS(x, Q, U) ? null : { ws, over: energy(x, ws, Q, U) > low }; // over: no valid answer, but it starts pressure flow
  }
  // mean bed elevation of a bridge opening (without the piers)
  function meanBed(b) {
    const g = ground(b), D = b.open.deck, low = (s) => { for (let i = 0; i + 1 < D.length; i++) if (D[i][0] <= s && D[i + 1][0] >= s && D[i + 1][0] > D[i][0]) return D[i][2] + (D[i + 1][2] - D[i][2]) * (s - D[i][0]) / (D[i + 1][0] - D[i][0]); return NaN; };
    const C = [...new Set([...g.sta, ...D.map(p => p[0])])].sort((p, q) => p - q); let T = 0, I = 0;
    for (let i = 0; i + 1 < C.length; i++) for (let j = 0, w = (C[i + 1] - C[i]) / 20; j < 20; j++) { const s = C[i] + (j + 0.5) * w, z = elevAt(g, s); if (low(s) > z) { T += w; I += w * z; } }
    for (const p of b.open.piers) { const w = interp(p.w, elevAt(g, p.sta)); for (let j = 0; j < 20; j++) { const s = p.sta + w * ((j + 0.5) / 20 - 0.5), z = elevAt(g, s); if (low(s) > z) { T -= w / 20; I -= w / 20 * z; } } }
    return T > 0 ? I / T : minEl(b);
  }
  // High flow through a full opening and over the road, both at the same energy elevation above the bridge. The opening acts
  // as an orifice when the water below reaches the low chord, otherwise as a sluice gate.
  function bridgePressure(st, x, Q, k, U, bu, bd) {
    const top = (P) => Math.max(...P.map(p => p[2]).filter(Number.isFinite)), zu = top(st.deck.up), zd = top(st.deck.dn), bed = meanBed(bu), Z = zu - bed;
    const net = (b) => openProps(Object.assign({}, b, { open: { deck: b.open.deck.map(p => [p[0], 1e6, p[2]]), piers: b.open.piers } }), Math.max(zu, zd) + 1, U).A, A = Math.min(net(bu), net(bd));
    const orifice = k.ws >= zd, through = (e) => {
      if (orifice) return e > k.ws ? st.orifC * A * Math.sqrt(2 * U.g * (e - k.ws)) : 0;
      const h = e - bed - Z / 2; return h > 0 ? (st.sluiceC > 0 ? st.sluiceC : interp(SLUICE, (wsOfEnergy(x, e, Q, U).ws - bed) / Z)) * A * Math.sqrt(2 * U.g * h) : 0;
    };
    const L = st.deck.coef > 0 ? crestLine(st.deck.up.filter(p => Number.isFinite(p[1])), x) : [], crest = L.length ? Math.min(...L.map(l => Math.min(l[1], l[3]))) : Infinity;
    const find = (f) => { let a = Math.min(k.ws, bed + Z / 2), b = Math.max(k.eg, zu) + 1; for (let i = 0; i < 60 && f(b) < Q; i++) b += b - a; for (let i = 0; i < 60 && b - a > 1e-6; i++) { const m = (a + b) / 2; if (f(m) < Q) a = m; else b = m; } return (a + b) / 2; };
    let eg = find(through), w = { Q: 0, sub: 0 }; if (!(eg > k.eg)) return null;
    if (eg > crest) { const over = (e) => weirFlow(L, st.deck, e, k.ws, k.hv); eg = find(e => through(e) + (e > crest ? over(e).Q : 0)); w = over(eg); }
    return { eg, Qw: w.Q, sub: w.sub, crest, orifice, A };
  }
  // Step through a bridge. The energy method (section below, the two sections inside, section above) is always computed: it
  // is used where the chosen method has no answer, and its water surface above the low chord starts pressure flow.
  function bridgeStep(st, x, Q, k, xk, U) {
    const { bu, bd } = bridgeSections(st, x, xk), full = (s, w) => { const t = state(s, w.ws, Q, U); t.crit = w.crit; return t; };
    const b = full(bd, stepSection(bd, Q, k, xk, +1, U)), a = full(bu, stepSection(bu, Q, b, bd, +1, U));
    const s = stepSection(Object.assign({}, x, { lenL: st.deck.dist, lenC: st.deck.dist, lenR: st.deck.dist }), Q, a, bu, +1, U);
    const chord = Math.max(...st.deck.up.map(p => p[2]).filter(Number.isFinite)), low = Number.isFinite(st.minPress) ? st.minPress : chord, eE = energy(x, s.ws, Q, U);
    const R = {}, crit = critWS(x, Q, U);
    if (st.useM) R.momentum = bridgeMomentum(st, x, Q, k, xk, U, bu, bd, chord);
    if (st.useY) R.yarnell = bridgeYarnell(st, x, Q, k, xk, U, bd, chord, low);
    const high = st.answer ? (R[st.answer] || s).ws : Math.max(...[st.useE ? s.ws : -Infinity, ...['momentum', 'yarnell'].map(m => R[m] ? R[m].ws : -Infinity)]); // of the answer, or of the methods chosen
    const info = { kind: 'bridge', Q, Qw: 0, sub: 0, eg: eE, low, method: 'energy', bu: a.ws, bd: b.ws, egs: { energy: eE } };
    if (st.pressure && (Number.isFinite(high) ? high : s.ws) > low) {
      const p = bridgePressure(st, x, Q, k, U, bu, bd);
      if (p) {
        info.egs.pressure = p.eg; info.crest = p.crest; info.sub = p.sub;
        if (!(p.sub > st.deck.maxSub)) { Object.assign(info, { eg: p.eg, Qw: p.Qw, method: p.Qw > 0 ? 'pressureWeir' : 'pressure', orifice: p.orifice }); return Object.assign(wsOfEnergy(x, p.eg, Q, U), { notes: [], info }); }
      }
    } else {
      let best = st.useE ? 'energy' : null;
      for (const m of ['momentum', 'yarnell']) { if (!R[m] || R[m].over) { delete R[m]; continue; } const e = info.egs[m] = energy(x, R[m].ws, Q, U); if (e < k.eg) continue; if (!best || e > info.egs[best]) best = m; }
      if (st.answer) best = R[st.answer] ? st.answer : 'energy';
      if (best && best !== 'energy') { Object.assign(info, { method: best, eg: info.egs[best] }, R[best].bu != null ? { bu: R[best].bu, bd: R[best].bd } : {}); return { ws: R[best].ws, crit, defaulted: false, notes: [], info }; }
    }
    return Object.assign(s, { info });
  }

  // ---------- lateral structures ----------
  // Flow over a lateral weir between each pair of sections of its reach (index of the upper one), out of the energy line
  // (or the water surface) drawn straight between the sections: Q = ∫ C·h^1.5 dx
  function lateralFlows(st, r, res) {
    const len = (x) => st.pos === 0 ? x.lenL : st.pos === 3 ? x.lenR : x.lenC, out = new Array(r.xs.length).fill(0), i0 = r.xs.findIndex((x, i) => x.rsN > st.rsN && (i + 1 >= r.xs.length || r.xs[i + 1].rsN <= st.rsN));
    const head = (i) => st.useWS ? res[i].ws : res[i].eg; let x1 = st.se[0][0] - st.dist; // station of a section on the crest line
    for (let i = Math.max(0, i0); i + 1 < r.xs.length; i++) {
      const L = len(r.xs[i]), x0 = x1; x1 += L;
      for (let j = 0; j + 1 < st.se.length; j++) {
        const [p, zp] = st.se[j], [q, zq] = st.se[j + 1], lo = Math.max(p, x0), hi = Math.min(q, x1); if (!(hi > lo) || !(L > 0)) continue;
        const h = (s) => head(i) + (head(i + 1) - head(i)) * (s - x0) / L - (zp + (zq - zp) * (s - p) / (q - p)), ha = h(lo), hb = h(hi); if (ha <= 0 && hb <= 0) continue;
        const w = ha < 0 || hb < 0 ? (hi - lo) * Math.max(ha, hb) / (Math.abs(ha) + Math.abs(hb)) : hi - lo, A = Math.max(0, ha), B = Math.max(0, hb);
        out[i] += st.coef * w * (Math.abs(A - B) < 1e-6 * (A + B) ? ((A + B) / 2) ** 1.5 : 0.4 * (B ** 2.5 - A ** 2.5) / (B - A));
      }
    }
    return out;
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

  // the structure between sections i and i + 1
  const structAt = (r, i) => (r.structs || []).find(s => s.ok && s.rsN < r.xs[i].rsN && i + 1 < r.xs.length && s.rsN > r.xs[i + 1].rsN);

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
    // structures that cannot be computed as they are: skipped, with the reason
    const skip = G.skipped.map(s => s.type);
    for (const r of reaches) for (const s of r.structs || []) {
      const no = s.no.slice(); // reasons of this run; s.no holds those of the file
      if (s.type === 5 ? !(s.se.length > 1 && s.coef > 0) : s.type === 3 ? !(s.deck && s.deck.up.length > 1 && s.deck.dn.length > 1 && s.deck.width > 0) : !s.groups.length) no.push('data');
      if (s.type === 2) { const c = s.groups.find(c => !culvertOK(c)); if (c) no.push(`culvert shape ${c.shape}, chart ${c.chart}, scale ${c.scale}`); for (const c of s.groups) if (!Number.isFinite(c.kx)) c.kx = 1; }
      const i = r.xs.findIndex((x, i) => x.rsN > s.rsN && i + 1 < r.xs.length && r.xs[i + 1].rsN < s.rsN);
      if (i < 0) no.push('not between two sections');
      else if (r.structs.some(o => o !== s && o.ok && r.structs.indexOf(o) < r.structs.indexOf(s) && o.rsN < r.xs[i].rsN && o.rsN > r.xs[i + 1].rsN)) no.push('second structure between two sections');
      s.ok = !no.length;
      if (!s.ok) skip.push(`${XS_TYPES[s.type]} RS ${s.rs}: ${no.join(', ')}`);
    }
    // lateral structures take water out only where the plan optimizes their flow; HEC-RAS leaves the profile as it is otherwise
    const lats = [], idle = [];
    for (const r of reaches) for (const s of r.lats || []) {
      if (!(opt.optLat || []).includes(`${r.river}|${r.reach}|${s.rs}`)) { idle.push(s.rs); continue; }
      const no = s.no.slice();
      if (!(s.se.length > 1 && s.coef > 0)) no.push('data');
      if (regime !== 'sub') no.push('only in subcritical flow');
      if (no.length) skip.push(`${XS_TYPES[6]} RS ${s.rs}: ${no.join(', ')}`); else lats.push({ s, r, k: key(r.river, r.reach) });
    }
    const fast = regime === 'sub' ? [] : reaches.flatMap(r => (r.structs || []).filter(s => s.ok && s.type === 3).map(s => s.rs));
    if (fast.length) warnings.push({ code: 'bridgeSuper', rs: fast.join(', ') }); // supercritical flow through bridges is not computed
    if (idle.length) warnings.push({ code: 'latIdle', n: idle.length, rs: idle.join(', ') });
    if (skip.length) warnings.push({ code: 'skipped', n: skip.length, kinds: [...new Set(skip)].join('; ') });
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
          const w = structAt(r, i), s = w ? (w.type === 2 ? culvertStep : w.type === 3 ? bridgeStep : inlineStep)(w, r.xs[i], Qs[i], res[i + 1], r.xs[i + 1], U) : stepSection(r.xs[i], Qs[i], res[i + 1], r.xs[i + 1], +1, U);
          if (w) s.notes.push({ code: 'struct', rs: w.rs, info: s.info });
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
      // Flow over the lateral weirs: computed from the profile and taken out of the sections below, until both agree.
      // g: flow over each weir up to every section of its reach; the step is shortened while the answer swings
      const g = lats.map(l => new Array(l.r.xs.length).fill(0));
      const balanceLats = () => {
        let step = 0.5, was = Infinity, err = Infinity;
        for (let it = 0; it < 200 && lats.length; it++) {
          for (const r of reaches) runSub(key(r.river, r.reach));
          const want = lats.map(l => { let s = 0; const q = lateralFlows(l.s, l.r, sub.get(l.k)); return q.map((_, i) => i ? s += q[i - 1] : 0); });
          const size = Math.max(...lats.map(l => flows.get(l.k)[0]));
          want.forEach((w, j) => { const Q = flows.get(lats[j].k); w.forEach((v, i) => w[i] = Math.min(v, g[j][i] + Q[i] - 1e-3 * Q[0])); }); // some flow stays in the reach
          err = Math.max(...want.map((w, j) => Math.max(...w.map((v, i) => Math.abs(v - g[j][i]))))) / size;
          if (err < 1e-5) break;
          if (err > 0.9 * was) step = Math.max(0.02, step * 0.7); was = err;
          lats.forEach((l, j) => {
            const Q = flows.get(l.k), d = want[j].map((v, i) => step * (v - g[j][i]));
            flows.set(l.k, Q.map((q, i) => q - d[i])); d.forEach((v, i) => g[j][i] += v);
            const dn = dnOf.get(l.k); if (dn && dn.list.length === 1) shift(dn.list[0], -d[d.length - 1]);
          });
          sub = new Map();
        }
        if (lats.length && err > 1e-3) warnings.push({ code: 'latOpt', prof: F.profiles[p] });
      };
      for (let sweep = 0; sweep < (optJ.length > 1 || optJ.length && lats.length ? 10 : 1); sweep++) {
        let moved = 0;
        balanceLats();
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
      lats.forEach((l, j) => { const i = Math.max(0, l.r.xs.findIndex((x, i) => x.rsN > l.s.rsN && (i + 1 >= l.r.xs.length || l.r.xs[i + 1].rsN <= l.s.rsN))); sub.get(l.k)[i].notes.push({ code: 'struct', rs: l.s.rs, info: { kind: 'lateral', Q: g[j][g[j].length - 1], crest: Math.min(...l.s.se.map(q => q[1])) } }); });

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
            // below a structure the supercritical profile starts again from critical depth, as in HEC-RAS
            const cs = structAt(r, i - 1) ? critWS(r.xs[i], Qs[i], U) : null;
            const s = cs != null ? { ws: cs, crit: cs, defaulted: true, notes: [] } : stepSection(r.xs[i], Qs[i], res[i - 1], r.xs[i - 1], -1, U);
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

  // ---------- reading the results ----------
  // parts of a section under water, as [left, right] stations; land behind a levee that is not overtopped stays dry
  function wetParts(x, ws) {
    const { sta: S, elev: Z } = ground(x), lv = x.levee || {}, lo = lv.l && ws <= lv.l.el ? lv.l.sta : -Infinity, hi = lv.r && ws <= lv.r.el ? lv.r.sta : Infinity, out = [];
    for (let i = 0; i + 1 < S.length; i++) {
      const d0 = ws - Z[i], d1 = ws - Z[i + 1]; if (d0 <= 0 && d1 <= 0) { continue; }
      const at = S[i] + (S[i + 1] - S[i]) * d0 / ((d0 - d1) || 1), a = Math.max(lo, d0 > 0 ? S[i] : at), b = Math.min(hi, d1 > 0 ? S[i + 1] : at); if (!(b >= a)) continue;
      const l = out[out.length - 1]; if (l && a - l[1] <= 1e-9) l[1] = Math.max(l[1], b); else if (b > a) out.push([a, b]);
    }
    return out;
  }
  // The checks HEC-RAS reports for a section, besides those the computation itself notes: divided flow; towards the next
  // section downstream a conveyance ratio outside 0.7–1.4, a velocity head that changes by more than 0.5 ft (0.15 m) and an
  // energy loss above 1.0 ft (0.3 m). Not between sections with a structure between them. → codes with the value
  function sectionChecks(out, reach, i, p, hasStruct) {
    const a = reach.res[i].p[p], n = reach.res[i + 1], m = out.units === 'SI' ? 1 : 1 / 0.3048, L = [];
    const parts = wetParts(reach.res[i].x, a.ws).length; if (parts > 1) L.push({ code: 'divided', v: parts });
    if (n && !hasStruct) {
      const b = n.p[p], k = a.K / b.K; if (k < 0.7 || k > 1.4) L.push({ code: 'kRatio', v: k });
      if (Math.abs(a.hv - b.hv) > 0.15 * m) L.push({ code: 'dHv', v: Math.abs(a.hv - b.hv) });
      if (a.eg - b.eg > 0.3 * m) L.push({ code: 'eLoss', v: a.eg - b.eg });
    }
    return L;
  }

  root.MiniRAS = { wetParts, sectionChecks, structAt, ground, bridgeSections, geomEdited, f8, setDateProfile, rasLabel, readPrj, readPlan, readGeom, writeGeom, readFlow, writeFlow, readUnsteady, compute, sectionProps, critWS, critAll, normalWS, minEl, extOf, rsNum, key, xsEdited, snapXS };
})(typeof window !== 'undefined' ? window : globalThis);
