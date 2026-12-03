import test from "node:test";
import assert from "node:assert/strict";
import { comboPred, patternOccurrences, runPatternLibrary, builtInLibrary, patternError } from "../engine/patternLibrary.js";

const bars = (closes) => ({ time: closes.map((_, i) => new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10)), open: closes, high: closes, low: closes, close: Float64Array.from(closes), volume: closes.map(() => 1) });

test("ALL / ANY / NOT combine per candle; null while warming up", () => {
  const c = Array.from({ length: 30 }, (_, i) => 10 + (i % 10));
  const above = { conds: [{ rule: "price_above", params: { price: 15 } }], join: "all" };
  assert.deepEqual(comboPred(above, c).slice(0, 10), c.slice(0, 10).map((v) => v > 15));
  const both = { conds: [{ rule: "price_above", params: { price: 12 } }, { rule: "price_below", params: { price: 16 } }], join: "all" };
  assert.deepEqual(comboPred(both, c).slice(0, 10), c.slice(0, 10).map((v) => v > 12 && v < 16));
  const either = { ...both, join: "any" };
  assert.ok(comboPred(either, c).every((v) => v === true));
  const not = { conds: [{ rule: "price_above", params: { price: 15 }, not: true }], join: "all" };
  assert.deepEqual(comboPred(not, c).slice(0, 10), c.slice(0, 10).map((v) => !(v > 15)));
  const rsi = { conds: [{ rule: "rsi_cross_below", params: { level: 30 } }], join: "all" };
  assert.equal(comboPred(rsi, c)[3], null);
});

test("occurrences are edges; entry is the next close; returns measured forward", () => {
  const c = [1, 1, 3, 3, 1, 3, 3, 3, 3, 3, 3, 3];
  const p = { id: "x", conds: [{ rule: "price_above", params: { price: 2 } }], join: "all", dir: 1 };
  assert.deepEqual(patternOccurrences(p, c), [2, 5]);
  const [r] = runPatternLibrary(new Map([["a", bars(c)]]), [p], { tf: "D", recentBars: 2 });
  assert.equal(r.occurrences, 2);
  const t2 = r.trades.find((t) => t.date === bars(c).time[2]);
  assert.equal(t2.entry, 3);
  assert.equal(t2.entryDate, bars(c).time[3]);
  assert.equal(t2.ret["1W"], 0); // close[3+5]=3 vs entry 3
  assert.equal(r.activeNow.length, 0);
});

test("built-in library is valid and an invalid pattern is reported", () => {
  for (const p of builtInLibrary()) assert.equal(patternError(p), null, p.id);
  assert.match(patternError({ conds: [] }), /at least one/);
  assert.match(patternError({ conds: [{ rule: "nope" }] }), /Unknown/);
});

test("chart-pattern replay has no look-ahead: later candles never change earlier occurrences", async () => {
  const { replayChartPatterns } = await import("../engine/patternLibrary.js");
  let x = 100, s = 7; const c = [];
  for (let i = 0; i < 900; i++) { s = (s * 9301 + 49297) % 233280; x *= 1 + (s / 233280 - 0.5) * 0.05; c.push(x); }
  const mk = (k) => { const b = bars(c.slice(0, k)); b.high = b.close.map((v) => v * 1.01); b.low = b.close.map((v) => v * 0.99); return b; };
  const full = replayChartPatterns(mk(900), { step: 1 }), part = replayChartPatterns(mk(600), { step: 1 });
  let total = 0;
  for (const [k, ix] of full) { const early = ix.filter((i) => i < 600); total += early.length; assert.deepEqual(part.get(k) || [], early, k); }
  for (const [k, ix] of part) assert.deepEqual(ix, (full.get(k) || []).filter((i) => i < 600), k);
  assert.ok(total > 0);
});
