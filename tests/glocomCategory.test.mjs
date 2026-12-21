import { test } from "node:test";
import assert from "node:assert/strict";
import { CATEGORY_ORDER, categoryLevel, categoryLine, categoryOrderIsComplete, bandOf } from "../engine/glocomCategory.js";

test("every rule-sheet category is on the axis, strongest band first", () => {
  assert.ok(categoryOrderIsComplete());
  const bands = CATEGORY_ORDER.map(bandOf);
  assert.deepEqual(bands, [...bands].sort((a, b) => a - b));
  assert.equal(categoryLevel("US 80 80"), 9);
  assert.equal(categoryLevel("LTW 30"), 1);
});
test("a missing or unknown category is a gap, not zero", () => {
  assert.equal(categoryLevel(null), null);
  assert.equal(categoryLevel("nonsense"), null);
  const p = categoryLine(["2026-01-02", "2026-01-09", "2025-12-26"], ["LTS 80", null, "UW 30 30"], 2026);
  assert.deepEqual(p.map((x) => x.level), [8, null]);
});
