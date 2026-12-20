import test from "node:test";
import assert from "node:assert/strict";
import { categoryOf, rewindable, buildLibrary, combineScans, runCombined, rewindScan } from "../engine/scanLibrary.js";

const mk = (closes) => ({ time: closes.map((_, i) => new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10)), open: closes, high: closes, low: closes, close: closes, volume: closes.map(() => 100) });
const row = (day) => ({ snap: { day } });

test("category follows the fields; technical + fundamental is Mixed", () => {
  assert.equal(categoryOf({ conditions: [{ field: "atHigh52", op: "is true" }] }), "Price & breakouts");
  assert.equal(categoryOf({ conditions: [{ field: "atHigh52", op: "is true" }, { field: "pe", op: "<", value: 20 }] }), "Mixed");
  assert.equal(categoryOf({ conditions: [{ field: "rsiD", op: "<", value: 30 }] }), "Momentum");
});

test("library has live counts; GLOCOM scans are dropped for outside members", () => {
  const scans = [{ name: "Highs", conditions: [{ field: "atHigh52", op: "is true" }] }, { name: "Glo", conditions: [{ field: "glocom", op: "is set" }] }];
  const rows = [row({ atHigh52: true }), row({ atHigh52: false }), row({ atHigh52: true })];
  const lib = buildLibrary(scans, rows, { hideGlocom: true });
  const all = lib.flatMap((c) => c.items);
  assert.equal(all.find((x) => x.name === "Highs").count, 2);
  assert.equal(all.some((x) => x.name === "Glo"), false);
});

test("combine: AND merges conditions, OR keeps each scan whole", () => {
  const a = { name: "A", conditions: [{ field: "atHigh52", op: "is true" }] }, b = { name: "B", conditions: [{ field: "above200", op: "is true" }] };
  const rows = [row({ atHigh52: true, above200: true }), row({ atHigh52: true, above200: false }), row({ atHigh52: false, above200: true }), row({ atHigh52: false, above200: false })];
  assert.equal(runCombined(rows, combineScans([a, b], "all")).length, 1);
  assert.equal(runCombined(rows, combineScans([a, b], "any")).length, 3);
});

test("rewind counts only what the stored prices say on that date, and ignores later bars", () => {
  const up = mk(Array.from({ length: 300 }, (_, i) => 100 + i));
  const crash = mk([...Array.from({ length: 280 }, (_, i) => 100 + i), ...Array.from({ length: 20 }, () => 10)]);
  const scan = { name: "highs", conditions: [{ field: "atHigh52", op: "is true" }] };
  assert.equal(rewindable(scan), true);
  const r = rewindScan(new Map([["up", up], ["crash", crash]]), scan, up.time[270]);
  assert.deepEqual(r.matched.sort(), ["crash", "up"]);          // the crash had not happened yet on that date
  const later = rewindScan(new Map([["crash", crash]]), scan, crash.time[299]);
  assert.deepEqual(later.matched, []);
  const early = rewindScan(new Map([["up", up]]), scan, up.time[100]);
  assert.equal(early.short, 1);                                  // not enough history for a 52-week high
  assert.match(rewindScan(new Map(), { conditions: [{ field: "pe", op: "<", value: 5 }] }, "2020-01-01").error, /None/);
});
