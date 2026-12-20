// Total return with dividends reinvested (owner's list, 20 Dec 2026).
// The stored prices are price-only, so every return the app shows leaves dividends out. Given a stock's cash dividends this
// builds the series that reinvests each one at the close of its ex-date (TR_t = TR_{t-1} x (close_t + div_t) / close_{t-1}) and
// compares price return with total return. India dividends come from the CMIE Prowess export through /api/stock extras;
// other markets have no stored dividend list here, so they get no total-return series (never a guess).
// Dividends are before tax, and a dividend whose ex-date is not a trading day is applied on the next session.
export const TOTAL_RETURN_VERSION = 1;

/** Prowess dividend table ({columns, rows}) -> [{date, perShare}] oldest first. Rows with no ex-date or amount are dropped. */
export function dividendsFromProwess(tbl) {
  if (!tbl?.rows?.length) return [];
  const cols = tbl.columns || [];
  const iDate = cols.indexOf("Ex-date"), iAmt = cols.indexOf("Rs per share");
  if (iDate < 0 || iAmt < 0) return [];
  const out = [];
  for (const r of tbl.rows) {
    const date = String(r[iDate] || "").slice(0, 10);
    const amt = Number(String(r[iAmt] ?? "").replace(/[^0-9.-]/g, ""));
    if (/^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(amt) && amt > 0) out.push({ date, perShare: amt });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** time: ISO dates ascending; close: closes. dividends: [{date, perShare}]. -> { tr: total-return index (starts at the first close) }. */
export function totalReturnSeries(time, close, dividends = []) {
  const n = Math.min(time?.length || 0, close?.length || 0);
  const tr = new Array(n).fill(null);
  if (!n) return { tr, applied: 0, ignored: 0 };
  const divAt = new Map();
  let ignored = 0, j = 0;
  const ds = [...dividends].filter((d) => d && d.perShare > 0).sort((a, b) => a.date.localeCompare(b.date));
  for (const d of ds) {
    while (j < n && time[j] < d.date) j++;
    if (j >= n || d.date < time[0]) { ignored++; continue; }          // before the first bar or after the last
    divAt.set(j, (divAt.get(j) || 0) + d.perShare);
  }
  let last = null;
  for (let i = 0; i < n; i++) {
    const c = close[i];
    if (!(c > 0)) { tr[i] = last; continue; }
    if (last == null) { tr[i] = c; last = c; continue; }
    const prev = close[i - 1] > 0 ? close[i - 1] : null;
    const div = divAt.get(i) || 0;
    tr[i] = prev ? last * ((c + div) / prev) : last;
    last = tr[i];
  }
  return { tr, applied: divAt.size, ignored };
}

const WINDOWS = [["1Y", 1], ["3Y", 3], ["5Y", 5], ["10Y", 10]];
const shift = (iso, y) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCFullYear(d.getUTCFullYear() - y); return d.toISOString().slice(0, 10); };

/** Price vs total return over 1 / 3 / 5 / 10 years back from the last bar (annualised past one year). Only windows the bars cover. */
export function returnComparison(time, close, dividends = []) {
  const n = Math.min(time?.length || 0, close?.length || 0);
  if (n < 2) return { rows: [], applied: 0 };
  const { tr, applied } = totalReturnSeries(time, close, dividends);
  const e = n - 1, rows = [];
  for (const [label, y] of WINDOWS) {
    const from = shift(time[e], y);
    if (from < time[0]) continue;
    let s = 0; while (s < e && time[s] < from) s++;
    if (!(close[s] > 0) || !(tr[s] > 0)) continue;
    const price = close[e] / close[s] - 1, total = tr[e] / tr[s] - 1;
    const ann = (v) => (y > 1 ? Math.pow(1 + v, 1 / y) - 1 : v);
    rows.push({ label, years: y, price, total, priceAnn: ann(price), totalAnn: ann(total), dividendEffect: total - price });
  }
  return { rows, applied };
}
