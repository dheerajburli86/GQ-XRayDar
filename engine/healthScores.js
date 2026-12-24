// Three published statement scores (tracker 1.2-08): Piotroski F-score (2000), Altman Z-score (1968) and Beneish M-score (1999), from annual
// statements in the FMP shape. Each test keeps its numbers, so the page can show why. A missing input leaves the test (and the score) empty:
// it is never counted as a pass or a fail. Banks and other lenders are not scored: none of the three was built for them.
const num = (v) => (v == null || v === "" || !Number.isFinite(+v) ? null : +v);
const nz = (v) => { const x = num(v); return x === 0 ? null : x; }; // the provider writes 0 for "not reported" on these lines
const r2 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 100) / 100);
const desc = (a) => [...(a || [])].filter((p) => p && p.date).sort((x, y) => (x.date < y.date ? 1 : -1));
const div = (a, b) => (a == null || b == null || b === 0 ? null : a / b);

import { sameCurrency } from "./statements.js";
export const HEALTH_SCORES_VERSION = 1;
const LENDER = /bank|financ|insur|capital market|nbfc|lending|mortgage/i;
export const isLender = (sec) => LENDER.test(`${sec?.sector || ""} ${sec?.industryGroup || ""} ${sec?.gicsSector || ""}`);

/** The two latest annual periods, joined by date (income, balance sheet, cash flow). null unless both are there and about a year apart. */
export function annualPair(f) {
  f = sameCurrency(f);
  if (!f) return null;
  const I = desc(f.income_statement), B = desc(f.balance_sheet), C = desc(f.cash_flow);
  const at = (i) => { const inc = I[i]; if (!inc) return null; const near = (rows) => rows.find((r) => Math.abs(Date.parse(r.date) - Date.parse(inc.date)) < 20 * 864e5) || null; return { date: inc.date, i: inc, b: near(B), c: near(C) }; };
  const cur = at(0), prev = at(1);
  if (!cur?.b || !prev?.b) return null;
  const gap = (Date.parse(cur.date) - Date.parse(prev.date)) / 864e5;
  return gap > 300 && gap < 430 ? { cur, prev } : null;
}

/** F-score: nine yes / no tests, one point each. score is null unless all nine could be answered. */
export function piotroski(f) {
  const p = annualPair(f);
  if (!p) return null;
  const { cur, prev } = p;
  const v = (x) => ({ ni: num(x.i.netIncome), rev: nz(x.i.revenue), gp: nz(x.i.grossProfit), sh: nz(x.i.weightedAverageShsOut), ta: nz(x.b.totalAssets), ltd: num(x.b.longTermDebt), ca: nz(x.b.totalCurrentAssets), cl: nz(x.b.totalCurrentLiabilities), cfo: nz(x.c?.operatingCashFlow) });
  const a = v(cur), b = v(prev);
  const roa = [div(a.ni, a.ta), div(b.ni, b.ta)], lev = [div(a.ltd, a.ta), div(b.ltd, b.ta)], cr = [div(a.ca, a.cl), div(b.ca, b.cl)], gm = [div(a.gp, a.rev), div(b.gp, b.rev)], at = [div(a.rev, a.ta), div(b.rev, b.ta)];
  const pc = (x) => (x == null ? "—" : `${(x * 100).toFixed(1)}%`), x2 = (x) => (x == null ? "—" : `${x.toFixed(2)}×`);
  const T = (key, label, need, ok, detail) => ({ key, label, pass: need.some((x) => x == null) ? null : !!ok, detail });
  const tests = [
    T("ni", "Made a net profit", [a.ni], a.ni > 0, `Return on assets ${pc(roa[0])}`),
    T("cfo", "Cash from operations is positive", [a.cfo], a.cfo > 0, `${pc(div(a.cfo, a.ta))} of assets`),
    T("droa", "Return on assets went up", roa, roa[0] > roa[1], `${pc(roa[1])} → ${pc(roa[0])}`),
    T("accrual", "Cash from operations is more than net profit", [a.cfo, a.ni], a.cfo > a.ni, `${pc(div(a.cfo, a.ta))} against ${pc(roa[0])} of assets`),
    T("lev", "Long-term borrowing went down (as a share of assets)", lev, lev[0] < lev[1] || (lev[0] === 0 && lev[1] === 0), `${pc(lev[1])} → ${pc(lev[0])}`),
    T("cr", "Current ratio went up", cr, cr[0] > cr[1], `${x2(cr[1])} → ${x2(cr[0])}`),
    T("shares", "No new shares (up to 0.5% for staff options is ignored)", [a.sh, b.sh], a.sh <= b.sh * 1.005, a.sh && b.sh ? `${((a.sh / b.sh - 1) * 100).toFixed(1)}% more shares` : "—"),
    T("gm", "Gross margin went up", gm, gm[0] > gm[1], `${pc(gm[1])} → ${pc(gm[0])}`),
    T("turn", "Sales per rupee / dollar of assets went up", at, at[0] > at[1], `${x2(at[1])} → ${x2(at[0])}`),
  ];
  const done = tests.filter((t) => t.pass != null), pts = done.filter((t) => t.pass).length;
  return { period: cur.date, previous: prev.date, score: done.length === 9 ? pts : null, points: pts, tested: done.length, tests, band: done.length < 9 ? null : pts >= 7 ? "Strong" : pts >= 4 ? "Middle" : "Weak" };
}

