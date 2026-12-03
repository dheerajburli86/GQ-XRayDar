import test from "node:test";
import assert from "node:assert/strict";
import { lookbackIndex, changeOverDated } from "../engine/lookback.js";

const cal = (from, n) => Array.from({ length: n }, (_, i) => new Date(Date.parse(`${from}T00:00:00Z`) + i * 864e5).toISOString().slice(0, 10));

test("1 bar back from a Monday is the Friday; 1W is 7 days; 1M is 30 days", () => {
  const d = cal("2026-10-01", 61); // ends Mon 2026-11-30
  assert.equal(d.at(-1), "2026-11-30");
  assert.equal(d[lookbackIndex(d, 1)], "2026-11-27");
  assert.equal(d[lookbackIndex(d, 5)], "2026-11-23");
  assert.equal(d[lookbackIndex(d, 21)], "2026-10-31");
  assert.equal(lookbackIndex(d, 252), -1);
});
test("weekday-only series give the same answers by date", () => {
  const d = cal("2026-10-01", 61).filter((x) => ![0, 6].includes(new Date(`${x}T00:00:00Z`).getUTCDay()));
  assert.equal(d[lookbackIndex(d, 1)], "2026-11-27");
  assert.equal(d[lookbackIndex(d, 5)], "2026-11-23");
  const lv = d.map((_, i) => 100 + i);
  assert.equal(changeOverDated(d, lv, 1), (lv.at(-1) / lv.at(-2) - 1) * 100);
});
