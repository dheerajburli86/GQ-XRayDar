import { test } from "node:test";
import assert from "node:assert/strict";
import { weinstein, weeklyOf, stageSeries, mansfieldSeries, regimeOf, topDown, packWeinstein, WEINSTEIN_DEFAULTS, REGIMES } from "../engine/weinstein.js";
import { FIELDS } from "../engine/fields.js";

// business days from Mon 2018-01-01
function days(n) {
  const out = [];
  const d = new Date(Date.UTC(2018, 0, 1));
  while (out.length < n) { const wd = d.getUTCDay(); if (wd !== 0 && wd !== 6) out.push(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() + 1); }
  return out;
}
const bars = (f, n = 1500, vol = () => 1000) => {
  const time = days(n), close = time.map((_, i) => f(i));
  return { time, open: close.map((c, i) => (i ? close[i - 1] : c)), high: close.map((c) => c * 1.01), low: close.map((c) => c * 0.99), close, volume: time.map((_, i) => vol(i)) };
};

test("weekly candles join on the calendar week and carry the last session", () => {
  const w = weeklyOf(bars((i) => 100 + i, 10));
  assert.equal(w.close.length, 2);
  assert.equal(w.time[0], "2018-01-05"); // Friday of the first week
  assert.equal(w.close[0], 104);
  assert.equal(w.volume[0], 5000);
});

test("a steady rise is Stage 2, a steady fall Stage 4, a base after a fall Stage 1, a flat top after a rise Stage 3", () => {
  const up = stageSeries(weeklyOf(bars((i) => 100 * 1.001 ** i)));
  assert.equal(up.stage.at(-1), 2);
  const dn = stageSeries(weeklyOf(bars((i) => 400 * 0.999 ** i)));
  assert.equal(dn.stage.at(-1), 4);
  // 700 days down, then 800 flat days: flat SMA with the close 30 weeks ago below the then-SMA -> basing
  const base = stageSeries(weeklyOf(bars((i) => (i < 700 ? 300 * 0.998 ** i : 300 * 0.998 ** 700 * (1 + 0.01 * Math.sin(i / 5))))));
  assert.equal(base.stage.at(-1), 1);
  const top = stageSeries(weeklyOf(bars((i) => (i < 700 ? 100 * 1.002 ** i : 100 * 1.002 ** 700 * (1 + 0.01 * Math.sin(i / 5))), 860)));
  assert.equal(top.stage.at(-1), 3);
});

test("base resistance never includes the current week (no lookahead)", () => {
  const w = weeklyOf(bars((i) => 100 + i * 0.1, 400));
  const st = stageSeries(w);
  const i = w.close.length - 1;
  const prevMax = Math.max(...w.high.slice(i - 12, i));
  assert.equal(st.res[i], prevMax);
  assert.ok(w.high[i] > st.res[i]);
});

test("Mansfield RS: zero when the asset tracks the benchmark, positive when it outperforms", () => {
  const bench = bars((i) => 100 * 1.0005 ** i);
  const same = mansfieldSeries(weeklyOf(bench), weeklyOf(bench));
  assert.ok(Math.abs(same.mrs.at(-1)) < 1e-9);
  const strong = mansfieldSeries(weeklyOf(bars((i) => 100 * 1.001 ** i)), weeklyOf(bench));
  assert.ok(strong.mrs.at(-1) > 0);
  // RP = asset / bench x 100; MRS = (RP / SMA52(RP) - 1) x 100, checked by hand on the last week
  const a = weeklyOf(bars((i) => 100 * 1.001 ** i)), b = weeklyOf(bench);
  const rp = a.close.map((c, k) => (c / b.close[k]) * 100);
  const base = rp.slice(-52).reduce((s, x) => s + x, 0) / 52;
  assert.ok(Math.abs(strong.mrs.at(-1) - (rp.at(-1) / base - 1) * 100) < 1e-9);
});

test("weeks the benchmark lacks are skipped, not filled", () => {
  const a = weeklyOf(bars((i) => 100 + i, 600));
  const bd = bars((i) => 100 + i, 600);
  const keep = bd.time.map((t) => t < "2019-06-01" || t > "2019-07-01");
  const b = weeklyOf({ time: bd.time.filter((_, i) => keep[i]), close: bd.close.filter((_, i) => keep[i]) });
  const m = mansfieldSeries(a, b);
  const k = a.time.findIndex((t) => t > "2019-06-10");
  assert.equal(m.rp[k], null);
});

