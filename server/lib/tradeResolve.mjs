// A trade or watchlist file's symbol / ISIN to an instrument: the ISIN decides first, then the symbol (NSE / BSE
// preferred for India, the US listing for US exchanges, largest listing first). Shared by the Portfolio page and the
// server's import receiver (/api/import/*, /v1/import/*), so a file resolves the same way in both.
import { secRankCmp } from "../../engine/turnover.js";
import { majorCurrency } from "../../engine/fx.js";
import { tradesInRupees } from "../../engine/homeCurrency.js";

// closeOf(id) (optional): the stored close, so a trade price picks the listing it was really traded on when one
// ticker exists on several exchanges (KRE: the US regional-bank ETF at ~$70 vs a Danish KRE at ~DKK 460, 15 Dec 2026).
export function tradeResolver(secs, { closeOf = null } = {}) {
  const byIsin = new Map(), bySym = new Map();
  for (const s of secs || []) {
    if (s.isin) byIsin.set(String(s.isin).toUpperCase(), s);
    const k = String(s.symbol || "").toUpperCase();
    if (!bySym.has(k)) bySym.set(k, []);
    bySym.get(k).push(s);
    const bare = k.replace(/\.(NS|BO)$/, "");
    if (bare !== k) { if (!bySym.has(bare)) bySym.set(bare, []); bySym.get(bare).push(s); }
  }
  return ({ symbol, isin, exchange, price, currency = null }) => {
    // a file that gives the currency: 2828 in HKD is not the 2828 of Tokyo, and Nutrien bought in New York in dollars is not its Toronto line in Canadian dollars
    const sameCcy = (x) => !currency || majorCurrency(tradesInRupees(x.universe) ? "INR" : x.currency || "USD").major === majorCurrency(currency).major;
    if (isin) { const s = byIsin.get(String(isin).toUpperCase()); if (s && sameCcy(s)) return `s:${s.id}`; }
    let hits = bySym.get(String(symbol || "").toUpperCase().replace(/-(EQ|BE|BZ|SM|ST)$/, "")) || [];
    if (exchange && /^(NSE|BSE)$/.test(exchange)) { const ind = hits.filter((x) => x.country === "India"); if (ind.length) hits = ind; }
    hits = hits.filter(sameCcy);
    // US exchanges name the US listing (EWC on NYSE is the US ETF, not a same-ticker listing elsewhere, 2026-12-03)
    if (exchange && /^(NYSE|NASDAQ|AMEX|ARCA|NYSEARCA|BATS|CBOE|US)$/.test(exchange)) { const us = hits.filter((x) => x.country === "United States"); if (us.length) hits = us; }
    // a trade is in a tradable stock or fund, never in a house / reference index row of the same ticker
    const tradable = hits.filter((x) => (x.assetClass || "Stock") !== "Index");
    if (tradable.length) hits = tradable;
    // one listing only, and its close is more than 5x away from the trade price: a different company with the same ticker
    // (not when the file names the exchange and the listing is on it: a share bought years ago can be 5x cheaper than today and is still that share)
    const named = exchange && hits.length === 1 && ((/^(NSE|BSE)$/.test(exchange) && hits[0].country === "India") || (/^(NYSE|NASDAQ|AMEX|ARCA|NYSEARCA|BATS|CBOE|US)$/.test(exchange) && hits[0].country === "United States"));
    if (closeOf && price > 0 && !named && hits.length === 1 && closeOf(hits[0].id) > 0 && Math.abs(Math.log(closeOf(hits[0].id) / price)) > Math.log(5)) return null;
    if (closeOf && price > 0 && hits.length > 1) {
      // listings whose last close is within 3x of the trade price; the closest one wins (prices move, currencies do not)
      const near = hits.map((x) => ({ x, c: closeOf(x.id) })).filter((o) => o.c > 0).map((o) => ({ ...o, d: Math.abs(Math.log(o.c / price)) })).filter((o) => o.d < Math.log(3)).sort((a, b) => a.d - b.d);
      if (near.length) return `s:${near[0].x.id}`;
      // every listing has a close and none is near the trade price: it is a different company (BAP = Credicorp at ~$280,
      // the only BAP held is Bapcor at AUD 0.84): report it as not found rather than book it on the wrong stock
      if (hits.every((x) => closeOf(x.id) > 0)) return null;
    }
    // no exchange and no price hint: the US listing first, then the largest
    if (!exchange) { const us = hits.filter((x) => x.country === "United States"); if (us.length && us.length < hits.length) hits = us; }
    return hits.length ? `s:${[...hits].sort(secRankCmp)[0].id}` : null;
  };
}

const sameTrade = (a, b) => a.date === b.date && a.type === b.type && a.ref === b.ref && Math.abs((+a.qty || 0) - (+b.qty || 0)) < 1e-6 && Math.abs((+a.price || 0) - (+b.price || 0)) <= Math.max(0.005, Math.abs(+b.price || 0) * 1e-4);
/** What is not in the portfolio yet. An order filled in parts gives several rows with the same date, stock, quantity and price: they are separate
 *  trades and all count (25 Dec 2026). The same trade seen in two files, or already booked, counts once: the most any one file shows, less what is held. */
export function splitNew(clean, existing) {
  const groups = [], fresh = [], dupes = [];
  for (const t of clean) {
    const { _i, _s, ...x } = t; let g = groups.find((y) => sameTrade(y.t, x));
    if (!g) groups.push(g = { t: x, bySource: new Map(), have: existing.filter((e) => sameTrade(e, x)).length, taken: 0 });
    g.bySource.set(_s || 0, (g.bySource.get(_s || 0) || 0) + 1);
    if (g.taken + g.have < Math.max(...g.bySource.values())) { g.taken++; fresh.push(x); } else dupes.push(x);
  }
  return { fresh, dupes };
}
