import test from "node:test";
import assert from "node:assert/strict";
import { EXTRA, TIERS } from "../engine/indicatorCatalog2.js";
import { STUDIES } from "../engine/studies.js";
import { positionSize, riskReward, atrStop, kelly, expectancy, recoveryGain } from "../engine/riskTools.js";

test("every extra indicator points at a real study and a known tier", () => {
  const keys = new Set(STUDIES.map((s) => s.key));
  for (const a of EXTRA) for (const i of a.items) {
    assert.ok(TIERS.includes(i.tier), i.name);
    if (i.study) assert.ok(keys.has(i.study), `${i.name}: ${i.study}`);
    assert.ok(i.study || i.builtin || i.pages || i.note, i.name);
  }
  for (const k of ["zlema", "alma", "mcginley", "vwma", "smma", "t3", "accel", "qstick", "stc", "smi", "connors", "nvipvi", "vzo", "udvol", "chaikinVol", "zscore", "starc", "stderr", "adr", "volratio", "structure", "fvg"]) assert.ok(keys.has(k), k);
});

test("risk calculators", () => {
  const p = positionSize({ capital: 100000, riskPct: 1, entry: 100, stop: 95 });
  assert.equal(p.shares, 200); assert.equal(p.riskAmount, 1000);
  const r = riskReward({ entry: 100, stop: 95, target: 115 });
  assert.equal(r.side, "long"); assert.equal(r.ratio, 3); assert.ok(Math.abs(r.breakEvenWinRate - 0.25) < 1e-9);
  assert.equal(riskReward({ entry: 100, stop: 105, target: 90 }).side, "short");
  assert.equal(atrStop({ entry: 100, atr: 2, mult: 2 }).stop, 96);
  assert.ok(Math.abs(kelly({ winRate: 0.5, payoff: 2 }).full - 0.25) < 1e-9);
  assert.equal(kelly({ winRate: 0.3, payoff: 1 }).edge, false);
  assert.ok(Math.abs(expectancy({ winRate: 0.4, payoff: 2 }) - 0.2) < 1e-9);
  assert.ok(Math.abs(recoveryGain(50) - 100) < 1e-9);
  assert.equal(positionSize({ capital: 1, riskPct: 1, entry: 5, stop: 5 }), null);
});