/** Z-score (public companies): 1.2 WC/TA + 1.4 RE/TA + 3.3 EBIT/TA + 0.6 market cap / total liabilities + 1.0 sales/TA. marketCap in the statements' currency. */
export function altmanZ(f, marketCap) {
  const p = desc(f?.income_statement)[0], b = desc(f?.balance_sheet)[0];
  if (!p || !b || !(marketCap > 0)) return null;
  const ta = nz(b.totalAssets), ca = nz(b.totalCurrentAssets), cl = nz(b.totalCurrentLiabilities), re = nz(b.retainedEarnings), ebit = num(p.ebit) ?? num(p.operatingIncome), tl = nz(b.totalLiabilities), rev = nz(p.revenue);
  const parts = [
    { key: "wc", label: "Working capital ÷ assets", w: 1.2, x: ca == null || cl == null ? null : div(ca - cl, ta) },
    { key: "re", label: "Retained earnings ÷ assets", w: 1.4, x: div(re, ta) },
    { key: "ebit", label: "Operating profit (EBIT) ÷ assets", w: 3.3, x: div(ebit, ta) },
    { key: "mve", label: "Market cap ÷ total liabilities", w: 0.6, x: div(marketCap, tl) },
    { key: "sales", label: "Sales ÷ assets", w: 1.0, x: div(rev, ta) },
  ];
  const ok = parts.every((q) => q.x != null), z = ok ? parts.reduce((s, q) => s + q.w * q.x, 0) : null;
  return { period: b.date, z: r2(z), parts: parts.map((q) => ({ ...q, x: q.x == null ? null : Math.round(q.x * 1000) / 1000 })), zone: z == null ? null : z > 2.99 ? "Safe zone" : z >= 1.81 ? "Grey zone" : "Distress zone", missing: parts.filter((q) => q.x == null).map((q) => q.label) };
}

/** M-score (eight ratios, latest year against the year before). Above -1.78 = the pattern Beneish found among companies that manipulated earnings. */
export function beneishM(f) {
  const p = annualPair(f);
  if (!p) return null;
  const v = (x) => ({ rec: nz(x.b.netReceivables), rev: nz(x.i.revenue), gp: nz(x.i.grossProfit), ca: nz(x.b.totalCurrentAssets), ppe: nz(x.b.propertyPlantEquipmentNet), ta: nz(x.b.totalAssets), dep: nz(x.i.depreciationAndAmortization) ?? nz(x.c?.depreciationAndAmortization),
    sga: nz(x.i.sellingGeneralAndAdministrativeExpenses), cl: nz(x.b.totalCurrentLiabilities), ltd: num(x.b.longTermDebt), ni: num(x.i.netIncome), cfo: nz(x.c?.operatingCashFlow) });
  const a = v(p.cur), b = v(p.prev);
  const q = (x) => (x.ta && x.ca != null && x.ppe != null ? 1 - (x.ca + x.ppe) / x.ta : null), dr = (x) => (x.dep != null && x.ppe != null ? x.dep / (x.dep + x.ppe) : null), lv = (x) => (x.cl != null && x.ltd != null ? div(x.cl + x.ltd, x.ta) : null);
  const sgai = div(div(a.sga, a.rev), div(b.sga, b.rev));
  const parts = [
    { key: "DSRI", label: "Receivables against sales", w: 0.92, x: div(div(a.rec, a.rev), div(b.rec, b.rev)) },
    { key: "GMI", label: "Gross margin fall", w: 0.528, x: div(div(b.gp, b.rev), div(a.gp, a.rev)) },
    { key: "AQI", label: "Other (soft) assets", w: 0.404, x: div(q(a), q(b)) },
    { key: "SGI", label: "Sales growth", w: 0.892, x: div(a.rev, b.rev) },
    { key: "DEPI", label: "Slower depreciation", w: 0.115, x: div(dr(b), dr(a)) },
    { key: "SGAI", label: "Selling and admin cost against sales", w: -0.172, x: sgai ?? 1, assumed: sgai == null },
    { key: "TATA", label: "Profit not backed by cash", w: 4.679, x: a.ni == null || a.cfo == null ? null : div(a.ni - a.cfo, a.ta) },
    { key: "LVGI", label: "Borrowing against assets", w: -0.327, x: div(lv(a), lv(b)) },
  ];
  const ok = parts.every((x) => x.x != null && Number.isFinite(x.x)), m = ok ? -4.84 + parts.reduce((s, x) => s + x.w * x.x, 0) : null;
  return { period: p.cur.date, previous: p.prev.date, m: r2(m), parts: parts.map((x) => ({ ...x, x: x.x == null ? null : Math.round(x.x * 1000) / 1000 })), flag: m == null ? null : m > -1.78, missing: parts.filter((x) => x.x == null).map((x) => x.label) };
}

/** The three numbers for a screen row. */
export function healthNumbers(f, { lender = false, marketCap = null } = {}) {
  f = sameCurrency(f);
  if (!f || lender) return { piotroski: null, altmanZ: null, beneishM: null };
  return { piotroski: piotroski(f)?.score ?? null, altmanZ: altmanZ(f, marketCap)?.z ?? null, beneishM: beneishM(f)?.m ?? null };
}
