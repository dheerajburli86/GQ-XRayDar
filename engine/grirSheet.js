// The investor block under the GRIR page's QFR table: five small charts (Sales / EBITDA / PAT, EPS, ROE & ROCE, capex,
// margins) and three tables (company report, yearly ratios, half-yearly results), from the same CMIE Prowess statements and
// the same builder as the Financials page. Pure. A row or a point is left out when its inputs are not in the export; nothing
// is estimated. Prowess is STANDALONE, so the block says so.
import { buildFinancials, buildOverQuarters, monthsBack } from "./prowessFinancials.js";

export const GRIR_SHEET_VERSION = "1.0.0";

const pn = (s) => {
  if (s == null) return null;
  if (typeof s === "number") return Number.isFinite(s) ? s : null;
  const m = String(s).replace(/,/g, "").match(/-?\d+(\.\d+)?/);
  return m ? +m[0] : null;
};
const r2 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 100) / 100);
const fmtIn = (v, dp = 2) => {
  if (v == null || !Number.isFinite(v)) return "–";
  const neg = v < 0, [i, f] = Math.abs(v).toFixed(dp).split(".");
  const last3 = i.slice(-3), rest = i.slice(0, -3);
  const g = rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",")},${last3}` : last3;
  return `${neg ? "-" : ""}${g}${f ? `.${f}` : ""}`;
};
const pctS = (v) => (v == null || !Number.isFinite(v) ? "–" : `${v.toFixed(2)}%`);
const xS = (v) => (v == null || !Number.isFinite(v) ? "–" : v.toFixed(2));

/** Shares outstanding at a date: the CMIE shareholding count filed within 120 days before it, else the daily share series. */
export function sharesAt(raw, end) {
  const day = 86400000, t = (d) => Date.parse(d);
  let best = null;
  for (const h of raw?.holding || []) {
    const n = Number(h.total_shares), age = (t(end) - t(h.as_of)) / day;
    if (n > 0 && age >= 0 && age <= 120 && (!best || h.as_of > best.d)) best = { d: h.as_of, n };
  }
  if (best) return best.n;
  for (const ex of ["NSE", "BSE"]) {
    const rows = (raw?.shares || []).filter((r) => r.exchange === ex && r.from <= end).sort((a, b) => a.from.localeCompare(b.from));
    if (rows.length) return Number(rows[rows.length - 1].shares) || null;
  }
  return null;
}

const fyq = (iso) => { const y = +iso.slice(0, 4), m = +iso.slice(5, 7); return { fy: m <= 3 ? y : y + 1, half: m <= 3 ? 2 : 1 }; };

/**
 * raw = CMIE Prowess `stock_financials` JSON. ctx = { price, capLocal (rupees), ccy }.
 * Returns { charts, tables, notes } or null when there are no statements.
 */
export function investorSheet(raw, ctx = {}) {
  const f = buildFinancials(raw);
  if (!f || !f.tables) return null;
  const T = f.tables;
  const key = (c) => String(c).slice(0, 4);
  const isFY = (c) => /^FY\d\d/.test(String(c));
  const get = (tbl, label) => {
    const row = tbl?.rows?.find((r) => r.label === label);
    if (!row) return null;
    const m = new Map();
    tbl.columns.forEach((c, i) => { if (isFY(c)) m.set(key(c), pn(row.values[i])); });
    return m;
  };
  const fyCols = (T.pnl_annual?.columns || []).filter(isFY).map(key);
  const years = fyCols.slice(-5);
  const align = (m) => years.map((y) => (m && m.has(y) ? m.get(y) : null));

  const lender = !!f.lender;
  const sales = get(T.pnl_annual, lender ? "Revenue" : "Sales");
  const ebitda = get(T.pnl_annual, lender ? "Financing Profit" : "Operating Profit");
  const pat = get(T.pnl_annual, "Net Profit");
  const roe = get(T.growth, "Return on equity %"), roce = get(T.growth, "Return on capital employed %");
  const sf = get(T.balance_sheet, "Shareholders' funds"), borr = get(T.balance_sheet, "Borrowings"), ta = get(T.balance_sheet, "Total Assets");
  const recv = get(T.balance_sheet, "Receivables"), invt = get(T.balance_sheet, "Inventories");
  const capex = get(T.cash_flow, "Purchase of fixed assets"), divp = get(T.cash_flow, "Dividend paid");
  const taxPct = get(T.pnl_annual, "Tax %"), cur = get(T.growth, "Current ratio (CMIE current assets / current liabilities & provisions)");
  const intr = get(T.pnl_annual, "Interest");
  const endOf = new Map();
  for (const a of raw.annual || []) if (a.months === 12 && a.period_end.slice(5, 7) === "03") endOf.set(`FY${a.period_end.slice(2, 4)}`, a.period_end);
  const shares = new Map(years.map((y) => [y, endOf.has(y) ? sharesAt(raw, endOf.get(y)) : null]));

  const eps = years.map((y) => { const p = pat?.get(y), n = shares.get(y); return p != null && n ? r2((p * 1e7) / n) : null; });
  const margin = (num) => years.map((y) => { const a = num?.get(y), s = sales?.get(y); return a != null && s ? r2((a / s) * 100) : null; });
  const charts = {
    years,
    salesEbitdaPat: { title: "SALES, EBITDA AND PAT (RS. CR)", series: [
      { name: lender ? "Revenue" : "Sales", color: "#1f77b4", values: align(sales) },
      { name: lender ? "Financing profit" : "EBITDA", color: "#ff7f0e", values: align(ebitda) },
      { name: "PAT", color: "#7f7f7f", values: align(pat) }] },
    eps: { title: "EPS (IN RS.)", series: [{ name: "EPS", color: "#1f77b4", values: eps }] },
    roeRoce: { title: "ROE & ROCE", series: [{ name: "RoE", color: "#1f77b4", values: align(roe) }, { name: "RoCE", color: "#ff7f0e", values: align(roce) }], pct: true },
    capex: { title: "ANNUAL CAPEX (IN RS. CR)", series: [{ name: "Capex", color: "#1f77b4", values: align(capex).map((v) => (v == null ? null : Math.abs(v))) }] },
    margins: { title: "EBITDA AND PAT MARGIN", series: [{ name: "EBITDA margin", color: "#1f77b4", values: margin(ebitda) }, { name: "PAT margin", color: "#ff7f0e", values: margin(pat) }], pct: true },
  };
  for (const k of ["salesEbitdaPat", "eps", "roeRoce", "capex", "margins"]) if (!charts[k].series.some((s) => s.values.some((v) => v != null))) delete charts[k];

  // ---- yearly ratios: the last two years ----
  const two = years.slice(-2);
  const ratios = [];
  const empCost = (y) => {
    const e = endOf.get(y); if (!e) return null;
    const q = [0, 3, 6, 9].map((j) => (raw.quarterly || []).find((x) => x.months === 3 && x.period_end === monthsBack(e, j)));
    if (q.some((x) => !x || x.data.salaries_and_wages == null)) return null;
    const sal = q.reduce((s, x) => s + x.data.salaries_and_wages, 0) / 10, s = sales?.get(y);
    return s ? (sal / s) * 100 : null;
  };
  const rowOf = (label, fn, fmt) => { const v = two.map(fn); if (v.some((x) => x != null)) ratios.push([label, ...v.map(fmt)]); };
  rowOf("Employee Cost/Sales%", empCost, pctS);
  rowOf("Tax/PBT %", (y) => taxPct?.get(y) ?? null, (v) => (v == null ? "–" : `${v.toFixed(2)}%`));
  rowOf("Interest/Debt %", (y) => (intr?.get(y) != null && borr?.get(y) ? (intr.get(y) / borr.get(y)) * 100 : null), pctS);
  rowOf("Total Debt/Equity (X)", (y) => (borr?.get(y) != null && sf?.get(y) ? borr.get(y) / sf.get(y) : null), xS);
  rowOf("Asset Turnover (X)", (y) => (sales?.get(y) != null && ta?.get(y) ? sales.get(y) / ta.get(y) : null), xS);
  rowOf("Current Ratio (X)", (y) => cur?.get(y) ?? null, xS);
  rowOf("Debtor Days", (y) => (recv?.get(y) != null && sales?.get(y) ? (recv.get(y) / sales.get(y)) * 365 : null), (v) => (v == null ? "–" : String(Math.round(v))));
  rowOf("Inventory Days", (y) => (invt?.get(y) != null && sales?.get(y) ? (invt.get(y) / sales.get(y)) * 365 : null), (v) => (v == null ? "–" : String(Math.round(v))));
  rowOf("Dividend Payout (%)", (y) => (divp?.get(y) != null && pat?.get(y) > 0 ? (Math.abs(divp.get(y)) / pat.get(y)) * 100 : null), pctS);
  rowOf("No. of Shares (In Crs.)", (y) => (shares.get(y) ? shares.get(y) / 1e7 : null), (v) => (v == null ? "–" : v.toFixed(2)));

  // ---- half-yearly results: the two latest complete halves (September and March) ----
  const lastQ = (raw.quarterly || []).filter((q) => q.months === 3 && (q.data.pbt != null)).map((q) => q.period_end).sort().pop();
  const halves = [];
  if (lastQ) {
    let e = lastQ;
    for (let guard = 0; guard < 8 && halves.length < 2; guard++) {
      const m = +e.slice(5, 7);
      if (m === 3 || m === 9) { const b = buildOverQuarters(raw, e, 6); if (b && b.sales != null) halves.push({ end: e, b }); }
      e = monthsBack(e, 3);
    }
    halves.reverse();
  }
  const half = { head: [], rows: [] };
  if (halves.length) {
    half.head = ["Half Yearly Data, (In Rs. Cr)", ...halves.map((h) => { const { fy, half: n } = fyq(h.end); return `H${n}-FY${String(fy).slice(2)}`; })];
    const line = (label, fn, fmt = (v) => fmtIn(v, 2)) => { const v = halves.map((h) => fn(h.b)); if (v.some((x) => x != null)) half.rows.push([label, ...v.map(fmt)]); };
    line("Gross Sales", (b) => b.sales);
    line("Total Expenditure", (b) => (b.sales != null && b.op != null ? b.sales - b.op : null));
    line("EBITDA", (b) => b.op);
    line("EBITDA%", (b) => (b.sales && b.op != null ? (b.op / b.sales) * 100 : null), pctS);
    line("Other Income", (b) => b.oiPure);
    line("Operating Profit", (b) => (b.op != null && b.oiPure != null ? b.op + b.oiPure : null));
    line("Interest", (b) => b.intr);
    line("Exceptional Items", (b) => b.exc);
    line("PBDT", (b) => (b.pbt != null && b.dep != null ? b.pbt + b.dep : null));
    line("Depreciation", (b) => b.dep);
    line("PBT", (b) => b.pbt);
    line("Tax", (b) => b.tax);
    line("Profit After Tax", (b) => b.np);
    line("Profit After Tax%", (b) => (b.sales && b.np != null ? (b.np / b.sales) * 100 : null), pctS);
  }

  // ---- company report ----
  const m = raw.company?.master || {};
  const report = [];
  const listYear = (() => { const d = m["NSE Listing date of equity shares"] || m["BSE Listing date of equity shares"]; const y = d && String(d).match(/(\d\d)$/); return y ? (+y[1] > 50 ? `19${y[1]}` : `20${y[1]}`) : null; })();
  if (m["Incorporation year"]) report.push(["Incorporation/Listing", `${m["Incorporation year"]}${listYear ? ` / ${listYear}` : ""}`]);
  const ind = m["NSE Basic Industry classification"] || m["BSE Basic Industry classification"] || m["Industry group"];
  if (ind) report.push(["Industry", ind]);
  if (ctx.price > 0) report.push(["CMP", `Rs. ${fmtIn(ctx.price, 2)}`]);
  const capCr = ctx.capLocal > 0 ? ctx.capLocal / 1e7 : null;
  if (capCr) report.push(["Market Cap.", `Rs. ${fmtIn(capCr, 2)} Cr`]);
  // TTM = the last four quarterly results; P/B on the latest shareholders' funds
  const qEnd = lastQ, ttm = qEnd ? buildOverQuarters(raw, qEnd, 12) : null;
  if (capCr && ttm?.np > 0) report.push(["P/E (X)", xS(capCr / ttm.np)]);
  const sfLast = years.length ? sf?.get(years[years.length - 1]) : null;
  if (capCr && sfLast > 0) report.push(["P/B (X)", xS(capCr / sfLast)]);
  if (capCr && ttm?.sales > 0) report.push(["P/S (X)", xS(capCr / ttm.sales)]);
  const H = (raw.holding || []).slice().sort((a, b) => String(b.as_of).localeCompare(String(a.as_of)))[0];
  if (H && Number(H.total_shares) > 0 && H.promoter_shares != null) report.push(["Promoters Holding", pctS((Number(H.promoter_shares) / Number(H.total_shares)) * 100)]);
  const ex = [m["NSE Listing date of equity shares"] ? "NSE" : null, m["BSE Listing date of equity shares"] ? "BSE" : null].filter(Boolean);
  if (ex.length) report.push(["Exchanges Listed", ex.join(", ")]);

  const tables = {
    report: report.length ? { head: ["GQ Investech Report", ""], rows: report } : null,
    ratios: ratios.length ? { head: ["Particulars", ...two.map((y) => `FY 20${y.slice(2)}`)], rows: ratios } : null,
    half: half.rows.length ? half : null,
  };
  if (Object.keys(charts).length <= 1 && !Object.values(tables).some(Boolean)) return null;
  return { charts, tables, standalone: true, notes: [
    "CMIE Prowess standalone figures, Rs crore. EPS = PAT ÷ shares outstanding (not diluted). P/E, P/B, P/S use today's market cap with the last four quarters' profit / sales and the latest year's shareholders' funds.",
    "Asset turnover, debtor days and inventory days use year-end balances and sales. A row is left out when the export does not carry its inputs.",
  ] };
}
