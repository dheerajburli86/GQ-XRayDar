// Two other ways to read a printed statement (tracker 1.1-05): every line as a share of a base line (sales, or total assets), and every line's
// change on the column before. Works on the tables of prowessFinancials.js ({columns, rows: [{label, values}]}). Pure.
import { parseCell } from "./fundCharts.js";

export const STATEMENT_VIEWS = [["amount", "Amounts"], ["share", "Share of the total"], ["change", "Change on the year"]];
const isRatio = (r) => /%|margin|ratio|cover|EPS|per share|days|times/i.test(r.label) || r.values.some((v) => /%/.test(String(v ?? "")));
const pct = (v, sign) => (v == null || !Number.isFinite(v) ? null : `${sign && v > 0 ? "+" : ""}${v.toFixed(1)}%`);

/** base = labels to try for the 100% line; a column whose base is missing or not above zero is left empty. */
export function shareView(t, base) {
  const b = t?.rows?.find((r) => base.some((l) => r.label === l)) || t?.rows?.find((r) => base.some((l) => r.label.startsWith(l)));
  if (!b) return null;
  const den = b.values.map(parseCell);
  return { ...t, base: b.label, rows: t.rows.filter((r) => !isRatio(r)).map((r) => ({ ...r, values: r.values.map((v, i) => { const x = parseCell(v); return x == null || !(den[i] > 0) ? null : pct((x / den[i]) * 100); }) })) };
}
/** Change on the column before; from a loss the size of the loss is the base. TTM is not a year, so it is left out. */
export function changeView(t) {
  if (!t?.rows || t.columns.length < 2) return null;
  const keep = t.columns.map((c, i) => (/TTM/i.test(c) ? -1 : i)).filter((i) => i >= 0);
  return { ...t, columns: keep.slice(1).map((i) => t.columns[i]), rows: t.rows.filter((r) => !isRatio(r)).map((r) => { const n = r.values.map(parseCell); return { ...r, values: keep.slice(1).map((i, k) => { const a = n[i], b = n[keep[k]]; return a == null || b == null || b === 0 ? null : pct(((a - b) / Math.abs(b)) * 100, true); }) }; }) };
}
