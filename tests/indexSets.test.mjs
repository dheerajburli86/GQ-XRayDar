import test from "node:test";
import assert from "node:assert/strict";
import { EXCHANGE_SETS, ETF_SETS } from "../engine/reference/indexSetsData.js";
import { indexSetDefs, classifyMember, LEAF, ALIAS } from "../engine/reference/indexSets.js";
import { composeEqualWeight, buildIndexSets } from "../engine/indexSets.js";

const mk = (start, n, f) => { const dates = [], close = []; for (let i = 0; i < n; i++) { dates.push(new Date(Date.parse(start) + i * 864e5).toISOString().slice(0, 10)); close.push(f(i)); } return { dates, close }; };

test("workbook: 16 exchange sets and 9 ETF sets, no repeated member inside a set", () => {
  assert.equal(EXCHANGE_SETS.length, 16); assert.equal(ETF_SETS.length, 9);
  for (const s of [...EXCHANGE_SETS, ...ETF_SETS]) assert.equal(new Set(s.members).size, s.members.length, s.code);
  assert.equal(new Set(indexSetDefs().map((d) => d.symbol)).size, 25);
});

test("every exchange-sheet member is a set, an alias, or a known leaf; ETF members are tickers", () => {
  const defs = indexSetDefs();
  const byCode = new Map([["exchange", new Map()], ["etf", new Map()]]);
  for (const d of defs) byCode.get(d.sheet).set(d.code, d);
  for (const d of defs) for (const raw of d.members) {
    const c = classifyMember(d, raw, byCode);
    if (d.sheet === "exchange" && c.kind === "leaf") assert.ok(!c.unknown, `${d.code}: ${raw} is not mapped`);
  }
  assert.equal(ALIAS.NGASS, "NGAS");
});

test("daily option: the average of daily returns, base 100", () => {
  const a = mk("2026-01-01", 5, (i) => 100 * 1.01 ** i), b = mk("2026-01-01", 5, (i) => 50 * 0.99 ** i);
  const r = composeEqualWeight([a, b], { startShare: 1, rebalance: "daily" });
  assert.equal(r.close[0], 100);
  assert.ok(Math.abs(r.close[1] - 100) < 1e-9);          // +1% and -1% average to 0
  assert.ok(Math.abs(r.close.at(-1) - 100) < 1e-6);
});

test("monthly rebalance: weights drift inside a month and reset on the first session of the next", () => {
  const a = mk("2026-01-01", 62, (i) => 100 * 1.01 ** i), b = mk("2026-01-01", 62, (i) => 50 * 0.99 ** i);
  const r = composeEqualWeight([a, b], { startShare: 1 });
  const at = (d) => r.close[r.dates.indexOf(d)];
  assert.equal(r.close[0], 100);
  // the set starts on 2 Jan (first day with returns); inside January it is buy-and-hold of 50 / 50, 29 days later on 31 Jan
  assert.ok(Math.abs(at("2026-01-31") - (50 * 1.01 ** 29 + 50 * 0.99 ** 29)) < 1e-9);
  // 1 Feb (i = 31): reset to equal weights at the 31 Jan level, then both move one day
  const jan = at("2026-01-31"), feb1 = jan / 2 * 1.01 + jan / 2 * 0.99;
  assert.ok(Math.abs(at("2026-02-01") - feb1) < 1e-9);
  // differs from a daily-rebalanced set (which stays flat here)
  const d = composeEqualWeight([a, b], { startShare: 1, rebalance: "daily" });
  assert.ok(Math.abs(d.close.at(-1) - 100) < 1e-6 && Math.abs(r.close.at(-1) - 100) > 0.01);
});

test("monthly rebalance: a member that appears mid-month joins at the next month, a stale one drops out", () => {
  const a = mk("2026-01-01", 70, () => 100), b = mk("2026-01-11", 60, (i) => 10 * 1.02 ** i);
  const r = composeEqualWeight([a, b], { startShare: 0.5 });
  assert.ok(Math.abs(r.close[r.dates.indexOf("2026-01-31")] - 100) < 1e-9, "b has zero weight in January");
  assert.ok(r.close.at(-1) > 100.5, "b carries weight from 1 Feb");
});

test("a late-starting member joins without a jump; a stale one drops out", () => {
  const a = mk("2026-01-01", 30, () => 100), b = mk("2026-01-11", 20, () => 10);
  const r = composeEqualWeight([a, b], { startShare: 0.5 });
  assert.ok(r.close.every((v) => Math.abs(v - 100) < 1e-9));
  const c = mk("2026-01-01", 5, () => 10);                // stops after 5 days, a keeps going
  const r2 = composeEqualWeight([a, c]);
  assert.equal(r2.count.at(-1), 1);
});

