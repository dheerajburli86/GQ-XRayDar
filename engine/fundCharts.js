// Maths behind the fundamentals charts (list of 20 Dec 2026: Table / Line / Bar switch, growth %, peer bars, rebase to 0%,
// margins, grid, cash-flow waterfall, capex, radar, PE zone, valuation lines, reverse DCF, portfolio fundamentals,
// quality grade, commodity link, earnings density, revenue mix). Pure functions; the pages only draw what these return.
//
// Everything is computed from statements already held: CMIE Prowess tables (India, standalone, Rs crore) or the heatmap's
// FMP-format `fundamentals` rows. Nothing is a forecast and nothing says buy or sell: zones are "cheap / expensive against
// the stock's OWN history", a reverse DCF shows the growth the price already assumes, not what will happen.

import { sameCurrency } from "./statements.js";
export const FUND_CHARTS_VERSION = 1;

const fin = (v) => (v != null && Number.isFinite(v) ? v : null);

/** "1,23,456" -> 123456, "-12" -> -12, "35%" -> 35, "" / null / text -> null. */
export function parseCell(s) {
  if (s == null) return null;
  if (typeof s === "number") return fin(s);
  const t = String(s).replace(/[,%\s₹*†‡]/g, "");
  if (!t || !/^[-+]?\d*\.?\d+$/.test(t)) return null;
  return fin(Number(t));
}

