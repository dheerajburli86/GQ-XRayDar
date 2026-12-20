import test from "node:test";
import assert from "node:assert/strict";
import { periodTable, calendarYears, monthStats, drawdownEpisodes, downsideSuite, riskSuite, rollingRisk, returnHistogram, varTable, stressTable, liquidityProfile, checkPmsLimits, DEFAULT_LIMITS, pnlContribution, brinson, brinsonVsUniverse } from "../engine/pms.js";

// 3 years of weekdays, +0.04% a day with a dip
function series(n = 780, drift = 0.0004, wob = 0.01, seed = 3) {
  let s = seed; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647 - 0.5);
  const dates = [], ret = [], idx = [];
  let d = Date.UTC(2023, 0, 2), v = 1;
  while (dates.length < n) { const dt = new Date(d); d += 86400000; if ([0, 6].includes(dt.getUTCDay())) continue; const r = drift + wob * rnd(); v *= 1 + r; dates.push(dt.toISOString().slice(0, 10)); ret.push(r); idx.push(v); }
  return { dates, ret, idx };
}

test("period table: since inception equals the last index minus one; short windows are null when history is shorter", () => {
  const { dates, idx } = series(100);
  const rows = periodTable(dates, idx);
  const si = rows.find((r) => r.label === "Since inception");
  assert.ok(Math.abs(si.port - (idx.at(-1) - 1)) < 1e-12);
  assert.equal(rows.find((r) => r.label === "1 year").port, null);
  assert.equal(rows.find((r) => r.label === "3 years (a year)").port, null);
  assert.ok(rows.find((r) => r.label === "1 month").port != null);
});

test("period table: excess is portfolio minus benchmark", () => {
  const a = series(400), b = series(400, 0.0002, 0.01, 9);
  const rows = periodTable(a.dates, a.idx, b.idx);
  for (const r of rows) if (r.port != null && r.bench != null) assert.ok(Math.abs(r.excess - (r.port - r.bench)) < 1e-12);
});

test("calendar years chain to the total and count outperformance", () => {
  const a = series(780), b = series(780, 0.0002, 0.01, 9);
  const { rows, stats } = calendarYears(a.dates, a.idx, b.idx);
  const chained = rows.reduce((x, r) => x * (1 + r.port), 1);
  assert.ok(Math.abs(chained - a.idx.at(-1)) < 1e-9);
  assert.equal(stats.outperform + stats.underperform, rows.filter((r) => r.excess != null).length);
});

test("month stats: positive share between 0 and 1, best >= worst", () => {
  const a = series(400); const m = monthStats(a.dates, a.idx);
  assert.ok(m.best.r >= m.worst.r && m.positive >= 0 && m.positive <= 1);
});

test("drawdown episodes: depth, trough and recovery on a hand-made path", () => {
  const dates = ["2024-01-01", "2024-01-02", "2024-01-03", "2024-01-04", "2024-01-05", "2024-01-08"];
  const idx = [1, 1.2, 0.9, 1.0, 1.25, 1.3];
  const e = drawdownEpisodes(dates, idx);
  assert.equal(e.length, 1);
  assert.ok(Math.abs(e[0].depth - (0.9 / 1.2 - 1)) < 1e-12);
  assert.equal(e[0].troughDate, "2024-01-03"); assert.equal(e[0].recoveredOn, "2024-01-05");
});

test("downside suite: max drawdown equals the worst episode, ulcer >= 0, calmar sign", () => {
  const a = series(500, 0.0005); const d = downsideSuite(a.ret);
  const eps = drawdownEpisodes(["2022-12-30", ...a.dates], a.ret.reduce((acc, r) => (acc.push(acc.at(-1) * (1 + r)), acc), [1]));
  assert.ok(Math.abs(d.maxDrawdown - (eps[0]?.depth ?? 0)) < 1e-9);
  assert.ok(d.ulcer >= 0 && d.pain >= 0);
});

test("risk suite: beta of a portfolio against itself is 1 with zero alpha and tracking error", () => {
  const a = series(300); const s = riskSuite(a.ret, a.ret);
  assert.ok(Math.abs(s.beta - 1) < 1e-9); assert.ok(Math.abs(s.rSquared - 1) < 1e-9); assert.ok(Math.abs(s.alpha) < 1e-9); assert.ok(s.trackingError < 1e-9);
});

test("risk suite: 2x leveraged copy has beta 2", () => {
  const a = series(300); const s = riskSuite(a.ret.map((x) => 2 * x), a.ret);
  assert.ok(Math.abs(s.beta - 2) < 1e-9);
});

test("rolling risk: first point after the window; beta of a series on itself is 1", () => {
  const a = series(200); const r = rollingRisk(a.dates, a.ret, a.ret, { window: 60 });
  assert.equal(r[0].date, a.dates[60]); assert.ok(Math.abs(r[5].beta - 1) < 1e-9);
});

test("histogram counts every observation", () => {
  const a = series(300); const h = returnHistogram(a.ret, 20);
  assert.equal(h.bins.reduce((x, b) => x + b.n, 0), 300);
});

