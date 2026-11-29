import test from "node:test";
import assert from "node:assert/strict";
import { normaliseList, addToList, removeFromList, moveInList, setMeta, readRow, listSummary, groupBySection, parseListText, DEFAULT_COLS } from "../engine/watchlist.js";

test("old lists keep working: ids, weights and name survive, the new parts are filled in", () => {
  const l = normaliseList({ name: "Old", ids: ["a", "b", "a"], weights: { a: 2 } });
  assert.deepEqual(l.ids, ["a", "b"]);
  assert.deepEqual(l.weights, { a: 2 });
  assert.deepEqual(l.meta, {}); assert.deepEqual(l.sections, []); assert.deepEqual(l.cols, DEFAULT_COLS);
  assert.equal(normaliseList(null).name, "Watchlist");
});

test("adding records the date and price; existing ids are left alone; removing clears their notes and weights", () => {
  const { list, added } = addToList({ name: "L", ids: ["a"], meta: { a: { note: "keep" } } }, ["a", "b", "c"], { date: "2026-11-29", priceOf: (id) => ({ b: 10, c: null })[id], section: "Core" });
  assert.deepEqual(added, ["b", "c"]);
  assert.deepEqual(list.ids, ["a", "b", "c"]);
  assert.deepEqual(list.meta.a, { note: "keep" });
  assert.deepEqual(list.meta.b, { addedAt: "2026-11-29", addedPrice: 10, section: "Core" });
  assert.equal(list.meta.c.addedPrice, null);
  const r = removeFromList({ ...list, weights: { b: 1 } }, ["b"]);
  assert.deepEqual(r.ids, ["a", "c"]); assert.equal(r.meta.b, undefined); assert.equal(r.weights.b, undefined);
});

test("moving and editing", () => {
  const l = { ids: ["a", "b", "c"] };
  assert.deepEqual(moveInList(l, "b", -1).ids, ["b", "a", "c"]);
  assert.deepEqual(moveInList(l, "c", 1).ids, ["a", "b", "c"]);
  const m = setMeta(l, "a", { target: "120", stop: "", note: "x" });
  assert.deepEqual(m.meta.a, { target: 120, note: "x" }); // blank stop removed, numbers parsed
});

test("since added, room to target, distance to stop, and hits for long and short ideas", () => {
  const long = readRow({ addedPrice: 100, target: 120, stop: 90 }, 110);
  assert.ok(Math.abs(long.sinceAdded - 0.1) < 1e-12);
  assert.ok(Math.abs(long.toTarget - (120 / 110 - 1)) < 1e-12);
  assert.ok(Math.abs(long.toStop - (90 / 110 - 1)) < 1e-12);
  assert.equal(long.targetHit, false); assert.equal(long.stopHit, false);
  assert.equal(readRow({ addedPrice: 100, target: 120 }, 121).targetHit, true);
  assert.equal(readRow({ addedPrice: 100, stop: 90 }, 89).stopHit, true);
  // short idea: target below the added price, stop above
  assert.equal(readRow({ addedPrice: 100, target: 80, stop: 110 }, 79).targetHit, true);
  assert.equal(readRow({ addedPrice: 100, target: 80, stop: 110 }, 111).stopHit, true);
  assert.equal(readRow({}, null).sinceAdded, null);
});

test("summary of the day's moves", () => {
  const s = listSummary([0.01, -0.02, 0, 0.03, null]);
  assert.equal(s.n, 4); assert.equal(s.up, 2); assert.equal(s.down, 1); assert.equal(s.flat, 1);
  assert.ok(Math.abs(s.avg - 0.005) < 1e-12); assert.equal(s.median, 0.005); assert.equal(s.best, 0.03); assert.equal(s.worst, -0.02);
  assert.equal(listSummary([]).n, 0);
});

test("sections keep their order; unknown sections fall into the first", () => {
  const g = groupBySection({ ids: ["a", "b", "c"], sections: ["Core", "Watch"], meta: { a: { section: "Watch" }, c: { section: "Gone" } } });
  assert.deepEqual(g, [{ name: "Core", ids: ["b", "c"] }, { name: "Watch", ids: ["a"] }]);
  assert.deepEqual(groupBySection({ ids: ["x"] }), [{ name: "List", ids: ["x"] }]);
});

test("pasted symbols and CSV with target / stop / note columns", () => {
  const known = { TCS: "1", INFY: "2", AAPL: "3" };
  const r1 = parseListText("TCS, infy 3500\nNSE:AAPL\nNOPE", (s) => known[s]);
  assert.deepEqual(r1.items.map((x) => x.id), ["1", "2", "3"]);
  assert.deepEqual(r1.missing, ["NOPE"]);
  const r2 = parseListText("Symbol,Target,Stop,Note\nTCS,4200,3300,results soon\nINFY,,1400,", (s) => known[s]);
  assert.deepEqual(r2.items[0], { id: "1", symbol: "TCS", target: 4200, stop: 3300, note: "results soon" });
  assert.deepEqual(r2.items[1], { id: "2", symbol: "INFY", target: null, stop: 1400 });
});
