// Valuation ratios and statement tables from FMP-format statements (the heatmap's `fundamentals` table).
// Every ratio is computed here from reported figures and carries the basis it used (TTM from four quarters,
// else the latest annual year). No vendor ratio is taken as given. A ratio whose inputs are missing, or whose
// denominator is not positive, is null: never zero, never a guess.

import { latestBalance, fourCashQuarters, realBalances, realCashFlows, sameCurrency } from "./statements.js";

export const VALUATION_VERSION = 3;
const num = (v) => (v == null || v === "" ? null : Number.isFinite(+v) ? +v : null);
const desc = (a) => [...(a || [])].filter((p) => p && p.date).sort((x, y) => (x.date < y.date ? 1 : -1));
const r2 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 100) / 100);
const sum4 = (rows, k) => { const s = rows.slice(0, 4); return s.length === 4 && s.every((p) => num(p[k]) != null) ? s.reduce((a, p) => a + num(p[k]), 0) : null; };
const ratio = (a, b) => (a != null && b != null && b > 0 ? r2(a / b) : null);

/**
 * f: {income_statement[_q], balance_sheet[_q], cash_flow[_q], reported_currency}
 * q: {price, priceCurrency}  price per share in the stock's own trading currency (major units).
 * Returns { basis, asOf, currency, comparable, marketCap, enterpriseValue, pe, pb, ps, evSales, evEbitda, pFcf, fcfYield,
 *           dividendYield, earningsYield, netDebtEbitda, interestCover, roe, notes }
 */
export function valuationRatios(f, q = {}) {
  f = sameCurrency(f);
  if (!f) return null;
  const iq = desc(f.income_statement_q), ia = desc(f.income_statement);
  const cq = fourCashQuarters(f), ca = realCashFlows(f.cash_flow);
  const useQ = iq.length >= 4;
  const cur = f.reported_currency || iq[0]?.reportedCurrency || ia[0]?.reportedCurrency || null;
  const out = { basis: useQ ? "TTM (last 4 quarters)" : "Latest annual", asOf: (useQ ? iq[0] : ia[0])?.date || null, currency: cur, notes: [] };
  const flow = (qr, ar, k) => (useQ ? sum4(qr, k) : num(ar[0]?.[k]));
  const rev = flow(iq, ia, "revenue"), ni = flow(iq, ia, "netIncome"), ebitda = flow(iq, ia, "ebitda");
  const opInc = flow(iq, ia, "operatingIncome"), intExp = flow(iq, ia, "interestExpense");
  const eps = useQ ? sum4(iq, "epsDiluted") ?? sum4(iq, "eps") : num(ia[0]?.epsDiluted ?? ia[0]?.eps);
  const useQc = !!cq && useQ;
  const fcf = useQc ? sum4(cq, "freeCashFlow") : num(ca[0]?.freeCashFlow);
  const divPaid = useQc ? sum4(cq, "commonDividendsPaid") ?? sum4(cq, "dividendsPaid") : num(ca[0]?.commonDividendsPaid ?? ca[0]?.dividendsPaid);
  const bs = latestBalance(f);
  const equity = num(bs?.totalStockholdersEquity ?? bs?.totalEquity), debt = num(bs?.totalDebt);
  const cash = num(bs?.cashAndShortTermInvestments ?? bs?.cashAndCashEquivalents);
  const minority = num(bs?.minorityInterest) || 0;
  const shares = num((useQ ? iq[0] : ia[0])?.weightedAverageShsOutDil ?? (useQ ? iq[0] : ia[0])?.weightedAverageShsOut);
  const price = num(q.price);
  out.comparable = !!(cur && q.priceCurrency && cur === q.priceCurrency);
  if (price != null && shares && !out.comparable) out.notes.push(`Statements are in ${cur || "an unknown currency"} but the stock trades in ${q.priceCurrency || "?"}; price-based ratios are not shown.`);
  const mc = price != null && shares && out.comparable ? price * shares : null;
  out.marketCap = mc;
  const nd = debt != null && cash != null ? debt - cash : null;
  out.enterpriseValue = mc != null && nd != null ? mc + nd + minority : null;
  out.pe = mc != null && eps && eps > 0 && price != null ? r2(price / eps) : null;
  out.earningsYield = out.pe ? r2(100 / out.pe) : null;
  out.pb = ratio(mc, equity);
  out.ps = ratio(mc, rev);
  out.evSales = ratio(out.enterpriseValue, rev);
  out.evEbitda = ratio(out.enterpriseValue, ebitda);
  out.pFcf = ratio(mc, fcf);
  out.fcfYield = mc && fcf != null ? r2((fcf / mc) * 100) : null;
  out.dividendYield = mc && divPaid != null ? r2((Math.abs(divPaid) / mc) * 100) : null;
  out.netDebtEbitda = nd != null && ebitda > 0 ? r2(nd / ebitda) : null;
  out.interestCover = opInc != null && intExp != null && Math.abs(intExp) > 0 ? r2(opInc / Math.abs(intExp)) : null;
  out.roe = equity > 0 && ni != null ? r2((ni / equity) * 100) : null;
  out.eps = eps != null ? r2(eps) : null; // per share, in the statements' currency
  out.bookPerShare = equity != null && shares ? r2(equity / shares) : null;
  if (!shares) out.notes.push("No share count in the statements, so price-based ratios are not shown.");
  return out;
}