test("regime matrix follows the guide", () => {
  assert.equal(regimeOf(2, 5, 1), "leader");
  assert.equal(regimeOf(2, -1, 1), "lagging");
  assert.equal(regimeOf(2, 5, -1), "lagging");
  assert.equal(regimeOf(1, -3, 2), "s1div");
  assert.equal(regimeOf(3, 2, -1), "s3dist");
  assert.equal(regimeOf(4, -2, -1), "s4lag");
  assert.equal(regimeOf(null, 1, 1), null);
  for (const r of Object.values(REGIMES)) assert.doesNotMatch(r.label, /buy|sell/i);
});

test("top-down gate: market, sector and stock must all agree; score is 0.6 / 0.4", () => {
  const ok = topDown({ mktStage: 2, secStage: 2, secMrs: 4, secMrsSlope: 1, stage: 2, mrsM: 10, mrsMSlope: 2, mrsS: 3, hasSector: true });
  assert.equal(ok.aligned, true);
  assert.equal(ok.score, 0.6 * 10 + 0.4 * 4);
  assert.equal(topDown({ mktStage: 3, secStage: 2, secMrs: 4, secMrsSlope: 1, stage: 2, mrsM: 10, mrsMSlope: 2, mrsS: 3, hasSector: true }).aligned, false);
  assert.equal(topDown({ mktStage: 3, secStage: 2, secMrs: 4, secMrsSlope: 1, stage: 2, mrsM: 10, mrsMSlope: 2, mrsS: 3, hasSector: true }, { ...WEINSTEIN_DEFAULTS, marketGate: "not4" }).aligned, true);
  assert.equal(topDown({ mktStage: 2, secStage: 2, secMrs: 4, secMrsSlope: -1, stage: 2, mrsM: 10, mrsMSlope: 2, mrsS: 3, hasSector: true }).aligned, false);
  assert.equal(topDown({ mktStage: 2, secStage: 2, secMrs: 4, secMrsSlope: 1, stage: 2, mrsM: 10, mrsMSlope: 2, mrsS: -1, hasSector: true }).aligned, false);
});

test("a Stage 2A breakout fires on the week price clears its base on heavy volume with positive RS", () => {
  // a fall, a base, a first advance, a 12-week pause under resistance, then a breakout on 3x volume against a flat market
  const lvl = 300 * 0.998 ** 400, top = lvl * 1.003 ** 100;
  const f = (i) => (i < 400 ? 300 * 0.998 ** i : i < 900 ? lvl * (1 + 0.02 * Math.sin(i / 7)) : i < 1000 ? lvl * 1.003 ** (i - 900) : i < 1060 ? top * (1 + 0.005 * Math.sin(i / 3)) : top * 1.02 * 1.003 ** (i - 1060));
  const s = bars(f, 1200, (i) => (i >= 1060 ? 3000 : 1000));
  const mkt = bars(() => 100, 1200);
  const res = weinstein(s, mkt, null);
  assert.ok(res.events.some((e) => e.type === "2A"), "expected a 2A breakout");
  const e = res.events.find((x) => x.type === "2A");
  const k = res.w.time.indexOf(e.time);
  assert.equal(res.st.stage[k], 2);
  assert.ok(res.st.relVol[k] >= 1.5);
  assert.ok(res.mrsM[k] > 0);
});

