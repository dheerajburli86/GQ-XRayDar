import test from "node:test";
import assert from "node:assert/strict";
import { applyIndiaClass, learnCrosswalk } from "../engine/reference/indiaClass.js";

const data = {
  A: [["Financials", "GIPSUBANK"]], B: [["Financials", "GIPSUBANK"]], C: [["Financials", "GIPVTBANK"]],
  D: [["Industrials", "Defence & aerospace"], ["Industrials", "Precision Engineering"]],
};
const st = (isin, basic, biz = null) => ({ universe: "india_stocks", assetClass: "Stock", isin, officialBasic: basic, indiaLabel: biz });

test("a workbook stock keeps every placement, first is primary", () => {
  const s = [st("D", "Aerospace")]; applyIndiaClass(s, data);
  assert.equal(s[0].wbIndustry, "Defence & aerospace"); assert.equal(s[0].wbAlso, "Industrials > Precision Engineering"); assert.equal(s[0].wbSource, "workbook");
});
test("an unlisted stock takes the majority placement of its basic industry", () => {
  const s = [st("A", "Banks"), st("B", "Banks"), st("C", "Banks"), st("Z", "banks")]; applyIndiaClass(s, data);
  assert.equal(s[3].wbIndustry, "GIPSUBANK"); assert.equal(s[3].wbSource, "crosswalk");
});
test("no crosswalk without enough agreeing stocks, and never a guess", () => {
  const s = [st("A", "Banks"), st("C", "Banks"), st("Z", "Banks"), st("Y", "Rare"), st("Q", null)]; // 1-1 split = 50% is accepted; one stock is not
  const xw = learnCrosswalk([st("A", "Solo")], data); assert.equal(xw.basic.size, 0);
  applyIndiaClass(s, data); assert.equal(s[3].wbSector, null); assert.equal(s[4].wbSource, null);
});
test("non-India and non-stock rows are untouched", () => {
  const s = [{ universe: "us_stocks", assetClass: "Stock", isin: "A" }, { universe: "india_stocks", assetClass: "ETF", isin: "A" }]; applyIndiaClass(s, data);
  assert.equal(s[0].wbSector, undefined); assert.equal(s[1].wbSector, undefined);
});

import { INDIA_LABEL_MAP } from "../engine/reference/indiaLabelMap.js";
import { INDIA_CLASS } from "../engine/reference/indiaClassData.js";
test("label map: an uncovered official label is placed, a covered one still follows the workbook", () => {
  const s = [st("A", "Education"), st("Z", "Banks"), st("A2", "Banks")];
  applyIndiaClass(s, { A2: [["Financials", "GIPSUBANK"]], A3: [["Financials", "GIPSUBANK"]] });
  assert.equal(s[0].wbSource, "label_map"); assert.equal(s[0].wbIndustry, "Educational Technology");
});
test("label map only uses sector / industry names the workbook itself uses", () => {
  const used = new Set(Object.values(INDIA_CLASS).flat().map((p) => p.join("|")));
  const bad = [...INDIA_LABEL_MAP].filter(([, p]) => !used.has(p.join("|")));
  assert.deepEqual(bad, []);
});
