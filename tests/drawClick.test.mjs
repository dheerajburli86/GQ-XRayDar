import { test } from "node:test";
import assert from "node:assert/strict";
import { drawClickHandler, DRAW_HINTS } from "../src/lib/drawClick.js";
import { lineDrawings } from "../src/lib/chartOverlays.js";
import { DRAW_TOOLS } from "../engine/drawings.js";
const run = (tool, clicks, answers = []) => {
  const out = [], h = drawClickHandler({ toolRef: { current: tool }, onDrawRef: { current: (d) => out.push(d) }, pending: { current: [] }, getSeries: () => ({ coordinateToPrice: (y) => y }), ask: () => answers.shift() ?? "" });
  for (const [time, y] of clicks) h({ time, point: { x: 1, y } });
  return out;
};
test("every tool has a hint and places a shape after its own number of clicks", () => {
  const pts = [["2026-01-01", 10], ["2026-01-05", 12], ["2026-01-08", 14]];
  for (const t of DRAW_TOOLS) {
    assert.ok(DRAW_HINTS[t.value], `hint for ${t.value}`);
    const got = run(t.value, pts.slice(0, t.clicks || 2), ["text", "red"]);
    assert.equal(got.length, 1, t.value); assert.equal(got[0].type, t.value);
  }
  assert.equal(run("none", pts).length, 0);
});
test("lines drawn on daily candles sit on weekly ones; hidden ones stay away", () => {
  const b = { time: ["2026-01-02", "2026-01-09", "2026-01-16"] };
  const r = lineDrawings(b, [{ type: "trend", a: { time: "2026-01-02", price: 1 }, b: { time: "2026-01-16", price: 3 } }, { type: "hline", a: { time: "2026-01-02", price: 5 } }, { type: "hline", hidden: true, a: { price: 6 } },
    { type: "channel", a: { time: "2026-01-02", price: 1 }, b: { time: "2026-01-16", price: 3 }, c: { time: "2026-01-09", price: 4 } }, { type: "note", a: { time: "2026-01-09", price: 1 }, text: "x" }]);
  assert.equal(r.levels.length, 1); assert.equal(r.markers[0].time, "2026-01-09"); assert.equal(r.price.length, 3);
  assert.deepEqual(r.price[2].data.map((x) => x.value), [3, 5]);
});