const MON = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 };
const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
/** Prowess column labels ("FY24", "Sep 24", "Mar 2024") -> the period's last day as ISO. null if not understood. */
export function labelToDate(label) {
  const s = String(label || "").replace(/[*†‡(].*$/, "").trim();
  let m = /^FY(\d{2})$/.exec(s);
  if (m) return `${2000 + Number(m[1])}-03-31`;
  m = /^([A-Z][a-z]{2})\s+(\d{2,4})$/.exec(s);
  if (m && MON[m[1]]) { const y = m[2].length === 2 ? 2000 + Number(m[2]) : Number(m[2]); return `${y}-${String(MON[m[1]]).padStart(2, "0")}-${String(lastDay(y, MON[m[1]])).padStart(2, "0")}`; }
  return null;
}

const rowOf = (t, names) => {
  if (!t?.rows) return null;
  for (const n of names) { const r = t.rows.find((x) => x.label === n || x.label.startsWith(n)); if (r) return r.values.map(parseCell); }
  return null;
};

/**
 * The same shape for both sources. m.* arrays are oldest -> newest, aligned with `periods`.
 * capex is a positive outflow; dividends / interest are positive outflows; everything in the source's own unit
 * (Rs crore for Prowess, the reported currency for FMP).
 */
export function fromProwess(tables) {
  if (!tables) return null;
  const pa = tables.pnl_annual, ba = tables.balance_sheet, ca = tables.cash_flow, pq = tables.pnl_quarterly;
  const cols = (t) => (t?.columns || []).map((c) => labelToDate(c) || c);
  const annualCols = [...new Set([...cols(pa), ...cols(ba), ...cols(ca)])].filter((c) => /^\d{4}-/.test(c)).sort(); // full years only: the "TTM" column sorted last and emptied every "latest year" figure of Indian stocks
  const pick = (t, names) => { const r = rowOf(t, names); if (!r) return annualCols.map(() => null); const c = cols(t); return annualCols.map((d) => { const i = c.indexOf(d); return i < 0 ? null : r[i]; }); };
  const abs = (a) => a.map((v) => (v == null ? null : Math.abs(v)));
  const a = {
    revenue: pick(pa, ["Sales", "Revenue"]), opProfit: pick(pa, ["Operating Profit", "Financing Profit"]),
    netProfit: pick(pa, ["Net Profit"]), pbt: pick(pa, ["Profit before tax"]), otherIncome: pick(pa, ["Other Income"]),
    equity: pick(ba, ["Shareholders' funds"]), debt: pick(ba, ["Borrowings"]), assets: pick(ba, ["Total Assets"]),
    cfo: pick(ca, ["Cash from Operating Activity"]), cfi: pick(ca, ["Cash from Investing Activity"]),
    capex: abs(pick(ca, ["Purchase of fixed assets"])), capexSale: pick(ca, ["Sale of fixed assets"]),
    buyInv: abs(pick(ca, ["Purchase of investments"])), sellInv: pick(ca, ["Sale of investments"]),
    interest: abs(pick(ca, ["Interest paid"])), dividends: abs(pick(ca, ["Dividend paid"])), shareIssue: pick(ca, ["Proceeds from share issues"]),
    receivables: pick(ba, ["Receivables"]), cash: pick(ba, ["Cash & bank balance"]), dCash: pick(ca, ["Change in cash"]), contingent: pick(tables.contingent, ["Contingent liabilities"]),
  };
  a.fcf = annualCols.map((_, i) => (a.cfo[i] != null ? a.cfo[i] - (a.capex[i] ?? 0) : null));
  const qCols = cols(pq);
  const qpick = (names) => rowOf(pq, names) || qCols.map(() => null);
  const q = { periods: qCols, m: { revenue: qpick(["Sales", "Revenue"]), opProfit: qpick(["Operating Profit", "Financing Profit"]), netProfit: qpick(["Net Profit"]) } };
  return { source: "prowess", currency: "INR", unit: "₹ crore", lender: !!pa?.rows?.some((r) => r.label === "Financing Profit"), annual: { periods: annualCols, m: a }, quarterly: q };
}

const desc = (a) => [...(a || [])].filter((p) => p && p.date).sort((x, y) => (x.date < y.date ? 1 : -1));
const nn = (v) => (v == null || v === "" || !Number.isFinite(+v) ? null : +v);
export function fromFmp(f) {
  f = sameCurrency(f);
  if (!f) return null;
  const I = desc(f.income_statement).slice(0, 12).reverse(), B = desc(f.balance_sheet).slice(0, 12).reverse(), C = desc(f.cash_flow).slice(0, 12).reverse();
  const dates = [...new Set([...I, ...B, ...C].map((p) => p.date))].sort();
  const by = (rows, k, neg) => dates.map((d) => { const r = rows.find((x) => x.date === d); const v = r ? nn(r[k]) : null; return v == null ? null : neg ? Math.abs(v) : v; });
  const a = {
    revenue: by(I, "revenue"), grossProfit: by(I, "grossProfit"), ebitda: by(I, "ebitda"), opProfit: by(I, "operatingIncome"), netProfit: by(I, "netIncome"), pbt: by(I, "incomeBeforeTax"), otherIncome: by(I, "totalOtherIncomeExpensesNet"), eps: by(I, "epsDiluted"),
    equity: by(B, "totalStockholdersEquity"), debt: by(B, "totalDebt"), assets: by(B, "totalAssets"), receivables: by(B, "netReceivables"), interest: by(I, "interestExpense", true), cash: by(B, "cashAndShortTermInvestments"),
    cfo: by(C, "operatingCashFlow"), cfi: by(C, "netCashProvidedByInvestingActivities"), cff: by(C, "netCashProvidedByFinancingActivities"),
    capex: by(C, "capitalExpenditure", true), dividends: by(C, "commonDividendsPaid", true), fcf: by(C, "freeCashFlow"),
  };
  const Iq = desc(f.income_statement_q).slice(0, 24).reverse();
  const q = { periods: Iq.map((p) => p.date), m: { revenue: Iq.map((p) => nn(p.revenue)), opProfit: Iq.map((p) => nn(p.operatingIncome)), netProfit: Iq.map((p) => nn(p.netIncome)), eps: Iq.map((p) => nn(p.epsDiluted ?? p.eps)) } };
  const cur = f.reported_currency || I[0]?.reportedCurrency || null;
  return { source: "fmp", currency: cur, unit: cur ? `${cur}, as reported` : "as reported", annual: { periods: dates, m: a }, quarterly: q };
}

export const METRICS = [
  { key: "revenue", label: "Revenue" }, { key: "opProfit", label: "Operating profit" }, { key: "netProfit", label: "Net profit" }, { key: "eps", label: "EPS" },
  { key: "cfo", label: "Cash from operations" }, { key: "fcf", label: "Free cash flow" }, { key: "capex", label: "Capital spending" }, { key: "equity", label: "Shareholders' funds" },
  { key: "debt", label: "Borrowings" }, { key: "assets", label: "Total assets" }, { key: "dividends", label: "Dividends paid" },
];
export const availableMetrics = (fs) => METRICS.filter((m) => fs?.annual?.m?.[m.key]?.some((v) => v != null));

/** year-on-year % per period (null where the base is missing or zero; from a loss uses |base|). */
export const growthSeries = (arr) => arr.map((v, i) => (i && v != null && arr[i - 1] != null && arr[i - 1] !== 0 ? ((v - arr[i - 1]) / Math.abs(arr[i - 1])) * 100 : null));
/** compound annual growth between the first and last non-null values (both must be positive). */
export function cagr(arr, periods) {
  const idx = arr.map((v, i) => (v != null ? i : -1)).filter((i) => i >= 0);
  if (idx.length < 2) return null;
  const i0 = idx[0], i1 = idx[idx.length - 1], v0 = arr[i0], v1 = arr[i1];
  if (!(v0 > 0) || !(v1 > 0)) return null;
  const yrs = (Date.parse(periods[i1]) - Date.parse(periods[i0])) / (365.25 * 864e5) || (i1 - i0);
  return yrs > 0 ? (Math.pow(v1 / v0, 1 / yrs) - 1) * 100 : null;
}
/** compound yearly growth over the last `years` fiscal years, in %: needs a positive figure at both ends, `years` apart (within 100 days). */
export function cagrOver(fs, key, years) {
  const p = fs?.annual?.periods || [], a = fs?.annual?.m?.[key]; if (!a) return null;
  let j = a.length - 1; while (j >= 0 && a[j] == null) j--;
  if (j < 0 || !(a[j] > 0)) return null;
  const want = Date.parse(p[j]) - years * 365.25 * 864e5, i = p.findIndex((d) => Math.abs(Date.parse(d) - want) < 100 * 864e5);
  return i >= 0 && a[i] > 0 ? (Math.pow(a[j] / a[i], 1 / years) - 1) * 100 : null;
}
/** every value as % change from the first non-null value ("index to 0%"). */
export function rebase0(arr) {
  const b = arr.find((v) => v != null && v !== 0);
  return arr.map((v) => (v == null || b == null ? null : ((v - b) / Math.abs(b)) * 100));
}
/** common periods of several companies -> aligned rebased lines. */
export function alignPeers(list, key) {
  const dates = [...new Set(list.flatMap((x) => x.fs.annual.periods))].sort();
  return { dates, lines: list.map((x) => ({ name: x.name, values: dates.map((d) => { const i = x.fs.annual.periods.indexOf(d); return i < 0 ? null : x.fs.annual.m[key]?.[i] ?? null; }) })) };
}

/** margin lines (% of revenue) from whichever profit lines the source carries. */
export function margins(fs) {
  const m = fs?.annual?.m; if (!m) return [];
  const pc = (n, d) => n.map((v, i) => (v != null && d[i] ? (v / d[i]) * 100 : null));
  const out = [];
  if (m.grossProfit) out.push({ key: "gross", label: "Gross margin", values: pc(m.grossProfit, m.revenue) });
  if (m.ebitda) out.push({ key: "ebitda", label: "EBITDA margin", values: pc(m.ebitda, m.revenue) });
  out.push({ key: "op", label: fs.lender ? "Financing margin" : "Operating margin", values: pc(m.opProfit, m.revenue) });
  out.push({ key: "net", label: "Net margin", values: pc(m.netProfit, m.revenue) });
  return out.filter((x) => x.values.some((v) => v != null));
}

/**
 * Sources and uses of cash. Returns steps [{label, value, kind: "up"|"down"|"total"}] and the period covered.
 * `from`/`to` are indexes into annual.periods (inclusive); all columns summed. A balancing step carries everything the
 * source does not break out (Prowess has no financing total), named "Other (borrowings, share changes, unlisted items)".
 */
export function waterfall(fs, from = 0, to = null) {
  const a = fs?.annual; if (!a) return null;
  const hi = to ?? a.periods.length - 1;
  const S = (k) => { const v = (a.m[k] || []).slice(from, hi + 1).filter((x) => x != null); return v.length ? v.reduce((s, x) => s + x, 0) : null; };
  const cfo = S("cfo"); if (cfo == null) return null;
  const steps = [{ label: "Cash from operations", value: cfo, kind: cfo >= 0 ? "up" : "down" }];
  let net;
  if (fs.source === "prowess") {
    const items = [["Fixed assets bought", -(S("capex") ?? 0)], ["Fixed assets sold", S("capexSale") ?? 0], ["Investments bought", -(S("buyInv") ?? 0)], ["Investments sold", S("sellInv") ?? 0], ["Dividends paid", -(S("dividends") ?? 0)], ["Shares issued", S("shareIssue") ?? 0]];
    for (const [label, v] of items) if (v) steps.push({ label, value: v, kind: v >= 0 ? "up" : "down" });
    net = S("dCash");
  } else {
    const capex = S("capex") ?? 0, cfi = S("cfi"), cff = S("cff"), div = S("dividends") ?? 0;
    if (capex) steps.push({ label: "Capital spending", value: -capex, kind: "down" });
    if (cfi != null && cfi + capex) steps.push({ label: "Other investing", value: cfi + capex, kind: cfi + capex >= 0 ? "up" : "down" });
    if (div) steps.push({ label: "Dividends paid", value: -div, kind: "down" });
    if (cff != null && cff + div) steps.push({ label: "Other financing", value: cff + div, kind: cff + div >= 0 ? "up" : "down" });
    net = cfo + (cfi ?? 0) + (cff ?? 0);
    if (cfi == null || cff == null) net = null;
  }
  const run = steps.reduce((s, x) => s + x.value, 0);
  if (net != null) {
    const other = net - run;
    if (Math.abs(other) > Math.abs(net) * 0.005 + 1e-9 && fs.source === "prowess") steps.push({ label: "Other (borrowings, share changes, unlisted items)", value: other, kind: other >= 0 ? "up" : "down" });
    steps.push({ label: "Change in cash", value: net, kind: "total" });
  } else steps.push({ label: "Net so far", value: run, kind: "total" });
  return { steps, from: a.periods[from], to: a.periods[hi], unit: fs.unit };
}

/** The same steps as two sides of one flow (tracker 1.1-08): where cash came from, where it went. A rise in cash is a use, a fall is a source. */
export function sankeyFlows(w) {
  if (!w) return null;
  const last = w.steps.at(-1), ins = [], outs = [];
  for (const s of w.steps.slice(0, -1)) if (Math.abs(s.value) > 0) (s.value > 0 ? ins : outs).push({ label: s.label, value: Math.abs(s.value) });
  if (last.value > 0) outs.push({ label: "Added to cash", value: last.value }); else if (last.value < 0) ins.push({ label: "Taken from cash held", value: -last.value });
  const total = ins.reduce((s, x) => s + x.value, 0), out = outs.reduce((s, x) => s + x.value, 0);
  return total > 0 && Math.abs(total - out) <= 0.02 * total ? { ins: ins.sort((a, b) => b.value - a.value), outs: outs.sort((a, b) => b.value - a.value), total } : null;
}

/** the five score components as radar axes (0-100). score = engine score {components:{technical,...}}. */
export function radarAxes(score) {
  const c = score?.components || {};
  const L = [["technical", "Technical"], ["relative", "Relative strength"], ["participation", "Participation"], ["fundamentals", "Fundamentals"], ["timeframe", "Timeframes agree"]];
  const out = L.map(([k, label]) => ({ key: k, label, value: fin(c[k]?.score) }));
  return out.some((x) => x.value != null) ? out : null;
}

const pctl = (sorted, p) => { if (!sorted.length) return null; const i = (sorted.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i); return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo); };
export function stats(values) {
  const v = values.filter((x) => x != null && Number.isFinite(x)).sort((a, b) => a - b);
  if (v.length < 8) return null;
  return { n: v.length, min: v[0], max: v[v.length - 1], mean: v.reduce((s, x) => s + x, 0) / v.length, median: pctl(v, 0.5), p25: pctl(v, 0.25), p75: pctl(v, 0.75) };
}