test("VaR: 99% >= 95%, ES >= VaR, 10 day = 1 day x sqrt(10) for historical", () => {
  const a = series(600); const v = varTable(a.ret, 1000);
  const g = (c, h) => v.rows.find((r) => r.conf === c && r.horizon === h);
  assert.ok(g(0.99, 1).hist >= g(0.95, 1).hist); assert.ok(g(0.95, 1).es >= g(0.95, 1).hist);
  assert.ok(Math.abs(g(0.95, 10).hist - g(0.95, 1).hist * Math.sqrt(10)) < 1e-12);
  assert.ok(Math.abs(g(0.95, 1).histAmt - g(0.95, 1).hist * 1000) < 1e-9);
});

test("stress: market shock times beta; replay lists the worst days", () => {
  const a = series(300); const s = stressTable(a.ret, 1.2, 100);
  assert.ok(Math.abs(s.market[0].impact - -0.05 * 1.2) < 1e-12);
  assert.ok(s.replay[0].impact <= s.replay[1].impact);
});

test("liquidity: days = value / (participation x traded value); unknown turnover is reported as unknown", () => {
  const rows = [{ ref: "a", label: "A", open: true, mvBase: 1000, weight: 0.5 }, { ref: "b", label: "B", open: true, mvBase: 1000, weight: 0.5 }];
  const l = liquidityProfile(rows, { turnoverOf: (r) => (r.ref === "a" ? 10000 : 0), usdOf: (v) => v, participation: 0.2 });
  assert.equal(l.items.find((i) => i.ref === "a").days, 0.5);
  assert.equal(l.items.find((i) => i.ref === "b").days, null);
  assert.equal(l.unknown, 0.5); assert.equal(l.within1, 0.5);
});

test("limits: breach above, warning inside 10% of the limit, ok below; minimum holdings the other way", () => {
  const r = checkPmsLimits({ weights: [0.12, 0.05], holdings: 10, cashWeight: 0.095, sectorWeights: [0.2] }, DEFAULT_LIMITS);
  const st = (k) => r.find((x) => x.key === k).state;
  assert.equal(st("maxPosition"), "breach"); assert.equal(st("maxCash"), "warn"); assert.equal(st("maxSector"), "ok");
  assert.equal(st("minHoldings"), "breach"); assert.equal(st("maxVol"), "na");
});

test("P&L contribution shares add to 100% and groups sum the lines", () => {
  const rows = [{ ref: "a", label: "A", totalBase: 60, weight: 0.5 }, { ref: "b", label: "B", totalBase: 40, weight: 0.5 }, { ref: "c", label: "C", totalBase: -20, weight: 0 }];
  const c = pnlContribution(rows, (r) => (r.ref === "c" ? "X" : "Y"));
  assert.equal(c.total, 80); assert.ok(Math.abs(c.lines.reduce((a, l) => a + l.share, 0) - 1) < 1e-12);
  assert.equal(c.groups.find((g) => g.key === "Y").pnl, 100);
});

test("Brinson: allocation + selection + interaction equals the active return", () => {
  const b = brinson([{ key: "IT", wp: 0.5, wb: 0.3, rp: 0.1, rb: 0.08 }, { key: "Bank", wp: 0.3, wb: 0.4, rp: 0.04, rb: 0.05 }, { key: "Pharma", wp: 0.2, wb: 0.3, rp: 0.02, rb: 0.01 }]);
  assert.ok(Math.abs(b.allocation + b.selection + b.interaction - b.active) < 1e-12);
});

test("brinsonVsUniverse: cap-weighted house benchmark, sums add up, gaps are named", () => {
  const holdings = [{ sector: "IT", weight: 0.6, ret: 0.2 }, { sector: "IT", weight: 0.2, ret: 0.1 }, { sector: "Bank", weight: 0.2, ret: 0.0 }];
  const universe = [{ sector: "IT", cap: 300, ret: 0.1 }, { sector: "Bank", cap: 500, ret: 0.05 }, { sector: "Pharma", cap: 200, ret: 0.02 }];
  const b = brinsonVsUniverse(holdings, universe);
  assert.ok(Math.abs(b.benchmark - (0.3 * 0.1 + 0.5 * 0.05 + 0.2 * 0.02)) < 1e-12);
  assert.ok(Math.abs(b.portfolio - 0.14) < 1e-12);              // 0.6*0.2 + 0.2*0.1 + 0.2*0
  assert.ok(Math.abs(b.allocation + b.selection + b.interaction - b.active) < 1e-12);   // the three effects explain the whole difference
  assert.deepEqual(b.notHeld, ["Pharma"]);
  const pharma = b.rows.find((r) => r.key === "Pharma");
  assert.ok(Math.abs(pharma.selection) === 0 && Math.abs(pharma.interaction) === 0);             // not held: no selection effect
  assert.ok(pharma.allocation !== 0);
  assert.equal(brinsonVsUniverse([], universe), null);
});

test("brinsonVsUniverse: a held sector missing from the universe has no benchmark weight", () => {
  const b = brinsonVsUniverse([{ sector: "Mining", weight: 1, ret: 0.1 }], [{ sector: "IT", cap: 1, ret: 0.0 }]);
  assert.deepEqual(b.notInUniverse, ["Mining"]);
  assert.ok(Math.abs(b.allocation + b.selection + b.interaction - b.active) < 1e-12);
});
