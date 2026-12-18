import { test } from "node:test";
import assert from "node:assert/strict";
import { orderPanes, moveKey } from "../src/lib/paneOrder.js";
import { keepWhatIf } from "../engine/whatif.js";
import { studyOverlays } from "../src/lib/chartOverlays.js";

const keys = (l) => l.map((p) => p.key);
test("RSI of RSI sits below the RSI pane, whichever came first", () => {
  assert.deepEqual(keys(orderPanes([{ key: "rsi2" }, { key: "stoch" }, { key: "avg-rsi" }])), ["stoch", "avg-rsi", "rsi2"]);
  assert.deepEqual(keys(orderPanes([{ key: "rsi" }, { key: "rsi2" }, { key: "adx" }])), ["rsi", "rsi2", "adx"]);
  assert.deepEqual(keys(orderPanes([{ key: "rsi2" }, { key: "adx" }])), ["rsi2", "adx"]); // no RSI pane: nothing to sit below
});
test("a person's order wins, new panes follow, unknown saved keys are ignored; a move is one step", () => {
  const p = [{ key: "a" }, { key: "b" }, { key: "c" }];
  assert.deepEqual(keys(orderPanes(p, ["c", "gone", "a"])), ["c", "a", "b"]);
  assert.deepEqual(moveKey(["a", "b", "c"], "c", -1), ["a", "c", "b"]);
  assert.deepEqual(moveKey(["a", "b", "c"], "a", -1), ["a", "b", "c"]);
  assert.deepEqual(moveKey(["a", "b", "c"], "c", 1), ["a", "b", "c"]);
});
test("RSI of RSI is drawn once, and as one pane", () => {
  const n = 300, time = [...Array(n)].map((_, i) => new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10));
  let q = 100; const close = time.map((_, i) => (q += Math.sin(i / 7) * 2 + ((i * 37) % 5 - 2) * 0.3));
  const b = { time, open: close, high: close.map((x) => x + 1), low: close.map((x) => x - 1), close, volume: close.map(() => 1000) };
  const o = studyOverlays(b, { rsi: { on: true }, rsi2: { on: true } }, "D");
  assert.equal(o.panes.filter((x) => x.key === "rsi2").length, 1);
  assert.deepEqual(o.panes.map((x) => x.key).filter((k) => k === "rsi" || k === "rsi2"), ["rsi", "rsi2"]);
});
test("saved what-if prices stay until the actual price arrives", () => {
  const e = [{ date: "2026-12-17", close: 101, base: "2026-12-16" }, { date: "2026-12-18", close: 103, base: "2026-12-16" }, { date: "2026-12-16", close: 99, base: "2026-12-16" }];
  assert.equal(keepWhatIf(e, "2026-12-16").length, 3); // nothing new in the data yet
  assert.deepEqual(keepWhatIf(e, "2026-12-17").map((x) => x.date), ["2026-12-18"]); // the 17th is real now, and the old same-day replace is retired too
  assert.equal(keepWhatIf(e, "2026-12-18").length, 0);
  assert.equal(keepWhatIf([{ date: "2026-12-17", close: 1 }], "2026-12-30").length, 1); // no base recorded: never retired by guess
});

import { syncLiveLines } from "../src/lib/liveLines.js";
test("live price and previous close lines are created once, updated in place, removed when the market closes", () => {
  const made = [], removed = [];
  const series = { createPriceLine: (o) => { const l = { o: { ...o }, applyOptions(n) { this.o = { ...this.o, ...n }; } }; made.push(l); return l; }, removePriceLine: (l) => removed.push(l) };
  const h = {};
  syncLiveLines(h, series, { price: 105, prevClose: 100, live: true });
  assert.equal(made.length, 2); assert.equal(made[0].o.title, "Live"); assert.equal(made[0].o.color, "#16a34a"); assert.equal(made[1].o.title, "Prev close");
  syncLiveLines(h, series, { price: 95, prevClose: 100, live: true });
  assert.equal(made.length, 2); assert.equal(made[0].o.price, 95); assert.equal(made[0].o.color, "#dc2626"); // moved below the previous close: red, same line
  syncLiveLines(h, series, { price: 95, prevClose: 100, live: false });
  assert.equal(made[0].o.title, "Delayed");
  syncLiveLines(h, series, null);
  assert.equal(removed.length, 2);
  const s2 = { createPriceLine: () => ({ applyOptions() {} }), removePriceLine() {} };
  syncLiveLines(h, s2, { price: 1, prevClose: null, live: true }); // a rebuilt chart (new series) gets fresh lines
  assert.deepEqual(Object.keys(h.lines), ["live"]);
});

test("an RSI whose input is another RSI sits BELOW the base RSI (18 Dec 2026)", () => {
  const panes = [{ key: "rsi~b", chain: "rsi" }, { key: "macd" }, { key: "rsi" }];
  assert.deepEqual(orderPanes(panes).map((p) => p.key), ["macd", "rsi", "rsi~b"]);
});

import { indicatorSources } from "../src/lib/indicatorSources.js";
test("moving-average input: only Price until an indicator is on the chart, then that indicator", () => {
  assert.deepEqual(indicatorSources({}, ""), []);
  assert.deepEqual(indicatorSources({ ma: { on: true } }, "ma"), []);
  assert.deepEqual(indicatorSources({ rsi: { on: true } }, ""), [["rsi", "RSI"]]);
  assert.deepEqual(indicatorSources({ rsi: { on: true }, "rsi~x": { on: true, params: { source: "rsi" } } }, "").map((x) => x[0]), ["rsi", "rsi2"]);
  assert.deepEqual(indicatorSources({ rsi: { on: true } }, "rsi"), []); // an RSI cannot be built on itself
});
