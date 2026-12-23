import { test } from "node:test";
import assert from "node:assert/strict";
import { oneStockTiles, fitTiles, moveTile, removeTile, setSync, replaceTiles, tileKeys, perPage, tileHeight, neededHeight } from "../src/lib/tileLayout.js";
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
test("one stock on every tile: plain charts, nothing synchronised, and the screen before comes back", () => {
  const before = { ...S, format: "MMA", relative: true, bench: "i:x", price: "line", log: true, rsi: true, tf: "W" };
  const one = { ...before, ...oneStockTiles(before, "s:9", { n: 3, cols: 3, tf: "D", title: "X" }) };
  assert.deepEqual(one.refs, ["s:9", "s:9", "s:9"]);
  assert.equal(one.format, "PLAIN"); assert.equal(one.relative, false); assert.equal(one.syncMode, "none"); assert.equal(one.rsi, false); assert.equal(one.price, "candles");
  assert.deepEqual(one.tileStudies, {}); assert.equal(one.from, "s:9");
  const other = { ...one, ...replaceTiles(one, { refs: ["p", "q"] }) };
  assert.equal(other.from, null); assert.equal(other.format, "MMA"); assert.equal(other.relative, true); assert.equal(other.syncMode, "time");
  const back = { ...one, ...replaceTiles(one, one.prev) };
  assert.deepEqual(back.refs, S.refs); assert.deepEqual(back.tileTf, S.tileTf); assert.equal(back.tf, "W");
});
test("the one-stock view keeps exactly the tiles asked for, and never drops one that was changed", () => {
  const s = { refs: ["a", "b", "a", "a"], from: "a", tileTf: { 2: "W" } };
  assert.deepEqual(fitTiles(s, 6).refs, ["a", "b", "a", "a", "a", "a"]);
  assert.deepEqual(fitTiles(s, 2).refs, ["a", "b", "a"]);
});
