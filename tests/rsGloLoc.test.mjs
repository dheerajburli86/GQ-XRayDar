// RS GloLoc: Shankar Sir's unit-test checklist (section 5, V1.2) plus every check his two golden files allow without the source histories.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { RSGL_UNIVERSES } from "../engine/reference/rsglUniverses.js";
import * as R from "../engine/rsGloLoc.js";

import { goldenRows, goldenLayer1, goldenLayer2 } from "../cli/rsglGolden.mjs";
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, `${a} vs ${b}`);
const week = (n, s = "2010-01-08") => Array.from({ length: n }, (_, i) => new Date(Date.parse(s) + i * 7 * 86400000).toISOString().slice(0, 10));
const hist = (rets, T) => ({ dates: week(T), groups: Object.fromEntries(Object.entries(rets).map(([k, w], j) => [k, { w, n: w.map(() => 9), p6m: w.map(() => 0.5 + j / 10), p1y: w.map(() => 0.5), label: w.map(() => "Neutral 40 60") }])) });
const sm = (o) => { const n = o.g2e.length, f = (v) => new Array(n).fill(v); return R.stateMachineF2({ rated: f(true), p13: f(0.9), p1y: f(0.5), rsBull: f(true), rsi: f(60), rsiBull: f(true), ...o }); };

test("L1-1 a +120% week clips to +30% in the price index and in the market return", () => {
  const r = R.layer1Universe(hist({ A: [0, 1.2, 0], B: [0, 0, 0] }, 3), { clean: false });
  near(r.groups[0].priceIdx[1], 130); near(r.mkt[1], 0.15);
});
test("L1-2 one unrated week sends a Strong group to Out with week count 1 and zero counters", () => {
  const s = sm({ g2e: [70, 70, 70, 70, 70], rated: [true, true, false, true, true] });
  assert.deepEqual(s.state, ["Out", "Strong", "Out", "Out", "Strong"]); assert.equal(s.weeks[2], 1);
});
test("L1-3 hard stops act in one week: 37.5 from Strong, 44.5 from Watch", () => {
  assert.deepEqual(sm({ g2e: [70, 70, 37.5] }).state, ["Out", "Strong", "Out"]);
  assert.deepEqual(sm({ g2e: [60, 60, 44.5] }).state, ["Out", "Watch", "Out"]);
});
test("L1-4 W-up is kept while in a Watch seeded from Out and absent after a trim", () => {
  assert.deepEqual(sm({ g2e: [60, 60, 60, 60] }).alert, ["-", "W-up", "W-up", "W-up"]);
  const t = sm({ g2e: [70, 70, 50, 50, 50], rsiBull: [true, true, false, false, false] });
  assert.deepEqual(t.state, ["Out", "Strong", "Strong", "Watch", "Watch"]); assert.deepEqual(t.alert.slice(2), ["-", "-", "-"]);
});
test("L1-5 only rising weeks: RSI is blank, nothing divides by zero", () => {
  assert.ok(R.wilderRsi14(Array.from({ length: 20 }, (_, i) => 100 + i)).every(Number.isNaN));
});
test("precedence: Out goes to Strong before Watch; Watch goes to Strong before the exit", () => {
  assert.equal(sm({ g2e: [66, 66] }).state[1], "Strong");
  assert.equal(sm({ g2e: [60, 60, 66, 66] }).state[3], "Strong");
});
test("rule 4: a week beyond 50% takes the previous RAW week, 0 when there is none; two in a row stay bounded by the clip", () => {
  assert.deepEqual(R.cleanGlitchWeeks([0.7, 0.02, 9, 5, -0.6]).rets, [0, 0.02, 0.02, 9, 5]);
  near(R.layer1Universe(hist({ A: [0, 0.7, 5], B: [0, 0, 0] }, 3)).groups[0].ret[2], 0.3);
});

