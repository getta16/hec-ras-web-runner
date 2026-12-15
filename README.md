# HEC-RAS Web Runner

Static web page that reads HEC-RAS text project files (`.prj`, `.g##`, `.f##`, `.p##`) and computes
1D steady water surface profiles (standard step) in the browser. UI/UX follows `model/web` (HEC-HMS Web Runner).

- Open `index.html` directly, or run `node tools/serve.js` and visit http://127.0.0.1:8642/
- `engine.js` parser + solver (`window.MiniRAS`), `app.js` UI, `app.css` styles
- Built-in project: Kraseaw (`data/kraseaw`, real HEC-RAS model: .prj/.g01/.p01/.u01; the unsteady inflow hydrograph is reduced to Peak/Mean/Min steady profiles)
- Built-in project: Kraseaw1 (`data/kraseaw1`, the version of 14 Dec 2026: RS 285, 235, 185 and 0 deepened to 4.7–4.8 m, otherwise the same model)
- Sample projects: `data/<id>/` (real HEC-RAS text files); rebuild them and the `data/samples.js` bundle with `node tools/make-samples.js`

Supported: subcritical / supercritical / mixed regime, flow change locations, known WS / critical / normal depth
boundaries, junctions (dendritic; energy balance across the junction with its lengths, as HEC-RAS's default energy
method), flow splits and loops (with HEC-RAS's split flow optimization for two branches), ineffective flow areas (normal, multiple blocks, permanent), blocked obstructions, levees, multiple critical depth search, editing of section points, adding, interpolating and deleting sections, editing of Manning's n, bank stations, reach lengths, coefficients, flows and BCs,
download of edited files, results as CSV, Excel and PDF.
Structures: inline weirs, culverts (circular and box), bridges (energy, momentum, Yarnell, pressure and weir flow) and lateral
weirs (see "Structures" below). Not yet: unsteady flow, and the parts of structures listed there; they are skipped with a warning.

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
- `powershell -ExecutionPolicy Bypass -File tools\hecras\run-hecras.ps1 <project folder> [-Plans p01] [-Out dir] [-Overlay dir] [-Log] [-Hdf]`:
  computes the project with the HEC-RAS installed on this machine (COM controller, HEC-RAS 7.0.2 by default; set
  `RAS_PROGID` for another version) on a temporary copy, and writes `<project folder>/ref/pNN.csv` for `verify.js`.
  `-Log` also saves HEC-RAS's detailed computation log (Log Output Level 5) as `pNN.log`: every standard-step trial
  and critical-depth iteration, in feet and cfs whatever the project units. It shows why HEC-RAS defaulted to critical
  depth at a section. `-Hdf` also saves HEC-RAS's results file, `<project>.pNN.hdf`.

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
| Inline weirs · `weirs` p01 | 336 | 0.004 m |
| Inline weirs, steep, sub / super / mixed · `weirs` p02–p04 | 300 | 0.016 m |
| Culverts · `culverts` p01 | 1100 | 0.012 m |
| Culverts, steep, mixed · `culverts` p02 | 120 | 0.015 m |
| Bridges · `bridges` p01 | 1584 | 0.007 m |
| Lateral weirs · `laterals` p01 | 340 | 0.003 m |
| Sections edited, added and deleted on this page · `edited` p01–p04 | 606 | 0.007 m |
| Kraseaw · steady Peak/Mean/Min (`tools/hecras/ref/kraseaw`) | 240 | 0.016 m, except RS 50000–52000 Min |
| Kraseaw1 · the same flows (`tools/hecras/ref/kraseaw1`) | 240 | 0.016 m, except RS 50000–52000 Min |

Critical depth follows HEC-RAS's parabolic method as its Log Output Level 5 log shows it (`critParabolic` in
engine.js): it stops at the first minimum it reaches, which on a sharply kinked energy curve is not quite the lowest
energy. Kraseaw RS 235 (a 0.6 m slot under a 240 m flat) is such a section: HEC-RAS and this engine give 11.03 m for
Peak, where the lowest energy is at 11.074 m, and the pool upstream to RS 16000 follows.

