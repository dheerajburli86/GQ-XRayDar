import test from "node:test";
import assert from "node:assert/strict";
import { overlaySpecs, overlayScale } from "../src/lib/overlayPanes.js";

const line = (n) => ({ type: "line", data: Array.from({ length: n }, (_, i) => ({ time: i + 1, value: i })), options: { color: "#fff", title: "RSI", lastValueVisible: true } });
test("every pane becomes lines on the price chart, each on its own hidden scale", () => {
  const out = overlaySpecs([
    { key: "rsi", title: "RSI (14)", specs: [line(5)] },
    { key: "macd", title: "MACD", specs: [{ ...line(5), type: "histogram" }, line(5)] },
  ]);
  assert.equal(out.length, 3);
  assert.equal(new Set(out.map((s) => s.options.priceScaleId)).size, 2, "one scale per indicator");
  assert.deepEqual(out.filter((s) => s.options.priceScaleId === "ov:macd").length, 2, "an indicator's lines share its scale");
  for (const s of out) { assert.equal(s.options.lastValueVisible, false); assert.equal(s.scale.visible, false); assert.ok(s.name); }
});
test("a histogram stays in the bottom quarter, a line uses the full height", () => {
  assert.deepEqual(overlayScale("histogram").scaleMargins, { top: 0.75, bottom: 0 });
  assert.ok(overlayScale("line").scaleMargins.top < 0.2);
});
test("an empty pane adds nothing and the data is not changed", () => {
  const sp = line(3);
  const before = JSON.stringify(sp.data);
  assert.equal(overlaySpecs([{ key: "x", title: "x", specs: [{ ...sp, data: [] }] }]).length, 0);
  overlaySpecs([{ key: "rsi", title: "RSI", specs: [sp] }]);
  assert.equal(JSON.stringify(sp.data), before);
  assert.deepEqual(overlaySpecs(null), []);
});
