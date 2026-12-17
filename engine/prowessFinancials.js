// CMIE Prowess standalone financials -> the same table shape the heatmap dashboard's Financials page prints
// (Screener-style rows, Rs crore, Indian digit grouping). Prowess figures are Rs million, so crore = value / 10.
//
// PORTED VERBATIM from the heatmap dashboard (src/explorer/prowessFinancials.js, 2026-12-07, owner: "make the heatmap
// financials on XRayDar as well"). It is pure (no imports, no I/O). Do NOT fix a number here without fixing it in the
// heatmap first: the two products must show the same figures for the same company. Version below tells which copy.
//
// Audit 2026-11-29 (heatmap docs/prowess-audit): what the export carries and how each row is built.
//  * The annual export has no P&L lines below sales. Sales, operating profit, other income, interest, depreciation,
//    PBT and tax for a year are the sum of the year's quarterly results, used only when those quarters' net profit
//    adds up to the audited annual net profit (within 12%; * marks 3-12%). This is what Screener's annual rows match.
//  * CMIE's annual "income from non-financial operations" is gross of excise duty / GST for many companies (oil,
//    liquor, paints, retail...), up to 3.6x the reported revenue, so it is NOT used as Sales when quarters exist.
//    Years with no quarterly results (FY15, years before listing, SME companies) fall back to it, marked †, and no
//    growth is computed across a † / unmarked pair.
//  * Prowess leaves a cell blank when the item is nil: balance-sheet items of a year that has a balance sheet are
//    shown as 0, borrowings first taken from the half-yearly results when those carry a figure.
//  * Banks and finance companies get Screener's lender layout (Revenue, Interest, Expenses, Financing Profit).
//  * Periods that are not 12 months (a change of year end) are shown, labelled "(15m)", never compared year on year.

export const PROWESS_FINANCIALS_VERSION = "heatmap-2026-12-07b";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const inr = (n, dp = 0) => {
  if (n == null || !Number.isFinite(n)) return null;
  const neg = n < 0, v = Math.abs(n).toFixed(dp);
  const [i, f] = v.split(".");
  const last3 = i.slice(-3), rest = i.slice(0, -3);
  const g = rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," + last3 : last3;
  return (neg && Number(v) !== 0 ? "-" : "") + g + (f ? "." + f : "");
};
const cr = (v) => (v == null ? null : v / 10);                       // Rs million -> Rs crore
const mul = (n, k) => (n == null || !Number.isFinite(n) ? null : n * k);
const pct = (n) => (n == null || !Number.isFinite(n) ? null : `${Math.round(n)}%`);
const ratio = (n) => (n == null || !Number.isFinite(n) ? null : n.toFixed(2));
const div = (a, b) => (a == null || b == null || b === 0 ? null : a / b);
// A ratio over zero has no value: the cell is left empty, as Screener does.
const pctZ = (n, d) => (n == null || d == null || !Number.isFinite(n) || !Number.isFinite(d) || d === 0 ? null : pct((n / d) * 100));
// Year-on-year change over the size of the base, so growth from a loss is a number too ((cur - prev) / |prev|).
const growthZ = (cur, prev) => {
  if (cur == null || prev == null || !Number.isFinite(cur) || !Number.isFinite(prev)) return null;
  if (prev === 0) return cur === 0 ? "0%" : null;
  return pct(((cur - prev) / Math.abs(prev)) * 100);
};

const first = (...v) => v.find(x => x != null && Number.isFinite(x)) ?? null;
const sub = (a, ...b) => (a == null || b.some(x => x == null) ? null : a - b.reduce((s, x) => s + x, 0));

const colLabel = (iso, annual) => {
  const m = Number(iso.slice(5, 7)), y = iso.slice(2, 4);
  return annual && m === 3 ? `FY${y}` : `${MONTHS[m - 1]} ${y}`;
};

// Whole crore for large lines, two decimals when a row never reaches 100 crore (a micro-cap's 0.31 must not print as 0).
const fmtRow = (arr) => {
  const nums = arr.filter(v => v != null && Number.isFinite(v)).map(Math.abs);
  const dp = nums.length && Math.max(...nums) < 100 ? 2 : 0;
  return arr.map(v => inr(v, dp));
};

const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();          // m is 1-12
export const monthsBack = (iso, k) => {
  let y = Number(iso.slice(0, 4)), m = Number(iso.slice(5, 7)) - k;
  while (m < 1) { m += 12; y -= 1; }
  return `${y}-${String(m).padStart(2, "0")}-${String(lastDay(y, m)).padStart(2, "0")}`;
};
const sumAll = (arr) => (arr.some(v => v == null) ? null : arr.reduce((s, v) => s + v, 0));
// Prowess writes no zeros: a blank item is nil. All-blank stays unknown.
const sumNil = (arr) => (arr.every(v => v == null) ? null : arr.reduce((s, v) => s + (v ?? 0), 0));

// A column with no value in any row is a period the statement was not filed for: drop it rather than show it empty.
function table(columns, defs) {
  let rows = defs.map(([label, vals]) => ({ label, values: vals })).filter(r => r.values.some(v => v != null));
  if (!rows.length) return null;
  const keep = columns.map((_, i) => rows.some(r => r.values[i] != null));
  if (keep.every(Boolean)) return { columns, rows };
  rows = rows.map(r => ({ ...r, values: r.values.filter((_, i) => keep[i]) }));
  return { columns: columns.filter((_, i) => keep[i]), rows };
}

// A row an item is reported in at least once: its blank years (that have the statement) are nil, i.e. 0.
const nilRow = (vals, has) => (vals.some(v => v != null) ? vals.map((v, i) => (v == null && has[i] ? 0 : v)) : vals);
const nilAll = (vals, has) => vals.map((v, i) => (v == null && has[i] ? 0 : v));

const Q_NP = (q) => first(q.data.net_profit_net_profit_after_share_of_profit_loss_of_associat, q.data.pat_net_of_p_e);

