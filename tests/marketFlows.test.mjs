import test from "node:test";
import assert from "node:assert/strict";
import { flowRows, flowStreak, flowLine, ipoRow } from "../engine/marketFlows.js";
test("institution flows: one row a day, running totals, streaks", () => {
  const r = flowRows([{ d: "2026-12-23", who: "FII", net: -100 }, { d: "2026-12-23", who: "DII", net: 150 }, { d: "2026-12-24", who: "FII", net: -50 }, { d: "2026-12-22", who: "FII", net: 10 }]);
  assert.deepEqual(r.map((x) => x.d), ["2026-12-22", "2026-12-23", "2026-12-24"]);
  assert.equal(r[1].both, 50); assert.equal(r[2].both, null); assert.equal(r[2].fiiCum, -140);
  assert.equal(flowStreak(r, "fii"), -2); assert.equal(flowStreak(r, "dii"), 0);
  assert.match(flowLine(r[1]), /Foreign institutions sold a net ₹100 crore; Indian institutions bought/);
});
test("a share issue: band, size in rupees, no invented numbers", () => {
  const x = ipoRow({ price: "Rs.100 to Rs.106", size: 1000, issue_price: null });
  assert.deepEqual([x.lo, x.hi, x.value, x.final], [100, 106, 106000, null]);
  assert.equal(ipoRow({ price: null, size: 5 }).value, null);
});
