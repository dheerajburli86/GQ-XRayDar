import test from "node:test";
import assert from "node:assert/strict";
import { parseHistoryCsv, prependHistory, overlapCheck } from "../engine/historyImport.js";
import { tradeResolver } from "../server/lib/tradeResolve.mjs";

test("a CSV is read and only bars before the stored history are put in front", () => {
  const { rows } = parseHistoryCsv("Date,Open,High,Low,Close,Adj Close,Volume\n02-01-1995,10,11,9,10.5,9,100\n03-01-1995,10.5,12,10,11,9.5,200\n05-01-2007,1,1,1,99,1,1\n");
  assert.equal(rows.length, 3); assert.equal(rows[0].date, "1995-01-02"); assert.equal(rows[0].close, 10.5);
  const b = { time: ["2007-01-05", "2007-01-08"], open: [50, 51], high: [52, 52], low: [49, 50], close: [51, 51.5], volume: [1, 2] };
  const p = prependHistory(b, rows);
  assert.deepEqual(p.time, ["1995-01-02", "1995-01-03", "2007-01-05", "2007-01-08"]);
  assert.equal(p.close[2], 51); // the stored bar wins on a shared date
  assert.equal(overlapCheck(rows, b).ratio, 99 / 51);
});
test("dates in words and US order", () => {
  assert.equal(parseHistoryCsv("Date,Close\nJan 3, 1994,100\n").rows[0]?.date ?? parseHistoryCsv("Date;Close\nJan 3 1994;100\n").rows[0].date, "1994-01-03");
  assert.equal(parseHistoryCsv("Date,Close\n03/04/1999,5\n", { dayFirst: false }).rows[0].date, "1999-03-04");
  assert.match(parseHistoryCsv("Day,Value\n").errors[0], /no data rows/);
});
test("a trade price picks the listing it was traded on, and refuses a different company", () => {
  const secs = [{ id: "dk", symbol: "KRE", country: "Denmark", capUsd: 5e9 }, { id: "us", symbol: "KRE", country: "United States", capUsd: 3e9 }, { id: "au", symbol: "BAP", country: "Australia", capUsd: 1e8 }];
  const close = { dk: 460, us: 68, au: 0.84 };
  const r = tradeResolver(secs, { closeOf: (id) => close[id] });
  assert.equal(r({ symbol: "KRE", price: 74.51 }), "s:us");
  assert.equal(r({ symbol: "BAP", price: 280 }), null); // Credicorp at $280 is not Bapcor at AUD 0.84
  const r2 = tradeResolver([...secs, { id: "au2", symbol: "BAP", country: "Peru", capUsd: 1e7 }], { closeOf: (id) => ({ ...close, au2: 1.2 })[id] });
  assert.equal(r2({ symbol: "BAP", price: 280 }), null);
  assert.equal(tradeResolver(secs)({ symbol: "KRE" }), "s:us"); // no price, no exchange: the US listing
});
