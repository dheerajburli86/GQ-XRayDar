import { test } from "node:test";
import assert from "node:assert/strict";
import { rangeBars, prevPeriodLevels, dataQuality } from "../engine/chartTools.js";

test("range bars span exactly the range", () => {
  const b = { time: ["2026-01-01", "2026-01-02", "2026-01-03"], open: [100, 104, 112], high: [105, 113, 112], low: [99, 103, 96], close: [104, 112, 97] };
  const r = rangeBars(b, 5);
  assert.ok(r.bars.length >= 3);
  for (const x of r.bars) assert.ok(Math.abs(x.high - x.low - 5) < 1e-9, JSON.stringify(x));
});

test("previous day / week / month high and low", () => {
  const time = ["2026-11-27", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-07", "2026-12-08"];
  const b = { time, high: [10, 20, 30, 40, 50, 60], low: [1, 2, 3, 4, 5, 6], close: [5, 10, 15, 20, 25, 30] };
  const m = Object.fromEntries(prevPeriodLevels(b).map((x) => [x.key, x.price]));
  assert.equal(m.dayH, 50); assert.equal(m.dayL, 5);           // 7 Dec
  assert.equal(m.weekH, 40); assert.equal(m.weekL, 2);         // week of 30 Nov - 2 Dec
  assert.equal(m.monthH, 20); assert.equal(m.monthL, 1);       // November
});

test("data checks flag bad candles and leave good ones alone", () => {
  const good = { time: ["2026-01-01", "2026-01-02"], open: [10, 11], high: [11, 12], low: [9, 10], close: [10.5, 11.5], volume: [5, 6] };
  assert.equal(dataQuality(good).ok, true);
  const bad = { time: ["2026-01-01", "2026-01-01", "2026-01-03"], open: [10, 11, 30], high: [9, 12, 31], low: [10, 10, 29], close: [10, 11.5, 30], volume: [5, -1, 6] };
  const q = dataQuality(bad);
  assert.equal(q.ok, false);
  assert.ok(q.counts.duplicate && q.counts.range && q.counts.volume && q.counts.gap);
});
