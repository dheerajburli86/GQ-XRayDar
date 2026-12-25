// Reads the cells of an old binary Excel file (.xls, BIFF8 inside an OLE2 container): sheet names, text and numbers only. Some fund houses still
// publish their portfolios this way. Pure; no formulas are run, a formula's stored result is used.
export const XLS_VERSION = 1;
const SIG = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
export const isXls = (b) => SIG.every((x, i) => b[i] === x);
/** The Workbook stream out of the OLE2 container */
function workbookStream(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), ss = 1 << v.getUint16(30, true), END = 0xfffffffa;
  const at = (s) => (s + 1) * ss, fat = [], difat = [];
  for (let i = 0; i < 109; i++) { const x = v.getUint32(76 + i * 4, true); if (x < END) difat.push(x); }
  for (let s = v.getUint32(68, true), n = 0; s < END && n < 1000; n++) { for (let i = 0; i < ss / 4 - 1; i++) { const x = v.getUint32(at(s) + i * 4, true); if (x < END) difat.push(x); } s = v.getUint32(at(s) + ss - 4, true); }
  for (const s of difat) for (let i = 0; i < ss / 4; i++) fat.push(v.getUint32(at(s) + i * 4, true));
  const chain = (s, size) => { const out = new Uint8Array(size); let o = 0, n = 0; while (s < END && o < size && n++ < fat.length + 1) { const part = b.subarray(at(s), Math.min(at(s) + ss, at(s) + size - o)); out.set(part, o); o += part.length; s = fat[s]; } return out; };
  let len = 0; for (let s = v.getUint32(48, true), n = 0; s < END && n++ < fat.length; s = fat[s]) len += ss;
  const dir = chain(v.getUint32(48, true), len), dv = new DataView(dir.buffer);
  for (let p = 0; p + 128 <= dir.length; p += 128) {
    const nl = dv.getUint16(p + 64, true); let name = ""; for (let i = 0; i + 2 < nl; i += 2) name += String.fromCharCode(dv.getUint16(p + i, true));
    if (/^(workbook|book)$/i.test(name)) return chain(dv.getUint32(p + 116, true), dv.getUint32(p + 120, true));
  }
  throw new Error("there is no workbook inside the file");
}
const rk = (n) => { let x; if (n & 2) x = n >> 2; else { const t = new DataView(new ArrayBuffer(8)); t.setUint32(4, n & 0xfffffffc, false); const u = new DataView(new ArrayBuffer(8)); u.setInt32(0, n & ~3, false); x = u.getFloat64(0, false); } return n & 1 ? x / 100 : x; };
/** bytes -> [{ name, rows: [[cell, ...], ...] }] (a missing cell is null) */
export function readXls(bytes) {
  const s = workbookStream(bytes), v = new DataView(s.buffer, s.byteOffset, s.byteLength), recs = [];
  for (let p = 0; p + 4 <= s.length;) { const t = v.getUint16(p, true), l = v.getUint16(p + 2, true); recs.push([t, p + 4, l]); p += 4 + l; if (t === 0 && l === 0) break; }
  const sst = [], sheets = [];
  const str = (o, n, wide) => { let x = ""; if (wide) for (let i = 0; i < n; i++) x += String.fromCharCode(v.getUint16(o + i * 2, true)); else for (let i = 0; i < n; i++) x += String.fromCharCode(s[o + i]); return x; };
  for (let i = 0; i < recs.length; i++) {
    const [t, o] = recs[i];
    if (t === 0x85) sheets.push({ at: v.getUint32(o, true), name: str(o + 8, s[o + 6], s[o + 7] & 1), rows: [] });
    if (t === 0xfc) { // shared strings, spread over CONTINUE records
      const parts = [[o + 8, o + recs[i][2]]]; for (let j = i + 1; recs[j]?.[0] === 0x3c; j++) parts.push([recs[j][1], recs[j][1] + recs[j][2]]);
      let k = 0, p = parts[0][0]; const total = v.getUint32(o + 4, true);
      const next = () => { k++; if (k >= parts.length) return false; p = parts[k][0]; return true; }, u8 = () => { if (p >= parts[k][1] && !next()) return 0; return s[p++]; }, u16 = () => u8() | (u8() << 8), u32 = () => u16() + u16() * 65536;
      for (let n = 0; n < total && k < parts.length; n++) {
        let left = u16(); const f = u8(); let wide = f & 1; const runs = f & 8 ? u16() : 0, ext = f & 4 ? u32() : 0; let x = "";
        while (left > 0) { if (p >= parts[k][1]) { if (!next()) break; wide = s[p++] & 1; } const fit = Math.min(left, wide ? (parts[k][1] - p) >> 1 : parts[k][1] - p); if (fit <= 0) { p = parts[k][1]; continue; } x += str(p, fit, wide); p += fit * (wide ? 2 : 1); left -= fit; }
        for (let skip = runs * 4 + ext; skip > 0 && k < parts.length;) { const g = Math.min(skip, parts[k][1] - p); p += g; skip -= g; if (skip > 0 && !next()) break; }
        sst.push(x);
      }
    }
  }
  const byAt = new Map(sheets.map((x) => [x.at, x])); let cur = null, depth = 0;
  const put = (r, c, val) => { if (cur && c < 256) { (cur.rows[r] ||= [])[c] = val; } };
  for (let i = 0; i < recs.length; i++) {
    const [t, o, l] = recs[i];
    if (t === 0x809) { if (byAt.has(o - 4)) { cur = byAt.get(o - 4); depth = 0; } else depth++; continue; }
    if (t === 0x0a) { if (depth > 0) depth--; else cur = null; continue; }
    if (!cur || depth) continue;
    const r = l >= 4 ? v.getUint16(o, true) : 0, c = l >= 4 ? v.getUint16(o + 2, true) : 0;
    if (t === 0xfd) put(r, c, sst[v.getUint32(o + 6, true)] ?? null);
    else if (t === 0x203) put(r, c, v.getFloat64(o + 6, true));
    else if (t === 0x27e) put(r, c, rk(v.getInt32(o + 6, true)));
    else if (t === 0xbd) for (let j = 0; j < (l - 6) / 6; j++) put(r, c + j, rk(v.getInt32(o + 4 + j * 6 + 2, true)));
    else if (t === 0x204) put(r, c, str(o + 9, v.getUint16(o + 6, true), s[o + 8] & 1));
    else if (t === 0x06) { if (v.getUint16(o + 12, true) !== 0xffff) put(r, c, v.getFloat64(o + 6, true)); else if (s[o + 6] === 0) { const q = recs.slice(i + 1, i + 4).find((x) => x[0] === 0x207); if (q) put(r, c, str(q[1] + 3, v.getUint16(q[1], true), s[q[1] + 2] & 1)); } }
  }
  return sheets.map((x) => ({ name: x.name, rows: Array.from(x.rows, (r) => Array.from(r || [], (c) => c ?? null)) }));
}
