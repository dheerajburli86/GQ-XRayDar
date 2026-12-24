// Why each trade was made, and how the price moved afterwards (tracker 4.7-04). priceOf(ref) = today's price in the stock's own currency, already on the
// same share basis as the trade (splitOf turns old prices into today's). A buy did well when the price rose since; a sale when it fell since. Pure.
export const REASONS = ["Good business", "Good result", "Low price for its profit", "Trend / breakout", "Sector view", "News or event", "Target reached", "Stop hit", "Business got worse", "Needed the money", "Balancing weights", "Other"];
export function journalRows(txs, { priceOf = () => null, splitOf = () => 1 } = {}) {
  return (txs || []).filter((t) => (t.type === "buy" || t.type === "sell") && t.price > 0).map((t) => { const now = priceOf(t.ref), was = t.price / (splitOf(t.ref, t.date) || 1), move = now > 0 && was > 0 ? now / was - 1 : null; return { id: t.id, date: t.date, type: t.type, ref: t.ref, qty: t.qty, price: t.price, tag: t.tag || "", note: t.note || "", move, helped: move == null ? null : t.type === "buy" ? move : -move }; }).sort((a, b) => (a.date < b.date ? 1 : -1));
}
export function byReason(rows) {
  const m = new Map(); for (const r of rows) { const k = `${r.type}|${r.tag || "No reason given"}`; if (!m.has(k)) m.set(k, []); m.get(k).push(r); }
  return [...m].map(([k, l]) => { const [type, tag] = k.split("|"), x = l.map((r) => r.move).filter((v) => v != null).sort((a, b) => a - b), n = x.length; return { key: k, type, tag, trades: l.length, middle: n ? (n % 2 ? x[(n - 1) / 2] : (x[n / 2 - 1] + x[n / 2]) / 2) : null, right: n ? l.filter((r) => r.helped > 0).length / n : null }; }).sort((a, b) => b.trades - a.trades);
}
/** Product of the split ratios after `date` for a holding (today's shares per share then). */
export const splitFactor = (txs) => (ref, date) => (txs || []).filter((t) => t.type === "split" && t.ref === ref && t.date > date && t.ratio > 0).reduce((a, t) => a * t.ratio, 1);