test("golden Layer 1: score smoothing, spread and state machine replay on all 1,623 rows", () => {
  const rows = goldenRows(1); assert.equal(rows.length, 1623);
  const by = new Map(); for (const r of rows) { const k = r.universe + "|" + r.group; if (!by.has(k)) by.set(k, []); by.get(k).push(r); }
  let checked = 0, open = 0;
  for (const g of by.values()) {
    for (const r of g) if (r.rs_mma_spread !== "") near(+r.RS_Short_MMA / +r.RS_Long_MMA - 1, +r.rs_mma_spread, 2e-5);
    for (let i = 1; i < g.length; i++) {
      const a = g[i - 1], b = g[i];
      if ([a, b].some((x) => x.g2_ema2 === "" || x.rs_rsi === "" || x.g2_score === "" || x.legacy_band === "Not ranked" || x.legacy_band === "")) { if (b.legacy_band === "Not ranked") assert.equal(b.state, "Out"); continue; }
      near(+b.g2_ema2, (2 / 3) * +b.g2_score + (1 / 3) * +a.g2_ema2, 1e-4);
      const both = (f) => f(a) && f(b), e = +b.g2_ema2, bull = (x) => +x.rs_mma_spread > 0, rb = (x) => +x.RSI_Short_MMA > +x.RSI_Long_MMA;
      const t2 = both((x) => +x.g2_ema2 >= 65 && bull(x)), out = both((x) => +x.g2_ema2 < 46 && !bull(x)), trim = both((x) => +x.g2_ema2 < 52 && !rb(x));
      const t1 = both((x) => rb(x) && +x.rs_rsi > 52 && +x.g2_ema2 >= 56); // the file has no 13W percentile, so this can only say "possible"
      let want;
      if (a.state === "Out") { if (t2) want = "Strong"; else if (t1) { open++; assert.notEqual(b.state, "Strong"); continue; } else want = "Out"; }
      else if (a.state === "Watch") want = t2 ? "Strong" : out || e < 45 ? "Out" : "Watch";
      else want = out || e < 38 ? "Out" : trim ? "Watch" : "Strong";
      assert.equal(b.state, want, `${b.universe} ${b.group} ${b.date}`);
      assert.equal(+b.weeks_in_state, b.state === a.state ? +a.weeks_in_state + 1 : 1);
      checked++;
    }
  }
  assert.ok(checked > 1000 && open < 150, `${checked} checked, ${open} open`);
});

test("golden Layer 2: tier, composite, slices, overlaps and final weights on all 1,130 rows", () => {
  const rows = goldenRows(2); assert.equal(rows.length, 1130);
  const by = new Map(); for (const r of rows) { const k = r.universe + "|" + r.signal_date; if (!by.has(k)) by.set(k, []); by.get(k).push(r); }
  for (const g of by.values()) {
    const sec = {}, pos = {};
    for (const r of g) { (sec[r.sector] ||= []).push({ ticker: r.ticker, mktState: r.Mkt_State, secState: r.Sec_State, mktG2: +r.Mkt_G2_EMA2, secG2: +r.Sec_G2_EMA2, adtv: r.adtv_raw === "" ? NaN : +r.adtv_raw }); pos[r.sector] = +r.sector_pos_1_0; }
    // the file lists the chosen stocks only, so the floor is switched off and the ladder must return the same three in the same order
    const b = R.buildWeek(pos, (s) => [...sec[s]].reverse(), -Infinity);
    for (const r of g) {
      const p = b.picks.find((x) => x.sector === r.sector && x.ticker === r.ticker);
      assert.equal(p.tier, +r.tier_num); assert.equal(R.TIERS[p.tier], r.dual_tier); near(p.comp, +r.comp_g2, 1e-6);
      near(p.weight, +r.final_weight, 1e-4); assert.equal(p.overlap, +r.overlap_count);
    }
    near(Object.values(b.weights).reduce((a, v) => a + v, 0), 1);
  }
});

