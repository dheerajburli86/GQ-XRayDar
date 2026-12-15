import test from "node:test";
import assert from "node:assert/strict";
import { watchEvents, describeWatchRule } from "../server/lib/watchlistAlerts.mjs";

const now = Date.parse("2026-12-15T06:00:00Z");
const row = (flat) => ({ sec: { id: "x", symbol: "X" }, flat });
const rule = { events: { move: 3, target: true, stop: true, high52: true, low52: true } };

test("stored close: big move, target and 52-week high", () => {
  const ev = watchEvents(rule, { row: row({ close: 110, ret1D: 4.2, pctFromHigh52: 0, pctFromLow52: 30, atHigh52: true, atLow52: false }), meta: { target: 105, stop: 90 }, asOf: "2026-12-14", nowMs: now });
  assert.deepEqual(ev.map((e) => e.event).sort(), ["high52", "move", "target"]);
  assert.equal(ev.find((e) => e.event === "move").key, "move:2026-12-14:up");
  assert.equal(ev.find((e) => e.event === "target").key, "target:105");
});
test("live quote: a new low below the stored 52-week low, and the stop", () => {
  const q = { price: 79, changePct: -5.1, asOf: now - 60_000 };
  const ev = watchEvents(rule, { row: row({ close: 84, ret1D: 0.5, pctFromHigh52: -40, pctFromLow52: 5 }), quote: q, meta: { stop: 80 }, asOf: "2026-12-14", nowMs: now });
  assert.deepEqual(ev.map((e) => e.event).sort(), ["low52", "move", "stop"]);
  assert.match(ev.find((e) => e.event === "stop").text, /nothing was sold/);
});
test("small move and a stale close send nothing", () => {
  assert.equal(watchEvents(rule, { row: row({ close: 100, ret1D: 1, pctFromHigh52: -10, pctFromLow52: 10 }), asOf: "2026-12-14", nowMs: now }).length, 0);
  assert.equal(watchEvents(rule, { row: row({ close: 100, ret1D: 9 }), asOf: "2026-11-20", nowMs: now }).length, 0);
});
test("rule in words", () => assert.match(describeWatchRule(rule, "Ideas"), /^Ideas: any stock that moves 3%\+ in a day, reaches its target, hits its stop, makes a 52-week high or makes a 52-week low$/));
