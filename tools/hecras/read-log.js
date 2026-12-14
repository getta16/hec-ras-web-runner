// Read a HEC-RAS steady-flow computation log written at Log Output Level 5 (tools/hecras/run-hecras.ps1 -Log) and
// print it as JSON: per section and profile, the standard-step trials and every critical-depth search.
//
//   node tools/hecras/read-log.js <pNN.log> [--rs 235] [--prof 1] > trials.json
//
// Values are as HEC-RAS logs them: feet and cfs whatever the project units, the trial WS to 2 decimals.
//   steps[]: { prof, rs, trials: [{ i, assumed, computed, error, eg }], final (a last trial at the computed WS was
//            made, i.e. the balance converged), ws, n (summary line), crit: [index into crits] }
//   crits[]: { prof, rs, context (STRWSE = boundary, STD_REAL = during the standard step, ...),
//            rows: [{ n, ipar, ws, e, ws1, h }], final, converged }
// In a critical-depth search, IPAR 2-4 are the three points (WS1, +HTINC, +2 HTINC), IPAR 5 the parabola's vertex and
// IPAR 6+ the vertex pulled back toward WS1 (see critParabolic in engine.js).
'use strict';
const fs = require('fs');

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const file = args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));
if (!file) { console.log(fs.readFileSync(__filename, 'utf8').split('\n').filter(l => l.startsWith('//')).map(l => l.slice(3)).join('\n')); process.exit(2); }

const lines = fs.readFileSync(file, 'latin1').split(/\r?\n/);
const steps = [], crits = [];
let prof = 0, rs = null, ctx = '', step = null, crit = null, table = null, before = null;
for (let i = 0; i < lines.length; i++) {
  const l = lines[i]; let m;
  if ((m = /^PROFILE #\s+(\d+)/.exec(l))) { prof = +m[1]; rs = null; step = null; continue; }
  if ((m = /At river station\s+(\S+)/.exec(l))) { rs = m[1]; step = { prof, rs, trials: [], final: false, crit: [] }; steps.push(step); table = null; continue; }
  if ((m = /^\s+\*\*\*\* (\w+) \*\*\*\*/.exec(l)) && m[1] !== 'CRITWS') ctx = m[1];
  if (/^\s+I\s+ASSUMED/.test(l)) { table = 'std'; continue; }
  if (/NTRY\s+IPAR/.test(l)) {
    before = table; table = 'crit'; crit = { prof, rs: rs || 'boundary', context: ctx, rows: [], final: null, converged: null };
    crits.push(crit); if (step) step.crit.push(crits.length - 1); continue;
  }
  if ((m = /FINAL CRITICAL WATER SURFACE =\s+(\S+)\s+DID IT CONVERGE\?\s+(\S)/.exec(l))) { if (crit) { crit.final = +m[1]; crit.converged = m[2] === 'T'; } table = before; continue; } // trials go on after it
  if (/Final iteration/.test(l)) { if (step) step.final = true; continue; }
  if (/^CROSS SEC/.test(l) && step) { const f = (lines[i + 1] || '').trim().split(/\s+/); step.ws = +f[1]; step.n = +f[3]; table = null; continue; }
  if (table === 'std' && step && (m = /^\s*(\d+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(\S+)\s+(-?[\d.]+)/.exec(l))) {
    step.trials.push({ i: +m[1], assumed: +m[2], computed: +m[3], error: parseFloat(m[4]), eg: +m[5] });
  } else if (table === 'crit' && crit && (m = /^\s*(\d+)\s+(\d+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+\S+\s+\S+\s+(\S+)/.exec(l))) {
    crit.rows.push({ n: +m[1], ipar: +m[2], ws: +m[3], e: +m[4], ws1: +m[5], h: +m[6] });
  }
}
const pick = (o) => (opt('--rs') == null || o.rs === opt('--rs')) && (opt('--prof') == null || o.prof === +opt('--prof'));
console.log(JSON.stringify({ steps: steps.filter(pick), crits: crits.filter(pick) }, null, 1));
