// Write the test projects of phase 2 (blocked obstructions, levees, multiple critical depths, flow splits) and phase 3
// (inline weirs, culverts) as HEC-RAS text files into tools/hecras/ref/<id>/. Their pNN.csv are HEC-RAS 7.0.2 results:
//
//   node tools/hecras/make-models.js
//   powershell -ExecutionPolicy Bypass -File tools\hecras\run-hecras.ps1 tools\hecras\ref\<id> -Out tools\hecras\ref\<id>
'use strict';
const fs = require('fs');
const path = require('path');

const f8 = (v) => String(+(+v).toFixed(4)).padStart(8);
const rows = (vals) => { const L = []; for (let i = 0; i < vals.length; i += 10) L.push(vals.slice(i, i + 10).map(f8).join('')); return L; };
const rows9 = (vals) => { const L = []; for (let i = 0; i < vals.length; i += 9) L.push(vals.slice(i, i + 9).map(f8).join('')); return L; };
const rr = (river, reach) => `${river.padEnd(16)},${reach.padEnd(16)}`;

// s: { rs, len (or lens: [left, channel, right]), pts, mann, bank, block: [mode, [a, b, el]...], levee: { l: [sta, el], r: [sta, el] }, ineff: [[a, b, el]...] }
function section(s) {
  const L = [`Type RM Length L Ch R = 1 ,${String(s.rs).padEnd(8)},${s.lens || [s.len, s.len, s.len]}`, 'Node Last Edited Time=Dec/15/2026 09:00:00',
    `#Sta/Elev= ${s.pts.length} `, ...rows(s.pts.flat()), `#Mann= ${s.mann.length} , 0 , 0 `, ...rows9(s.mann.flatMap(([a, n]) => [a, n, 0]))];
  if (s.ineff) L.push(`#XS Ineff= ${s.ineff.length} ,-1 `, ...rows9(s.ineff.flat()), 'Permanent Ineff=', s.ineff.map(() => '       F').join(''));
  if (s.block) L.push(`#Block Obstruct= ${s.block.length - 1} ,${s.block[0]} `, ...rows9(s.block.slice(1).flat()));
  L.push(`Bank Sta=${s.bank[0]},${s.bank[1]}`);
  if (s.levee) { const { l, r } = s.levee; L.push(`Levee=${l ? `-1,${l[0]},${l[1]}` : '0,,'},${r ? `-1,${r[0]},${r[1]}` : '0,,'},,`); }
  L.push('XS Rating Curve= 0 ,0', `XS HTab Starting El and Incr=${(Math.min(...s.pts.map(p => p[1])) + 0.3).toFixed(2)},0.3, 100 `, 'XS HTab Horizontal Distribution= 0 , 0 , 0 ', 'Exp/Cntr=0.3,0.1', '');
  return L;
}
const reach = (river, rch, xy, secs) => [`River Reach=${rr(river, rch)}`, `Reach XY= ${xy.length} `,
  ...xy.reduce((L, p, i) => { const t = p.map(v => String(v).padStart(16)).join(''); if (i % 2) L[L.length - 1] += t; else L.push(t); return L; }, []),
  `Rch Text X Y=${xy[0].join(',')}`, 'Reverse River Text= 0 ', '', ...secs.flatMap(s => s.lines || section(s))];
const geom = (title, body) => [`Geom Title=${title}`, 'Program Version=7.02', 'Viewing Rectangle= 0 , 1 , 1 , 0 ', '', ...body].join('\r\n') + '\r\n';
const plan = (title, short, g, f, o = {}) => [`Plan Title=${title}`, 'Program Version=7.02', `Short Identifier=${short}`, 'Simulation Date=,,,', `Geom File=${g}`, `Flow File=${f}`,
  o.regime || 'Subcritical Flow', 'K Sum by GR= 0 ', 'Std Step Tol= 0.003 ', 'Critical Tol= 0.003 ', 'Num of Std Step Trials= 20 ', 'Max Error Tol= 0.1 ', 'Flow Tol Ratio= 0.001 ',
  'Split Flow NTrial= 30 ', 'Split Flow Tol= 0.006 ', 'Split Flow Ratio= 0.02 ', 'Log Output Level= 0 ', 'Friction Slope Method= 1 ',
  'Calc Critical at every XS', o.secant ? 'Secant Critical Depth' : 'Parabolic Critical Depth',
  ...(o.optJunc ? [`Optimized Junction=${o.optJunc.padEnd(16)}`] : []), ...(o.optLat || []).map(([a, b, rs]) => `Optimized Weir=${rr(a, b)},${String(rs).padEnd(8)}`), 'Global Log Level= 0 ', 'Run HTab= 1 ', 'Run UNet= 0 ', 'Run Sediment= 0 ', 'Run PostProcess= 0 ', 'Run WQNet= 0 '].join('\r\n') + '\r\n';
