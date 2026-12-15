# แนวทางพัฒนา HEC-RAS Web Runner

สถานะ ณ 2026-12-15: steady flow ในช่องน้ำเปิดที่ไม่มีโครงสร้าง ระดับน้ำตรงกับ HEC-RAS 7.0.2 ภายใน 1–3 มม.
(Huai Chan, Khlong Tha, Mae Nam Sai, โมเดลทดสอบระยะที่ 2) และ Kraseaw ต่างไม่เกิน 0.016 ม. ยกเว้น RS 50000–52000 Min (ดู README)

ลำดับ: ทำให้ตรงกับ HEC-RAS ให้ครบ → รองรับโมเดลจริงที่มีโครงสร้าง → ทำให้ใช้งานจริงได้ → unsteady

## ระยะที่ 1: ปิดช่องว่างที่เหลือ

- [x] RS 235 Peak ของ Kraseaw: หา critical depth ด้วยวิธี parabolic แบบที่ HEC-RAS ทำจริง (ถอดจาก log)
  ตอนนี้ได้ 11.03 ม. เท่ากับ HEC-RAS และช่วงน้ำเอ่อถึง RS 16000 ต่างไม่เกิน 0.016 ม. (เดิม 0.04)
- [ ] RS 50000 Min ของ Kraseaw (ต่าง 0.225 ม.) และ RS 51000–52000 ที่ต่างตามไปด้วย: HEC-RAS เริ่ม trial ใหม่จาก critical depth
  ใช้ครบ 20 รอบแล้วจึงใช้ critical depth ส่วน engine นี้หาคำตอบได้ใน 9 รอบ
  - trial ของ HEC-RAS ราว 70% (589/824) เป็น secant ตรงๆ ส่วนที่เหลือมีขีดจำกัดที่ยังแยกกฎไม่ได้
    เพราะ log พิมพ์ WS แค่ 2 ตำแหน่ง ต้องใช้ข้อมูลที่ละเอียดกว่านี้ (เช่นโมเดลทดสอบที่ออกแบบให้เกิดกรณีนี้)
  - จุดเริ่มของ critical depth ใน HEC-RAS บางครั้งใช้ความลึกที่เคยหาได้ก่อนหน้า (เช่น Huai Chan profile 1 เริ่มที่ลึก 1.000 ม.)
    ยังไม่รู้กฎ แต่ผลต่างอยู่ในระดับ 0.01 ft
- [x] `verify.js` เทียบ E.G. Slope และ Q Left / Q Channel / Q Right ด้วย (ผล HEC-RAS อ้างอิงทำใหม่ทุกตัวอย่าง)
- [x] `run-hecras.ps1 -Log` เก็บ log ละเอียดของ HEC-RAS (Log Output Level 5) ซึ่งบอกได้ว่าทำไมหน้าตัดไหนใช้ critical depth
  (ไฟล์ computeMsgs ของ HEC-RAS ไม่มีข้อความรายหน้าตัด) และ `tools/hecras/read-log.js` แปลง log เป็น JSON
- [x] แก้ข้อความแจ้งเตือนใน `app.js` ให้บอกว่าตรวจกับ HEC-RAS 7.0.2 แล้ว พร้อมข้อจำกัด
- [x] แก้บั๊กที่โมเดลตรวจ (Sonnet) พบ: ช่อง flow multiplier ค้างค่าเก่าหลังเปลี่ยน plan, ไฟล์ flow/geometry ที่อ่านไม่ได้
  ทำให้หน้าเว็บค้าง, geometry ไม่มีหน้าตัดทำให้ error, ค่า NaN ผ่านการตรวจ, ตาราง HEC-RAS ที่มีบรรทัดหัวเรื่องอ่านไม่ได้
- [x] บั๊กที่เหลือจากการตรวจ: ลากหลายไฟล์พร้อมกัน (อ่าน entry ทั้งหมดก่อน await), interval หน่วย SEC,
  Bank Sta / Exp/Cntr / #Mann ที่แก้แต่ไม่มี record ในไฟล์ถูกเขียนลง .g## แล้ว, เตือนเมื่อ junction ใช้วิธี momentum