test("a stored snapshot packs the latest week and every Weinstein field reads it", () => {
  // outperformance that keeps accelerating, so Mansfield RS is positive AND rising; the sector beats the market too
  const res = weinstein(bars((i) => 100 * 1.0004 ** i * (1 + (i / 1500) ** 2)), bars((i) => 100 * 1.0004 ** i), bars((i) => 100 * 1.0004 ** i * (1 + (i / 3000) ** 2)));
  const p = packWeinstein(res);
  assert.equal(p.st, 2);
  assert.equal(p.reg, "leader");
  assert.ok(p.mrsM > 0 && p.mrsS > 0 && p.secM > 0);
  const row = { sec: { symbol: "X" }, snap: { wein: p } };
  const keys = FIELDS.filter((f) => f.group === "Weinstein stage");
  assert.ok(keys.length >= 15);
  assert.equal(FIELDS.find((f) => f.key === "weinRegime").get(row), "Stage 2 Leader");
  assert.equal(FIELDS.find((f) => f.key === "weinStage").get(row), 2);
  assert.equal(packWeinstein(weinstein(bars((i) => 100 + i, 100), null, null)), null);
});

test("chart read and fields mention the stored Weinstein reading", async () => {
  const { describeChart } = await import("../engine/chartRead.js");
  const snap = { asOf: "2026-12-11", wein: { st: 2, since: "2026-08-07", reg: "leader", mrsM: 19.59, dM: 8.9, mrsS: 7.43, s2a: false, s2b: true, ok: false } };
  const out = describeChart({ sec: { symbol: "X" }, snap, bars: { time: [], open: [], high: [], low: [], close: [] }, tfs: [] });
  assert.match(out.text, /Weinstein: Stage 2 \(Advancing/);
  assert.match(out.text, /Stage 2B pullback this week/);
});

test("Weinstein alerts: once a week per event, stage change only in the week it began, aligned carries the week before", async () => {
  const { weinAlertCheck, weinRuleRows, describeWeinRule } = await import("../engine/weinsteinAlerts.js");
  const row = (w, asOf = "2026-12-09") => ({ sec: { id: "a", symbol: "A", country: "India", assetClass: "Stock" }, snap: { asOf, wein: w } });
  const base = { st: 2, since: "2026-12-08", reg: "leader", mrsM: 12.5, dM: 3, s2a: true, s2b: false, xUp: false, ok: true, score: 9 };
  // stage began this week -> fires; the key is the week's, so Wednesday and Friday give the same key
  const a = weinAlertCheck({ event: "stage" }, row(base));
  const b = weinAlertCheck({ event: "stage" }, row(base, "2026-12-11"));
  assert.ok(a && b && a.key === b.key);
  assert.match(a.text, /entered Stage 2/);
  // a stage that began weeks ago is not a change
  assert.equal(weinAlertCheck({ event: "stage" }, row({ ...base, since: "2026-11-02" })), null);
  // only the chosen stage
  assert.equal(weinAlertCheck({ event: "stage", toStage: 4 }, row(base)), null);
  assert.ok(weinAlertCheck({ event: "stage", toStage: 2 }, row(base)));
  // 2A / 2B / cross
  assert.ok(weinAlertCheck({ event: "s2a" }, row(base)).key.startsWith("2A:"));
  assert.equal(weinAlertCheck({ event: "s2b" }, row(base)), null);
  assert.equal(weinAlertCheck({ event: "crossup" }, row(base)), null);
  // aligned carries the previous week's key, a different week
  const al = weinAlertCheck({ event: "aligned" }, row(base));
  assert.ok(al.prevKey && al.prevKey !== al.key && al.prevKey.startsWith("ok:"));
  assert.equal(weinAlertCheck({ event: "aligned" }, row({ ...base, ok: false })), null);
  // no stored reading -> nothing
  assert.equal(weinAlertCheck({ event: "s2a" }, { sec: { id: "x" }, snap: { asOf: "2026-12-09" } }), null);
  // targets
  const rows = [row(base), { sec: { id: "b", country: "United States", assetClass: "Stock" }, snap: {} }, { sec: { id: "c", country: "India", assetClass: "ETF" }, snap: {} }];
  assert.deepEqual(weinRuleRows({ target: { country: "India" } }, rows).map((r) => r.sec.id), ["a"]);
  assert.deepEqual(weinRuleRows({ target: { ids: ["b"] } }, rows).map((r) => r.sec.id), ["b"]);
  assert.deepEqual(weinRuleRows({ target: { watchlistId: "w" } }, rows, { w: { ids: ["c"] } }).map((r) => r.sec.id), ["c"]);
  assert.equal(describeWeinRule({ event: "stage", toStage: 2 }), "Weinstein: enters Stage 2");
});