const cand = (ticker, mktState, secState, g, adtv = 1e9) => ({ ticker, mktState, secState, mktG2: g, secG2: g, adtv });
const biz = (n, s = "2020-01-01") => { const o = []; for (let t = Date.parse(s); o.length < n; t += 86400000) { const d = new Date(t); if (d.getUTCDay() % 6) o.push(d.toISOString().slice(0, 10)); } return o; };
test("L2-1 / L2-12 a daily row with under 30% of the universe priced is dropped, 30% is kept", () => {
  const close = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`S${i}`, [1, i < 2 ? 1 : null, i < 3 ? 1 : null]]));
  assert.deepEqual(R.sparseRows({ dates: ["a", "b", "c"], close, volume: close }).dropped, ["b"]);
});
test("L2-2 / L2-11 holes are carried forward, staleness is measured on real prints", () => {
  const dates = biz(40), a = dates.map((_, i) => 100 + i), hole = a.map((v, i) => (i === 24 ? null : v)), dead = a.map((v, i) => (i > 19 ? null : v)), vol = a.map(() => 1000);
  const s = R.weeklySnapshot({ dates, close: { A: a, H: hole, D: dead }, volume: { A: vol, H: vol, D: vol } }, [dates[24], dates[39]]);
  assert.equal(s.close.H[0], 123); assert.equal(s.close.D[0], 119); assert.ok(Number.isNaN(s.close.D[1])); assert.ok(Number.isNaN(s.adtv.D[1]));
});
test("L2-3 rated from the 27th weekly bar", () => {
  const px = Array.from({ length: 60 }, (_, i) => 100 * 1.01 ** i);
  const p = R.stockPipeline({ A: px }, ["A"], () => px.map(() => 0), 60).A;
  assert.deepEqual([p.rated[25], p.rated[26], p.ix[0]], [false, true, 1]);
});
test("L2-4 a better tier beats a higher composite; ties go to the higher composite", () => {
  assert.deepEqual(R.selectTopK([cand("X", "Strong", "Watch", 99), cand("Y", "Strong", "Strong", 60), cand("Z", "Strong", "Strong", 70)], 3).map((x) => x.ticker), ["Z", "Y", "X"]);
});
test("L2-5 the liquidity floor is relaxed only when fewer than three stocks pass", () => {
  const c = [cand("A", "Out", "Out", 1, 90), cand("B", "Out", "Out", 1, 80), cand("C", "Out", "Out", 1, 10), cand("D", "Out", "Out", 1, 20)];
  assert.deepEqual([R.liquidityFilter(c, 50).relaxed, R.liquidityFilter(c, 50).list.map((x) => x.ticker).join("")], [true, "ABD"]);
  assert.equal(R.liquidityFilter(c, 20).relaxed, false);
});
test("L2-6 overlapping slices add up, Strong is twice Watch, total is 100%", () => {
  const l = { P: ["A", "B", "C"], Q: ["A", "D", "E"] };
  const b = R.buildWeek({ P: 1, Q: 0.5, NoList: 1 }, (s) => l[s]?.map((t) => cand(t, "Strong", "Strong", 50)), 0);
  near(b.weights.A, 1 / 3); near(b.weights.B, 2 / 9); near(b.weights.D, 1 / 9); near(Object.values(b.weights).reduce((a, v) => a + v, 0), 1);
});
test("L2-7 weekly fresh rebuild: last week's stock is replaced when three better ones exist", () => {
  const w = (s) => R.buildWeek({ P: 1 }, () => [cand("H", ...s), cand("A", "Strong", "Watch", 60), cand("B", "Strong", "Watch", 61), cand("C", "Strong", "Watch", 62)], 0).weights;
  assert.ok(w(["Strong", "Strong", 80]).H > 0); assert.equal(w(["Out", "Watch", 80]).H, undefined);
});
test("L2-8 net = gross - 0.003 x one-way turnover, first week from cash", () => {
  const r = R.backtestStocks([{ date: "a", weights: { A: 1 } }, { date: "b", weights: { B: 1 } }, { date: "c", weights: {} }], { A: [100, 110, 110], B: [50, 50, 55] });
  near(r[0].turnover, 0.5); near(r[0].net, 0.1 - 0.0015); near(r[1].turnover, 1); near(r[1].net, 0.1 - 0.003);
});
test("L2-10 the Muhurat filter touches only weekend / special rows whose jump reverts", () => {
  const dates = ["2020-11-13", "2020-11-14", "2020-11-17", "2020-11-18", "2020-11-19"];
  const r = R.cleanSpecialSessions({ dates, close: { BAD: [100, 304, 101, 101, 101], KEPT: [100, 160, 158, 158, 158], WEEKDAY: [100, 100, 200, 100, 100] } });
  assert.deepEqual(r.log.map((x) => [x.ticker, x.date]), [["BAD", "2020-11-14"]]); assert.equal(r.close.BAD[1], 100); assert.equal(r.close.WEEKDAY[2], 200);
});
test("whole Layer 2 run: 100% invested whenever a sector with a stock list is active", () => {
  let s = 7; const rnd = () => ((s = (s * 48271) % 2147483647) / 2147483647 - 0.5) * 0.08;
  const T = 160, sect = hist({ P: Array.from({ length: T }, rnd), Q: Array.from({ length: T }, rnd), Z: Array.from({ length: T }, rnd) }, T), l1 = R.layer1Universe(sect);
  const close = Object.fromEntries(["^GSPC", "A", "B", "C", "D", "E"].map((t) => { let p = 100; return [t, l1.dates.map(() => (p *= 1 + rnd()))]; }));
  const snap = { weeks: l1.dates, close, adtv: Object.fromEntries(Object.keys(close).map((t) => [t, l1.dates.map(() => 1e9)])) };
  const book = R.runStockLayer(snap, l1, { P: ["A", "B", "C", "D"], Q: ["C", "D", "E"] }, "us");
  book.forEach((b, t) => { const w = R.layer1Weights(l1, t), on = t >= 1 && (w.P || w.Q); near(Object.values(b.weights).reduce((a, v) => a + v, 0), on ? 1 : 0); });
  assert.ok(book.some((b) => b.picks.length));
});
test("an unfinished week is not a signal week", () => {
  assert.equal(R.lastCompleteWeek(["2026-12-11", "2026-12-18", "2026-12-22"]), "2026-12-18"); assert.equal(R.lastCompleteWeek(["2026-12-11", "2026-12-18"]), "2026-12-18");
});