const prj = (title, gs, fs_, ps) => [`Proj Title=${title}`, `Current Plan=${ps[0]}`, 'Default Exp/Contr=0.3,0.1', 'SI Units', ...gs.map(g => `Geom File=${g}`), ...fs_.map(f => `Flow File=${f}`), ...ps.map(p => `Plan File=${p}`),
  'Y Axis Title=Elevation', 'X Axis Title(PF)=Main Channel Distance', 'X Axis Title(XS)=Station', 'BEGIN DESCRIPTION:', 'END DESCRIPTION:', 'DSS Start Date=', 'DSS Start Time=', 'DSS End Date=', 'DSS End Time='].join('\r\n') + '\r\n';
// changes: [river, reach, rs, [q...]]; bounds: [river, reach, slope]: normal depth downstream (critical depth upstream when slope is null)
const flow = (title, profs, changes, bounds, extra = []) => [`Flow Title=${title}`, 'Program Version=7.02', `Number of Profiles= ${profs.length} `, `Profile Names=${profs.join(',')}`,
  ...changes.flatMap(([a, b, rs, q]) => [`River Rch & RM=${rr(a, b)},${String(rs).padEnd(8)}`, ...rows(q)]),
  ...bounds.flatMap(([a, b, S]) => profs.flatMap((_, i) => [`Boundary for River Rch & Prof#=${rr(a, b)}, ${i + 1} `, ...(S == null ? ['Up Type= 2 ', 'Dn Type= 0 '] : ['Up Type= 0 ', 'Dn Type= 3 ', `Dn Slope=${S}`])])), ...extra,
  'DSS Import StartDate=', 'DSS Import StartTime=', 'DSS Import EndDate=', 'DSS Import EndTime=', 'DSS Import GetInterval= 0 ', 'DSS Import Interval=', 'DSS Import GetPeak= 0 ', 'DSS Import FillOption= 0 '].join('\r\n') + '\r\n';
// known water surfaces downstream, one per profile
const known = (river, reach, ws) => ws.flatMap((w, i) => [`Boundary for River Rch & Prof#=${rr(river, reach)}, ${i + 1} `, 'Up Type= 0 ', 'Dn Type= 1 ', `Dn Known WS=${w}`]);
// inline weir: { rs, se: [[sta, el]...], c: coefficient, sub: maximum submergence, ogee: [spillway height, design head] }
const weir = (o) => ({ lines: [`Type RM Length L Ch R = 5 ,${String(o.rs).padEnd(8)},,,`, 'BEGIN DESCRIPTION:', 'END DESCRIPTION:', 'Node Last Edited Time=Dec/15/2026 09:00:00', 'IW Pilot Flow= 0 ',
  `#Inline Weir SE= ${o.se.length} `, ...rows(o.se.flat()), 'IW Dist,WD,Coef,Skew,MaxSub,Min_El,Is_Ogee,SpillHt,DesHd',
  `5,4,${o.c},0, ${o.sub || 0.95},,${o.ogee ? `-1, ${o.ogee[0]},${o.ogee[1]}` : '0, 0,0'},0`, ''] });
