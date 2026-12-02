import test from "node:test";
import assert from "node:assert/strict";
import { valuationRatios, statementTable } from "../engine/valuation.js";

const q = (d, rev, ni, eps, ebitda) => ({ date: d, revenue: rev, netIncome: ni, epsDiluted: eps, ebitda, operatingIncome: ebitda * 0.8, interestExpense: 5, weightedAverageShsOutDil: 100 });
const f = {
  reported_currency: "INR",
  income_statement_q: [q("2026-09-30", 250, 25, 0.25, 50), q("2026-06-30", 250, 25, 0.25, 50), q("2026-03-31", 250, 25, 0.25, 50), q("2025-12-31", 250, 25, 0.25, 50)],
  balance_sheet_q: [{ date: "2026-09-30", totalStockholdersEquity: 500, totalDebt: 300, cashAndShortTermInvestments: 100 }],
  cash_flow_q: [1, 2, 3, 4].map((i) => ({ date: `2026-0${i}-01`, freeCashFlow: 20, commonDividendsPaid: -5 })),
};
test("ratios from four quarters", () => {
  const v = valuationRatios(f, { price: 10, priceCurrency: "INR" });
  assert.equal(v.marketCap, 1000);                  // 10 x 100 shares
  assert.equal(v.pe, 10);                           // 10 / TTM EPS 1.0
  assert.equal(v.pb, 2);
  assert.equal(v.ps, 1);                            // 1000 / 1000
  assert.equal(v.enterpriseValue, 1200);            // + debt 300 - cash 100
  assert.equal(v.evEbitda, 6);                      // 1200 / 200
  assert.equal(v.fcfYield, 8);                      // 80 / 1000
  assert.equal(v.dividendYield, 2);                 // 20 / 1000
  assert.equal(v.netDebtEbitda, 1);
});
test("a different currency never produces a price ratio", () => {
  const v = valuationRatios(f, { price: 10, priceCurrency: "USD" });
  assert.equal(v.pe, null); assert.equal(v.pb, null); assert.ok(v.notes.length);
});
test("loss-making and missing inputs give null, not zero", () => {
  const loss = { ...f, income_statement_q: f.income_statement_q.map((p) => ({ ...p, epsDiluted: -1, ebitda: -10 })) };
  const v = valuationRatios(loss, { price: 10, priceCurrency: "INR" });
  assert.equal(v.pe, null); assert.equal(v.evEbitda, null); assert.equal(valuationRatios(null), null);
});
test("statement table lists newest first and drops empty lines", () => {
  const t = statementTable(f, "income", "quarter", 2);
  assert.deepEqual(t.periods, ["2026-09-30", "2026-06-30"]);
  assert.ok(t.lines.find((l) => l.key === "revenue"));
  assert.ok(!t.lines.find((l) => l.key === "grossProfit"));
});
