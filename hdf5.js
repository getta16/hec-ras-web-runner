/* MiniHDF — a small reader for the HDF5 files HEC-RAS writes (.p##.hdf), in the browser or Node, without libraries.
   Reads groups (symbol tables and compact links), object headers 1 and 2, contiguous / compact / chunked data with
   the deflate and shuffle filters, integers, floats, fixed and variable strings, and compound types.
   await MiniHDF.open(arrayBuffer) → { list(path), has(path), read(path) → { dims, data, type }, attrs(path) }.
   Format: HDF5 File Format Specification 3.0. What it does not know is an error, never a guess. */
(function (root) {
  'use strict';
  const UNDEF = 0xffffffffffffffffn;

  async function inflate(bytes) {
    const ds = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
    return new Uint8Array(await new Response(ds).arrayBuffer());
  }

  async function open(buf) {
    const D = new DataView(buf), B = new Uint8Array(buf), dec = new TextDecoder('utf-8');
    const u8 = (p) => D.getUint8(p), u16 = (p) => D.getUint16(p, true), u32 = (p) => D.getUint32(p, true);
    let so = 8, sl = 8, base = 0;
    const uint = (p, n) => { if (n === 8) { const v = D.getBigUint64(p, true); return v === UNDEF ? -1 : Number(v); } if (n === 4) { const v = u32(p); return v === 0xffffffff ? -1 : v; } return n === 2 ? u16(p) : u8(p); };
    const off = (p) => { const v = uint(p, so); return v < 0 ? -1 : v + base; }, len = (p) => uint(p, sl);
    const sig = (p, s) => p >= 0 && p + s.length <= B.length && [...s].every((c, i) => B[p + i] === c.charCodeAt(0));
    const cstr = (p, n = Infinity) => { let e = p; while (e < B.length && e - p < n && B[e]) e++; return dec.decode(B.subarray(p, e)); };

    // ---------- superblock ----------
    let sb = -1; for (let p = 0; p < B.length; p = p ? p * 2 : 512) if (sig(p, '\x89HDF\r\n\x1a\n')) { sb = p; break; }
    if (sb < 0) throw new Error('not an HDF5 file');
    let rootAddr; const ver = u8(sb + 8);
    if (ver <= 1) { so = u8(sb + 13); sl = u8(sb + 14); const q = sb + 24 + (ver === 1 ? 4 : 0); base = uint(q, so); rootAddr = off(q + 4 * so + so); }
    else if (ver <= 3) { so = u8(sb + 9); sl = u8(sb + 10); base = uint(sb + 12, so); rootAddr = off(sb + 12 + 3 * so); }
    else throw new Error(`HDF5 superblock version ${ver} is not supported`);

    // ---------- object headers → list of { type, p, size } ----------
    const headers = new Map();
    function header(addr) {
      if (headers.has(addr)) return headers.get(addr);
      const msgs = [], blocks = [];
      if (sig(addr, 'OHDR')) {
        const fl = u8(addr + 5); let p = addr + 6; if (fl & 32) p += 16; if (fl & 16) p += 4;
        const n = 1 << (fl & 3), size = uint(p, n); p += n; blocks.push([p, p + size]);
        while (blocks.length) {
          let [q, e] = blocks.shift();
          while (q + 4 <= e) { const type = u8(q), s = u16(q + 1), shared = u8(q + 3) & 2; q += 4 + (fl & 4 ? 2 : 0); if (q + s > e) break; if (type === 16) { const a = off(q), L = len(q + so); if (!sig(a, 'OCHK')) throw new Error('HDF5: bad header block'); blocks.push([a + 4, a + L - 4]); } else if (type) msgs.push({ type, p: q, size: s, shared }); q += s; }
        }
      } else {
        if (u8(addr) !== 1) throw new Error('HDF5: unknown object header');
        let left = u16(addr + 2); blocks.push([addr + 16, addr + 16 + u32(addr + 8)]);
        while (blocks.length && left > 0) {
          let [q, e] = blocks.shift();
          while (q + 8 <= e && left-- > 0) { const type = u16(q), s = u16(q + 2), shared = u8(q + 4) & 2; q += 8; if (type === 16) blocks.push([off(q), off(q) + len(q + so)]); else if (type) msgs.push({ type, p: q, size: s, shared }); q += s; }
        }
      }
      headers.set(addr, msgs); return msgs;
    }

    // ---------- groups ----------
    function children(addr) {
      const out = new Map();
      for (const m of header(addr)) {
        if (m.type === 17) { // symbol table: B-tree of nodes with names in a local heap
          const bt = off(m.p), hp = off(m.p + so); if (!sig(hp, 'HEAP')) throw new Error('HDF5: bad group heap');
          const names = off(hp + 8 + 2 * sl);
          const walk = (p) => {
            if (p < 0) return;
            if (sig(p, 'SNOD')) { const n = u16(p + 6); for (let i = 0, q = p + 8; i < n; i++, q += 2 * so + 24) { const kind = u32(q + 2 * so); if (kind !== 2) out.set(cstr(names + uint(q, so)), off(q + so)); } return; }
            if (!sig(p, 'TREE')) throw new Error('HDF5: bad group tree');
            const n = u16(p + 6); for (let i = 0, q = p + 8 + 2 * so + sl; i < n; i++, q += so + sl) walk(off(q));
          };
          walk(bt);
        } else if (m.type === 6) { // link message
          const fl = u8(m.p + 1); let q = m.p + 2, kind = 0; if (fl & 8) kind = u8(q++); if (fl & 4) q += 8; if (fl & 16) q++;
          const n = 1 << (fl & 3), L = uint(q, n); q += n; if (kind === 0) out.set(dec.decode(B.subarray(q, q + L)), off(q + L));
        } else if (m.type === 2) { const fl = u8(m.p + 1), q = m.p + 2 + (fl & 1 ? 8 : 0); if (off(q) >= 0) throw new Error('HDF5: dense link storage is not supported'); }
      }
      return out;
    }
    function find(path) {
      let a = rootAddr;
      for (const part of path.split('/').filter(Boolean)) { a = children(a).get(part); if (a == null) return null; }
      return a;
    }

    // ---------- data types ----------
    function datatype(p) {
      const cv = u8(p), cls = cv & 15, ver = cv >> 4, bits = u8(p + 1) | u8(p + 2) << 8 | u8(p + 3) << 16, size = u32(p + 4), q = p + 8;
      if (cls === 0 || cls === 1 || cls === 4) { if (bits & 1) throw new Error('HDF5: big-endian data is not supported'); return { kind: cls === 1 ? 'float' : 'int', signed: !!(bits & 8), size, end: q + (cls === 1 ? 12 : 4) }; }
      if (cls === 3) return { kind: 'string', size, end: q };
      if (cls === 8) { const b = datatype(q), n = bits & 0xffff; let e = b.end; for (let i = 0; i < n; i++) { const s = cstr(e).length + 1; e += ver < 3 ? Math.ceil(s / 8) * 8 : s; } return { ...b, size, end: e + n * size }; }
      if (cls === 9) { const b = datatype(q); return { kind: (bits & 15) === 1 ? 'vstring' : 'vlen', of: b, size, end: b.end }; }
      if (cls === 10) { const n = u8(q); let e = q + (ver < 3 ? 4 : 1), c = 1; for (let i = 0; i < n; i++) c *= u32(e + 4 * i); e += 4 * n * (ver < 3 ? 2 : 1); const b = datatype(e); return { kind: 'array', of: b, n: c, size, end: b.end }; }
      if (cls === 6) {
        const n = bits & 0xffff, fields = []; let e = q;
        for (let i = 0; i < n; i++) {
          const name = cstr(e), s = name.length + 1; e += ver < 3 ? Math.ceil(s / 8) * 8 : s; let o;
          if (ver < 3) { o = u32(e); e += 4; if (ver === 1) e += 28; } else { const w = size < 256 ? 1 : size < 65536 ? 2 : size < 16777216 ? 3 : 4; o = 0; for (let j = 0; j < w; j++) o += u8(e + j) * 256 ** j; e += w; }
          const t = datatype(e); e = t.end; fields.push({ name, off: o, t });
        }
        return { kind: 'compound', size, fields, end: e };
      }
      throw new Error(`HDF5: data type class ${cls} is not supported`);
    }
    function heapObject(p) { // global heap: address, index
      const col = off(p), idx = u32(p + so); if (col < 0 || !sig(col, 'GCOL')) return null;
      const end = col + len(col + 8); let q = col + 8 + sl;
      while (q + 8 + sl <= end) { const i = u16(q), s = len(q + 8); if (i === idx) return [q + 8 + sl, s]; if (!i) break; q += 8 + sl + Math.ceil(s / 8) * 8; }
      return null;
    }
    function value(V, A, p, t) {
      switch (t.kind) {
        case 'float': return t.size === 4 ? V.getFloat32(p, true) : V.getFloat64(p, true);
        case 'int': return t.size === 1 ? (t.signed ? V.getInt8(p) : V.getUint8(p)) : t.size === 2 ? (t.signed ? V.getInt16(p, true) : V.getUint16(p, true)) : t.size === 4 ? (t.signed ? V.getInt32(p, true) : V.getUint32(p, true)) : Number(t.signed ? V.getBigInt64(p, true) : V.getBigUint64(p, true));
        case 'string': { let e = p; while (e < p + t.size && A[e]) e++; return dec.decode(A.subarray(p, e)).trimEnd(); }
        case 'vstring': { const n = V.getUint32(p, true), o = n ? heapAt(V, p + 4) : null; return o ? dec.decode(B.subarray(o[0], o[0] + n)).replace(/\0+$/, '') : ''; }
        case 'array': return Array.from({ length: t.n }, (_, i) => value(V, A, p + i * t.of.size, t.of));
        case 'compound': return Object.fromEntries(t.fields.map(f => [f.name, value(V, A, p + f.off, f.t)]));
        default: return null;
      }
    }
    // a heap reference inside unpacked data: its address still points into the file
    function heapAt(V, p) {
      const a = Number(V.getBigUint64(p, true)), idx = V.getUint32(p + so, true), col = a + base; if (so !== 8 || !sig(col, 'GCOL')) return null;
      const end = col + len(col + 8); let q = col + 8 + sl;
      while (q + 8 + sl <= end) { const i = u16(q), s = len(q + 8); if (i === idx) return [q + 8 + sl, s]; if (!i) break; q += 8 + sl + Math.ceil(s / 8) * 8; }
      return null;
    }
    function dataspace(p) { const v = u8(p), n = u8(p + 1), q = p + (v === 1 ? 8 : 4); return Array.from({ length: n }, (_, i) => len(q + i * sl)); }
    const typeOf = (m) => { if (m.shared) { const v = u8(m.p), a = off(m.p + (v === 1 ? 8 : 2)), t = header(a).find(x => x.type === 3); return datatype(t.p); } return datatype(m.p); };

    // ---------- datasets ----------
    function filters(m) {
      const v = u8(m.p), n = u8(m.p + 1), L = []; let q = m.p + (v === 1 ? 8 : 2);
      for (let i = 0; i < n; i++) { const id = u16(q); q += 2; let nl = 0; if (v === 1 || id >= 256) { nl = u16(q); q += 2; } const nv = (q += 2, u16(q)); q += 2 + (v === 1 ? Math.ceil(nl / 8) * 8 : nl); const vals = Array.from({ length: nv }, (_, j) => u32(q + 4 * j)); q += 4 * nv + (v === 1 && nv % 2 ? 4 : 0); L.push({ id, vals }); }
      return L;
    }
    async function unpack(bytes, F, mask) {
      for (let i = F.length - 1; i >= 0; i--) {
        if (mask & (1 << i)) continue;
        if (F[i].id === 1) bytes = await inflate(bytes);
        else if (F[i].id === 2) { const s = F[i].vals[0], n = Math.floor(bytes.length / s), o = new Uint8Array(bytes.length); for (let j = 0; j < s; j++) for (let k = 0; k < n; k++) o[k * s + j] = bytes[j * n + k]; o.set(bytes.subarray(n * s), n * s); bytes = o; }
        else if (F[i].id === 3) bytes = bytes.subarray(0, bytes.length - 4);
        else throw new Error(`HDF5: filter ${F[i].id} is not supported`);
      }
      return bytes;
    }
    async function read(path) {
      const a = find(path); if (a == null) throw new Error(`HDF5: ${path} not found`);
      const H = header(a), mt = H.find(m => m.type === 3), ms = H.find(m => m.type === 1), ml = H.find(m => m.type === 8), mf = H.find(m => m.type === 11);
      if (!mt || !ms || !ml) throw new Error(`HDF5: ${path} is not a dataset`);
      const type = typeOf(mt), dims = dataspace(ms.p), n = dims.reduce((x, y) => x * y, 1), ts = type.size, F = mf ? filters(mf) : [];
      let raw; const v = u8(ml.p);
      if (v === 3 || v === 4) {
        const cls = u8(ml.p + 1), q = ml.p + 2;
        if (cls === 0) raw = B.subarray(q + 2, q + 2 + u16(q));
        else if (cls === 1) { const p = off(q); raw = p < 0 ? new Uint8Array(n * ts) : B.subarray(p, p + n * ts); }
        else if (cls === 2 && v === 3) {
          const nd = u8(q) - 1, tree = off(q + 1), cd = Array.from({ length: nd }, (_, i) => u32(q + 1 + so + 4 * i)); raw = new Uint8Array(n * ts);
          const chunks = [], walk = (p) => {
            if (p < 0) return; if (!sig(p, 'TREE')) throw new Error('HDF5: bad chunk tree');
            const lvl = u8(p + 5), m = u16(p + 6), ks = 8 + 8 * (nd + 1);
            for (let i = 0, k = p + 8 + 2 * so; i < m; i++, k += ks + so) { const c = off(k + ks); if (lvl) walk(c); else chunks.push({ p: c, size: u32(k), mask: u32(k + 4), at: Array.from({ length: nd }, (_, d) => Number(D.getBigUint64(k + 8 + 8 * d, true))) }); }
          };
          walk(tree);
          const stride = dims.map((_, i) => dims.slice(i + 1).reduce((x, y) => x * y, 1)), cst = cd.map((_, i) => cd.slice(i + 1).reduce((x, y) => x * y, 1));
          for (const c of chunks) {
            const b = await unpack(B.subarray(c.p, c.p + c.size), F, c.mask);
            // copy row by row along the last dimension
            const run = Math.min(cd[nd - 1], dims[nd - 1] - c.at[nd - 1]) * ts;
            const rec = (d, src, dst) => { if (d === nd - 1) { raw.set(b.subarray(src * ts, src * ts + run), (dst + c.at[d]) * ts); return; } for (let i = 0; i < cd[d] && c.at[d] + i < dims[d]; i++) rec(d + 1, src + i * cst[d], dst + (c.at[d] + i) * stride[d]); };
            rec(0, 0, 0);
          }
        } else throw new Error(`HDF5: layout ${v}/${cls} of ${path} is not supported`);
      } else throw new Error(`HDF5: layout version ${v} of ${path} is not supported`);
      const V = new DataView(raw.buffer, raw.byteOffset, raw.byteLength), data = new Array(n);
      for (let i = 0; i < n; i++) data[i] = value(V, raw, i * ts, type);
      return { dims, data, type };
    }
    function attrs(path) {
      const a = find(path), out = {}; if (a == null) return out;
      for (const m of header(a)) {
        if (m.type !== 12) continue;
        const v = u8(m.p), fl = v > 1 ? u8(m.p + 1) : 0, pad = (x) => v === 1 ? Math.ceil(x / 8) * 8 : x, nn = u16(m.p + 2), nt = u16(m.p + 4), ns = u16(m.p + 6); let q = m.p + (v === 3 ? 9 : 8);
        const name = cstr(q, nn); q += pad(nn); if (fl & 1) continue;
        try { const t = datatype(q); q += pad(nt); const dm = dataspace(q), n = dm.reduce((x, y) => x * y, 1); q += pad(ns); const L = Array.from({ length: n }, (_, i) => value(D, B, q + i * t.size, t)); out[name] = dm.length ? L : L[0]; } catch (_) { /* an attribute type this reader does not know */ }
      }
      return out;
    }
    return { list: (p = '/') => { const a = find(p); return a == null ? [] : [...children(a).keys()]; }, has: (p) => find(p) != null, read, attrs };
  }

  root.MiniHDF = { open };
})(typeof window !== 'undefined' ? window : globalThis);
