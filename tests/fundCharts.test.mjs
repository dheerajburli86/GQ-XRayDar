import test from "node:test";
import assert from "node:assert/strict";
import * as F from "../engine/fundCharts.js";

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`);
const tbl = (columns, rows) => ({ columns, rows: rows.map(([label, values]) => ({ label, values })) });
const tables = {
  pnl_annual: tbl(["FY22", "FY23", "FY24"], [["Sales", ["1,000", "1,200", "1,500"]], ["Operating Profit", ["200", "240", "330"]], ["Net Profit", ["100", "130", "180"]]]),
  balance_sheet: tbl(["FY22", "FY23", "FY24"], [["Shareholders' funds", ["500", "620", "780"]], ["Borrowings", ["300", "250", "200"]], ["Total Assets", ["1,000", "1,100", "1,300"]]]),
  cash_flow: tbl(["FY22", "FY23", "FY24"], [["Cash from Operating Activity", ["150", "170", "230"]], ["Purchase of fixed assets", ["-80", "-90", "-120"]], ["Sale of fixed assets", ["5", "0", "10"]], ["Dividend paid", ["-20", "-25", "-30"]], ["Change in cash & bank balance", ["10", "15", "40"]]]),
};

test("parseCell and labelToDate", () => {
  assert.equal(F.parseCell("1,23,456"), 123456); assert.equal(F.parseCell("-12.5"), -12.5); assert.equal(F.parseCell("35%"), 35);
  assert.equal(F.parseCell(""), null); assert.equal(F.parseCell("n/a"), null);
  assert.equal(F.labelToDate("FY24"), "2024-03-31"); assert.equal(F.labelToDate("Sep 24"), "2024-09-30"); assert.equal(F.labelToDate("Feb 2024"), "2024-02-29");
});
test("prowess normalisation, growth, cagr, rebase", () => {
  const fs = F.fromProwess(tables);
  assert.deepEqual(fs.annual.m.revenue, [1000, 1200, 1500]);
  assert.deepEqual(fs.annual.m.capex, [80, 90, 120]);
  assert.deepEqual(fs.annual.m.fcf, [70, 80, 110]);
  near(F.growthSeries(fs.annual.m.revenue)[1], 20);
  near(F.cagr(fs.annual.m.netProfit, fs.annual.periods), (Math.pow(1.8, 1 / 2) - 1) * 100, 0.05);
  assert.deepEqual(F.rebase0([100, 150, 90]), [0, 50, -10]);
  assert.equal(F.cagr([-5, 10], ["2020-03-31", "2021-03-31"]), null);
});
test("margins", () => {
  const m = F.margins(F.fromProwess(tables));
  near(m.find((x) => x.key === "op").values[0], 20); near(m.find((x) => x.key === "net").values[2], 12);
});
test("waterfall adds up to the change in cash", () => {
  const w = F.waterfall(F.fromProwess(tables));
  const total = w.steps.at(-1); assert.equal(total.kind, "total"); assert.equal(total.value, 65);
  const run = w.steps.slice(0, -1).reduce((s, x) => s + x.value, 0);
  near(run, 65);
  assert.ok(w.steps.some((x) => x.label.startsWith("Other")));
  const one = F.waterfall(F.fromProwess(tables), 2, 2); assert.equal(one.steps[0].value, 230);
});
test("fmp waterfall", () => {
  const f = { reported_currency: "USD", income_statement: [], balance_sheet: [], cash_flow: [{ date: "2024-12-31", operatingCashFlow: 100, capitalExpenditure: -30, netCashProvidedByInvestingActivities: -50, netCashProvidedByFinancingActivities: -20, commonDividendsPaid: -10 }] };
  const w = F.waterfall(F.fromFmp(f)); assert.equal(w.steps.at(-1).value, 30);
  near(w.steps.slice(0, -1).reduce((s, x) => s + x.value, 0), 30);
});
test("pe series: per-share and estimated, no look-ahead", () => {
  const time = [], close = [];
  for (let i = 0; i < 800; i++) { time.push(new Date(Date.UTC(2023, 0, 1) + i * 864e5).toISOString().slice(0, 10)); close.push(100 + i * 0.05); }
  const qDates = ["2023-03-31", "2023-06-30", "2023-09-30", "2023-12-31", "2024-03-31", "2024-06-30", "2024-09-30", "2024-12-31"];
  const pe = F.peSeries(time, close, { qDates, qEps: [1, 1, 1, 1, 2, 2, 2, 2], qProfit: [] });
  assert.ok(pe && !pe.estimated);
  assert.ok(pe.time[0] >= "2024-02-14"); // first TTM uses the 31 Dec 2023 quarter + 45 days
  const est = F.peSeries(time, close, { qDates, qEps: [null], qProfit: [10, 10, 10, 10, 20, 20, 20, 20], peNow: 25 });
  assert.ok(est.estimated); near(est.pe.at(-1), 25, 1e-6);
  const z = F.peZone(pe); assert.ok(["low", "middle", "high"].includes(z.zone)); assert.ok(z.p25 <= z.median && z.median <= z.p75);
});
test("reverse dcf recovers the growth that was used", () => {
  const g = 0.09, r = 0.12, t = 0.04, f0 = 100; let v = 0, f = f0;
  for (let y = 1; y <= 10; y++) { f *= 1 + g; v += f / Math.pow(1 + r, y); }
  v += (f * (1 + t)) / (r - t) / Math.pow(1 + r, 10);
  near(F.impliedGrowth({ value: v, fcf0: f0, discount: r, terminal: t }), g, 1e-6);
  assert.equal(F.impliedGrowth({ value: 1000, fcf0: -5 }), null);
  const grid = F.reverseDcfGrid({ value: v, fcf0: f0 }); assert.equal(grid.cells.length, 4);
});
test("quality grade shows its parts", () => {
  const q = F.qualityGrade(F.fromProwess(tables)); assert.ok(q.score >= 0 && q.score <= 100); assert.equal(q.parts.length, 4); assert.equal(q.bars.length, 3);
  assert.equal(F.qualityGrade({ annual: { m: { netProfit: [1, 2] }, periods: ["a", "b"] } }), null);
});
test("weighted fundamentals: harmonic pe, loss-makers left out and reported as coverage", () => {
  const w = F.weightedFundamentals([{ weight: 50, pe: 10, roe: 20 }, { weight: 50, pe: 20, roe: 10 }, { weight: 50, pe: -5, roe: null }]);
  near(w.pe.value, 100 / (50 / 10 + 50 / 20)); near(w.pe.coverage, 100 / 150); near(w.roe.value, 15);
});
test("weekly correlation", () => {
  const t = [], a = [], b = [], c = [];
  for (let i = 0; i < 400; i++) { t.push(new Date(Date.UTC(2023, 0, 2) + i * 864e5).toISOString().slice(0, 10)); const x = 100 + 10 * Math.sin(i / 9) + i * 0.1; a.push(x); b.push(2 * x); c.push(100 - 10 * Math.sin(i / 9) - i * 0.1 + 200); }
  near(F.weeklyCorr(t, a, t, b).corr, 1, 1e-9); assert.ok(F.weeklyCorr(t, a, t, c).corr < -0.9);
});
test("earnings density and mix", () => {
  const d = F.earningsDensity(["2026-12-21", "2026-12-21", "2026-12-23", "2026-12-26", "2027-03-01"], "2026-12-20", 8);
  assert.equal(d.total, 3); assert.equal(d.max, 2); assert.equal(d.grid[1].days[0], 2);
  const s = F.mixSlices(Array.from({ length: 12 }, (_, i) => ({ name: "p" + i, value: 12 - i })), 8); assert.equal(s.length, 9); near(s.reduce((x, y) => x + y.weight, 0), 1);
  const lt = F.lookThrough([{ weight: 60, mix: [{ name: "US", value: 3 }, { name: "IN", value: 1 }] }, { weight: 40, mix: null }]);
  near(lt.coverage, 0.6); near(lt.rows[0].weight, 0.75);
});
test("radar axes", () => {
  assert.equal(F.radarAxes(null), null);
  assert.equal(F.radarAxes({ components: { technical: { score: 70 }, fundamentals: { score: 40 } } }).find((x) => x.key === "technical").value, 70);
});
test("weighted fundamentals accepts custom keys", () => {
  const w = F.weightedFundamentals([{ weight: 1, margin: 10 }, { weight: 3, margin: 20 }], ["margin"]);
  near(w.margin.value, 17.5);
});
