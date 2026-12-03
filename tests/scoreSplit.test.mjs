import test from "node:test";
import assert from "node:assert/strict";
import { splitScores, splitFromParts } from "../engine/scoring.js";

test("technical, fundamental and combined scores", () => {
  const s = { components: { technical: { score: 80 }, relative: { score: 60 }, participation: { score: 40 }, timeframe: { score: 100 }, fundamentals: { score: 50 }, catalysts: { score: null } } };
  const r = splitScores(s);
  // (0.25*80 + 0.25*60 + 0.1*40 + 0.2*100) / 0.8 = 73.75
  assert.equal(r.technical, 74);
  assert.equal(r.fundamental, 50);
  assert.equal(r.combined, Math.round(0.6 * 74 + 0.4 * 50));
  assert.equal(r.combinedBasis, "technical + fundamental");
});

test("no fundamentals: combined is the technical score and says so; missing parts are reweighted", () => {
  const r = splitFromParts({ technical: 50, relative: null, participation: null, timeframe: 100, fundamentals: null });
  assert.equal(r.technical, Math.round((0.25 * 50 + 0.2 * 100) / 0.45));
  assert.equal(r.fundamental, null);
  assert.equal(r.combined, r.technical);
  assert.equal(r.combinedBasis, "technical only");
});
