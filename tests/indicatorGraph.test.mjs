import test from "node:test";
import assert from "node:assert/strict";
import { listInputs, makeResolver, dependsOn, dependentsOf, removeWithDependents, refOf, describeInput } from "../engine/indicatorGraph.js";
import { rsi, macd } from "../engine/indicators.js";
import { movingAverage } from "../engine/studies.js";

const close = Array.from({ length: 300 }, (_, i) => 100 + 10 * Math.sin(i / 7) + i * 0.05 + ((i * 37) % 11) / 5);
const price = { close };
const S = (o) => o;

test("numbered, named inputs: RSI 1, RSI 2 on RSI 1, MACD outputs separate", () => {
  const st = S({ rsi: { on: true }, "rsi~a": { on: true, params: { n: 9, source: refOf("rsi", "value") } }, macd: { on: true } });
  const names = listInputs(st, "").map((x) => x.label);
  assert.ok(names.includes("Close") && names.includes("Volume") === false);
  assert.ok(names.includes("RSI 1 — Close (14)"));
  assert.ok(names.includes("RSI 2 — RSI 1 (9)"));
  assert.ok(names.includes("MACD 1 — Histogram") && names.includes("MACD 1 — Signal Line") && names.includes("MACD 1 — MACD Line"));
});
test("a chain computes in order and matches direct calls", () => {
  const st = S({ rsi: { on: true }, "rsi~a": { on: true, params: { n: 9, source: refOf("rsi", "value") } }, "rsi~b": { on: true, params: { n: 5, source: refOf("rsi~a", "value") } } });
  const get = makeResolver(st, price);
  const r1 = rsi(close, 14), r2 = rsi(r1, 9), r3 = rsi(r2, 5);
  assert.deepEqual(get(refOf("rsi~b", "value")), r3);
  assert.deepEqual(get(refOf("rsi~a", "value")), r2);
});
test("MACD of RSI takes a chosen component; a moving average takes the histogram", () => {
  const st = S({ rsi: { on: true }, "macd": { on: true, params: { source: refOf("rsi", "value") } }, mas: [{ id: "q", kind: "SMA", n: 10, source: refOf("macd", "hist") }] });
  const get = makeResolver(st, price);
  const m = macd(rsi(close, 14), 12, 26, 9);
  assert.deepEqual(get(refOf("macd", "hist")), m.hist);
  assert.deepEqual(get(refOf("ma:q", "value")), movingAverage("SMA", m.hist, 10));
});
test("changing RSI 2's period leaves RSI 1 and an unrelated RSI alone; changing RSI 1 changes the chain", () => {
  const base = { rsi: { on: true }, "rsi~a": { on: true, params: { n: 9, source: refOf("rsi", "value") } }, "rsi~z": { on: true, params: { n: 21 } } };
  const g1 = makeResolver(base, price), g2 = makeResolver({ ...base, "rsi~a": { on: true, params: { n: 20, source: refOf("rsi", "value") } } }, price);
  assert.deepEqual(g1(refOf("rsi", "value")), g2(refOf("rsi", "value")));
  assert.deepEqual(g1(refOf("rsi~z", "value")), g2(refOf("rsi~z", "value")));
  assert.notDeepEqual(g1(refOf("rsi~a", "value")), g2(refOf("rsi~a", "value")));
  const g3 = makeResolver({ ...base, rsi: { on: true, params: { n: 5 } } }, price);
  assert.notDeepEqual(g1(refOf("rsi~a", "value")), g3(refOf("rsi~a", "value")));
  assert.deepEqual(g1(refOf("rsi~z", "value")), g3(refOf("rsi~z", "value")));
});
test("circular input is refused and cannot hang", () => {
  const st = S({ rsi: { on: true, params: { source: refOf("rsi~a", "value") } }, "rsi~a": { on: true, params: { source: refOf("rsi", "value") } } });
  assert.equal(makeResolver(st, price)(refOf("rsi", "value")), null);
  const ok = S({ rsi: { on: true }, "rsi~a": { on: true, params: { source: refOf("rsi", "value") } } });
  assert.ok(!listInputs(ok, "rsi").some((x) => x.value === refOf("rsi~a", "value")), "RSI 1 cannot be built on RSI 2, which reads RSI 1");
  assert.ok(listInputs(ok, "rsi~a").some((x) => x.value === refOf("rsi", "value")));
});
test("delete warns about dependents and can take them with it", () => {
  const st = S({ rsi: { on: true }, "rsi~a": { on: true, params: { source: refOf("rsi", "value") } }, "rsi~b": { on: true, params: { source: refOf("rsi~a", "value") } }, macd: { on: true }, mas: [{ id: "m", kind: "EMA", n: 5, source: refOf("rsi", "value") }] });
  assert.deepEqual(dependentsOf(st, "rsi").map((i) => i.key).sort(), ["ma:m", "rsi~a", "rsi~b"]);
  assert.ok(dependsOn(st, "rsi~b", "rsi"));
  assert.deepEqual(dependentsOf(st, "macd"), []);
  const r = removeWithDependents(st, "rsi");
  assert.deepEqual(Object.keys(r.studies).sort(), ["macd", "mas"]);
  assert.equal(r.studies.mas.length, 0);
});
test("deep chains work (no depth limit) and a removed parent gives null", () => {
  const st = { rsi: { on: true } };
  let prev = refOf("rsi", "value");
  for (let i = 0; i < 8; i++) { st[`rsi~c${i}`] = { on: true, params: { n: 7, source: prev } }; prev = refOf(`rsi~c${i}`, "value"); }
  assert.equal(makeResolver(st, price)(prev).length, close.length);
  delete st.rsi;
  assert.equal(makeResolver(st, price)(prev), null);
  assert.equal(describeInput({ rsi: { on: true } }, refOf("rsi", "value")), "RSI 1");
});

