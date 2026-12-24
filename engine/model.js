// Three calculators that run only on the numbers the person types: sum of the parts, IRR, and a linked three-statement model. Arithmetic, not a forecast. Pure.
export const MODEL_VERSION = 1;
/** parts: [{name, metric, multiple}] (₹ crore and x); net debt and shares in crore -> value of the business, of equity and per share. */
export function sumOfParts(parts, { netDebt = 0, shares = null, price = null } = {}) {
  const rows = parts.filter((p) => Number.isFinite(p.metric) && Number.isFinite(p.multiple)).map((p) => ({ ...p, value: p.metric * p.multiple }));
  const ev = rows.reduce((s, r) => s + r.value, 0), equity = ev - (netDebt || 0), perShare = shares > 0 ? equity / shares : null;
  return { rows: rows.map((r) => ({ ...r, share: ev ? r.value / ev : null })), ev, equity, perShare, vsPrice: perShare != null && price > 0 ? perShare / price - 1 : null };
}
/** Yearly cash flows, first one today (usually negative) -> the yearly rate that makes them worth zero, or null. */
export function irr(flows) {
  if (flows.length < 2 || !flows.some((x) => x < 0) || !flows.some((x) => x > 0)) return null;
  const npv = (r) => flows.reduce((s, x, i) => s + x / (1 + r) ** i, 0);
  let lo = -0.99, hi = 10; if (npv(lo) * npv(hi) > 0) return null;
  for (let i = 0; i < 200; i++) { const m = (lo + hi) / 2; if (npv(lo) * npv(m) <= 0) hi = m; else lo = m; }
  return (lo + hi) / 2;
}
/**
 * base: {sales, cash, debt, assets (fixed), wc (working capital), equity}. a: growth, margin (EBITDA), dep (% of opening fixed assets), rate (on debt), tax,
 * capex (% of sales), wcPct (% of sales), payout, repay (amount a year). Percentages as fractions. Cash is what is left, so the sheet always balances.
 */
export function threeStatement(base, a, years = 5) {
  let { sales, cash, debt, assets, wc, equity } = base;
  const out = [];
  // whatever the typed opening sheet does not explain is held as "other", so the model balances from the first year
  const other = cash + assets + wc - debt - equity;
  for (let y = 1; y <= years; y++) {
    sales *= 1 + a.growth;
    const ebitda = sales * a.margin, dep = assets * a.dep, interest = debt * a.rate, pbt = ebitda - dep - interest, tax = Math.max(0, pbt) * a.tax, profit = pbt - tax, dividend = Math.max(0, profit) * a.payout;
    const capex = sales * a.capex, newWc = sales * a.wcPct, dWc = newWc - wc, repay = Math.min(debt, Math.max(0, a.repay || 0));
    const cfo = profit + dep - dWc, cfi = -capex, cff = -repay - dividend;
    cash += cfo + cfi + cff; debt -= repay; assets += capex - dep; wc = newWc; equity += profit - dividend;
    out.push({ year: y, sales, ebitda, dep, interest, pbt, tax, profit, cfo, cfi, cff, cash, assets, wc, debt, equity, check: cash + assets + wc - debt - equity - other });
  }
  return out;
}
