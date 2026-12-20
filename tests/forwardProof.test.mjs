import test from "node:test";
import assert from "node:assert/strict";
import { REPLAYABLE, splitConditions, screenStates, screenOccurrences, forwardOutcomes, summarize, runForwardProof } from "../engine/forwardProof.js";

const mk = (closes) => ({ time: closes.map((_, i) => new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10)), open: closes, high: closes, low: closes, close: closes, volume: closes.map(() => 100) });

test("fields with no stored history are reported, not replayed", () => {
  const { ok, skipped } = splitConditions([{ field: "above50", op: "is true" }, { field: "pe", op: "<", value: 10 }, { kind: "level", price: 5 }]);
  assert.equal(ok.length, 1); assert.equal(skipped.length, 2);
});

test("returns and 52-week fields match the day-state definitions", () => {
  const c = Array.from({ length: 300 }, (_, i) => 100 + i);
  const b = mk(c);
  assert.equal(REPLAYABLE.ret1M.build(b)[100], (c[100] / c[79] - 1) * 100);
  assert.equal(REPLAYABLE.atHigh52.build(b)[100], null);          // needs 252 candles
  assert.equal(REPLAYABLE.atHigh52.build(b)[260], true);
  assert.equal(REPLAYABLE.pctFromHigh52.build(b)[299], 0);
});

test("occurrence = the candle the combination turns true; entry is the next close; no look-ahead", () => {
  const c = [1, 1, 3, 3, 1, 3, 3, 3, 3, 3, 3, 3, 3, 3];
  const st = screenStates(mk(c), [{ field: "rsiD", op: ">", value: -1 }]);       // warm-up null then true
  assert.equal(st[0], null);
  const b = mk([5, 5, 9, 9, 5, 9, 9]);
  const s2 = b.close.map((v) => v > 6);
  assert.deepEqual(screenOccurrences(s2), [2, 5]);
  const tr = forwardOutcomes(b, [2, 5]);
  assert.equal(tr[0].entry, 9); assert.equal(tr[0].entryDate, b.time[3]);
  assert.equal(tr[0].ret["1W"], undefined);                                      // not enough bars after: left out, not filled
});

test("win rate, median and worst drop", () => {
  const trades = [
    { ret: { "1M": 10 }, drop: { "1M": -2 } }, { ret: { "1M": -5 }, drop: { "1M": -9 } }, { ret: { "1M": 20 }, drop: { "1M": 0 } }, { ret: { "1M": 0 }, drop: { "1M": -1 } },
  ];
  const s = summarize(trades, [["1M", 21]])["1M"];
  assert.equal(s.n, 4); assert.equal(s.winRate, 50); assert.equal(s.worstDrop, -9); assert.equal(s.median, 5); assert.equal(s.worst, -5);
});

test("a full run over a rising then falling stock", () => {
  const c = [...Array.from({ length: 80 }, (_, i) => 100 + i), ...Array.from({ length: 80 }, (_, i) => 180 - i), ...Array.from({ length: 80 }, (_, i) => 100 + i)];
  const r = runForwardProof(new Map([["a", mk(c)]]), { conditions: [{ field: "newHigh63", op: "is true" }], match: "all" });
  assert.ok(r.stocks[0].occurrences >= 1);
  assert.ok(r.pooled["1M"]?.n >= 1);
  assert.ok(r.pooled["1M"].worstDrop <= 0);
  const none = runForwardProof(new Map(), { conditions: [{ field: "pe", op: "<", value: 5 }] });
  assert.match(none.error, /None of these/);
});

test("chart-pattern breakouts replay as one-candle events with no look-ahead", () => {
  // a double top: two equal peaks, a dip, then a break below the dip
  const path = [];
  for (let i = 0; i < 60; i++) path.push(100 + i * 0.5);
  for (let i = 0; i < 20; i++) path.push(130 - i * 1.2);
  for (let i = 0; i < 20; i++) path.push(106 + i * 1.2);
  for (let i = 0; i < 40; i++) path.push(129 - i * 1.5);
  const b = mk(path);
  const f = REPLAYABLE.chartPatternBreakDownD;
  assert.ok(f, "field is replayable");
  const s = f.build(b);
  assert.equal(s[10], null);                          // warm-up
  assert.ok(s.some((v) => v === true), "a bearish break is found");
  // changing every candle AFTER i must not change the state at or before i
  const cut = 110, b2 = mk(path.map((v, i) => (i > cut ? v * 1.7 : v)));
  const s2 = f.build(b2);
  for (let i = 0; i <= cut - 2; i++) assert.equal(s2[i], s[i]);
  const proof = runForwardProof(new Map([["a", b]]), { conditions: [{ field: "chartPatternBreakDownD", op: "is true" }], match: "all" });
  assert.equal(proof.skipped.length, 0);
  assert.ok(proof.stocks[0].occurrences >= 1);
});
