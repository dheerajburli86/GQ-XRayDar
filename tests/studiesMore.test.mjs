import test from "node:test";
import assert from "node:assert/strict";
import * as M from "../engine/studiesMore.js";
import { movingAverage } from "../engine/studies.js";

const close = (a, b, e = 1e-6) => Math.abs(a - b) < e;
const flat = Array(120).fill(50), up = Array.from({ length: 120 }, (_, i) => 100 + i);

test("moving averages sit on a flat series and lag a rising one less than SMA", () => {
  for (const f of [M.zlema(flat, 21), M.smma(flat, 14), M.mcginley(flat, 14), M.alma(flat, 9), M.t3(flat, 5)]) assert.ok(close(f.at(-1), 50));
  assert.ok(M.zlema(up, 21).at(-1) > movingAverage("EMA", up, 21).at(-1), "ZLEMA lags less than EMA");
  assert.ok(close(M.vwma(up, up.map(() => 10), 10).at(-1), movingAverage("SMA", up, 10).at(-1)), "equal volume = SMA");
  for (const k of ["ZLEMA", "SMMA", "MCGINLEY"]) assert.ok(close(movingAverage(k, flat, 10).at(-1), 50), k);
});

test("oscillators and bands keep their definitions", () => {
  const h = up.map((x) => x + 1), l = up.map((x) => x - 1);
  assert.ok(M.zScore([...flat.slice(0, 30), 60], 20).at(-1) > 3);
  const s = M.starc(h, l, up, 6, 15, 2); assert.ok(s.upper.at(-1) > s.mid.at(-1) && s.mid.at(-1) > s.lower.at(-1));
  const se = M.stdErrorBands(up, 21, 2); assert.ok(close(se.upper.at(-1), se.lower.at(-1)), "a perfect line has zero standard error");
  assert.ok(close(M.qstick(up.map((x) => x - 1), up, 8).at(-1), 1));
  const cr = M.connorsRsi(up.map((x, i) => x + Math.sin(i)), 3, 2, 50).filter((x) => x != null); assert.ok(cr.length && cr.every((x) => x >= 0 && x <= 100));
  const st = M.schaffTrendCycle(up.map((x, i) => x + 5 * Math.sin(i / 3)), 23, 50, 10).filter((x) => x != null); assert.ok(st.length && st.every((x) => x >= 0 && x <= 100));
  const vi = M.volumeIndex([10, 11, 12, 11], [5, 4, 6, 3]); assert.ok(close(vi.nvi[1], 1100) && close(vi.pvi[2], 1000 * (12 / 11)));
  assert.ok(close(M.upDownVolume([1, 2, 3, 2], [0, 10, 10, 5], 3).at(-1), 4));
});

test("market structure labels swings and breaks", () => {
  const c = [], h = [], l = [];
  const path = [10, 12, 14, 12, 10, 12, 16, 13, 11, 13, 15, 12, 9, 7, 9, 12];
  path.forEach((x) => { c.push(x); h.push(x + 0.5); l.push(x - 0.5); });
  const s = M.marketStructure(h, l, c, 2);
  assert.ok(s.swings.some((x) => x.label === "HH"), "a higher high");
  assert.ok(s.events.some((e) => e.kind === "BOS" || e.kind === "CHOCH"));
  const g = M.fairValueGaps([10, 11, 13], [9, 10, 12.5], [9.5, 10.5, 13], 0); assert.equal(g[0].dir, 1);
});

