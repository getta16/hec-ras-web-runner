# HEC-RAS Web Runner

Static web page that reads HEC-RAS text project files (`.prj`, `.g##`, `.f##`, `.p##`) and computes
1D steady water surface profiles (standard step) in the browser. UI/UX follows `model/web` (HEC-HMS Web Runner).

- Open `index.html` directly, or run `node tools/serve.js` and visit http://127.0.0.1:8642/
- `engine.js` parser + solver (`window.MiniRAS`), `app.js` UI, `app.css` styles
- Built-in project: Kraseaw (`data/kraseaw`, real HEC-RAS model: .prj/.g01/.p01/.u01; the unsteady inflow hydrograph is reduced to Peak/Mean/Min steady profiles)
- Sample projects: `data/<id>/` (real HEC-RAS text files); rebuild them and the `data/samples.js` bundle with `node tools/make-samples.js`

Supported: subcritical / supercritical / mixed regime, flow change locations, known WS / critical / normal depth
boundaries, junctions (dendritic; energy balance across the junction with its lengths, as HEC-RAS's default energy
method), flow splits and loops (with HEC-RAS's split flow optimization for two branches), ineffective flow areas (normal, multiple blocks, permanent), blocked obstructions, levees, multiple critical depth search, editing of Manning's n, bank stations, reach lengths, coefficients, flows and BCs,
download of edited files and profile-table CSV.
Not yet: bridges, culverts, inline/lateral structures, unsteady flow.

The standard step follows the trial procedure of the HEC-RAS Hydraulic Reference Manual (projected depth, 70% step,
secant, 50% depth limit, Froude check, minimum-error and critical-depth fallbacks), with the plan's Num of Std Step
Trials and Max Error Tol.

## Checking the engine

- `npm test` (`node tools/test.js`): analytic checks (normal / critical depth, uniform flow, M2 curve), ineffective flow
  areas, a regression baseline of every sample plan (`tools/baseline/`), and every sample plan against HEC-RAS 7.0.2
  results (`tools/hecras/ref/`). After an intended change to the results, rewrite the
  baseline with `node tools/test.js --update`.
- `node tools/verify.js <project folder> [--plan p01] [--ref table.csv] [--tol 0.02] [--out diff.csv]`: compares
  this engine with HEC-RAS. In HEC-RAS open Profile Output Table (Standard Table 1), File → Copy to Clipboard, paste
  into `<project folder>/ref/p01.csv` (one file per plan, tab/comma separated, units row allowed). It reports max |Δ|,
  mean and RMSE for W.S., E.G., Crit W.S., velocity, Froude, area, top width, E.G. slope and Q left / channel / right,
  lists the worst sections, and exits
  with code 1 when any |ΔWS| is above the tolerance. HEC-RAS must run the same steady flow data (an unsteady plan's
  results are not comparable with the Peak/Mean/Min profiles made here).
- `powershell -ExecutionPolicy Bypass -File tools\hecras\run-hecras.ps1 <project folder> [-Plans p01] [-Out dir] [-Overlay dir] [-Log]`:
  computes the project with the HEC-RAS installed on this machine (COM controller, HEC-RAS 7.0.2 by default; set
  `RAS_PROGID` for another version) on a temporary copy, and writes `<project folder>/ref/pNN.csv` for `verify.js`.
  `-Log` also saves HEC-RAS's detailed computation log (Log Output Level 5) as `pNN.log`: every standard-step trial
  and critical-depth iteration, in feet and cfs whatever the project units. It shows why HEC-RAS defaulted to critical
  depth at a section.

## Agreement with HEC-RAS 7.0.2

Max |ΔWS| over every section and profile of the samples (from `npm test`):

| Sample · plan | Rows | Max \|ΔWS\| |
|---|---|---|
| Huai Chan · p01 mixed | 75 | 0.003 m |
| Huai Chan · p02 subcritical | 75 | 0.003 m |
| Khlong Tha · p01 | 63 | 0.001 m |
| Mae Nam Sai · p01 (junction) | 111 | 0.001 m |
| Obstructions · `forms` p01, p03 | 156 | 0.001 m |
| Levees · `forms` p02, p04 | 156 | 0.001 m |
| Split and loop · `loop` p01 | 72 | 0.001 m |
| Split flow optimization · `loop` p03 | 72 | 0.002 m |
| Steep split and loop, mixed · `loop` p02 | 72 | 0.005 m, except the sections below |
| Kraseaw · steady Peak/Mean/Min (`tools/hecras/ref/kraseaw`) | 240 | 0.016 m, except RS 50000–52000 Min |

Critical depth follows HEC-RAS's parabolic method as its Log Output Level 5 log shows it (`critParabolic` in
engine.js): it stops at the first minimum it reaches, which on a sharply kinked energy curve is not quite the lowest
energy. Kraseaw RS 235 (a 0.6 m slot under a 240 m flat) is such a section: HEC-RAS and this engine give 11.03 m for
Peak, where the lowest energy is at 11.074 m, and the pool upstream to RS 16000 follows.

Known difference: Kraseaw RS 50000, Min. The first trial lies below critical depth; HEC-RAS then restarts its trials
from critical depth, uses all 20 and defaults to critical depth (39.620 m), although the energy balance has a
subcritical root (39.845 m) that this engine finds. RS 51000–52000 follow (up to 0.11 m). About 70% of HEC-RAS's trial
steps are plain secant steps; the limits it applies to the rest are not reproduced yet.

`forms` and `loop` are test models written by `node tools/hecras/make-models.js` into `tools/hecras/ref/`; compute them again
with `run-hecras.ps1 tools\hecras\ref\forms -Out tools\hecras\ref\forms`. `RAS_EXTRA_VARS` ("W.P. Total;Conv. Total;Crit Num")
adds output variables to the tables. What they showed about HEC-RAS 7.0.2 beyond the manual:

- Water separated by dry ground or by an obstruction above the water has its own conveyance (overbanks).
- An overtopped levee still adds both its faces to the wetted perimeter.
- Sections with levees or ineffective areas always use the multiple critical depth search, also when the plan says parabolic.
  A minimum at the elevation where water passes a levee normally loses to the others even with a lower energy. When it wins
  is an empirical fit here (374 of 380 cases of an experiment), not a documented rule.
- Flow split: energy balance with the branch of the greater specific force.

Known differences in these models:

- Critical depth can differ by up to 0.1 m where the energy curve is flat and kinked (overbanks filling); the energies there
  are nearly equal. It matters only where a section defaults to critical depth.
- `loop` p02, South RS 100 (PF 1, PF 2; up to 0.82 m): HEC-RAS's log finds that subcritical flow controls, as here, but its
  table shows the supercritical answer. Lower PF 1 (0.024 m): no supercritical answer exists below the junction; HEC-RAS
  keeps its minimum-error trial, this engine uses critical depth.
- Mixed flow in a reach whose slope is close to the critical slope can differ by some decimetres (seen in an earlier
  version of the steep model, up to 0.8 m); HEC-RAS's order of sub- and supercritical passes is not reproduced there.

After a balance HEC-RAS makes one more trial at the computed WS ("Final iteration based on computed WSEL"), which is
why it agrees with a tolerance tighter than the plan's.

`node tools/hecras/read-log.js <pNN.log>` turns such a log into JSON (trials and critical-depth searches per section).
