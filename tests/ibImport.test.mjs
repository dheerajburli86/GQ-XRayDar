// The complete Interactive Brokers trade file: options, shares of other countries, conversions, month-first dates. All rows here are made up.
import test from "node:test";
import assert from "node:assert/strict";
import { parseTradesCsv, cleanTxs, runLedger, holdings, valueHistory } from "../engine/portfolio.js";
import { parseOff, optionRef, parseOcc, offSeries, offQuote } from "../engine/offRef.js";
import { tradeResolver } from "../server/lib/tradeResolve.mjs";
import { importPortfolio } from "../server/lib/importer.mjs";
const secs = [
  { id: "a", symbol: "AAA", name: "Aaa", isin: "US0000000001", universe: "us_stocks", country: "United States", currency: "USD", assetClass: "Stock" },
  { id: "bb", symbol: "BRK.B", name: "Berkshire", universe: "us_stocks", country: "United States", currency: "USD", assetClass: "Stock" },
  { id: "new", symbol: "NEWT", name: "New ticker ETF", universe: "us_etfs", country: "United States", currency: "USD", assetClass: "ETF" },
  { id: "jp", symbol: "2828", name: "A Tokyo company", universe: "global", country: "Japan", currency: "JPY", assetClass: "Stock" },
  { id: "ca", symbol: "CCC", name: "Canada line", isin: "CA0000000003", universe: "global", country: "Canada", currency: "CAD", assetClass: "Stock" },
];
const HEAD = "HEADER,CurrencyPrimary,AssetClass,Symbol,Description,ISIN,ListingExchange,UnderlyingSymbol,Multiplier,Strike,Expiry,Put/Call,TradeDate,Exchange,Buy/Sell,Quantity,Price,Commission,Tax,Code,LevelOfDetail";
const row = (o) => ["DATA", o.c || "USD", o.k || "STK", o.s, o.n || "", o.i || "", o.l || "NYSE", o.u || "", o.m || 1, o.x || "", o.e || "", o.p || "", o.d, "DARK", o.q > 0 ? "BUY" : "SELL", o.q, o.r, o.f ?? -1, o.t || 0, o.z || (o.q > 0 ? "O;P" : "C;P"), "EXECUTION"].join(",");
const opt = { k: "OPT", s: "USO   270115C00115000", u: "USO", m: 100, x: 115, e: "1/15/2027", p: "C", l: "CBOE" };
const FILE = [HEAD,
  row({ s: "AAA", i: "US0000000001", d: "3/4/2025", q: 10, r: 100 }), row({ s: "AAA", i: "US0000000001", d: "3/25/2025", q: -4, r: 120 }),
  row({ ...opt, d: "6/2/2026", q: 2, r: 5.5, f: -1.4 }), row({ ...opt, d: "7/6/2026", q: -2, r: 7, f: -1.6 }),
  row({ s: "2828", n: "HANG SENG ETF-HKD", i: "HK2828013055", l: "SEHK", c: "HKD", d: "3/5/2025", q: 200, r: 80, f: -18, t: -2 }), row({ s: "2828", n: "HANG SENG ETF", i: "HK2828013055", l: "SEHK", c: "HKD", d: "3/3/2026", q: -200, r: 90, f: -18, t: -2 }),
  row({ s: "OLDT", i: "US0000000009", d: "3/18/2025", q: 5, r: 20 }), row({ s: "NEWT", i: "US0000000009", d: "3/3/2026", q: -5, r: 30 }),
  row({ s: "BRK B", i: "US0846707026", d: "12/22/2026", q: 1, r: 500 }), row({ s: "CCC", i: "CA0000000003", d: "3/18/2026", q: 1, r: 78 }),
  row({ s: "AAA", i: "US0000000001", d: "3/26/2025", q: -6, r: 121 }),
  row({ s: "AAA", i: "US0000000001", d: "11/20/2026", q: -3, r: 90, z: "O;P" }), row({ s: "AAA", i: "US0000000001", d: "11/24/2026", q: 3, r: 80, z: "C;P" }),
  row({ s: "NEWT", i: "US0000000009", d: "12/1/2026", q: -7, r: 33, z: "O;P" }),
  row({ k: "CASH", s: "USD.HKD", d: "2/27/2025", q: -1000, r: 7.8, f: -2, l: "" })].join("\n");
