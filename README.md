# HEC-RAS Web Runner

Static web page that reads HEC-RAS text project files (`.prj`, `.g##`, `.f##`, `.p##`) and computes
1D steady water surface profiles (standard step) in the browser. UI/UX follows `model/web` (HEC-HMS Web Runner).

- Open `index.html` directly, or run `node tools/serve.js` and visit http://127.0.0.1:8642/
- `engine.js` parser + solver (`window.MiniRAS`), `app.js` UI, `app.css` styles
- Built-in project: Kraseaw (`data/kraseaw`, real HEC-RAS model: .prj/.g01/.p01/.u01; the unsteady inflow hydrograph is reduced to Peak/Mean/Min steady profiles)
- Sample projects: `data/<id>/` (real HEC-RAS text files); rebuild them and the `data/samples.js` bundle with `node tools/make-samples.js`

Supported: subcritical / supercritical / mixed regime, flow change locations, known WS / critical / normal depth
boundaries, junctions (dendritic; energy balance across the junction with its lengths, as HEC-RAS's default energy
method), ineffective flow areas (normal, multiple blocks, permanent), editing of Manning's n, bank stations, reach lengths, coefficients, flows and BCs,
download of edited files and profile-table CSV.
Not yet: bridges, culverts, inline/lateral structures, levees, blocked obstructions, unsteady flow.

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
| Huai Chan · p01 mixed | 75 | 0.002 m |
| Huai Chan · p02 subcritical | 75 | 0.002 m |
| Khlong Tha · p01 | 63 | 0.001 m |
| Mae Nam Sai · p01 (junction) | 111 | 0.001 m |
| Kraseaw · steady Peak/Mean/Min (`tools/hecras/ref/kraseaw`) | 240 | 0.018 m, except two spots below |

Known differences (Kraseaw, both at critical-depth sections):
- RS 235, Peak: HEC-RAS gives critical depth 11.030 m where the specific energy is still falling (Fr 1.68); the
  minimum is at 11.074 m. The backwater pool up to RS 16000 follows with about −0.04 m.
- RS 50000, Min: HEC-RAS defaults to critical depth (39.620 m) although the energy balance has a subcritical
  root (39.845 m); RS 51000–52000 follow (up to 0.11 m).

What the HEC-RAS log shows about them (see ROADMAP.md, phase 1):
- Critical depth: HEC-RAS's parabolic method starts at the lowest point + 0.01 ft + 20% of the height to the lower
  end point, takes three points 5% of the depth apart, moves to the parabola's vertex (pulled back to 30% of the way
  while that has more energy) and stops when the vertex moves the WS or the energy less than 0.01 ft. At RS 235 the
  energy curve has a sharp kink (a 0.6 m slot under a 240 m flat), so it stops at 36.19 ft (11.030 m). For Peak at
  some sections the start is higher than the 20% rule for a reason not yet known.
- RS 50000, Min: the first trial lies below critical depth; HEC-RAS then restarts its trials from critical depth,
  needs all 20 of them, and defaults to critical depth. Its trial steps after a restart follow neither the plain
  secant nor the 50% limit of the manual, so the trial path is not reproduced yet.
- After a balance HEC-RAS makes one more trial at the computed WS ("Final iteration based on computed WSEL"), which is
  why it agrees with a tolerance tighter than the plan's.