Known difference: Kraseaw RS 50000, Min. The first trial lies below critical depth; HEC-RAS then restarts its trials
from critical depth, uses all 20 and defaults to critical depth (39.620 m), although the energy balance has a
subcritical root (39.845 m) that this engine finds. RS 51000–52000 follow (up to 0.11 m). About 70% of HEC-RAS's trial
steps are plain secant steps; the limits it applies to the rest are not reproduced yet.

## Comparing, editing and exporting

- **HEC-RAS results**: the button of that name reads a `.p##.hdf` file (`rasresults.js`, with the HDF5 reader `hdf5.js`) or a Profile
  Output Table saved as text. Files named after a plan (`Model.p01.hdf`, `p01.csv`) in an uploaded folder are taken by themselves. The
  water surface is drawn in both charts and compared in the table, in the Excel file and in the report. Profiles are matched by name, or
  by order when no name fits (the page says so). Steady results only: an unsteady HDF file is refused with a message. Only
  HDF files of HEC-RAS 7.0.2 were tested.
- **Map**: drawn from the cut lines and the river line of the geometry file. The water extent joins the outermost water edges of the sections
  by straight lines; it is not a flood map from terrain. Without cut lines, sections are placed by their distances and no extent is drawn.
- **Editing sections** (`geomedit.js`): an interpolated section joins the two sections in four parts (left end, left bank, invert, right bank,
  right end), each by proportional distance. It was not compared with HEC-RAS's own XS Interpolation tool; its results are only as good as
  straight lines between surveyed sections. Sections next to a structure cannot be added or deleted. Ineffective areas, obstructions and levees are
  interpolated only when both sections have the same kind and number; otherwise the page says what was left out.
- **Warnings by section**: critical depth, hydraulic jump, no balance, divided flow, conveyance ratio outside 0.7–1.4, and change of velocity head or
  energy loss above HEC-RAS's limits, plus water above a bank.
- **Excel** is written by `xlsx.js`; **PDF** is the browser's own print dialog on a report of charts, results and warnings.

## Structures

| | Computed | Skipped with a warning |
|---|---|---|
| Inline structure | weir, broad-crested or ogee, submergence | gates, culverts, outlets, skew |
| Culvert | circular (charts 1–3) and box (charts 8–13), several barrels and groups, inlet / outlet control, road overflow | other shapes and charts, skew, blocked or buried barrels |
| Bridge | energy, momentum, Yarnell, highest of them or a chosen one, pressure (sluice, orifice) and weir flow, different decks up- and downstream, piers | WSPRO, own bridge sections, abutments, skew |
| Lateral structure | weir (head from the energy line or the water surface), flow out of the river | gates, culverts, outlets, connections to another reach or area, other crest types, supercritical or mixed runs |

Only one structure between two sections is computed. What the models showed about HEC-RAS 7.0.2 beyond the manual:

- A lateral weir takes water out of the river only when the plan optimizes it (`Optimized Weir`, Steady Flow > Options > Flow
  Optimizations). Otherwise HEC-RAS leaves the profile as if the weir were not there; so does this page, and it says so.
- Supercritical profiles start again from critical depth below a structure. Supercritical flow *through* a bridge is not
  computed here (warning in supercritical and mixed runs); no reference model covers it.
- Submergence and sluice coefficients, given as figures in the manual, were measured from HEC-RAS results.
- When the water is within a few millimetres of the low chord, whether pressure flow starts can differ, and the level with it
  (one case of an experiment with 3780 rows: 0.5 m). HEC-RAS itself gave two answers for that model.
- With heads of several metres at a bridge HEC-RAS's own iterations scatter by up to about 0.03 m.

`RAS_STRUCT_VARS` ("Q Weir;Energy EG") adds a table of output variables at structures, `pNN.struct.csv`, to `run-hecras.ps1`;
`RAS_STRUCT_SIDES` is "0", or "1,2" for the two sides of bridges. HEC-RAS stops at a message box for a variable it does not know.

`forms`, `loop`, `weirs`, `culverts`, `bridges`, `laterals` and `edited` are test models written by `node tools/hecras/make-models.js` into `tools/hecras/ref/`; compute them again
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
