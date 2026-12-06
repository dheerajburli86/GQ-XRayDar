import test from "node:test";
import assert from "node:assert/strict";
import { capGapReason, CAP_GAP_REASONS } from "../engine/capGaps.js";
import { testCondition, OPS } from "../engine/fields.js";

test("cap gap reasons", () => {
  assert.equal(capGapReason(null, "India"), CAP_GAP_REASONS.none);
  assert.equal(capGapReason("price_mismatch", "India"), CAP_GAP_REASONS.price_mismatch);
  assert.match(capGapReason("weird", "India"), /weird/);
  assert.equal(capGapReason(null, "Japan"), CAP_GAP_REASONS.other);
});
test("'is not set' passes only missing values", () => {
  assert.ok(OPS.money.includes("is not set"));
  const c = { field: "capUsd", op: "is not set" };
  assert.equal(testCondition({ sec: { capUsdNow: null, capUsd: null }, flat: {} }, c), true);
  assert.equal(testCondition({ sec: { capUsdNow: 5e9 }, flat: {} }, c), false);
});