const LINES = {
  income: [["revenue", "Revenue"], ["grossProfit", "Gross profit"], ["ebitda", "EBITDA"], ["operatingIncome", "Operating income"], ["interestExpense", "Interest expense"], ["incomeBeforeTax", "Profit before tax"], ["netIncome", "Net income"], ["epsDiluted", "EPS (diluted)"]],
  balance: [["cashAndShortTermInvestments", "Cash & short-term investments"], ["totalCurrentAssets", "Current assets"], ["totalAssets", "Total assets"], ["totalCurrentLiabilities", "Current liabilities"], ["totalDebt", "Total debt"], ["totalLiabilities", "Total liabilities"], ["totalStockholdersEquity", "Shareholders' equity"]],
  cash: [["operatingCashFlow", "Cash from operations"], ["capitalExpenditure", "Capital expenditure"], ["freeCashFlow", "Free cash flow"], ["commonDividendsPaid", "Dividends paid"], ["netCashProvidedByInvestingActivities", "Cash from investing"], ["netCashProvidedByFinancingActivities", "Cash from financing"]],
};
/** A statement as a table: periods newest first (up to n), one row per line that has at least one value. */
export function statementTable(f, kind, period = "annual", n = 5) {
  f = sameCurrency(f);
  const key = { income: "income_statement", balance: "balance_sheet", cash: "cash_flow" }[kind];
  const src = f?.[period === "quarter" ? `${key}_q` : key];
  const rows = (kind === "balance" ? realBalances(src) : kind === "cash" ? realCashFlows(src) : desc(src)).slice(0, n); // periods without a statement are left out, not shown as 0
  const lines = LINES[kind].map(([k, label]) => ({ key: k, label, values: rows.map((p) => num(p[k])) })).filter((l) => l.values.some((v) => v != null));
  // the last four quarters added up, beside the years (sales, profit, cash flow; a balance sheet is a moment, not a period)
  if (period === "annual" && kind !== "balance") { const q = kind === "cash" ? fourCashQuarters(f) : desc(f?.[`${key}_q`]); if (q?.length >= 4 && q[0].date >= (rows[0]?.date || "")) { for (const l of lines) l.ttm = sum4(q, l.key); if (lines.some((l) => l.ttm != null)) return { periods: rows.map((p) => p.date), ttm: q[0].date, currency: f?.reported_currency || rows[0]?.reportedCurrency || null, lines }; } }
  return { periods: rows.map((p) => p.date), currency: f?.reported_currency || rows[0]?.reportedCurrency || null, lines };
}
