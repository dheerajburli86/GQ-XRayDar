// Red-flag checklist (owner's list, 20 Dec 2026; the idea is Tijori's): a tick or a cross per plain rule, each with the
// numbers behind it. A cross means "look closer", never "avoid" and never a verdict on the company. Rules whose inputs
// are not held say "not available" instead of passing. Pure functions over the statement shape of engine/fundCharts.js
// (fromProwess / fromFmp) and the CMIE shareholding table (engine/prowessFinancials.js `holding`).
import { parseCell } from "./fundCharts.js";

export const RED_FLAGS_VERSION = 1;
const num = (v) => typeof v === "number" && Number.isFinite(v);

/** Thresholds, in one place so the page can print them next to each rule. */
export const RED_FLAG_RULES = {
  cashConversionMin: 0.7,   // 3-year cash from operations / net profit
  pledgeMaxPct: 20,         // % of promoter shares pledged
  promoterSellPts: 2,       // fall in promoter holding over the filings held (percentage points)
  otherIncomeMaxPct: 30,    // other income as % of profit before tax
  debtEquityMax: 1.5,
  receivableDays: null,
};

const lastIdx = (a, k = 1) => { const out = []; for (let i = a.length - 1; i >= 0 && out.length < k; i--) if (num(a[i])) out.push(i); return out.reverse(); };

function holdingRow(table, label) {
  const r = table?.rows?.find((x) => x.label === label);
  return r ? r.values.map(parseCell) : null;
}

/** The checklist. `fs` may be null (no statements held): every rule then reads "not available". */
export function redFlags({ fs, holding } = {}) {
  const R = RED_FLAG_RULES, a = fs?.annual?.m, P = fs?.annual?.periods || [];
  const out = [];
  const add = (key, label, status, detail, rule) => out.push({ key, label, status, detail, rule });
  const na = (key, label, why, rule) => add(key, label, "na", why, rule);

  // 1. cash conversion: three-year cash from operations against net profit
  const lbl1 = "Profit turns into cash";
  if (a?.cfo && a?.netProfit) {
    const idx = lastIdx(a.netProfit.map((v, i) => (num(v) && num(a.cfo[i]) ? v : null)), 3);
    if (idx.length >= 3) {
      const np = idx.reduce((s, i) => s + a.netProfit[i], 0), cf = idx.reduce((s, i) => s + a.cfo[i], 0);
      if (np > 0) { const r = cf / np; add("cash", lbl1, r >= R.cashConversionMin ? "ok" : "flag", `Cash from operations was ${r.toFixed(2)}× net profit over ${P[idx[0]]?.slice(0, 4)}–${P[idx[2]]?.slice(0, 4)}`, `Check when below ${R.cashConversionMin}×`); }
      else add("cash", lbl1, "flag", "Net profit over the last three years was not positive", `Check when below ${R.cashConversionMin}×`);
    } else na("cash", lbl1, "Fewer than three years of statements", `Check when below ${R.cashConversionMin}×`);
  } else na("cash", lbl1, "No cash-flow statement held", `Check when below ${R.cashConversionMin}×`);

  // 2. profit without cash this year
  const lbl2 = "Cash from operations is positive";
  if (a?.cfo) { const [i] = lastIdx(a.cfo, 1).slice(-1); if (i != null) add("cfoPos", lbl2, a.cfo[i] > 0 ? "ok" : "flag", `Latest year: ₹/currency ${Math.round(a.cfo[i]).toLocaleString("en-IN")} ${fs.unit ? "(" + fs.unit + ")" : ""}`.replace("₹/currency ", ""), "Check when negative"); else na("cfoPos", lbl2, "No cash-flow figure", "Check when negative"); }
  else na("cfoPos", lbl2, "No cash-flow statement held", "Check when negative");

  // 3. other income share of pre-tax profit
  const lbl3 = "Profit is not mostly other income";
  if (a?.otherIncome && a?.pbt) {
    const [i] = lastIdx(a.otherIncome.map((v, k) => (num(v) && num(a.pbt[k]) ? v : null)), 1).slice(-1);
    if (i != null && a.pbt[i] > 0) { const sh = (a.otherIncome[i] / a.pbt[i]) * 100; add("other", lbl3, sh <= R.otherIncomeMaxPct ? "ok" : "flag", `Other income was ${sh.toFixed(0)}% of profit before tax`, `Check when above ${R.otherIncomeMaxPct}%`); }
    else na("other", lbl3, "Other income or pre-tax profit not usable for the latest year", `Check when above ${R.otherIncomeMaxPct}%`);
  } else na("other", lbl3, "Other income is not in the statements held", `Check when above ${R.otherIncomeMaxPct}%`);

  // 4. borrowings against shareholders' funds
  const lbl4 = "Borrowings are modest";
  if (a?.debt && a?.equity) {
    const [i] = lastIdx(a.debt.map((v, k) => (num(v) && num(a.equity[k]) && a.equity[k] > 0 ? v : null)), 1).slice(-1);
    if (i != null) { const de = a.debt[i] / a.equity[i]; add("debt", lbl4, de <= R.debtEquityMax ? "ok" : "flag", `Borrowings are ${de.toFixed(2)}× shareholders' funds`, `Check when above ${R.debtEquityMax}×`); }
    else na("debt", lbl4, "No usable year", `Check when above ${R.debtEquityMax}×`);
  } else na("debt", lbl4, "No balance sheet held", `Check when above ${R.debtEquityMax}×`);

  // 5. promoter pledge and 6. promoter selling (CMIE shareholding table, India)
  const cols = holding?.columns || [];
  const pledge = holdingRow(holding, "Pledged % of promoter shares"), prom = holdingRow(holding, "Promoter holding %");
  const lbl5 = "Promoter shares are not heavily pledged";
  if (pledge && lastIdx(pledge, 1).length) { const [i] = lastIdx(pledge, 1); add("pledge", lbl5, pledge[i] <= R.pledgeMaxPct ? "ok" : "flag", `${pledge[i].toFixed(1)}% of promoter shares pledged (${cols[i] || "latest filing"})`, `Check when above ${R.pledgeMaxPct}%`); }
  else na("pledge", lbl5, "No shareholding pattern held for this company", `Check when above ${R.pledgeMaxPct}%`);
  const lbl6 = "Promoters are not selling";
  if (prom && lastIdx(prom, 2).length === 2) {
    const ix = lastIdx(prom, prom.length), a0 = ix[0], b0 = ix[ix.length - 1], fall = prom[a0] - prom[b0];
    add("promoter", lbl6, fall > R.promoterSellPts ? "flag" : "ok", `Promoter holding went from ${prom[a0].toFixed(1)}% to ${prom[b0].toFixed(1)}% (${cols[a0] || "earliest"} to ${cols[b0] || "latest"})`, `Check when it falls by more than ${R.promoterSellPts} points`);
  } else na("promoter", lbl6, "Fewer than two shareholding filings held", `Check when it falls by more than ${R.promoterSellPts} points`);
  return out;
}

export function redFlagSummary(list) {
  const flags = list.filter((x) => x.status === "flag").length, ok = list.filter((x) => x.status === "ok").length, na = list.filter((x) => x.status === "na").length;
  return { flags, ok, na, line: `${flags} to look at, ${ok} fine, ${na} not available` };
}