/** One period's P&L built from its quarterly results (newest quarter first in `qs`). */
function quarterBuild(qs, isFin) {
  const v = (k) => qs.map(q => (q.data[k] == null ? null : cr(q.data[k])));
  const pbt = sumAll(v("pbt"));
  const sales = sumAll(qs.map(q => (q.data.net_sales != null ? cr(q.data.net_sales)
    : q.data.pbt != null || Q_NP(q) != null ? 0 : null)));
  const op = sumAll(v("pbdit_net_of_p_e_oi"));
  const oiPure = sumAll(qs.map(q => {
    const a = q.data.pbit_net_of_p_e, b = q.data.pbit_net_of_p_e_oi;
    return a == null || b == null ? null : cr(a - b);
  }));
  // Interest, depreciation and tax are nil when blank in a quarter that has a profit line; banks do not report
  // depreciation in their results at all, so an all-blank depreciation stays unknown for a lender.
  let intr = sumNil(v("interest_expenses")), dep = sumNil(v("depreciation")), tax = sumNil(v("total_tax_provision"));
  if (pbt != null) {
    if (intr == null) intr = 0;
    if (tax == null) tax = 0;
    if (dep == null && !isFin) dep = 0;
  }
  const np = sumAll(qs.map(q => (Q_NP(q) == null ? null : cr(Q_NP(q)))));
  // Screener's "Other Income" is everything between operating profit and PBT: other income plus exceptional items.
  const oi = pbt != null && op != null && intr != null && dep != null ? pbt - op + intr + dep : null;
  const exc = oi != null && oiPure != null ? oi - oiPure : null;
  const fin = pbt != null && oiPure != null ? pbt - oiPure + (dep ?? 0) : null;        // financing profit
  const finExp = sales != null && intr != null && fin != null ? sales - intr - fin : null;
  return { sales, op, oi, oiPure, exc, intr, dep, pbt, tax, np, fin, finExp };
}

/** Lender (bank / NBFC / holding company) when financial-services income is most of operating income. */
function isFinancial(annual) {
  let f = 0, t = 0;
  for (const a of annual.slice(0, 3)) {
    const nfo = a.data.income_from_non_financial_operations ?? 0, fs = a.data.income_from_financial_services ?? 0;
    f += fs; t += nfo + fs;
  }
  return t > 0 && f / t >= 0.5;
}

const DAY = 86400000;
const daysBetween = (a, b) => (Date.parse(a) - Date.parse(b)) / DAY;

/**
 * Paid-up equity capital (Rs crore) at a date: shares outstanding x paid-up value per share.
 * Shares come from the CMIE shareholding pattern (exact count, filed within 120 days before the date) or else from
 * CMIE's daily market-cap series (from Oct 2019, NSE first). The per-share value is today's from the exchange list,
 * scaled back through every later split / consolidation (before a 10 -> 2 split the face value was 5x today's).
 * A bonus issue changes the share count, not the face value, so it needs no adjustment.
 */
export function equityCapitalAt(raw, end) {
  const fv = raw?.face_value;
  const per = Number(fv?.paid_up_value || fv?.face_value);
  if (!per || !end) return null;
  let shares = null;
  for (const h of raw.holding || []) {
    const n = Number(h.total_shares), age = daysBetween(end, h.as_of);
    if (n > 0 && age >= 0 && age <= 120 && (shares == null || h.as_of > shares.d)) shares = { d: h.as_of, n };
  }
  let n = shares?.n ?? null;
  if (n == null) {
    for (const ex of ["NSE", "BSE"]) {
      const rows = (raw.shares || []).filter(r => r.exchange === ex && r.from <= end).sort((a, b) => a.from.localeCompare(b.from));
      if (rows.length) { n = Number(rows[rows.length - 1].shares); break; }
    }
  }
  if (!(n > 0)) return null;
  let f = per;
  for (const e of raw.fv_events || []) if (e.ex > end) f *= Number(e.factor);
  return (n * f) / 1e7;
}