// culverts: { rs, road: elevation or [[sta, el]...], c, sub, d: distance from the section upstream, pipes: [{ shape, rise, span, len, n, ke, kx, chart, scale, zu, zd, at: [stations of the barrels] }...] }
const culvert = (o) => {
  const road = Array.isArray(o.road) ? o.road : [[0, o.road], [52, o.road]], s8 = (v) => rows(v), d = o.d || 5, w = o.pipes[0].len;
  return { rs: o.rs, lines: [`Type RM Length L Ch R = 2 ,${String(o.rs).padEnd(8)},,,`, 'BEGIN DESCRIPTION:', 'END DESCRIPTION:', 'Node Last Edited Time=Dec/15/2026 09:00:00', 'Bridge Culvert--1,0,-1,-1, 0 ',
    'Deck Dist Width WeirC Skew NumUp NumDn MinLoCord MaxHiCord MaxSubmerge Is_Ogee', `${d},${w},${o.c || 1.66},0, ${road.length}, ${road.length}, , , ${o.sub || 0.95}, 0, 0,0,,`,
    ...[0, 1].flatMap(() => [...s8(road.map(p => p[0])), ...s8(road.map(p => p[1])), ''.padStart(8 * road.length)]),
    ...o.pipes.flatMap((c, i) => { const h = `${c.shape},${c.rise},${c.span || ''},${c.len},${c.n || 0.013},${c.ke ?? 0.5},${c.kx ?? 1},${c.chart},${c.scale},${c.zu}`, t = `Culvert # ${i + 1}    , 0 ,${d}`;
      return c.at.length > 1 ? [`Multiple Barrel Culv=${h},${c.zd},${c.at.length},${t}`, ...s8(c.at.flatMap(v => [v, v]))] : [`Culvert=${h},${c.at[0]},${c.zd},${c.at[0]},${t}`]; }),
    'BC Design=,, 0 ,, 0 ,,, 0 ,,,,,', ''] };
};
// bridges: { rs, d: distance from the section upstream, w: width, c, sub, up/dn: [[sta, road, low chord]...], piers: [[sta, width]...], flags: momentum options, low: [energy, momentum, Yarnell],
// k: Yarnell's K, cd: drag, orifice, sluice: coefficients (with orifice: pressure and weir for high flow), answer: method used, start: elevation where pressure flow starts }
const bridge = (o) => {
  const dn = o.dn || o.up, side = (P) => [0, 1, 2].flatMap(j => rows(P.map(p => p[j]))), on = (v) => v ? '-1' : ' 0';
  return { rs: o.rs, lines: [`Type RM Length L Ch R = 3 ,${String(o.rs).padEnd(8)},,,`, 'BEGIN DESCRIPTION:', 'END DESCRIPTION:', 'Node Last Edited Time=Dec/15/2026 09:00:00', `Bridge Culvert-${o.flags || '0,0'},0,-1, 0 `,
    'Deck Dist Width WeirC Skew NumUp NumDn MinLoCord MaxHiCord MaxSubmerge Is_Ogee', `${o.d || 5},${o.w || 10},${o.c || 1.44},0, ${o.up.length}, ${dn.length}, , , ${o.sub || 0.95}, 0, 0,0,,`, ...side(o.up), ...side(dn),
    ...(o.piers || []).flatMap(([s, w]) => [`Pier Skew, UpSta & Num, DnSta & Num=,${s}, 2 ,${s}, 2 `, ...[0, 1].flatMap(() => [...rows([w, w]), ...rows([8, 30])])]),
    `BR Coef=${(o.low || [1]).concat(0, 0).slice(0, 3).map(on).join(',')},${o.k || ''}, 0 , ,${o.sluice || ''},${o.orifice || ''},${o.orifice ? 0 : -1},${o.cd || ''},${o.answer || 0},${o.start || ''}`, 'BC Design=,, 0 ,, 0 ,,, 0 ,,,,,', ''] };
};
// lateral weir: { rs, se: [[sta, el]...], c, pos: 0 left overbank, 1 and 2 beside the banks, 3 right overbank, d: distance from the section upstream, ws: head from the water surface }
const lateral = (o) => ({ rs: o.rs, lines: [`Type RM Length L Ch R = 6 ,${String(o.rs).padEnd(8)},,,`, 'BEGIN DESCRIPTION:', 'END DESCRIPTION:', 'Node Last Edited Time=Dec/15/2026 09:00:00', `Lateral Weir Pos= ${o.pos || 0} `,
  `Lateral Weir End=${rr('', '')},${''.padEnd(8)},${''.padEnd(16)}`, `Lateral Weir Distance=${o.d || 10}`, 'Lateral Weir TW Multiple XS=-1', 'Lateral Weir WD=3', `Lateral Weir Coef=${o.c || 1.1}`, `Lateral Weir WSCriteria=${o.ws ? -1 : 0} `,
  'Lateral Weir Flap Gates= 0 ', 'Lateral Weir Hagers EQN= 0 ,,,,,', 'Lateral Weir SS=0.05,0.05,', 'Lateral Weir Type= 0 ', 'Lateral Weir Connection Pos and Dist= 0 ,', `Lateral Weir SE= ${o.se.length} `, ...rows(o.se.flat()), 'LW OverFlow Method 2D= 0 ', 'LW OverFlow Use Velocity Into 2D= 0 ', ''] });
function write(id, files) {
  const dir = path.join(__dirname, 'ref', id); fs.mkdirSync(dir, { recursive: true });
  for (const [n, t] of Object.entries(files)) fs.writeFileSync(path.join(dir, n), t, 'latin1');
  console.log(`wrote ${path.relative(process.cwd(), dir)}`);
}

module.exports = { section, reach, geom, plan, prj, flow, known, weir, culvert, bridge, lateral, rows };
if (require.main !== module) return; // only the writers above are wanted

