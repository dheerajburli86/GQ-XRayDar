import test from "node:test";
import assert from "node:assert/strict";
import { placeOf, mixShares, behind, placeWarnings } from "../engine/revenueMix.js";
import { extrasToFlat } from "../engine/rowExtras.js";
test("names of places are read by fixed rules", () => {
  for (const [n, p] of [["UNITED STATES", "United States"], ["U.S.", "United States"], ["Americas Segment", "Rest of the Americas"], ["Greater China Segment", "China"], ["Non-US", "Not stated"], ["Other Asia Pacific", "Rest of Asia"], ["EMEA", "Europe"], ["Rest of World", "Not stated"], ["Australia", "Rest of Asia"]]) assert.equal(placeOf(n), p, n);
});
test("shares and the portfolio look-through", () => {
  assert.deepEqual(mixShares([{ name: "United States", value: 60 }, { name: "China", value: 40 }], [{ name: "A", value: 30 }, { name: "B", value: 10 }]), { us: 60, china: 40, europe: null, topProduct: 75 });
  assert.equal(mixShares([{ name: "Americas", value: 9 }], null).us, null);
  const b = behind([{ weight: 0.5, geo: [{ name: "China", value: 1 }, { name: "Japan", value: 1 }] }, { weight: 0.5, country: "India" }]);
  assert.deepEqual(b.rows.map((r) => [r.name, r.weight]), [["India", 0.5], ["China", 0.25], ["Japan", 0.25]]); assert.equal(b.split, 0.5); assert.match(placeWarnings(b).join(" "), /25% comes from China/);
  assert.equal(extrasToFlat({ us: 61.2 }).usRevPct, 61.2);
});
