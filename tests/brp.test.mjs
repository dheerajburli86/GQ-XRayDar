import test from "node:test";
import assert from "node:assert/strict";
import { buildBrp, sampleDates, pathStats, annualVol } from "../engine/brp.js";

const close = (a, b) => Math.abs(a - b) < 1e-9;
const L = (key, rows) => ({ key, label: key, time: rows.map((r) => r[0]), close: rows.map((r) => r[1]) });

test("every line starts at 0 on the anchor, even when the start is a weekend", () => {
  // 2026-01-03 is a Saturday: base = Friday 2 Jan close
  const a = L("A", [["2025-12-31", 90], ["2026-01-02", 100], ["2026-01-05", 110], ["2026-01-06", 121]]);
  const b = L("B", [["2026-01-02", 50], ["2026-01-05", 45], ["2026-01-06", 40]]);
  const r = buildBrp([a, b], { start: "2026-01-03" });
  assert.equal(r.anchor, "2026-01-02");
  assert.deepEqual(r.dates, ["2026-01-02", "2026-01-05", "2026-01-06"]);
  const [la, lb] = r.lines;
  assert.equal(la.values[0], 0); assert.equal(lb.values[0], 0);
  assert.ok(close(la.values[2], 0.21)); assert.ok(close(lb.values[2], -0.2));
  assert.equal(la.base.date, "2026-01-02"); assert.equal(la.base.close, 100);
  assert.equal(la.stats.rank, 1); assert.equal(lb.stats.rank, 2);
});

test("a market holiday carries the previous close; after the last bar the line is empty", () => {
  const us = L("US", [["2026-01-02", 100], ["2026-01-05", 102], ["2026-01-07", 104], ["2026-01-08", 105]]);
  const gone = L("GONE", [["2026-01-02", 10], ["2026-01-05", 11]]); // delisted
  const r = buildBrp([us, gone], { start: "2026-01-02" });
  assert.deepEqual(r.dates, ["2026-01-02", "2026-01-05", "2026-01-07", "2026-01-08"]);
  assert.ok(close(r.lines[1].values[1], 0.1));
  assert.equal(r.lines[1].values[2], null); // never drawn flat after delisting
  assert.equal(r.lines[1].endedEarly, "2026-01-05");
  // India-style holiday inside a line's own range: forward filled
  const ind = L("IN", [["2026-01-02", 200], ["2026-01-08", 220]]);
  const r2 = buildBrp([us, ind], { start: "2026-01-02" });
  assert.equal(r2.lines[1].values[1], 0); assert.equal(r2.lines[1].values[2], 0);
  assert.ok(close(r2.lines[1].values[3], 0.1));
});

test("a line with no price on or before the start begins at 0 on its first price and is flagged", () => {
  const old = L("OLD", [["2026-01-02", 100], ["2026-01-05", 100], ["2026-01-06", 110]]);
  const ipo = L("IPO", [["2026-01-05", 30], ["2026-01-06", 33]]);
  const r = buildBrp([old, ipo], { start: "2026-01-02", basket: true });
  const l = r.lines.find((x) => x.key === "IPO");
  assert.equal(l.startsLater, true);
  assert.deepEqual(l.values, [null, 0, l.values[2]]);
  assert.ok(close(l.values[2], 0.1));
  assert.equal(r.basket, null); // only one line was held from the start
  assert.ok(r.notes.some((n) => /at least two/.test(n)));
});

test("instruments without prices in the window are excluded with a reason", () => {
  const dead = L("DEAD", [["2020-01-02", 5]]);
  const later = L("LATER", [["2027-01-04", 5]]);
  const ok = L("OK", [["2026-01-02", 5], ["2026-01-05", 6]]);
  const r = buildBrp([dead, later, ok, { key: "NONE", time: [], close: [] }], { start: "2026-01-02", end: "2026-12-31" });
  assert.deepEqual(r.lines.map((l) => l.key), ["OK"]);
  assert.equal(r.excluded.length, 3);
  assert.match(r.excluded.find((x) => x.key === "DEAD").reason, /before the start/);
  assert.match(r.excluded.find((x) => x.key === "LATER").reason, /after the end/);
  assert.equal(buildBrp([ok], { start: "2026-02-01", end: "2026-01-01" }).dates.length, 0);
});

