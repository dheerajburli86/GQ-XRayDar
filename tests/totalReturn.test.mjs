import test from "node:test";
import assert from "node:assert/strict";
import { dividendsFromProwess, totalReturnSeries, returnComparison } from "../engine/totalReturn.js";

const days = (n) => Array.from({ length: n }, (_, i) => new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10));

test("with no dividends total return equals price return", () => {
  const t = days(5), c = [100, 102, 101, 105, 110];
  const { tr } = totalReturnSeries(t, c, []);
  assert.deepEqual(tr.map((x) => +x.toFixed(9)), c);
});

test("a dividend is reinvested at the ex-date close", () => {
  const t = days(4), c = [100, 100, 95, 95];
  const { tr, applied } = totalReturnSeries(t, c, [{ date: t[2], perShare: 5 }]);   // price drops by the dividend: no real loss
  assert.equal(applied, 1);
  assert.ok(Math.abs(tr[2] - 100) < 1e-9);
  assert.ok(Math.abs(tr[3] - 100) < 1e-9);
});

test("an ex-date that is not a session is applied on the next one; outside the bars it is ignored", () => {
  const t = ["2024-01-02", "2024-01-03", "2024-01-05"], c = [100, 100, 90];
  const r = totalReturnSeries(t, c, [{ date: "2024-01-04", perShare: 10 }, { date: "2023-01-01", perShare: 3 }, { date: "2025-01-01", perShare: 3 }]);
  assert.equal(r.applied, 1); assert.equal(r.ignored, 2);
  assert.ok(Math.abs(r.tr[2] - 100) < 1e-9);
});

test("comparison: dividend effect is positive, and only windows the bars cover are shown", () => {
  const n = 800, t = Array.from({ length: n }, (_, i) => new Date(Date.UTC(2022, 0, 1 + i)).toISOString().slice(0, 10)), c = Array.from({ length: n }, () => 100);
  const divs = [{ date: t[200], perShare: 2 }, { date: t[500], perShare: 2 }];
  const r = returnComparison(t, c, divs);
  assert.deepEqual(r.rows.map((x) => x.label), ["1Y"]);                          // 800 days < 3 years
  assert.ok(r.rows[0].dividendEffect > 0);
  assert.ok(Math.abs(r.rows[0].price) < 1e-12);
});

test("Prowess dividend table is parsed (commas, bad rows dropped, oldest first)", () => {
  const tbl = { columns: ["Ex-date", "Announcement date", "Record date", "Type", "Dividend rate %", "Rs per share", "Exchange"], rows: [["2025-08-01", null, null, "Final", "100%", "1,250.50", "NSE"], ["2024-08-01", null, null, "Final", "50%", "5.00", "NSE"], [null, null, null, null, null, "3.00", "NSE"], ["2023-08-01", null, null, null, null, null, "NSE"]] };
  assert.deepEqual(dividendsFromProwess(tbl), [{ date: "2024-08-01", perShare: 5 }, { date: "2025-08-01", perShare: 1250.5 }]);
  assert.deepEqual(dividendsFromProwess(null), []);
});