- [ ] ความยาว reach ข้ามสะพาน/ท่อลอด: ตามแบบของ HEC-RAS หน้าตัดเหนือสะพานเก็บความยาวถึงหน้าตัดท้ายสะพานอยู่แล้ว
  น่าจะไม่ใช่บั๊ก รอยืนยันกับโมเดลที่มีสะพานจริงในระยะที่ 3

## ระยะที่ 2: รูปหน้าตัดแบบที่โมเดลจริงมี

เสร็จ 2026-12-15 เทียบกับ HEC-RAS 7.0.2 ด้วยโมเดลทดสอบ `forms` และ `loop` (สร้างด้วย `tools/hecras/make-models.js`)

- [x] Blocked obstruction และ levee: ระดับน้ำต่างไม่เกิน 0.001 ม.
- [x] Multiple critical depth search: ใช้เมื่อ plan เลือก และใช้เสมอกับหน้าตัดที่มี levee หรือ ineffective flow area แบบ HEC-RAS
- [x] Flow split / loop และ split flow optimization ที่ junction (2 สาย): ต่างไม่เกิน 0.002 ม. ใน subcritical
- [ ] เกณฑ์ที่ HEC-RAS เลือก critical depth ตรงสัน levee ยังเป็นค่าประมาณจากการทดลอง (ตรง 374 จาก 380 กรณี)
- [ ] Mixed flow ใน reach ที่ความชันใกล้ critical slope ยังต่างได้หลายสิบเซนติเมตร (ดู README)
- [ ] Split flow optimization ที่จุดแยกเกิน 2 สาย

## ระยะที่ 3: โครงสร้างชลศาสตร์

1. Inline structure และฝาย: สูตรน้ำล้นฝาย และการลดอัตราการไหลเมื่อท้ายน้ำสูงจนฝายจม (submergence)
2. Culvert: สมการ FHWA ทั้งกรณีควบคุมด้านทางเข้าและด้านทางออก
3. Bridge: วิธี energy ก่อน แล้วจึงเพิ่ม momentum, Yarnell, pressure/weir flow
4. Lateral structure

## ระยะที่ 4: ประสบการณ์ใช้งาน

- แผนที่และรูปพื้นที่ (plan view) จากพิกัดหน้าตัดและเส้นลำน้ำในไฟล์ .g##
- โพรไฟล์ตามยาวและกราฟหน้าตัด: เทียบหลายโพรไฟล์ และวางผล HEC-RAS ซ้อนในกราฟ
- แก้จุดพิกัดหน้าตัด เพิ่ม/ลบหน้าตัด ทำหน้าตัดแทรก (interpolation)
- Export Excel/PDF และสรุป warning ของแต่ละหน้าตัด
- อ่านผลจากไฟล์ HDF ของ HEC-RAS (.p##.hdf) มาแสดงเทียบโดยตรง

## ระยะที่ 5: Unsteady flow (ระยะยาว)

- ตอนนี้แปลง hydrograph เป็นโพรไฟล์ Peak/Mean/Min แล้วคำนวณแบบ steady
- unsteady จริงต้องเขียนตัวคำนวณ implicit finite difference (Preissmann 4-point) แบบที่ HEC-RAS ใช้
- ทางเลือกที่ถูกกว่า: อ่านและแสดงผล unsteady จาก HDF ที่ HEC-RAS คำนวณไว้แล้ว

## หลักที่ใช้ทุกระยะ

- ทุกฟีเจอร์ใหม่ต้องมีผลอ้างอิงจาก HEC-RAS 7.0.2 ใน `tools/hecras/ref/` และผ่าน `npm test` (|ΔWS| ≤ 0.02 ม.) ก่อนรวมเข้า main
- อะไรที่ยังไม่รองรับต้องแจ้งเตือนชัดเจน ไม่ข้ามไปเงียบๆ
- เว็บยังเป็นไฟล์ static ที่เปิดได้โดยไม่ต้องมี server
