// The provider fills a quarter it has no statement for with zeros: half of the Indian companies file a balance sheet and a cash flow only every six
// months, and their June and December rows come back with total assets 0, debt 0 and cash flow 0. Read as real, that gave a debt / equity of 0 for
// companies with large loans and half a year's cash flow as a full year's. These helpers drop such rows. (Found in the review of 24 Dec 2026.)
const num = (v) => (v == null || v === "" ? null : Number.isFinite(+v) ? +v : null);
const desc = (a) => [...(a || [])].filter((p) => p && p.date).sort((x, y) => (x.date < y.date ? 1 : -1));
const zero = (v) => num(v) === 0;

/** Balance sheets that hold a statement, newest first. */
export const realBalances = (rows) => desc(rows).filter((p) => !zero(p.totalAssets));
/** Cash flow periods that hold a statement, newest first. */
export const realCashFlows = (rows) => desc(rows).filter((p) => !(zero(p.operatingCashFlow) && zero(p.freeCashFlow) && (p.capitalExpenditure == null || zero(p.capitalExpenditure))));
/** The newest balance sheet that holds a statement, quarterly or annual. */
export function latestBalance(f) {
  const q = realBalances(f?.balance_sheet_q)[0], a = realBalances(f?.balance_sheet)[0];
  return !q ? a || null : !a || q.date >= a.date ? q : a;
}
/** The last four quarters when every one holds a cash flow statement, else null (the caller then uses the latest full year). */
export function fourCashQuarters(f) {
  const s = desc(f?.cash_flow_q).slice(0, 4);
  return s.length === 4 && realCashFlows(s).length === 4 ? s : null;
}

/** The provider now and then files one period in another currency (Infosys, Sep 2026: dollars among rupees), which turns growth into -99% and return on
 *  equity into thousands. The currency most of the latest eight quarters use is kept and periods in any other are left out, never converted. */
const ARRAYS = ["income_statement", "income_statement_q", "balance_sheet", "balance_sheet_q", "cash_flow", "cash_flow_q"];
export function sameCurrency(f) {
  if (!f) return f;
  const recent = desc(f.income_statement_q?.length ? f.income_statement_q : f.income_statement).slice(0, 8), n = new Map();
  for (const p of recent) if (p.reportedCurrency) n.set(p.reportedCurrency, (n.get(p.reportedCurrency) || 0) + 1);
  if (!n.size) return f;
  const main = [...n].sort((a, b) => b[1] - a[1])[0][0], out = { ...f, reported_currency: main };
  for (const k of ARRAYS) if (Array.isArray(f[k])) out[k] = f[k].filter((p) => !p?.reportedCurrency || p.reportedCurrency === main);
  return out;
}