/**
 * Trailing-twelve-month earnings per share at each date, from quarterly figures that were filed >= `lagDays` after the
 * quarter end (default 45), so a date never uses a result that was not out yet. eps = per-share quarters, or net profit
 * quarters when `perShare` is false (then only the CHANGE in earnings is used, see peSeries).
 */
export function ttmAt(qDates, qVals, lagDays = 45) {
  const out = [];
  for (let i = 3; i < qDates.length; i++) {
    const w = qVals.slice(i - 3, i + 1);
    if (w.some((v) => v == null)) continue;
    out.push({ asOf: new Date(Date.parse(qDates[i]) + lagDays * 864e5).toISOString().slice(0, 10), ttm: w.reduce((s, x) => s + x, 0) });
  }
  return out;
}

/**
 * P/E through time.
 *  - US / global: price / TTM EPS (per share, as reported).
 *  - India: Prowess has no per-share lines, so today's P/E (market cap / TTM net profit) is the anchor and earlier values are
 *    scaled by price and by TTM profit: PE(t) = PE_now x [price(t) / price_now] x [TTM_now / TTM(t)]. This assumes the
 *    share count stayed as today's, so it is an ESTIMATE and is labelled so.
 * Only dates with positive TTM earnings are drawn (a loss has no P/E).
 */
