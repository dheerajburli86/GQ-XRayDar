// The owner's "List of Indicator for technical analysis software" (2026-12-04): the studies added for
// it, checked on series built to contain what each one looks for.
import test from "node:test";
import assert from "node:assert/strict";
import * as S from "../engine/studies.js";
import { studyOverlays } from "../src/lib/chartOverlays.js";

const day = (i) => new Date(Date.UTC(2020, 0, 1) + i * 86400000).toISOString().slice(0, 10);

test("ATR % is ATR over the close", () => {
  const c = Array.from({ length: 60 }, () => 100), h = c.map(() => 102), l = c.map(() => 98);
  assert.ok(Math.abs(S.atrPercent(h, l, c, 14).at(-1) - 4) < 1e-9);
});

test("TTM squeeze: on in a quiet stretch, fires when the range opens", () => {
  const c = [], h = [], l = [];
  for (let i = 0; i < 80; i++) { const x = 100 + Math.sin(i) * 0.2; c.push(x); h.push(x + 1); l.push(x - 1); }
  for (let i = 0; i < 20; i++) { const x = 100 + (i + 1) * 3; c.push(x); h.push(x + 1); l.push(x - 1); }
  const q = S.squeeze(h, l, c, 20, 2, 1.5);
  assert.equal(q.on[79], true, "quiet closes with wide candles: bands inside the channels");
  assert.ok(q.fired.slice(80).some(Boolean), "the squeeze fires once the trend starts");
});

test("relative volume uses the PRIOR n bars", () => {
  const v = [...Array(20).fill(100), 300];
  assert.equal(S.relativeVolume(v, 20).rvol.at(-1), 3);
});

test("linear regression channel fits a straight line exactly", () => {
  const c = Array.from({ length: 50 }, (_, i) => 10 + 2 * i);
  const x = S.linRegChannel(c, 50, 2);
  assert.ok(Math.abs(x.start - 10) < 1e-9 && Math.abs(x.end - 108) < 1e-9 && x.dev < 1e-9);
});

test("fractals find a lone peak and trough", () => {
  const h = [1, 2, 5, 2, 1, 2, 3], l = [0, 1, 4, 1, -3, 1, 2];
  const f = S.fractals(h, l, 2);
  assert.deepEqual(f.highs.map((x) => x.i), [2]);
  assert.deepEqual(f.lows.map((x) => x.i), [4]);
});

test("Hurst: a random walk sits near 0.5, a trend far above", () => {
  let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
  const walk = [100]; for (let i = 1; i < 600; i++) walk.push(walk[i - 1] * (1 + rnd() * 0.02));
  const trend = [100]; let d = 0; for (let i = 1; i < 600; i++) { d = 0.9 * d + rnd() * 0.004; trend.push(trend[i - 1] * (1 + 0.001 + d)); }
  const hw = S.hurst(walk, 200).at(-1), ht = S.hurst(trend, 200).at(-1);
  assert.ok(hw > 0.35 && hw < 0.7, `walk ${hw}`);
  assert.ok(ht > hw, `trend ${ht} vs walk ${hw}`);
});

test("Turtle: a close above the prior 20-bar high is a break", () => {
  const c = [...Array(25).fill(10), 12], h = c.map((x) => x + 0.5), l = c.map((x) => x - 0.5);
  const t = S.turtle(h, l, c, 20, 10);
  assert.equal(t.breakUp.at(-1), true);
  assert.equal(t.breakUp.at(-2), false);
});

test("Darvas: a confirmed box and its breakout", () => {
  const c = [];
  for (let i = 0; i < 60; i++) c.push(50 + i * 0.5);    // climb to a new high
  for (let i = 0; i < 12; i++) c.push(78 - (i % 3));    // box
  c.push(85, 86);                                       // breakout
  const h = c.map((x) => x + 0.5), l = c.map((x) => x - 0.5);
  const boxes = S.darvasBoxes(h, l, c, 3, 52);
  assert.ok(boxes.length >= 1);
  assert.equal(boxes.at(-1).broke, "up");
});

test("VCP: shrinking pullbacks near the high on falling volume", () => {
  const seg = (a, b, n) => Array.from({ length: n }, (_, i) => a + ((b - a) * (i + 1)) / n);
  const c = [...seg(50, 100, 80), ...seg(100, 80, 10), ...seg(80, 99, 15), ...seg(99, 88, 8), ...seg(88, 98, 10), ...seg(98, 93, 6), ...seg(93, 97, 6)];
  const h = c.map((x) => x * 1.002), l = c.map((x) => x * 0.998), v = c.map((_, i) => (i < c.length - 10 ? 2000 : 800));
  const x = S.vcp(h, l, c, v, { pct: 3 });
  assert.ok(x, "pattern found");
  assert.ok(x.contractions.length >= 2 && x.contractions.every((d, i) => i === 0 || d < x.contractions[i - 1]), JSON.stringify(x.contractions));
  assert.equal(x.volumeDryUp, true);
  // settings matter: demanding more contractions than exist removes it
  assert.equal(S.vcp(h, l, c, v, { pct: 3, minContractions: 6 }), null);
});

test("Wyckoff (simplified): a range after a fall is accumulation; a spring is read", () => {
  const c = [];
  for (let i = 0; i < 70; i++) c.push(200 - i * 1.4);               // prior decline
  for (let i = 0; i < 40; i++) c.push(102 + (i % 4));               // trading range 102-105
  const h = c.map((x) => x + 1), l = c.map((x) => x - 1);
  l[c.length - 8] = 96; // a low under the range that closes back inside
  const w = S.wyckoff(h, l, c, null, { rangeBars: 40 });
  assert.equal(w?.phase, "accumulation");
  assert.equal(w.event, "spring");
  assert.equal(S.wyckoff(h, l, c, null, { rangeBars: 40, trendPct: 80 }), null, "a stricter prior-move rule removes it");
});

test("relative strength family: Mansfield, RRG, beta and correlation", () => {
  const bench = Array.from({ length: 400 }, (_, i) => 100 * (1 + 0.1 * Math.sin(i / 15)));
  const twice = bench.map((x, i) => (i === 0 ? 50 : null));
  for (let i = 1; i < 400; i++) twice[i] = twice[i - 1] * (1 + 2 * (bench[i] / bench[i - 1] - 1));
  const r = S.relativeStrength(twice, bench, { betaN: 100 });
  assert.ok(Math.abs(r.beta.at(-1) - 2) < 0.05, `beta ${r.beta.at(-1)}`);
  assert.ok(r.corr.at(-1) > 0.99);
  const same = S.relativeStrength(bench, bench);
  assert.ok(Math.abs(same.mansfield.at(-1)) < 1e-9 && Math.abs(same.rrgRatio.at(-1) - 100) < 1e-9);
});

test("chart: detectors draw when the pattern is there, and the comparison studies explain what they need", () => {
  const c = []; for (let i = 0; i < 70; i++) c.push(200 - i * 1.4); for (let i = 0; i < 40; i++) c.push(102 + (i % 4));
  const b = { time: c.map((_, i) => day(i)), open: c, high: c.map((x) => x + 1), low: c.map((x) => x - 1), close: c, volume: c.map(() => 1000) };
  const w = studyOverlays(b, { wyckoff: { on: true, params: { range: 40 } } }, "D");
  assert.ok(w.price.length === 2 && /accumulation/.test(w.notes.join(" ")));
  const rs = studyOverlays(b, { mansfield: { on: true } }, "D");
  assert.ok(rs.panes.length === 0 && /Compare with/.test(rs.notes.join(" ")));
});
