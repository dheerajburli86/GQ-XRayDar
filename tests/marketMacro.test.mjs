import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSeries, peakMonth, compare, headline, divergence, sliceMonths } from "../engine/marketMacro.js";

const br = (month, threshold, n200, a200, n50 = n200, a50 = a200) => ({ market: "India", month, as_of: `${month.slice(0, 7)}-28`, threshold, n200, a200, n50, a50 });
const ix = (month, close, symbol = "NIFTY 50") => ({ symbol, month, as_of: `${month.slice(0, 7)}-28`, close });

test("buildSeries joins months, picks the threshold and the average", () => {
  const rows = buildSeries(
    [br("2024-09-01", 1e10, 100, 82, 100, 70), br("2024-09-01", 0, 200, 120), br("2024-10-01", 1e10, 100, 60), br("2024-11-01", 1e10, 5, 5)],
    [ix("2024-09-01", 25811), ix("2024-10-01", 24205), ix("2024-11-01", 24131), ix("2024-09-01", 99, "NIFTY 500")],
    { symbol: "NIFTY 50", threshold: 1e10, ma: 200, minStocks: 20 });
  assert.equal(rows.length, 2); // November has too few stocks
  assert.deepEqual(rows.map((r) => [r.month, r.close, r.pct]), [["2024-09", 25811, 0.82], ["2024-10", 24205, 0.6]]);
  const r50 = buildSeries([br("2024-09-01", 1e10, 100, 82, 100, 70)], [ix("2024-09-01", 25811)], { symbol: "NIFTY 50", threshold: 1e10, ma: 50 });
  assert.equal(r50[0].pct, 0.7);
});

test("peakMonth skips the latest months; compare and headline", () => {
  const rows = [{ month: "a", close: 25811, pct: 0.82 }, { month: "b", close: 22000, pct: 0.3 }, { month: "c", close: 26100, pct: 0.5 }, { month: "d", close: 25922, pct: 0.46 }];
  assert.equal(peakMonth(rows, 2), 0);
  assert.equal(peakMonth(rows, 1), 2);
  const c = compare(rows[0], rows[3]);
  assert.ok(Math.abs(c.indexChg - (25922 / 25811 - 1)) < 1e-12);
  assert.ok(Math.abs(c.breadthChgPts + 0.36) < 1e-12);
  assert.equal(headline(c, "Nifty 50"), "Same Nifty 50, about half the breadth");
  assert.equal(headline(compare({ close: 100, pct: 0.5 }, { close: 120, pct: 0.52 }), "S&P 500"), "S&P 500 higher, similar breadth");
  assert.equal(compare(null, rows[0]), null);
});

test("divergence: index near its high with breadth in the lower part of its range", () => {
  const rows = Array.from({ length: 24 }, (_, i) => ({ close: 100 + i, pct: 0.3 + (i % 10) / 20 }));
  rows[23] = { close: 130, pct: 0.31 };
  const d = divergence(rows);
  assert.equal(d.nearHigh, true);
  assert.equal(d.narrow, true);
  assert.equal(d.reading, "narrow");
  assert.equal(divergence(rows.slice(0, 5)), null);
  assert.equal(sliceMonths(rows, 6).length, 6);
  assert.equal(sliceMonths(rows, null).length, 24);
});