export function peSeries(time, close, { qDates, qEps, qProfit, peNow }) {
  const per = Array.isArray(qEps) && qEps.some((v) => v != null);
  const T = ttmAt(qDates, per ? qEps : qProfit);
  if (!T.length || !time?.length) return null;
  const last = T[T.length - 1];
  const pxNow = close[close.length - 1];
  if (!per && !(peNow > 0 && last.ttm > 0 && pxNow > 0)) return null;
  const out = { time: [], pe: [], estimated: !per };
  let j = -1;
  for (let i = 0; i < time.length; i++) {
    while (j + 1 < T.length && T[j + 1].asOf <= time[i]) j++;
    if (j < 0) continue;
    const t = T[j].ttm; if (!(t > 0)) continue;
    const pe = per ? close[i] / t : peNow * (close[i] / pxNow) * (last.ttm / t);
    if (Number.isFinite(pe) && pe > 0 && pe < 500) { out.time.push(time[i]); out.pe.push(pe); }
  }
  return out.pe.length > 30 ? out : null;
}

/** where today's P/E sits in its own history. Neutral wording: never a recommendation. */
export function peZone(pe) {
  const s = stats(pe?.pe || []);
  if (!s) return null;
  const now = pe.pe[pe.pe.length - 1];
  const rank = pe.pe.filter((x) => x <= now).length / pe.pe.length;
  const zone = now <= s.p25 ? "low" : now >= s.p75 ? "high" : "middle";
  return { ...s, now, rank, zone, label: zone === "low" ? "Low against its own history" : zone === "high" ? "High against its own history" : "Middle of its own history" };
}