test("build: missing members are reported, duplicates counted once, nested sets use the inner level", async () => {
  const load = async (c) => (c.via === "x" && c.sym !== "USD:^AEX" ? { ...mk("2026-01-01", 60, (i) => 100 + i), symbol: c.sym } : c.via === "etf" ? { ...mk("2026-01-01", 60, (i) => 20 + i), symbol: `etf:${c.sym}` } : null);
  const out = await buildIndexSets(load);
  const by = Object.fromEntries(out.map((o) => [o.def.code, o]));
  const mid = by.GQMEAST;
  assert.ok(by.GQAFRICA.members.some((m) => m.raw === "NAMIBIA" && m.status === "missing"));
  assert.ok(mid.members.some((m) => m.raw === "KUWAIT" && m.status === "ok"), "Kuwait now resolves to the Analyst series");
  assert.ok(mid.members.some((m) => m.raw === "QATAR" && m.status === "proxy"));
  assert.ok(by.GQAFRICA.series, "South Africa alone still builds a set");
  assert.ok(by.GQCMDTY2.series && by.GQCMDTY2.members.find((m) => m.raw === "GQAGRI").status === "ok");
  assert.ok(by["GQALLEQUITY2$"].members.find((m) => m.raw === "AEX$").status === "missing");
  assert.ok(by.GQETFEQ.members.find((m) => m.raw === "VNM").status === "ok");
});

// ── Task 21: history as far back as any member has data ──
import { spliceBack, coverageOf, limitationsOf } from "../engine/indexSets.js";
import { refresh } from "../cli/fmpBars.mjs";
import { LONG_HISTORY } from "../engine/reference/indexSets.js";

test("a set now starts with its first member and grows as members' data begins (no blank period)", () => {
  const a = mk("2026-01-01", 100, (i) => 100 * 1.001 ** i), b = mk("2026-02-15", 55, (i) => 20 + i);
  const r = composeEqualWeight([a, b]);
  assert.equal(r.dates[0], "2026-01-02", "starts as soon as one member has a return");
  assert.equal(r.count[0], 1); assert.equal(r.count.at(-1), 2);
  assert.ok(r.dates.length >= 90, "no gap before the second member arrives");
  const cov = coverageOf(r, 2);
  assert.deepEqual(cov.steps.map((s) => s.n), [1, 2]);
  assert.ok(cov.fullFrom > "2026-02-15" && cov.peak === 2);
});

test("spliceBack: older bars are scaled to meet the newer series with no jump, and untouched when they do not meet", () => {
  const newer = { dates: ["2020-01-03", "2020-01-04"], close: [200, 210] };
  const older = { dates: ["2019-12-30", "2019-12-31", "2020-01-02", "2020-01-03"], close: [10, 11, 12, 14] };
  const r = spliceBack(newer, older);
  assert.deepEqual(r.dates, ["2019-12-30", "2019-12-31", "2020-01-02", "2020-01-03", "2020-01-04"]);
  assert.equal(r.close[3], 200); assert.equal(r.close.at(-1), 210);
  assert.ok(Math.abs(r.close[2] / r.close[3] - 12 / 14) < 1e-12, "older returns are kept");
  assert.equal(r.from, "2019-12-30");
  const far = spliceBack(newer, { dates: ["2010-01-01", "2010-01-02"], close: [1, 2] });
  assert.equal(far.from, null); assert.equal(far.dates.length, 2);
  assert.equal(spliceBack(null, older).from, "2019-12-30");
});

test("limitations name what is missing, what is a stand-in and how few members the early years rest on", () => {
  const a = mk("2026-01-01", 100, (i) => 100 + i), b = mk("2026-02-15", 55, (i) => 20 + i);
  const s = composeEqualWeight([a, b]), cov = coverageOf(s, 2);
  const members = [{ raw: "A", status: "ok", first: a.dates[0] }, { raw: "B", status: "proxy", symbol: "etf:B", first: b.dates[0] }, { raw: "C", status: "missing" }];
  const l = limitationsOf(members, s, cov).join(" | ");
  assert.match(l, /No data held for C/); assert.match(l, /Stand-in series: B/); assert.match(l, /B 2026-02-15/); assert.match(l, /1 at the start, all 2 only from/);
  assert.match(limitationsOf([], null, coverageOf(null, 0))[0], /None of the members/);
});

