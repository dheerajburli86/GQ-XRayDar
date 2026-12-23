// Bulk and block deals (NSE): totals per stock and per buyer, and matching a followed name. Pure helpers.
const norm = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9 ]+/g, " ").replace(/\b(PRIVATE|PVT|LIMITED|LTD|LLP|MR|MRS|MS)\b/g, " ").replace(/\s+/g, " ").trim();
/** Every word of the followed name must appear as a whole word in the client name. */
export const nameMatches = (client, followed) => { const w = norm(followed).split(" ").filter(Boolean), c = new Set(norm(client).split(" ")); return w.length > 0 && w.every((x) => c.has(x)); };
export const followedDeals = (deals, names) => deals.filter((d) => names.some((n) => nameMatches(d.client, n)));
/** One line per stock: money bought and sold. A name that bought and sold about the same quantity of a stock on one day (within 5%) is day trading and is left out when `net` is true. */
export function dealsByStock(all, { net = true } = {}) {
  // a large trade can be reported twice, as a bulk and as a block deal: the block row is kept
  const id = (d) => `${d.d}|${d.symbol}|${norm(d.client)}|${d.side}|${d.qty}`, block = new Set(all.filter((d) => d.kind === "block").map(id));
  const deals = all.filter((d) => d.kind !== "bulk" || !block.has(id(d)));
  let list = deals;
  if (net) {
    const q = new Map(), k = (d) => `${d.d}|${d.symbol}|${norm(d.client)}`;
    for (const d of deals) { const x = q.get(k(d)) || { BUY: 0, SELL: 0 }; x[d.side] = (x[d.side] || 0) + d.qty; q.set(k(d), x); }
    list = deals.filter((d) => { const x = q.get(k(d)), m = Math.max(x.BUY, x.SELL); return Math.abs(x.BUY - x.SELL) > 0.05 * m; });
  }
  const by = new Map();
  for (const d of list) {
    const r = by.get(d.symbol) || { symbol: d.symbol, name: d.name, instrument_id: d.instrument_id, buy: 0, sell: 0, buyers: new Set(), sellers: new Set(), last: "" };
    if (d.side === "BUY") { r.buy += d.value_cr; r.buyers.add(norm(d.client)); } else { r.sell += d.value_cr; r.sellers.add(norm(d.client)); }
    if (d.d > r.last) r.last = d.d; by.set(d.symbol, r);
  }
  return [...by.values()].map((r) => ({ ...r, net: r.buy - r.sell, buyers: r.buyers.size, sellers: r.sellers.size })).sort((a, b) => b.net - a.net);
}
