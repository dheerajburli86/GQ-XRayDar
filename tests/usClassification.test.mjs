import test from "node:test";
import assert from "node:assert/strict";
import { US_CLASS } from "../engine/reference/usClassification.js";
import { toSecurity } from "../engine/classification.js";
import { FIELDS } from "../engine/fields.js";

test("US sectors follow the heatmap (FinXray-style); the workbook stays as sub-industry and tech evidence", () => {
  assert.ok(Object.keys(US_CLASS).length > 1400);
  const row = { id: 1, symbol: "NVDA", name: "NVIDIA", country: "United States", currency: "USD", universe: "us_stocks", sector: "Technology", industry: null };
  const s = toSecurity(row, "us_stocks");
  assert.equal(s.classSource, "us_finxray_label");
  assert.equal(s.sector, "IT"); assert.equal(s.industryGroup, "Semiconductors");
  assert.equal(s.subIndustry, US_CLASS.NVDA[2]);
  assert.equal(s.gicsSector, "Information Technology");
});
test("India sectors are the heatmap's FinXray 25; a stock without one is Others", () => {
  const base = { id: "i", universe: "india_stocks", type: "stock", country: "India", currency: "INR", symbol: "HDFCBANK", name: "HDFC Bank" };
  const s = toSecurity({ ...base, finxray_sector: "Pvt. Bank", finxray_industry: "Private Sector Bank" });
  assert.equal(s.sector, "Pvt. Bank"); assert.equal(s.industryGroup, "Private Sector Bank"); assert.equal(s.classSource, "finxray");
  assert.equal(toSecurity(base).sector, "Others");
});

test("9-month and quarterly MMA fields exist with exact keys", () => {
  const keys = (Array.isArray(FIELDS) ? FIELDS : Object.values(FIELDS)).map((f) => f.key);
  for (const k of ["mmaN", "mmaBullN", "mmaBearN", "mmaQ", "mmaY", "rsiDivergenceN"]) assert.ok(keys.includes(k), k);
  assert.ok(keys.includes("subIndustry"));
});

import { toSecurity as toSec } from "../engine/classification.js";
import { usRuleFor, US_INDUSTRY_RULES } from "../engine/reference/usIndustryRules.js";

test("a US stock with no heatmap label falls back to its GICS group, as on the heatmap", () => {
  const base = { id: "x", universe: "us_stocks", country: "United States", currency: "USD" };
  const r = toSec({ ...base, symbol: "ZZZZ", name: "Z", sector: "Banks", fmp_industry: "Banks - Regional" });
  assert.equal(r.sector, "Bank"); assert.equal(r.classSource, "us_finxray_gics"); assert.ok(r.subIndustry); // FMP rule still gives the sub-industry
});
test("biotech splits on size; every rule has three non-empty levels", () => {
  assert.equal(usRuleFor("Biotechnology", 5e9)[2], "Commercial-Stage Biotech");
  assert.equal(usRuleFor("Biotechnology", 1e8)[2], "Clinical-Stage / Pre-Commercial Biotech");
  for (const [k, v] of Object.entries(US_INDUSTRY_RULES)) assert.ok(v.length === 3 && v.every(Boolean), k);
  assert.equal(usRuleFor("Shell Companies")[0], "Financials");
});

test("consolidation boxes exist for the RSIMMA and RSAACC panes and the hierarchy counts", () => {
  const keys = (Array.isArray(FIELDS) ? FIELDS : Object.values(FIELDS)).map((f) => f.key);
  for (const k of ["rsiBoxBreakoutW", "rsiRscBoxBreakoutM", "rsiRscBoxStateQ", "boxPrimaryBreakoutScreens", "boxPrimaryConsolidatingScreens"]) assert.ok(keys.includes(k), k);
});

import { techGroup } from "../engine/reference/techGroup.js";
test("Technology group keeps Sir's definition under the heatmap sectors", () => {
  const us = (symbol, extra = {}) => toSecurity({ id: symbol, universe: "us_stocks", country: "United States", currency: "USD", symbol, name: symbol, ...extra });
  assert.equal(techGroup(us("NVDA")), "Technology");
  assert.equal(techGroup(us("TSLA")), "Technology"); // EV maker via the workbook sub-industry
  assert.equal(techGroup(us("JPM")), "Non Technology");
  const ind = toSecurity({ id: "t", universe: "india_stocks", type: "stock", country: "India", currency: "INR", symbol: "TCS", name: "TCS", finxray_sector: "IT", finxray_industry: "IT - Software" });
  assert.equal(techGroup(ind), "Technology");
});
