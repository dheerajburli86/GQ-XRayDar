// Regressions found in the full review of 23-24 Dec 2026.
import { test } from "node:test";
import assert from "node:assert/strict";
import { merge3 } from "../server/lib/merge3.mjs";

const fakeStore = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; } }; };

test("a change that never reached the server is merged at the next start, not thrown away", async () => {
  globalThis.localStorage = fakeStore();
  const { markDirty, isDirty, dirtyBase, clearDirty, clearAllDirty } = await import("../src/lib/syncDirty.js");
  const base = [{ id: "p", txs: [{ id: "a", qty: 1 }] }];
  markDirty("portfolios", base);
  markDirty("portfolios", [{ id: "p", txs: [{ id: "a", qty: 1 }, { id: "b", qty: 2 }] }]); // a second unsent change keeps the first copy
  assert.ok(isDirty("portfolios"));
  assert.deepEqual(dirtyBase("portfolios"), base);
  const mine = [{ id: "p", txs: [{ id: "a", qty: 1 }, { id: "b", qty: 2 }] }], theirs = [{ id: "p", txs: [{ id: "a", qty: 1 }, { id: "c", qty: 3 }] }];
  assert.deepEqual(merge3(dirtyBase("portfolios"), mine, theirs)[0].txs.map((x) => x.id), ["a", "b", "c"]);
  clearDirty("portfolios");
  assert.ok(!isDirty("portfolios") && dirtyBase("portfolios") === undefined);
  markDirty("notes", undefined); assert.ok(isDirty("notes")); clearAllDirty(); assert.ok(!isDirty("notes"));
});

test("a broken % code in the address does not stop the app", async () => {
  const { parseHash } = await import("../src/lib/router.js");
  assert.deepEqual(parseHash("#/stock/50%/x%20y?tf=W").args, ["50%", "x y"]);
});

test("the PMS flow-timing policy is the one used for daily returns", async () => {
  const { dailyReturns } = await import("../engine/pmsbe/performance.js");
  const { D } = await import("../engine/pmsbe/dec.js");
  const navs = [{ date: "2026-01-01", nav: D(100) }, { date: "2026-01-02", nav: D(210) }], flows = [{ date: "2026-01-02", amount: D(100) }];
  const end = dailyReturns(navs, flows, { flowTiming: "END_OF_DAY" }), start = dailyReturns(navs, flows, { flowTiming: "START_OF_DAY" });
  assert.notDeepEqual(JSON.stringify(end), JSON.stringify(start));
});

test("today is the person's own date", async () => {
  const { localToday } = await import("../src/lib/today.js");
  assert.equal(localToday(new Date(2026, 11, 24, 1, 0)), "2026-12-24");
});

test("outside members get dates, not empty objects", async () => {
  const { stripGlocom } = await import("../engine/audienceFilter.js");
  assert.deepEqual(stripGlocom({ at: new Date("2026-12-24T03:00:00Z"), rows: [{ glocom: 1, d: new Date("2026-01-01T00:00:00Z") }] }), { at: "2026-12-24T03:00:00.000Z", rows: [{ d: "2026-01-01T00:00:00.000Z" }] });
});

test("a quarter with no balance sheet or cash flow is not read as zero debt or half a year of cash", async () => {
  const { fundamentalMetrics } = await import("../engine/fundamentals.js");
  const { valuationRatios, statementTable } = await import("../engine/valuation.js");
  const d = ["2026-06-30", "2026-03-31", "2025-12-31", "2025-09-30"];
  const f = { reported_currency: "INR",
    income_statement_q: d.map((date) => ({ date, revenue: 100, netIncome: 10, operatingIncome: 15, ebitda: 20, epsDiluted: 1, weightedAverageShsOutDil: 10 })),
    income_statement: [{ date: "2026-03-31", revenue: 380, netIncome: 36 }],
    balance_sheet_q: d.map((date, i) => (i % 2 ? { date, totalAssets: 900, totalDebt: 200, totalStockholdersEquity: 400, cashAndCashEquivalents: 50 } : { date, totalAssets: 0, totalDebt: 0, totalStockholdersEquity: 430, cashAndCashEquivalents: 0 })),
    balance_sheet: [{ date: "2026-03-31", totalAssets: 900, totalDebt: 200, totalStockholdersEquity: 400 }],
    cash_flow_q: d.map((date, i) => (i === 3 ? { date, operatingCashFlow: 30, capitalExpenditure: -10, freeCashFlow: 20 } : { date, operatingCashFlow: 0, capitalExpenditure: 0, freeCashFlow: 0 })),
    cash_flow: [{ date: "2026-03-31", operatingCashFlow: 70, capitalExpenditure: -32, freeCashFlow: 38 }] };
  const m = fundamentalMetrics(f);
  assert.equal(m.debtToEquity, 0.5); assert.equal(m.roe, 10); assert.equal(m.fcfTTM, 38); assert.equal(m.fcfMargin, 10);
  const v = valuationRatios(f, { price: 40, priceCurrency: "INR" });
  assert.equal(v.netDebtEbitda != null || v.pb === 1, true); assert.equal(v.pFcf, r2(400 / 38));
  assert.deepEqual(statementTable(f, "balance", "quarter").periods, ["2026-03-31", "2025-09-30"]);
});
const r2 = (x) => Math.round(x * 100) / 100;
