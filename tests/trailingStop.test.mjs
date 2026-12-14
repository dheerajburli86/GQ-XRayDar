import { test } from "node:test";
import assert from "node:assert/strict";
import { trailingStop, tslConfig, holdingStart, effectiveTsl, describeTsl } from "../engine/trailingStop.js";

const days = (prices) => ({ time: prices.map((_, i) => `2026-01-${String(i + 1).padStart(2, "0")}`), close: prices, high: prices, low: prices });

test("the note's 10% example: 100 -> 150 moves the stop to 135; 145 keeps it; 135 triggers the exit", () => {
  const b = days([100, 110, 120, 130, 140, 150, 145, 135, 130]);
  const r = trailingStop(b, { start: "2026-01-01", entry: 100, config: { method: "pct", pct: 10 } });
  assert.deepEqual(r.series.slice(0, 7).map((x) => +x.stop.toFixed(2)), [90, 99, 108, 117, 126, 135, 135]);
  assert.equal(r.status, "triggered");
  assert.deepEqual(r.trigger, { date: "2026-01-08", price: 135, stop: 135 });
  assert.equal(r.stop, 135); // frozen once triggered
});

test("the stop never moves down, for every method", () => {
  const p = [100, 104, 99, 108, 101, 112, 95, 118, 110, 125, 120, 130, 122, 128];
  const b = { time: p.map((_, i) => `2026-02-${String(i + 1).padStart(2, "0")}`), close: p, high: p.map((x) => x * 1.01), low: p.map((x) => x * 0.99) };
  for (const method of ["pct", "amount", "atr", "ma", "supertrend", "swing"]) {
    const r = trailingStop(b, { start: "2026-02-01", entry: 100, config: { method, pct: 5, amount: 6, atrN: 3, atrMult: 1.5, maN: 3, stN: 3, stMult: 1, swingN: 1 } });
    let prev = -Infinity;
    for (const x of r.series) { if (x.stop == null) continue; assert.ok(x.stop >= prev - 1e-9, `${method} moved down on ${x.date}`); prev = x.stop; }
  }
});

test("ATR and fixed-amount levels match the note's formulas; a swing low is used only once confirmed", () => {
  const flat = { time: ["2026-03-01", "2026-03-02", "2026-03-03"], close: [200, 200, 200], high: [202.5, 202.5, 202.5], low: [197.5, 197.5, 197.5] };
  const a = trailingStop(flat, { start: "2026-03-01", entry: 200, config: { method: "atr", atrN: 1, atrMult: 3 } });
  assert.equal(a.stop, 200 - 5 * 3); // highest 200, ATR 5, x3 = 185
  const f = trailingStop(days([200]), { start: "2026-01-01", entry: 200, config: { method: "amount", amount: 10 } });
  assert.equal(f.stop, 190);
  // swing low at day 3 (90) is confirmed only on day 5 (two bars later with swingN = 2)
  const sw = trailingStop(days([100, 95, 90, 96, 99, 101]), { start: "2026-01-01", config: { method: "swing", swingN: 2 } });
  assert.equal(sw.series[3].stop, null);
  assert.equal(sw.series[4].stop, 90);
});

test("manual override sets the stop on its date, then it trails up again", () => {
  const r = trailingStop(days([100, 110, 120, 125, 130]), { start: "2026-01-01", entry: 100, config: { method: "pct", pct: 10 }, manual: [{ date: "2026-01-03", price: 100 }] });
  assert.equal(r.series[2].stop, 100);
  assert.equal(r.series[3].stop, 112.5);
});

test("intraday basis triggers on the low; no data before the start; config cleaning", () => {
  const b = { time: ["2026-04-01", "2026-04-02", "2026-04-03"], close: [100, 101, 100], high: [100, 105, 101], low: [100, 100, 92] };
  const r = trailingStop(b, { start: "2026-04-01", entry: 100, config: { method: "pct", pct: 5, basis: "intraday" } });
  assert.equal(r.status, "triggered");
  assert.equal(r.trigger.date, "2026-04-03");
  assert.equal(trailingStop(b, { start: "2027-01-01" }).status, "none");
  assert.deepEqual([tslConfig({ pct: "" }).pct, tslConfig({ maN: 0 }).maN, tslConfig({ method: "nope" }).method], [10, 1, "pct"]);
  assert.match(describeTsl({ method: "atr", atrMult: 3, atrN: 14 }), /3 × ATR\(14\)/);
});

test("holding period and which rule applies", () => {
  const txs = [{ ref: "s:a", type: "buy", date: "2025-01-02", qty: 10 }, { ref: "s:a", type: "sell", date: "2025-06-01", qty: 10 }, { ref: "s:a", type: "buy", date: "2025-09-01", qty: 5 }];
  assert.equal(holdingStart(txs, "s:a"), "2025-09-01");
  assert.equal(holdingStart([...txs, { ref: "s:a", type: "sell", date: "2025-10-01", qty: 5 }], "s:a"), null);
  const tsl = { enabled: true, default: { method: "pct", pct: 8 }, holdings: { "s:b": { enabled: true, config: { method: "ma", maN: 50 } }, "s:c": { enabled: false } } };
  assert.equal(effectiveTsl(tsl, "s:a").config.pct, 8);
  assert.equal(effectiveTsl(tsl, "s:b").config.method, "ma");
  assert.equal(effectiveTsl(tsl, "s:c"), null);
  assert.equal(effectiveTsl({ enabled: false }, "s:a"), null);
});