export function buildFinancials(raw, { annualCols = 10, quarterCols = 12 } = {}) {
  if (!raw) return null;
  const tables = {};
  const notes = [];
  const annualDesc = (raw.annual || []).filter(a => a.months > 0);                  // newest first, as served
  const isFin = isFinancial(annualDesc);
  const q3 = (raw.quarterly || []).filter(q => q.months === 3);
  const qByEnd = new Map(q3.map(q => [q.period_end, q]));
  const allQ = new Map((raw.quarterly || []).map(q => [q.period_end, q]));
  const quartersOf = (end, months) => {
    const k = Math.round(months / 3);
    if (!k || Math.abs(months - 3 * k) > 0) return null;
    const out = [];
    for (let j = 0; j < k; j++) { const q = qByEnd.get(monthsBack(end, 3 * j)); if (!q) return null; out.push(q); }
    return out;
  };

  // ---- annual (oldest -> newest; one extra year in front for growth and average equity) ----
  const A = annualDesc.slice(0, annualCols + 1).reverse();
  if (A.length) {
    const g = (a, k) => (a.data[k] == null ? null : cr(a.data[k]));
    const cols = A.slice(-annualCols);
    const off = A.length - cols.length;
    const pat = A.map(a => g(a, "profit_after_tax_pat"));
    const close = (x, y, rel) => x != null && y != null && Math.abs(x - y) <= Math.max(rel * Math.abs(y), 0.05);

    // Year i follows year i-1 directly (no missing or overlapping period between them).
    const consecutive = A.map((a, i) => i > 0 && monthsBack(a.period_end, a.months) === A[i - 1].period_end);
    const twelve = A.map(a => a.months === 12);

    const annualSales = A.map(a => (isFin
      ? first(g(a, "income_from_financial_services"), g(a, "income_from_non_financial_operations"))
      : first(g(a, "income_from_non_financial_operations"), g(a, "income_from_financial_services"))));
    // Prowess writes no zeros: a year with a profit figure or total income and no sales line had nil sales.
    for (let i = 0; i < A.length; i++) if (annualSales[i] == null && (pat[i] != null || g(A[i], "total_income") != null)) annualSales[i] = 0;
    const hasQPL = (q) => q.data.pbt != null || Q_NP(q) != null;
    const fy = A.map((a, i) => {
      const qs = quartersOf(a.period_end, a.months);
      if (qs) {
        const b = quarterBuild(qs, isFin);
        // All quarters filed: the operating lines are the quarters' own reported figures. Net Profit stays the
        // audited annual figure; a year whose quarters add up to a different profit (restated) is marked *.
        if (b.np != null) return { ...b, loose: !close(b.np, pat[i], 0.03) };
      }
      // Some quarters were never filed: use the ones there are, only when they add up to the audited annual
      // net profit AND the annual sales (so the missing quarters carried nothing).
      const k = Math.round(a.months / 3);
      if (!k || a.months !== 3 * k) return null;
      const got = [];
      for (let j = 0; j < k; j++) { const q = qByEnd.get(monthsBack(a.period_end, 3 * j)); if (q && hasQPL(q)) got.push(q); }
      if (!got.length || got.length === k) return null;
      const b = quarterBuild(got, isFin);
      if (!close(b.np, pat[i], 0.03) || !close(b.sales, annualSales[i], 0.03)) return null;
      return { ...b, partial: true };
    });
    const F = (k) => fy.map(x => (x ? x[k] : null));
    const basis = A.map((_, i) => (fy[i]?.sales != null ? "Q" : annualSales[i] != null ? "A" : null));
    const sales = A.map((_, i) => (basis[i] === "Q" ? fy[i].sales : basis[i] === "A" ? annualSales[i] : null));
    const dep = F("dep");
    const op = F("op"), oi0 = F("oi"), exc = F("exc"), oiPure = F("oiPure"), intr = F("intr"),
      pbt = F("pbt"), tax = F("tax"), fin = F("fin"), finExp = F("finExp");

    const oi = oi0;
    const PL_KEYS = ["cash_profit", "total_income", "cost_of_goods_sold", "auditors_fees", "income_from_non_financial_operations", "income_from_financial_services"];
    const hasPL = A.map((a, i) => pat[i] != null || annualSales[i] != null || PL_KEYS.some(k => a.data[k] != null));
    const hasBS = A.map(a => a.data.total_assets != null || a.data.shareholders_funds != null);
    // A cash-flow statement was filed for the year when any of its lines is there; then a blank line is nil.
    const CF_KEYS = ["net_cash_flow_from_operating_activities", "net_cash_inflow_or_outflow_from_investing_activities", "cash_outflow_due_to_purchase_of_fixed_assets", "cash_inflow_due_to_sale_of_fixed_assets", "cash_outflow_due_to_purchase_of_investments", "cash_inflow_from_sale_maturity_proceeds_of_investments", "cash_outflow_due_to_interest_paid", "cash_outflow_due_to_dividend_paid", "cash_inflow_due_to_proceeds_from_share_issues"];
    const hasCF = A.map(a => CF_KEYS.some(k => a.data[k] != null));

    const ta = A.map(a => g(a, "total_assets"));
    const sf = A.map(a => g(a, "shareholders_funds"));
    const hyBorrowYears = [];
    const borr = A.map((a, i) => {
      const v = g(a, "borrowings_old_sch_vi");
      if (v != null || !hasBS[i]) return v;
      const hy = allQ.get(a.period_end)?.data?.borrowings;
      if (hy != null && hy !== 0) { if (i >= off) hyBorrowYears.push(colLabel(a.period_end, true)); return cr(hy); }
      return 0;
    });
    const nfa = nilAll(A.map(a => g(a, "net_fixed_assets")), hasBS);
    const cwip = nilAll(A.map(a => g(a, "cwip_intangible_assets_under_development_net_of_impairment")), hasBS);
    const inv = nilAll(A.map(a => first(g(a, "investments_old_sch_vi"), g(a, "long_term_investments"))), hasBS);
    const cash = nilAll(A.map(a => g(a, "cash_and_bank_balance_old_sch_vi")), hasBS);
    const cl = nilAll(A.map(a => g(a, "current_liabilities_provisions")), A.map(a => a.data.total_assets != null));
    const capex = A.map(a => g(a, "cash_outflow_due_to_purchase_of_fixed_assets"));
    const cfo = nilAll(A.map(a => g(a, "net_cash_flow_from_operating_activities")), hasCF);
    const cfi = nilAll(A.map(a => g(a, "net_cash_inflow_or_outflow_from_investing_activities")), hasCF);

    const S = (arr) => fmtRow(arr.slice(off));
    const idx = (fn) => A.map((_, i) => fn(i)).slice(off);
    const yr = (fn) => A.map((_, i) => fn(i));
    const det = (k, has) => S(nilRow(A.map(a => g(a, k)), has));

    const lbl = (a, i) => {
      let s = colLabel(a.period_end, true);
      if (a.months !== 12) s += ` (${a.months}m)`;
      if (basis[i] === "A") s += "†";
      else if (fy[i]?.loose) s += "*";
      else if (fy[i]?.partial) s += "‡";
      return s;
    };
    const pnlCols = cols.map((a, k) => lbl(a, off + k));
    const bsCols = cols.map(a => colLabel(a.period_end, true) + (a.months !== 12 ? ` (${a.months}m)` : ""));

    // Trailing twelve months: the last four quarters, when they run past the last annual period.
    const lastA = annualDesc[0]?.period_end;
    const qDesc = [...q3].sort((x, y) => y.period_end.localeCompare(x.period_end));
    let ttm = null;
    if (qDesc.length >= 4 && lastA && qDesc[0].period_end > lastA) {
      const run = quartersOf(qDesc[0].period_end, 12);
      if (run) ttm = quarterBuild(run, isFin);
    }
    const num = (k) => A.map(a => g(a, k));
    const row = (vals, tv = null) => fmtRow(ttm ? [...vals.slice(off), tv] : vals.slice(off));
    const prow = (fn, tv = null) => (ttm ? [...idx(fn), tv] : idx(fn));
    const pnlColsT = ttm ? [...pnlCols, "TTM"] : pnlCols;
    const dnum = (k, has) => nilRow(num(k), has);
    const drow = (vals) => fmtRow(vals.slice(off));

    if (isFin) {
      tables.pnl_annual = table(pnlColsT, [
        ["Revenue", row(sales, ttm?.sales)],
        ["Interest", row(intr, ttm?.intr)],
        ["Expenses", row(finExp, ttm?.finExp)],
        ["Financing Profit", row(fin, ttm?.fin)],
        ["Financing Margin %", prow(i => pctZ(fin[i], sales[i]), ttm ? pctZ(ttm.fin, ttm.sales) : null)],
        ["Other Income", row(oiPure, ttm?.oiPure)],
        ["Profit before tax", row(pbt, ttm?.pbt)],
        ["Tax %", prow(i => pctZ(tax[i], pbt[i]), ttm ? pctZ(ttm.tax, ttm.pbt) : null)],
        ["Net Profit", row(pat, ttm?.np)],
      ]);
      tables.pnl_annual_detail = table(pnlCols, [
        ["Net profit (audited annual)", drow(nilAll(pat, hasPL))],
        ["Income from financial services (CMIE annual)", drow(dnum("income_from_financial_services", hasPL))],
        ["Fund based financial services income", drow(dnum("fund_based_financial_services_income", hasPL))],
        ["Other financial services income", drow(dnum("other_financial_services_income", hasPL))],
        ["Income from non-financial operations (CMIE annual)", drow(dnum("income_from_non_financial_operations", hasPL))],
        ["Total income (CMIE annual)", drow(dnum("total_income", hasPL))],
        ["Cash profit", drow(dnum("cash_profit", hasPL))],
        ["Prior period & extra-ordinary income", drow(dnum("prior_period_and_extra_ordinary_income", hasPL))],
        ["Other miscellaneous and irregular income", drow(dnum("other_miscellaneous_and_irregular_income", hasPL))],
        ["Auditors fees", drow(dnum("auditors_fees", hasPL))],
        ["Consultancy fees to auditors", drow(dnum("consultancy_fees_to_auditors", hasPL))],
      ]);
    } else {
      tables.pnl_annual = table(pnlColsT, [
        ["Sales", row(sales, ttm?.sales)],
        ["Expenses", row(yr(i => (fy[i] ? sub(sales[i], op[i]) : null)), ttm ? sub(ttm.sales, ttm.op) : null)],
        ["Operating Profit", row(op, ttm?.op)],
        ["OPM %", prow(i => pctZ(op[i], fy[i] ? sales[i] : null), ttm ? pctZ(ttm.op, ttm.sales) : null)],
        ["Other Income", row(oi, ttm?.oi)],
        ["of which exceptional items", row(exc, ttm?.exc)],
        ["Interest", row(intr, ttm?.intr)],
        ["Depreciation", row(dep, ttm?.dep)],
        ["Profit before tax", row(pbt, ttm?.pbt)],
        ["Tax %", prow(i => pctZ(tax[i], pbt[i]), ttm ? pctZ(ttm.tax, ttm.pbt) : null)],
        ["Net Profit", row(pat, ttm?.np)],
      ]);
      tables.pnl_annual_detail = table(pnlCols, [
        ["Net profit (audited annual)", drow(nilAll(pat, hasPL))],
        ["Cash profit", drow(dnum("cash_profit", hasPL))],
        ["Income from non-financial operations (CMIE annual, may include excise/GST)", drow(dnum("income_from_non_financial_operations", hasPL))],
        ["Total income (CMIE annual)", drow(dnum("total_income", hasPL))],
        ["Cost of goods sold (CMIE)", drow(dnum("cost_of_goods_sold", hasPL))],
        ["Prior period & extra-ordinary income", drow(dnum("prior_period_and_extra_ordinary_income", hasPL))],
        ["Income from financial services", drow(dnum("income_from_financial_services", hasPL))],
        ["Fund based financial services income", drow(dnum("fund_based_financial_services_income", hasPL))],
        ["Other financial services income", drow(dnum("other_financial_services_income", hasPL))],
        ["Trading revenue and non-financial services", drow(dnum("trading_revenue_and_non_financial_services", hasPL))],
        ["Other miscellaneous and irregular income", drow(dnum("other_miscellaneous_and_irregular_income", hasPL))],
        ["Auditors fees", drow(dnum("auditors_fees", hasPL))],
        ["Consultancy fees to auditors", drow(dnum("consultancy_fees_to_auditors", hasPL))],
        ["R&D expenses", drow(dnum("research_development_expenses_capital_current_account", hasPL))],
      ]);
    }

    // Year-on-year only between two consecutive 12-month years whose sales share the same basis.
    const yoy = (i) => i > 0 && consecutive[i] && twelve[i] && twelve[i - 1];
    const whyNot = () => null;
    const yo = (i, fn) => (yoy(i) ? fn() : whyNot(i));
    // When one of the two years has no quarterly results, compare CMIE's annual sales for BOTH years, so both
    // sides are on the same basis (Talbros Engg FY16: 154.53 / 138.82 = +11%, as Screener shows).
    const salesG = (i) => (yoy(i) ? (basis[i] === basis[i - 1] ? growthZ(sales[i], sales[i - 1]) : growthZ(annualSales[i], annualSales[i - 1])) : whyNot(i));
    const roeRow = idx(i => yo(i, () => (sf[i] != null && sf[i - 1] != null ? pctZ(pat[i], (sf[i] + sf[i - 1]) / 2) : null)));
    const deRow = idx(i => ratio(div(borr[i], sf[i])));
    tables.growth = table(pnlCols, isFin ? [
      ["Revenue growth %", idx(salesG)],
      ["Net profit growth %", idx(i => yo(i, () => growthZ(pat[i], pat[i - 1])))],
      ["Financing margin %", idx(i => pctZ(fin[i], sales[i]))],
      ["Net profit margin %", idx(i => pctZ(pat[i], sales[i]))],
      ["Return on equity %", roeRow],
      ["Debt to equity", deRow],
    ] : [
      ["Sales growth %", idx(salesG)],
      ["Net profit growth %", idx(i => yo(i, () => growthZ(pat[i], pat[i - 1])))],
      ["Operating margin %", idx(i => pctZ(op[i], fy[i] ? sales[i] : null))],
      ["Net profit margin %", idx(i => pctZ(pat[i], sales[i]))],
      ["Return on equity %", roeRow],
      ["Return on capital employed %", idx(i => {
        const ce = ta[i] != null && cl[i] != null ? ta[i] - cl[i] : null;
        return pbt[i] != null && intr[i] != null ? pctZ(pbt[i] + intr[i], ce) : null;
      })],
      ["Debt to equity", deRow],
      ["Interest cover", idx(i => (pbt[i] == null || intr[i] == null ? null : intr[i] === 0 ? null : ratio((pbt[i] + intr[i]) / intr[i])))],
      ["Current ratio (CMIE current assets / current liabilities & provisions)", idx(i => (cl[i] === 0 ? null : ratio(div(g(A[i], "current_assets_old_sch_vi"), cl[i]))))],
    ]);

    // A † year has no quarterly results, so the export carries no operating lines for it: it is shown in the
    // CMIE annual detail table (audited net profit and CMIE's income lines), not as a column of n/a here.
    const dropDagger = (t) => {
      if (!t) return t;
      const keep = t.columns.map(c => !c.includes("†"));
      if (keep.every(Boolean)) return t;
      if (!keep.some(Boolean)) return null;
      return { columns: t.columns.filter((_, i) => keep[i]), rows: t.rows.map(r => ({ ...r, values: r.values.filter((_, i) => keep[i]) })) };
    };
    tables.pnl_annual = dropDagger(tables.pnl_annual);
    tables.growth = dropDagger(tables.growth);

    const eqCap = A.map((a, i) => (hasBS[i] ? equityCapitalAt(raw, a.period_end) : null));
    tables.balance_sheet = table(bsCols, [
      ["Equity Capital", S(eqCap)],
      ["Reserves", S(A.map((_, i) => (eqCap[i] != null && sf[i] != null ? sf[i] - eqCap[i] : null)))],
      ["Shareholders' funds", S(sf)],
      ["Borrowings", S(borr)],
      [isFin ? "Deposits & other liabilities" : "Other Liabilities", fmtRow(idx(i => sub(ta[i], sf[i], borr[i] ?? 0)))],
      ["Total Liabilities", S(ta)],
      ["Fixed Assets", S(nfa)],
      ["CWIP & intangibles under development", S(cwip)],
      ["Investments", S(inv)],
      ["Other Assets", fmtRow(idx(i => sub(ta[i], nfa[i] ?? 0, cwip[i] ?? 0, inv[i] ?? 0)))],
      ["Total Assets", S(ta)],
      ["Inventories", det("inventories_old_sch_vi", hasBS)],
      ["Receivables", S(nilRow(A.map(a => first(g(a, "receivables_old_sch_vi"), g(a, "short_term_trade_receivables_bills_receivable"))), hasBS))],
      ["Cash & bank balance", S(nilRow(cash, hasBS))],
      ["Net property, plant and equipment", det("net_property_plant_and_equipment", hasBS)],
      ["Net intangible assets", det("net_intangible_assets", hasBS)],
      ["Long term investments", det("long_term_investments", hasBS)],
      ["Long term trade receivables", det("long_term_trade_receivables", hasBS)],
      ["Short term trade receivables & bills receivable", det("short_term_trade_receivables_bills_receivable", hasBS)],
      ["Loans & advances", det("loans_advances_old_sch_vi", hasBS)],
      ["Loans & advances due from directors and managers", det("loans_adv_due_frm_directors_managers", hasBS)],
      ["Loans & advances due from director-interested companies", det("loans_adv_due_frm_director_interested_cos", hasBS)],
      ["Prepaid expenses incl. indirect taxes", det("oth_prepaid_exp_incl_indirect_taxes", hasBS)],
      ["Current assets", det("current_assets_old_sch_vi", hasBS)],
      ["Non-current liabilities", det("non_current_liabilities", hasBS)],
      ["Current liabilities & provisions", det("current_liabilities_provisions", hasBS)],
      ["Loans and advances by finance companies", det("loans_and_advances_by_finance_companies_old_sch_vi", hasBS)],
      ["Bills and cheques discounted", det("bills_and_cheques_discounted", hasBS)],
      ["Provision for bad and doubtful advances and debts", det("provision_for_bad_and_doubtful_advances_and_debts_old_sch_vi", hasBS)],
    ]);

    const netCash = yr(i => (consecutive[i] && cash[i] != null && cash[i - 1] != null ? cash[i] - cash[i - 1] : null));
    tables.cash_flow = table(bsCols, [
      ["Cash from Operating Activity", S(cfo)],
      ["Cash from Investing Activity", S(cfi)],
      ["Change in cash & bank balance", S(netCash.map((v, i) => (hasCF[i] ? v : null)))],
      ["Cash & bank balance at year end", S(cash.map((v, i) => (hasCF[i] ? v : null)))],
      ["Purchase of fixed assets", det("cash_outflow_due_to_purchase_of_fixed_assets", hasCF)],
      ["Sale of fixed assets", det("cash_inflow_due_to_sale_of_fixed_assets", hasCF)],
      ["Free cash flow (operating − fixed-asset purchases)", fmtRow(idx(i => (cfo[i] == null ? null : cfo[i] + (capex[i] ?? 0))))],
      ["Purchase of investments", det("cash_outflow_due_to_purchase_of_investments", hasCF)],
      ["Sale of investments", det("cash_inflow_from_sale_maturity_proceeds_of_investments", hasCF)],
      ["Interest paid", det("cash_outflow_due_to_interest_paid", hasCF)],
      ["Dividend paid", det("cash_outflow_due_to_dividend_paid", hasCF)],
      ["Proceeds from share issues", det("cash_inflow_due_to_proceeds_from_share_issues", hasCF)],
      ["Decrease or (increase) in capital WIP", det("cash_inflow_or_outflow_due_to_decrease_or_increase_in_capita", hasCF)],
      ["Acquisition, merger or hiving off of companies or units", det("cash_inflow_or_outflow_due_to_acquisition_or_merger_or_hivin", hasCF)],
      ["Redemption or buyback of capital", det("cash_outflow_due_to_redemption_or_buyback_of_capital", hasCF)],
      ["Dividend tax paid", det("cash_outflow_due_to_dividend_tax_paid", hasCF)],
    ]);
    tables.contingent = table(bsCols, [
      ["Contingent liabilities", det("contingent_liabilities", hasBS)],
      ["Letters of credit", det("letters_of_credit", hasBS)],
      ["Disputed taxes", det("disputed_taxes", hasBS)],
      ["Disputed claims or others", det("disputed_claims_or_others", hasBS)],
      ["Guarantees and counter-guarantees", det("guarantees_and_counter_guarantees", hasBS)],
      ["Liabilities on account of non fulfilment of export obligation", det("liabilities_on_account_of_non_fulfilment_of_export_obligatio", hasBS)],
      ["Liabilities with respect to forward foreign exchange contracts", det("liab_wrt_fwd_frgn_exch_contract", hasBS)],
      ["Claims not acknowledged as debt", det("claims_not_acknowledged_as_debt", hasBS)],
      ["Other contingent liabilities", det("other_contingent_liabilities", hasBS)],
    ]);

    if (cols.some((_, k) => basis[off + k] === "A")) notes.push("Years marked † have no quarterly results in the export (FY15, years before listing, SME companies that report half-yearly). Their Sales is CMIE's annual income from operations, which for some companies includes excise duty or GST, and the annual export carries no operating lines (expenses, interest, depreciation, profit before tax) for them, so † years are listed only in the CMIE annual detail table, with their audited net profit.");
    if (cols.some((_, k) => fy[off + k]?.partial)) notes.push("Years marked ‡ are missing one or more quarterly results in the export; the quarters that are there add up to the audited annual net profit and sales, so the missing quarters carried nothing.");
    if (cols.some((_, k) => fy[off + k]?.loose)) notes.push("Years marked * are built from the four quarterly results as filed; their net profit adds up to a different figure from the audited annual Net Profit shown (the company restated or adjusted at year end), so Profit before tax and Tax % follow the quarters.");
    if (cols.some(a => a.months !== 12)) notes.push("A column marked (15m) or similar covers a period that is not 12 months (the company changed its year end); it is not compared year on year.");
    if (hyBorrowYears.length) notes.push(`Borrowings for ${hyBorrowYears.join(", ")} are from the half-yearly results; the annual Prowess figure is blank.`);
    if (isFin) notes.push("Lender layout, as Screener shows banks and finance companies: Revenue is interest earned (sum of the quarters), Financing Profit is profit before tax less other income plus depreciation. Banks do not report depreciation in their quarterly results, so for them it sits inside Expenses.");
  }

  // ---- quarterly (3-month results, oldest -> newest) ----
  // P&L table: only quarters that carry a profit line (a September filing with just a balance sheet is not a quarter's P&L).
  const Q = q3.filter(q => q.data.pbt != null || Q_NP(q) != null).sort((x, y) => y.period_end.localeCompare(x.period_end)).slice(0, quarterCols).reverse();
  if (Q.length) {
    const g = (q, k) => (q.data[k] == null ? null : cr(q.data[k]));
    const B = Q.map(q => quarterBuild([q], isFin));
    const P = (k) => fmtRow(B.map(b => b[k]));
    const hasQ = Q.map(q => q.data.pbt != null || Q_NP(q) != null);
    const D = (k) => fmtRow(nilRow(Q.map(q => g(q, k)), hasQ));
    const qcols = Q.map(q => colLabel(q.period_end, false));
    const tail = [
      ["Total income net of P&E", D("total_income_net_of_p_e")],
      ["Raw materials, stocks, spares, purchase of finished goods", D("raw_materials_stocks_spares_purchase_of_finished_goods")],
      ["Salaries and wages", D("salaries_and_wages")],
      ["Total other expenses", D("total_other_expenses")],
      ["Corporate tax / direct taxes", D("corporate_tax_direct_taxes")],
      ["Total tax provision", D("total_tax_provision")],
      ["PBDIT net of P, E & OI", D("pbdit_net_of_p_e_oi")],
      ["PBIT net of P&E", D("pbit_net_of_p_e")],
      ["PBIT net of P, E & OI", D("pbit_net_of_p_e_oi")],
      ["PAT net of P&E", D("pat_net_of_p_e")],
      ["PAT net of P, E & OI", D("pat_net_of_p_e_oi")],
      ["Net profit from continuing operations", D("net_profit_loss_for_the_period_from_continuing_operations_af")],
    ];
    tables.pnl_quarterly = table(qcols, isFin ? [
      ["Revenue", P("sales")],
      ["Interest", P("intr")],
      ["Expenses", P("finExp")],
      ["Financing Profit", P("fin")],
      ["Financing Margin %", B.map(b => pctZ(b.fin, b.sales))],
      ["Other Income", P("oiPure")],
      ["Profit before tax", P("pbt")],
      ["Tax %", B.map(b => pctZ(b.tax, b.pbt))],
      ["Net Profit", P("np")],
      ...tail,
    ] : [
      ["Sales", P("sales")],
      ["Expenses", fmtRow(B.map(b => sub(b.sales, b.op)))],
      ["Operating Profit", P("op")],
      ["OPM %", B.map(b => pctZ(b.op, b.sales))],
      ["Other Income", P("oi")],
      ["of which exceptional items", P("exc")],
      ["Interest", P("intr")],
      ["Depreciation", P("dep")],
      ["Profit before tax", P("pbt")],
      ["Tax %", B.map(b => pctZ(b.tax, b.pbt))],
      ["Net Profit", P("np")],
      ...tail,
    ]);
  }

  // ---- half-yearly balance sheet (the results carry one at September and March; banks every quarter) ----
  const BSQ = ["shareholders_funds", "borrowings", "current_liabilities_and_provisions", "net_fixed_assets", "current_assets", "cash_and_bank_balance"];
  const QB = (raw.quarterly || []).filter(q => q.months === 3 && BSQ.some(k => q.data[k] != null))
    .sort((x, y) => y.period_end.localeCompare(x.period_end)).slice(0, quarterCols).reverse();
  if (QB.length) {
    const g = (q, k) => (q.data[k] == null ? null : cr(q.data[k]));
    const has = QB.map(q => q.data.shareholders_funds != null || q.data.current_assets != null);
    const R = (k, always) => fmtRow((always ? nilAll : nilRow)(QB.map(q => g(q, k)), has));
    const qEq = QB.map((q, k) => (has[k] ? equityCapitalAt(raw, q.period_end) : null));
    const qSf = QB.map(q => g(q, "shareholders_funds"));
    tables.balance_sheet_quarterly = table(QB.map(q => colLabel(q.period_end, false)), [
      ["Equity Capital", fmtRow(qEq)],
      ["Reserves", fmtRow(QB.map((_, k) => (qEq[k] != null && qSf[k] != null ? qSf[k] - qEq[k] : null)))],
      ["Shareholders' funds", R("shareholders_funds")],
      ["Borrowings", R("borrowings", true)],
      ["Other long term liabilities", R("other_long_term_liabilities")],
      ["Current liabilities and provisions", R("current_liabilities_and_provisions")],
      ["Net fixed assets", R("net_fixed_assets")],
      ["Capital work in progress", R("capital_work_in_progress")],
      ["Investments", R("investments")],
      ["Long term investments", R("long_term_investments")],
      ["Other non-current assets", R("other_non_current_assets")],
      ["Current assets", R("current_assets")],
      ["Current assets & loans and advances", R("current_assets_loans_and_advances")],
      ["Inventories", R("inventories")],
      ["Sundry debtors and bills receivables", R("sundry_debtors_and_bills_receivables")],
      ["Cash and bank balance", R("cash_and_bank_balance")],
      ["Deferred tax asset", R("deferred_tax_asset")],
      ["Other assets", R("other_assets")],
      ["Misc. expenses not written off", R("misc_expenses_not_written_off")],
      ["Net pre-operative expenses", R("net_pre_operative_expenses")],
    ]);
  }

  const prowess = buildProwessExtras(raw);
  if (!Object.values(tables).some(Boolean) && !prowess) return null;
  const asOf = [annualDesc[0]?.period_end, (raw.quarterly || [])[0]?.period_end].filter(Boolean).sort().pop();
  return {
    name: raw.company?.name || "", symbol: "", basis: "standalone", source: "CMIE Prowess", prices_as_at: asOf || "",
    header: [], tables, prowess, lender: isFin,
    notes: [
      "CMIE Prowess STANDALONE statements, ₹ crore. The export has no consolidated statements. Screener and most sites open on consolidated figures, so for a company with subsidiaries their numbers are higher; compare with Screener's “View Standalone”.",
      "The annual export has no profit-and-loss lines below sales, so Sales, Operating Profit, Other Income, Interest, Depreciation and Profit before tax for a year are the sum of its four quarterly results, shown when those quarters' net profit matches the audited annual net profit (Net Profit itself is the audited annual figure). Other Income includes exceptional items, as Screener shows it.",
      ...notes,
      "Prowess leaves a cell blank when the item is nil, so a blank item in a year that has a balance sheet is shown as 0. Shareholders' funds and total assets follow CMIE's standardised format and can differ from the reported balance sheet by 1-3%.",
      "Cash from financing activity and the net change in cash are not in the export, so they are not shown.",
      "Equity Capital is shares outstanding (CMIE shareholding pattern, or CMIE's market-cap series from Oct 2019) times the paid-up value per share from the exchange's equity list, adjusted back through splits; Reserves is shareholders' funds less equity capital. The CMIE export has no separate equity-capital line.",
    ],
  };
}

