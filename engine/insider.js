// Insider trades (SEBI insider-trading disclosures) and large-shareholder disclosures (SAST Reg 29) as filed with NSE. Facts only. Pure.
export const INSIDER_VERSION = 2;
const MARKET = /^(market (purchase|sale)|(block|bulk) deal)$/i;
export const isBuy = (r) => /buy|purchase|acqui/i.test(r.side || "") || /purchase/i.test(r.mode || "");
export const isSell = (r) => /sell|sale|dispos/i.test(r.side || "") || /sale/i.test(r.mode || "");
/** Bought or sold with money on the exchange. Gifts, transfers inside a family, share options and pledges say little about a view. */
/** A few filings say "Buy" and "Market Sale" for the same trade; which it was cannot be known, so they are shown but never counted. */
export const unclear = (r) => isBuy(r) && isSell(r);
export const onMarket = (r) => MARKET.test(String(r.mode || "").trim()) && !unclear(r) && !/pledge|revok|invok/i.test(r.side || "");
const cr = (v) => (v >= 1e7 ? `₹${(v / 1e7).toFixed(v >= 1e8 ? 0 : 1)} Cr` : `₹${(v / 1e5).toFixed(1)} lakh`);
export const who = (r) => (/promoter/i.test(r.cat || "") ? "A promoter" : /director/i.test(r.cat || "") ? "A director" : /kmp|key manag/i.test(r.cat || "") ? "A top manager" : /employee|designated/i.test(r.cat || "") ? "An employee" : /immediate|relative/i.test(r.cat || "") ? "A relative of an insider" : "An insider");
export function insiderText(r) {
  const verb = unclear(r) ? "filed a trade of" : isBuy(r) ? "bought" : isSell(r) ? "sold" : "changed";
  return `${who(r)} ${verb} ${Math.round(r.qty || 0).toLocaleString("en-IN")} shares${r.value > 0 ? ` worth ${cr(r.value)}` : ""}${onMarket(r) ? " on the market" : r.mode && r.mode !== "-" ? ` (${String(r.mode).toLowerCase()})` : ""}`;
}
/** One line per company: money bought minus sold on the market, biggest first. */
export function insiderNet(rows) {
  const by = new Map();
  for (const r of rows || []) {
    if (!onMarket(r) || !(r.value > 0)) continue;
    const x = by.get(r.symbol) || { symbol: r.symbol, name: r.name, instrument_id: r.instrument_id, bought: 0, sold: 0, n: 0, last: "" };
    if (isBuy(r)) x.bought += r.value; else if (isSell(r)) x.sold += r.value; else continue;
    x.n++; const d = String(r.at || "").slice(0, 10); if (d > x.last) x.last = d;
    by.set(r.symbol, x);
  }
  return [...by.values()].map((x) => ({ ...x, net: x.bought - x.sold })).sort((a, b) => Math.abs(b.net) - Math.abs(a.net));
}
