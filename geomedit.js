/* Editing of cross sections: ground points, deleting a section, and new sections interpolated between two others.
   Works on the geometry object of MiniRAS.readGeom; MiniRAS.writeGeom writes the result. Every function either makes
   the whole change or throws an Error with a code the page can translate: the geometry is never left half changed. */
(function (root) {
  'use strict';
  const R = root.MiniRAS;
  const fail = (code, data) => { const e = new Error(code); e.code = code; e.data = data; throw e; };
  // a value as the 8-column field of the file keeps it, so that stations match after writing and reading
  const q8 = (v) => parseFloat(R.f8(+(+v).toFixed(3)));
  const lerp = (a, b, f) => a + (b - a) * f;

  // ---------- ground points ----------
  function setPoints(x, pts) {
    const P = pts.map(([s, z]) => [q8(s), q8(z)]);
    if (P.length < 3) fail('fewPoints');
    if (P.length > 500) fail('manyPoints');
    if (P.some(p => !Number.isFinite(p[0]) || !Number.isFinite(p[1]))) fail('badPoint');
    for (let i = 1; i < P.length; i++) if (P[i][0] < P[i - 1][0]) fail('order', P[i][0]);
    if (!(P[P.length - 1][0] > P[0][0])) fail('order', P[0][0]);
    for (const b of [x.bankL, x.bankR]) if (!P.some(p => p[0] === b)) fail('bankPoint', b);
    x.sta = P.map(p => p[0]); x.elev = P.map(p => p[1]);
    // Manning's n starts at the first point
    const m = x.mann.filter(([s]) => s > x.sta[0] && s < x.sta[x.sta.length - 1]), first = x.mann.filter(([s]) => s <= x.sta[0]).pop() || x.mann[0];
    x.mann = [[x.sta[0], first[1]], ...m.filter(([s]) => s !== x.sta[0])];
  }
  // point i moves to (s, z), between its neighbours; a bank station, a change of n or the end of the section moves with it
  function movePoint(x, i, s, z) {
    const lo = i > 0 ? x.sta[i - 1] : -Infinity, hi = i + 1 < x.sta.length ? x.sta[i + 1] : Infinity, old = x.sta[i], v = q8(Math.min(hi, Math.max(lo, s)));
    const alone = !x.sta.some((q, j) => j !== i && q === old), to = (b) => alone && b === old ? v : b;
    const y = { bankL: to(x.bankL), bankR: to(x.bankR), mann: x.mann.map(([a, n]) => [to(a), n]) };
    if (!(y.bankL < y.bankR)) fail('banks');
    for (let j = 1; j < y.mann.length; j++) if (!(y.mann[j][0] > y.mann[j - 1][0])) fail('order', v);
    const t = Object.assign({}, x, y); setPoints(t, x.sta.map((q, j) => j === i ? [v, z] : [q, x.elev[j]]));
    Object.assign(x, { sta: t.sta, elev: t.elev, mann: t.mann, bankL: y.bankL, bankR: y.bankR });
  }
  function addPoint(x, s, z) {
    if (s < x.sta[0] || s > x.sta[x.sta.length - 1]) fail('outside');
    let i = x.sta.findIndex(q => q > s); if (i < 0) i = x.sta.length;
    const P = x.sta.map((q, j) => [q, x.elev[j]]); P.splice(i, 0, [s, z]); setPoints(x, P); return i;
  }
  function removePoint(x, i) { setPoints(x, x.sta.map((q, j) => [q, x.elev[j]]).filter((_, j) => j !== i)); }

  // ---------- whole sections ----------
  const gapStruct = (r, i) => (r.structs || []).find(s => i + 1 < r.xs.length && s.rsN < r.xs[i].rsN && s.rsN > r.xs[i + 1].rsN);
  // Delete section i of reach r: the section above reaches down to the next one. Flows given at it move to the next section.
  function removeXS(G, F, r, i) {
    const x = r.xs[i], up = r.xs[i - 1], dn = r.xs[i + 1];
    if (r.xs.length <= 2) fail('lastTwo');
    if (gapStruct(r, i) || (i > 0 && gapStruct(r, i - 1))) fail('struct', (gapStruct(r, i) || gapStruct(r, i - 1)).rs);
    if ((r.lats || []).some(s => s.rsN < x.rsN && (!dn || s.rsN > dn.rsN))) fail('struct', r.lats[0].rs);
    const at = F ? F.changes.filter(c => c.river === r.river && c.reach === r.reach && c.rsN === x.rsN) : [];
    if (up) for (const k of ['lenL', 'lenC', 'lenR']) up[k] = dn ? +(up[k] + x[k]).toFixed(3) : x[k];
    r.xs.splice(i, 1);
    if (!x.added) G.removed.push([x.ref.type, x.ref.end]);
    for (const c of at) {
      if (dn && !F.changes.some(o => o !== c && o.river === c.river && o.reach === c.reach && o.rsN === dn.rsN)) { c.rs = dn.rs; c.rsN = dn.rsN; }
      else F.changes.splice(F.changes.indexOf(c), 1);
    }
  }

  // A section in four parts: left overbank, channel down to its lowest point, channel up from it, right overbank.
  // A place in it is the part and the fraction across that part; places of two sections with the same value are joined.
  function parts(x) {
    const P = x.sta.map((s, i) => [s, x.elev[i]]);
    const on = (s, last) => { // index of the point at s, added if there is none
      let i = last ? P.map(p => p[0]).lastIndexOf(s) : P.findIndex(p => p[0] === s); if (i >= 0) return i;
      i = P.findIndex(p => p[0] > s); if (i <= 0) return i < 0 ? P.length - 1 : 0;
      const [a, b] = [P[i - 1], P[i]]; P.splice(i, 0, [s, lerp(a[1], b[1], (s - a[0]) / (b[0] - a[0]))]); return i;
    };
    const l = on(x.bankL, true), r = Math.max(l + 1, on(x.bankR, false)); let m = l;
    for (let i = l; i <= r; i++) if (P[i][1] < P[m][1]) m = i;
    return [P.slice(0, l + 1), P.slice(l, m + 1), P.slice(m, r + 1), P.slice(r)];
  }
  const wid = (p) => p[p.length - 1][0] - p[0][0], frac = (p, s) => wid(p) > 0 ? (s - p[0][0]) / wid(p) : 0;
  // elevations at fraction t of a part, coming from the left and from the right (they differ at a vertical wall)
  function elevs(p, t) {
    if (!(wid(p) > 0)) return t <= 0 && p.length > 1 ? [p[0][1], p[0][1]] : [p[p.length - 1][1], p[p.length - 1][1]];
    const s = p[0][0] + t * wid(p), eps = 1e-9 * wid(p), here = p.filter(q => Math.abs(q[0] - s) <= eps);
    if (here.length) return [here[0][1], here[here.length - 1][1]];
    const i = p.findIndex(q => q[0] > s), z = lerp(p[i - 1][1], p[i][1], (s - p[i - 1][0]) / (p[i][0] - p[i - 1][0])); return [z, z];
  }
  const nAt = (x, s) => { let n = x.mann[0][1]; for (const [a, v] of x.mann) if (a <= s + 1e-9) n = v; return n; };
  const cutAt = (c, f) => { const d = [0]; for (let i = 1; i < c.length; i++) d.push(d[i - 1] + Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1])); const s = f * d[d.length - 1]; let i = 1; while (i < c.length - 1 && d[i] < s) i++; const t = (s - d[i - 1]) / ((d[i] - d[i - 1]) || 1); return [lerp(c[i - 1][0], c[i][0], t), lerp(c[i - 1][1], c[i][1], t)]; };

  // Section at fraction f of the way from a (upstream) to b. Points are joined part by part, in proportion to the widths,
  // like the default chords of HEC-RAS's XS interpolation (bank to bank, lowest point to lowest point). Returns the section
  // and what could not be interpolated because the two sections differ in it.
  function between(a, b, f) {
    const pa = parts(a), pb = parts(b), P = [], start = [], width = [], lost = []; let s0 = lerp(a.sta[0], b.sta[0], f);
    for (let k = 0; k < 4; k++) {
      const w = lerp(wid(pa[k]), wid(pb[k]), f), ts = [...new Set([0, 1, ...pa[k].map(p => frac(pa[k], p[0])), ...pb[k].map(p => frac(pb[k], p[0]))].map(t => +t.toFixed(9)))].sort((p, q) => p - q);
      start.push(s0); width.push(w);
      for (const t of ts) { const ea = elevs(pa[k], t), eb = elevs(pb[k], t), s = s0 + t * w; for (const j of [0, 1]) { if ((t === 0 && j === 0 && k > 0) || (t === 1 && j === 1 && k < 3)) continue; P.push([q8(s), q8(lerp(ea[j], eb[j], f))]); } }
      s0 += w;
    }
    const bankL = q8(start[1]), bankR = q8(start[3]);
    // the same point twice is left out; with too many points, those that change the ground least
    let L = P.filter((p, i) => !i || p[0] !== P[i - 1][0] || p[1] !== P[i - 1][1]);
    const area = (i) => Math.abs((L[i][0] - L[i - 1][0]) * (L[i + 1][1] - L[i - 1][1]) - (L[i + 1][0] - L[i - 1][0]) * (L[i][1] - L[i - 1][1]));
    while (L.length > 450) { let m = -1, v = Infinity; for (let i = 1; i + 1 < L.length; i++) if (L[i][0] !== bankL && L[i][0] !== bankR && area(i) < v) { v = area(i); m = i; } L.splice(m, 1); }
    // places: part + fraction, as one number from 0 to 4
    const place = (p, s) => { for (let k = 0; k < 4; k++) if (s <= p[k][p[k].length - 1][0] || k === 3) return k + Math.max(0, Math.min(1, frac(p[k], s))); };
    const back = (u) => { const k = Math.min(3, Math.floor(u)); return q8(start[k] + (u - k) * width[k]); }, joint = (sa, sb) => back(lerp(place(pa, sa), place(pb, sb), f));
    const real = (p, u) => { const k = Math.min(3, Math.floor(u + 1e-9)); return p[k][0][0] + (u - k) * wid(p[k]); };
    const us = [...new Set([0, ...a.mann.map(m => place(pa, m[0])), ...b.mann.map(m => place(pb, m[0]))].map(u => +u.toFixed(9)))].sort((p, q) => p - q), mann = [];
    for (const u of us) { const s = back(u), n = +lerp(nAt(a, real(pa, u)), nAt(b, real(pb, u)), f).toFixed(4), l = mann[mann.length - 1]; if (l && l[0] === s) l[1] = n; else if (!l || l[1] !== n) mann.push([s, n]); }
    mann[0][0] = L[0][0];
    const list = (k, extra) => { if (a[k].length !== b[k].length) { lost.push(k); return []; } return a[k].map((p, i) => Object.assign({ a: joint(p.a, b[k][i].a), b: joint(p.b, b[k][i].b), el: q8(lerp(p.el, b[k][i].el, f)) }, extra(p, b[k][i]))).filter(p => p.b > p.a); };
    const ineff = list('ineff', (p, q) => ({ perm: p.perm && q.perm })), block = list('block', () => ({}));
    const la = a.levee || { l: null, r: null }, lb = b.levee || { l: null, r: null }, side = (p, q) => { if (!p !== !q) lost.push('levee'); return p && q ? { sta: joint(p.sta, q.sta), el: q8(lerp(p.el, q.el, f)) } : null; };
    const l = side(la.l, lb.l), r = side(la.r, lb.r);
    const cut = a.cut.length > 1 && b.cut.length > 1 ? [0, 1].map(t => { const p = cutAt(a.cut, t), q = cutAt(b.cut, t); return [+lerp(p[0], q[0], f).toFixed(3), +lerp(p[1], q[1], f).toFixed(3)]; }) : [];
    return { x: { sta: L.map(p => p[0]), elev: L.map(p => p[1]), mann, bankL, bankR, exp: a.exp, cnt: a.cnt, cut, desc: '', ineff, block, levee: l || r ? { l, r } : null }, lost: [...new Set(lost)] };
  }
  // river station for a new section at fraction f between two others: as few decimals as keep it between them, at most 8 characters with the *
  function rsBetween(a, b, f) {
    const v = lerp(a.rsN, b.rsN, f);
    for (let d = 0; d <= 5; d++) { const s = v.toFixed(d), n = +s; if (n < a.rsN && n > b.rsN && Math.abs(n - v) < 0.2 * (a.rsN - b.rsN) && s.length < 8) return s + '*'; }
    return fail('rs', v);
  }
  // Put n evenly spaced sections between section i of reach r and the next one
  function insertXS(r, i, n = 1) {
    const a = r.xs[i], b = r.xs[i + 1]; if (!b) fail('noNext');
    const st = gapStruct(r, i); if (st) fail('struct', st.rs);
    if (!(a.lenC > 0)) fail('noLength');
    const made = [], lost = new Set(), len = [a.lenL, a.lenC, a.lenR].map(v => +(v / (n + 1)).toFixed(3));
    let up = a;
    for (let j = 1; j <= n; j++) {
      const f = j / (n + 1), m = between(a, b, f), rs = rsBetween(up, b, 1 / (n + 2 - j)); m.lost.forEach(k => lost.add(k));
      const x = Object.assign(m.x, { rs, rsN: R.rsNum(rs), lenL: len[0], lenC: len[1], lenR: len[2], added: true, ref: {} }); x.orig = R.snapXS(x); made.push(x); up = x;
    }
    // the rounding of the lengths stays in the last one, so that the reach keeps its length
    const all = ['lenL', 'lenC', 'lenR'].map(k => a[k]); ['lenL', 'lenC', 'lenR'].forEach((k, q) => { a[k] = len[q]; made[n - 1][k] = +(all[q] - n * len[q]).toFixed(3); });
    made[n - 1].orig = R.snapXS(made[n - 1]);
    r.xs.splice(i + 1, 0, ...made);
    return { made, lost: [...lost] };
  }
  // sections wherever two neighbours of a reach are more than dist apart along the channel; gaps with structures are left alone
  function fillReach(r, dist) {
    if (!(dist > 0)) fail('badDist');
    let total = 0; for (let i = 0; i + 1 < r.xs.length; i++) if (!gapStruct(r, i)) total += Math.ceil(r.xs[i].lenC / dist - 1e-9) - 1;
    if (total > 2000) fail('tooMany', total);
    let n = 0, skipped = 0; const lost = new Set();
    for (let i = r.xs.length - 2; i >= 0; i--) {
      const k = Math.ceil(r.xs[i].lenC / dist - 1e-9) - 1; if (k < 1) continue;
      if (gapStruct(r, i)) { skipped++; continue; }
      const m = insertXS(r, i, k); n += k; m.lost.forEach(v => lost.add(v));
    }
    return { n, skipped, lost: [...lost] };
  }

  R.edit = { setPoints, movePoint, addPoint, removePoint, removeXS, insertXS, fillReach, between, gapStruct, cutAt };
})(typeof window !== 'undefined' ? window : globalThis);