// ---------- forms: one reach, a different obstruction or levee at every section ----------
{
  const DX = 200, S0 = 0.0004, N = 13;
  const z0 = (rs) => 20 + (rs - 100) * DX / 100 * S0;
  // compound section, bed at z; the left overbank has a swale (2 m above the bed) behind the place of the levee
  const secs = (feat) => Array.from({ length: N }, (_, i) => {
    const rs = (N - i) * 100, z = z0(rs), up = (a) => a.map(([s, d]) => [s, +(z + d).toFixed(3)]);
    const o = (feat[rs] || (() => ({})))((d) => +(z + d).toFixed(3));
    return Object.assign({ rs, len: i < N - 1 ? DX : 0, pts: up([[0, 7], [5, 3.2], [30, 2], [45, 2.1], [65, 3.1], [80, 3], [100, 0], [120, 0.1], [140, 2.9], [160, 3], [200, 2.4], [220, 3.3], [225, 7]]),
      mann: [[0, 0.07], [80, 0.03], [140, 0.06]], bank: [80, 140] }, o);
  });
  // natural islands in both overbanks
  const islands = (z) => ({ pts: [[0, z(7)], [5, z(3.2)], [20, z(2.2)], [35, z(3.9)], [50, z(2.1)], [65, z(3.1)], [80, z(3)], [100, z(0)], [120, z(0.1)], [140, z(2.9)], [150, z(2.6)], [165, z(4.1)], [185, z(2.4)], [220, z(3.3)], [225, z(7)]] });
  const blocks = {
    1300: islands,
    1200: (z) => ({ block: [0, [0, 60, z(4)]] }),                                    // normal, left
    1100: (z) => ({ block: [0, [170, 225, z(4.2)]] }),                               // normal, right
    1000: (z) => ({ block: [0, [0, 40, z(3.8)], [180, 225, z(4.5)]] }),              // normal, both
    900: (z) => ({ block: [-1, [15, 35, z(5)], [50, 60, z(3.5)], [165, 175, z(4)]] }), // multiple blocks
    800: (z) => ({ block: [-1, [105, 112, z(1.5)]] }),                               // in the channel, overtopped
    700: (z) => ({ block: [-1, [70, 92, z(4)]] }),                                   // across the left bank
    600: (z) => ({ block: [-1, [10, 75, z(2.5)]] }),                                 // crosses the ground
    500: (z) => ({ block: [-1, [140, 180, z(4)]] }),                                 // starts at the right bank
    400: (z) => ({ block: [-1, [0, 60, z(12)]] }),                                   // never overtopped
    300: (z) => ({ block: [-1, [98, 125, z(1)]] }),                                  // covers the lowest point
    200: (z) => ({ block: [-1, [20, 40, z(3.6)]], ineff: [[150, 225, z(4.2)]] }),
  };
  const levees = {
    1200: (z) => ({ levee: { l: [65, z(4)] } }),
    1100: (z) => ({ levee: { r: [160, z(4)] } }),
    1000: (z) => ({ levee: { l: [65, z(3.6)], r: [160, z(4.4)] } }),
    900: (z) => ({ levee: { l: [20, z(4)] } }),                                      // levee on the slope of the swale
    800: (z) => ({ levee: { l: [65, z(3)] } }),                                      // lower than the ground at its station
    700: (z) => ({ levee: { l: [65, z(9)], r: [160, z(9)] } }),                      // never overtopped
    600: (z) => ({ levee: { l: [80, z(4)], r: [140, z(4)] } }),                      // at the bank stations
    500: (z) => ({ levee: { l: [70, z(3.8)] }, ineff: [[0, 66, z(5)]] }),
    400: (z) => ({ levee: { r: [170, z(4.5)] }, ineff: [[145, 165, z(3.6)]] }),
    300: (z) => ({ levee: { l: [90, z(3.5)] } }),                                    // inside the channel
    200: (z) => ({ levee: { r: [180, z(4.3)] }, block: [-1, [175, 190, z(3.5)]] }),
  };
  const profs = ['Q60', 'Q150', 'Q250', 'Q350', 'Q500', 'Q800'], q = [60, 150, 250, 350, 500, 800];
  write('forms', {
    'Forms.prj': prj('Section forms', ['g01', 'g02'], ['f01'], ['p01', 'p02', 'p03', 'p04']),
    'Forms.g01': geom('Blocked obstructions', reach('Test', 'Main', [[0, 0], [2400, 0]], secs(blocks))),
    'Forms.g02': geom('Levees', reach('Test', 'Main', [[0, 0], [2400, 0]], secs(levees))),
    'Forms.f01': flow('Six flows', profs, [['Test', 'Main', N * 100, q]], [['Test', 'Main', S0]]),
    'Forms.p01': plan('Obstructions', 'Block', 'g01', 'f01'),
    'Forms.p02': plan('Levees', 'Levee', 'g02', 'f01'),
    'Forms.p03': plan('Obstructions, multiple critical depths', 'BlockSec', 'g01', 'f01', { secant: true }),
    'Forms.p04': plan('Levees, multiple critical depths', 'LeveeSec', 'g02', 'f01', { secant: true }),
  });
}

