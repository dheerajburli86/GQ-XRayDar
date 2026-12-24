// Red-flag checklist (owner's list, 20 Dec 2026; the idea is Tijori's): a tick or a cross per plain rule, each with the
// numbers behind it. A cross means "look closer", never "avoid" and never a verdict on the company. Rules whose inputs
// are not held say "not available" instead of passing. Pure functions over the statement shape of engine/fundCharts.js
// (fromProwess / fromFmp) and the CMIE shareholding table (engine/prowessFinancials.js `holding`).
import { parseCell } from "./fundCharts.js";

export const RED_FLAGS_VERSION = 4;
const num = (v) => typeof v === "number" && Number.isFinite(v);

/** Thresholds, in one place so the page can print them next to each rule. */
export const RED_FLAG_RULES = {
  cashConversionMin: 0.7,   // 3-year cash from operations / net profit
  pledgeMaxPct: 20,         // % of promoter shares pledged
  promoterSellPts: 2,       // fall in promoter holding over the filings held (percentage points)
  otherIncomeMaxPct: 30,    // other income as % of profit before tax
  debtEquityMax: 1.5,
  interestCoverMin: 2,      // operating profit / interest
  debtJumpPct: 50,          // rise in borrowings in one year
  contingentPct: 50,        // claims and guarantees not in the balance sheet, % of shareholders' funds
  issuePct: 10,             // money raised by new shares in the latest year, % of shareholders' funds
  receivableRise: 25,       // days customers take to pay, rise in one year
  receivableDays: 180,
  marginFallPts: 5,         // operating margin below its average of the three years before (points)
};

const lastIdx = (a, k = 1) => { const out = []; for (let i = a.length - 1; i >= 0 && out.length < k; i--) if (num(a[i])) out.push(i); return out.reverse(); };

function holdingRow(table, label) {
  const r = table?.rows?.find((x) => x.label === label);
  return r ? r.values.map(parseCell) : null;
}

const FLAG_GROUP = { cash: "Accounting", cfoPos: "Accounting", other: "Accounting", fcf3: "Accounting", recv: "Accounting", debt: "Debt", cover: "Debt", debtJump: "Debt", networth: "Debt", pledge: "Shareholding", promoter: "Shareholding", dilution: "Shareholding", sales: "Business", margin: "Business", profitNow: "Business", divCover: "Business", contingent: "Debt", auditor: "Accounting", related: "Shareholding" };
/** The scorecard: how many checks of each group are fine, out of those that could be run (tracker 19.TJ-10). */
export const flagScorecard = (list) => [...new Set(Object.values(FLAG_GROUP))].map((group) => { const l = list.filter((x) => x.group === group && x.status !== "na"); return { group, ok: l.filter((x) => x.status === "ok").length, of: l.length, flags: l.filter((x) => x.status === "flag").map((x) => x.label) }; });