test("refresh can store under another name, price only, or inverted (USD per unit from a USDxxx quote)", async () => {
  const saved = [];
  const pool = { query: async (sql, args) => (/max\(date\)/.test(sql) ? { rows: [{ d: null }] } : (saved.push(...JSON.parse(args[0])), { rows: [] })) };
  const fetchImpl = async () => ({ ok: true, json: async () => [{ date: "2000-01-03", close: 100, adjClose: 50 }] });
  await refresh(pool, "SPY", "k", fetchImpl, { as: "ETFH:SPY", field: "close" });
  assert.deepEqual(saved.splice(0), [{ symbol: "ETFH:SPY", date: "2000-01-03", close: 100 }]);
  await refresh(pool, "USDJPY", "k", fetchImpl, { as: "LONGFX:JPY", field: "close", invert: true });
  assert.deepEqual(saved.splice(0), [{ symbol: "LONGFX:JPY", date: "2000-01-03", close: 0.01 }]);
});

test("every long-history index is a candidate that really appears in the resolution table", () => {
  const cands = new Set(Object.values(LEAF).flat().filter((c) => c.via === "x").map((c) => c.sym));
  for (const k of Object.keys(LONG_HISTORY)) assert.ok(cands.has(k), k);
});

test("FRED FX backfill stores USD per unit under its own key", async () => {
  const { backfillFred, fredFxKey } = await import("../cli/indexSetsJob.mjs");
  const saved = [];
  const pool = { query: async (_q, a) => { saved.push(...JSON.parse(a[0])); return { rows: [] }; } };
  const csv = "DATE,DEXHKUS\n1990-01-02,7.8\n1990-01-03,.\n1990-01-04,8\n";
  await backfillFred(pool, new Set(["HKD"]), { fetchImpl: async () => ({ ok: true, text: async () => csv }), log() {} });
  assert.equal(saved.length, 2);
  assert.equal(saved[0].symbol, fredFxKey("HKD"));
  assert.ok(Math.abs(saved[0].close - 1 / 7.8) < 1e-12);
});

test("a x100 level break in an older series is repaired, a one-day spike is not", async () => {
  const { repairLevelBreaks } = await import("../engine/indexSets.js");
  const d = Array.from({ length: 12 }, (_, i) => `2009-06-${String(i + 1).padStart(2, "0")}`);
  const c = [290, 292, 291, 294, 293, 28946, 29434, 30065, 30372, 30367, 30061, 30100];
  const r = repairLevelBreaks(d, c);
  assert.equal(r.fixed.length, 1);
  assert.ok(Math.abs(r.close[4] - 293 * (28946 / 293)) < 1e-6 || r.close[4] > 20000);
  assert.ok(r.close.every((v) => v > 20000 && v < 40000));
  const spike = [100, 101, 99, 5000, 100, 101, 102, 100, 99, 101];
  assert.equal(repairLevelBreaks(d.slice(0, 10), spike).fixed.length, 0);
});

test("a one-member set whose member goes stale across a month end keeps its level (no collapse to 0)", async () => {
  const { composeEqualWeight } = await import("../engine/indexSets.js");
  const a = { dates: ["2003-02-03", "2003-02-04", "2003-02-05", "2003-03-03", "2003-03-04", "2003-03-05"], close: [10, 11, 12, 13, 14, 15] };
  const r = composeEqualWeight([a]);
  assert.ok(r.close.every((v) => v > 0), "no zero level");
  assert.ok(r.close.at(-1) > r.close[2] * 0.9);
});

test("size weights: 3:1 sizes give 75 / 25 at the rebalance, and a missing size keeps the set equal-weighted", () => {
  const mk = () => { const dates = [], close = []; for (let i = 0; i < 70; i++) { dates.push(new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10)); close.push(100); } return { dates, close }; };
  const a = composeEqualWeight([mk(), mk()], { sizes: [300, 100] });
  assert.equal(a.ww.weighting, "cap");
  assert.ok(Math.abs(a.ww.w[0][0] - 75) < 0.01 && Math.abs(a.ww.w[1][0] - 25) < 0.01);
  const b = composeEqualWeight([mk(), mk()], { sizes: [300, null] });
  assert.equal(b.ww.weighting, "equal");
  assert.ok(Math.abs(b.ww.w[0][0] - 50) < 0.01);
});

test("equal-weighted set: Weight Watcher shows each member's drifted share at quarter end, not identical 1/n lines", () => {
  const dates = [], a = [], b = [];
  for (let i = 0; i < 200; i++) { dates.push(new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10)); a.push(100 + i * 2); b.push(100); }
  const r = composeEqualWeight([{ dates, close: a }, { dates, close: b }]);
  assert.equal(r.ww.weighting, "equal");
  const wa = r.ww.w[0], wb = r.ww.w[1];
  assert.ok(wa.length >= 2 && wa.some((x, i) => Math.abs(x - wb[i]) > 1), "members differ");
  assert.ok(wa.every((x, i) => Math.abs(x + wb[i] - 100) < 0.05), "weights sum to 100");
});
