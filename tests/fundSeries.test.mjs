import test from "node:test";
import assert from "node:assert/strict";
import { alignFundamentals, FUND_SERIES } from "../engine/fundSeries.js";
import { evalFormula, parseFormula, FORMULA_HELP } from "../engine/formula.js";

const days = (n, s = "2023-01-01") => Array.from({ length: n }, (_, i) => new Date(Date.parse(s) + i * 864e5).toISOString().slice(0, 10));
const fs = { annual: { periods: ["2022-03-31", "2023-03-31"], m: { revenue: [100, 200], netProfit: [10, 40], equity: [50, 100], opProfit: [20, 60], debt: [5, 10] } },
  quarterly: { periods: ["2022-06-30", "2022-09-30", "2022-12-31", "2023-03-31"], m: { revenue: [1, 2, 3, 4], netProfit: [1, 1, 1, 1] } } };

test("a candle never sees a result before it was out", () => {
  const t = days(365, "2023-03-01"), a = alignFundamentals(fs, t);
  assert.equal(a.revenue[0], 100);                                  // FY22 was out; FY23 not until 90 days after 31 Mar 2023
  const k = t.indexOf("2023-06-28"); assert.equal(a.revenue[k], 100);
  assert.equal(a.revenue[t.indexOf("2023-07-01")], 200);
  assert.equal(a.roe[t.indexOf("2023-07-01")], 40);
  assert.equal(a.debtEquity[t.indexOf("2023-07-01")], 0.1);
  assert.equal(a.revenueTtm[t.indexOf("2023-05-20")], 10);          // 31 Mar + 45 days = 15 May
  assert.equal(a.revenueTtm[0], null);
});

test("formulas can mix price and fundamentals; without statements they say what is missing", () => {
  const t = days(400, "2023-01-01"), close = t.map((_, i) => 100 + i);
  const b = { time: t, open: close, high: close, low: close, close, volume: close.map(() => 1), fund: alignFundamentals(fs, t) };
  const r = evalFormula("close / netprofit", b);
  assert.ok(Number.isFinite(r[399]));
  assert.equal(evalFormula("roe > 30 and close > ema(close, 20)", b)[399], 1);
  assert.throws(() => evalFormula("netprofit", { ...b, fund: null }), /needs the company's statements/);
  assert.ok(FORMULA_HELP.series.includes("netmargin") && FUND_SERIES.length === 17);
  assert.doesNotThrow(() => parseFormula("revenuettm / ref(revenuettm, 63) > 1.2"));
});

test("a column that is not a dated period (TTM) is left out instead of crashing the chart", () => {
  const fs = { annual: { periods: ["2024-03-31", "2025-03-31", "TTM"], m: { revenue: [100, 120, 130], netProfit: [10, 12, 13], equity: [50, 60, 70] } } };
  const t = ["2025-01-01", "2025-07-01", "2026-12-01"];
  const a = alignFundamentals(fs, t);
  assert.deepEqual(a.revenue, [100, 120, 120]);
  assert.equal(a.roe[2], 20);
});
