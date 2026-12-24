// FII / DII cash-market totals and share issues (IPOs), from NSE's public pages (tas_fii_dii, tas_ipo). Facts only.
/** One row a day: {d, fii, dii, both, fiiCum, diiCum}, oldest first. A day with one side missing keeps null for it. */
export function flowRows(rows) {
  const by = new Map();
  for (const r of rows || []) { const x = by.get(r.d) || { d: r.d, fii: null, dii: null }; x[r.who === "DII" ? "dii" : "fii"] = r.net; if (r.who === "DII") { x.diiBuy = r.buy; x.diiSell = r.sell; } else { x.fiiBuy = r.buy; x.fiiSell = r.sell; } by.set(r.d, x); }
  let f = 0, d = 0;
  return [...by.values()].sort((a, b) => (a.d < b.d ? -1 : 1)).map((x) => ({ ...x, both: x.fii != null && x.dii != null ? x.fii + x.dii : null, fiiCum: (f += x.fii ?? 0), diiCum: (d += x.dii ?? 0) }));
}
/** Days in a row, up to the latest, on which one side was a net buyer (+n) or net seller (-n). */
export function flowStreak(rows, key) {
  let n = 0, sign = 0;
  for (let i = rows.length - 1; i >= 0; i--) { const v = rows[i][key]; if (v == null || v === 0) break; const s = Math.sign(v); if (!sign) sign = s; if (s !== sign) break; n++; }
  return n * sign;
}
/** Plain sentence for one day. */
export function flowLine(r) {
  if (!r) return "";
  const w = (v, who) => (v == null ? null : `${who} ${v >= 0 ? "bought" : "sold"} a net ₹${Math.abs(Math.round(v)).toLocaleString("en-IN")} crore`);
  return [w(r.fii, "Foreign institutions"), w(r.dii, "Indian institutions")].filter(Boolean).join("; ") + ".";
}
const num = (t) => { const m = String(t ?? "").replace(/,/g, "").match(/\d+(\.\d+)?/g); return m ? m.map(Number) : []; };
/** A share issue ready to show: the price band as numbers and the issue size in rupees at the top of the band. */
export function ipoRow(r) {
  const p = num(r.price), lo = p[0] ?? null, hi = p.length ? p[p.length - 1] : null, final = num(r.issue_price)[0] ?? null;
  return { ...r, lo, hi, final, value: r.size && hi ? r.size * hi : null };
}
