// Funds that raised or cut stakes in a company between its last two shareholding filings (only holders of 1% and more are named in a filing). Pure.
import { holderGroup } from "./holders.js";
/** rows: tas_holder_changes rows {instrument_id, symbol, cname, kind, pct, prev}. -> one row a company for the chosen group. */
export function fundMoves(rows, group) {
  const by = new Map();
  for (const r of rows || []) {
    if (holderGroup(r.kind) !== group) continue;
    const x = by.get(r.symbol) || { id: r.instrument_id, symbol: r.symbol, name: r.cname, up: 0, down: 0, added: 0, left: 0, net: 0 }, d = (r.pct ?? 0) - (r.prev ?? 0);
    if (r.prev == null) x.added++; else if (r.pct == null) x.left++; else if (d > 0) x.up++; else if (d < 0) x.down++;
    x.net += d; by.set(r.symbol, x);
  }
  return [...by.values()].map((x) => ({ ...x, net: Math.round(x.net * 100) / 100 })).sort((a, b) => Math.abs(b.net) - Math.abs(a.net));
}
