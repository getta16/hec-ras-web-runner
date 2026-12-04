# HEC-RAS Web Runner

Static web page that reads HEC-RAS text project files (`.prj`, `.g##`, `.f##`, `.p##`) and computes
1D steady water surface profiles (standard step) in the browser. UI/UX follows `model/web` (HEC-HMS Web Runner).

- Open `index.html` directly, or run `node tools/serve.js` and visit http://127.0.0.1:8642/
- `engine.js` parser + solver (`window.MiniRAS`), `app.js` UI, `app.css` styles
- Built-in project: Kraseaw (`data/kraseaw`, real HEC-RAS model: .prj/.g01/.p01/.u01; the unsteady inflow hydrograph is reduced to Peak/Mean/Min steady profiles)
- Sample projects: `data/<id>/` (real HEC-RAS text files); rebuild them and the `data/samples.js` bundle with `node tools/make-samples.js`

Supported: subcritical / supercritical / mixed regime, flow change locations, known WS / critical / normal depth
boundaries, junctions (dendritic), editing of Manning's n, bank stations, reach lengths, coefficients, flows and BCs,
download of edited files and profile-table CSV.
Not yet: bridges, culverts, inline/lateral structures, ineffective flow areas, levees, blocked obstructions, unsteady flow.
