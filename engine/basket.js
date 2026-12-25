// A basket or model portfolio the user makes: how many shares an amount buys at the last closes, and what to change to bring holdings back to the
// basket's weights. Arithmetic on the user's own weights; it never suggests a stock or a weight. Whole shares only.
export const BASKET_VERSION = 1;
const pos = (v) => typeof v === "number" && Number.isFinite(v) && v > 0;
/** members: [{ id, weight, price }] (price in the basket's currency). Weights are scaled to 100%. */
export function basketPlan(members, amount) {
  const use = members.filter((m) => pos(m.price) && pos(m.weight)), left = members.filter((m) => !use.includes(m)), sum = use.reduce((a, m) => a + m.weight, 0);
  if (!use.length || !pos(amount)) return { rows: [], left, spent: 0, cash: pos(amount) ? amount : 0 };
  const rows = use.map((m) => { const w = m.weight / sum, target = amount * w, shares = Math.floor(target / m.price + 1e-9); return { id: m.id, weight: w, price: m.price, target, shares, value: shares * m.price }; });
  let cash = amount - rows.reduce((a, r) => a + r.value, 0);
  // what is left buys one more share where the basket is furthest below its target, while it can
  for (;;) { const r = rows.filter((x) => x.price <= cash + 1e-9 && x.target > x.value + 1e-9).sort((a, b) => (b.target - b.value) / b.target - (a.target - a.value) / a.target)[0]; if (!r) break; r.shares++; r.value += r.price; cash -= r.price; }
  const spent = amount - cash;
  for (const r of rows) r.actual = spent ? r.value / spent : 0;
  return { rows, left, spent, cash };
}
/** held: Map id -> shares now. Shares to add (+) or take off (-) so that the same money sits at the basket's weights. extra = new money added. */
export function basketDrift(members, held, extra = 0) {
  const now = members.reduce((a, m) => a + (pos(m.price) ? (held.get(m.id) || 0) * m.price : 0), 0), plan = basketPlan(members, now + (extra || 0));
  return { now, ...plan, rows: plan.rows.map((r) => { const h = held.get(r.id) || 0, v = h * r.price; return { ...r, held: h, heldWeight: now ? v / now : 0, change: r.shares - h }; }) };
}
