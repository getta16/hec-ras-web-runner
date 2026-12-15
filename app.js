(function () {
  'use strict';
  const R = window.MiniRAS;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const base = (p) => p.split(/[\\/]/).pop();
  const store = { get(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (_) {} } };
  const SVGNS = 'http://www.w3.org/2000/svg';
  const RAS_EXT = /\.(prj|[gfpu]\d\d)$/i, HEC_EXT = /\.(p\d\d\.hdf|csv|txt|tsv)$/i;
  const E = R.edit, HEC = window.RasResults;

  // ---------- language ----------
  const I18N = {
    th: {
      darkMode: 'โหมดมืด',
      lede: 'อ่านไฟล์โปรเจกต์ HEC-RAS แบบข้อความ (.prj, geometry .g01, steady flow .f01 หรือ unsteady flow .u01, plan .p01) แล้วคำนวณระดับน้ำการไหลคงที่ 1 มิติ (steady flow) ด้วยวิธี standard step ในเบราว์เซอร์ ไฟล์ทั้งหมดอ่านในเครื่องของคุณ ไม่มีการส่งขึ้นเซิร์ฟเวอร์ เลือกโปรเจกต์ตัวอย่างจากเมนูด้านล่าง หรืออัปโหลดโปรเจกต์ของคุณเองทั้งโฟลเดอร์ หรือลากไฟล์มาวางในหน้านี้',
      notice: '<b>ผลคำนวณด้วยตัวคำนวณของเว็บนี้ ไม่ใช่ HEC-RAS ตัวจริง</b> ตัวคำนวณเขียนขึ้นใหม่ด้วย JavaScript ตาม HEC-RAS Hydraulic Reference Manual และตรวจกับผลของ HEC-RAS 7.0.2 แล้ว: steady flow ในช่องน้ำเปิด (รวม junction, flow split, ineffective flow area, levee และ blocked obstruction) ระดับน้ำตรงกันภายในราว 1–2 มม. ยกเว้นบางหน้าตัดที่การไหลอยู่ที่ critical depth ซึ่งอาจต่างได้หลายเซนติเมตร ฝาย ท่อลอด สะพาน และฝายด้านข้าง ต่างกันไม่เกินราว 2 ซม. ในโมเดลทดสอบ ส่วนที่ยังไม่รองรับ (เช่น ประตูน้ำ, WSPRO, โครงสร้างที่วางเฉียง) จะถูกข้ามและแจ้งเตือน และโพรไฟล์ที่แปลงจาก unsteady flow เป็นการคำนวณแบบ steady ไม่ใช่ผล unsteady ควรตรวจผลกับ HEC-RAS ก่อนใช้งานจริง (ดู tools/verify.js)',
      upFiles: '⭱ อัปโหลดไฟล์', upFilesTip: 'เลือกไฟล์ .prj .g01 .f01 .p01',
      upFolder: '⭱ อัปโหลดโฟลเดอร์', upFolderTip: 'เลือกโฟลเดอร์โปรเจกต์ HEC-RAS ทั้งโฟลเดอร์',
      run: '▶ คำนวณ', reset: 'คืนค่าตามไฟล์',
      setupTitle: 'ตั้งค่าการคำนวณ', regime: 'Flow regime', profile: 'Profile ที่แสดง', qScale: 'ตัวคูณอัตราการไหล (%)',
      dateLbl: 'เลือกวันที่ต้องการดู Profile',
      simInfo: (a, b, n, iv, c, d) => `ช่วงจำลอง (Simulation) ${a} – ${b} · hydrograph ${n} ค่า ทุก ${iv} (${c} – ${d})`,
      regimes: { sub: 'Subcritical (ไหลช้า)', super: 'Supercritical (ไหลเร็ว)', mixed: 'Mixed (ผสม)' },
      unitsInfo: (u, n, r) => `หน่วย ${u === 'SI' ? 'SI (m, m³/s)' : 'English (ft, cfs)'} · ${n} หน้าตัด · ${r} reach`,
      flowTitle: 'อัตราการไหล (Steady Flow Data)', flowHint: 'ใช้ค่าที่จุดนี้ไปจนถึงจุดเปลี่ยนค่าถัดไปทางท้ายน้ำ',
      bcTitle: 'เงื่อนไขขอบเขต (Boundary Conditions)', bcHintSub: 'Subcritical ใช้เฉพาะเงื่อนไขท้ายน้ำ', bcHintSup: 'Supercritical ใช้เงื่อนไขต้นน้ำ · Mixed ใช้ทั้งสองด้าน',
      bcDn: 'ท้ายน้ำ (Downstream)', bcUp: 'ต้นน้ำ (Upstream)',
      bcTypes: { none: '— ไม่กำหนด', known: 'Known WS', critical: 'Critical depth', normal: 'Normal depth (slope)' },
      bcVal: { known: 'ระดับน้ำ', normal: 'ความลาดชัน' },
      dropHere: 'ลากไฟล์หรือโฟลเดอร์โปรเจกต์ HEC-RAS มาวางที่นี่',
      netTitle: 'แผนผังลำน้ำ', netHint: 'คลิกหน้าตัดเพื่อดูกราฟ · ล้อเมาส์/ลากเพื่อซูมและเลื่อน · ดับเบิลคลิกพื้นที่ว่างเพื่อดูทั้งหมด',
      listView: 'แสดงเป็นรายการ', listHint: 'พิมพ์ RS เพื่อค้นหา · กรองตาม reach · คลิกหรือกด ↑ ↓ เพื่อดูกราฟ',
      listSearch: 'ค้นหา River Station…', listKind: 'กรองตาม reach', listAll: (n) => `ทุก reach (${n})`,
      listCount: (n, all, u) => `แสดง ${n} จาก ${all} หน้าตัด · ตัวเลข = ระดับน้ำ (${u})`, listNone: 'ไม่พบหน้าตัดที่ตรงกับคำค้น',
      zIn: 'ซูมเข้า', zOut: 'ซูมออก', zSel: 'ซูมไปที่หน้าตัดที่เลือก', zFit: 'ขยายแผนผัง', zShrink: 'ย่อแผนผังกลับขนาดเดิม',
      prevXs: 'ก่อนหน้า', nextXs: 'ถัดไป', prevXsT: 'หน้าตัดก่อนหน้า (เหนือน้ำ) · ปุ่ม ←', nextXsT: 'หน้าตัดถัดไป (ท้ายน้ำ) · ปุ่ม →', pickXs: 'เลือกหน้าตัด', xsPos: (i, n) => `${i} / ${n}`,
      legXs: 'หน้าตัด', legSuper: 'Fr > 1', legCrit: 'ใช้ critical depth',
      xsKind: (r, rc) => `${r} · ${rc}`, xsName: (rs) => `River Sta ${rs}`,
      ineff: 'Ineffective flow area', ineffPerm: 'permanent', ineffOff: 'น้ำสูงกว่า จึงคิดเป็นพื้นที่ไหล',
      ground: 'ผิวดิน', ws: 'ระดับน้ำ', eg: 'Energy grade', crit: 'Critical WS', bank: 'ตลิ่ง (bank sta)', otherWs: 'ระดับน้ำ profile อื่น',
      pfTitle: 'รูปตัดตามยาว (Profile)', pfHint: 'แกนนอน = ระยะตามลำน้ำจากท้าย reach · น้ำไหลจากขวาไปซ้าย · คลิกเพื่อเลือกหน้าตัด · ล้อเมาส์ซูม (Shift = แนวดิ่ง) · ลากเพื่อเลื่อน · ดับเบิลคลิกดูทั้ง reach', pzAll: 'ดูทั้ง reach',
      bed: 'ท้องน้ำ (Min Ch El)', lob: 'ตลิ่งซ้าย', rob: 'ตลิ่งขวา', jump: 'Hydraulic jump',
      tipSta: 'Station', tipGround: 'ผิวดิน', tipDepth: 'ความลึก', tipDist: 'ระยะ',
      paramsOf: (rs) => `ข้อมูลหน้าตัด · RS ${rs}`, paramsHint: (f) => `แก้ค่าในไฟล์ ${f} แล้วกด “คำนวณ”`,
      lenL: 'ระยะถึงหน้าตัดถัดไป LOB', lenC: 'ระยะ Channel', lenR: 'ระยะ ROB', bankL: 'Left bank sta', bankR: 'Right bank sta', cnt: 'Contraction', exp: 'Expansion',
      nAt: (s) => `n @ ${s}`, mannTitle: "ค่า Manning's n (เริ่มที่ station)", seTitle: 'Station / Elevation',
      fileVal: (v) => `ค่าในไฟล์: ${v}`, badNum: (k) => `${k} ต้องเป็นตัวเลขที่ถูกต้อง`,
      tblTitle: 'ผลสรุปทุกหน้าตัด (Profile Output Table)', tHint: (p) => `Profile: ${p} · คลิกแถวเพื่อเลือกหน้าตัด`, csv: '⭳ CSV',
      thNotes: 'หมายเหตุ',
      filesTitle: 'ไฟล์ของโปรเจกต์', filesHint: 'จุดสีบนแท็บ = มีค่าที่แก้ในหน้านี้ · ปุ่มดาวน์โหลดจะบันทึกไฟล์ที่แก้แล้ว',
      fDerived: 'steady flow ที่สร้างจากไฟล์ unsteady (peak / mean / min ของ hydrograph ต้นน้ำ)', fromU: (f) => `อัตราการไหลจาก ${f}: peak / ค่าเฉลี่ย / ต่ำสุดของ flow hydrograph`,
      copy: 'คัดลอก', download: 'ดาวน์โหลด', copied: 'คัดลอกแล้ว', fEdited: 'มีค่าที่แก้ในหน้านี้', fAsLoaded: 'ตามไฟล์ที่โหลด', fUnused: 'ไม่ได้ใช้ใน plan นี้',
      methodsTitle: 'วิธีคำนวณ',
      methods: `<div><b>Energy equation (standard step)</b>WS₂ + α₂V₂²/2g = WS₁ + α₁V₁²/2g + hₑ คำนวณทีละหน้าตัด หาคำตอบด้วย secant/regula falsi จนคลาดเคลื่อนน้อยกว่า 0.0003 m (0.001 ft)</div>
        <div><b>Energy loss</b>hₑ = L·S̄f + C·|α₂V₂²/2g − α₁V₁²/2g| · L ถ่วงน้ำหนักด้วยอัตราการไหลใน LOB/Channel/ROB · S̄f = ((Q₁+Q₂)/(K₁+K₂))² (average conveyance)</div>
        <div><b>Conveyance</b>K = (1/n)·A·R^⅔ (SI) หรือ 1.486/n (English) · แบ่ง overbank ตามจุดเปลี่ยนค่า n · channel ใช้ composite n = (ΣPᵢnᵢ^1.5/P)^⅔ · α จาก ΣKᵢ³/Aᵢ²</div>
        <div><b>Critical depth</b>หาจุดต่ำสุดของ specific energy ด้วยวิธี parabolic ของ HEC-RAS · หน้าตัดที่มี levee หรือ ineffective flow area (หรือเมื่อ plan เลือก multiple critical depth search) จะค้นหาจุดต่ำสุดทุกจุดแล้วเลือก · ถ้าหาคำตอบ subcritical ไม่ได้จะใช้ critical depth และแจ้งเตือน เหมือน HEC-RAS</div>
        <div><b>Mixed flow</b>คำนวณ subcritical จากท้ายน้ำ และ supercritical จากต้นน้ำ ที่หน้าตัดที่ supercritical มี specific force มากกว่า จะใช้ผล supercritical ตำแหน่งที่เปลี่ยนกลับเป็น subcritical คือ hydraulic jump</div>
        <div><b>Junction</b>สมดุล energy ข้าม junction ตามความยาว junction · จุดที่ลำน้ำแยก ใช้สายที่มี specific force มากกว่า · split flow optimization ปรับอัตราการไหลจน energy ต้นสายทั้งสองเท่ากัน · reach ที่ไม่มีข้อมูลการไหลจะใช้ผลรวมจาก reach ต้นน้ำ</div>
        <div><b>ฝายและฝายด้านข้าง</b>Q = C·L·H^1.5 ตามแนวสันฝาย ลดลงเมื่อท้ายน้ำท่วมสันฝาย · ฝายด้านข้างดึงน้ำออกจากลำน้ำเมื่อ plan เลือก optimize โดยคำนวณซ้ำจนระดับน้ำกับปริมาณน้ำล้นตรงกัน</div>
        <div><b>ท่อลอด</b>สมการ FHWA (HDS-5) ของ inlet control เทียบกับ outlet control ใช้ค่า energy ที่สูงกว่า · น้ำที่ล้นถนนคิดเป็นฝาย</div>
        <div><b>สะพาน</b>energy, momentum หรือ Yarnell ตามที่ไฟล์เลือก · เมื่อน้ำแตะท้องสะพานใช้ pressure และ weir flow ถ้าไฟล์เลือกไว้</div>`,
      emptyRun: 'กด “คำนวณ” เพื่อดูผล', pending: 'มีค่าที่แก้ไข กด “คำนวณ” เพื่ออัปเดตผล',
      running: 'กำลังคำนวณ…', done: (ms, p, n) => `✓ คำนวณเสร็จใน ${ms} ms · ${p} profile · ${n} หน้าตัด`, failed: '✕ คำนวณไม่สำเร็จ',
      errTitle: 'เกิดข้อผิดพลาด:', noProject: 'ไม่พบไฟล์ geometry (.g##) ในไฟล์ที่เลือก', unsteady: (p) => `Plan ${p} เป็น unsteady flow ซึ่งยังไม่รองรับ จะใช้ steady flow file แรกแทน`, noFlow: 'ไม่พบไฟล์ steady flow (.f##)', noXS: (f) => `ไฟล์ ${f} ไม่มีหน้าตัด (cross section)`,
      kUpWs: (rs) => `ระดับน้ำต้นน้ำสุด · RS ${rs}`, kUpS: (d, u) => `ลึก ${d} ${u} จากท้องน้ำ`,
      kVmax: 'ความเร็วสูงสุดในลำน้ำ', kVmaxS: (rs, r) => `ที่ RS ${rs} · ${r}`,
      kFr: 'Froude number', kFrS: (a, b) => `ต่ำสุด ${a} · สูงสุด ${b}`,
      kWarn: 'คำเตือน', kWarnS: (c, j) => `ใช้ critical depth ${c} หน้าตัด${j ? ` · hydraulic jump ${j} จุด` : ''}`, kWarnNone: 'ไม่มีหน้าตัดที่ต้องใช้ critical depth',
      kOver: 'น้ำล้นตลิ่ง', kOverS: (n, all) => `${n} จาก ${all} หน้าตัด ระดับน้ำสูงกว่าตลิ่ง`,
      notes: { crit: 'ใช้ critical depth', jump: 'hydraulic jump', superCtl: 'supercritical', junction: (j) => `junction ${j}`, noBC: 'ไม่มี BC ท้ายน้ำ ใช้ critical', bc: (h) => `BC: ${h}`, noBal: 'energy ไม่สมดุลภายในจำนวนรอบ ใช้ค่าที่คลาดน้อยที่สุด', noBalCrit: 'energy ไม่สมดุล ใช้ critical depth',
        struct: (n) => { const i = n.info, q = (v) => fAuto(v) + ' ' + UNITS[OUT.units].q, sub = i.sub > 0 ? ` · submergence ${fx(i.sub, 2)}` : '';
          return i.kind === 'weir' ? `ฝาย RS ${n.rs}${sub}` : i.kind === 'lateral' ? `ฝายด้านข้าง RS ${n.rs}: ออก ${q(i.Q)}`
            : i.kind === 'culvert' ? `ท่อลอด RS ${n.rs}: ควบคุมที่ทาง${i.groups.some(g => g.inlet) ? 'เข้า' : 'ออก'}${i.Qw > 0 ? ` · ล้นถนน ${q(i.Qw)}${sub}` : ''}`
              : `สะพาน RS ${n.rs}: ${BR_METHOD[i.method]}${i.Qw > 0 ? ` · ล้นถนน ${q(i.Qw)}${sub}` : ''}`; } },
      warnLatIdle: (rs) => `ฝายด้านข้าง RS ${rs}: plan ไม่ได้เลือก optimize (Optimized Weir) จึงไม่ลดอัตราการไหลในลำน้ำ เหมือน HEC-RAS`,
      warnLatOpt: (p) => `ฝายด้านข้าง (${p}): ปรับอัตราการไหลแล้วยังไม่ลงตัว ผลที่ได้เป็นค่าโดยประมาณ`,
      warnBridgeSuper: (rs) => `สะพาน RS ${rs}: ยังไม่คำนวณการไหลแบบ supercritical ผ่านสะพาน โพรไฟล์ supercritical จะเริ่มใหม่จาก critical depth ที่ท้ายสะพาน`,
      warnSkipped: (n, k) => `ข้ามโครงสร้าง ${n} รายการ (${k}) ซึ่งยังไม่รองรับ ผลบริเวณโครงสร้างจะต่างจาก HEC-RAS`,
      warnSplit: (j, p) => `Junction ${j} (${p}): ปรับอัตราการไหลแล้ว energy ของสองสายยังไม่เท่ากัน ผลที่ได้คือค่าที่ใกล้ที่สุด`,
      warnSplitSkip: (n) => `Junction ${n}: ปรับ split flow ไม่ได้ (รองรับเฉพาะจุดที่แยกเป็น 2 สาย และ flow regime แบบ subcritical หรือ mixed) จึงใช้อัตราการไหลตามไฟล์`,
      split: (n) => `Split flow · ${n}`, splitFile: 'ตามไฟล์ flow', splitOpt: 'ปรับให้ energy เท่ากัน',
      block: 'Blocked obstruction', levee: 'Levee', leveeOver: 'น้ำล้นแล้ว', structs: 'โครงสร้าง', structKind: { 2: 'ท่อลอด', 3: 'สะพาน', 5: 'ฝาย', 6: 'ฝายด้านข้าง' },
      warnJunc: (n) => `Junction ${n} ตั้งให้ใช้วิธี momentum ซึ่งยังไม่รองรับ จึงคำนวณด้วยวิธี energy แทน`,
      detail: 'ผลที่หน้าตัด', dQ: 'Q (LOB / Ch / ROB)', dA: 'Flow area (LOB / Ch / ROB)', dAlpha: 'Alpha', dHv: 'Vel head', dSf: 'E.G. slope', dTw: 'Top width', dVavg: 'Vel total', dK: 'Conveyance',
      projTip: 'เลือกโปรเจกต์ตัวอย่าง', uploaded: (n) => `${n} (อัปโหลด)`, resetDone: 'คืนค่าตามไฟล์แล้ว', loadFail: (e) => `อ่านไฟล์ไม่ได้: ${e}`,
    },
    en: {
      darkMode: 'Dark mode',
      lede: 'Reads HEC-RAS text project files (.prj, geometry .g01, steady flow .f01 or unsteady flow .u01, plan .p01) and computes 1D steady water surface profiles with the standard step method, in the browser. Files are read on your computer and never uploaded. Pick a sample project from the menu below, or upload your own project folder or drag its files onto this page.',
      notice: '<b>Computed by this page\'s own engine, not by HEC-RAS.</b> The engine is a JavaScript re-implementation of the HEC-RAS Hydraulic Reference Manual, checked against HEC-RAS 7.0.2: for steady flow in open channels (junctions, flow splits, ineffective flow areas, levees and blocked obstructions included) water surfaces agree to about 1–2 mm, except at some sections at critical depth, which can differ by a few centimetres. Weirs, culverts, bridges and lateral weirs agree to about 2 cm in test models. What is not supported yet (gates, WSPRO, skewed structures and others) is skipped with a warning, and profiles made from an unsteady flow file are steady computations, not unsteady results. Check results against HEC-RAS before relying on them (see tools/verify.js).',
      upFiles: '⭱ Upload files', upFilesTip: 'Choose .prj .g01 .f01 .p01 files',
      upFolder: '⭱ Upload folder', upFolderTip: 'Choose a whole HEC-RAS project folder',
      run: '▶ Compute', reset: 'Reset to files',
      setupTitle: 'Run setup', regime: 'Flow regime', profile: 'Profile shown', qScale: 'Flow multiplier (%)',
      dateLbl: 'Profile at a chosen date',
      simInfo: (a, b, n, iv, c, d) => `Simulation window ${a} – ${b} · hydrograph of ${n} values every ${iv} (${c} – ${d})`,
      regimes: { sub: 'Subcritical', super: 'Supercritical', mixed: 'Mixed' },
      unitsInfo: (u, n, r) => `${u === 'SI' ? 'SI units (m, m³/s)' : 'English units (ft, cfs)'} · ${n} cross sections · ${r} reach${r > 1 ? 'es' : ''}`,
      flowTitle: 'Steady flow data', flowHint: 'A flow applies from its station down to the next flow change',
      bcTitle: 'Boundary conditions', bcHintSub: 'Subcritical uses downstream boundaries only', bcHintSup: 'Supercritical uses upstream boundaries · Mixed uses both',
      bcDn: 'Downstream', bcUp: 'Upstream',
      bcTypes: { none: '— none', known: 'Known WS', critical: 'Critical depth', normal: 'Normal depth (slope)' },
      bcVal: { known: 'Water surface', normal: 'Slope' },
      dropHere: 'Drag HEC-RAS project files or a folder here',
      netTitle: 'River schematic', netHint: 'Click a cross section to see it · wheel/drag to zoom and pan · double-click empty space to fit',
      listView: 'List view', listHint: 'Type an RS to search · filter by reach · click or press ↑ ↓ to see the section',
      listSearch: 'Search river station…', listKind: 'Filter by reach', listAll: (n) => `All reaches (${n})`,
      listCount: (n, all, u) => `Showing ${n} of ${all} sections · numbers = water surface (${u})`, listNone: 'No section matches the search',
      zIn: 'Zoom in', zOut: 'Zoom out', zSel: 'Zoom to the selected section', zFit: 'Enlarge the schematic', zShrink: 'Restore the schematic size',
      prevXs: 'Previous', nextXs: 'Next', prevXsT: 'Previous cross section (upstream) · ← key', nextXsT: 'Next cross section (downstream) · → key', pickXs: 'Choose cross section', xsPos: (i, n) => `${i} / ${n}`,
      legXs: 'Cross section', legSuper: 'Fr > 1', legCrit: 'Critical depth used',
      xsKind: (r, rc) => `${r} · ${rc}`, xsName: (rs) => `River Sta ${rs}`,
      ineff: 'Ineffective flow area', ineffPerm: 'permanent', ineffOff: 'water above it, so it carries flow',
      ground: 'Ground', ws: 'Water surface', eg: 'Energy grade', crit: 'Critical WS', bank: 'Bank station', otherWs: 'Other profiles',
      pfTitle: 'Water surface profile', pfHint: 'x = main channel distance from the reach end · flow runs right to left · click to pick a section · wheel to zoom (Shift: vertical) · drag to pan · double-click for the whole reach', pzAll: 'Whole reach',
      bed: 'Bed (Min Ch El)', lob: 'Left bank', rob: 'Right bank', jump: 'Hydraulic jump',
      tipSta: 'Station', tipGround: 'Ground', tipDepth: 'Depth', tipDist: 'Distance',
      paramsOf: (rs) => `Cross section data · RS ${rs}`, paramsHint: (f) => `Edits change ${f}; press “Compute”`,
      lenL: 'Downstream length LOB', lenC: 'Length Channel', lenR: 'Length ROB', bankL: 'Left bank sta', bankR: 'Right bank sta', cnt: 'Contraction', exp: 'Expansion',
      nAt: (s) => `n @ ${s}`, mannTitle: "Manning's n (starting station)", seTitle: 'Station / Elevation',
      fileVal: (v) => `File value: ${v}`, badNum: (k) => `${k} must be a valid number`,
      tblTitle: 'Profile output table', tHint: (p) => `Profile: ${p} · click a row to select the section`, csv: '⭳ CSV',
      thNotes: 'Notes',
      filesTitle: 'Project files', filesHint: 'A dot on a tab = edited on this page · Download saves the edited file',
      fDerived: 'Steady flow built from the unsteady file (peak / mean / min of the inflow hydrograph)', fromU: (f) => `flows from ${f}: peak / mean / min of the flow hydrograph`,
      copy: 'Copy', download: 'Download', copied: 'Copied', fEdited: 'Edited on this page', fAsLoaded: 'As loaded', fUnused: 'Not used by this plan',
      methodsTitle: 'Methods',
      methods: `<div><b>Energy equation (standard step)</b>WS₂ + α₂V₂²/2g = WS₁ + α₁V₁²/2g + hₑ, section by section, solved with secant/regula falsi to 0.0003 m (0.001 ft).</div>
        <div><b>Energy loss</b>hₑ = L·S̄f + C·|α₂V₂²/2g − α₁V₁²/2g| · L weighted by the LOB/channel/ROB flows · S̄f = ((Q₁+Q₂)/(K₁+K₂))² (average conveyance).</div>
        <div><b>Conveyance</b>K = (1/n)·A·R^⅔ (SI) or 1.486/n (English) · overbanks split at n-value breaks · channel uses composite n = (ΣPᵢnᵢ^1.5/P)^⅔ · α from ΣKᵢ³/Aᵢ².</div>
        <div><b>Critical depth</b>Minimum specific energy by HEC-RAS's parabolic method; sections with levees or ineffective flow areas (or a plan with the multiple critical depth search) are searched for every minimum. When no subcritical answer exists the section defaults to critical depth with a warning, as HEC-RAS does.</div>
        <div><b>Mixed flow</b>Subcritical from downstream and supercritical from upstream; where the supercritical solution carries more specific force it controls. The section where it turns subcritical again marks a hydraulic jump.</div>
        <div><b>Junctions</b>Energy balance across the junction over its length; at a flow split, with the branch of the greater specific force. Split flow optimization moves flow between the branches until their energies agree. Reaches without flow data take the sum of the reaches flowing in.</div>
        <div><b>Weirs and lateral weirs</b>Q = C·L·H^1.5 along the crest, reduced when the tailwater submerges it. A lateral weir takes water out of the river where the plan optimizes it, repeated until water levels and overflow agree.</div>
        <div><b>Culverts</b>FHWA (HDS-5) inlet control against outlet control, the higher energy governs. Water over the road is weir flow.</div>
        <div><b>Bridges</b>Energy, momentum or Yarnell as the file selects; pressure and weir flow once the water reaches the low chord, if the file selects them.</div>`,
      emptyRun: 'Press “Compute” to see results', pending: 'Inputs changed. Press “Compute” to update',
      running: 'Computing…', done: (ms, p, n) => `✓ Computed in ${ms} ms · ${p} profile${p > 1 ? 's' : ''} · ${n} sections`, failed: '✕ Computation failed',
      errTitle: 'Error:', noProject: 'No geometry file (.g##) among the chosen files', unsteady: (p) => `Plan ${p} is an unsteady flow plan, which is not supported; the first steady flow file is used instead`, noFlow: 'No steady flow file (.f##) found', noXS: (f) => `${f} has no cross sections`,
      kUpWs: (rs) => `Upstream water surface · RS ${rs}`, kUpS: (d, u) => `${d} ${u} above the bed`,
      kVmax: 'Max channel velocity', kVmaxS: (rs, r) => `at RS ${rs} · ${r}`,
      kFr: 'Froude number', kFrS: (a, b) => `min ${a} · max ${b}`,
      kWarn: 'Warnings', kWarnS: (c, j) => `critical depth at ${c} section${c === 1 ? '' : 's'}${j ? ` · ${j} hydraulic jump${j > 1 ? 's' : ''}` : ''}`, kWarnNone: 'No section defaulted to critical depth',
      kOver: 'Overbank flow', kOverS: (n, all) => `${n} of ${all} sections above a bank`,
      notes: { crit: 'critical depth', jump: 'hydraulic jump', superCtl: 'supercritical', junction: (j) => `junction ${j}`, noBC: 'no downstream BC, critical used', bc: (h) => `BC: ${h}`, noBal: 'no energy balance within the trials, minimum-error WS used', noBalCrit: 'no energy balance, critical depth used',
        struct: (n) => { const i = n.info, q = (v) => fAuto(v) + ' ' + UNITS[OUT.units].q, sub = i.sub > 0 ? ` · submergence ${fx(i.sub, 2)}` : '';
          return i.kind === 'weir' ? `weir RS ${n.rs}${sub}` : i.kind === 'lateral' ? `lateral weir RS ${n.rs}: ${q(i.Q)} out`
            : i.kind === 'culvert' ? `culvert RS ${n.rs}: ${i.groups.some(g => g.inlet) ? 'inlet' : 'outlet'} control${i.Qw > 0 ? ` · ${q(i.Qw)} over the road${sub}` : ''}`
              : `bridge RS ${n.rs}: ${BR_METHOD[i.method]}${i.Qw > 0 ? ` · ${q(i.Qw)} over the road${sub}` : ''}`; } },
      warnLatIdle: (rs) => `Lateral weir RS ${rs}: not optimized in the plan (Optimized Weir), so no flow is taken out of the river, as in HEC-RAS`,
      warnLatOpt: (p) => `Lateral weirs (${p}): the flow split has not settled; the result is approximate`,
      warnBridgeSuper: (rs) => `Bridge RS ${rs}: supercritical flow through bridges is not computed; the supercritical profile starts again from critical depth below it`,
      warnSkipped: (n, k) => `${n} structure${n > 1 ? 's' : ''} skipped (${k}), not supported yet; results near them will differ from HEC-RAS`,
      warnSplit: (j, p) => `Junction ${j} (${p}): the energies of the two branches still differ after the flow optimization; the closest split is shown`,
      warnSplitSkip: (n) => `Junction ${n}: split flow not optimized (needs two branches and the subcritical or mixed regime); the flows of the file are used`,
      split: (n) => `Split flow · ${n}`, splitFile: 'As in the flow file', splitOpt: 'Optimize to equal energy',
      block: 'Blocked obstruction', levee: 'Levee', leveeOver: 'overtopped', structs: 'Structure', structKind: { 2: 'Culvert', 3: 'Bridge', 5: 'Weir', 6: 'Lateral weir' },
      warnJunc: (n) => `Junction ${n} is set to the momentum method, which is not supported yet; it is computed with the energy method`,
      detail: 'Section output', dQ: 'Q (LOB / Ch / ROB)', dA: 'Flow area (LOB / Ch / ROB)', dAlpha: 'Alpha', dHv: 'Vel head', dSf: 'E.G. slope', dTw: 'Top width', dVavg: 'Vel total', dK: 'Conveyance',
      projTip: 'Choose a sample project', uploaded: (n) => `${n} (uploaded)`, resetDone: 'Reset to files', loadFail: (e) => `Could not read files: ${e}`,
    },
  };
  Object.assign(I18N.th, {
    hecBtn: '⭱ ผล HEC-RAS', hecTip: 'โหลดผลที่ HEC-RAS คำนวณไว้ มาเทียบกับผลของหน้านี้: ไฟล์ .p##.hdf หรือตาราง Profile Output Table (.csv .txt)',
    hecLbl: 'ผล HEC-RAS ที่ใช้เทียบ', hecNone: 'ยังไม่ได้โหลด', hecOff: 'เอาออก', hecRun: 'กด “คำนวณ” เพื่อเทียบ',
    hecInfo: (n, N, f) => `${f} · ตรงกัน ${n} จาก ${N} แถว`, hecOrder: 'ชื่อ profile ไม่ตรงกัน จึงจับคู่ตามลำดับ', hecMiss: (l) => `ไม่มี profile นี้ที่นี่: ${l}`,
    hecStale: 'มีค่าที่แก้ในหน้านี้ ผล HEC-RAS เป็นของโมเดลก่อนแก้', hecNoMatch: 'ไม่มีหน้าตัดและ profile ที่ตรงกับโมเดลนี้',
    hecErr: { hdfUnsteady: 'ไฟล์ HDF นี้เป็นผล unsteady ตอนนี้อ่านได้เฉพาะผล steady', hdfNoSteady: 'ไม่พบผล steady ในไฟล์ HDF นี้ (ให้ HEC-RAS คำนวณ plan นี้ก่อน)', units: 'หน่วยของผล HEC-RAS ไม่ตรงกับโปรเจกต์' },
    kHec: 'ต่างจาก HEC-RAS สูงสุด', kHecS: (rs, p, n) => `W.S. ที่ RS ${rs} · ${p} · เทียบ ${n} ค่า`,
    showHint: 'กดชื่อ profile เพื่อแสดงหรือซ่อนในกราฟ', cmpWith: 'เทียบกับ profile', cmpNone: '— ไม่เทียบ —',
    edit: 'แก้จุดหน้าตัด', editHint: 'ลากจุดเพื่อย้าย · ดับเบิลคลิกเพื่อเพิ่มจุด · เลือกจุดแล้วกด Delete เพื่อลบ', undo: '↶ ย้อนกลับ', delXs: 'ลบหน้าตัดนี้', insXs: 'แทรกถัดไปทางท้ายน้ำ (จำนวน)', insGo: 'แทรก',
    fillXs: 'แทรกทั้ง reach ให้ห่างไม่เกิน', secTools: 'เพิ่ม / ลบหน้าตัด', delPt: 'ลบจุด', addPt: 'เพิ่มจุดถัดไป',
    madeXs: (n) => `เพิ่ม ${n} หน้าตัด (ชื่อลงท้ายด้วย *)`, fillNone: 'ทุกช่วงห่างไม่เกินค่านี้อยู่แล้ว', fillSkip: (n) => `ข้าม ${n} ช่วงที่มีโครงสร้าง`, goneXs: (rs) => `ลบ RS ${rs} แล้ว`,
    lost: (l) => `ไม่ได้แทรก ${l.map(k => ({ ineff: 'ineffective flow area', block: 'blocked obstruction', levee: 'levee' }[k])).join(', ')} เพราะสองหน้าตัดมีไม่เหมือนกัน ควรตรวจและเพิ่มใน HEC-RAS`,
    editErr: { fewPoints: () => 'หน้าตัดต้องมีอย่างน้อย 3 จุด', manyPoints: () => 'หน้าตัดมีได้ไม่เกิน 500 จุด', badPoint: () => 'ค่าจุดต้องเป็นตัวเลข', order: () => 'station ต้องเรียงจากซ้ายไปขวา', bankPoint: (b) => `จุดที่ station ${b} เป็นตลิ่ง ย้ายตลิ่งไปจุดอื่นก่อนแล้วจึงลบ`,
      banks: () => 'ตลิ่งซ้ายต้องอยู่ซ้ายของตลิ่งขวา', outside: () => 'จุดใหม่ต้องอยู่ระหว่างปลายหน้าตัด', lastTwo: () => 'reach ต้องมีอย่างน้อย 2 หน้าตัด', struct: (rs) => `มีโครงสร้าง RS ${rs} อยู่ติดกัน จึงเพิ่มหรือลบหน้าตัดตรงนี้ไม่ได้`,
      noNext: () => 'ไม่มีหน้าตัดถัดไปทางท้ายน้ำ', noLength: () => 'ระยะถึงหน้าตัดถัดไปเป็น 0', rs: () => 'ตั้งชื่อ River Station ระหว่างสองหน้าตัดนี้ไม่ได้', badDist: () => 'ระยะห่างต้องมากกว่า 0', tooMany: (n) => `จะได้หน้าตัดใหม่ ${n} หน้าตัด มากเกินไป ใช้ระยะที่ห่างขึ้น`, badCount: () => 'จำนวนต้องเป็น 1–50' },
    lyFlood: 'ขอบเขตน้ำ', lyBank: 'แนวตลิ่ง', noCut: 'ไฟล์ไม่มีพิกัดหน้าตัด (GIS cut line) ตำแหน่งหน้าตัดเป็นค่าประมาณตามระยะ', floodTip: 'ขอบนอกสุดของน้ำที่แต่ละหน้าตัด ลากเส้นตรงถึงกัน ไม่ใช่แผนที่น้ำท่วมจากภูมิประเทศ',
    wTitle: 'คำเตือนรายหน้าตัด', wHint: (n, m) => `${n} จาก ${m} หน้าตัด`, wNone: 'ไม่มีคำเตือน', wWhat: 'คำเตือน', wAll: 'ทุก profile',
    checks: { divided: (v) => `น้ำแยกเป็น ${v} ส่วน (divided flow)`, kRatio: (v) => `อัตราส่วน conveyance กับหน้าตัดถัดไป ${fx(v, 2)} อยู่นอกช่วง 0.7–1.4 อาจต้องแทรกหน้าตัด`, dHv: (v) => `velocity head เปลี่ยน ${fx(v, 2)} ${UNITS[OUT.units].len} ถึงหน้าตัดถัดไป อาจต้องแทรกหน้าตัด`, eLoss: (v) => `energy loss ${fx(v, 2)} ${UNITS[OUT.units].len} ถึงหน้าตัดถัดไป อาจต้องแทรกหน้าตัด`, over: (v) => `น้ำสูงกว่าตลิ่ง ${fx(v, 2)} ${UNITS[OUT.units].len}` },
    xlsx: '⭳ Excel', pdf: '⭳ PDF', pdfXs: 'PDF รวมกราฟทุกหน้าตัด', pdfTip: 'เปิดหน้าต่างพิมพ์ของเบราว์เซอร์ เลือก “Save as PDF”', repTitle: 'รายงานผลการคำนวณ steady flow', repBy: 'คำนวณด้วย HEC-RAS Web Runner ซึ่งไม่ใช่ HEC-RAS ควรตรวจผลกับ HEC-RAS ก่อนใช้งานจริง', repAt: 'วันที่', repEdited: 'มีค่าที่แก้จากไฟล์เดิม', repPend: 'ผลนี้คำนวณก่อนการแก้ไขล่าสุด',
    shInfo: 'ข้อมูลโมเดล', shRes: 'ผลการคำนวณ', shWarn: 'คำเตือน', shHec: 'เทียบ HEC-RAS',
  });
  Object.assign(I18N.en, {
    hecBtn: '⭱ HEC-RAS results', hecTip: 'Load results computed by HEC-RAS to compare with this page: a .p##.hdf file or a Profile Output Table (.csv .txt)',
    hecLbl: 'HEC-RAS results to compare', hecNone: 'none loaded', hecOff: 'Remove', hecRun: 'press “Compute” to compare',
    hecInfo: (n, N, f) => `${f} · ${n} of ${N} rows matched`, hecOrder: 'profile names differ, matched by order', hecMiss: (l) => `profiles not here: ${l}`,
    hecStale: 'values were edited on this page; the HEC-RAS results are for the model before the edits', hecNoMatch: 'no section and profile matches this model',
    hecErr: { hdfUnsteady: 'This HDF file holds unsteady results; only steady results can be read for now', hdfNoSteady: 'No steady results in this HDF file (compute the plan in HEC-RAS first)', units: 'The HEC-RAS results use other units than the project' },
    kHec: 'Largest difference to HEC-RAS', kHecS: (rs, p, n) => `W.S. at RS ${rs} · ${p} · ${n} values compared`,
    showHint: 'click a profile name to show or hide it', cmpWith: 'Compare with profile', cmpNone: '— none —',
    edit: 'Edit points', editHint: 'Drag a point to move it · double-click to add one · select one and press Delete to remove it', undo: '↶ Undo', delXs: 'Delete this section', insXs: 'Insert downstream of it (number)', insGo: 'Insert',
    fillXs: 'Insert along the reach, at most', secTools: 'Add / delete sections', delPt: 'Delete point', addPt: 'Add a point after it',
    madeXs: (n) => `${n} section${n > 1 ? 's' : ''} added (names end in *)`, fillNone: 'All sections are already within this distance', fillSkip: (n) => `${n} gap${n > 1 ? 's' : ''} with a structure skipped`, goneXs: (rs) => `RS ${rs} deleted`,
    lost: (l) => `Not interpolated: ${l.map(k => ({ ineff: 'ineffective flow areas', block: 'blocked obstructions', levee: 'levees' }[k])).join(', ')}, since the two sections differ in them. Check and add them in HEC-RAS`,
    editErr: { fewPoints: () => 'A section needs at least 3 points', manyPoints: () => 'A section holds at most 500 points', badPoint: () => 'Points must be numbers', order: () => 'Stations must increase from left to right', bankPoint: (b) => `The point at station ${b} is a bank station; move the bank to another point before deleting it`,
      banks: () => 'The left bank must be left of the right bank', outside: () => 'A new point must lie between the ends of the section', lastTwo: () => 'A reach needs at least 2 sections', struct: (rs) => `Structure RS ${rs} is next to it; sections cannot be added or deleted here`,
      noNext: () => 'There is no section downstream', noLength: () => 'The length to the next section is 0', rs: () => 'No river station name fits between these two sections', badDist: () => 'The distance must be above 0', tooMany: (n) => `This would make ${n} new sections, too many; use a larger distance`, badCount: () => 'The number must be 1–50' },
    lyFlood: 'Water extent', lyBank: 'Bank lines', noCut: 'The file has no section coordinates (GIS cut lines); sections are placed by their distances', floodTip: 'Outermost water edge at each section, joined by straight lines; not a flood map from terrain',
    wTitle: 'Warnings by section', wHint: (n, m) => `${n} of ${m} sections`, wNone: 'No warnings', wWhat: 'Warning', wAll: 'all profiles',
    checks: { divided: (v) => `divided flow (${v} parts)`, kRatio: (v) => `conveyance ratio to the next section ${fx(v, 2)}, outside 0.7–1.4; more sections may be needed`, dHv: (v) => `velocity head changes by ${fx(v, 2)} ${UNITS[OUT.units].len} to the next section; more sections may be needed`, eLoss: (v) => `energy loss of ${fx(v, 2)} ${UNITS[OUT.units].len} to the next section; more sections may be needed`, over: (v) => `water ${fx(v, 2)} ${UNITS[OUT.units].len} above a bank` },
    xlsx: '⭳ Excel', pdf: '⭳ PDF', pdfXs: 'PDF with every section chart', pdfTip: 'Opens the print dialog of the browser; choose “Save as PDF”', repTitle: 'Steady flow results', repBy: 'Computed with HEC-RAS Web Runner, which is not HEC-RAS. Check results against HEC-RAS before relying on them.', repAt: 'Date', repEdited: 'values edited from the files', repPend: 'computed before the latest edits',
    shInfo: 'Model', shRes: 'Results', shWarn: 'Warnings', shHec: 'HEC-RAS',
  });
  const BR_METHOD = { energy: 'energy', momentum: 'momentum', yarnell: 'Yarnell', pressure: 'pressure flow', pressureWeir: 'pressure + weir' };
  let LANG = store.get('ras-lang') === 'en' ? 'en' : 'th';
  const t = (k, ...a) => { const v = I18N[LANG][k] ?? I18N.en[k] ?? k; return typeof v === 'function' ? v(...a) : v; };

  function applyStatic() {
    document.documentElement.lang = LANG;
    document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
    document.querySelectorAll('[data-i18n-html]').forEach(el => { el.innerHTML = t(el.dataset.i18nHtml); });
    document.querySelectorAll('[data-i18n-title]').forEach(el => { el.title = t(el.dataset.i18nTitle); });
    document.querySelectorAll('[data-i18n-ph]').forEach(el => { el.placeholder = t(el.dataset.i18nPh); });
    document.querySelectorAll('[data-i18n-aria]').forEach(el => { el.setAttribute('aria-label', t(el.dataset.i18nAria)); });
    $('lang-th').setAttribute('aria-pressed', LANG === 'th');
    $('lang-en').setAttribute('aria-pressed', LANG === 'en');
    syncNetMode();
  }
  function setLang(l) { LANG = l; store.set('ras-lang', l); applyStatic(); renderProjects(); if (P) { renderSetup(); renderAll(); renderStatus(); } }
  $('lang-th').addEventListener('click', () => setLang('th'));
  $('lang-en').addEventListener('click', () => setLang('en'));

  // ---------- theme ----------
  const isDark = () => { const d = document.documentElement.dataset.theme; return d ? d === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; };
  const syncTheme = () => $('theme').setAttribute('aria-checked', isDark());
  $('theme').addEventListener('click', () => { const next = isDark() ? 'light' : 'dark'; document.documentElement.dataset.theme = next; store.set('ras-theme', next); syncTheme(); });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', syncTheme);
  syncTheme();

  // ---------- number formatting ----------
  const fx = (v, d = 2) => Number.isFinite(v) ? v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—';
  const fAuto = (v) => !Number.isFinite(v) ? '—' : v === 0 ? '0' : Math.abs(v) >= 1000 ? fx(v, 0) : Math.abs(v) >= 100 ? fx(v, 1) : Math.abs(v) >= 1 ? fx(v, 2) : fx(v, 3);
  const fSign = (v) => !Number.isFinite(v) ? '—' : Math.abs(v) < 0.0005 ? fx(0, 3) : (v > 0 ? '+' : '−') + fx(Math.abs(v), 3);
  const fSlope = (v) => Number.isFinite(v) ? v.toExponential(2).replace('e', 'E') : '—';
  const UNITS = { SI: { len: 'm', q: 'm³/s', v: 'm/s', a: 'm²', k: 'm³/s' }, EN: { len: 'ft', q: 'cfs', v: 'ft/s', a: 'ft²', k: 'cfs' } };

  // ---------- state ----------
  let P = null;          // loaded project: { name, files, prj, plans, geoms, flows }
  let S = null;          // scenario: { plan, geomExt, flowExt, regime, G, F, prof, scale }
  let OUT = null;        // results of the last computation
  let status = 'idle', runInfo = null, runError = null;
  let sel = null;        // { k: reach key, i: section index }
  let curFile = null;
  let HRES = {};         // HEC-RAS results by plan: { rows, file }
  let HM = null;         // HRES of the plan matched with OUT
  let UNDO = [];         // geometry before each edit
  const ED = { on: false, pt: -1, view: null, msg: '' }; // point editor

  function showError(msg) { const e = $('err'); if (!msg) { e.hidden = true; return; } e.innerHTML = `<span>✕</span><span><b>${esc(t('errTitle'))}</b> ${esc(msg)}</span>`; e.hidden = false; }

  // ---------- project loading ----------
  function buildProject(files, name) {
    const names = Object.keys(files);
    // a folder may hold GIS projection .prj files too: the RAS one has "Proj Title="
    const prjName = names.find(n => /\.prj$/i.test(n) && /^Proj Title=/m.test(files[n]));
    const prj = prjName ? R.readPrj(files[prjName]) : { title: name, units: 'SI', geoms: [], flows: [], plans: [], currentPlan: null };
    const stem = prjName ? prjName.replace(/\.prj$/i, '') : null;
    const byExt = {};
    for (const n of names) {
      const e = R.extOf(n); if (!e) continue;
      const own = stem && n.replace(/\.[a-z]\d\d$/i, '') === stem;
      if (!byExt[e] || own) byExt[e] = n;
    }
    const exts = Object.keys(byExt).sort();
    const geoms = exts.filter(e => e[0] === 'g').map(e => ({ ext: e, file: byExt[e], title: (/^Geom Title=(.*)$/m.exec(files[byExt[e]]) || [])[1] || e }));
    const flows = exts.filter(e => e[0] === 'f' || e[0] === 'u').map(e => ({ ext: e, file: byExt[e], unsteady: e[0] === 'u', title: ((/^Flow Title=(.*)$/m.exec(files[byExt[e]]) || [])[1] || e) + (e[0] === 'u' ? ' (unsteady → steady)' : '') }));
    let plans = exts.filter(e => e[0] === 'p').map(e => Object.assign(R.readPlan(files[byExt[e]]), { ext: e, file: byExt[e] }));
    if (!geoms.length) throw new Error(t('noProject'));
    if (!flows.length) throw new Error(t('noFlow'));
    if (!plans.length) plans = [{ ext: '(auto)', file: null, title: 'Steady', short: 'auto', geom: geoms[0].ext, flow: flows[0].ext, regime: 'sub' }];
    if (!prjName) prj.units = guessUnits(files[geoms[0].file]);
    return { name: prj.title || name, files, prjName, prj, plans, geoms, flows };
  }
  // without a .prj file: guess the unit system from typical channel elevations and lengths
  function guessUnits(text) { const m = /^Type RM Length L Ch R = 1 ,[^,]*,([^,]*),([^,]*)/m.exec(text); return m && +m[2] > 1500 ? 'EN' : 'SI'; }

  function openProject(files, name) {
    const keepP = P, keepS = S, keepSel = sel, keepH = HRES;
    try {
      HRES = {};
      P = buildProject(files, name);
      const cur = P.plans.find(p => p.ext === P.prj.currentPlan) || P.plans[0];
      setPlan(cur.ext);
    } catch (e) { P = keepP; S = keepS; sel = keepSel; HRES = keepH; showError(e.message); return false; }
    showError('');
    curFile = P.plans.find(p => p.ext === S.plan)?.file || Object.keys(P.files)[0];
    renderFilesList();
    needRun(true);
    return true;
  }
  function setPlan(ext) {
    const pl = P.plans.find(p => p.ext === ext) || P.plans[0];
    let flowExt = pl.flow;
    if (!P.flows.some(f => f.ext === flowExt)) flowExt = P.flows[0].ext;
    const geomExt = P.geoms.some(g => g.ext === pl.geom) ? pl.geom : P.geoms[0].ext;
    S = { plan: pl.ext, start: pl.start, regime: pl.regime || 'sub', prof: S ? S.prof : 0, scale: 1, optJunc: (pl.optJunc || []).slice(), geomExt: null, flowExt: null };
    setGeom(geomExt); setFlow(flowExt);
  }
  // setGeom and setFlow read the file first and change the state only when it reads; they throw otherwise
  function setGeom(ext) {
    const gf = P.geoms.find(g => g.ext === ext), G = R.readGeom(P.files[gf.file]);
    const r = G.reaches.find(r => r.xs.length);
    if (!r) throw new Error(t('noXS', gf.file));
    S.geomExt = ext; S.G = G; UNDO = []; ED.pt = -1; ED.msg = '';
    sel = { k: R.key(r.river, r.reach), i: 0 };
    NV.fit = true;
  }
  function setFlow(ext) {
    const fl = P.flows.find(f => f.ext === ext), text = P.files[fl.file];
    const F = fl.unsteady ? R.readUnsteady(text, S.start) : R.readFlow(text);
    S.flowExt = ext; S.F = F; S.F0 = JSON.stringify(S.F); S.cmp = -1;
    S.show = new Set(F.profiles.map((_, i) => i).slice(0, 6)); // profiles drawn in the charts (the current one always is)
    S.prof = Math.min(S.prof || 0, Math.max(0, S.F.profiles.length - 1));
  }
  const reachOf = (k) => S.G.reaches.find(r => R.key(r.river, r.reach) === k);
  const selXS = () => sel && reachOf(sel.k) ? reachOf(sel.k).xs[sel.i] : null;
  const resOf = (k, i) => { if (!OUT) return null; const o = OUT.reaches.find(o => o.key === k); return o && o.res[i] ? o.res[i] : null; };
  const geomFile = () => P.geoms.find(g => g.ext === S.geomExt).file;
  const flowFile = () => P.flows.find(f => f.ext === S.flowExt).file;
  const geomEdited = () => R.geomEdited(S.G);
  const shown = (p) => p === S.prof || S.show.has(p);
  const hecAt = (k, i, p = S.prof) => HM ? HM.get(k, i, p) : null;
  const hecStale = () => geomEdited() || flowEdited() || S.scale !== 1;
  const flowEdited = () => JSON.stringify(S.F) !== S.F0;

  function markChanged() { if (status !== 'pending') { status = 'pending'; renderStatus(); } renderKpis(); renderFile(); renderTabs(); }

  // inputs changed without computing: drop old results when they no longer match (clear), otherwise keep them greyed out
  function needRun(clear) {
    if (clear) { OUT = null; HM = null; runInfo = null; }
    status = 'pending'; runError = null; showError('');
    renderSetup(); renderAll(); renderStatus();
  }

  // ---------- run ----------
  function runModel() {
    status = 'running'; renderStatus();
    const t0 = performance.now();
    try {
      const pl = P.plans.find(p => p.ext === S.plan) || {};
      OUT = R.compute(S.G, S.F, { units: P.prj.units, regime: S.regime, flowScale: S.scale, maxTrials: pl.maxTrials, maxErr: pl.maxErr, critMulti: pl.critMulti, optJunc: S.optJunc, optLat: pl.optLat });
      runInfo = { ms: Math.max(1, Math.round(performance.now() - t0)), n: OUT.reaches.reduce((a, r) => a + r.res.length, 0) };
      status = 'ok'; runError = null; matchHec();
    } catch (e) { console.error(e); OUT = null; HM = null; status = 'fail'; runError = e.message; }
    showError(runError || '');
    renderSetup(); renderAll(); renderStatus();
  }
  function renderStatus() {
    const el = $('runlog');
    if (status === 'running') el.innerHTML = `<span class="pend">${esc(t('running'))}</span>`;
    else if (status === 'ok') el.innerHTML = `<span class="ok">${esc(t('done', runInfo.ms, OUT.profiles.length, runInfo.n))}</span>`;
    else if (status === 'fail') el.innerHTML = `<span class="bad">${esc(t('failed'))}</span>`;
    else if (status === 'pending') el.innerHTML = `<span class="pend">${esc(t(OUT ? 'pending' : 'emptyRun'))}</span>`;
    else el.textContent = '';
    $('run').classList.toggle('attn', status === 'pending');
  }
  function matchHec() { const h = HRES[S.plan]; HM = OUT && h ? HEC.match(h.rows, OUT) : null; }
  $('run').addEventListener('click', () => { if (P) runModel(); });
  $('reset').addEventListener('click', () => {
    if (!P) return;
    const keep = sel; setGeom(S.geomExt); setFlow(S.flowExt); S.scale = 1; $('q-scale').value = '100';
    const pl = P.plans.find(p => p.ext === S.plan); S.regime = pl ? pl.regime : 'sub'; S.optJunc = (pl && pl.optJunc || []).slice();
    if (keep && reachOf(keep.k)) sel = keep;
    needRun(false); $('runlog').innerHTML += ` · ${esc(t('resetDone'))}`;
  });

  // ---------- setup panel ----------
  function opts(el, list, cur) { el.innerHTML = list.map(([v, l]) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(l)}</option>`).join(''); }
  function renderSetup() {
    if (!P) return;
    opts($('sel-plan'), P.plans.map(p => [p.ext, `${p.ext} · ${p.title || p.short}`]), S.plan);
    opts($('sel-geom'), P.geoms.map(g => [g.ext, `${g.ext} · ${g.title}`]), S.geomExt);
    opts($('sel-flow'), P.flows.map(f => [f.ext, `${f.ext} · ${f.title}`]), S.flowExt);
    opts($('sel-regime'), ['sub', 'super', 'mixed'].map(r => [r, t('regimes')[r]]), S.regime);
    $('split-fields').innerHTML = S.G.junctions.filter(j => j.dn.length > 1).map((j, i) => `<div class="field"><label for="split-${i}">${esc(t('split', j.name))}</label><select id="split-${i}" data-j="${esc(j.name)}"><option value="">${esc(t('splitFile'))}</option><option value="1"${S.optJunc.includes(j.name) ? ' selected' : ''}>${esc(t('splitOpt'))}</option></select></div>`).join('');
    opts($('sel-prof'), S.F.profiles.map((p, i) => [String(i), p]), String(S.prof));
    $('q-scale').value = String(+(S.scale * 100).toFixed(6)); // setPlan resets the scale to 100%
    $('q-scale').classList.toggle('changed', S.scale !== 1);
    const nxs = S.G.reaches.reduce((a, r) => a + r.xs.length, 0);
    $('units-info').textContent = t('unitsInfo', P.prj.units, nxs, S.G.reaches.filter(r => r.xs.length).length) + (S.F.fromUnsteady ? ' · ' + t('fromU', flowFile()) : '');
    $('s-hint').textContent = P.name;
    renderHec(); renderDate(); renderFlows(); renderBCs();
  }
  function renderHec() {
    const hr = HRES[S.plan], l = [];
    if (hr) {
      l.push(!HM ? `${hr.file} · ${t('hecRun')}` : HM.n ? t('hecInfo', HM.n, HM.total, hr.file) : `${hr.file} · ${t('hecNoMatch')}`);
      if (HM && HM.byOrder) l.push(t('hecOrder'));
      if (HM && HM.n && HM.missing.length) l.push(t('hecMiss', HM.missing.slice(0, 4).join(', ') + (HM.missing.length > 4 ? '…' : '')));
      if (hecStale()) l.push(t('hecStale'));
    }
    $('hec-info').textContent = hr ? l.join(' · ') : t('hecNone'); $('hec-off').hidden = !hr;
  }
  $('hec-off').addEventListener('click', () => { delete HRES[S.plan]; HM = null; renderSetup(); renderAll(); });
  // date picker for unsteady flow: a profile read from the hydrographs at the chosen day (or hour)
  const ivLabel = (ms) => ms % 86400e3 === 0 ? `${ms / 86400e3}DAY` : ms % 3600e3 === 0 ? `${ms / 3600e3}HOUR` : ms % 60e3 === 0 ? `${ms / 60e3}MIN` : `${ms / 1e3}SEC`;
  function dateRange(H) { return { a: H.t0, b: H.t1 != null ? Math.min(H.t1 - 1, H.tEnd) : H.tEnd }; }
  function renderDate() {
    const H = S.F.fromUnsteady && S.F.hydro, on = !!(H && H.t0 != null);
    $('date-field').hidden = !on; if (!on) return;
    const el = $('sel-date'), daily = H.interval % 86400e3 === 0, { a, b } = dateRange(H);
    const iso = (t) => new Date(t).toISOString().slice(0, daily ? 10 : H.interval % 60e3 ? 19 : 16);
    el.type = daily ? 'date' : 'datetime-local'; el.step = daily ? 1 : H.interval / 1000;
    el.min = iso(a); el.max = iso(b);
    el.value = H.dateT != null ? iso(H.dateT) : '';
    $('sim-info').textContent = t('simInfo', H.sim.from, H.sim.to || '?', H.q.length, ivLabel(H.interval), R.rasLabel(H.t0), R.rasLabel(H.tEnd));
  }
  $('sel-date').addEventListener('change', (e) => {
    const H = S.F.hydro, v = e.target.value; if (!H || !v) return;
    const tm = Date.parse(v.length <= 10 ? v + 'T00:00:00Z' : v.length <= 16 ? v + ':00Z' : v + 'Z'), { a, b } = dateRange(H);
    if (!Number.isFinite(tm) || tm < a || tm > b) { e.target.setAttribute('aria-invalid', 'true'); return; }
    e.target.removeAttribute('aria-invalid');
    S.prof = R.setDateProfile(S.F, tm);
    const F0 = JSON.parse(S.F0); R.setDateProfile(F0, tm); S.F0 = JSON.stringify(F0); // the date profile counts as from the file, not an edit
    needRun(true);
  });
  // a file that cannot be read leaves the previous plan / geometry / flow in place and shows why
  function guarded(fn) {
    const keepS = S, keepSel = sel;
    S = Object.assign({}, S);
    try { fn(); showError(''); needRun(true); } catch (e) { S = keepS; sel = keepSel; showError(e.message); renderSetup(); }
  }
  $('sel-plan').addEventListener('change', (e) => guarded(() => setPlan(e.target.value)));
  $('sel-geom').addEventListener('change', (e) => guarded(() => setGeom(e.target.value)));
  $('sel-flow').addEventListener('change', (e) => guarded(() => setFlow(e.target.value)));
  $('split-fields').addEventListener('change', (e) => { const j = e.target.dataset.j; S.optJunc = S.optJunc.filter(n => n !== j); if (e.target.value) S.optJunc.push(j); needRun(false); });
  $('sel-regime').addEventListener('change', (e) => { S.regime = e.target.value; needRun(false); });
  $('sel-prof').addEventListener('change', (e) => { S.prof = +e.target.value; renderAll(); });
  $('q-scale').addEventListener('change', (e) => {
    const v = parseFloat(e.target.value);
    if (!(v >= 0)) { e.target.setAttribute('aria-invalid', 'true'); return; }
    e.target.removeAttribute('aria-invalid'); S.scale = v / 100; e.target.classList.toggle('changed', S.scale !== 1); markChanged();
  });

  function renderFlows() {
    const u = UNITS[P.prj.units], F = S.F, F0 = JSON.parse(S.F0);
    let h = `<thead><tr><th>River Sta</th><th>River · Reach</th>${F.profiles.map(p => `<th>${esc(p)} <span class="u">(${u.q})</span></th>`).join('')}</tr></thead><tbody>`;
    F.changes.forEach((c, i) => {
      h += `<tr><td>${esc(c.rs)}</td><td>${esc(c.river)} · ${esc(c.reach)}</td>${c.q.map((q, p) => {
        const o = F0.changes[i] && F0.changes[i].q[p];
        return `<td><input data-c="${i}" data-p="${p}" inputmode="decimal" value="${q}" class="${q !== o ? 'changed' : ''}" title="${esc(t('fileVal', o))}"></td>`;
      }).join('')}</tr>`;
    });
    $('flows').innerHTML = h + '</tbody>';
  }
  $('flows').addEventListener('change', (e) => {
    const el = e.target; if (!el.dataset.c) return;
    const v = parseFloat(el.value);
    if (!(v >= 0)) { el.setAttribute('aria-invalid', 'true'); return; }
    el.removeAttribute('aria-invalid');
    S.F.changes[+el.dataset.c].q[+el.dataset.p] = v;
    el.classList.toggle('changed', v !== JSON.parse(S.F0).changes[+el.dataset.c].q[+el.dataset.p]);
    markChanged();
  });

  // reaches with an outside boundary at each end
  function boundaryEnds() {
    const ups = new Set(), dns = new Set();
    for (const j of S.G.junctions) { j.up.forEach(k => dns.add(k)); j.dn.forEach(k => ups.add(k)); }
    const out = [];
    for (const r of S.G.reaches) {
      if (!r.xs.length) continue;
      const k = R.key(r.river, r.reach);
      if (!dns.has(k)) out.push({ r, k, end: 'dn' });
      if (!ups.has(k)) out.push({ r, k, end: 'up' });
    }
    return out;
  }
  function boundFor(r, p, create) {
    let b = S.F.bounds.find(b => b.river === r.river && b.reach === r.reach && b.prof === p);
    if (!b && create) { b = { river: r.river, reach: r.reach, prof: p, up: { type: 'none', value: NaN }, dn: { type: 'none', value: NaN } }; S.F.bounds.push(b); }
    return b;
  }
  function renderBCs() {
    const ends = boundaryEnds(), F0 = JSON.parse(S.F0), u = UNITS[P.prj.units];
    $('bc-hint').textContent = S.regime === 'sub' ? t('bcHintSub') : t('bcHintSup');
    let h = '';
    for (const { r, end } of ends) {
      const used = end === 'dn' ? S.regime !== 'super' : S.regime !== 'sub';
      h += `<div class="bc-card"${used ? '' : ' style="opacity:.55"'}><div class="t">${esc(r.river)} · ${esc(r.reach)}<small>${esc(end === 'dn' ? t('bcDn') : t('bcUp'))} · RS ${esc(end === 'dn' ? r.xs[r.xs.length - 1].rs : r.xs[0].rs)}</small></div>`;
      S.F.profiles.forEach((pn, p) => {
        const b = boundFor(r, p) || { up: { type: 'none' }, dn: { type: 'none' } }, s = b[end];
        const b0 = F0.bounds.find(x => x.river === r.river && x.reach === r.reach && x.prof === p), s0 = b0 ? b0[end] : { type: 'none', value: null };
        const types = ['none', 'known', 'critical', 'normal'];
        const needV = s.type === 'known' || s.type === 'normal';
        const ch = s.type !== s0.type ? ' changed' : '';
        const chv = needV && String(s.value) !== String(s0.value) ? ' changed' : '';
        h += `<div class="bc-row"><span>${esc(pn)}</span><select data-r="${esc(R.key(r.river, r.reach))}" data-p="${p}" data-e="${end}" data-f="type" class="${ch}">${types.map(ty => `<option value="${ty}"${ty === s.type ? ' selected' : ''}>${esc(t('bcTypes')[ty])}</option>`).join('')}</select>` +
          `<input data-r="${esc(R.key(r.river, r.reach))}" data-p="${p}" data-e="${end}" data-f="value" inputmode="decimal" class="${chv}" value="${needV && Number.isFinite(s.value) ? s.value : ''}" ${needV ? '' : 'disabled'} placeholder="${needV ? esc(t('bcVal')[s.type]) + (s.type === 'known' ? ` (${u.len})` : '') : ''}"></div>`;
      });
      h += '</div>';
    }
    $('bcs').innerHTML = h;
  }
  $('bcs').addEventListener('change', (e) => {
    const el = e.target; if (!el.dataset.r) return;
    const r = reachOf(el.dataset.r), b = boundFor(r, +el.dataset.p, true), s = b[el.dataset.e];
    if (el.dataset.f === 'type') { s.type = el.value; if (s.type === 'normal' && !(s.value > 0)) s.value = 0.001; if (s.type === 'known' && !Number.isFinite(s.value)) s.value = +R.minEl(el.dataset.e === 'dn' ? r.xs[r.xs.length - 1] : r.xs[0]).toFixed(2) + 1; }
    else { const v = parseFloat(el.value); if (!Number.isFinite(v)) { el.setAttribute('aria-invalid', 'true'); return; } s.value = v; }
    renderBCs(); markChanged();
  });

  // ---------- file upload / drop ----------
  function renderFilesList() {
    $('filelist').innerHTML = P ? Object.keys(P.files).sort().map(n => `<span class="chip mono">${esc(n)}</span>`).join('') : '';
  }
  async function readList(list) {
    const files = {};
    for (const f of list) {
      const n = base(f.webkitRelativePath || f.name);
      if (!RAS_EXT.test(n)) continue;
      files[n] = await f.text();
    }
    return files;
  }
  async function loadUploads(list, name) {
    try {
      const files = await readList(list);
      const hec = list.filter(f => HEC_EXT.test(f.name));
      if (!Object.keys(files).length) { if (hec.length && P) await loadHec(hec, true); else showError(t('noProject')); return; }
      const nm = name || (Object.keys(files).find(n => /\.prj$/i.test(n)) || Object.keys(files)[0]).replace(/\.[^.]+$/, '');
      if (openProject(files, nm)) { UPLOADED = t('uploaded', P.name); renderProjects('__up'); if (hec.length) await loadHec(hec, false); }
    } catch (e) { showError(t('loadFail', e.message)); }
  }
  // Results computed by HEC-RAS. asked: the user chose these files, so one that cannot be used is an error; from a project
  // folder only files named after a plan are taken. A file goes with the plan in its name, or with the current plan.
  async function loadHec(list, asked) {
    const errs = [];
    for (const f of list) {
      const m = /(?:^|\.)(p\d\d)\.(hdf|csv|txt|tsv)$/i.exec(f.name); let ext = m ? m[1].toLowerCase() : null;
      if (!asked && !ext) continue;
      try {
        let h;
        if (/\.hdf$/i.test(f.name)) { h = await HEC.fromHdf(await f.arrayBuffer()); if (h.units !== P.prj.units) { const e = new Error('units'); e.code = 'units'; throw e; } }
        else h = { rows: HEC.parseTable(await f.text()) };
        if (!P.plans.some(p => p.ext === ext) || (asked && list.length === 1)) ext = S.plan;
        HRES[ext] = { rows: h.rows, file: f.name };
      } catch (e) { errs.push(`${f.name}: ${t('hecErr')[e.code] || e.message}`); }
    }
    matchHec(); showError(errs.join(' · ')); renderSetup(); renderAll();
  }
  $('up-hec').addEventListener('click', () => $('in-hec').click());
  $('in-hec').addEventListener('change', (e) => { const l = [...e.target.files]; e.target.value = ''; if (P && l.length) loadHec(l, true); });
  $('up-files').addEventListener('click', () => $('in-files').click());
  $('up-folder').addEventListener('click', () => $('in-folder').click());
  $('in-files').addEventListener('change', (e) => { loadUploads([...e.target.files]); e.target.value = ''; });
  $('in-folder').addEventListener('change', (e) => { const l = [...e.target.files]; const root = (l[0] && l[0].webkitRelativePath || '').split('/')[0]; loadUploads(l, root); e.target.value = ''; });
  // entries: FileSystemEntry list, taken from the drop event before any await (the drag data is gone after it)
  async function entriesToFiles(entries) {
    const out = [];
    const walk = async (en) => {
      if (!en) return;
      if (en.isFile) out.push(await new Promise((res, rej) => en.file(res, rej)));
      else if (en.isDirectory) {
        const rd = en.createReader();
        let batch;
        do { batch = await new Promise((res, rej) => rd.readEntries(res, rej)); for (const c of batch) await walk(c); } while (batch.length);
      }
    };
    for (const en of entries) await walk(en);
    return out;
  }
  ['dragenter', 'dragover'].forEach(ev => document.addEventListener(ev, (e) => { e.preventDefault(); $('drop').classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => document.addEventListener(ev, (e) => { e.preventDefault(); if (ev === 'drop' || !e.relatedTarget) $('drop').classList.remove('over'); }));
  document.addEventListener('drop', async (e) => {
    const items = [...(e.dataTransfer.items || [])];
    const entries = items.length && items[0].webkitGetAsEntry ? items.map(it => it.webkitGetAsEntry()) : null;
    const plain = [...e.dataTransfer.files];
    const files = entries ? await entriesToFiles(entries) : plain;
    loadUploads(files);
  });

  // ---------- projects menu ----------
  const SAMPLES = window.RAS_SAMPLES || [];
  let UPLOADED = null;
  function renderProjects(cur) {
    const el = $('sel-proj');
    const v = cur || el.value || store.get('ras-proj') || (SAMPLES[0] && SAMPLES[0].id);
    el.innerHTML = (UPLOADED ? `<option value="__up">${esc(UPLOADED)}</option>` : '') + SAMPLES.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('');
    el.value = v;
  }
  $('sel-proj').addEventListener('change', (e) => {
    const s = SAMPLES.find(s => s.id === e.target.value);
    if (s) { store.set('ras-proj', s.id); const keepS = S; S = null; if (!openProject(s.files, s.name)) S = keepS; }
  });

  // ---------- KPIs ----------
  const planWarning = (w) => w.code === 'skipped' ? t('warnSkipped', w.n, w.kinds) : w.code === 'juncMomentum' ? t('warnJunc', w.names) : w.code === 'splitOpt' ? t('warnSplit', w.j, w.prof) : w.code === 'splitSkip' ? t('warnSplitSkip', w.names) : w.code === 'latIdle' ? t('warnLatIdle', w.rs) : w.code === 'latOpt' ? t('warnLatOpt', w.prof) : w.code === 'bridgeSuper' ? t('warnBridgeSuper', w.rs) : w.code;
  function renderKpis() {
    const box = $('kpis');
    box.classList.toggle('stale', !!OUT && status === 'pending');
    if (!OUT) { box.innerHTML = P ? `<div class="empty">${esc(status === 'fail' ? t('failed') : t('emptyRun'))}</div>` : ''; return; }
    const u = UNITS[OUT.units], p = S.prof;
    const all = OUT.reaches.flatMap(o => o.res.map(r => ({ o, r, s: r.p[p] })));
    // most upstream section of the first reach without inflowing reaches
    const top = OUT.reaches[0].res[0], ts = top.p[p];
    let vmax = all[0]; for (const a of all) if (a.s.vch > vmax.s.vch) vmax = a;
    const frs = all.map(a => a.s.fr);
    const nCrit = all.filter(a => a.s.notes.some(n => n.code === 'crit')).length, nJump = all.filter(a => a.s.notes.some(n => n.code === 'jump')).length;
    const over = all.filter(a => { const x = a.r.x, el = (s) => groundAt(x, s); return a.s.ws > Math.min(el(x.bankL), el(x.bankR)); }).length;
    let h = `
      <div class="kpi"><span class="eyebrow">${esc(t('kUpWs', top.rs))}</span><span class="v num">${fx(ts.ws, 2)}<small>${u.len}</small></span><span class="s">${esc(t('kUpS', fx(ts.ws - ts.minEl, 2), u.len))} · Q ${fAuto(ts.Q)} ${u.q}</span></div>
      <div class="kpi"><span class="eyebrow">${esc(t('kVmax'))}</span><span class="v num">${fx(vmax.s.vch, 2)}<small>${u.v}</small></span><span class="s">${esc(t('kVmaxS', vmax.r.rs, vmax.o.reach))}</span></div>
      <div class="kpi"><span class="eyebrow">${esc(t('kFr'))}</span><span class="v num">${fx(Math.max(...frs), 2)}<small>max</small></span><span class="s">${esc(t('kFrS', fx(Math.min(...frs), 2), fx(Math.max(...frs), 2)))}</span></div>
      <div class="kpi"><span class="eyebrow">${esc(t('kOver'))}</span><span class="v num">${over}<small>/ ${all.length}</small></span><span class="s">${esc(t('kOverS', over, all.length))}</span></div>
      <div class="kpi"><span class="eyebrow">${esc(t('kWarn'))}</span><span class="v num${nCrit ? ' up' : ''}">${nCrit + nJump + OUT.warnings.length}</span><span class="s">${esc(nCrit || nJump ? t('kWarnS', nCrit, nJump) : t('kWarnNone'))}</span></div>`;
    if (HM && HM.n) {
      let w = null, n = 0; for (const o of OUT.reaches) o.res.forEach((r, i) => r.p.forEach((s, q) => { const x = hecAt(o.key, i, q); if (!x) return; n++; const d = Math.abs(s.ws - x.ws); if (!w || d > w.d) w = { d, rs: r.rs, p: OUT.profiles[q] }; }));
      h += `<div class="kpi"><span class="eyebrow">${esc(t('kHec'))}</span><span class="v num">${fx(w.d, 3)}<small>${u.len}</small></span><span class="s">${esc(hecStale() ? t('hecStale') : t('kHecS', w.rs, w.p, n))}</span></div>`;
    }
    if (OUT.warnings.length) h += `<div class="empty" style="text-align:left"><ul class="warns">${OUT.warnings.map(w => `<li>${esc(planWarning(w))}</li>`).join('')}</ul></div>`;
    if (status === 'pending') h += `<div class="empty">${esc(t('pending'))}</div>`;
    box.innerHTML = h;
  }
  function groundAt(x, s) {
    const S_ = x.sta, Z = x.elev;
    if (s <= S_[0]) return Z[0]; if (s >= S_[S_.length - 1]) return Z[Z.length - 1];
    for (let i = 1; i < S_.length; i++) if (s <= S_[i]) { const f = (s - S_[i - 1]) / ((S_[i] - S_[i - 1]) || 1); return Z[i - 1] + f * (Z[i] - Z[i - 1]); }
    return Z[Z.length - 1];
  }

  function renderAll() { renderKpis(); renderNet(); renderList(); renderXS(); renderProfile(); renderParams(); renderTable(); renderWarns(); renderTabs(); renderFile(); }
  function select(k, i) { if (!sel || sel.k !== k || sel.i !== i) { ED.pt = -1; ED.msg = ''; } sel = { k, i }; renderNet(); renderList(); renderXS(); renderProfile(); renderParams(); renderTable(); }

  // ---------- schematic ----------
  const LY = { flood: true, bank: true }; // map layers
  const NV = { k: 1, cx: 0, cy: 0, fit: true, W: 400, H: 340, world: null };
  function worldGeom() {
    // reach polylines and section lines in map coordinates
    const reaches = [];
    for (const r of S.G.reaches) {
      if (!r.xs.length) continue;
      let xy = r.xy.length >= 2 ? r.xy : null;
      reaches.push({ r, k: R.key(r.river, r.reach), xy });
    }
    // reaches without coordinates: lay them out in a row
    let off = 0;
    for (const w of reaches) if (!w.xy) { const L = w.r.xs.reduce((a, x) => a + x.lenC, 0) || 1000; w.xy = [[off, 0], [off + L, 0]]; off += L * 1.2; }
    for (const w of reaches) {
      const cum = [0]; for (let i = 1; i < w.xy.length; i++) cum.push(cum[i - 1] + Math.hypot(w.xy[i][0] - w.xy[i - 1][0], w.xy[i][1] - w.xy[i - 1][1]));
      const tot = cum[cum.length - 1] || 1;
      const chain = w.r.xs.slice(0, -1).reduce((a, x) => a + x.lenC, 0) || 1;
      let up = 0;
      w.lines = w.r.xs.map((x) => {
        const s = up / chain * tot; up += x.lenC;
        let i = 1; while (i < cum.length - 1 && cum[i] < s) i++;
        const f = (s - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1);
        const px = w.xy[i - 1][0] + f * (w.xy[i][0] - w.xy[i - 1][0]), py = w.xy[i - 1][1] + f * (w.xy[i][1] - w.xy[i - 1][1]);
        if (x.cut.length >= 2) return { a: x.cut[0], b: x.cut[x.cut.length - 1], c: [px, py], cut: x.cut };
        const L = Math.hypot(w.xy[i][0] - w.xy[i - 1][0], w.xy[i][1] - w.xy[i - 1][1]) || 1;
        const nx = -(w.xy[i][1] - w.xy[i - 1][1]) / L, ny = (w.xy[i][0] - w.xy[i - 1][0]) / L, h = (x.sta[x.sta.length - 1] - x.sta[0]) / 2 || tot * 0.03;
        return { a: [px + nx * h, py + ny * h], b: [px - nx * h, py - ny * h], c: [px, py] };
      });
    }
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    const ext = (p) => { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); };
    reaches.forEach(w => { w.xy.forEach(ext); w.lines.forEach(l => { ext(l.a); ext(l.b); }); });
    return { reaches, box: [x0, y0, x1, y1] };
  }
  function fitView() {
    const [x0, y0, x1, y1] = NV.world.box;
    const pad = 36, sx = (NV.W - 2 * pad) / ((x1 - x0) || 1), sy = (NV.H - 2 * pad) / ((y1 - y0) || 1);
    NV.k = Math.min(sx, sy); NV.cx = (x0 + x1) / 2; NV.cy = (y0 + y1) / 2; NV.k0 = NV.k;
  }
  const toScr = (p) => [NV.W / 2 + (p[0] - NV.cx) * NV.k, NV.H / 2 - (p[1] - NV.cy) * NV.k];
  function renderNet() {
    const svg = $('net');
    if (!P || !S) { svg.innerHTML = ''; return; }
    const r = $('net-box').getBoundingClientRect();
    NV.W = Math.max(200, r.width); NV.H = Math.max(200, r.height);
    svg.setAttribute('viewBox', `0 0 ${NV.W} ${NV.H}`);
    NV.world = worldGeom();
    if (NV.fit) { fitView(); NV.fit = false; }
    const p = S.prof, hasCut = NV.world.reaches.some(w => w.lines.some(l => l.cut)), P2 = (q) => toScr(q).map(v => v.toFixed(1)).join(',');
    let h = '';
    if (hasCut) {
      const at = (w, i, s) => { const x = w.r.xs[i], a = x.sta[0], b = x.sta[x.sta.length - 1]; return E.cutAt(w.lines[i].cut, Math.max(0, Math.min(1, (s - a) / ((b - a) || 1)))); };
      for (const w of NV.world.reaches) {
        if (LY.flood && OUT) {
          // water edges at each section; the quadrilaterals between them all turn the same way, so that overlaps stay filled
          const edge = w.lines.map((l, i) => { const r = resOf(w.k, i), g = l.cut && r ? R.wetParts(r.x, r.p[p].ws) : []; return g.length ? [at(w, i, g[0][0]), at(w, i, g[g.length - 1][1])] : null; });
          let d = '';
          for (let i = 0; i + 1 < edge.length; i++) {
            if (!edge[i] || !edge[i + 1]) continue;
            const q = [edge[i][0], edge[i + 1][0], edge[i + 1][1], edge[i][1]]; if (q.reduce((s, a, j) => { const b = q[(j + 1) % 4]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) < 0) q.reverse();
            d += `M${q.map(P2).join('L')}Z`;
          }
          if (d) h += `<path class="flood" d="${d}"><title>${esc(t('floodTip'))}</title></path>`;
        }
        if (LY.bank) for (const f of ['bankL', 'bankR']) { const q = w.lines.map((l, i) => l.cut ? at(w, i, w.r.xs[i][f]) : null).filter(Boolean); if (q.length > 1) h += `<path class="bankline" d="M${q.map(P2).join('L')}"/>`; }
      }
    }
    for (const w of NV.world.reaches) {
      const pts = w.xy.map(toScr);
      h += `<path class="reach" d="M${pts.map(q => q[0].toFixed(1) + ',' + q[1].toFixed(1)).join('L')}"/>`;
      // flow arrow at the middle
      const m = Math.floor(pts.length / 2), a = pts[Math.max(0, m - 1)], b = pts[Math.min(pts.length - 1, m)];
      const ang = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI;
      h += `<path class="flowarrow" d="M-6,-5L6,0L-6,5z" transform="translate(${((a[0] + b[0]) / 2).toFixed(1)},${((a[1] + b[1]) / 2).toFixed(1)}) rotate(${ang.toFixed(1)})"/>`;
    }
    for (const j of S.G.junctions) {
      const w = NV.world.reaches.find(w => j.dn.includes(w.k));
      if (w) { const q = toScr(w.xy[0]); h += `<circle class="jn" cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" r="6"><title>${esc(j.name)}</title></circle>`; }
    }
    let lastLbl = [];
    for (const w of NV.world.reaches) {
      w.lines.forEach((l, i) => {
        const a = toScr(l.a), b = toScr(l.b), res = resOf(w.k, i);
        const st = res && res.p[p];
        const cls = ['xs'];
        if (st && st.notes.some(n => n.code === 'crit')) cls.push('crit'); else if (st && st.fr > 1) cls.push('super');
        const isSel = sel && sel.k === w.k && sel.i === i; if (isSel) cls.push('sel');
        const d = `M${(l.cut || [l.a, l.b]).map(P2).join('L')}`;
        h += `<g data-k="${esc(w.k)}" data-i="${i}"><path class="${cls.join(' ')}" d="${d}"/><path class="xs-hit" d="${d}"><title>RS ${esc(w.r.xs[i].rs)}${st ? ` · WS ${fx(st.ws, 2)}` : ''}</title></path></g>`;
        // labels where there is room
        const lp = a[1] < b[1] ? a : b;
        if (isSel || lastLbl.every(q => Math.hypot(q[0] - lp[0], q[1] - lp[1]) > 46)) { lastLbl.push(lp); h += `<text class="xlbl" x="${(lp[0] + 4).toFixed(1)}" y="${(lp[1] - 4).toFixed(1)}">${esc(w.r.xs[i].rs)}</text>`; }
      });
      for (const s of [...(w.r.structs || []), ...(w.r.lats || [])]) {
        const i = w.r.xs.findIndex((x, i) => x.rsN > s.rsN && i + 1 < w.r.xs.length && w.r.xs[i + 1].rsN <= s.rsN); if (i < 0) continue;
        const q = toScr([0, 1].map(j => (w.lines[i].c[j] + w.lines[i + 1].c[j]) / 2));
        h += `<rect class="st" x="${(q[0] - 5).toFixed(1)}" y="${(q[1] - 5).toFixed(1)}" width="10" height="10"><title>${esc(t('structKind')[s.type])} RS ${esc(s.rs)}</title></rect>`;
      }
      const mid = toScr(w.xy[Math.floor(w.xy.length / 2)]);
      h += `<text class="rlbl" x="${(mid[0] + 10).toFixed(1)}" y="${(mid[1] + 18).toFixed(1)}">${esc(w.r.river)} · ${esc(w.r.reach)}</text>`;
    }
    // scale bar and north arrow where the file has coordinates
    if (hasCut || S.G.reaches.some(r => r.xs.length && r.xy.length > 1)) {
      const want = NV.W * 0.22 / NV.k, m10 = 10 ** Math.floor(Math.log10(want)), L = [5, 2, 1].map(v => v * m10).find(v => v <= want) || m10, bw = L * NV.k, x0 = NV.W - 14 - bw, y0 = NV.H - 12;
      h += `<g class="sbar"><path d="M${x0.toFixed(1)},${y0 - 5}v5h${bw.toFixed(1)}v-5"/><text x="${(x0 + bw / 2).toFixed(1)}" y="${y0 - 5}" text-anchor="middle">${P.prj.units === 'SI' && L >= 1000 ? L / 1000 + ' km' : +L.toPrecision(3) + ' ' + UNITS[P.prj.units].len}</text><path class="n" d="M18,12l5,14l-5,-4l-5,4z"/><text x="18" y="38" text-anchor="middle">N</text></g>`;
    }
    svg.innerHTML = h;
    $('net-layers').hidden = !hasCut; $('net-nocut').hidden = hasCut; $('net-nocut').textContent = t('noCut');
    $('z-lvl').textContent = NV.k0 ? `${Math.round(NV.k / NV.k0 * 100)}%` : '';
    $('net-hint').textContent = netList ? t('listHint') : t('netHint');
  }
  for (const k of ['flood', 'bank']) { $('ly-' + k).checked = LY[k]; $('ly-' + k).addEventListener('change', (e) => { LY[k] = e.target.checked; renderNet(); }); }
  $('net').addEventListener('pointermove', (e) => { if (!NV.world || !S || NV.dragged || !S.G.reaches.some(r => r.xy.length > 1)) return; const q = svgPt(e); $('z-lvl').textContent = `${fx(NV.cx + (q[0] - NV.W / 2) / NV.k, 1)}, ${fx(NV.cy - (q[1] - NV.H / 2) / NV.k, 1)}`; });
  $('net').addEventListener('click', (e) => {
    if (NV.dragged) return;
    const g = e.target.closest('g[data-k]'); if (g) select(g.dataset.k, +g.dataset.i);
  });
  function zoomAt(f, mx = NV.W / 2, my = NV.H / 2) {
    const wx = NV.cx + (mx - NV.W / 2) / NV.k, wy = NV.cy - (my - NV.H / 2) / NV.k;
    NV.k *= f; NV.cx = wx - (mx - NV.W / 2) / NV.k; NV.cy = wy + (my - NV.H / 2) / NV.k;
    renderNet();
  }
  const svgPt = (ev) => { const r = $('net').getBoundingClientRect(); return [(ev.clientX - r.left) * NV.W / (r.width || 1), (ev.clientY - r.top) * NV.H / (r.height || 1)]; };
  $('net').addEventListener('wheel', (e) => { e.preventDefault(); const [mx, my] = svgPt(e); zoomAt(Math.exp(-e.deltaY * 0.0015), mx, my); }, { passive: false });
  $('net').addEventListener('pointerdown', (e) => {
    const start = svgPt(e), c0 = [NV.cx, NV.cy]; NV.dragged = false;
    const mv = (ev) => { const q = svgPt(ev); if (Math.hypot(q[0] - start[0], q[1] - start[1]) > 3) { NV.dragged = true; $('net').classList.add('drag'); } NV.cx = c0[0] - (q[0] - start[0]) / NV.k; NV.cy = c0[1] + (q[1] - start[1]) / NV.k; if (NV.dragged) renderNet(); };
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); $('net').classList.remove('drag'); setTimeout(() => { NV.dragged = false; }, 0); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
  });
  $('net').addEventListener('dblclick', (e) => { if (!e.target.closest('g[data-k]')) { NV.fit = true; renderNet(); } });
  $('z-in').addEventListener('click', () => zoomAt(1.4));
  $('z-out').addEventListener('click', () => zoomAt(1 / 1.4));
  $('z-sel').addEventListener('click', () => {
    if (!sel || !NV.world) return;
    const w = NV.world.reaches.find(w => w.k === sel.k); if (!w) return;
    const l = w.lines[sel.i]; NV.cx = l.c[0]; NV.cy = l.c[1]; NV.k = Math.max(NV.k, (NV.k0 || NV.k) * 4); renderNet();
  });
  $('z-fit').addEventListener('click', () => {
    const big = $('main').classList.toggle('net-big');
    $('z-fit').setAttribute('aria-pressed', big); $('z-fit').title = big ? t('zShrink') : t('zFit');
    requestAnimationFrame(() => { NV.fit = true; renderNet(); renderXS(); });
  });

  // ---------- list view ----------
  let netList = store.get('ras-netlist') === '1';
  function syncNetMode() {
    $('net-mode').setAttribute('aria-checked', netList);
    $('net-panel').classList.toggle('as-list', netList);
    $('net-list').hidden = !netList;
    $('net-hint').textContent = netList ? t('listHint') : t('netHint');
  }
  $('net-mode').addEventListener('click', () => { netList = !netList; store.set('ras-netlist', netList ? '1' : '0'); syncNetMode(); renderList(); });
  function listItems() {
    const q = $('nl-q').value.trim().toLowerCase(), kf = $('nl-kind').value;
    const items = [];
    for (const r of S.G.reaches) {
      const k = R.key(r.river, r.reach);
      r.xs.forEach((x, i) => { if ((!kf || kf === k) && (!q || x.rs.toLowerCase().includes(q) || (x.desc || '').toLowerCase().includes(q))) items.push({ r, k, x, i }); });
    }
    return items;
  }
  function renderList() {
    if (!P || !S) return;
    const reaches = S.G.reaches.filter(r => r.xs.length);
    const kf = $('nl-kind').value;
    $('nl-kind').innerHTML = `<option value="">${esc(t('listAll', reaches.length))}</option>` + reaches.map(r => { const k = R.key(r.river, r.reach); return `<option value="${esc(k)}"${k === kf ? ' selected' : ''}>${esc(r.river)} · ${esc(r.reach)}</option>`; }).join('');
    $('nl-search').classList.toggle('on', !!$('nl-kind').value);
    if (!netList) return;
    const items = listItems(), u = UNITS[P.prj.units], q = $('nl-q').value.trim();
    const mark = (s) => { if (!q) return esc(s); const i = s.toLowerCase().indexOf(q.toLowerCase()); return i < 0 ? esc(s) : esc(s.slice(0, i)) + '<mark>' + esc(s.slice(i, i + q.length)) + '</mark>' + esc(s.slice(i + q.length)); };
    $('nl').innerHTML = items.length ? items.map(it => {
      const res = resOf(it.k, it.i), st = res && res.p[S.prof];
      const isSel = sel && sel.k === it.k && sel.i === it.i;
      return `<div class="nl-row${isSel ? ' sel' : ''}" role="option" aria-selected="${isSel}" data-k="${esc(it.k)}" data-i="${it.i}"><span class="n">RS ${mark(it.x.rs)}</span><span class="p">${st ? fx(st.ws, 2) : '—'}<small>${u.len}</small></span><span class="k">${esc(it.r.river)} · ${esc(it.r.reach)}${it.x.desc ? ' · ' + esc(it.x.desc) : ''}</span><span class="k" style="grid-area:spark;text-align:right">${st ? `Fr ${fx(st.fr, 2)} · V ${fx(st.vch, 2)}` : ''}</span></div>`;
    }).join('') : `<div class="nl-empty">${esc(t('listNone'))}</div>`;
    $('nl-count').textContent = t('listCount', items.length, S.G.reaches.reduce((a, r) => a + r.xs.length, 0), u.len);
    const row = $('nl').querySelector('.sel'); if (row) { const box = $('nl'); if (row.offsetTop < box.scrollTop || row.offsetTop + row.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = row.offsetTop - box.clientHeight / 2; }
  }
  $('nl-q').addEventListener('input', renderList);
  $('nl-kind').addEventListener('change', renderList);
  $('nl').addEventListener('click', (e) => { const r = e.target.closest('.nl-row'); if (r) select(r.dataset.k, +r.dataset.i); });
  $('nl').addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = listItems(); if (!items.length) return;
    let i = items.findIndex(it => sel && it.k === sel.k && it.i === sel.i);
    i = Math.max(0, Math.min(items.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)));
    select(items[i].k, items[i].i);
  });

  // ---------- charts: shared helpers ----------
  function niceTicks(a, b, n = 6) {
    const span = b - a || 1, raw = span / n, mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => span / s <= n) || 10 * mag;
    const out = []; for (let v = Math.ceil(a / step) * step; v <= b + step * 1e-6; v += step) out.push(+v.toFixed(10));
    return out;
  }
  function axes(W, H, m, xs, ys, xLab, yLab) {
    let h = '<g class="axis">';
    for (const v of ys.ticks) { const y = ys(v); h += `<line class="g" x1="${m.l}" x2="${W - m.r}" y1="${y}" y2="${y}"/><text x="${m.l - 6}" y="${y + 3.5}" text-anchor="end">${fAuto(v)}</text>`; }
    for (const v of xs.ticks) { const x = xs(v); h += `<line class="g" x1="${x}" x2="${x}" y1="${m.t}" y2="${H - m.b}"/><text x="${x}" y="${H - m.b + 15}" text-anchor="middle">${fAuto(v)}</text>`; }
    h += `<line class="base" x1="${m.l}" x2="${W - m.r}" y1="${H - m.b}" y2="${H - m.b}"/>`;
    h += `<text class="ttl" x="${(m.l + W - m.r) / 2}" y="${H - 4}" text-anchor="middle">${esc(xLab)}</text>`;
    h += `<text class="ttl" transform="translate(12,${(m.t + H - m.b) / 2}) rotate(-90)" text-anchor="middle">${esc(yLab)}</text>`;
    return h + '</g>';
  }
  const scale = (d0, d1, r0, r1) => { const f = (v) => +(r0 + (v - d0) / ((d1 - d0) || 1) * (r1 - r0)).toFixed(2); f.inv = (p) => d0 + (p - r0) / ((r1 - r0) || 1) * (d1 - d0); return f; };
  const profColors = ['var(--s-ws)', 'var(--s-ref)', 'var(--s-base)', 'var(--fill)', '#8a5cd6', '#c2417a'];

  // ---------- cross section chart ----------
  let XSC = null;
  const xsSeq = () => !S || !S.G ? [] : S.G.reaches.filter(r => r.xs.length).flatMap(r => { const k = R.key(r.river, r.reach); return r.xs.map((x, i) => ({ k, i })); });
  function renderXsNav() {
    const seq = xsSeq(), cur = sel ? seq.findIndex(s => s.k === sel.k && s.i === sel.i) : -1;
    $('xs-nav').hidden = !seq.length;
    if (!seq.length) return;
    const multi = new Set(seq.map(s => s.k)).size > 1;
    let o = '';
    for (const r of S.G.reaches.filter(r => r.xs.length)) {
      const k = R.key(r.river, r.reach), opts = r.xs.map((x, i) => `<option value="${seq.findIndex(s => s.k === k && s.i === i)}">RS ${esc(x.rs)}</option>`).join('');
      o += multi ? `<optgroup label="${esc(r.river + ' · ' + r.reach)}">${opts}</optgroup>` : opts;
    }
    const pick = $('xs-pick'); pick.innerHTML = o; pick.value = String(cur);
    pick.title = cur >= 0 ? t('xsPos', cur + 1, seq.length) : '';
    $('xs-prev').disabled = cur <= 0; $('xs-next').disabled = cur < 0 || cur >= seq.length - 1;
  }
  function stepXS(d) { const seq = xsSeq(), cur = sel ? seq.findIndex(s => s.k === sel.k && s.i === sel.i) : -1, n = seq[cur + d]; if (n) select(n.k, n.i); }
  $('xs-prev').addEventListener('click', () => stepXS(-1));
  $('xs-next').addEventListener('click', () => stepXS(1));
  $('xs-pick').addEventListener('change', (e) => { const n = xsSeq()[+e.target.value]; if (n) select(n.k, n.i); });
  document.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    const el = document.activeElement; if (el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable || el.closest('#nl, #summary, .tabs'))) return;
    if (!P || !S || !sel) return;
    e.preventDefault(); stepXS(e.key === 'ArrowLeft' ? -1 : 1);
  });
  function renderXS() {
    const svg = $('xs-chart'), x = selXS();
    renderXsNav();
    if (!x) { svg.innerHTML = ''; $('xs-name').textContent = ''; $('xs-kind').textContent = ''; $('xs-chips').innerHTML = ''; $('xs-fit').hidden = true; return; }
    const r = reachOf(sel.k), res = resOf(sel.k, sel.i), u = UNITS[P.prj.units], p = S.prof;
    $('xs-kind').textContent = t('xsKind', r.river, r.reach);
    $('xs-name').textContent = t('xsName', x.rs);
    const st = res && res.p[p];
    $('xs-chips').innerHTML = st ? [
      `<span class="chip mono">${esc(OUT.profiles[p])}</span>`,
      `<span class="chip mono">Q ${fAuto(st.Q)} ${u.q}</span>`,
      `<span class="chip mono">WS ${fx(st.ws, 2)}</span>`,
      `<span class="chip mono">V ${fx(st.vch, 2)} ${u.v}</span>`,
      `<span class="chip mono ${st.fr > 1 ? 'warn' : ''}">Fr ${fx(st.fr, 2)}</span>`,
      ...st.notes.filter(n => n.code === 'crit' || n.code === 'jump').map(n => `<span class="chip bad">${esc(noteText(n))}</span>`),
    ].join('') : '';
    const W = Math.max(320, $('xs-box').clientWidth), H = Math.round(Math.min(380, Math.max(260, W * 0.46)));
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const hr = hecAt(sel.k, sel.i), dr = drawXS(x, res, W, H, { hec: hr, edit: ED.on, view: ED.view }), { X, Y, m, lvs } = dr;
    svg.innerHTML = dr.h + `<line class="hair" id="xs-hair" x1="0" x2="0" y1="${m.t}" y2="${H - m.b}" visibility="hidden"/>`;
    svg.classList.toggle('editing', ED.on);
    XSC = { X, Y, x, st, m, W, H, hr };
    // legend
    let lg = `<span><span class="swatch" style="background:var(--ground-fill);border:1px solid var(--ground)"></span>${esc(t('ground'))}</span>`;
    if (st) lg += `<span><span class="lkey" style="border-color:var(--s-ws)"></span>${esc(t('ws'))} ${esc(OUT.profiles[p])}</span><span><span class="lkey dash" style="border-color:var(--s-eg)"></span>${esc(t('eg'))}</span><span><span class="lkey dash" style="border-color:var(--s-crit)"></span>${esc(t('crit'))}</span>`;
    if (hr) lg += `<span><span class="lkey dot" style="border-color:var(--s-hec)"></span>HEC-RAS</span>`;
    if (res && res.p.some((_, q) => q !== p && shown(q))) lg += `<span><span class="lkey dash" style="border-color:var(--muted)"></span>${esc(t('otherWs'))}</span>`;
    lg += `<span><span class="swatch" style="background:var(--bank);border-radius:50%"></span>${esc(t('bank'))}</span>`;
    if (x.ineff.length) lg += `<span><span class="swatch ineff-key"></span>${esc(t('ineff'))}</span>`;
    if (x.block.length) lg += `<span><span class="swatch block-key"></span>${esc(t('block'))}</span>`;
    if (lvs.length) lg += `<span><span class="lkey" style="border-color:var(--levee)"></span>${esc(t('levee'))}</span>`;
    $('xs-legend').innerHTML = lg;
    $('xs-edit').setAttribute('aria-checked', ED.on); $('xs-edit-hint').hidden = !ED.on;
    // detail grid
    if (st) {
      const g = (k, v, un) => `<div><span class="k">${esc(k)}</span><span class="v">${v}${un ? `<small>${un}</small>` : ''}</span></div>`;
      $('xs-fit').innerHTML = `<div class="fit-head"><h3>${esc(t('detail'))}</h3><span class="hint">${esc(st.notes.map(noteText).join(' · '))}</span></div><div class="fit-grid">` +
        g('E.G. Elev', fx(st.eg, 3), u.len) + g('W.S. Elev', fx(st.ws, 3), u.len) + (hr ? g('W.S. HEC-RAS', fx(hr.ws, 3), `${u.len} · Δ ${fSign(st.ws - hr.ws)}`) : '') + g('Crit W.S.', fx(st.crit, 3), u.len) + g(t('dHv'), fx(st.hv, 3), u.len) +
        g(t('dSf'), fSlope(st.sf)) + g(t('dTw'), fAuto(st.T), u.len) + g(t('dVavg'), fx(st.vavg, 2), u.v) + g(t('dAlpha'), fx(st.alpha, 3)) +
        g(t('dQ'), st.q.map(fAuto).join(' / '), u.q) + g(t('dA'), st.Az.map(fAuto).join(' / '), u.a) + g('Max Chl Dpth', fx(st.ws - st.minEl, 2), u.len) + g(t('dK'), fAuto(st.K), u.k) +
        '</div>';
      $('xs-fit').hidden = false;
    } else $('xs-fit').hidden = true;
  }
  // chart of one section as SVG content; o: { hec: HEC-RAS row, edit: draw the points, view: fixed axes while dragging, uid: prefix of the ids in it }
  function drawXS(x, res, W, H, o = {}) {
    const u = UNITS[P.prj.units], p = S.prof, st = res && res.p[p], uid = o.uid || 'xs', m = { l: 56, r: 14, t: 22, b: 36 };
    const sx0 = x.sta[0], sx1 = x.sta[x.sta.length - 1];
    let z0 = Math.min(...x.elev), z1 = Math.max(...x.elev);
    if (res) res.p.forEach((s, q) => { if (shown(q)) z1 = Math.max(z1, s.eg); });
    const padz = (z1 - z0) * 0.08 || 1; z0 -= padz; z1 += padz;
    if (o.view) [z0, z1] = o.view.z;
    const X = o.view ? scale(...o.view.s, m.l, W - m.r) : scale(sx0, sx1, m.l, W - m.r), Y = scale(z0, z1, H - m.b, m.t);
    X.ticks = niceTicks(sx0, sx1, Math.max(3, Math.floor(W / 90))); Y.ticks = niceTicks(z0, z1, 5);
    X.ticks = X.ticks.filter(v => v >= sx0 && v <= sx1); Y.ticks = Y.ticks.filter(v => v >= z0 && v <= z1);
    let h = axes(W, H, m, X, Y, `${t('tipSta')} (${u.len})`, `Elevation (${u.len})`);
    const gr = R.ground(x), gpath = gr.sta.map((s, i) => `${X(s)},${Y(gr.elev[i])}`).join('L');
    // a levee keeps the land behind it dry until the water is above it
    const lvs = x.levee ? [x.levee.l, x.levee.r].map((l, i) => l && { ...l, right: i === 1, over: !!st && st.ws > l.el }).filter(Boolean) : [];
    if (st) {
      const wl = lvs.filter(l => !l.right && !l.over).reduce((a, l) => Math.max(a, l.sta), sx0), wr = lvs.filter(l => l.right && !l.over).reduce((a, l) => Math.min(a, l.sta), sx1);
      h += `<rect class="water" x="${X(wl)}" y="${Y(st.ws)}" width="${Math.max(0, X(wr) - X(wl))}" height="${Math.max(0, Y(z0) - Y(st.ws))}"/>`;
      res.p.forEach((o, q) => { if (q !== p && shown(q)) h += `<line class="ws other" x1="${X(sx0)}" x2="${X(sx1)}" y1="${Y(o.ws)}" y2="${Y(o.ws)}" style="stroke:${profColors[q % profColors.length]}"/>`; });
      h += `<line class="eg" x1="${X(sx0)}" x2="${X(sx1)}" y1="${Y(st.eg)}" y2="${Y(st.eg)}"/>`;
      h += `<line class="crit" x1="${X(sx0)}" x2="${X(sx1)}" y1="${Y(st.crit)}" y2="${Y(st.crit)}"/>`;
      h += `<line class="ws" x1="${X(wl)}" x2="${X(Math.max(wl, wr))}" y1="${Y(st.ws)}" y2="${Y(st.ws)}"/>`;
      if (o.hec) h += `<line class="hec" x1="${X(sx0)}" x2="${X(sx1)}" y1="${Y(o.hec.ws)}" y2="${Y(o.hec.ws)}"><title>HEC-RAS ${fx(o.hec.ws, 3)}</title></line>`;
    }
    h += `<path class="ground" d="M${X(sx0)},${Y(z0)}L${gpath}L${X(sx1)},${Y(z0)}Z"/>`;
    // blocked obstructions: the part above the natural ground, over the raised ground line
    if (x.block.length) {
      const np = x.sta.map((s, i) => `${X(s)},${Y(x.elev[i])}`).join('L');
      h += `<defs><clipPath id="${uid}-above"><path d="M${X(sx0)},${m.t}L${np}L${X(sx1)},${m.t}Z"/></clipPath></defs><g clip-path="url(#${uid}-above)">`;
      for (const b of x.block) {
        const a = Math.max(sx0, b.a), e = Math.min(sx1, b.b), top = Math.min(z1, b.el); if (!(e > a) || !(top > z0)) continue;
        h += `<rect class="block" x="${X(a)}" y="${Y(top)}" width="${X(e) - X(a)}" height="${Y(z0) - Y(top)}"><title>${esc(t('block'))} ${b.a}–${b.b} · el ${b.el}</title></rect>`;
      }
      h += '</g>';
    }
    for (const l of lvs) h += `<g class="levee${l.over ? ' off' : ''}"><line x1="${X(l.sta)}" x2="${X(l.sta)}" y1="${Y(Math.min(groundAt(x, l.sta), z1))}" y2="${Y(Math.min(l.el, z1))}"/><path d="M${X(l.sta) - 4},${Y(Math.min(l.el, z1))}h8"/><title>${esc(t('levee'))} ${l.sta} · el ${l.el}${l.over ? ' · ' + esc(t('leveeOver')) : ''}</title></g>`;
    // ineffective flow areas: hatched from the ground up to their elevation; faded once the water surface is above them (no longer ineffective)
    if (x.ineff.length) {
      h += `<defs><clipPath id="${uid}-air"><path d="M${X(sx0)},${m.t}L${gpath}L${X(sx1)},${m.t}Z"/></clipPath><pattern id="${uid}-hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="7" class="ineff-line"/></pattern></defs><g clip-path="url(#${uid}-air)">`;
      for (const b of x.ineff) {
        const a = Math.max(sx0, b.a), e = Math.min(sx1, b.b); if (!(e > a)) continue;
        const on = !st || b.perm || st.ws < b.el, top = Math.max(z0, Math.min(z1, b.el));
        h += `<g class="ineff${on ? '' : ' off'}"><rect style="fill:url(#${uid}-hatch)" x="${X(a)}" y="${Y(top)}" width="${X(e) - X(a)}" height="${Math.max(0, Y(z0) - Y(top))}"/><line x1="${X(a)}" x2="${X(e)}" y1="${Y(top)}" y2="${Y(top)}"/><title>${esc(t('ineff'))} ${b.a}–${b.b} · el ${b.el}${b.perm ? ' · ' + esc(t('ineffPerm')) : ''}${on ? '' : ' · ' + esc(t('ineffOff'))}</title></g>`;
      }
      h += '</g>';
    }
    // Manning regions
    x.mann.forEach(([s, n], i) => {
      const e = i + 1 < x.mann.length ? x.mann[i + 1][0] : sx1;
      if (i > 0) h += `<line class="nsep" x1="${X(s)}" x2="${X(s)}" y1="${m.t - 6}" y2="${H - m.b}"/>`;
      if (X(e) - X(s) > 34) h += `<text class="nlbl" x="${(X(s) + X(e)) / 2}" y="${m.t - 8}" text-anchor="middle">n ${n}</text>`;
    });
    for (const b of [x.bankL, x.bankR]) h += `<circle class="bankm" cx="${X(b)}" cy="${Y(groundAt(x, b))}" r="4.5"><title>${esc(t('bank'))} ${b}</title></circle>`;
    if (o.edit) x.sta.forEach((s, i) => { h += `<circle class="ept${i === ED.pt ? ' sel' : ''}" data-i="${i}" cx="${X(s)}" cy="${Y(x.elev[i])}" r="${i === ED.pt ? 6 : 4.5}"/>`; });
    return { h, X, Y, m, lvs, z: [z0, z1], s: o.view ? o.view.s : [sx0, sx1] };
  }

  // ---------- point editor ----------
  function keepUndo(flow) { UNDO.push({ G: structuredClone(S.G), F: flow ? structuredClone(S.F) : null, sel: Object.assign({}, sel) }); if (UNDO.length > 20) UNDO.shift(); }
  const editFail = (e) => { if (!e.code || !I18N.en.editErr[e.code]) throw e; showError(t('editErr')[e.code](e.data)); };
  // fn changes the geometry; structure: sections were added or deleted, so the results no longer fit
  function geoEdit(fn, structure) {
    keepUndo(structure);
    try { fn(); } catch (e) { UNDO.pop(); editFail(e); renderParams(); return false; }
    showError('');
    if (structure) needRun(true); else { renderParams(); renderXS(); renderProfile(); renderNet(); markChanged(); }
    return true;
  }
  $('xs-edit').addEventListener('click', () => { ED.on = !ED.on; ED.pt = -1; renderXS(); renderParams(); });
  const xsPt = (e) => { const r = $('xs-chart').getBoundingClientRect(); return [(e.clientX - r.left) * XSC.W / (r.width || 1), (e.clientY - r.top) * XSC.H / (r.height || 1)]; };
  const snap = (v) => +v.toFixed(2);
  $('xs-chart').addEventListener('pointerdown', (e) => {
    if (!ED.on || !XSC || e.button !== 0) return;
    const c = e.target.closest('.ept'), x = XSC.x; if (!c) { if (ED.pt >= 0) { ED.pt = -1; renderXS(); renderParams(); } return; }
    e.preventDefault(); if (document.activeElement) document.activeElement.blur();
    const i = ED.pt = +c.dataset.i, from = Object.fromEntries(['sta', 'elev', 'mann', 'bankL', 'bankR'].map(k => [k, x[k]])), start = xsPt(e), s0 = x.sta[i], z0 = x.elev[i], { X, Y } = XSC;
    let moved = false; { const d = drawXS(x, resOf(sel.k, sel.i), XSC.W, XSC.H); ED.view = { z: d.z, s: d.s }; }
    const mv = (ev) => {
      const q = xsPt(ev); if (!moved && Math.hypot(q[0] - start[0], q[1] - start[1]) < 3) return;
      if (!moved) { moved = true; keepUndo(false); $('xs-tip').hidden = true; }
      Object.assign(x, from);
      try { E.movePoint(x, i, snap(s0 + X.inv(q[0]) - X.inv(start[0])), snap(z0 + Y.inv(q[1]) - Y.inv(start[1]))); showError(''); } catch (er) { editFail(er); }
      renderXS();
    };
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); ED.view = null; renderXS(); renderParams(); if (moved) { renderProfile(); renderNet(); markChanged(); } };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    renderXS(); renderParams();
  });
  $('xs-chart').addEventListener('dblclick', (e) => {
    if (!ED.on || !XSC || e.target.closest('.ept')) return;
    const q = xsPt(e), s = snap(XSC.X.inv(q[0])), z = snap(XSC.Y.inv(q[1])); geoEdit(() => { ED.pt = E.addPoint(selXS(), s, z); });
  });
  document.addEventListener('keydown', (e) => {
    if (!ED.on || ED.pt < 0 || !selXS() || (e.key !== 'Delete' && e.key !== 'Backspace') || /^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName)) return;
    e.preventDefault(); const i = ED.pt; geoEdit(() => { E.removePoint(selXS(), i); ED.pt = -1; });
  });
  function undo() {
    const b = UNDO.pop(); if (!b) return;
    const same = b.G.reaches.every((r, i) => r.xs.length === S.G.reaches[i].xs.length);
    S.G = b.G; if (b.F) S.F = b.F; sel = b.sel; ED.pt = -1; ED.msg = ''; needRun(!same);
  }

  $('xs-chart').addEventListener('pointermove', (e) => {
    if (!XSC) return;
    const r = $('xs-chart').getBoundingClientRect(), px = (e.clientX - r.left) * XSC.W / r.width;
    const s = XSC.X.inv(px), x = XSC.x;
    const tip = $('xs-tip'), hair = $('xs-hair');
    if (s < x.sta[0] || s > x.sta[x.sta.length - 1]) { tip.hidden = true; if (hair) hair.setAttribute('visibility', 'hidden'); return; }
    const z = groundAt(x, s), u = UNITS[P.prj.units];
    hair.setAttribute('x1', XSC.X(s)); hair.setAttribute('x2', XSC.X(s)); hair.setAttribute('visibility', 'visible');
    tip.innerHTML = `<span class="t">${esc(t('tipSta'))} ${fx(s, 1)} ${u.len}</span><span class="r">${esc(t('tipGround'))}<b>${fx(z, 2)}</b></span>` +
      (XSC.st ? `<span class="r">${esc(t('ws'))}<b>${fx(XSC.st.ws, 2)}</b></span>${XSC.hr ? `<span class="r">HEC-RAS<b>${fx(XSC.hr.ws, 2)}</b></span>` : ''}<span class="r">${esc(t('tipDepth'))}<b>${fx(Math.max(0, XSC.st.ws - z), 2)}</b></span>` : '');
    tip.hidden = false;
    const bx = (e.clientX - r.left) + 14, w = tip.offsetWidth;
    tip.style.left = (bx + w > r.width ? bx - w - 28 : bx) + 'px'; tip.style.top = Math.max(0, e.clientY - r.top - 20) + 'px';
  });
  $('xs-chart').addEventListener('pointerleave', () => { $('xs-tip').hidden = true; const h = $('xs-hair'); if (h) h.setAttribute('visibility', 'hidden'); });
  const noteText = (n) => { const v = t('notes')[n.code]; return typeof v === 'function' ? v(n.code === 'struct' ? n : n.j || n.how) : v || n.code; };

  // ---------- profile chart ----------
  // PV: the visible window, kept per reach while the reach stays the same; x1 <= x0 shows the whole reach, z null fits
  // the elevation axis to what is visible
  let PFC = null;
  const PV = { k: null, g: null, x0: 0, x1: 0, z: null };
  // structures of a reach for the chart: position from the downstream end, width along the river, [bottom, top] of what is solid (bottom null: the bed)
  function structMarks(r, dist) {
    const out = [], fin = (P, j, f) => { const v = P.map(q => q[j]).filter(Number.isFinite); return v.length ? f(...v) : NaN; };
    for (const s of [...(r.structs || []), ...(r.lats || [])]) {
      const i = r.xs.findIndex((x, i) => x.rsN > s.rsN && i + 1 < r.xs.length && r.xs[i + 1].rsN <= s.rsN); if (i < 0) continue;
      const gap = dist[i] - dist[i + 1], name = `${t('structKind')[s.type]} RS ${s.rs}`;
      if (s.type === 6) { if (s.se.length > 1) { const lo = fin(s.se, 1, Math.min), x = Math.max(0, dist[i] - (s.dist || 0)); out.push({ name, x, w: Math.min(x, s.se[s.se.length - 1][0] - s.se[0][0]), boxes: [[null, lo]], dash: true }); } continue; }
      if (s.type === 5) { if (s.se.length > 1) out.push({ name, x: dist[i] - gap / 2, w: 0, boxes: [[null, fin(s.se, 1, Math.min)]] }); continue; }
      const d = s.deck; if (!d) continue;
      const top = fin(d.up, 1, Math.min), x = dist[i] - Math.min(gap, d.dist || 0), w = Math.min(gap, d.width || 0); if (!Number.isFinite(top)) continue;
      const lows = d.up.map(p => p[2]).filter(v => Number.isFinite(v) && v > R.minEl(r.xs[i])), low = lows.length ? Math.max(...lows) : NaN;
      if (s.type === 3) out.push({ name, x, w, boxes: [[Number.isFinite(low) && low < top ? low : top - 0.2, top]] });
      else if (s.groups.length) { const g = s.groups[0]; out.push({ name, x, w, boxes: [[g.zu + g.rise, top], [null, g.zu]].filter(b => b[0] == null || b[1] > b[0]) }); }
    }
    return out;
  }
  function renderProfile() {
    const svg = $('pf-chart');
    if (!P || !S) { svg.innerHTML = ''; return; }
    const reaches = S.G.reaches.filter(r => r.xs.length);
    const k = sel ? sel.k : R.key(reaches[0].river, reaches[0].reach);
    $('pf-reach').innerHTML = reaches.map(r => { const kk = R.key(r.river, r.reach); return `<option value="${esc(kk)}"${kk === k ? ' selected' : ''}>${esc(r.river)} · ${esc(r.reach)}</option>`; }).join('');
    $('pf-reach').hidden = reaches.length < 2;
    $('pf-hint').textContent = t('pfHint');
    if (PV.k !== k || PV.g !== S.G) { PV.k = k; PV.g = S.G; PV.x0 = 0; PV.x1 = 0; PV.z = null; } // another reach or geometry
    const W = Math.max(320, $('pf-box').clientWidth), H = Math.round(Math.min(380, Math.max(240, W * 0.3)));
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const d = drawPF(k, W, H, PV), { m, o, p, marks } = d;
    svg.innerHTML = d.h + `<line class="hair" id="pf-hair" x1="0" x2="0" y1="${m.t}" y2="${H - m.b}" visibility="hidden"/>` +
      `<rect class="hit" x="${m.l}" y="${m.t}" width="${W - m.l - m.r}" height="${H - m.t - m.b}"/>`;
    PFC = d;
    $('pz-lvl').textContent = d.whole && !PV.z ? '' : `${Math.round(d.dmax / (d.x1 - d.x0) * 100)}%`;
    let lg = `<span><span class="swatch" style="background:var(--ground-fill);border:1px solid var(--ground)"></span>${esc(t('bed'))}</span><span><span class="lkey dash" style="border-color:var(--ground)"></span>${esc(t('lob'))} / ${esc(t('rob'))}</span>`;
    if (marks.length) lg += `<span><span class="swatch" style="background:var(--struct)"></span>${esc(t('structs'))}</span>`;
    if (o) {
      lg += `<span><span class="lkey dash" style="border-color:var(--s-eg)"></span>EG ${esc(OUT.profiles[p])}</span><span><span class="lkey dash" style="border-color:var(--s-crit)"></span>Crit ${esc(OUT.profiles[p])}</span>`;
      if (d.hec) lg += '<span><span class="lkey dot" style="border-color:var(--s-hec)"></span>WS HEC-RAS</span>';
      if (o.res.some(s => s.p[p].notes.some(n => n.code === 'jump'))) lg += `<span><span style="color:var(--fill)">▼</span>${esc(t('jump'))}</span>`;
      // water surfaces: a button per profile shows or hides it
      lg += `<span class="profs">${OUT.profiles.map((pn, q) => `<button type="button" class="pbtn" data-q="${q}" aria-pressed="${shown(q)}"${q === p ? ' disabled' : ''}><span class="lkey" style="border-color:${profColors[q % profColors.length]};${q === p ? 'border-top-width:3px' : ''}"></span>WS ${esc(pn)}</button>`).join('')}${OUT.profiles.length > 1 ? `<small>${esc(t('showHint'))}</small>` : ''}</span>`;
    }
    $('pf-legend').innerHTML = lg;
  }
  $('pf-legend').addEventListener('click', (e) => { const b = e.target.closest('.pbtn'); if (!b) return; const q = +b.dataset.q; if (S.show.has(q)) S.show.delete(q); else S.show.add(q); renderProfile(); renderXS(); const n = $('pf-legend').querySelector(`[data-q="${q}"]`); if (n) n.focus(); });
  // v: the visible window { x0, x1, z }, x1 <= x0 for the whole reach
  function drawPF(k, W, H, v, uid = 'pf') {
    const r = reachOf(k), o = OUT && OUT.reaches.find(o => o.key === k), u = UNITS[P.prj.units], p = S.prof;
    // distances from the downstream end
    const N = r.xs.length, dist = new Array(N); let d = 0;
    for (let i = N - 1; i >= 0; i--) { dist[i] = d; if (i > 0) d += r.xs[i - 1].lenC; }
    const bed = r.xs.map(R.minEl), lb = r.xs.map(x => groundAt(x, x.bankL)), rb = r.xs.map(x => groundAt(x, x.bankR));
    const dmax = d || 1;
    const whole = !(v.x1 > v.x0), x0 = whole ? 0 : v.x0, x1 = whole ? dmax : v.x1;
    // elevation range of the sections in view (and the next one on each side, whose lines cross the edges)
    const vis = []; for (let i = 0; i < N; i++) if ((dist[i] >= x0 && dist[i] <= x1) || (i > 0 && dist[i - 1] >= x0 && dist[i] < x0) || (i + 1 < N && dist[i + 1] <= x1 && dist[i] > x1)) vis.push(i);
    let z0 = Math.min(...vis.map(i => bed[i])), z1 = Math.max(...vis.map(i => Math.max(lb[i], rb[i])));
    if (o) for (const i of vis) o.res[i].p.forEach((s, q) => { if (shown(q)) z1 = Math.max(z1, s.eg); });
    // structures in view, up to half the height again (a road far above the water is cut off)
    const marks = structMarks(r, dist), zTop = z1 + (z1 - z0) / 2; for (const s of marks) if (s.x >= x0 && s.x - s.w <= x1) z1 = Math.max(z1, Math.min(zTop, Math.max(...s.boxes.map(b => b[1]))));
    const padz = (z1 - z0) * 0.06 || 1; z0 -= padz; z1 += padz;
    if (v.z) [z0, z1] = v.z;
    const m = { l: 56, r: 34, t: 14, b: 36 };
    const X = scale(x0, x1, m.l, W - m.r), Y = scale(z0, z1, H - m.b, m.t);
    X.ticks = niceTicks(x0, x1, Math.max(3, Math.floor(W / 100))).filter(v => v >= x0 && v <= x1); Y.ticks = niceTicks(z0, z1, 5).filter(v => v >= z0 && v <= z1);
    let h = axes(W, H, m, X, Y, `Main channel distance (${u.len})`, `Elevation (${u.len})`);
    // everything drawn from the data stays inside the plot area when zoomed
    h += `<defs><clipPath id="${uid}-clip"><rect x="${m.l}" y="${m.t}" width="${W - m.l - m.r}" height="${H - m.t - m.b}"/></clipPath></defs><g clip-path="url(#${uid}-clip)">`;
    let hec = false;
    const line = (arr) => arr.map((v, i) => `${X(dist[i])},${Y(v)}`).join('L');
    if (o) {
      const ws = o.res.map(s => s.p[p].ws);
      h += `<path class="water" d="M${line(ws)}L${[...bed].reverse().map((v, j) => `${X(dist[N - 1 - j])},${Y(v)}`).join('L')}Z"/>`;
    }
    h += `<path class="bed" d="M${X(dist[0])},${H - m.b}L${line(bed)}L${X(dist[N - 1])},${H - m.b}Z"/>`;
    h += `<path class="bankl" d="M${line(lb)}"/><path class="bankl" d="M${line(rb)}" style="stroke-dasharray:1 3"/>`;
    const bedAt = (v) => { for (let i = 0; i + 1 < N; i++) if (v <= dist[i] && v >= dist[i + 1]) return bed[i + 1] + (bed[i] - bed[i + 1]) * (v - dist[i + 1]) / ((dist[i] - dist[i + 1]) || 1); return bed[N - 1]; };
    for (const s of marks) {
      const l = X(s.x - s.w), w = Math.max(3, X(s.x) - l); // the river flows to the left
      h += `<g class="struct"><title>${esc(s.name)}</title>` + s.boxes.map(([lo, hi]) => { const y1 = Y(hi), y0 = Y(lo == null ? bedAt(s.x) : lo); return `<rect x="${l}" y="${y1}" width="${w}" height="${Math.max(0, y0 - y1)}"${s.dash ? ' class="lat"' : ''}/>`; }).join('') + '</g>';
    }
    for (let i = 0; i < N; i++) h += `<line class="xsm${sel && sel.k === k && sel.i === i ? ' sel' : ''}" x1="${X(dist[i])}" x2="${X(dist[i])}" y1="${Y(bed[i])}" y2="${m.t}"/>`;
    if (o) {
      o.profiles = OUT.profiles;
      OUT.profiles.forEach((_, q) => { if (q !== p && shown(q)) h += `<path class="ws other" d="M${line(o.res.map(s => s.p[q].ws))}" style="stroke:${profColors[q % profColors.length]}"/>`; });
      h += `<path class="crit" d="M${line(o.res.map(s => s.p[p].crit))}"/>`;
      h += `<path class="eg" d="M${line(o.res.map(s => s.p[p].eg))}"/>`;
      h += `<path class="ws" d="M${line(o.res.map(s => s.p[p].ws))}" style="stroke:${profColors[p % profColors.length]}"/>`;
      // HEC-RAS's water surface of this profile: a dashed line with a mark at every section it has
      const hp = o.res.map((_, i) => hecAt(k, i)).map((x, i) => x && [X(dist[i]), Y(x.ws)]).filter(Boolean); hec = hp.length > 0;
      if (hec) h += `<path class="hec" d="M${hp.map(q => q.join(',')).join('L')}"/>` + hp.map(q => `<circle class="hecm" cx="${q[0]}" cy="${q[1]}" r="2.6"/>`).join('');
      o.res.forEach((s, i) => { if (s.p[p].notes.some(n => n.code === 'jump')) h += `<path class="jump" d="M${X(dist[i])},${Y(s.p[p].ws) - 12}l-5,-8h10z"><title>${esc(t('jump'))}</title></path>`; });
    }
    h += '</g>';
    return { h, X, Y, W, H, m, dist, k, o, r, p, dmax, x0, x1, z0, z1, whole, marks, hec };
  }
  $('pf-reach').addEventListener('change', (e) => select(e.target.value, 0));
  function pfNearest(e) {
    const r = $('pf-chart').getBoundingClientRect(), px = (e.clientX - r.left) * PFC.W / r.width, dv = PFC.X.inv(px);
    let bi = 0; PFC.dist.forEach((d, i) => { if (Math.abs(d - dv) < Math.abs(PFC.dist[bi] - dv)) bi = i; });
    return { i: bi, r };
  }
  $('pf-chart').addEventListener('pointermove', (e) => {
    if (!PFC) return;
    const { i, r } = pfNearest(e), x = PFC.r.xs[i], u = UNITS[P.prj.units], tip = $('pf-tip'), hair = $('pf-hair');
    const s = PFC.o && PFC.o.res[i].p[S.prof];
    hair.setAttribute('x1', PFC.X(PFC.dist[i])); hair.setAttribute('x2', PFC.X(PFC.dist[i])); hair.setAttribute('visibility', 'visible');
    tip.innerHTML = `<span class="t">RS ${esc(x.rs)} · ${esc(t('tipDist'))} ${fAuto(PFC.dist[i])} ${u.len}</span><span class="r">Min Ch El<b>${fx(R.minEl(x), 2)}</b></span>` +
      (s ? `<span class="r">W.S. Elev<b>${fx(s.ws, 2)}</b></span>${hecAt(PFC.k, i) ? `<span class="r">HEC-RAS<b>${fx(hecAt(PFC.k, i).ws, 2)}</b></span>` : ''}<span class="r">E.G. Elev<b>${fx(s.eg, 2)}</b></span><span class="r">Crit W.S.<b>${fx(s.crit, 2)}</b></span><span class="r">Vel Chnl<b>${fx(s.vch, 2)} ${u.v}</b></span><span class="r">Froude<b>${fx(s.fr, 2)}</b></span>` : '');
    tip.hidden = false;
    const bx = (e.clientX - r.left) + 14, w = tip.offsetWidth;
    tip.style.left = (bx + w > r.width ? bx - w - 28 : bx) + 'px'; tip.style.top = Math.max(0, e.clientY - r.top - 40) + 'px';
  });
  $('pf-chart').addEventListener('pointerleave', () => { $('pf-tip').hidden = true; const h = $('pf-hair'); if (h) h.setAttribute('visibility', 'hidden'); });
  $('pf-chart').addEventListener('click', (e) => { if (PFC && !PV.dragged) select(PFC.k, pfNearest(e).i); });
  // zoom: f > 1 zooms in around the chart point (px, py); horizontal unless vertical
  const pfPt = (e) => { const r = $('pf-chart').getBoundingClientRect(); return [(e.clientX - r.left) * PFC.W / (r.width || 1), (e.clientY - r.top) * PFC.H / (r.height || 1)]; };
  function pfZoom(f, px, py, vertical) {
    if (!PFC) return;
    const { X, Y, x0, x1, z0, z1, dmax } = PFC;
    if (vertical) {
      const c = py != null ? Y.inv(py) : (z0 + z1) / 2, h = (z1 - z0) / f;
      PV.z = [c - (c - z0) / (z1 - z0) * h, c + (z1 - c) / (z1 - z0) * h];
    } else {
      const c = px != null ? Math.min(x1, Math.max(x0, X.inv(px))) : (x0 + x1) / 2;
      const w = Math.max(dmax / 2000, (x1 - x0) / f);
      if (w >= dmax) { PV.x0 = 0; PV.x1 = 0; }
      else { const a = Math.min(dmax - w, Math.max(0, c - (c - x0) / (x1 - x0) * w)); PV.x0 = a; PV.x1 = a + w; }
    }
    renderProfile();
  }
  $('pf-chart').addEventListener('wheel', (e) => {
    if (!PFC) return; e.preventDefault();
    const [px, py] = pfPt(e); pfZoom(Math.exp(-(e.deltaY || e.deltaX) * 0.0015), px, py, e.shiftKey);
  }, { passive: false });
  $('pf-chart').addEventListener('pointerdown', (e) => {
    if (!PFC || e.button !== 0) return;
    const start = pfPt(e), v = { x0: PFC.x0, x1: PFC.x1, z0: PFC.z0, z1: PFC.z1 }, pw = PFC.W - PFC.m.l - PFC.m.r, ph = PFC.H - PFC.m.t - PFC.m.b;
    const zoomed = PV.x1 > PV.x0;
    PV.dragged = false;
    const mv = (ev) => {
      const q = pfPt(ev), dx = q[0] - start[0], dy = q[1] - start[1];
      if (!PV.dragged && Math.hypot(dx, dy) < 4) return;
      if (!PV.dragged) { PV.dragged = true; $('pf-chart').classList.add('drag'); $('pf-tip').hidden = true; }
      if (zoomed) { const w = v.x1 - v.x0, a = Math.min(PFC.dmax - w, Math.max(0, v.x0 - dx / pw * w)); PV.x0 = a; PV.x1 = a + w; }
      if (PV.z) { const h = v.z1 - v.z0, b = v.z0 + dy / ph * h; PV.z = [b, b + h]; }
      if (zoomed || PV.z) renderProfile();
    };
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); $('pf-chart').classList.remove('drag'); setTimeout(() => { PV.dragged = false; }, 0); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
  });
  const pfAll = () => { PV.x0 = 0; PV.x1 = 0; PV.z = null; renderProfile(); };
  $('pf-chart').addEventListener('dblclick', pfAll);
  $('pz-all').addEventListener('click', pfAll);
  $('pz-in').addEventListener('click', () => pfZoom(1.5));
  $('pz-out').addEventListener('click', () => pfZoom(1 / 1.5));

  // ---------- cross section editor ----------
  function renderParams() {
    const x = selXS();
    if (!x) { $('params').innerHTML = ''; $('p-title').textContent = ''; return; }
    const u = UNITS[P.prj.units], o = JSON.parse(x.orig);
    $('p-title').textContent = t('paramsOf', x.rs);
    $('p-hint').textContent = t('paramsHint', geomFile());
    const fld = (id, lab, v, v0, un) => `<div class="field"><label for="xp-${id}">${esc(lab)}${un ? `<span class="u">${un}</span>` : ''}</label><input id="xp-${id}" data-f="${id}" inputmode="decimal" value="${v}" class="${v !== v0 ? 'changed' : ''}" title="${esc(t('fileVal', v0))}"></div>`;
    let h = '';
    if (x.desc) h += `<div class="uh" style="white-space:normal">${esc(x.desc)}</div>`;
    h += fld('lenL', t('lenL'), x.lenL, o[0], u.len) + fld('lenC', t('lenC'), x.lenC, o[1], u.len) + fld('lenR', t('lenR'), x.lenR, o[2], u.len);
    h += fld('bankL', t('bankL'), x.bankL, o[4], u.len) + fld('bankR', t('bankR'), x.bankR, o[5], u.len);
    h += fld('cnt', t('cnt'), x.cnt, o[7]) + fld('exp', t('exp'), x.exp, o[6]);
    h += `<div class="group-title">${esc(t('mannTitle'))}</div><div class="n-grid">` + x.mann.map(([s, n], i) => {
      const n0 = o[3][i] ? o[3][i][1] : null;
      return `<div class="field"><label for="xp-n${i}">${esc(t('nAt', s))}</label><input id="xp-n${i}" data-n="${i}" inputmode="decimal" value="${n}" class="${n !== n0 ? 'changed' : ''}" title="${esc(t('fileVal', n0))}"></div>`;
    }).join('') + '</div>';
    const cell = (f, i, v) => ED.on ? `<input data-${f}="${i}" inputmode="decimal" value="${v}" aria-label="${f === 's' ? 'Sta' : 'Elev'} ${i + 1}">` : v, pc = (i) => `${x.sta[i] === x.bankL || x.sta[i] === x.bankR ? 'bank' : ''}${ED.on && i === ED.pt ? ' on' : ''}`;
    h += `<div class="group-title">${esc(t('seTitle'))} · ${x.sta.length}</div><div class="se"><table><tbody><tr><th>Sta</th>${x.sta.map((s, i) => `<td class="${pc(i)}">${cell('s', i, s)}</td>`).join('')}</tr><tr><th>Elev</th>${x.elev.map((z, i) => `<td class="${pc(i)}">${cell('z', i, z)}</td>`).join('')}</tr></tbody></table></div>`;
    if (ED.on) h += `<div class="row-actions"><button type="button" class="btn ghost sm" data-act="addpt"${ED.pt < 0 || ED.pt >= x.sta.length - 1 ? ' disabled' : ''}>${esc(t('addPt'))}</button><button type="button" class="btn ghost sm" data-act="delpt"${ED.pt < 0 ? ' disabled' : ''}>${esc(t('delPt'))}</button><span class="hint">${esc(t('editHint'))}</span></div>`;
    const r = reachOf(sel.k), last = sel.i >= r.xs.length - 1;
    h += `<div class="group-title">${esc(t('secTools'))}</div><div class="row-actions sectools">
      <label>${esc(t('insXs'))} <input id="xp-ins" inputmode="numeric" value="1"></label><button type="button" class="btn ghost sm" data-act="ins"${last ? ' disabled' : ''}>${esc(t('insGo'))}</button>
      <label>${esc(t('fillXs'))} <input id="xp-fill" inputmode="decimal" value="${+(Math.max(...r.xs.slice(0, -1).map(q => q.lenC), 0) / 2).toPrecision(3)}"> ${u.len}</label><button type="button" class="btn ghost sm" data-act="fill">${esc(t('insGo'))}</button>
      <button type="button" class="btn ghost sm" data-act="del">${esc(t('delXs'))}</button><button type="button" class="btn ghost sm" data-act="undo"${UNDO.length ? '' : ' disabled'}>${esc(t('undo'))}</button>
      <span class="hint" role="status">${esc(ED.msg)}</span></div>`;
    $('params').innerHTML = h;
  }
  $('params').addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]'); if (!b || !selXS()) return;
    const x = selXS(), r = reachOf(sel.k), i = sel.i, act = b.dataset.act, bad = (c) => { const e = new Error(c); e.code = c; throw e; };
    ED.msg = '';
    if (act === 'undo') { undo(); return; }
    if (act === 'addpt') { const j = ED.pt; geoEdit(() => { ED.pt = E.addPoint(x, (x.sta[j] + x.sta[j + 1]) / 2, (x.elev[j] + x.elev[j + 1]) / 2); }); return; }
    if (act === 'delpt') { const j = ED.pt; geoEdit(() => { E.removePoint(x, j); ED.pt = -1; }); return; }
    const said = [];
    geoEdit(() => {
      if (act === 'ins') { const n = +$('xp-ins').value; if (!(Number.isInteger(n) && n >= 1 && n <= 50)) bad('badCount'); const m = E.insertXS(r, i, n); said.push(t('madeXs', n)); if (m.lost.length) said.push(t('lost', m.lost)); }
      if (act === 'fill') { const m = E.fillReach(r, parseFloat($('xp-fill').value)); said.push(m.n ? t('madeXs', m.n) : t('fillNone')); if (m.skipped) said.push(t('fillSkip', m.skipped)); if (m.lost.length) said.push(t('lost', m.lost)); sel.i = r.xs.indexOf(x); }
      if (act === 'del') { E.removeXS(S.G, S.F, r, i); sel.i = Math.min(i, r.xs.length - 1); said.push(t('goneXs', x.rs)); }
      ED.pt = -1; ED.msg = said.join(' · ');
    }, true);
  });
  $('params').addEventListener('focusin', (e) => { const j = e.target.dataset.s ?? e.target.dataset.z; if (j == null || ED.pt === +j) return; ED.pt = +j; renderXS(); $('params').querySelectorAll('.se td').forEach((c, q) => c.classList.toggle('on', q % selXS().sta.length === ED.pt)); $('params').querySelectorAll('[data-act="delpt"]').forEach(b => { b.disabled = false; }); $('params').querySelectorAll('[data-act="addpt"]').forEach(b => { b.disabled = ED.pt >= selXS().sta.length - 1; }); });
  $('params').addEventListener('change', (e) => {
    const el = e.target, x = selXS(); if (!x || el.closest('.sectools')) return;
    const v = parseFloat(el.value);
    if (el.dataset.s != null || el.dataset.z != null) {
      const j = +(el.dataset.s ?? el.dataset.z), isS = el.dataset.s != null;
      if (!Number.isFinite(v) || (isS && ((j > 0 && v < x.sta[j - 1]) || (j + 1 < x.sta.length && v > x.sta[j + 1])))) { el.setAttribute('aria-invalid', 'true'); showError(t('editErr')[Number.isFinite(v) ? 'order' : 'badPoint']()); return; }
      ED.pt = j; geoEdit(() => E.movePoint(x, j, isS ? v : x.sta[j], isS ? x.elev[j] : v)); return;
    }
    const label = el.closest('.field') ? el.closest('.field').querySelector('label').textContent : '';
    const bad = !Number.isFinite(v) || (el.dataset.n != null && !(v > 0)) || (el.dataset.f && el.dataset.f.startsWith('len') && v < 0);
    if (bad) { el.setAttribute('aria-invalid', 'true'); showError(t('badNum', label)); return; }
    el.removeAttribute('aria-invalid'); showError(''); keepUndo(false);
    if (el.dataset.n != null) x.mann[+el.dataset.n][1] = v; else x[el.dataset.f] = v;
    renderParams(); renderXS(); markChanged();
  });

  // ---------- summary table ----------
  const COLS = [
    ['Q Total', 'q', (s) => fAuto(s.Q)], ['Min Ch El', 'len', (s) => fx(s.minEl, 2)], ['W.S. Elev', 'len', (s) => fx(s.ws, 2)], ['Crit W.S.', 'len', (s) => fx(s.crit, 2)],
    ['E.G. Elev', 'len', (s) => fx(s.eg, 2)], ['E.G. Slope', '', (s) => fSlope(s.sf)], ['Vel Chnl', 'v', (s) => fx(s.vch, 2)], ['Flow Area', 'a', (s) => fAuto(s.A)],
    ['Top Width', 'len', (s) => fAuto(s.T)], ['Froude # Chl', '', (s) => fx(s.fr, 2)],
  ];
  function renderTable() {
    const tb = $('summary');
    if (!OUT) { tb.innerHTML = ''; $('t-hint').textContent = ''; return; }
    const u = UNITS[OUT.units], p = S.prof;
    $('t-hint').textContent = t('tHint', OUT.profiles[p]);
    if (S.cmp >= OUT.profiles.length || S.cmp === p) S.cmp = -1;
    opts($('t-cmp'), [['-1', t('cmpNone')], ...OUT.profiles.map((n, q) => [String(q), n]).filter((_, q) => q !== p)], String(S.cmp)); $('t-cmp-box').hidden = OUT.profiles.length < 2;
    const hec = HM && HM.n > 0, cmp = S.cmp >= 0 ? S.cmp : null, tol = OUT.units === 'SI' ? 0.02 : 0.06;
    const extra = [...(hec ? [`HEC-RAS W.S.<br>(${u.len})`, `Δ W.S.<br>(${u.len})`] : []), ...(cmp != null ? [`W.S. ${esc(OUT.profiles[cmp])}<br>(${u.len})`, `Δ W.S.<br>(${u.len})`] : [])];
    const more = (o, i, s) => { const x = hec ? hecAt(o.key, i) : null, c = cmp != null ? o.res[i].p[cmp] : null; return (hec ? `<td class="sep">${x ? fx(x.ws, 2) : '—'}</td><td class="${x && Math.abs(s.ws - x.ws) > tol ? 'err-hi' : ''}">${x ? fSign(s.ws - x.ws) : '—'}</td>` : '') + (c ? `<td class="sep">${fx(c.ws, 2)}</td><td>${fSign(s.ws - c.ws)}</td>` : ''); };
    let h = `<thead><tr><th>River Sta</th><th>River · Reach</th>${COLS.map(c => `<th>${esc(c[0])}${c[1] ? `<br>(${u[c[1]]})` : ''}</th>`).join('')}${extra.map(c => `<th>${c}</th>`).join('')}<th style="text-align:left">${esc(t('thNotes'))}</th></tr></thead><tbody>`;
    for (const o of OUT.reaches) o.res.forEach((r, i) => {
      const s = r.p[p], isSel = sel && sel.k === o.key && sel.i === i;
      const notes = s.notes.filter(n => n.code !== 'superCtl').map(noteText).join(', ');
      h += `<tr tabindex="0" data-k="${esc(o.key)}" data-i="${i}" class="${isSel ? 'sel' : ''}"><td>${esc(r.rs)}</td><td>${esc(o.river)} · ${esc(o.reach)}</td>${COLS.map(c => `<td${c[0] === 'Froude # Chl' && s.fr > 1 ? ' class="err-mid"' : ''}>${c[2](s)}</td>`).join('')}${more(o, i, s)}<td class="flag">${esc(notes)}</td></tr>`;
    });
    tb.innerHTML = h + '</tbody>';
  }
  $('t-cmp').addEventListener('change', (e) => { S.cmp = +e.target.value; renderTable(); });

  // ---------- warnings by section ----------
  // → [{ o, i, rs, list: [{ text, profs }] }] for the sections that have any
  function sectionWarnings() {
    const out = [];
    for (const o of OUT.reaches) {
      const r = { xs: o.res.map(s => s.x), structs: (reachOf(o.key) || {}).structs };
      o.res.forEach((s, i) => {
        const by = new Map(); // the same check in several profiles is one line, with the value farthest off
        s.p.forEach((st, p) => {
          const add = (code, text, v) => { const e = by.get(code) || { profs: [], v: -1, text }; e.profs.push(p); if (v == null || v > e.v) { e.v = v == null ? e.v : v; e.text = text; } by.set(code, e); };
          for (const n of st.notes) if (['crit', 'jump', 'noBC', 'noBal', 'noBalCrit'].includes(n.code) && !(n.code === 'crit' && st.notes.some(q => q.code === 'noBalCrit'))) add(n.code, noteText(n));
          const struct = i + 1 < o.res.length && (R.structAt(r, i) || (r.structs || []).some(q => q.rsN < r.xs[i].rsN && q.rsN > r.xs[i + 1].rsN));
          for (const c of R.sectionChecks(OUT, o, i, p, struct)) add(c.code, t('checks')[c.code](c.v), c.code === 'kRatio' ? Math.max(c.v, 1 / c.v) : c.v);
          const over = st.ws - Math.min(groundAt(s.x, s.x.bankL), groundAt(s.x, s.x.bankR)); if (over > 0) add('over', t('checks').over(over), over);
        });
        if (by.size) out.push({ o, i, rs: s.rs, list: [...by.values()] });
      });
    }
    return out;
  }
  const profList = (q) => q.length === OUT.profiles.length && q.length > 1 ? t('wAll') : q.map(p => OUT.profiles[p]).join(', ');
  function renderWarns() {
    $('w-panel').hidden = !OUT; if (!OUT) return;
    const W = sectionWarnings(), total = OUT.reaches.reduce((a, o) => a + o.res.length, 0);
    $('w-hint').textContent = t('wHint', W.length, total);
    $('warns').innerHTML = W.length ? `<thead><tr><th>River Sta</th><th>River · Reach</th><th>${esc(t('wWhat'))}</th><th>Profile</th></tr></thead><tbody>${W.map(w => w.list.map((l, j) => `<tr tabindex="0" data-k="${esc(w.o.key)}" data-i="${w.i}"><td>${j ? '' : esc(w.rs)}</td><td>${j ? '' : esc(`${w.o.river} · ${w.o.reach}`)}</td><td class="flag">${esc(l.text)}</td><td class="flag pr">${esc(profList(l.profs))}</td></tr>`).join('')).join('')}</tbody>` : `<tbody><tr><td>${esc(t('wNone'))}</td></tr></tbody>`;
  }
  const goWarn = (e) => { const r = e.target.closest('tr[data-k]'); if (r) { select(r.dataset.k, +r.dataset.i); $('main').scrollIntoView({ block: 'start', behavior: 'smooth' }); } };
  $('warns').addEventListener('click', goWarn);
  $('warns').addEventListener('keydown', (e) => { if (e.key === 'Enter') goWarn(e); });

  // ---------- Excel and PDF ----------
  const outName = (ext) => `${(P.name || 'ras').replace(/[^\wก-๙\-]+/g, '_')}_${S.plan.replace(/\W/g, '')}.${ext}`;
  const modelInfo = () => {
    const pl = P.plans.find(p => p.ext === S.plan) || {}, gf = P.geoms.find(g => g.ext === S.geomExt), ff = P.flows.find(f => f.ext === S.flowExt), ch = [geomEdited() && geomFile(), flowEdited() && flowFile()].filter(Boolean);
    return [['Project', P.name], ['Plan', `${S.plan} · ${pl.title || ''}`], ['Geometry', `${gf.file} · ${gf.title}`], ['Steady flow', `${ff.file} · ${ff.title}`], [t('regime'), t('regimes')[OUT.regime] || OUT.regime], ['Units', OUT.units === 'SI' ? 'SI' : 'US customary'],
      ...(S.scale !== 1 ? [[t('qScale'), `${+(S.scale * 100).toFixed(4)}%`]] : []), ...(ch.length ? [[t('repEdited'), ch.join(', ')]] : []), ...(status === 'pending' ? [['!', t('repPend')]] : []), ...(HM && HM.n ? [['HEC-RAS', t('hecInfo', HM.n, HM.total, HRES[S.plan].file) + (hecStale() ? ' · ' + t('hecStale') : '')]] : []), [t('repAt'), new Date().toLocaleString(LANG === 'th' ? 'th-TH' : 'en-GB')]];
  };
  $('t-xlsx').addEventListener('click', () => {
    if (!OUT) return;
    const u = UNITS[OUT.units], H = (a) => a.map(v => ({ v, s: 'head' })), n = (v, s = 'n3') => ({ v, s }), tol = OUT.units === 'SI' ? 0.02 : 0.06;
    const keys = [['Q Total', u.q, 'Q'], ['Min Ch El', u.len, 'minEl'], ['W.S. Elev', u.len, 'ws'], ['Crit W.S.', u.len, 'crit'], ['E.G. Elev', u.len, 'eg'], ['E.G. Slope', '', 'sf', 'sci'], ['Vel Chnl', u.v, 'vch'], ['Flow Area', u.a, 'A', 'n2'], ['Top Width', u.len, 'T', 'n2'], ['Froude # Chl', '', 'fr']];
    const rows = [H(['River', 'Reach', 'River Sta', 'Profile', ...keys.map(k => k[0] + (k[1] ? ` (${k[1]})` : '')), `Q Left (${u.q})`, `Q Channel (${u.q})`, `Q Right (${u.q})`, t('thNotes')])], hec = [H(['River', 'Reach', 'River Sta', 'Profile', ...['W.S. Elev', 'E.G. Elev', 'Crit W.S.', 'Vel Chnl'].flatMap(k => [`${k} HEC-RAS`, k, `Δ ${k}`])])];
    for (const o of OUT.reaches) o.res.forEach((r, i) => r.p.forEach((s, q) => {
      const id = [o.river, o.reach, r.rs, OUT.profiles[q]];
      rows.push([...id, ...keys.map(k => n(s[k[2]], k[3])), ...s.q.map(v => n(v)), s.notes.map(noteText).join('; ')]);
      const x = hecAt(o.key, i, q); if (x) hec.push([...id, ...['ws', 'eg', 'crit', 'vch'].flatMap(k => [n(x[k]), n(s[k]), n(s[k] - x[k], k === 'ws' && Math.abs(s[k] - x[k]) > tol ? 'n3bad' : 'n3')])]);
    }));
    const W = sectionWarnings(), bytes = MiniXlsx.build([
      { name: t('shInfo'), widths: [24, 70], rows: [[{ v: t('repTitle'), s: 'title' }], [], ...modelInfo(), [], [{ v: t('repBy'), s: 'bad' }], ...OUT.warnings.map(w => ['', { v: planWarning(w), s: 'bad' }])] },
      { name: t('shRes'), freeze: 1, widths: [16, 16, 11, 16, ...keys.map(() => 12), 12, 12, 12, 50], rows },
      { name: t('shWarn'), freeze: 1, widths: [16, 16, 11, 70, 50], rows: [H(['River', 'Reach', 'River Sta', t('wWhat'), 'Profile']), ...W.flatMap(w => w.list.map(l => [w.o.river, w.o.reach, w.rs, l.text, profList(l.profs)]))] },
      ...(hec.length > 1 ? [{ name: t('shHec'), freeze: 1, widths: [16, 16, 11, 16, ...Array(12).fill(13)], rows: hec }] : []),
    ]);
    saveAs(outName('xlsx'), bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  });
  // The report is a separate part of the page that only prints: charts of every reach, the table of the current profile and
  // the warnings; the browser makes the PDF
  function buildReport(sections) {
    const u = UNITS[OUT.units], p = S.prof, svg = (cls, W, H, h) => `<svg class="${cls}" viewBox="0 0 ${W} ${H}">${h}</svg>`;
    let h = `<h1>${esc(t('repTitle'))}</h1><p class="by">${esc(t('repBy'))}</p><table class="info"><tbody>${modelInfo().map(([a, b]) => `<tr><th>${esc(a)}</th><td>${esc(b)}</td></tr>`).join('')}</tbody></table>`;
    if (OUT.warnings.length) h += `<ul class="warns">${OUT.warnings.map(w => `<li>${esc(planWarning(w))}</li>`).join('')}</ul>`;
    h += `<h2>${esc(t('pfTitle'))} · ${esc(OUT.profiles[p])}</h2>`;
    OUT.reaches.forEach((o, j) => { const d = drawPF(o.key, 1000, 330, {}, 'rp' + j); h += `<figure><figcaption>${esc(o.river)} · ${esc(o.reach)}</figcaption>${svg('pf-svg', 1000, 330, d.h)}</figure>`; });
    h += `<p class="keys"><span><span class="lkey" style="border-color:${profColors[p % profColors.length]};border-top-width:3px"></span>WS ${esc(OUT.profiles[p])}</span>${OUT.profiles.map((n, q) => q !== p && shown(q) ? `<span><span class="lkey" style="border-color:${profColors[q % profColors.length]}"></span>WS ${esc(n)}</span>` : '').join('')}<span><span class="lkey dash" style="border-color:var(--s-eg)"></span>EG</span><span><span class="lkey dash" style="border-color:var(--s-crit)"></span>Crit</span>${HM && HM.n ? '<span><span class="lkey dot" style="border-color:var(--s-hec)"></span>HEC-RAS</span>' : ''}</p>`;
    const hec = HM && HM.n > 0;
    h += `<h2>${esc(t('tblTitle'))} · ${esc(OUT.profiles[p])}</h2><table class="res"><thead><tr><th>River Sta</th><th>River · Reach</th>${COLS.map(c => `<th>${esc(c[0])}${c[1] ? `<br>(${u[c[1]]})` : ''}</th>`).join('')}${hec ? `<th>HEC-RAS W.S.<br>(${u.len})</th><th>Δ W.S.<br>(${u.len})</th>` : ''}</tr></thead><tbody>`;
    for (const o of OUT.reaches) o.res.forEach((r, i) => { const s = r.p[p], x = hecAt(o.key, i); h += `<tr><td>${esc(r.rs)}</td><td>${esc(o.river)} · ${esc(o.reach)}</td>${COLS.map(c => `<td>${c[2](s)}</td>`).join('')}${hec ? `<td>${x ? fx(x.ws, 2) : '—'}</td><td>${x ? fSign(s.ws - x.ws) : '—'}</td>` : ''}</tr>`; });
    const W = sectionWarnings();
    h += `</tbody></table><h2>${esc(t('wTitle'))}</h2>` + (W.length ? `<table class="res"><thead><tr><th>River Sta</th><th>River · Reach</th><th class="tx">${esc(t('wWhat'))}</th><th class="tx">Profile</th></tr></thead><tbody>${W.map(w => w.list.map(l => `<tr><td>${esc(w.rs)}</td><td>${esc(w.o.river)} · ${esc(w.o.reach)}</td><td class="tx">${esc(l.text)}</td><td class="tx">${esc(profList(l.profs))}</td></tr>`).join('')).join('')}</tbody></table>` : `<p>${esc(t('wNone'))}</p>`);
    if (sections) { h += '<div class="xsgrid">'; OUT.reaches.forEach((o, a) => o.res.forEach((r, i) => { const d = drawXS(r.x, r, 640, 300, { hec: hecAt(o.key, i), uid: `rx${a}-${i}` }); h += `<figure><figcaption>${esc(o.river)} · ${esc(o.reach)} · RS ${esc(r.rs)} · WS ${fx(r.p[p].ws, 2)} ${u.len}</figcaption>${svg('xs-svg', 640, 300, d.h)}</figure>`; })); h += '</div>'; }
    $('report').innerHTML = h;
  }
  $('t-pdf').addEventListener('click', () => {
    if (!OUT) return;
    buildReport($('pdf-xs').checked);
    // printed in the light theme, with the report's name as the suggested file name
    const root = document.documentElement, theme = root.dataset.theme, title = document.title;
    const done = () => { window.removeEventListener('afterprint', done); if (theme) root.dataset.theme = theme; else delete root.dataset.theme; document.title = title; document.body.classList.remove('printing'); $('report').innerHTML = ''; };
    root.dataset.theme = 'light'; document.title = outName('pdf').replace(/\.pdf$/, ''); document.body.classList.add('printing');
    window.addEventListener('afterprint', done); window.print();
  });
  $('summary').addEventListener('click', (e) => { const r = e.target.closest('tr[data-k]'); if (r) select(r.dataset.k, +r.dataset.i); });
  $('summary').addEventListener('keydown', (e) => { if (e.key === 'Enter') { const r = e.target.closest('tr[data-k]'); if (r) select(r.dataset.k, +r.dataset.i); } });
  function saveAs(name, text, type = 'text/plain') {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  $('t-csv').addEventListener('click', () => {
    if (!OUT) return;
    const u = UNITS[OUT.units];
    const head = ['River', 'Reach', 'River Sta', 'Profile', ...COLS.map(c => c[0] + (c[1] ? ` (${u[c[1]]})` : '')), 'Q Left', 'Q Channel', 'Q Right', 'Notes'];
    const rows = [head];
    for (const o of OUT.reaches) for (const r of o.res) r.p.forEach((s, q) => rows.push([o.river, o.reach, r.rs, OUT.profiles[q], s.Q, s.minEl, s.ws, s.crit, s.eg, s.sf, s.vch, s.A, s.T, s.fr, ...s.q, s.notes.map(noteText).join('; ')]
      .map(v => typeof v === 'number' ? +v.toPrecision(7) : v)));
    const csv = rows.map(r => r.map(v => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v).join(',')).join('\r\n');
    saveAs(`${(P.name || 'ras').replace(/[^\w\-]+/g, '_')}_profile_output.csv`, '﻿' + csv, 'text/csv');
  });

  // ---------- project files ----------
  const flowUnsteady = () => S && P.flows.find(f => f.ext === S.flowExt).unsteady;
  const steadyName = () => flowFile().replace(/\.u(\d\d)$/i, '.f$1') + ' (steady)';
  function fileText(n) {
    if (S && flowUnsteady() && n === steadyName()) return R.writeFlow(S.F);
    if (S && n === geomFile() && geomEdited()) return R.writeGeom(S.G);
    if (S && n === flowFile() && flowEdited() && !flowUnsteady()) return R.writeFlow(S.F);
    return P.files[n];
  }
  const isEdited = (n) => S && ((n === geomFile() && geomEdited()) || (flowEdited() && n === (flowUnsteady() ? steadyName() : flowFile())));
  function renderTabs() {
    if (!P) { $('tabs').innerHTML = ''; return; }
    const names = Object.keys(P.files).sort((a, b) => (/\.prj$/i.test(b) - /\.prj$/i.test(a)) || a.localeCompare(b));
    if (S && flowUnsteady()) names.splice(names.indexOf(flowFile()) + 1, 0, steadyName());
    if (!names.includes(curFile)) curFile = names[0];
    $('tabs').innerHTML = names.map(n => `<button class="tab" role="tab" aria-selected="${n === curFile}" data-n="${esc(n)}">${esc(n)}${isEdited(n) ? '<span class="dot"></span>' : ''}</button>`).join('');
  }
  $('tabs').addEventListener('click', (e) => { const b = e.target.closest('.tab'); if (b) { curFile = b.dataset.n; renderTabs(); renderFile(); } });
  function renderFile() {
    if (!P || !curFile) { $('file').textContent = ''; return; }
    const txt = fileText(curFile) || '';
    const used = [geomFile(), flowFile(), P.prjName, (P.plans.find(p => p.ext === S.plan) || {}).file];
    $('file-desc').textContent = `${curFile} · ${txt.split(/\r?\n/).length} lines · ${S && flowUnsteady() && curFile === steadyName() ? t('fDerived') : isEdited(curFile) ? t('fEdited') : used.includes(curFile) ? t('fAsLoaded') : t('fUnused')}`;
    const lines = txt.split(/\r?\n/).slice(0, 4000);
    $('file').innerHTML = lines.map(l => {
      const i = l.indexOf('=');
      if (i > 0 && !/^\s/.test(l)) { const k = l.slice(0, i); return `<span class="k">${esc(k)}</span>=${/^(Type RM|River Reach|Junct Name|River Rch|Boundary for)/.test(k) ? `<span class="b">${esc(l.slice(i + 1))}</span>` : esc(l.slice(i + 1))}`; }
      return esc(l);
    }).join('\n') + (txt.split(/\r?\n/).length > 4000 ? '\n…' : '');
  }
  $('copy').addEventListener('click', async () => { if (!P) return; try { await navigator.clipboard.writeText(fileText(curFile)); $('copy').textContent = t('copied'); setTimeout(() => { $('copy').textContent = t('copy'); }, 1200); } catch (_) {} });
  $('download').addEventListener('click', () => { if (P) saveAs(curFile.replace(' (steady)', ''), fileText(curFile)); });

  // ---------- resize ----------
  let rz = 0;
  new ResizeObserver(() => { cancelAnimationFrame(rz); rz = requestAnimationFrame(() => { if (P && S) { renderNet(); renderXS(); renderProfile(); } }); }).observe(document.body);

  // ---------- boot ----------
  applyStatic();
  renderProjects();
  const first = SAMPLES.find(s => s.id === $('sel-proj').value) || SAMPLES[0];
  if (first) openProject(first.files, first.name);
})();
