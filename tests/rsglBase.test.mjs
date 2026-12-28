import test from "node:test";
import assert from "node:assert/strict";
import { parseBase, joinWeeks } from "../server/lib/rsglBase.mjs";
import * as R from "../engine/rsGloLoc.js";
test("weekly history files: read by column name, then our weeks after the last one", () => {
  const { scopes } = parseBase('\uFEFFdate,market,level,group,rank,groups_rated,band,band_code,score,stocks,ret_1w,ret_6m,ret_1y,pctile_1w,pctile_6m,pctile_1y\n2026-12-11,India,sector,"A, B",1,2,US 60 60,2,80,5,0.01,0.1,0.2,1,0.9,0.8\n2026-12-18,India,sector,"A, B",,2,Not ranked,,,2,0.02,,,,,\n');
  const b = scopes["C:India|sector"]; assert.deepEqual(b.dates, ["2026-12-11", "2026-12-18"]); assert.deepEqual(b.groups["A, B"].p6m, [0.9, null]);
  const g = (w) => ({ w, p6m: w, p1y: w, label: w.map(() => "x"), n: w.map(() => 9) });
  const j = joinWeeks(b, { dates: ["2026-12-18", "2026-12-25"], groups: { "A, B": g([9, 0.5]), New: g([8, 0.7]) } });
  assert.deepEqual(j.dates, ["2026-12-11", "2026-12-18", "2026-12-25"]); assert.deepEqual(j.groups["A, B"].w, [0.01, 0.02, 0.5]); assert.deepEqual(j.groups.New.n, [0, 0, 9]);
  assert.throws(() => parseBase("a,b\n1,2"), /no column/);
});
test("before the first signal the back-test holds all rated groups equally", () => {
  const T = 6, d = Array.from({ length: T }, (_, i) => new Date(Date.parse("2010-01-08") + i * 7 * 864e5).toISOString().slice(0, 10)), g = (x) => ({ w: Array(T).fill(x), p6m: Array(T).fill(0.5), p1y: Array(T).fill(0.5), label: Array(T).fill("Neutral 40 60"), n: Array(T).fill(9) });
  const bt = R.layer1Backtest(R.layer1Universe({ dates: d, groups: { A: g(0.02), B: g(0) } }));
  assert.ok(Math.abs(bt[0].gross - 0.01) < 1e-12); assert.equal(bt[0].turnover, 0.5); assert.equal(bt[1].turnover, 0);
});