const MASTER_FIELDS = [
  "Prowess company code", "Entity type", "Entity type code", "CIN code", "ROC registration number", "Incorporation year", "PAN",
  "Industry group", "Industry group code", "Industry type", "Main product/service group", "Main product/service group code",
  "NIC name", "NIC code", "Ownership group", "Ownership group code", "Age group", "Size decile", "AMFI Category",
  "ISIN code", "Previous ISIN code", "Listing flag",
  "NSE symbol", "NSE Basic Industry classification", "NSE Listing date of equity shares", "First trading date on NSE",
  "NSE suspended from date", "NSE suspended to date", "Date of delisting from NSE",
  "BSE scrip code", "BSE scrip id", "BSE group", "BSE Basic Industry classification", "BSE Listing date of equity shares",
  "First trading date on BSE", "BSE suspended from date", "BSE suspended to date", "Date of delisting from BSE",
];
const LABEL = { "CIN code": "CIN", "ISIN code": "ISIN", "Previous ISIN code": "Previous ISIN", "AMFI Category": "AMFI category",
  "NSE Basic Industry classification": "NSE basic industry", "BSE Basic Industry classification": "BSE basic industry",
  "NSE Listing date of equity shares": "NSE listing date", "BSE Listing date of equity shares": "BSE listing date",
  "Date of delisting from NSE": "NSE delisting date", "Date of delisting from BSE": "BSE delisting date" };

