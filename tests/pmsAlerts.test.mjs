import test from "node:test";
import assert from "node:assert/strict";
import { limitInputs, evaluateLimits, limitTransitions } from "../engine/pmsAlerts.js";

const rows = (xs) => xs.map(([ref, usd, sector]) => ({ ref, usd, sector }));

test("weights and sector weights come from value, not count", () => {
  const i = limitInputs(rows([["a", 600, "IT"], ["b", 300, "IT"], ["c", 100, "Bank"]]));
  assert.deepEqual(i.weights, [0.6, 0.3, 0.1]);
  assert.equal(Math.max(...i.sectorWeights), 0.9);
  assert.equal(i.holdings, 3);
});

test("rows with no value are ignored, an empty book gives no checks", () => {
  assert.equal(limitInputs(rows([["a", null, "IT"], ["b", 0, "IT"]])).holdings, 0);
  assert.deepEqual(evaluateLimits([]), []);
});

test("without the history figures only the checks that need nothing but holdings are evaluated", () => {
  const r = evaluateLimits(rows([["a", 60, "IT"], ["b", 40, "Bank"]]), { maxPosition: 0.5, minHoldings: 5 });
  assert.deepEqual(r.map((x) => x.key).sort(), ["maxPosition", "maxSector", "maxTop5", "minHoldings"]);
  assert.equal(r.find((x) => x.key === "maxPosition").state, "breach");
  assert.equal(r.find((x) => x.key === "minHoldings").state, "breach");
});

test("a first sight is recorded, never announced", () => {
  const res = evaluateLimits(rows([["a", 90, "IT"], ["b", 10, "Bank"]]), { maxPosition: 0.5 });
  const t = limitTransitions(res, {}, "2026-12-18");
  assert.ok(t.length > 0);
  assert.ok(t.every((x) => x.fire === false && x.prev === null));
});

test("fires once on the move into a breach, not while it stays breached", () => {
  const ok = evaluateLimits(rows([["a", 30, "IT"], ["b", 30, "Bank"], ["c", 40, "Auto"]]), { maxPosition: 0.5, minHoldings: 1, maxSector: 0.5, maxTop5: 1 });
  const bad = evaluateLimits(rows([["a", 80, "IT"], ["b", 10, "Bank"], ["c", 10, "Auto"]]), { maxPosition: 0.5, minHoldings: 1, maxSector: 0.5, maxTop5: 1 });
  const state = (rs) => Object.fromEntries(rs.map((r) => [r.key, r.state]));
  const first = limitTransitions(bad, state(ok), "2026-12-19");
  const pos = first.find((x) => x.key === "maxPosition");
  assert.equal(pos.fire, true);
  assert.match(pos.text, /80\.0%.*50\.0%/);
  assert.equal(limitTransitions(bad, state(bad), "2026-12-20").length, 0);     // still breached: silent
  const back = limitTransitions(ok, state(bad), "2026-12-21");
  assert.ok(back.every((x) => x.fire === false));                              // coming back inside is recorded, not announced
  assert.equal(limitTransitions(bad, state(ok), "2026-12-22").find((x) => x.key === "maxPosition").fire, true); // a new breach fires again
});

test("a warning does not fire", () => {
  const res = evaluateLimits(rows([["a", 47, "IT"], ["b", 53, "Bank"], ["c", 0.0001, "Auto"]]), { maxPosition: 0.58, minHoldings: 1, maxSector: 1, maxTop5: 1 });
  const w = res.find((x) => x.key === "maxPosition");
  assert.equal(w.state, "warn");
  assert.equal(limitTransitions([w], { maxPosition: "ok" }, "d")[0].fire, false);
});
