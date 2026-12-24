// The screen rows (about 30,000 instruments x 500 figures) as columns of plain numbers. As one object per instrument they
// took the browser some ten seconds to read back at every start, with the page frozen meanwhile (24 Dec 2026). As columns
// they are read back in one go, take a fraction of the memory, and a figure is only turned into a value when it is asked for.
const pause = () => new Promise((r) => setTimeout(r));

/** rows: [{id, flat: [positional], rsRank}] -> {ids, rs, keys, cols}. Gives the page a turn every few columns. */
export async function packRows(rows, keys, breathe = pause) {
  const n = rows.length, cols = {};
  for (let k = 0; k < keys.length; k++) {
    let type = null; // n number, b yes/no, s text, x anything else
    for (let i = 0; i < n && type !== "x"; i++) { const v = rows[i].flat[k]; if (v == null) continue; const t = typeof v === "number" ? "n" : typeof v === "boolean" ? "b" : typeof v === "string" ? "s" : "x"; type = !type || type === t ? t : "x"; }
    if (type === "n") { const a = new Float64Array(n); for (let i = 0; i < n; i++) { const v = rows[i].flat[k]; a[i] = v == null ? NaN : v; } cols[keys[k]] = { t: "n", a }; }
    else if (type === "b") { const a = new Int8Array(n); for (let i = 0; i < n; i++) { const v = rows[i].flat[k]; a[i] = v == null ? -1 : v ? 1 : 0; } cols[keys[k]] = { t: "b", a }; }
    else if (type === "s") { const d = [], at = new Map(), a = new Uint32Array(n); for (let i = 0; i < n; i++) { const v = rows[i].flat[k]; if (v == null) continue; let j = at.get(v); if (!j) { d.push(v); j = d.length; at.set(v, j); } a[i] = j; } cols[keys[k]] = { t: "s", a, d }; }
    else cols[keys[k]] = type ? { t: "x", a: rows.map((r) => r.flat[k] ?? null) } : { t: "0" };
    if (k % 24 === 23) await breathe();
  }
  return { ids: rows.map((r) => r.id), rs: rows.map((r) => r.rsRank ?? null), keys: [...keys], cols };
}
const read = (c, i) => { if (!c) return null; if (c.t === "n") { const v = c.a[i]; return v === v ? v : null; } if (c.t === "b") return c.a[i] < 0 ? null : c.a[i] === 1; if (c.t === "s") { const j = c.a[i]; return j ? c.d[j - 1] : null; } return c.t === "x" ? c.a[i] : null; };

/** One row's figures: `row.pe` reads the column when asked. Not a plain object: add to it with layerFlat, never with {...row}. */
export function flatReader(packed) {
  class Flat { constructor(i) { Object.defineProperty(this, "i", { value: i }); } }
  for (const k of Object.keys(packed.cols)) { const c = packed.cols[k]; Object.defineProperty(Flat.prototype, k, { enumerable: true, get() { return read(c, this.i); } }); }
  return (i) => new Flat(i);
}
/** A column worked out here from others (the split scores), so it does not need a copy of every row. */
export function addColumns(packed, fromKeys, toKeys, fn) {
  const n = packed.ids.length, src = fromKeys.map((k) => packed.cols[k]), out = toKeys.map(() => new Array(n));
  for (let i = 0; i < n; i++) { const r = fn(src.map((c) => read(c, i))); for (let j = 0; j < toKeys.length; j++) out[j][i] = r[j] ?? null; }
  toKeys.forEach((k, j) => { packed.cols[k] = { t: "x", a: out[j] }; });
}
