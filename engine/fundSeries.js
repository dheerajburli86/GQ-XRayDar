// Fundamentals as chart series (owner's list, 20 Dec 2026): the formula language can use statement figures next to price.
// Each figure is a STEP series: the latest year whose results were out by that candle (period end + 90 days, so a candle
// never uses a result that was not yet filed), and the last twelve months from quarterly results (period end + 45 days).
// Kept in its own file so engine/formula.js and engine/fundCharts.js do not import each other.
export const FUND_SERIES = ["revenue", "opProfit", "netProfit", "cfo", "fcf", "capex", "equity", "debt", "assets", "eps", "dividends", "roe", "opMargin", "netMargin", "debtEquity", "revenueTtm", "netProfitTtm"];
export const FUND_SERIES_HELP = {
  revenue: "sales for the latest year out", opProfit: "operating profit (year)", netProfit: "net profit (year)", cfo: "cash from operations (year)", fcf: "free cash flow (year)",
  capex: "capital spending (year)", equity: "shareholders' funds", debt: "borrowings", assets: "total assets", eps: "earnings per share (year; US / global)", dividends: "dividends paid (year)",
  roe: "net profit / shareholders' funds, %", opMargin: "operating profit / sales, %", netMargin: "net profit / sales, %", debtEquity: "borrowings / shareholders' funds",
  revenueTtm: "sales, last four quarters", netProfitTtm: "net profit, last four quarters",
};
const LAG_ANNUAL = 90, LAG_QUARTER = 45;
const num = (v) => typeof v === "number" && Number.isFinite(v);
// a column that is not a dated period ("TTM", a label the statement table could not date) has no filing date: it is left out
const addDays = (iso, d) => {
  if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const t = Date.parse(`${iso}T00:00:00Z`);
  return Number.isFinite(t) ? new Date(t + d * 864e5).toISOString().slice(0, 10) : null;
};
const ratio = (a, b, k = 1) => (num(a) && num(b) && b !== 0 ? (a / b) * k : null);

/** step series aligned to `times`: value of the newest entry whose `asOf` <= the candle date. */
function step(times, entries) {
  const out = new Array(times.length).fill(null); let j = -1;
  for (let i = 0; i < times.length; i++) { while (j + 1 < entries.length && entries[j + 1].asOf <= times[i]) j++; out[i] = j >= 0 ? entries[j].v : null; }
  return out;
}

/** fs = engine/fundCharts.js statement shape; times = candle dates (ISO, ascending). Returns {name: array}. */
export function alignFundamentals(fs, times) {
  const out = {};
  if (!fs?.annual?.periods?.length || !times?.length) return out;
  const P = fs.annual.periods, m = fs.annual.m || {};
  const col = (key) => P.map((p, i) => ({ asOf: addDays(p, LAG_ANNUAL), v: num(m[key]?.[i]) ? m[key][i] : null })).filter((e) => e.v != null && e.asOf);
  for (const k of ["revenue", "opProfit", "netProfit", "cfo", "fcf", "capex", "equity", "debt", "assets", "eps", "dividends"]) out[k] = step(times, col(k));
  const derived = (f) => step(times, P.map((p, i) => ({ asOf: addDays(p, LAG_ANNUAL), v: f(i) })).filter((e) => e.v != null && e.asOf));
  out.roe = derived((i) => ratio(m.netProfit?.[i], m.equity?.[i], 100));
  out.opMargin = derived((i) => ratio(m.opProfit?.[i], m.revenue?.[i], 100));
  out.netMargin = derived((i) => ratio(m.netProfit?.[i], m.revenue?.[i], 100));
  out.debtEquity = derived((i) => ratio(m.debt?.[i], m.equity?.[i]));
  const q = fs.quarterly;
  for (const [name, key] of [["revenueTtm", "revenue"], ["netProfitTtm", "netProfit"]]) {
    const v = q?.m?.[key], d = q?.periods;
    const ent = [];
    if (v && d) for (let i = 3; i < d.length; i++) { const w = v.slice(i - 3, i + 1); if (w.every(num) && /^\d{4}-\d{2}-\d{2}$/.test(d[i])) ent.push({ asOf: addDays(d[i], LAG_QUARTER), v: w.reduce((s, x) => s + x, 0) }); }
    out[name] = step(times, ent);
  }
  return out;
}
