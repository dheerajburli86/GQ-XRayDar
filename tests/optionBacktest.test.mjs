import test from "node:test";
import assert from "node:assert/strict";
import { runOptionBacktest } from "../engine/deriv/optionBacktest.js";
const day = (date, spot, c, p, vol = 5) => ({ und: "X", kind: "index", date, spot, lot: 10, data: { exp: ["2026-12-31"], futures: [], o: [[0, 100, 1, c, c, c, 1, 0, vol], [0, 100, -1, p, p, p, 1, 0, vol]] } });
const o = { strategy: "shortStraddle", minDte: 1, maxDte: 60, slippage: 0, costs: false };
test("a sold straddle earns what the premium loses, on real closes", () => {
  const r = runOptionBacktest([day("2026-12-01", 100, 5, 5), day("2026-12-02", 101, 4, 4), day("2026-12-03", 100, 2, 2), day("2026-12-04", 100, 2, 2)], { ...o, target: 50, stop: 100 });
  assert.equal(r.trades[0].why, "Profit target"); assert.equal(r.trades[0].out, "2026-12-03"); assert.equal(r.trades[0].net, 60); assert.equal(r.stats.winRate, 1);
  assert.deepEqual(r.curve.map((c) => c.v), [0, 20, 60, 60]);
});
test("stop, expiry value, and no entry on a contract that did not trade", () => {
  const s = runOptionBacktest([day("2026-12-01", 100, 5, 5), day("2026-12-02", 120, 21, 1), day("2026-12-03", 120, 21, 1)], { ...o, stop: 100 }); assert.equal(s.trades[0].why, "Stop"); assert.equal(s.trades[0].net, -120);
  const e = runOptionBacktest([day("2026-12-30", 100, 5, 5), day("2026-12-31", 103, 9, 9)], { ...o, target: 0, stop: 0 }); assert.equal(e.trades[0].why, "Expiry"); assert.equal(e.trades[0].net, 70);
  const n = runOptionBacktest([day("2026-12-01", 100, 5, 5, 0), day("2026-12-02", 100, 4, 4, 0)], o); assert.equal(n.trades.length, 0); assert.equal(n.skipped, 1);
});
