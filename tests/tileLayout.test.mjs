import { test } from "node:test";
import assert from "node:assert/strict";
import { moveTile, removeTile, setSync, replaceTiles, tileKeys, perPage, tileHeight, neededHeight } from "../src/lib/tileLayout.js";
const S = { refs: ["a", "b", "c", "d"], tileTf: { 1: "W", 3: "M" }, tileStudies: { 1: { rsi: 1 } }, syncMode: "time", cols: 2 };
test("moving a tile carries its period and indicators and leaves the rest alone", () => {
  const m = moveTile(S, 1, 1);
  assert.deepEqual(m.refs, ["a", "c", "b", "d"]);
  assert.deepEqual(m.tileTf, { 2: "W", 3: "M" }); assert.deepEqual(m.tileStudies, { 2: { rsi: 1 } });
  assert.equal(moveTile(S, 0, -1), null); assert.equal(moveTile(S, 3, 1), null);
});
test("removing a tile shifts only the settings after it", () => {
  const r = removeTile(S, 0);
  assert.deepEqual(r.refs, ["b", "c", "d"]); assert.deepEqual(r.tileTf, { 0: "W", 2: "M" });
  assert.deepEqual(removeTile(S, 1).tileStudies, {});
});
test("scrip sync on and off brings the arranged instruments back, also after a move or an added tile", () => {
  const on = { ...S, ...setSync(S, "stock") };
  assert.deepEqual(on.refs, ["a", "a", "a", "a"]);
  assert.deepEqual({ ...on, ...setSync(on, "time") }.refs, S.refs);
  assert.deepEqual({ ...on, ...setSync(on, "stock") }.ownRefs, S.refs);
  const moved = { ...on, ...moveTile(on, 0, 1) }; assert.deepEqual({ ...moved, ...setSync(moved, "none") }.refs, ["b", "a", "c", "d"]);
  const added = { ...on, refs: [...on.refs, "z"] }; assert.deepEqual(setSync(added, "none").refs, ["a", "b", "c", "d", "z"]);
});
test("a new list keeps the old one as prev and starts with clean per-tile settings", () => {
  const n = replaceTiles(S, { refs: ["x"] });
  assert.deepEqual(n.tileTf, {}); assert.deepEqual(n.prev.refs, S.refs); assert.deepEqual(n.prev.tileTf, S.tileTf);
  assert.equal(replaceTiles(S, { refs: S.refs }).prev, undefined);
});
test("keys stay with the instrument when others move or go", () => {
  assert.deepEqual(tileKeys(["a", "b", "a"]), ["a#1", "b#1", "a#2"]);
  assert.equal(tileKeys(["b", "c"])[0], tileKeys(["a", "b", "c"])[1]);
});
test("rows, page size and heights", () => {
  assert.equal(perPage(3, 2), 6); assert.equal(perPage(4, 0), 12);
  assert.ok(tileHeight({ avail: 660, rowsN: 1, w: 700, rows: 1 }) > 600);
  assert.equal(tileHeight({ avail: 660, rowsN: 3, w: 480, rows: 3 }), 326);
  assert.ok(neededHeight(1, 5) > neededHeight(1, 1));
});
