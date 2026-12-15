/* Results computed by HEC-RAS, to lay over the results of this page: the profile table as text (copied or exported from
   HEC-RAS, or written by tools/hecras/run-hecras.ps1) and the steady results of a .p##.hdf file (needs hdf5.js).
   Rows: { river, reach, rs, profile, Q, minEl, ws, crit, eg, sf, vch, A, T, fr, qL, qC, qR }, NaN where HEC-RAS has no value. */
(function (root) {
  'use strict';
  const COLS = [
    [/^river$/, 'river'], [/^reach$/, 'reach'], [/^riversta(tion)?$|^rs$/, 'rs'], [/^profile$|^prof$/, 'profile'],
    [/^qtotal$/, 'Q'], [/^minchel$/, 'minEl'], [/^wselev$/, 'ws'], [/^critws$/, 'crit'], [/^egelev$/, 'eg'],
    [/^egslope$/, 'sf'], [/^velchnl$/, 'vch'], [/^flowarea$/, 'A'], [/^topwidth$/, 'T'], [/^froudechl$/, 'fr'],
    [/^qleft$/, 'qL'], [/^qchannel$/, 'qC'], [/^qright$/, 'qR'],
  ];
  const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, ''), low = (s) => String(s == null ? '' : s).trim().toLowerCase();

  // profile table: tab, semicolon, comma or column separated; title and units rows are skipped
  function parseTable(text) {
    const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim());
    // the separator is sniffed on the header line, since a title line may come first
    const hi = lines.findIndex(l => /(^|[\t;,"])\s*w\.?s\.? ?elev|\s{2}w\.?s\.? ?elev/i.test(l));
    if (hi < 0) throw new Error('no "W.S. Elev" column header');
    const sep = ['\t', ';', ','].find(c => lines[hi].includes(c)) || /\s{2,}/;
    const split = (l) => l.split(sep).map(s => s.trim().replace(/^"|"$/g, ''));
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

  // steady results of a plan's HDF file → { rows, plan: 'p01' or null, units, version, title }
  async function fromHdf(buf) {
    const H = await root.MiniHDF.open(buf), base = 'Results/Steady/Output/', X = base + 'Output Blocks/Base Output/Steady Profiles/Cross Sections/';
    if (!H.has(X + 'Water Surface')) { const e = new Error(H.has('Results/Unsteady') ? 'unsteady results' : 'no steady results'); e.code = H.has('Results/Unsteady') ? 'hdfUnsteady' : 'hdfNoSteady'; throw e; }
    const at = (await H.read(base + 'Geometry Info/Cross Section Attributes')).data, prof = (await H.read(base + 'Output Blocks/Base Output/Steady Profiles/Profile Names')).data, n = at.length;
    const get = async (p) => { if (!H.has(X + p)) return () => NaN; const d = (await H.read(X + p)).data; return (i) => Number.isFinite(d[i]) && Math.abs(d[i]) < 1e30 ? d[i] : NaN; }, V = 'Additional Variables/';
    const f = { Q: await get('Flow'), ws: await get('Water Surface'), eg: await get('Energy Grade'), crit: await get(V + 'Critical Water Surface'), sf: await get(V + 'EG Slope'), vch: await get(V + 'Velocity Channel'),
      A: await get(V + 'Area Flow Total'), T: await get(V + 'Top Width Total including Ineffective'), qL: await get(V + 'Flow Left OB'), qC: await get(V + 'Flow Channel'), qR: await get(V + 'Flow Right OB'), dep: await get(V + 'Maximum Depth Total') };
    const rows = [];
    prof.forEach((profile, p) => at.forEach((a, j) => {
      const i = p * n + j, r = { river: a.River, reach: a.Reach, rs: a.Station != null ? a.Station : a.RS, profile, minEl: NaN, fr: NaN };
      for (const k of Object.keys(f)) if (k !== 'dep') r[k] = f[k](i);
      if (Number.isFinite(r.ws)) { r.minEl = r.ws - f.dep(i); rows.push(r); }
    }));
    const info = H.attrs('Plan Data/Plan Information'), top = H.attrs('/'), m = /\.(p\d\d)$/i.exec(info['Plan Filename'] || '');
    return { rows, plan: m ? m[1].toLowerCase() : null, title: info['Plan Title'] || '', units: /SI/i.test(top['Units System'] || '') ? 'SI' : 'EN', version: top['File Version'] || '' };
  }

  // Match HEC-RAS rows with the results of compute(): profiles by name, or by order when no name agrees and there are as
  // many. → { get(reachKey, sectionIndex, profileIndex) → row or null, n: matched, total, byOrder, missing: profiles without a match }
  function match(rows, out) {
    const ref = [...new Set(rows.map(r => r.profile))], mine = out.profiles, names = mine.map(low); let to = ref.map(p => names.indexOf(low(p))), byOrder = false;
    if (!to.some(i => i >= 0) && ref.length === mine.length) { to = ref.map((_, i) => i); byOrder = true; }
    const num = (s) => { const v = parseFloat(String(s).replace('*', '')); return Number.isFinite(v) ? +v.toFixed(4) : low(s); };
    const useR = rows.some(r => r.river), useC = rows.some(r => r.reach), k = (river, reach, rs, p) => [useR ? low(river) : '', useC ? low(reach) : '', num(rs), p].join('|');
    const idx = new Map(); for (const r of rows) { const p = to[ref.indexOf(r.profile)]; if (p >= 0) idx.set(k(r.river, r.reach, r.rs, p), r); }
    const hit = new Map(); let n = 0;
    for (const o of out.reaches) o.res.forEach((s, i) => s.p.forEach((_, p) => { const r = idx.get(k(o.river, o.reach, s.rs, p)); if (r) { hit.set(`${o.key}|${i}|${p}`, r); n++; } }));
    return { get: (key, i, p) => hit.get(`${key}|${i}|${p}`) || null, n, total: rows.length, byOrder, missing: ref.filter((_, i) => to[i] < 0) };
  }

  root.RasResults = { parseTable, fromHdf, match };
})(typeof window !== 'undefined' ? window : globalThis);