import { studyOverlays } from "../src/lib/chartOverlays.js";
const bars = (() => { const t = [], o = [], h = [], l = [], v = []; for (let i = 0; i < 300; i++) { t.push(new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10)); o.push(close[i]); h.push(close[i] + 1); l.push(close[i] - 1); v.push(1000); } return { time: t, open: o, high: h, low: l, close, volume: v }; })();
test("chart: RSI 2 on RSI 1 gets its own pane; RSI 1 unchanged by it", () => {
  const solo = studyOverlays(bars, { rsi: { on: true } }, "D");
  const both = studyOverlays(bars, { rsi: { on: true }, "rsi~a": { on: true, params: { n: 9, source: refOf("rsi", "value") } } }, "D");
  assert.equal(both.panes.length, 2);
  assert.deepEqual(both.panes[0].specs[0].data, solo.panes[0].specs[0].data);
  assert.match(both.panes[1].title, /RSI 1/);
});
test("chart: second RSI can join the first one's panel", () => {
  const o = studyOverlays(bars, { rsi: { on: true }, "rsi~a": { on: true, join: "rsi", params: { n: 9, source: refOf("rsi", "value") } } }, "D");
  assert.equal(o.panes.length, 1);
  assert.ok(o.panes[0].specs.length >= 2);
});
test("chart: a moving average of MACD histogram lands on the MACD panel; hidden indicator keeps feeding", () => {
  const o = studyOverlays(bars, { macd: { on: true }, mas: [{ id: "q", kind: "SMA", n: 10, source: refOf("macd", "hist") }] }, "D");
  assert.equal(o.panes.length, 1);
  assert.ok(o.panes[0].specs.some((x) => x.options?.title === "SMA 10"));
  const h = studyOverlays(bars, { rsi: { on: true, hidden: true }, "rsi~a": { on: true, params: { source: refOf("rsi", "value") } } }, "D");
  assert.equal(h.panes.length, 1);
  assert.equal(h.panes[0].key, "rsi~a");
  const p = studyOverlays(bars, { rsi: { on: true, display: "price" } }, "D");
  assert.equal(p.panes[0].overlay, true);
});
