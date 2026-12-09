import test from "node:test";
import assert from "node:assert/strict";
import { normaliseOrder, moveKey, catOfRoute, DEFAULT_ORDER } from "../src/lib/heatmapCats.js";

test("a saved heatmap order drops unknown keys and appends new categories", () => {
  const o = normaliseOrder(["india", "bogus", "us", "india"]);
  assert.deepEqual(o.slice(0, 2), ["india", "us"]);
  assert.equal(o.length, DEFAULT_ORDER.length);
  assert.deepEqual(new Set(o), new Set(DEFAULT_ORDER));
  assert.deepEqual(normaliseOrder(null), DEFAULT_ORDER);
});
test("moveKey puts a heatmap before another, or last", () => {
  assert.deepEqual(moveKey(["a", "b", "c"], "c", "a"), ["c", "a", "b"]);
  assert.deepEqual(moveKey(["a", "b", "c"], "a", null), ["b", "c", "a"]);
  assert.deepEqual(moveKey(["a", "b", "c"], "b", "b"), ["a", "b", "c"]);
});
test("the category of a heatmap route", () => {
  assert.equal(catOfRoute("xasset", {}), "xasset");
  assert.equal(catOfRoute("heatmap", { cat: "crypto" }), "crypto");
  assert.equal(catOfRoute("heatmap", { level: "stocks", country: "India" }), "india");
  assert.equal(catOfRoute("heatmap", { level: "sectors" }), "global"); // the Sector Heatmap was removed (9 Dec 2026): world sectors live under Global
  assert.equal(catOfRoute("heatmap", {}), null);
});
