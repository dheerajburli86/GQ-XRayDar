import test from "node:test";
import assert from "node:assert/strict";
import { indexAtOrBefore, cutAt, levelReadings, breadthReadings, leadersAt, stockAt, peAt, marketAt, afterwards } from "../engine/timeMachine.js";

const days = (n, start = "2024-01-01") => Array.from({ length: n }, (_, i) => new Date(Date.parse(start) + i * 864e5).toISOString().slice(0, 10));
const series = (n, f) => { const dates = days(n); return { dates, level: dates.map((_, i) => f(i)), pct50: dates.map((_, i) => 40 + (i % 20)), pct200: dates.map(() => 50), newHigh: dates.map(() => 3), newLow: dates.map(() => 1), adLine: dates.map((_, i) => i) }; };

test("indexAtOrBefore finds the last date not after the target", () => {
  const d = ["2024-01-01", "2024-01-03", "2024-01-05"];
  assert.equal(indexAtOrBefore(d, "2024-01-04"), 1); assert.equal(indexAtOrBefore(d, "2023-12-31"), -1); assert.equal(indexAtOrBefore(d, "2025-01-01"), 2);
});

test("no hindsight: changing every later value does not change the answer", () => {
  const a = series(600, (i) => 100 + i * 0.1), b = series(600, (i) => (i <= 400 ? 100 + i * 0.1 : 5));
  const bb = { ...b, pct50: b.dates.map((_, i) => (i <= 400 ? 40 + (i % 20) : 99)), newHigh: b.dates.map((_, i) => (i <= 400 ? 3 : 999)) };
  const date = a.dates[400];
  const x = marketAt({ index: a, ew: a, breadth: a, sectors: [{ name: "X", series: a }], industries: [] }, date);
  const y = marketAt({ index: b, ew: b, breadth: bb, sectors: [{ name: "X", series: b }], industries: [] }, date);
  assert.deepEqual(x, y);
});

test("look-backs go by calendar, as of the date", () => {
  const s = series(500, (i) => 100 + i);
  const r = levelReadings(s, s.dates[400]);
  assert.equal(r.asOf, s.dates[400]);
  assert.ok(Math.abs(r.ret1W - ((100 + 400) / (100 + 393) - 1) * 100) < 1e-9);   // 7 calendar days back
  assert.equal(r.stale, null);
});

test("a series that ended before the date is flagged stale and a dead sector is not a leader", () => {
  const dead = series(100, (i) => 100 + i), alive = series(500, (i) => 100 + i * 2);
  const r = levelReadings(dead, alive.dates[400]);
  assert.equal(r.stale, dead.dates[99]);
  const L = leadersAt([{ name: "dead", series: dead }, { name: "alive", series: alive }], alive.dates[400], 63);
  assert.equal(L.n, 1); assert.equal(L.leaders[0].name, "alive");
});

test("stock lookup uses only bars up to the date; 52W range needs enough history", () => {
  const time = days(400), close = time.map((_, i) => 100 + i);
  const b = { time, close, volume: close.map(() => 10) };
  const s = stockAt(b, time[300]);
  assert.equal(s.close, 400); assert.equal(s.fromHigh52, 0); assert.ok(s.ret3M > 0);
  assert.equal(stockAt(b, "2000-01-01"), null);
  assert.equal(stockAt({ time: time.slice(0, 50), close: close.slice(0, 50) }, time[49]).fromHigh52, null);
});

test("P/E never reads a later point; reveal is separate", () => {
  const pe = { time: ["2024-01-01", "2024-02-01"], pe: [10, 20], estimated: true };
  assert.equal(peAt(pe, "2024-01-15").pe, 10); assert.equal(peAt(pe, "2023-01-01"), null); assert.equal(peAt(pe, "2024-01-15").estimated, true);
  const s = series(500, (i) => 100 + i);
  const w = afterwards(s, s.dates[100]);
  assert.ok(w[30] > 0);
  assert.equal(afterwards(s, s.dates[499])[7], null);
  assert.equal(breadthReadings(s, "1999-01-01"), null);
});