// ---- studiesExtra (owner's lists, 2026-12-05)
import * as X from "../engine/studiesExtra.js";
test("studiesExtra: every function returns aligned, finite output on a random walk", async () => {
  const fs = await import("node:fs");
  const fx = JSON.parse(fs.readFileSync(new URL("./fixtures/indicatorReference.json", import.meta.url), "utf8")).bars;
  const { o, h, l, c, v } = fx, n = c.length;
  const finite = (a, name) => { assert.equal(a.length, n, name); assert.ok(a.filter((x) => x != null).length > n / 2, `${name} has values`); assert.ok(a.every((x) => x == null || Number.isFinite(x)), `${name} finite`); };
  finite(X.frama(h, l, c), "frama"); finite(X.smiErgodic(c).smi, "smi"); finite(X.cumulativeVolumeDelta(h, l, c, v).cvd, "cvd");
  finite(X.intradayIntensity(h, l, c, v), "iii"); finite(X.vwmacd(c, v).macd, "vwmacd"); finite(X.relativeVolatilityIndex(c), "rvi"); finite(X.gapo(h, l), "gapo");
  finite(X.atrTrailingStop(h, l, c).stop, "atrStop"); finite(X.volatilityStop(h, l, c).stop, "volStop"); finite(X.percentTrailingStop(c).stop, "pctStop"); finite(X.chandeKroll(h, l, c).stopLong, "ck");
  const rvi = X.relativeVolatilityIndex(c).filter((x) => x != null); assert.ok(rvi.every((x) => x >= 0 && x <= 100));
  const t = X.atrTrailingStop(h, l, c); for (let i = 0; i < n; i++) if (t.dir[i] > 0) assert.ok(t.stop[i] < c[i] + 1e-9, "long stop sits below the close"); else if (t.dir[i] < 0) assert.ok(t.stop[i] > c[i] - 1e-9);
  assert.ok(X.priceActionBars(h, l, 7).length > 0); assert.ok(X.pivotPoints(h, l).length > 0); assert.ok(X.morePatterns(o, h, l, c).length > 0);
});
test("studiesExtra: a pivot is confirmed only by the bars after it, and an inside bar is inside", () => {
  const h = [1, 2, 5, 3, 2, 2, 2], l = [0, 1, 4, 2, 1, 1, 1];
  assert.deepEqual(X.pivotPoints(h, l, 2, 2).filter((p) => p.type === "high").map((p) => p.i), [2]);
  assert.deepEqual(X.priceActionBars([5, 4], [1, 2], 7), [{ i: 1, kind: "IB" }]);
  assert.deepEqual(X.liquiditySweeps([1, 1, 1, 3], [0, 0, 0, 0], [1, 1, 1, 0.9], 3), [{ i: 3, dir: -1 }]);
});

import * as A from "../engine/studiesAuto.js";
test("studiesAuto: aligned finite output and structure logic", async () => {
  const n = 600, c = [], h = [], l = [], o = [], v = [], t = [];
  let p = 100; for (let i = 0; i < n; i++) { const r = Math.sin(i / 9) * 2 + Math.sin(i / 31) * 3 + ((i * 7919) % 13 - 6) / 10; o.push(p); p = Math.max(5, p + r); c.push(p); h.push(Math.max(o[i], p) + 0.7); l.push(Math.min(o[i], p) - 0.7); v.push(1000 + ((i * 31) % 17) * 50); t.push(new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10)); }
  const m = A.mesaCycle(c); for (const k of ["period", "mama", "fama", "sine", "lead"]) assert.equal(m[k].length, n);
  assert.ok(m.mama.filter((x) => x != null).every(Number.isFinite));
  assert.equal(A.demandIndex(c, v).length, n);
  const r = A.priceVolumeRank(c, v); assert.ok(r.rank.filter((x) => x != null).every((x) => x >= 1 && x <= 4));
  const pr = A.periodRanges(t, h, l, c); assert.equal(pr.awr.length, n); assert.ok(pr.awr.at(-1) > 0);
  assert.ok(A.swings(h, l, 5).length > 4);
  assert.ok(A.volatilityCones(c).length > 3);
  assert.ok(A.dominantCycle(c, 500, 8, 120));
  for (const z of A.orderBlocks(o, h, l, c)) assert.ok(z.top >= z.bot);
  const lb = (await import("../engine/chartTools.js")).lineBreak({ time: t, close: c }); assert.ok(lb.length > 5);
});