// ---------- loop: Upper splits into North and South, which join again into Lower ----------
{
  const trap = (z, b, d = 5, m = 2) => [[0, +(z + d).toFixed(3)], [d * m, +z.toFixed(3)], [d * m + b, +z.toFixed(3)], [2 * d * m + b, +(z + d).toFixed(3)]];
  // n sections dx apart; bed falls from zu with slope S
  const line = (n, dx, zu, S, b, mn) => Array.from({ length: n }, (_, i) => { const pts = trap(zu - i * dx * S, b);
    return { rs: (n - i) * 100, len: i < n - 1 ? dx : 0, pts, mann: [[0, mn]], bank: [pts[0][0], pts[3][0]] }; });
  const J = (name, x, up, dn, len) => [`Junct Name=${name.padEnd(16)}`, 'Junct Desc=, 0 , 0 ,-1 ,0', `Junct X Y & Text X Y=${x},0,${x},0`,
    ...up.map(r => `Up River,Reach=${rr(...r)}`), ...dn.map(r => `Dn River,Reach=${rr(...r)}`), ...len.map(l => `Junc L&A=${l},0`), 'Junc Method= 0 ,0 ,0', ''];
  const U = ['Main', 'Upper'], A = ['Main', 'North'], B = ['South', 'Branch'], D = ['Main', 'Lower'];
  // S: bed slope of the main stem; the branches start and end at its levels
  const loop = (title, S) => geom(title, [
    ...J('Split', 1000, [U], [A, B], [60, 80]), ...J('Join', 2000, [A, B], [D], [50, 70]),
    ...reach(...U, [[0, 0], [1000, 0]], line(6, 200, 10 + 3400 * S, S, 30, 0.03)),
    ...reach(...A, [[1000, 0], [1500, 300], [2000, 0]], line(6, 200, 10 + 3400 * S - 1060 * S, S, 20, 0.03)),
    ...reach(...B, [[1000, 0], [1500, -300], [2000, 0]], line(6, 240, 10 + 3400 * S - 1080 * S + 0.1, S * 0.85, 12, S > 0.005 ? 0.022 : 0.035)),
    ...reach(...D, [[2000, 0], [3000, 0]], line(6, 200, 10 + 3400 * S - 2110 * S, S, 30, 0.03))]);
  const profs = ['PF 1', 'PF 2', 'PF 3'], q = [60, 120, 200], qa = [36, 80, 120], qb = q.map((v, i) => v - qa[i]);
  const ch = [[...U, 600, q], [...A, 600, qa], [...B, 600, qb], [...D, 600, q]], bc = [[...U, null], [...D, 0.0006]];
  write('loop', {
    'Loop.prj': prj('Split and loop', ['g01', 'g02'], ['f01', 'f02'], ['p01', 'p02', 'p03']),
    'Loop.g01': loop('Split and loop', 0.0006),
    'Loop.g02': loop('Split and loop, steep', 0.012),
    'Loop.f01': flow('Given split', profs, ch, bc),
    'Loop.p01': plan('Subcritical', 'Sub', 'g01', 'f01'),
    'Loop.f02': flow('Given split, steep', profs, ch, [[...U, null], [...D, 0.012]]),
    'Loop.p02': plan('Steep, mixed', 'Mixed', 'g02', 'f02', { regime: 'Mixed Flow' }),
    'Loop.p03': plan('Split flow optimization', 'Optimize', 'g01', 'f01', { optJunc: 'Split' }),
  });
}

// ---------- weirs: one river for every kind of inline weir; free and submerged; then steep reaches in mixed flow ----------
{
  const trap = (z) => [[0, z + 8], [16, z], [36, z], [52, z + 8]].map(p => p.map(v => +v.toFixed(3))), rect = (z) => [[0, z + 20], [0, z], [20, z], [20, z + 20]];
  const line = (n, dx, S, z0, pts, mn) => Array.from({ length: n }, (_, i) => { const rs = (n - i) * 100, p = pts(+(z0 + (n - 1 - i) * dx * S).toFixed(3)); return { rs, len: i < n - 1 ? dx : 0, pts: p, mann: [[0, mn]], bank: [0, p[p.length - 1][0]] }; });
  const at = (secs, w) => { const L = secs.slice(); L.splice(L.findIndex(s => s.rs < w.rs), 0, weir(w)); return L; };
  const q = [10, 25, 50, 80, 120, 50, 50, 50, 120, 120, 80, 80], tw = [12, 12.5, 13, 13.5, 14.2, 13.8, 14.2, 14.6, 15.0, 15.6, 14.9, 15.1], profs = q.map((_, i) => `PF ${i + 1}`);
  const kinds = {
    Flat: { se: [[0, 14], [52, 14]], c: 1.7 }, Notch: { se: [[0, 15], [22, 15], [22, 13], [30, 13], [30, 15], [52, 15]], c: 1.66 },
    Slope: { se: [[0, 16], [26, 13], [52, 16]], c: 1.7, sub: 0.9 }, Ogee: { se: [[0, 14], [52, 14]], c: 2.1, ogee: [4, 1.5] }, Deep: { se: [[0, 11], [52, 11]], c: 1.7 },
  };
  const riv = [], ch = [], bc = []; let y = 0;
  for (const [n, o] of Object.entries(kinds)) { riv.push(...reach(n, 'Main', [[0, y], [300, y]], at(line(4, 100, 0.0005, 10, trap, 0.03), { rs: 250, ...o }))); ch.push([n, 'Main', 400, q]); bc.push(...known(n, 'Main', tw)); y += 500; }
  // rectangular channel, crest 4 m above the bed: the submergence curves
  for (const [n, o] of Object.entries({ Broad: { c: 1.7, sub: 0.99 }, OgeeSub: { c: 2.1, ogee: [4, 1.5], sub: 0.99 } })) {
    riv.push(...reach(n, 'Main', [[0, y], [300, y]], at(line(4, 10, 0, 0, rect, 0.012), { rs: 250, se: [[0, 4], [20, 4]], ...o }))); ch.push([n, 'Main', 400, q.map(() => 40)]);
    bc.push(...known(n, 'Main', [4.1, 4.4, 4.6, 4.8, 4.9, 5, 5.1, 5.2, 5.35, 5.5, 5.8, 6.2])); y += 500;
  }
  const steep = [], sc = [], sb = [], sq = [10, 30, 60, 100, 150], sp = sq.map((_, i) => `PF ${i + 1}`); y = 0;
  for (const [n, o] of Object.entries({ High: { z: 4 }, Low: { z: 1 } })) { const z = 10 + 4.5 * 50 * 0.02; steep.push(...reach(n, 'Main', [[0, y], [500, y]], at(line(10, 50, 0.02, 10, trap, 0.03), { rs: 550, se: [[0, z + o.z], [52, z + o.z]], c: 1.7 }))); sc.push([n, 'Main', 1000, sq]); sb.push([n, 'Main', 0.02]); y += 500; }
  const up = (L) => L.replace(/Up Type= 0 \r\nDn Type= 3/g, 'Up Type= 2 \r\nDn Type= 3');
  write('weirs', {
    'Weirs.prj': prj('Inline weirs', ['g01', 'g02'], ['f01', 'f02'], ['p01', 'p02', 'p03', 'p04']),
    'Weirs.g01': geom('Inline weirs', riv), 'Weirs.g02': geom('Inline weirs, steep', steep),
    'Weirs.f01': flow('Free and submerged', profs, ch, [], bc), 'Weirs.f02': up(flow('Steep', sp, sc, sb)),
    'Weirs.p01': plan('Inline weirs', 'Weirs', 'g01', 'f01'),
    'Weirs.p02': plan('Steep, mixed', 'Mixed', 'g02', 'f02', { regime: 'Mixed Flow' }),
    'Weirs.p03': plan('Steep, subcritical', 'Sub', 'g02', 'f02'),
    'Weirs.p04': plan('Steep, supercritical', 'Super', 'g02', 'f02', { regime: 'Supercritical Flow' }),
  });
}

