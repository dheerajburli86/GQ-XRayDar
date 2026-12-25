// Discounted cash flow with the reader's own inputs (tracker 1.4-03). Ten years of free cash flow in two growth stages, then a steady rate for
// ever. It answers "what is the company worth IF these numbers come true": the inputs are the reader's, not a forecast of ours.
export const DCF_VERSION = 2;
const ok = (v) => typeof v === "number" && Number.isFinite(v);

/** i = {fcf, g1, g2, terminal, discount (fractions), netDebt, shares}. Growth runs at g1 for years 1-5 and moves evenly to g2 by year 10. */
export function dcf(i) {
  const { fcf, g1, g2, terminal, discount, netDebt = 0, shares = null } = i;
  if (![fcf, g1, g2, terminal, discount].every(ok)) return { error: "Fill in every box with a number." };
  if (!(fcf > 0)) return { error: "Free cash flow is not positive, so this method gives no value. Type a normal year's free cash flow to see one." };
  if (!(discount > terminal)) return { error: "The discount rate must be higher than the long-run growth rate." };
  const years = []; let c = fcf, pv = 0;
  for (let y = 1; y <= 10; y++) {
    const g = y <= 5 ? g1 : g1 + ((g2 - g1) * (y - 5)) / 5;
    c *= 1 + g; const d = c / (1 + discount) ** y; pv += d;
    years.push({ year: y, growth: g, fcf: c, pv: d });
  }
  const tv = (c * (1 + terminal)) / (discount - terminal), tvPv = tv / (1 + discount) ** 10, ev = pv + tvPv, equity = ev - (netDebt || 0);
  return { years, pvYears: pv, pvTerminal: tvPv, terminalShare: ev ? tvPv / ev : null, ev, equity, perShare: shares > 0 ? equity / shares : null };
}
/** Value per share for a small grid of discount and long-run growth rates around the chosen ones. */
export function dcfGrid(i, step = 0.01) {
  const ds = [-2, -1, 0, 1, 2].map((k) => i.discount + k * step), ts = [-2, -1, 0, 1, 2].map((k) => i.terminal + (k * step) / 2);
  return { discounts: ds, terminals: ts, values: ts.map((terminal) => ds.map((discount) => { const r = dcf({ ...i, discount, terminal }); return r.error ? null : r.perShare ?? r.equity; })) };
}
const med = (a) => { const v = a.filter(ok).sort((x, y) => x - y); return v.length ? v[Math.floor((v.length - 1) / 2)] : null; };
/** Starting values from the statements (engine/fundCharts.js shape): latest free cash flow, past sales growth held between 0 and 20%. */
export function dcfDefaults(fs, { india = false } = {}) {
  const a = fs?.annual?.m; if (!a) return null;
  const last = (x) => { for (let k = (x || []).length - 1; k >= 0; k--) if (ok(x[k])) return x[k]; return null; };
  const rev = (a.revenue || []).filter(ok), n = Math.min(5, rev.length - 1), cg = n > 0 && rev[rev.length - 1 - n] > 0 && rev.at(-1) > 0 ? (rev.at(-1) / rev[rev.length - 1 - n]) ** (1 / n) - 1 : null;
  const g1 = Math.round(Math.min(0.2, Math.max(0, cg ?? 0.08)) * 200) / 200;
  return { fcf: last(a.fcf), fcfMedian: med((a.fcf || []).slice(-3)), revenueCagr: cg, years: n, g1, g2: Math.min(g1, 0.08), terminal: india ? 0.05 : 0.025, discount: india ? 0.12 : 0.09, debt: last(a.debt), cash: last(a.cash) };
}

/**
 * Low, middle and high value from three sets of the reader's OWN numbers. middle = the DCF boxes; low and high change only what the reader says:
 * d = { growth, discount } as fractions, taken off / added to the growth of both stages and the return wanted. Not a forecast and not a target.
 */
export function dcfRange(i, d = {}) {
  const lo = { growth: -0.04, discount: 0.01, ...(d.low || {}) }, hi = { growth: 0.04, discount: -0.01, ...(d.high || {}) };
  const at = (x) => { const inp = { ...i, g1: i.g1 + x.growth, g2: i.g2 + x.growth, discount: i.discount + x.discount }; return { inputs: inp, ...dcf(inp) }; };
  const cases = { low: at(lo), mid: at({ growth: 0, discount: 0 }), high: at(hi) };
  return { cases, change: { low: lo, high: hi } };
}
/** Where a price stands against the three values, in plain words. */
export function placeInRange(price, { cases }) {
  const v = ["low", "mid", "high"].map((k) => cases[k].perShare); if (!(price > 0) || v.some((x) => !ok(x))) return null;
  const s = [...v].sort((a, b) => a - b);
  return price < s[0] ? "below all three values" : price > s[2] ? "above all three values" : price < s[1] ? "between the low and the middle value" : "between the middle and the high value";
}
