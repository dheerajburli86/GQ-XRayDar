import test from "node:test";
import assert from "node:assert/strict";
import { titleCase } from "../src/lib/titleCase.js";
test("title case keeps acronyms and raises every word (owner, 9 Dec 2026)", () => {
  assert.equal(titleCase("Top-down explorer"), "Top-Down Explorer");
  assert.equal(titleCase("Strategy builder"), "Strategy Builder");
  assert.equal(titleCase("EW vs CW relative strength (EWCW)"), "EW vs CW Relative Strength (EWCW)");
  assert.equal(titleCase("GLOCOM / LOCOM category portfolios"), "GLOCOM / LOCOM Category Portfolios");
  assert.equal(titleCase("Backtest, pattern library & inflection database"), "Backtest, Pattern Library & Inflection Database");
  assert.equal(titleCase("of the year"), "Of The Year");
  assert.equal(titleCase("Economic news"), "Economic News");
  assert.equal(titleCase("iShares and 1D"), "iShares And 1D");
  assert.equal(titleCase("Cross-asset"), "Cross-Asset");
});

test("hyphenated names are capitalised on both sides (9 Dec 2026)", () => {
  assert.equal(titleCase("Pre-Built Screens"), "Pre-Built Screens");
  assert.equal(titleCase("pre-built screens"), "Pre-Built Screens");
});
