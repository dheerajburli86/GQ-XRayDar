import test from "node:test";
import assert from "node:assert/strict";
import { yahooSymbols } from "../engine/reference/yahooSymbol.js";
import { readSpark, createYahooQuotes } from "../server/lib/yahooQuotes.mjs";
import { createLive } from "../server/lib/live.mjs";
import { pickQuote, quoteMoment } from "../engine/liveQuote.js";
const Y = (symbol, country, universe = "global") => yahooSymbols({ symbol, country, universe });
test("Yahoo's spelling of a listing", () => {
  assert.deepEqual(Y("BRK.B", "United States", "us_stocks"), ["BRK-B"]); assert.deepEqual(Y("GLD", "United States", "commodities"), ["GLD"]);
  assert.deepEqual(Y("700", "Hong Kong"), ["0700.HK"]); assert.deepEqual(Y("0992.HK", "Hong_kong"), ["0992.HK"]); assert.deepEqual(Y("601398", "China"), ["601398.SS"]); assert.deepEqual(Y("000001", "China"), ["000001.SZ"]);
  assert.deepEqual(Y("NOVO_B", "Denmark"), ["NOVO-B.CO"]); assert.deepEqual(Y("GMEXICO/B", "Mexico"), ["GMEXICOB.MX"]); assert.deepEqual(Y("005930", "South Korea"), ["005930.KS", "005930.KQ"]);
  assert.deepEqual(Y("TCS", "India", "india_stocks"), []); assert.deepEqual(Y("^GSPC", "United States", "us_indices"), []); assert.deepEqual(Y("X", "Atlantis"), []);
});
const NOW = Date.UTC(2026, 11, 30, 16, 0), S = NOW / 1000 - 5400, E = S + 23400, meta = (symbol, price, prev, currency = "USD", more = {}) => ({ symbol, response: [{ meta: { symbol, currency, regularMarketPrice: price, chartPreviousClose: prev, regularMarketTime: NOW / 1000 - 900, exchangeTimezoneName: "America/New_York", currentTradingPeriod: { regular: { start: S, end: E } }, ...more } }] });
test("open only when a trade of this session has come", () => {
  const m = meta("A", 10, 9).response[0].meta; assert.equal(readSpark(m, NOW).open, true); assert.equal(readSpark({ ...m, regularMarketTime: S - 60000 }, NOW).open, false); assert.equal(readSpark(m, (E + 3600) * 1000).open, false); assert.equal(readSpark({}, NOW), null);
});
test("held shares are asked for, wrong ones refused, live feed first, alerts untouched", async () => {
  const id = (n) => `00000000-0000-4000-8000-00000000000${n}`, urls = [];
  const pool = { query: async (sql) => (/tas_user_doc/.test(sql) ? { rows: [1, 2, 3, 4, 5].map((n) => ({ id: id(n) })) } : /from instruments i left/.test(sql) ? { rows: [[1, "AAPL", "United States", "us_stocks", "USD", 340], [2, "SAP", "Germany", "global", "EUR", 193], [3, "BAP", "Australia", "global", "AUD", 1], [4, "TCS", "India", "india_stocks", "INR", 3000], [5, "015750", "South Korea", "global", "KRW", 5000]].map(([n, symbol, country, universe, currency, last]) => ({ id: id(n), symbol, country, universe, currency, last })) } : { rows: [] }) };
  const live = createLive({ pool, data: { facade: async () => ({ secs: [{ id: id(1), symbol: "AAPL", country: "United States" }] }) }, log() {}, now: () => NOW }); await live.loadMaps();
  const y = createYahooQuotes({ pool, live, log() {}, now: () => NOW, fetchImpl: async (u) => { urls.push(decodeURIComponent(u)); return { ok: true, json: async () => ({ spark: { result: [meta("AAPL", 343.4, 340), meta("SAP.DE", 195.8, 193.16, "EUR"), meta("BAP.AX", 180, 178, "AUD"), meta("015750.KQ", 5100, 5000, "KRW")].filter((r) => u.includes(encodeURIComponent(r.symbol))) } }) }; } });
  live.watchAsks(y.ask); await y.tick(); await y.tick();
  assert.match(urls[0], /AAPL,SAP\.DE,BAP\.AX,015750\.KS/); assert.match(urls[1], /symbols=015750\.KQ&/); assert.equal(urls.length, 2);
  const all = live.getQuotes([1, 2, 3, 4, 5].map(id)); assert.deepEqual(Object.keys(all.quotes), [id(1), id(2), id(5)]); assert.equal(all.quotes[id(2)].delayed, true); assert.ok(Math.abs(all.quotes[id(1)].changePct - 1) < 1e-9);
  assert.equal(all.markets.US.live, false); assert.equal(all.markets.US.delayed, true); assert.deepEqual(live.getQuotes([id(1)], { feedOnly: true }).quotes, {});
  assert.deepEqual(y.status().refused, ["BAP.AX"]); live.ingest(id(1), 344, 0.01, NOW - 1000); assert.equal(live.setDelayed(id(1), { price: 1, prevClose: 1, asOf: NOW - 900_000, open: true }), false); assert.equal(live.getQuotes([id(1)]).quotes[id(1)].price, 344);
});
test("a delayed price values a holding in market hours, and the official close does afterwards", () => {
  const q = { price: 102, prevClose: 99, asOf: NOW, delayed: true, open: true, tz: "America/New_York", source: "Yahoo Finance" }, day = (ms) => new Date(ms).toISOString().slice(0, 10), of = (x, bars) => pickQuote({ bars, currency: "USD", ...quoteMoment(x, "US", { US: { live: false } }, () => "America/New_York", day), today: "2026-12-30" });
  const a = of(q, [{ date: "2026-12-28", close: 98 }, { date: "2026-12-29", close: 100 }]); assert.deepEqual([a.price, a.prevClose, a.live, a.delayed], [102, 100, false, true]);
  const b = of({ ...q, open: false }, [{ date: "2026-12-29", close: 100 }, { date: "2026-12-30", close: 103 }]); assert.deepEqual([b.price, b.delayed], [103, undefined]);
  assert.equal(of({ ...q, open: false }, [{ date: "2026-12-29", close: 100 }]).price, 102);
});