/** The checklist. `fs` may be null (no statements held): every rule then reads "not available". */
export function redFlags({ fs, holding, filings = null } = {}) {
  const R = RED_FLAG_RULES, a = fs?.annual?.m, P = fs?.annual?.periods || [];
  const out = [];
  const add = (key, label, status, detail, rule) => out.push({ key, group: FLAG_GROUP[key], label, status, detail, rule });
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

  // 7-10: interest cover, a jump in borrowings, shrinking sales, falling margin. Lenders borrow and earn interest as their business, so they are not tested on the first two.
  const val = (k, i) => (i >= 0 && num(a?.[k]?.[i]) ? a[k][i] : null), n = P.length - 1, lender = !!fs?.lender;
  const t7 = "Profit covers the interest", u7 = `Check when below ${R.interestCoverMin}×`, int = val("interest", n), op = val("opProfit", n);
  if (lender) na("cover", t7, "Not used for banks and lenders", u7);
  else if (int == null || op == null) na("cover", t7, "Interest or operating profit not held for the latest year", u7);
  else if (int <= 0) add("cover", t7, "ok", "No interest paid in the latest year", u7);
  else add("cover", t7, op / int >= R.interestCoverMin ? "ok" : "flag", `Operating profit was ${(op / int).toFixed(1)}× the interest paid`, u7);
  const t8 = "Borrowings did not jump", u8 = `Check when they rise more than ${R.debtJumpPct}% in a year`, d1 = val("debt", n), d0 = val("debt", n - 1), eq = val("equity", n);
  if (lender) na("debtJump", t8, "Not used for banks and lenders", u8);
  else if (d1 == null || d0 == null) na("debtJump", t8, "Two years of borrowings not held", u8);
  else if (!(d0 > 0)) add("debtJump", t8, eq > 0 && d1 > 0.25 * eq ? "flag" : "ok", d1 > 0 ? "New borrowings this year, none the year before" : "No borrowings in either year", u8);
  else { const g = (d1 / d0 - 1) * 100, small = eq > 0 && d1 < 0.1 * eq; add("debtJump", t8, g > R.debtJumpPct && !small ? "flag" : "ok", `Borrowings ${g >= 0 ? "rose" : "fell"} ${Math.abs(g).toFixed(0)}% in the latest year${g > R.debtJumpPct && small ? ", but are under a tenth of shareholders' funds" : ""}`, u8); }
  const t9 = "Sales are not shrinking", u9 = "Check when sales are below their level three years ago", s1 = val("revenue", n), s0 = val("revenue", n - 3);
  if (s1 == null || !(s0 > 0)) na("sales", t9, "Four years of sales not held", u9);
  else add("sales", t9, s1 >= s0 ? "ok" : "flag", `Sales are ${Math.abs((s1 / s0 - 1) * 100).toFixed(0)}% ${s1 >= s0 ? "above" : "below"} three years earlier`, u9);
  const t10 = "Operating margin is holding", u10 = `Check when more than ${R.marginFallPts} points below the average of the three years before`;
  const mg = (i) => { const o = val("opProfit", i), s = val("revenue", i); return o != null && s > 0 ? (o / s) * 100 : null; }, before = [n - 1, n - 2, n - 3].map(mg), now = mg(n);
  if (lender || now == null || before.some((x) => x == null)) na("margin", t10, lender ? "Not used for banks and lenders" : "Four years of margins not held", u10);
  else { const avg = before.reduce((x, y) => x + y, 0) / 3; add("margin", t10, avg - now > R.marginFallPts ? "flag" : "ok", `Operating margin is ${now.toFixed(1)}%, against ${avg.toFixed(1)}% on average in the three years before`, u10); }
  // 11-16
  const y3 = (key) => { const x = [n, n - 1, n - 2].map((i) => val(key, i)); return x.every((v) => v != null) ? x[0] + x[1] + x[2] : null; };
  const np1 = val("netProfit", n), t11 = "The latest year was profitable", u11 = "Check when the year was a loss";
  if (np1 == null) na("profitNow", t11, "Latest profit not held", u11); else add("profitNow", t11, np1 > 0 ? "ok" : "flag", np1 > 0 ? "Net profit was positive" : "The company made a loss", u11);
  const f3 = y3("fcf"), t12 = "Cash is left after investment", u12 = "Check when three years of free cash flow add up below zero";
  if (lender || f3 == null) na("fcf3", t12, lender ? "Not used for banks and lenders" : "Three years of cash flow not held", u12); else add("fcf3", t12, f3 >= 0 ? "ok" : "flag", f3 >= 0 ? "Three years of free cash flow add up above zero" : "It spent more than it made over three years; fast growers often do", u12);
  const di3 = y3("dividends"), np3 = y3("netProfit"), t13 = "Dividends are covered by profit", u13 = "Check when three years of dividends are above three years of profit";
  if (di3 == null || np3 == null) na("divCover", t13, "Three years of dividends not held", u13); else add("divCover", t13, di3 === 0 || di3 <= np3 ? "ok" : "flag", di3 === 0 ? "No dividends paid" : np3 > 0 ? `Dividends were ${((di3 / np3) * 100).toFixed(0)}% of profit over three years` : "Dividends were paid while losing money", u13);
  const is1 = val("shareIssue", n), t14 = "No large issue of new shares", u14 = `Check when new shares raised more than ${R.issuePct}% of shareholders' funds in the year`;
  if (is1 == null || !(eq > 0)) na("dilution", t14, "Money raised from new shares not held", u14); else add("dilution", t14, (is1 / eq) * 100 <= R.issuePct ? "ok" : "flag", is1 > 0 ? `New shares raised ${((is1 / eq) * 100).toFixed(0)}% of shareholders' funds` : "None in the latest year", u14);
  const rd = (i) => { const r = val("receivables", i), s = val("revenue", i); return r != null && s > 0 ? (r / s) * 365 : null; }, r1 = rd(n), r0 = rd(n - 1), t15 = "Customers pay on time", u15 = `Check when payment takes over ${R.receivableDays} days, or ${R.receivableRise} days longer than the year before`;
  if (lender || r1 == null) na("recv", t15, lender ? "Not used for banks and lenders" : "Receivables not held", u15); else add("recv", t15, r1 > R.receivableDays || (r0 != null && r1 - r0 > R.receivableRise) ? "flag" : "ok", `Customers take about ${Math.round(r1)} days to pay${r0 != null ? `, against ${Math.round(r0)} the year before` : ""}`, u15);
  const t16 = "Owners' money is intact", u16 = "Check when past losses have used up shareholders' funds";
  if (eq == null) na("networth", t16, "No balance sheet held", u16); else add("networth", t16, eq > 0 ? "ok" : "flag", eq > 0 ? "Shareholders' funds are positive" : "Shareholders' funds are below zero", u16);
  // 17-19: outside the balance sheet, and what the company told the exchange in the last year (filings = null when not held: BSE-only and foreign companies)
  const ct = val("contingent", n), t17 = "Claims and guarantees are small", u17 = `Check when they are above ${R.contingentPct}% of shareholders' funds`;
  if (lender || ct == null || !(eq > 0)) na("contingent", t17, lender ? "Not used for banks and lenders" : "Contingent liabilities not held", u17); else add("contingent", t17, (ct / eq) * 100 <= R.contingentPct ? "ok" : "flag", ct > 0 ? `Contingent liabilities are ${((ct / eq) * 100).toFixed(0)}% of shareholders' funds` : "None reported", u17);
  const seen = (re) => (filings || []).filter((x) => re.test(`${x.topic || ""} ${/audit/i.test(x.topic || "") ? x.text || "" : ""}`)).sort((a, b) => (a.at < b.at ? 1 : -1))[0];
  const t18 = "Auditor did not leave early", u18 = "Check when the auditor resigned, or a forensic audit was filed, in the last year", t19 = "No separate related-party deal filed", u19 = "Check when a deal with the owners' other companies was filed in the last year";
  if (!filings) { na("auditor", t18, "Exchange filings not held for this company", u18); na("related", t19, "Exchange filings not held for this company", u19); }
  else {
    const f1 = seen(/resignation of (?:the )?(?:statutory )?auditor|forensic\s+audit/i), f2 = seen(/related party/i), c1 = seen(/change in auditors/i);
    add("auditor", t18, f1 ? "flag" : "ok", f1 ? `Filed on ${f1.at.slice(0, 10)}: ${(f1.topic || "").replace(/\s+/g, " ").toLowerCase()}` : c1 ? `Only a routine change of auditor, filed on ${c1.at.slice(0, 10)}` : "No resignation or forensic audit filed in the last year", u18);
    add("related", t19, f2 ? "flag" : "ok", f2 ? `Filed on ${f2.at.slice(0, 10)}; many are ordinary, so read the document` : "None filed in the last year; the yearly report still lists the usual ones", u19);
  }
  return out;
}

/** The checklist in two plain lists: what looks healthy, what to look at (tracker 1.6-03). Nothing is added beyond the rules. */
export const healthSummary = (list) => { const of = (st) => list.filter((x) => x.status === st).map(({ key, label, detail }) => ({ key, label, detail })); return { good: of("ok"), look: of("flag") }; };

export function redFlagSummary(list) {
  const flags = list.filter((x) => x.status === "flag").length, ok = list.filter((x) => x.status === "ok").length, na = list.filter((x) => x.status === "na").length;
  return { flags, ok, na, line: `${flags} to look at, ${ok} fine, ${na} not available` };
}
