import { test } from "node:test";
import assert from "node:assert/strict";
import { normalisePerf, rankBy } from "../engine/etfPerformance.js";

const row = { instrument_id: "abc", universe: "us_etfs", symbol: "SPY", as_of: "2026-12-02", inception: "2003-09-10", last_close: "738.86", ret_1y: 8.41, cagr_3y: "17.19", max_dd_all: -56.47, beta_1y: 0.99, excess_1y: 0.0198, benchmark: "S&P 500", calendar: { 2024: 23.3, 2025: 16.35, 2026: 8.35, bad: 1, 2023: null } };

test("stored rows normalise to numbers, market names and sorted calendar years", () => {
  const p = normalisePerf(row);
  assert.equal(p.market, "US"); assert.equal(p.lastClose, 738.86); assert.equal(p.cagr_3y, 17.19); assert.equal(p.ret_6m, null);
  assert.deepEqual(p.calendar.map((c) => c.year), [2026, 2025, 2024]);
  assert.ok(p.years > 23 && p.years < 24);
  assert.equal(normalisePerf({ ...row, universe: "india_etfs" }).market, "India");
  assert.equal(normalisePerf(null), null);
});

test("ranking skips missing values and can prefer the lower number", () => {
  const rows = [{ id: "a", v: 5 }, { id: "b", v: 9 }, { id: "c", v: null }, { id: "d", v: -2 }];
  const hi = rankBy(rows, "v"), lo = rankBy(rows, "v", { lowerIsBetter: true });
  assert.equal(hi.rank(rows[1]), 1); assert.equal(hi.rank(rows[2]), null); assert.equal(hi.of, 3);
  assert.equal(lo.rank(rows[3]), 1);
});
