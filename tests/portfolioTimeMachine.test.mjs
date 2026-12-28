import test from "node:test";
import assert from "node:assert/strict";
import { portfolioAt, holdThenReveal, cutTxs } from "../engine/portfolioTimeMachine.js";

const days = (n, start = "2024-01-01") => Array.from({ length: n }, (_, i) => new Date(Date.parse(start) + i * 864e5).toISOString().slice(0, 10));
const mkSeries = (n, f) => { const time = days(n); return { time, close: time.map((_, i) => f(i)), currency: "USD" }; };
const txs = [
  { id: "1", type: "buy", date: "2024-01-05", ref: "s:A", qty: 10, price: 100, fees: 0 },
  { id: "2", type: "buy", date: "2024-02-10", ref: "s:B", qty: 5, price: 50, fees: 0 },
  { id: "3", type: "sell", date: "2024-03-01", ref: "s:A", qty: 10, price: 130, fees: 0 },
];
const series = () => new Map([["s:A", mkSeries(120, (i) => 100 + i)], ["s:B", mkSeries(120, (i) => 50 + i / 2)]]);

test("only trades up to the date count", () => {
  assert.equal(cutTxs(txs, "2024-02-01").length, 1);
  const p = portfolioAt(txs, series(), "2024-02-20");
  assert.equal(p.rows.length, 2);
  assert.equal(p.trades, 2);
});

test("a later sell, later trades and later prices cannot change the answer", () => {
  const base = portfolioAt(txs, series(), "2024-02-20");
  const s2 = series(); // wreck everything after the date
  for (const s of s2.values()) for (let i = 0; i < s.time.length; i++) if (s.time[i] > "2024-02-20") s.close[i] = 1;
  const later = [...txs, { id: "9", type: "buy", date: "2024-03-10", ref: "s:C", qty: 1, price: 1, fees: 0 }, { id: "8", type: "split", date: "2024-02-25", ref: "s:A", ratio: 10 }];
  const again = portfolioAt(later, s2, "2024-02-20");
  assert.equal(again.totals.value, base.totals.value);
  assert.equal(again.twr, base.twr);
  assert.deepEqual(again.rows.map((r) => [r.ref, r.qty]), base.rows.map((r) => [r.ref, r.qty]));
});

test("before the first trade there is nothing to show", () => {
  const p = portfolioAt(txs, series(), "2023-12-01");
  assert.equal(p.empty, true);
  assert.equal(p.firstTrade, "2024-01-05");
});

test("a price older than the date by more than ten days is flagged stale", () => {
  const sr = new Map([["s:A", { time: days(5), close: [100, 101, 102, 103, 104], currency: "USD" }]]);
  const p = portfolioAt([{ id: "1", type: "buy", date: "2024-01-02", ref: "s:A", qty: 1, price: 100, fees: 0 }], sr, "2024-03-01");
  assert.equal(p.stale.length, 1);
});

test("reveal holds the positions fixed and values them later; unknown future is null", () => {
  const sr = series(), p = portfolioAt(txs, sr, "2024-02-20");
  const r = holdThenReveal(p.rows, sr, "2024-02-20", { days: [7, 9999] });
  assert.ok(r.afterDays[7] && r.afterDays[7].pct > 0);
  assert.equal(r.afterDays[9999], null);
  // same quantities as that day: A sold on 1 Mar is ignored in the reveal
  assert.equal(p.rows.find((x) => x.ref === "s:A").qty, 10);
});

test("on a day before a split the holding shows the price that was really quoted then", async () => {
  const { portfolioAt, holdThenReveal } = await import("../engine/portfolioTimeMachine.js");
  const s = new Map([["s:DXJ", { time: ["2026-02-18", "2026-02-19", "2026-02-26"], close: [55, 56, 60], currency: "USD" }]]), at = portfolioAt([{ type: "buy", ref: "s:DXJ", date: "2026-02-18", qty: 12, price: 165 }], s, "2026-02-19");
  assert.equal(at.rows[0].price, 168); assert.equal(at.totals.mvBase ?? at.rows[0].mvBase, 12 * 168);
  assert.ok(Math.abs(holdThenReveal(at.rows, s, "2026-02-19", { days: [7] }).afterDays[7].pct - (60 / 56 - 1) * 100) < 1e-9);
});
