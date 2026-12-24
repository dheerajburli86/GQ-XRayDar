import test from "node:test";
import assert from "node:assert/strict";
import { governance, cashConversion } from "../engine/governance.js";
import { factorAttribution, factorRow } from "../engine/factors.js";
import { sumOfParts, irr, threeStatement } from "../engine/model.js";

test("governance score counts only checks that had data", () => {
  const g = governance({ pledge: [{ pct_promoter: 12 }], promoter: [{ promoter: 50 }, { promoter: 49.5 }], changes: [], cfoToProfit: null });
  assert.equal(g.of, 4); assert.equal(g.passed, 3); assert.equal(g.score, 75);
  assert.equal(governance({}).score, null);
  assert.equal(cashConversion([10, 10, 10], [10, 10, 20]), 0.75);
  assert.equal(cashConversion([10], [10]), null);
});
test("factor contributions, market and stock choice add back to the portfolio's month", () => {
  const uni = Array.from({ length: 200 }, (_, i) => ({ id: String(i), ...factorRow({ ret1M: (i % 17) - 8 + (i % 5), ret12M: (i % 31) - 10, pe: 5 + (i % 23), vol1Y: 10 + (i % 13), roe: (i % 29) - 3 }, 100 + ((i * 37) % 200)) }));
  const a = factorAttribution(uni, [{ id: "1", weight: 0.6 }, { id: "2", weight: 0.4 }, { id: "nope", weight: 1 }]);
  assert.ok(Math.abs(a.market + a.rows.reduce((s, r) => s + r.contribution, 0) + a.choice - a.total) < 1e-12);
  assert.equal(a.covered, 0.5);
  assert.equal(factorAttribution(uni.slice(0, 10), [{ id: "1", weight: 1 }]), null);
});
test("sum of parts, IRR and a three-statement model that balances", () => {
  const s = sumOfParts([{ name: "A", metric: 100, multiple: 10 }, { name: "B", metric: 50, multiple: 4 }], { netDebt: 200, shares: 10, price: 80 });
  assert.equal(s.perShare, 100); assert.equal(s.vsPrice, 0.25);
  assert.ok(Math.abs(irr([-100, 10, 110]) - 0.1) < 1e-9);
  assert.equal(irr([10, 20]), null);
  const m = threeStatement({ sales: 1000, cash: 100, debt: 200, assets: 500, wc: 150, equity: 500 }, { growth: 0.1, margin: 0.2, dep: 0.1, rate: 0.09, tax: 0.25, capex: 0.08, wcPct: 0.15, payout: 0.3, repay: 50 });
  assert.equal(m.length, 5); for (const y of m) assert.ok(Math.abs(y.check - m[0].check) < 1e-9 && Math.abs(y.check) < 1e-9);
});
import { intradayEvents, weekMove, touched, materialText } from "../engine/eventAlerts.js";
import { hindiAlert } from "../engine/alertHindi.js";
test("intraday, raw-material and Hindi alert wording", () => {
  const bar = (c, h = c, l = c) => ({ open: c, high: h, low: l, close: c, volume: 100 });
  const e = intradayEvents([bar(10, 11, 9), bar(10, 11, 9), bar(10, 11, 9), bar(10), bar(12)], { orbUp: true, vwapUp: true });
  assert.deepEqual(e.map((x) => x.event), ["vwapUp", "orbUp"]);
  assert.equal(intradayEvents([bar(1)], { orbUp: true }).length, 0);
  const m = weekMove({ dates: ["2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-21", "2026-12-22"], close: [100, 1, 1, 1, 1, 110] }, "2026-12-23");
  assert.ok(Math.abs(m.pct - 10) < 1e-9);
  assert.match(materialText("Gold", m, touched([{ symbol: "TITAN", buys: ["GCUSD"], sells: [] }], "GCUSD")), /Gold rose 10.0% in a week. It is a cost for TITAN./);
  assert.equal(hindiAlert("Stop hit (My list): Hit its stop 90: now 89 (live). Review it; nothing was sold."), "स्टॉप लगा (My list): स्टॉप 90 तक गिरा: अभी 89 (अभी का भाव). इसे देख लें; कुछ बेचा नहीं गया है।");
});
import { upcoming } from "../engine/macroCalendar.js";
test("the calendar gives coming dates, nearest first", () => {
  const u = upcoming("2027-01-01", 3); assert.deepEqual(u.map((x) => x.d), ["2027-01-07", "2027-01-12", "2027-01-27"]); assert.equal(u[0].inDays, 6);
});
import { compareStock } from "../engine/agreement.js";
test("the agreement check names a figure that differs and ignores rounding", () => {
  const row = { sec: { sector: "IT" }, flat: { close: 100, asOf: "2026-12-23", rsiD: 55.001, score: 40 } };
  assert.deepEqual(compareStock(row, { close: 100.01, asOf: "2026-12-23", timeframes: { daily: { rsi: 55 } }, score: { total: 40 }, instrument: { sector: "IT" } }), []);
  assert.deepEqual(compareStock(row, { close: 101, asOf: "2026-12-23", instrument: { sector: "IT" } }).map((x) => x.key), ["close"]);
});
import { spreads } from "../engine/spreads.js";
test("spreads use only days both prices exist", () => {
  const time = Array.from({ length: 40 }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10));
  const s = spreads({ RBUSD: { time, close: time.map(() => 2) }, CLUSD: { time, close: time.map(() => 70) } });
  assert.equal(s.length, 1); assert.equal(s[0].now, 14); assert.equal(s[0].yearAgo, null);
});
import { promoterBuys } from "../engine/ideas.js";
test("promoter buying compares the latest quarter with the one before only", () => {
  const r = promoterBuys([{ symbol: "A", d: "2026-06-30", promoter: 50 }, { symbol: "A", d: "2026-09-30", promoter: 51 }, { symbol: "B", d: "2025-09-30", promoter: 40 }, { symbol: "B", d: "2026-09-30", promoter: 60 }]);
  assert.deepEqual(r.map((x) => [x.symbol, x.change]), [["A", 1]]);
});