test("relative to a benchmark: ratio rebased (rel) and percentage points (diff)", () => {
  const bench = L("IDX", [["2026-01-02", 100], ["2026-01-05", 110], ["2026-01-06", 120]]);
  const s = L("S", [["2026-01-02", 10], ["2026-01-05", 11], ["2026-01-06", 13.2]]);
  const twin = L("T", [["2026-01-02", 1], ["2026-01-05", 1.1], ["2026-01-06", 1.2]]);
  const rel = buildBrp([bench, s, twin], { start: "2026-01-02", mode: "rel", bench: "IDX" });
  const ls = rel.lines.find((l) => l.key === "S"), lt = rel.lines.find((l) => l.key === "T");
  assert.ok(close(ls.values[1], 0)); // +10% vs +10%
  assert.ok(close(ls.values[2], 1.32 / 1.2 - 1)); // +32% vs +20% = +10% relative
  assert.ok(lt.values.every((v) => close(v, 0))); // moves exactly with the benchmark
  assert.ok(close(ls.stats.vsBench, 0.1));
  assert.equal(rel.lines.find((l) => l.key === "IDX").stats.rank, undefined); // the benchmark is not ranked
  const diff = buildBrp([bench, s], { start: "2026-01-02", mode: "diff", bench: "IDX" });
  assert.ok(close(diff.lines.find((l) => l.key === "S").values[2], 0.32 - 0.2));
  // benchmark missing: falls back to plain returns, says so
  const nob = buildBrp([s], { start: "2026-01-02", mode: "rel", bench: "IDX" });
  assert.equal(nob.mode, "pct");
  assert.ok(nob.notes.some((n) => /benchmark has no prices/.test(n)));
});

test("basket = equal money at the start, held; a line that ends early keeps its last value", () => {
  const up = L("UP", [["2026-01-02", 100], ["2026-01-05", 110], ["2026-01-06", 120]]);
  const dn = L("DN", [["2026-01-02", 100], ["2026-01-05", 90]]); // ends on the 5th
  const r = buildBrp([up, dn], { start: "2026-01-02", basket: true });
  assert.deepEqual(r.basket.members, ["UP", "DN"]);
  assert.ok(close(r.basket.values[0], 0));
  assert.ok(close(r.basket.values[1], 0)); // +10% and -10%
  assert.ok(close(r.basket.values[2], (1.2 + 0.9) / 2 - 1)); // DN held at -10%
  assert.ok(close(r.basket.stats.ret, 0.05));
});

test("weekly and monthly sampling keep the anchor, each period's last date and the final date", () => {
  const dates = ["2026-01-02", "2026-01-05", "2026-01-09", "2026-01-12", "2026-01-30", "2026-02-02", "2026-02-04"];
  assert.deepEqual(sampleDates(dates, "W"), ["2026-01-02", "2026-01-09", "2026-01-12", "2026-01-30", "2026-02-04"]);
  assert.deepEqual(sampleDates(dates, "M"), ["2026-01-02", "2026-01-30", "2026-02-04"]);
  assert.deepEqual(sampleDates(dates, "D"), dates);
});

test("path statistics: high, low, max drawdown", () => {
  const st = pathStats(["a", "b", "c", "d", "e"], [0, 0.5, -0.1, 0.2, null]);
  assert.equal(st.high, 0.5); assert.equal(st.highDate, "b");
  assert.equal(st.low, -0.1); assert.equal(st.lowDate, "c");
  assert.ok(close(st.maxDrawdown, 0.9 / 1.5 - 1));
  assert.equal(st.last, 0.2); assert.equal(st.lastDate, "d");
  assert.equal(pathStats(["a"], [null]), null);
});

test("annualised volatility from the line's own closes", () => {
  const t = [], c = [];
  let p = 100;
  for (let i = 0; i < 260; i++) { const d = new Date(Date.UTC(2025, 0, 1) + i * 86400000).toISOString().slice(0, 10); t.push(d); p *= i % 2 ? 1.01 : 0.99; c.push(p); }
  const v = annualVol(t, c, t[0], t.at(-1));
  assert.ok(v > 0.15 && v < 0.25, String(v)); // ~1% a day on a daily calendar
  assert.equal(annualVol(t.slice(0, 5), c.slice(0, 5), t[0], t[4]), null);
});
