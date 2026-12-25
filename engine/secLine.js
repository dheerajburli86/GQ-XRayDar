// The line of a US company's own 10-K / 10-Q a figure came from. SEC filings carry a machine tag on every number (inline XBRL): the concept, the
// period and the scale. A stored figure is matched by concept AND period AND value; when no tag agrees, nothing is pointed at. Pure.
import { filingRows } from "./filingLine.js";
export const SEC_LINE_VERSION = 1;
/** stored line -> the us-gaap (or IFRS) concepts it can be filed under, most usual first */
export const CONCEPTS = {
  revenue: ["RevenueFromContractWithCustomerExcludingAssessedTax", "Revenues", "RevenueFromContractWithCustomerIncludingAssessedTax", "SalesRevenueNet", "RevenuesNetOfInterestExpense", "Revenue"],
  grossProfit: ["GrossProfit"], operatingIncome: ["OperatingIncomeLoss", "ProfitLossFromOperatingActivities"], interestExpense: ["InterestExpense", "InterestExpenseNonoperating", "InterestExpenseDebt", "InterestIncomeExpenseNonoperatingNet"],
  incomeBeforeTax: ["IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest", "IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments", "ProfitLossBeforeTax"],
  netIncome: ["NetIncomeLoss", "NetIncomeLossAvailableToCommonStockholdersBasic", "ProfitLoss"], epsDiluted: ["EarningsPerShareDiluted", "EarningsPerShareBasicAndDiluted", "DilutedEarningsLossPerShare"],
  totalCurrentAssets: ["AssetsCurrent", "CurrentAssets"], totalAssets: ["Assets"], totalCurrentLiabilities: ["LiabilitiesCurrent", "CurrentLiabilities"], totalLiabilities: ["Liabilities"], totalStockholdersEquity: ["StockholdersEquity", "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest", "Equity"],
  cashAndShortTermInvestments: ["CashCashEquivalentsAndShortTermInvestments", "CashAndCashEquivalentsAtCarryingValue"],
  operatingCashFlow: ["NetCashProvidedByUsedInOperatingActivities", "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations"], capitalExpenditure: ["PaymentsToAcquirePropertyPlantAndEquipment", "PaymentsToAcquireProductiveAssets"], commonDividendsPaid: ["PaymentsOfDividends", "PaymentsOfDividendsCommonStock"],
  netCashProvidedByInvestingActivities: ["NetCashProvidedByUsedInInvestingActivities"], netCashProvidedByFinancingActivities: ["NetCashProvidedByUsedInFinancingActivities"],
};
const OUTFLOW = new Set(["capitalExpenditure", "commonDividendsPaid", "interestExpense"]); // filed as a positive payment, stored as a minus
const INSTANT = new Set(["totalCurrentAssets", "totalAssets", "totalCurrentLiabilities", "totalLiabilities", "totalStockholdersEquity", "cashAndShortTermInvestments"]);
const attr = (s, k) => new RegExp(`\\b${k}="([^"]*)"`, "i").exec(s)?.[1] ?? null;
const days = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;
/** Periods of the contexts that are for the whole company (no segment). */
export function contextsOf(html) {
  const out = new Map();
  for (const m of html.matchAll(/<(?:\w+:)?context\b([^>]*)>([\s\S]*?)<\/(?:\w+:)?context>/gi)) {
    const id = attr(m[1], "id"); if (!id || /<(?:\w+:)?(segment|scenario)\b/i.test(m[2])) continue;
    const t = (k) => new RegExp(`<(?:\\w+:)?${k}>\\s*(\\d{4}-\\d\\d-\\d\\d)`, "i").exec(m[2])?.[1] || null;
    out.set(id, { start: t("startDate"), end: t("endDate") || t("instant") });
  }
  return out;
}
const value = (attrs, inner) => { const t = inner.replace(/<[^>]*>/g, "").replace(/&#?\w+;/g, "").replace(/[\s,]/g, ""); if (/^[-–—]$/.test(t) || /zero|nil/i.test(attr(attrs, "format") || "")) return 0; const n = Number(t); if (!t || !Number.isFinite(n)) return null; return (attr(attrs, "sign") === "-" ? -1 : 1) * n * 10 ** (+(attr(attrs, "scale") || 0)); };
/**
 * want = { key, value, end: "YYYY-MM-DD", period: "annual" | "quarter" }
 * -> { id, name, value, row, rows, table: true } or null. rows = the table of the filing the figure stands in, text only.
 */
export function secLine(html, want) {
  const names = CONCEPTS[want.key]; if (!names || want.value == null || !Number.isFinite(want.value)) return null;
  const ctx = contextsOf(html), target = OUTFLOW.has(want.key) ? Math.abs(want.value) : want.value, hits = [];
  for (const m of html.matchAll(/<ix:nonFraction\b([^>]*)>([\s\S]*?)<\/ix:nonFraction>/gi)) {
    const name = (attr(m[1], "name") || "").split(":").pop(), rank = names.indexOf(name); if (rank < 0) continue;
    const c = ctx.get(attr(m[1], "contextRef")); if (!c?.end || Math.abs(days(c.end, want.end)) > 6) continue;
    if (INSTANT.has(want.key) ? c.start : !c.start || (want.period === "annual" ? days(c.start, c.end) < 330 : days(c.start, c.end) > 120)) continue;
    const v = value(m[1], m[2]); if (v == null) continue;
    const got = OUTFLOW.has(want.key) ? Math.abs(v) : v, dec = +attr(m[1], "decimals"), tol = want.key === "epsDiluted" ? 0.0051 : Math.max(Number.isFinite(dec) ? 0.51 * 10 ** -dec : 0, 1);
    if (Math.abs(got - target) <= tol) hits.push({ at: m.index, id: attr(m[1], "id"), name, value: v, rank });
  }
  if (!hits.length) return null;
  // the statement's own table is preferred to a mention in the text: the first hit of the best concept that stands inside a table
  hits.sort((a, b) => a.rank - b.rank || a.at - b.at);
  for (const h of hits) {
    const from = html.lastIndexOf("<table", h.at), close = html.lastIndexOf("</table>", h.at), to = html.indexOf("</table>", h.at); if (from < 0 || close > from || to < 0) continue;
    const rowAt = html.lastIndexOf("<tr", h.at), MARK = "\u0001", at = html.indexOf(">", rowAt) + 1;
    if (rowAt < from) continue;
    const { rows } = filingRows(`${html.slice(from, at)}<td>${MARK}</td>${html.slice(at, to + 8)}`, 400);
    const clean = rows.map((r) => ({ hit: r.includes(MARK), cells: tidy(r.filter((x) => x && x !== MARK)) })).filter((r) => r.cells.length), row = clean.findIndex((r) => r.hit);
    if (row >= 0) return { id: h.id, name: h.name, value: h.value, row, rows: clean.map((r) => r.cells) };
  }
  return null;
}
/** "$", "(" and ")" sit in cells of their own in most filings; they are put back beside their number. */
function tidy(cells) {
  const out = []; let pre = "";
  for (const c of cells) { if (/^[$€£]$/.test(c)) { pre = c; continue; } if (/^[)%]+$/.test(c) && out.length) { out[out.length - 1] += c; continue; } out.push(pre + c); pre = ""; }
  return out;
}
/** Why a stored line has no line of its own in a filing. */
export function noLineReason(key, period) {
  if (["ebitda", "freeCashFlow", "totalDebt"].includes(key)) return "This figure is worked out from several lines, so it has no single line in the filing.";
  return period === "quarter" ? "No line with this exact figure was found. Fourth quarters, and cash flows of a single quarter, are worked out by subtraction and are not printed in a filing." : "No line with this exact figure was found in the filing, so nothing is marked.";
}
