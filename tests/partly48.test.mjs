import test from "node:test";
import assert from "node:assert/strict";
import { segmentsFromXbrl } from "../engine/segments.js";
import { orderAmount } from "../engine/orderAmount.js";
import { findQuote } from "../server/lib/docAsk.mjs";
import { commonSubIndustry, COMMON_SUB_INDUSTRIES } from "../engine/subIndustryCommon.js";
import { rawMaterialsOf, NAMES } from "../engine/rawMaterials.js";
import { STRATEGIES, strategyTable } from "../engine/strategies.js";
import { parseChartEdit, editLab } from "../src/lib/chartEdit.js";
import { parseCustodian } from "../engine/pmsbe/recon.js";
import { grossAndNet } from "../engine/pmsbe/fees.js";
import { dailyReturns } from "../engine/pmsbe/performance.js";

test("chart edits: add, remove, range, hide price, unknown words go to the agent", () => {
  const a = parseChartEdit("add RSI and Bollinger bands"); assert.equal(a.lab.rsi, true); assert.equal(a.studies.bb, true);
  assert.equal(parseChartEdit("remove volume").lab.vol, false);
  assert.equal(parseChartEdit("log scale").lab.scale, "log");
  assert.equal(parseChartEdit("show last 3 years") ?.lab.range, "3Y");
  assert.equal(parseChartEdit("hide price").avgOnly, true);
  assert.deepEqual(parseChartEdit("add 50 day sma").mas, [{ n: 50, kind: "SMA", on: true }]);
  for (const t of ["why did TCS fall", "add TCS to my watchlist", "hello there", "show me stocks with RSI below 30"]) assert.equal(parseChartEdit(t), null, t);
  assert.equal(editLab({ studies: {} }, parseChartEdit("add mma"), { inhouse: false }).mma, false);
});
test("segments and order amounts read nothing from empty documents", () => {
  assert.equal(segmentsFromXbrl("<x/>").segments.length, 0);
  assert.equal(orderAmount("no money here")?.amount ?? null, null);
  assert.equal(orderAmount("The company has received an order worth Rs. 250 crore from a customer.")?.amount, 250);
});
test("a quote counts only when its words stand in the document", () => {
  const pages = [{ doc: "D1", page: 3, text: "We expect revenue to grow by fifteen percent next year." }];
  assert.equal(findQuote(pages, { doc: "D1", page: 3, text: "expect revenue to grow by fifteen percent" }).page, 3);
  assert.equal(findQuote(pages, { doc: "D1", page: 3, text: "we will double revenue next year" }), null);
});
test("shared sub-industry list and commodities", () => {
  assert.equal(commonSubIndustry("Tyres & Rubber Products"), "Tyres and Rubber");
  assert.ok(rawMaterialsOf("Airlines").buys.every((k) => NAMES[k]));
  assert.ok(COMMON_SUB_INDUSTRIES.length > 50);
});
test("strategies run on a long random walk", () => {
  let p = 100, seed = 7; const n = 900, close = [], time = [];
  for (let i = 0; i < n; i++) { seed = (seed * 16807) % 2147483647; p *= 1 + (seed / 2147483647 - 0.49) * 0.04; close.push(p); time.push(new Date(Date.UTC(2020, 0, 1) + i * 864e5).toISOString().slice(0, 10)); }
  const rows = strategyTable(new Map([["a", { time, close, high: close, low: close, open: close, volume: close.map(() => 1) }]]), { cost: 0.001 });
  assert.equal(rows.length, STRATEGIES.length); assert.ok(rows.some((r) => r.trades > 0));
});
test("custodian lines and before / after fees", () => {
  const r = parseCustodian("Symbol,Quantity,Value\nTCS,100,\"4,12,500\"\nbad line", [{ symbol: "TCS", instrument_id: "i1" }]);
  assert.deepEqual(r.rows[0], { account: "ALL", instrument_id: "i1", quantity: "100", market_value: "412500" }); assert.equal(r.unread.length, 1);
  const g = grossAndNet({ navs: [{ date: "2026-01-01", nav: "100" }, { date: "2026-01-02", nav: "110" }], accruals: [{ date: "2026-01-02", amount: "1" }], daily: dailyReturns });
  assert.ok(Math.abs(g.gross - 0.1) < 1e-9); assert.ok(Math.abs(g.net - 0.09) < 1e-9);
});

import { fundamentalMetrics } from "../engine/fundamentals.js";
test("a quarter filed in another currency is left out of the ratios", () => {
  const q = (date, c, revenue, netIncome) => ({ date, reportedCurrency: c, revenue, netIncome, eps: 1, epsDiluted: 1, grossProfit: revenue, operatingIncome: netIncome });
  const inc = [q("2026-09-30", "USD", 5, 1), q("2026-06-30", "INR", 480, 77), q("2026-03-31", "INR", 464, 85), q("2025-12-31", "INR", 455, 66), q("2025-09-30", "INR", 445, 73), q("2025-06-30", "INR", 423, 69)];
  const bal = [{ date: "2026-09-30", reportedCurrency: "USD", totalStockholdersEquity: 10, totalAssets: 17 }, { date: "2026-06-30", reportedCurrency: "INR", totalStockholdersEquity: 911, totalAssets: 1548, totalDebt: 90 }];
  const m = fundamentalMetrics({ reported_currency: "INR", income_statement_q: inc, balance_sheet_q: bal });
  assert.ok(m.revenueGrowthYoY > 5 && m.revenueGrowthYoY < 20, String(m.revenueGrowthYoY));
  assert.ok(m.roe > 20 && m.roe < 50, String(m.roe));
});