// ---------- culverts: one river for every kind; every flow with every tailwater; then steep reaches in mixed flow ----------
{
  const trap = (z) => [[0, z + 8], [16, z], [36, z], [52, z + 8]].map(p => p.map(v => +v.toFixed(3)));
  const tws = [10.9, 11.5, 11.9, 12.4, 13.2], qs = [3, 7, 12, 16, 22], q = [], tw = [], profs = [];
  for (const t of tws) for (const v of qs) { profs.push(`T${t} Q${v}`); q.push(v); tw.push(t); }
  const circ = { shape: 1, rise: 2, len: 20, chart: 1, scale: 1, zu: 10.05, zd: 10, at: [26] }, box = { shape: 2, rise: 2, span: 3, len: 20, chart: 8, scale: 1, zu: 10.05, zd: 10, at: [26] };
  const kinds = {
    Circ: { road: 60, pipes: [circ] }, Box: { road: 60, pipes: [{ ...box, kx: 0.8 }] }, Steep: { road: 60, pipes: [{ ...circ, zu: 10.6 }] },
    Long: { road: 60, pipes: [{ ...box, span: 2, len: 60, scale: 2, ke: 0.4, zu: 10.1 }] }, SteepBox: { road: 60, pipes: [{ ...box, span: 2, len: 40, ke: 0.4, zu: 10.8 }] },
    Cmp: { road: 60, pipes: [{ ...circ, n: 0.024, chart: 2, scale: 3, ke: 0.9 }] }, Bevel: { road: 60, pipes: [{ ...box, chart: 10, scale: 2, ke: 0.2 }] },
    Barrels: { road: 60, pipes: [{ ...box, rise: 1.5, span: 2, at: [18, 21] }] }, Groups: { road: 60, pipes: [{ ...circ, rise: 1.2, zu: 10.4, zd: 10.3, at: [20] }, { ...box, rise: 1.5, span: 2, at: [26, 29] }] },
    Road: { road: 12.6, pipes: [{ ...circ, rise: 1.5 }] }, RoadLow: { road: [[0, 14], [12, 11.8], [40, 11.8], [52, 14]], pipes: [{ ...circ, rise: 1.5 }] },
  };
  const secs = (o, S) => { const L = o.pipes[0].len + 10, z = S ? o.pipes[0].zu : 10.05;
    const E = S ? [z + 2 * 50 * S, z + 50 * S, z, 10, 10 - 50 * S, 10 - 100 * S] : [z, z, 10, 10], n = E.length;
    const X = E.map((e, i) => ({ rs: (n - i) * 100, len: i === n - 1 ? 0 : i === n / 2 - 1 ? L : 50, pts: trap(+e.toFixed(3)), mann: [[0, 0.03]], bank: [0, 52] }));
    X.splice(n / 2, 0, culvert({ rs: n * 50 + 50, ...o })); return X; };
  const riv = [], ch = [], bc = [], steep = [], sc = [], sb = []; let y = 0;
  for (const [n, o] of Object.entries(kinds)) {
    riv.push(...reach(n, 'Main', [[0, y], [300, y]], secs(o, 0))); ch.push([n, 'Main', 400, q]); bc.push(...known(n, 'Main', tw));
    if (['Circ', 'Steep', 'SteepBox', 'RoadLow'].includes(n)) { steep.push(...reach(n, 'Main', [[0, y], [500, y]], secs(o, 0.02))); sc.push([n, 'Main', 600, qs]); sb.push([n, 'Main', 0.02]); }
    y += 500;
  }
  write('culverts', {
    'Culverts.prj': prj('Culverts', ['g01', 'g02'], ['f01', 'f02'], ['p01', 'p02']),
    'Culverts.g01': geom('Culverts', riv), 'Culverts.g02': geom('Culverts, steep', steep),
    'Culverts.f01': flow('Flows and tailwaters', profs, ch, [], bc),
    'Culverts.f02': flow('Steep', qs.map(v => `Q${v}`), sc, sb).replace(/Up Type= 0 \r\nDn Type= 3/g, 'Up Type= 2 \r\nDn Type= 3'),
    'Culverts.p01': plan('Culverts', 'Culverts', 'g01', 'f01'),
    'Culverts.p02': plan('Steep, mixed', 'Mixed', 'g02', 'f02', { regime: 'Mixed Flow' }),
  });
}