const r = parseTradesCsv(FILE, tradeResolver(secs), { dayFirst: true });
const get = (ref, type) => r.txs.filter((t) => t.ref === ref && t.type === type);
const HK = "o:HKD|STK|2828|HK2828013055", O = optionRef({ ccy: "USD", under: "USO", expiry: "2027-01-15", right: "C", strike: 115 });
test("month-first dates are seen from the file itself, whatever the tick box says", () => {
  assert.equal(get("s:a", "buy")[0].date, "2025-03-04"); assert.equal(get(HK, "buy")[0].date, "2025-03-05");
  assert.equal(parseTradesCsv("date,type,symbol,qty,price\n25/03/2025,buy,AAA,1,10\n04/03/2025,buy,AAA,1,10", tradeResolver(secs), { dayFirst: false }).txs[0].date, "2025-03-04");
});
test("an option is its own holding, in contracts, priced per contract", () => {
  assert.deepEqual([get(O, "buy")[0].qty, get(O, "buy")[0].price, get(O, "buy")[0].fees], [2, 550, 1.4]);
  assert.equal(parseOff(O).symbol, "USO 115 Call 15 Jan 27"); assert.deepEqual(parseOcc("USO   270115C00115000"), { under: "USO", expiry: "2027-01-15", right: "C", strike: 115 });
  const l = runLedger(cleanTxs(r.txs.filter((t) => t.ref === O)).txs, { ccyOf: () => "USD", fxAt: () => 1 });
  assert.ok(Math.abs(l.positions.get(O).realisedBase - (2 * 150 - 3)) < 1e-9); assert.equal(l.positions.get(O).qty, 0);
});
test("a Hong Kong share we keep no prices for is one holding in HKD, with the stamp tax in its cost", () => {
  assert.deepEqual([get(HK, "buy").length, get(HK, "sell").length, get(HK, "buy")[0].fees], [1, 1, 20]); assert.equal(parseOff(HK).ccy, "HKD"); assert.ok(r.unlisted.includes("2828"));
});
test("renamed ticker, share class and currency lead to the right listing", () => {
  assert.equal(get("s:new", "buy")[0].qty, 5); assert.equal(get("s:bb", "buy").length, 1);
  assert.equal(get("s:ca", "buy").length, 0, "bought in dollars: not the Toronto line"); assert.equal(get("o:USD|STK|CCC|CA0000000003", "buy").length, 1);
});
test("a closed short is booked on the day it closed, an open one is named and left out, conversions are counted", () => {
  const s = get("s:a", "sell").find((t) => t.price === 90); assert.equal(s.date, "2026-11-24"); assert.match(s.note, /sold short on 2026-11-20/);
  assert.deepEqual(r.openShorts, ["s:new"]); assert.equal(get("s:new", "sell").length, 1); assert.equal(r.conversions, 1); assert.equal(r.skippedOther, 0); assert.equal(r.missing.length, 0);
});
test("value history and holdings use the last traded price and its currency", () => {
  const txs = cleanTxs(r.txs.filter((t) => t.ref === HK && t.type === "buy")).txs, fxAt = (c) => (c === "HKD" ? 0.125 : 1), h = valueHistory(txs, offSeries(txs), { fxAt, end: "2025-03-10" });
  assert.equal(h.missing.length, 0); assert.ok(Math.abs(h.value.at(-1) - 200 * 80 * 0.125) < 1e-6);
  const hold = holdings(runLedger(txs, { ccyOf: (x) => parseOff(x).ccy, fxAt }), { quote: (x) => offQuote(x, txs), fxNow: fxAt }).rows[0];
  assert.equal(hold.mvBase, 2000);
});
test("the server's import says what was left out and names the option", async () => {
  const p = await importPortfolio({ userId: "u", body: { text: FILE, portfolio: "IB" }, userdata: { getDoc: async () => [] }, secs });
  assert.equal(p.currencyConversionsLeftOut, 1); assert.ok(p.trades.some((t) => t.symbol === "USO 115 Call 15 Jan 27")); assert.deepEqual(p.soldShortStillOpenNotBooked, ["s:new"].map(() => "s:new"));
});
