import test from "node:test";
import assert from "node:assert/strict";
import { heatmapTarget } from "../src/lib/heatmapTarget.js";

test("links to the heatmap open the right tile and sector of the heatmap dashboard", () => {
  assert.equal(heatmapTarget({}), null); // the plain menu click opens its first screen
  assert.deepEqual(heatmapTarget({ cat: "us", level: "stocks", country: "United States", sector: "IT" }), { tab: "us", sector: "IT" });
  assert.deepEqual(heatmapTarget({ level: "stocks", country: "India", sector: "Bank" }), { tab: "india", sector: "Bank" });
  assert.deepEqual(heatmapTarget({ cat: "global", level: "countries" }), { tab: "global" });
  assert.deepEqual(heatmapTarget({ country: "Japan" }), { tab: "global" });
  assert.deepEqual(heatmapTarget({ cat: "crypto" }), { tab: "cryptocurrency" });
});