/**
 * Reverse DCF: the constant yearly growth of free cash flow that makes the present value of `years` of cash flow plus a
 * terminal value equal the current market value. value = cap (equity) or EV; fcf0 = latest free cash flow, same unit.
 * Returns null when fcf0 is not positive (no growth rate can be implied from a negative base).
 */
export function impliedGrowth({ value, fcf0, discount = 0.12, terminal = 0.04, years = 10 }) {
  if (!(value > 0) || !(fcf0 > 0) || discount <= terminal) return null;
  const pv = (g) => { let s = 0, f = fcf0; for (let t = 1; t <= years; t++) { f *= 1 + g; s += f / Math.pow(1 + discount, t); } return s + (f * (1 + terminal)) / (discount - terminal) / Math.pow(1 + discount, years); };
  let lo = -0.5, hi = 1.0;
  if (pv(lo) > value || pv(hi) < value) return null;
  for (let i = 0; i < 80; i++) { const mid = (lo + hi) / 2; if (pv(mid) < value) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}
export function reverseDcfGrid({ value, fcf0, years = 10, discounts = [0.1, 0.11, 0.12, 0.13, 0.14], terminals = [0.02, 0.03, 0.04, 0.05] }) {
  return { discounts, terminals, cells: terminals.map((t) => discounts.map((d) => impliedGrowth({ value, fcf0, discount: d, terminal: t, years }))) };
}

/**
 * 0-100 quality grade from the statements, each part shown so the number can be checked. Parts (25 points each):
 * return on equity, profit growth, cash conversion (cash from operations / net profit), balance-sheet strength.
 * Needs at least 3 years of profit. This is a house summary of reported figures, not an opinion on the stock.
 */
export function qualityGrade(fs) {
  const a = fs?.annual?.m; if (!a || !a.netProfit) return null;
  const idx = a.netProfit.map((v, i) => (v != null ? i : -1)).filter((i) => i >= 0);
  if (idx.length < 3) return null;
  const L = idx[idx.length - 1];
  const sc = (v, lo, hi) => (v == null ? null : Math.max(0, Math.min(1, (v - lo) / (hi - lo))) * 25);
  const roe = a.equity?.[L] > 0 && a.netProfit[L] != null ? (a.netProfit[L] / a.equity[L]) * 100 : null;
  const g = cagr(a.netProfit.slice(Math.max(0, L - 4), L + 1), fs.annual.periods.slice(Math.max(0, L - 4), L + 1));
  const cc = (() => { const p = idx.slice(-3); const n = p.reduce((s, i) => s + (a.netProfit[i] ?? 0), 0), c = p.reduce((s, i) => s + (a.cfo?.[i] ?? 0), 0); return n > 0 && p.every((i) => a.cfo?.[i] != null) ? c / n : null; })();
  const de = a.equity?.[L] > 0 && a.debt?.[L] != null ? a.debt[L] / a.equity[L] : null;
  const parts = [
    { key: "roe", label: "Return on equity", raw: roe, unit: "%", points: sc(roe, 5, 25) },
    { key: "growth", label: "Profit growth (4y)", raw: g, unit: "%/yr", points: sc(g, 0, 20) },
    { key: "cash", label: "Cash conversion", raw: cc, unit: "×", points: sc(cc, 0.3, 1.1) },
    { key: "debt", label: "Debt to equity", raw: de, unit: "×", points: de == null ? null : 25 - sc(de, 0, 2) },
  ];
  const have = parts.filter((p) => p.points != null);
  if (have.length < 2) return null;
  const total = (have.reduce((s, p) => s + p.points, 0) / (have.length * 25)) * 100;
  return { score: Math.round(total), parts, partsUsed: have.length, bars: idx.slice(-5).map((i) => ({ period: fs.annual.periods[i], value: a.netProfit[i] })) };
}

/** weighted portfolio fundamentals. rows: [{weight, pe, pb, roe, growth, dividendYield}] (weights need not sum to 1). */
export function weightedFundamentals(rows, keys = ["roe", "growth", "dividendYield"]) {
  const out = {};
  const wsum = (k) => rows.filter((r) => r[k] != null && Number.isFinite(r[k]));
  const cover = (list) => (rows.reduce((s, r) => s + r.weight, 0) ? list.reduce((s, r) => s + r.weight, 0) / rows.reduce((s, r) => s + r.weight, 0) : 0);
  // P/E and P/B are weighted as the portfolio would see them: harmonic (earnings / book yield), so a loss-maker is excluded not zeroed.
  for (const k of ["pe", "pb"]) {
    const l = wsum(k).filter((r) => r[k] > 0); const w = l.reduce((s, r) => s + r.weight, 0);
    out[k] = w ? { value: w / l.reduce((s, r) => s + r.weight / r[k], 0), coverage: cover(l) } : null;
  }
  for (const k of keys) {
    const l = wsum(k); const w = l.reduce((s, r) => s + r.weight, 0);
    out[k] = w ? { value: l.reduce((s, r) => s + r.weight * r[k], 0) / w, coverage: cover(l) } : null;
  }
  return out;
}

/** Pearson correlation of weekly returns of a stock and another series, over the dates both have (last `weeks`). */
export function weeklyCorr(timeA, closeA, timeB, closeB, weeks = 156) {
  const wk = (t) => { const d = new Date(t + "T00:00:00Z"); const day = (d.getUTCDay() + 6) % 7; return new Date(d.getTime() - day * 864e5).toISOString().slice(0, 10); };
  const lastOf = (t, c) => { const m = new Map(); t.forEach((x, i) => { if (Number.isFinite(c[i])) m.set(wk(x), c[i]); }); return m; };
  const A = lastOf(timeA, closeA), B = lastOf(timeB, closeB);
  const keys = [...A.keys()].filter((k) => B.has(k)).sort().slice(-weeks - 1);
  const ra = [], rb = [];
  for (let i = 1; i < keys.length; i++) { const a0 = A.get(keys[i - 1]), a1 = A.get(keys[i]), b0 = B.get(keys[i - 1]), b1 = B.get(keys[i]); if (a0 > 0 && b0 > 0) { ra.push(a1 / a0 - 1); rb.push(b1 / b0 - 1); } }
  if (ra.length < 26) return null;
  const ma = ra.reduce((s, x) => s + x, 0) / ra.length, mb = rb.reduce((s, x) => s + x, 0) / rb.length;
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < ra.length; i++) { sab += (ra[i] - ma) * (rb[i] - mb); saa += (ra[i] - ma) ** 2; sbb += (rb[i] - mb) ** 2; }
  return saa > 0 && sbb > 0 ? { corr: sab / Math.sqrt(saa * sbb), weeks: ra.length } : null;
}

