import test from "node:test";
import assert from "node:assert/strict";
import { packRows, flatReader, addColumns } from "../src/data/pack.js";
import { decodeFlat, layerFlat } from "../engine/screenRow.js";
import { mergeExtras } from "../engine/rowExtras.js";
const keys = ["pe", "up", "stage", "tags", "none", "mixed"];
const src = [{ id: "a", flat: [12.5, true, "2A", ["x"], null, 1], rsRank: 9 }, { id: "b", flat: [null, false, null, null, null, "t"] }, { id: "c", flat: [0, null, "2A", ["y"], undefined, null], rsRank: 0 }];
test("columns give back exactly what the rows held", async () => {
  const p = await packRows(src, keys, async () => {}), at = flatReader(structuredClone(p));
  src.forEach((r, i) => { const want = decodeFlat(r.flat, keys), got = at(i); for (const k of keys) assert.deepEqual(got[k], want[k] ?? null, `${r.id}.${k}`); assert.equal(got.notAKey, undefined); });
  assert.deepEqual(p.ids, ["a", "b", "c"]); assert.deepEqual(p.rs, [9, null, 0]);
});
test("figures can be added on top without copying the row", async () => {
  const p = await packRows(src, keys, async () => {}); addColumns(p, ["pe"], ["twice"], ([v]) => [v == null ? null : v * 2]);
  const f = flatReader(p)(0), g = layerFlat(f, { pe: 1, delivPct: 60 });
  assert.equal(f.twice, 25); assert.equal(g.pe, 1); assert.equal(g.delivPct, 60); assert.equal(g.stage, "2A"); assert.equal(f.pe, 12.5);
  assert.deepEqual(layerFlat({ a: 1 }, { b: 2 }), { a: 1, b: 2 });
  const m = mergeExtras([{ id: "a", flat: f }, { id: "b", flat: f }], { a: { dp: 55 } }); assert.equal(m[0].flat.delivPct, 55); assert.equal(m[0].flat.pe, 12.5); assert.equal(m[1].flat, f);
});
