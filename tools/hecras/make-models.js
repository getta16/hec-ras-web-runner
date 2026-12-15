// Write the test projects of phase 2 (blocked obstructions, levees, multiple critical depths, flow splits) as
// HEC-RAS text files into tools/hecras/ref/<id>/. Their pNN.csv are HEC-RAS 7.0.2 results:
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

// s: { rs, len, pts, mann, bank, block: [mode, [a, b, el]...], levee: { l: [sta, el], r: [sta, el] }, ineff: [[a, b, el]...] }
function section(s) {
  const L = [`Type RM Length L Ch R = 1 ,${String(s.rs).padEnd(8)},${s.len},${s.len},${s.len}`, 'Node Last Edited Time=Dec/15/2026 09:00:00',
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
  `Rch Text X Y=${xy[0].join(',')}`, 'Reverse River Text= 0 ', '', ...secs.flatMap(section)];
const geom = (title, body) => [`Geom Title=${title}`, 'Program Version=7.02', 'Viewing Rectangle= 0 , 1 , 1 , 0 ', '', ...body].join('\r\n') + '\r\n';
const plan = (title, short, g, f, o = {}) => [`Plan Title=${title}`, 'Program Version=7.02', `Short Identifier=${short}`, 'Simulation Date=,,,', `Geom File=${g}`, `Flow File=${f}`,
  o.regime || 'Subcritical Flow', 'K Sum by GR= 0 ', 'Std Step Tol= 0.003 ', 'Critical Tol= 0.003 ', 'Num of Std Step Trials= 20 ', 'Max Error Tol= 0.1 ', 'Flow Tol Ratio= 0.001 ',
  'Split Flow NTrial= 30 ', 'Split Flow Tol= 0.006 ', 'Split Flow Ratio= 0.02 ', 'Log Output Level= 0 ', 'Friction Slope Method= 1 ',
  'Calc Critical at every XS', o.secant ? 'Secant Critical Depth' : 'Parabolic Critical Depth',
  ...(o.optJunc ? [`Optimized Junction=${o.optJunc.padEnd(16)}`] : []), 'Global Log Level= 0 ', 'Run HTab= 1 ', 'Run UNet= 0 ', 'Run Sediment= 0 ', 'Run PostProcess= 0 ', 'Run WQNet= 0 '].join('\r\n') + '\r\n';
const prj = (title, gs, fs_, ps) => [`Proj Title=${title}`, `Current Plan=${ps[0]}`, 'Default Exp/Contr=0.3,0.1', 'SI Units', ...gs.map(g => `Geom File=${g}`), ...fs_.map(f => `Flow File=${f}`), ...ps.map(p => `Plan File=${p}`),
  'Y Axis Title=Elevation', 'X Axis Title(PF)=Main Channel Distance', 'X Axis Title(XS)=Station', 'BEGIN DESCRIPTION:', 'END DESCRIPTION:', 'DSS Start Date=', 'DSS Start Time=', 'DSS End Date=', 'DSS End Time='].join('\r\n') + '\r\n';
// changes: [river, reach, rs, [q...]]; bounds: [river, reach, slope]: normal depth downstream (critical depth upstream when slope is null)
const flow = (title, profs, changes, bounds, extra = []) => [`Flow Title=${title}`, 'Program Version=7.02', `Number of Profiles= ${profs.length} `, `Profile Names=${profs.join(',')}`,
  ...changes.flatMap(([a, b, rs, q]) => [`River Rch & RM=${rr(a, b)},${String(rs).padEnd(8)}`, ...rows(q)]),
  ...bounds.flatMap(([a, b, S]) => profs.flatMap((_, i) => [`Boundary for River Rch & Prof#=${rr(a, b)}, ${i + 1} `, ...(S == null ? ['Up Type= 2 ', 'Dn Type= 0 '] : ['Up Type= 0 ', 'Dn Type= 3 ', `Dn Slope=${S}`])])), ...extra,
  'DSS Import StartDate=', 'DSS Import StartTime=', 'DSS Import EndDate=', 'DSS Import EndTime=', 'DSS Import GetInterval= 0 ', 'DSS Import Interval=', 'DSS Import GetPeak= 0 ', 'DSS Import FillOption= 0 '].join('\r\n') + '\r\n';
function write(id, files) {
  const dir = path.join(__dirname, 'ref', id); fs.mkdirSync(dir, { recursive: true });
  for (const [n, t] of Object.entries(files)) fs.writeFileSync(path.join(dir, n), t, 'latin1');
  console.log(`wrote ${path.relative(process.cwd(), dir)}`);
}

module.exports = { section, reach, geom, plan, prj, flow };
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