/** earnings dates -> rows of weeks, columns Mon..Fri (counts), for an 8-week density heatmap starting at `from`. */
export function earningsDensity(dates, from, weeks = 8, week = 5) { // week = 7 keeps weekends (Indian boards meet on Saturdays too)
  const start = new Date(from + "T00:00:00Z"); start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
  const grid = Array.from({ length: weeks }, (_, w) => ({ week: new Date(start.getTime() + w * 7 * 864e5).toISOString().slice(0, 10), days: Array(week).fill(0), dates: Array(week).fill(null) }));
  let total = 0;
  for (const s of dates) {
    const d = new Date(String(s).slice(0, 10) + "T00:00:00Z"); const dow = (d.getUTCDay() + 6) % 7; if (dow >= week) continue;
    const w = Math.floor((d.getTime() - start.getTime()) / (7 * 864e5)); if (w < 0 || w >= weeks) continue;
    grid[w].days[dow]++; total++;
  }
  grid.forEach((g) => g.days.forEach((_, i) => { g.dates[i] = new Date(Date.parse(g.week) + i * 864e5).toISOString().slice(0, 10); }));
  return { grid, total, max: Math.max(0, ...grid.flatMap((g) => g.days)) };
}

/** segment rows [{name, value}] -> slices with weights, small ones folded into "Other". */
export function mixSlices(rows, keep = 8) {
  const l = rows.filter((r) => r.value > 0).sort((a, b) => b.value - a.value);
  const tot = l.reduce((s, r) => s + r.value, 0); if (!tot) return [];
  const top = l.slice(0, keep), rest = l.slice(keep);
  const out = top.map((r) => ({ name: r.name, value: r.value, weight: r.value / tot }));
  if (rest.length) out.push({ name: `Other (${rest.length})`, value: rest.reduce((s, r) => s + r.value, 0), weight: rest.reduce((s, r) => s + r.value, 0) / tot });
  return out;
}

/** Revenue by country for the look-through map: each holding's country mix x its portfolio weight. */
export function lookThrough(holdings) {
  const by = new Map(); let covered = 0, total = 0;
  for (const h of holdings) {
    total += h.weight;
    const mix = h.mix?.filter((x) => x.value > 0); const s = mix?.reduce((a, x) => a + x.value, 0);
    if (!s) continue;
    covered += h.weight;
    for (const x of mix) by.set(x.name, (by.get(x.name) || 0) + h.weight * (x.value / s));
  }
  const rows = [...by.entries()].map(([name, w]) => ({ name, weight: covered ? w / covered : 0 })).sort((a, b) => b.weight - a.weight);
  return { rows, coverage: total ? covered / total : 0 };
}
