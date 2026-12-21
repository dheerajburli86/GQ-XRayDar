import test from "node:test";
import assert from "node:assert/strict";
import { mergePanes } from "../src/lib/overlayPanes.js";

const pane = (key, extra = {}) => ({ key, title: key.toUpperCase(), specs: [{ type: "line", data: [{ time: "2026-01-01", value: 1 }], options: { color: "#fff" } }], ...extra });

test("shared mode puts every indicator in one panel; the first keeps the visible scale, the rest get their own hidden scale", () => {
  const out = mergePanes([pane("rsi"), pane("rsi~a"), pane("macd")], "shared");
  assert.equal(out.length, 1);
  const p = out[0];
  assert.equal(p.title, "RSI · RSI~A · MACD");
  assert.equal(p.specs.length, 3);
  assert.equal(p.specs[0].options.priceScaleId, undefined);
  assert.equal(p.specs[1].options.priceScaleId, "ov:rsi~a");
  assert.equal(p.specs[2].options.priceScaleId, "ov:macd");
  assert.equal(p.specs[2].scale.visible, false);
});

test("an indicator given its own panel stays separate; separate mode leaves every panel alone", () => {
  const out = mergePanes([pane("rsi"), pane("adx", { own: true }), pane("macd")], "shared");
  assert.deepEqual(out.map((p) => p.key), ["ind-shared", "adx"]);
  assert.equal(mergePanes([pane("rsi"), pane("macd")], "separate").length, 2);
  assert.equal(mergePanes([pane("rsi")], "shared")[0].key, "rsi");
});