test("stockPipeline equals Shankar Sir's compute_stock_rs_pipeline.py on gaps, late starts, a dead stock and a doubled price", () => {
  const f = JSON.parse(fs.readFileSync(new URL("./fixtures/rsgl_pipeline.json", import.meta.url), "utf8")), T = f.bench.length, nan = (a) => a.map((v) => (v == null ? NaN : v));
  const got = R.stockPipeline(Object.fromEntries(Object.entries(f.close).map(([t, a]) => [t, nan(a)])), Object.keys(f.close), () => nan(f.bench), T);
  let n = 0;
  for (const [t, w] of Object.entries(f.out)) {
    assert.equal(got[t].ix[0], w.start, t); assert.equal(got[t].ix.length, w.state.length, t);
    w.state.forEach((st, k) => { const i = w.start + k; assert.equal(got[t].state[i], st, `${t} ${i}`); if (w.g2e[k] == null) assert.ok(Number.isNaN(got[t].g2e[i])); else near(got[t].g2e[i], w.g2e[k], 1e-6); n++; });
  }
  assert.ok(n > 900);
});
test("the sector lists are the ones sent: 25 / 21 / 10 sectors and 337 / 321 / 205 rows", () => {
  const c = Object.fromEntries(Object.entries(RSGL_UNIVERSES).map(([k, v]) => [k, [Object.keys(v).length, Object.values(v).flat().length, new Set(Object.values(v).flat()).size]]));
  assert.deepEqual(c, { india: [25, 337, 303], global: [10, 205, 204], us: [21, 321, 303] });
});

test("the seven sub-strategies carry the exact names and order of RSGL-DB-V1.2-24DEC2026", () => {
  assert.deepEqual(R.RSGL_STRATEGIES.map((s) => `${s.no}. ${s.name} = ${s.holds} @ ${s.target}`), [
    "1. RS Glo — Global Sectors (V1) = Global sectors (100% Global Sector ETFs) @ 0.1802",
    "2. RS Glo — US Sectors (V1) = US sectors (100% US Sector ETFs) @ 0.1751",
    "3. RS Glo US SWWS (V1) = US Stocks Within Winning Sectors (100% Top-3 stocks, 0% ETFs) @ 0.1935",
    "4. RS Glo Global SWWS (V1) = Global Stocks Within Winning Sectors (100% Top-3 stocks, 0% ETFs) @ 0.1635",
    "5. RS Glo Country (V1) = Global countries (100% Country ETFs) @ 0.1297",
    "6. RS Loc — India Sectors (V1) = India sectors & industries (100% sector indices/ETFs) @ 0.2633",
    "7. RS Loc SWWS (V1) = India Stocks Within Winning Sectors (100% Top-3 stocks, 0% ETFs) @ 0.2363",
  ]);
  assert.equal(R.rsglStrategy("india_ss").name, "RS Loc SWWS (V1)"); assert.equal(R.rsglStrategy("x"), null);
});
test("no old strategy name is left in the code", () => {
  const files = (d) => fs.readdirSync(new URL(d, import.meta.url), { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(`${d}${f.name}/`) : /\.(m?js|jsx|json|html)$/.test(f.name) ? [`${d}${f.name}`] : []));
  for (const f of ["../engine/", "../cli/", "../server/", "../src/"].flatMap(files)) assert.doesNotMatch(fs.readFileSync(new URL(f, import.meta.url), "utf8"), /USSS|GlobalSS|RS Loc SS|RSGloLoc V1|Country V1/, f);
});
test("the golden check counts every row of a file that agrees with itself", () => {
  const w = new Map(); for (const g of goldenRows(1)) if (g.universe === "Global Countries") { if (!w.has(g.date)) w.set(g.date, []); w.get(g.date).push({ group: g.group, state: g.state, alert: g.alert, lt: g.lt_tag, weeks: +g.weeks_in_state, g2_ema2: g.g2_ema2 === "" ? null : +g.g2_ema2 }); }
  assert.deepEqual(goldenLayer1([...w].map(([date, rows]) => ({ date, rows })), "Global Countries"), { rows: 320, found: 320, state: 320, signal: 320, score: 320 });
  const b = goldenRows(2).filter((g) => g.universe === "India Sectors 2.0").map((g) => ({ date: g.signal_date, rows: [{ sector: g.sector, ticker: g.ticker, tier: +g.tier_num, mkt: g.Mkt_State, sec: g.Sec_State, relaxed: g.floor_relaxed === "True", overlap: +g.overlap_count, weight: +g.final_weight, comp: +g.comp_g2 }] }));
  assert.deepEqual(goldenLayer2(b, "India Sectors 2.0"), { rows: 521, picked: 521, signal: 521, weight: 521, score: 521, dates: 15 });
});
