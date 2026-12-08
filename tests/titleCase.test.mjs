import test from "node:test";
import assert from "node:assert/strict";
import { titleCase } from "../src/lib/titleCase.js";
test("title case keeps acronyms and small words", () => {
  assert.equal(titleCase("Top-down explorer"), "Top-Down Explorer");
  assert.equal(titleCase("Strategy builder"), "Strategy Builder");
  assert.equal(titleCase("EW vs CW relative strength (EWCW)"), "EW vs CW Relative Strength (EWCW)");
  assert.equal(titleCase("GLOCOM / LOCOM category portfolios"), "GLOCOM / LOCOM Category Portfolios");
  assert.equal(titleCase("Backtest, pattern library & inflection database"), "Backtest, Pattern Library & Inflection Database");
  assert.equal(titleCase("of the year"), "Of the Year");
  assert.equal(titleCase("iShares and 1D"), "iShares and 1D");
  assert.equal(titleCase("Cross-asset"), "Cross-Asset");
});