// ---------- bridges: one river for every method and shape; every flow with every tailwater ----------
{
  const sec = (z) => [[0, z + 7], [5, z + 3.2], [40, z + 3], [60, z + 2.9], [72, z], [88, z], [100, z + 2.9], [120, z + 3], [155, z + 3.2], [160, z + 7]].map(p => p.map(v => +v.toFixed(3)));
  // road at hi, an opening between stations 60 and 100 with its low chord at lo, embankments beside it
  const open = (lo, hi = 14.6) => [[0, hi, 10], [60, hi, 10], [60, hi, lo], [100, hi, lo], [100, hi, 10], [160, hi, 10]], P = [[74, 1], [86, 1]], wide = [[72, 5], [80, 5], [88, 5]];
  const all = { low: [1, 1, 1], k: 1.25, cd: 2, orifice: 0.8 };
  const kinds = {
    Deck: { up: [[0, 14.4, 13.4], [160, 14.4, 13.4]], orifice: 0.8 }, Energy: { up: open(12.8), piers: P }, Highest: { up: open(12.8), piers: P, ...all }, Yarnell: { up: open(12.8), piers: P, ...all, answer: 2 },
    Momentum: { up: open(12.8), piers: P, ...all, answer: 6 }, Friction: { up: open(12.8), piers: P, flags: '-1,-1', low: [0, 1], cd: 1.2, orifice: 0.8 }, WidePier: { up: open(12.8), piers: wide, flags: '-1,-1', low: [0, 1], cd: 2 },
    Road: { up: [[0, 15, 10], [40, 13.8, 10], [60, 14.6, 10], [60, 14.6, 12.8], [100, 14.6, 12.8], [100, 14.6, 10], [120, 14, 10], [160, 15, 10]], piers: P, orifice: 0.8, sluice: 0.45 },
    UpLow: { up: open(12.4), dn: open(12.9), piers: P, orifice: 0.7 }, DownLow: { up: open(12.9), dn: open(12.4), piers: P, orifice: 0.8, start: 13.2 },
    Arch: { up: [[0, 14.6, 10], [60, 14.6, 10], [60, 14.6, 12], [80, 14.6, 13], [100, 14.6, 12], [100, 14.6, 10], [160, 14.6, 10]], orifice: 0.8 },
  };
  const tws = [10.8, 12.2, 12.6, 13.1, 13.8, 14.9], qs = [20, 60, 110, 160, 220, 320], q = [], tw = [], profs = [], riv = [], ch = [], bc = []; let y = 0;
  for (const t of tws) for (const v of qs) { profs.push(`T${t} Q${v}`); q.push(v); tw.push(t); }
  for (const [n, o] of Object.entries(kinds)) {
    const X = [4, 3, 2, 1].map(i => ({ rs: i * 100, len: i === 3 ? 20 : i > 1 ? 50 : 0, pts: sec(10 + (i - 1) * 0.02), mann: [[0, 0.07], [60, 0.03], [100, 0.07]], bank: [60, 100] })); X.splice(2, 0, bridge({ rs: 250, ...o }));
    riv.push(...reach(n, 'Main', [[0, y], [300, y]], X)); ch.push([n, 'Main', 400, q]); bc.push(...known(n, 'Main', tw)); y += 500;
  }
  write('bridges', {
    'Bridges.prj': prj('Bridges', ['g01'], ['f01'], ['p01']), 'Bridges.g01': geom('Bridges', riv), 'Bridges.f01': flow('Flows and tailwaters', profs, ch, [], bc), 'Bridges.p01': plan('Bridges', 'Bridges', 'g01', 'f01'),
  });
}

