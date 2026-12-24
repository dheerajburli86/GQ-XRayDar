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
