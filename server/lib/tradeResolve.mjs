// A trade or watchlist file's symbol / ISIN to an instrument: the ISIN decides first, then the symbol (NSE / BSE
// preferred for India, the US listing for US exchanges, largest listing first). Shared by the Portfolio page and the
// server's import receiver (/api/import/*, /v1/import/*), so a file resolves the same way in both.
import { secRankCmp } from "../../engine/turnover.js";

export function tradeResolver(secs) {
  const byIsin = new Map(), bySym = new Map();
  for (const s of secs || []) {
    if (s.isin) byIsin.set(String(s.isin).toUpperCase(), s);
    const k = String(s.symbol || "").toUpperCase();
    if (!bySym.has(k)) bySym.set(k, []);
    bySym.get(k).push(s);
    const bare = k.replace(/\.(NS|BO)$/, "");
    if (bare !== k) { if (!bySym.has(bare)) bySym.set(bare, []); bySym.get(bare).push(s); }
  }
  return ({ symbol, isin, exchange }) => {
    if (isin) { const s = byIsin.get(String(isin).toUpperCase()); if (s) return `s:${s.id}`; }
    let hits = bySym.get(String(symbol || "").toUpperCase().replace(/-(EQ|BE|BZ|SM|ST)$/, "")) || [];
    if (exchange && /^(NSE|BSE)$/.test(exchange)) { const ind = hits.filter((x) => x.country === "India"); if (ind.length) hits = ind; }
    // US exchanges name the US listing (EWC on NYSE is the US ETF, not a same-ticker listing elsewhere, 2026-12-03)
    if (exchange && /^(NYSE|NASDAQ|AMEX|ARCA|NYSEARCA|BATS|CBOE|US)$/.test(exchange)) { const us = hits.filter((x) => x.country === "United States"); if (us.length) hits = us; }
    // a trade is in a tradable stock or fund, never in a house / reference index row of the same ticker
    const tradable = hits.filter((x) => (x.assetClass || "Stock") !== "Index");
    if (tradable.length) hits = tradable;
    return hits.length ? `s:${[...hits].sort(secRankCmp)[0].id}` : null;
  };
}
