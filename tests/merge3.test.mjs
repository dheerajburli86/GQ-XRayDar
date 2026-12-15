import test from "node:test";
import assert from "node:assert/strict";
import { merge3 } from "../server/lib/merge3.mjs";

const pf = (txs) => [{ id: "p1", name: "IMB", txs }];
const t1 = { id: "a", date: "2026-12-01", type: "buy", ref: "s:indomim", qty: 1410, price: 1425 };
const t2 = { id: "b", date: "2026-12-14", type: "buy", ref: "s:indomim", qty: 2040, price: 1468.36 };

test("a stale page adding a trade keeps the trade added elsewhere (Indo MIM)", () => {
  const base = pf([]);            // this page loaded before the 1 Dec buy
  const theirs = pf([t1]);        // server already has the 1 Dec buy
  const mine = pf([t2]);          // this page adds the 14 Dec buy
  assert.deepEqual(merge3(base, mine, theirs)[0].txs.map((t) => t.id).sort(), ["a", "b"]);
});
test("a delete on one side and nothing on the other removes the item", () => {
  assert.deepEqual(merge3(pf([t1, t2]), pf([t2]), pf([t1, t2]))[0].txs.map((t) => t.id), ["b"]);
});
test("an edit beats a delete", () => {
  const edited = { ...t1, qty: 1500 };
  assert.equal(merge3(pf([t1]), pf([]), pf([edited]))[0].txs[0].qty, 1500);
});
test("both edited the same field: this page wins; different fields both kept", () => {
  const b = { a: { name: "x", ids: [1, 2] } };
  assert.deepEqual(merge3(b, { a: { name: "y", ids: [1, 2] } }, { a: { name: "z", ids: [1, 2, 3] } }), { a: { name: "y", ids: [1, 2, 3] } });
});
test("watchlist id sets merge both ways", () => {
  assert.deepEqual(merge3([1, 2, 3], [1, 2, 3, 4], [2, 3, 5]), [2, 3, 4, 5]);
});
test("a new portfolio on each side keeps both", () => {
  const r = merge3([], [{ id: "x", txs: [] }], [{ id: "y", txs: [] }]);
  assert.deepEqual(r.map((p) => p.id), ["x", "y"]);
});