// ---------- laterals: weirs along a reach; the last river joins another one ----------
{
  const sec = (z) => [[0, z + 6], [10, z + 3], [20, z + 3], [30, z], [50, z], [60, z + 3], [70, z + 3], [80, z + 6]].map(p => p.map(v => +v.toFixed(3)));
  const line = (n, z, len, weirs = []) => { const X = Array.from({ length: n }, (_, i) => ({ rs: (n - i) * 100, len: i < n - 1 ? 100 : 0, lens: i < n - 1 ? len : null, pts: sec(z + (n - 1 - i) * 0.1), mann: [[0, 0.06], [20, 0.03], [60, 0.06]], bank: [20, 60] }));
    for (const w of weirs) X.splice(X.findIndex(x => x.rs < w.rs), 0, lateral(w)); return X; };
  const lev = (e, l) => [[0, e], [l, e]], kinds = {
    Level: [[{ rs: 490, se: lev(12.2, 80) }]], Slope: [[{ rs: 490, se: [[0, 12.6], [90, 12.1], [200, 12.3], [330, 12.2]], d: 20 }]], Right: [[{ rs: 490, se: lev(12.2, 120), pos: 3 }], [60, 100, 150]], Left: [[{ rs: 490, se: lev(12.2, 120) }], [60, 100, 150]],
    Bank: [[{ rs: 490, se: lev(12.2, 120), pos: 2 }], [60, 100, 150]], Surface: [[{ rs: 490, se: lev(12.2, 80), ws: true }]], Two: [[{ rs: 590, se: lev(12.5, 60) }, { rs: 390, se: lev(12, 60), pos: 3 }]], Idle: [[{ rs: 490, se: lev(12.2, 80) }]],
  };
  const qs = [60, 90, 120, 150, 180], profs = qs.map(v => `Q${v}`), riv = [], ch = [], bc = [], opt = []; let y = 0;
  for (const [n, [weirs, len]] of Object.entries(kinds)) {
    riv.push(...reach(n, 'Main', [[0, y], [600, y]], line(7, 10, len, weirs))); ch.push([n, 'Main', 700, qs]); bc.push(...known(n, 'Main', qs.map((_, i) => +(11.6 + i * 0.3).toFixed(1)))); y += 500;
    if (n !== 'Idle') opt.push(...weirs.map(w => [n, 'Main', w.rs]));
  }
  const A = ['Stem', 'Upper'], B = ['Side', 'Main'], D = ['Stem', 'Lower'];
  const J = ['Junct Name=J1'.padEnd(27), 'Junct Desc=, 0 , 0 ,-1 ,0', 'Junct X Y & Text X Y=450,-500,450,-500', `Up River,Reach=${rr(...A)}`, `Up River,Reach=${rr(...B)}`, `Dn River,Reach=${rr(...D)}`, 'Junc L&A=60,0', 'Junc L&A=60,0', 'Junc Method= 0 ,0 ,0', ''];
  riv.push(...reach(...A, [[0, -500], [400, -500]], line(4, 10.5, null, [{ rs: 290, se: lev(12.6, 80) }])), ...reach(...B, [[0, -900], [400, -900]], line(4, 10.5)), ...reach(...D, [[500, -500], [900, -500]], line(4, 10)));
  ch.push([...A, 400, qs], [...B, 400, qs.map(() => 20)], [...D, 400, qs.map(v => v + 20)]); bc.push(...known(...D, [12, 12.4, 12.8, 13.2, 13.6])); opt.push([...A, 290]);
  write('laterals', {
    'Laterals.prj': prj('Lateral weirs', ['g01'], ['f01'], ['p01']), 'Laterals.g01': geom('Lateral weirs', [...J, ...riv]), 'Laterals.f01': flow('Flows', profs, ch, [], bc),
    'Laterals.p01': plan('Lateral weirs, optimized', 'Laterals', 'g01', 'f01', { optLat: opt }),
  });
}

// ---------- edited: geometry changed with the page's section editor (geomedit.js) and written back ----------
{
  const L = require('../lib/project'), R = L.R, E = R.edit, read = (d) => L.project(L.readFolder(d));
  // Huai Chan: two sections deleted, ground points moved, added and removed, then sections every 40 m at most
  const A = read(path.join(__dirname, '..', '..', 'data', 'huai_chan')), G = R.readGeom(A.files[A.byExt.g01]), F = R.readFlow(A.files[A.byExt.f01]), r = G.reaches[0], x = r.xs[5];
  E.removeXS(G, F, r, 3); E.removeXS(G, F, r, 10);
  const low = x.elev.indexOf(Math.min(...x.elev)); E.movePoint(x, low, x.sta[low] + 0.2, x.elev[low] - 0.4); E.addPoint(x, (x.sta[0] + x.sta[1]) / 2, x.elev[1] + 0.8); E.removePoint(x, x.sta.findIndex((s, i) => i > 0 && i + 1 < x.sta.length && s !== x.bankL && s !== x.bankR && i !== x.elev.indexOf(Math.min(...x.elev))));
  E.fillReach(r, 40);
  // levees and obstructions between two sections that have them
  const B = read(path.join(__dirname, 'ref', 'forms')), file = (e) => B.files[B.byExt[e]], geo = (e, f) => { const g = R.readGeom(file(e)); for (const q of g.reaches) f(q); return R.writeGeom(g); };
  write('edited', {
    'Edited.prj': prj('Edited sections', ['g01', 'g02', 'g03'], ['f01', 'f02'], ['p01', 'p02', 'p03', 'p04']),
    'Edited.g01': R.writeGeom(G), 'Edited.f01': R.writeFlow(F), 'Edited.p01': plan('Edited, subcritical', 'Sub', 'g01', 'f01'), 'Edited.p02': plan('Edited, mixed', 'Mixed', 'g01', 'f01', { regime: 'Mixed Flow' }),
    'Edited.g02': geo('g01', q => E.insertXS(q, 1, 2)), 'Edited.g03': geo('g02', q => E.insertXS(q, 1, 2)), 'Edited.f02': file('f01'),
    'Edited.p03': plan('Obstructions, sections added', 'Obst', 'g02', 'f02'), 'Edited.p04': plan('Levees, sections added', 'Levee', 'g03', 'f02'),
  });
}