const shares = (n) => (n == null || !Number.isFinite(Number(n)) ? null : inr(Number(n), 0));
const isoDate = (d) => {
  if (!d) return null;
  const m = String(d).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : String(d);
};

/** Company master, shareholding, dividends and last-session shares traded from the same Prowess export. */
export function buildProwessExtras(raw) {
  const out = {};
  const c = raw.company || {}, m = c.master || {};
  const master = MASTER_FIELDS.map(k => ({ label: LABEL[k] || k, value: m[k] ?? null })).filter(r => r.value != null && r.value !== "");
  if (master.length) out.master = master;
  if (c.description) out.description = c.description;

  // CMIE "Summary" statements downloaded per company (Rs crore, values as printed): income & expenditure, balance sheet,
  // cash flow, expanded cash flow, peer cash-flow comparison. Passed through untouched; blank cells stay null.
  const sums = (raw.summaries || []).filter(x => x && Array.isArray(x.columns) && Array.isArray(x.rows) && x.rows.length);
  if (sums.length) out.summaries = sums.map(x => ({ kind: x.kind, title: x.title, basis: x.basis || null, columns: x.columns, rows: x.rows, self: x.kind === "peer_cashflow" ? (c.name || null) : null }));

  const H = (raw.holding || []).slice(0, 12).reverse();
  if (H.length) {
    const n = (h, k) => (h[k] == null ? null : Number(h[k]));
    const p2 = (v) => (v == null || !Number.isFinite(v) ? null : `${v.toFixed(2)}%`);
    out.holding = table(H.map(h => isoDate(h.as_of)), [
      ["Promoter shares", H.map(h => shares(h.promoter_shares))],
      ["Total shares", H.map(h => shares(h.total_shares))],
      ["Promoter holding %", H.map(h => p2(mul(div(n(h, "promoter_shares"), n(h, "total_shares")), 100)))],
      ["Promoter pledged shares", H.map(h => shares(h.promoter_pledged))],
      ["Pledged % of promoter shares", H.map(h => p2(mul(div(n(h, "promoter_pledged"), n(h, "promoter_shares")), 100)))],
      ["Total pledged shares", H.map(h => shares(h.total_pledged))],
    ]);
  }

  const byKey = new Map();
  for (const d of raw.dividends || []) {
    const k = `${d.ex_date}|${d.kind || ""}|${d.per_share_rs ?? ""}`;
    const e = byKey.get(k);
    if (e) { if (!e.exchanges.includes(d.exchange)) e.exchanges.push(d.exchange); e.announced ||= d.announced; e.record_date ||= d.record_date; }
    else byKey.set(k, { ...d, exchanges: [d.exchange] });
  }
  const D = [...byKey.values()].sort((a, b) => String(b.ex_date).localeCompare(String(a.ex_date)));
  if (D.length) {
    out.dividends = {
      columns: ["Ex-date", "Announcement date", "Record date", "Type", "Dividend rate %", "Rs per share", "Exchange"],
      rows: D.map(d => [isoDate(d.ex_date), isoDate(d.announced), isoDate(d.record_date), d.kind || null,
        d.rate_pct == null ? null : `${Number(d.rate_pct)}%`, d.per_share_rs == null ? null : inr(Number(d.per_share_rs), 2),
        d.exchanges.sort().reverse().join(" · ")]),
    };
  }

  const T = (raw.trade || []).filter(t => t.shares_traded != null || t.avg_shares_3m != null);
  if (T.length) out.trade = T.map(t => ({ exchange: t.exchange, date: t.trade_date, shares: t.shares_traded == null ? null : Number(t.shares_traded),
    avg3m: t.avg_shares_3m == null ? null : Number(t.avg_shares_3m), sessions: t.sessions_3m }));
  return Object.keys(out).length ? out : null;
}

