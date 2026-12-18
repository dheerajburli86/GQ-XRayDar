import test from "node:test";
import assert from "node:assert/strict";
import { chainLevels, scopeInfo, groupSymbol } from "../engine/groupSeries.js";

test("levels chain from 100 on the first week that has a return", () => {
  const r = chainLevels(["2026-01-04", "2026-01-11", "2026-01-18"], [0.1, 0.1, -0.5]);
  assert.deepEqual(r.dates.length, 3); assert.equal(r.close[0], 100); assert.ok(Math.abs(r.close[1] - 110) < 1e-9); assert.ok(Math.abs(r.close[2] - 55) < 1e-9);
});
test("a missing week carries the level and leading gaps are skipped", () => {
  const r = chainLevels(["a", "b", "c", "d"], [null, 0.2, null, 0.1]);
  assert.deepEqual(r.dates, ["b", "c", "d"]); assert.equal(r.close[0], 100); assert.equal(r.close[1], 100); assert.ok(Math.abs(r.close[2] - 110) < 1e-9);
});
test("only industry scopes make series; symbol keeps country and group", () => {
  assert.deepEqual(scopeInfo("C:India|industry"), { country: "India" }); assert.deepEqual(scopeInfo("G|industry"), { country: "Global" });
  assert.equal(scopeInfo("C:India|sector"), null); assert.equal(groupSymbol("India", "Auto Components"), "GQGRP:India:Auto Components");
});
test("a group name with a comma stays one series key", () => { assert.equal(groupSymbol("India", "Paper, Forest & Jute Products"), "GQGRP:India:Paper Forest & Jute Products"); });
