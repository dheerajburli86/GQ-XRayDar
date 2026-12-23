import test from "node:test";
import assert from "node:assert/strict";
import * as M from "../engine/mutualFunds.js";
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, `${a} vs ${b}`);

test("SEBI's old and new category names give the same category", () => {
  const c = (x) => { const r = M.mfCategory(x); return `${r.group}/${r.sub}`; };
  assert.equal(c("Equity Scheme - Flexi Cap Fund"), c("Equity Schemes - Flexi Cap Fund"));
  assert.equal(c("Equity Scheme - ELSS"), c("Equity Schemes - ELSS- Tax Saver Fund"));
  assert.equal(c("Debt Scheme - Liquid Fund"), c("Income/Debt Oriented Schemes - Liquid Fund"));
  assert.equal(c("Hybrid Scheme - Dynamic Asset Allocation or Balanced Advantage"), c("Hybrid Schemes - Balanced Advantage Fund/ Dynamic Asset Allocation"));
  assert.equal(c("Other Scheme - Gold ETF"), "ETF/Gold ETF"); assert.equal(c("Exchange Traded Funds (ETFs) - Equity ETF"), "ETF/Equity ETF");
  assert.equal(c("Overseas Fund of Funds - Fund of Funds investing overseas"), "Fund of Funds/Overseas"); assert.equal(c("Other Scheme - Index Funds"), "Index/Index Fund");
});
test("ranks compare a fund only with open funds of its own category and plan", () => {
  const f = (code, plan, r1y, open = true) => ({ code, plan, r1y, open, group: "Equity", sub: "Large Cap" });
  const r = M.categoryRanks([f(1, "Direct", 5), f(2, "Direct", 9), f(3, "Direct", 5), f(4, "Regular", 50), f(5, "Direct", 99, false), f(6, "Direct", null)], "r1y");
  assert.deepEqual([r.get(1), r.get(2), r.get(3)], [{ rank: 2, of: 3 }, { rank: 1, of: 3 }, { rank: 2, of: 3 }]); assert.equal(r.has(4), false); assert.equal(r.has(6), false);
});
test("a 1 to 10 unit split does not look like a 90% fall", () => {
  const p = M.adjustNav([{ d: "2019-12-18", nav: 1200 }, { d: "2019-12-19", nav: 121 }, { d: "2019-12-20", nav: 122 }], [{ d: "2019-12-19", factor: 0.1 }]);
  near(p[0].nav, 120); near(p[1].nav, 121);
});
test("comparison starts on the first day every fund has a NAV", () => {
  const g = M.compareGrowth([{ key: "a", points: [{ d: "2020-01-01", nav: 10 }, { d: "2020-02-01", nav: 20 }, { d: "2020-03-01", nav: 30 }] }, { key: "b", points: [{ d: "2020-02-01", nav: 5 }, { d: "2020-03-01", nav: 6 }] }]);
  assert.equal(g.start, "2020-02-01"); assert.deepEqual(g.lines[0].points.map((x) => x.v), [100, 150]); near(g.lines[1].points[1].v, 120);
});
test("SIP: flat NAV returns the money, a fund doubling yearly gives about 100% a year, a short history gives no answer", () => {
  const pts = (f) => Array.from({ length: 800 }, (_, i) => ({ d: new Date(Date.UTC(2023, 0, 1) + i * 86400000).toISOString().slice(0, 10), nav: f(i) }));
  const flat = M.sipResult(pts(() => 10), 1000, 12); near(flat.value, 12000, 1e-6); near(flat.xirr, 0, 1e-6);
  near(M.sipResult(pts((i) => 10 * 2 ** (i / 365)), 1000, 12).xirr, 1, 0.01); assert.equal(M.sipResult(pts(() => 10), 1000, 60), null);
});
test("fund house totals add every plan and option", () => {
  const h = M.houseTable([{ amc: "A", aum_cr: 60, group: "Equity", fund: "x" }, { amc: "A", aum_cr: 15, group: "Debt", fund: "x" }, { amc: "B", aum_cr: 25, group: "ETF", fund: "y" }]);
  assert.deepEqual(h.map((x) => [x.amc, x.aum, x.share, x.funds]), [["A", 75, 75, 1], ["B", 25, 25, 1]]);
});
