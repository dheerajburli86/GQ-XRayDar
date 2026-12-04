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
