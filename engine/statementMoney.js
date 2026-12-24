// India statements shown in dollars, and a person's own choice of lines. Cells are the formatted strings of engine/prowessFinancials.js. Pure.
const MON = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 };
/** "Mar 2026", "Sep 23", "Mar 2026 (15m)", "FY26" (year ending March) -> the period's last day, else null ("TTM" has no single day). */
export function periodEnd(label) {
  const t = String(label), fy = t.match(/^FY\s?(\d{2}|\d{4})(?!\d)/), m = t.match(/([A-Z][a-z]{2})[a-z]*[\s'-]+(\d{4}|\d{2})(?!\d)/);
  const y = (v) => (v.length === 2 ? 2000 + +v : +v);
  if (fy) return `${y(fy[1])}-03-31`;
  if (!m || !MON[m[1]]) return null;
  return new Date(Date.UTC(y(m[2]), MON[m[1]], 0)).toISOString().slice(0, 10);
}
const toNum = (s) => { if (s == null || s === "") return null; const t = String(s).replace(/,/g, "").replace(/[*†‡]/g, "").trim(); return /^-?\d+(\.\d+)?$/.test(t) ? +t : null; };
/** Rate on or before a date from {dates, rate} (USD for one rupee). */
export function rateOn(fx, date) { if (!fx?.dates?.length || !date) return null; let lo = 0, hi = fx.dates.length - 1, at = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (fx.dates[m] <= date) { at = m; lo = m + 1; } else hi = m - 1; } return at >= 0 ? fx.rate[at] : null; }
/** ₹ crore -> $ million at each period's own closing rate; per-share lines -> dollars; percentages and ratios stay. A period with no rate is left empty, never converted at another day's rate. */
export function inDollars(t, fx) {
  if (!t) return t;
  const r = t.columns.map((c) => rateOn(fx, periodEnd(c)));
  return { columns: t.columns, rows: t.rows.map((row) => { const ps = /\beps\b|per share/i.test(row.label), ratio = /%|ratio|days|margin|growth/i.test(row.label); return { ...row, values: row.values.map((v, i) => { const n = toNum(v); if (n == null || ratio || String(v).includes("%")) return v; return r[i] == null ? "" : (ps ? n * r[i] : n * 10 * r[i]).toLocaleString("en-US", { maximumFractionDigits: ps ? 2 : 1 }); }) }; }) };
}
/** Lines a person picked, taken from several statements that share columns. picks: ["pnl_annual|Sales", ...]. */
export function pickLines(tables, picks) {
  const got = picks.map((p) => { const i = p.indexOf("|"), t = tables?.[p.slice(0, i)], label = p.slice(i + 1), r = t?.rows.find((x) => x.label === label); return r ? { id: p, label, columns: t.columns, values: r.values } : null; }).filter(Boolean);
  const columns = [...new Set(got.flatMap((g) => g.columns))].sort((a, b) => ((periodEnd(a) || a) < (periodEnd(b) || b) ? -1 : 1));
  return { columns, rows: got.map((g) => ({ id: g.id, label: g.label, values: columns.map((c) => { const i = g.columns.indexOf(c); return i >= 0 ? g.values[i] : ""; }) })) };
}
export const cellNumber = toNum;
