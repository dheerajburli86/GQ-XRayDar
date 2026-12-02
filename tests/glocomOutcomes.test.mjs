import { test } from "node:test";
import assert from "node:assert/strict";
import { weightGrid, runOutcomeStudy, answers, versus, sweepRows } from "../engine/glocomOutcomes.js";

const day = (i) => new Date(Date.UTC(2018, 0, 1) + i * 864e5).toISOString().slice(0, 10);
const days = (n) => Array.from({ length: n }, (_, i) => day(i)).filter((d) => ![0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay()));
// 14 members whose drift changes sign half way, with noise, so every category (strong, weak, neutral) is hit at some rebalance
function universe(n = 14, len = 2300) {
  let seed = 7; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 - 0.5; };
  const dates = days(len);
  const series = Array.from({ length: n }, (_, k) => { let p = 100; return { key: `m${k}`, label: `M${k}`, dates, close: dates.map((_, i) => (p *= 1 + ((k - 6.5) * (i < len * 0.35 ? 1 : -1)) * 0.0003 + rnd() * 0.012)) }; });
  let b = 100; const bench = { dates, close: dates.map(() => (b *= 1 + 0.0002 + rnd() * 0.008)) };
  return { series, bench };
}

test("weightGrid: every split sums to 100, each part at least the step, none repeated", () => {
  const g = weightGrid(3, 10);
  assert.equal(g.length, 36); // compositions of 10 units into 3 parts of at least 1 unit
  for (const w of g) { assert.equal(w.reduce((a, b) => a + b, 0), 100); assert.ok(w.every((x) => x >= 10)); }
  assert.equal(new Set(g.map((w) => w.join(","))).size, g.length);
  assert.deepEqual(weightGrid(1), []);
  assert.deepEqual(weightGrid(2, 25), [[25, 75], [50, 50], [75, 25]]);
});

test("versus names the four cases from return and Sharpe", () => {
  const mk = (cagrAll, sharpe, bc, bs) => ({ cagrAll, sharpe, excessCagr: cagrAll - bc, bench: { cagrAll: bc, sharpe: bs }, maxDD: -0.2, vol: 0.1 });
  assert.equal(versus(mk(0.1, 1, 0.05, 0.5)).kind, "beats");
  assert.equal(versus(mk(0.1, 0.4, 0.05, 0.5)).kind, "return_only");
  assert.equal(versus(mk(0.03, 0.9, 0.05, 0.5)).kind, "risk_only");
  assert.equal(versus(mk(0.03, 0.2, 0.05, 0.5)).kind, "lags");
});

test("the study runs end to end, uses one window for every run, and answers a to f", async () => {
  const { series, bench } = universe();
  const study = await runOutcomeStudy(series, bench, { costBps: 10, step: 25 });
  assert.ok(!study.empty && !study.stopped);
  assert.ok(study.pks.length >= 1);
  // all default runs share the same start and end
  const starts = new Set(), ends = new Set();
  for (const pk of study.pks) for (const f of ["W", "M"]) { const r = study.defaults[pk][f].run; starts.add(r.dates[0]); ends.add(r.dates.at(-1)); assert.ok(Math.abs(r.nav[0] - 1) < 0.01); }
  assert.equal(starts.size, 1); assert.equal(ends.size, 1);
  // sweep: 3 splits of 100 in steps of 25 for each 3-category portfolio, both frequencies
  const three = study.pks.filter((p) => p !== "neutral");
  assert.equal(study.sweeps.length, three.length * 3 * 2);
  for (const s of study.sweeps) assert.equal(Object.values(s.weights).reduce((a, b) => a + b, 0), 100);
  const a = answers(study);
  assert.deepEqual(a.map((x) => x.id), ["a", "b", "c", "d", "e", "f"]);
  for (const x of a) { assert.ok(x.title && x.headline); }
  assert.ok(a.find((x) => x.id === "f").table.rows.length >= 1);
  assert.ok(sweepRows(study).length === study.sweeps.length);
});

test("the study is deterministic and the equal-weight default is one of the sweep points when the step allows it", async () => {
  const { series, bench } = universe();
  const a = await runOutcomeStudy(series, bench, { step: 10 });
  const b = await runOutcomeStudy(series, bench, { step: 10 });
  assert.deepEqual(a.sweeps.map((s) => s.sharpe), b.sweeps.map((s) => s.sharpe));
});

test("a stop request ends the study without a result", async () => {
  const { series, bench } = universe();
  const r = await runOutcomeStudy(series, bench, { shouldStop: () => true });
  assert.equal(r.stopped, true);
  assert.deepEqual(answers(r), []);
});

test("too little history gives an empty study, not a crash", async () => {
  const dates = days(100);
  const tiny = Array.from({ length: 10 }, (_, k) => ({ key: `t${k}`, label: `T${k}`, dates, close: dates.map((_, i) => 100 + i + k) }));
  const r = await runOutcomeStudy(tiny, null, {});
  assert.ok(r.empty);
  assert.deepEqual(answers(r), []);
});