/**
 * QFR rows for the GRIR page from CMIE Prowess quarterly results (newest `n` quarters, oldest first), in Rs crore:
 * { period: "Q2 FY27", period_end, sales, ebitda (operating profit before other income), ebitda_margin_pct, pat, pat_margin_pct }.
 * The CMIE export is STANDALONE, so callers mark these rows "SA". Quarters without a profit line are skipped.
 */
export function qfrFromProwess(raw, n = 8) {
  if (!raw) return [];
  const q3 = (raw.quarterly || []).filter(q => q.months === 3 && (q.data.pbt != null || Q_NP(q) != null))
    .sort((x, y) => y.period_end.localeCompare(x.period_end)).slice(0, n).reverse();
  const fyq = (iso) => { const y = +iso.slice(0, 4), m = +iso.slice(5, 7); const fy = m <= 3 ? y : y + 1; const q = m <= 3 ? 4 : m <= 6 ? 1 : m <= 9 ? 2 : 3; return `Q${q} FY${String(fy).slice(2)}`; };
  const r2 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 100) / 100);
  return q3.map(q => {
    const b = quarterBuild([q], false);
    return { period: fyq(q.period_end), period_end: q.period_end, sales: r2(b.sales), ebitda: r2(b.op),
      ebitda_margin_pct: b.sales ? r2((b.op / b.sales) * 100) : null, pat: r2(b.np), pat_margin_pct: b.sales ? r2((b.np / b.sales) * 100) : null };
  });
}

/**
 * P&L lines (Rs crore) summed over the `months` (3 / 6 / 12) of quarterly results ending at `end`, or null when any quarter
 * is missing. Same builder as the Financials tables: { sales, op, oi, oiPure, exc, intr, dep, pbt, tax, np }.
 */
export function buildOverQuarters(raw, end, months) {
  if (!raw || !end) return null;
  const k = Math.round(months / 3);
  const byEnd = new Map((raw.quarterly || []).filter(q => q.months === 3).map(q => [q.period_end, q]));
  const qs = [];
  for (let j = 0; j < k; j++) { const q = byEnd.get(monthsBack(end, 3 * j)); if (!q) return null; qs.push(q); }
  const annual = (raw.annual || []).filter(a => a.months > 0);
  return quarterBuild(qs, isFinancial(annual));
}
