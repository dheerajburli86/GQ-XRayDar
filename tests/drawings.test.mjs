import { test } from "node:test";
import assert from "node:assert/strict";
import { geometry, alertLevels } from "../engine/drawings.js";

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} vs ${b}`);
test("Fibonacci retracement of a 100 -> 200 rise", () => {
  const g = geometry({ type: "fib", a: { i: 0, price: 100 }, b: { i: 10, price: 200 } }, 50);
  const lv = g.lines.map((l) => l.pts[0][1]);
  near(lv[0], 200); near(lv[3], 150); near(lv[4], 138.2); near(lv[6], 100);
  assert.equal(g.lines[0].pts[1][0], 50); // runs to the latest bar
  assert.equal(alertLevels({ type: "fib", a: { i: 0, price: 100 }, b: { i: 10, price: 200 } }, 50).length, 7);
});
test("Fibonacci extension from the third point", () => {
  const g = geometry({ type: "fibext", a: { i: 0, price: 100 }, b: { i: 10, price: 200 }, c: { i: 15, price: 150 } }, 30);
  near(g.lines.find((l) => l.title.startsWith("161.8%")).pts[0][1], 311.8);
});
test("pitchfork median runs from the handle through the midpoint of b and c", () => {
  const g = geometry({ type: "pitchfork", a: { i: 0, price: 100 }, b: { i: 10, price: 120 }, c: { i: 20, price: 100 } }, 40);
  const med = g.lines[0]; // handle (0,100) through (15,110): slope 2/3
  near(med.pts[1][1], 100 + (2 / 3) * 40);
  const sch = geometry({ type: "schiff", a: { i: 0, price: 100 }, b: { i: 10, price: 120 }, c: { i: 20, price: 100 } }, 40).lines[0];
  near(sch.pts[0][1], 110);
});
test("Gann fan: the 1x1 passes through b, 1x2 is twice as steep", () => {
  const g = geometry({ type: "gannfan", a: { i: 0, price: 100 }, b: { i: 10, price: 110 } }, 20);
  const one = g.lines.find((l) => l.title === "1x1"), two = g.lines.find((l) => l.title === "1x2");
  near(one.pts[1][1], 120); near(two.pts[1][1], 140);
});
test("risk / reward box and measure", () => {
  const g = geometry({ type: "rr", a: { i: 5, price: 100 }, b: { i: 6, price: 95 }, c: { i: 7, price: 115 } }, 20);
  assert.match(g.info, /Reward \/ risk 3\.00 : 1/);
  const m = geometry({ type: "measure", a: { i: 0, price: 100 }, b: { i: 20, price: 125 } }, 30);
  assert.match(m.info, /\+25\.00 \(25\.0%\) over 20 bars/);
  const tz = geometry({ type: "fibtime", a: { i: 0, price: 1 }, b: { i: 2, price: 1 } }, 30);
  assert.deepEqual(tz.marks.map((x) => x.i), [2, 4, 6, 10, 16, 26]);
});

import { annotationShape, safeColor, shade, ANNOTATIONS, DRAW_TOOLS } from "../engine/drawings.js";
test("annotations: tools registered and shapes placed", () => {
  for (const t of ANNOTATIONS) assert.ok(DRAW_TOOLS.some((x) => x.value === t));
  const x = (t) => ({ a: 10, b: 110 }[t] ?? null), y = (p) => 200 - p;
  const r = annotationShape({ type: "rect", a: { time: "b", price: 150 }, b: { time: "a", price: 100 }, color: "red", opacity: 0.4 }, x, y);
  assert.deepEqual([r.x, r.y, r.w, r.h, r.op], [10, 50, 100, 50, 0.4]); // either corner order
  const band = annotationShape({ type: "timeband", a: { time: "a" }, b: { time: "b" } }, x, y);
  assert.equal(band.kind, "band"); assert.equal(band.w, 100);
  const ar = annotationShape({ type: "arrow", a: { time: "a", price: 100 }, b: { time: "b", price: 150 }, width: 3 }, x, y);
  assert.equal(ar.head.length, 3); assert.deepEqual(ar.head[0], [110, 50]);
  assert.equal(annotationShape({ type: "rect", a: { time: "zz", price: 1 }, b: { time: "a", price: 2 } }, x, y), null); // off-screen corner
});
test("annotation colour and shading input is sanitised", () => {
  assert.equal(safeColor('red" onload="x', "#000"), "#000");
  assert.equal(safeColor("#16a34a", "#000"), "#16a34a");
  assert.equal(shade("40"), 0.4); assert.equal(shade("0.3"), 0.3); assert.equal(shade("abc"), 0.25); assert.equal(shade("250"), 1);
});

// owner's list 43: return and CAGR between two chart points
import { measureStats, measureText } from "../engine/drawings.js";
test("measureStats: total return, CAGR, dates and prices from the real closes", () => {
  const bars = { time: ["2020-01-01", "2021-01-01", "2022-01-01", "2023-01-01"], close: [100, 150, 180, 200] };
  const m = measureStats(bars, { a: { time: "2020-01-01", price: 1 }, b: { time: "2022-01-01", price: 1 } });
  assert.equal(m.startPrice, 100); assert.equal(m.endPrice, 180); assert.equal(m.startDate, "2020-01-01"); assert.equal(m.endDate, "2022-01-01");
  assert.ok(Math.abs(m.totalReturn - 0.8) < 1e-9);
  assert.ok(Math.abs(m.cagr - (Math.pow(1.8, 365.25 / 731) - 1)) < 1e-9);
  assert.equal(m.short, false);
  assert.match(measureText(m), /total return \+80\.00%/);
});
test("measureStats: either click order, a date between bars snaps to the bar before it, short windows are flagged", () => {
  const bars = { time: ["2020-01-01", "2020-01-10", "2020-01-20"], close: [10, 11, 12] };
  const m = measureStats(bars, { a: { time: "2020-01-20", price: 0 }, b: { time: "2020-01-05", price: 0 } });
  assert.equal(m.startDate, "2020-01-01"); assert.equal(m.endDate, "2020-01-20"); assert.equal(m.short, true);
  assert.equal(measureStats(bars, { a: { time: "2020-01-01" } }), null);
});
