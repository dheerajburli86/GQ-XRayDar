import test from "node:test";
import assert from "node:assert/strict";
import { upgradeLayout, placeMissing, reflow, legacyWidth, rowsFor, pxFor, sameGeometry, GRID_COLS } from "../src/lib/homeGrid.js";

const overlap = (a, b) => a.g.x < b.g.x + b.g.w && b.g.x < a.g.x + a.g.w && a.g.y < b.g.y + b.g.h && b.g.y < a.g.y + a.g.h;
const noOverlaps = (ws) => { for (let i = 0; i < ws.length; i++) for (let j = i + 1; j < ws.length; j++) assert.ok(!overlap(ws[i], ws[j]), `${ws[i].id} overlaps ${ws[j].id}`); };

test("an old 2/3/4-column home is brought onto the free grid keeping order, width and height", () => {
  const old = { cols: 4, widgets: [{ id: "a", type: "levels", w: "full" }, { id: "b", type: "news", span: 2, h: 400 }, { id: "c", type: "watchlist", span: 1 }, { id: "d", type: "heatmap", h: "1D", w: "half" }] };
  const up = upgradeLayout(old, { launch: { cc: true, ac: false, ue: true }, guide: true });
  assert.equal(up.v, 2);
  assert.deepEqual(up.widgets.map((w) => w.id), ["launch-cc", "launch-ue", "a", "b", "c", "d", "guide"]);
  const by = Object.fromEntries(up.widgets.map((w) => [w.id, w]));
  assert.equal(by.a.g.w, 12); assert.equal(by.b.g.w, 6); assert.equal(by.c.g.w, 3);
  assert.equal(by.b.g.h, rowsFor(400));
  assert.equal(by.d.h, "1D", "a widget's own setting named h (heatmap period) is not taken as a height");
  noOverlaps(up.widgets);
  assert.equal(upgradeLayout(up), null, "a v2 layout is left alone");
});

test("widgets with no position are placed after the placed ones, never on top of them", () => {
  const ws = placeMissing([{ id: "x", type: "news", g: { x: 0, y: 0, w: 6, h: 10 } }, { id: "y", type: "news" }, { id: "z", type: "movers" }, { id: "q", type: "levels" }]);
  noOverlaps(ws);
  ws.forEach((w) => assert.ok(w.g.x + w.g.w <= GRID_COLS));
});

test("reflow gives every widget the same width but keeps the sections full width and leaves no half-empty row", () => {
  const ws = placeMissing([{ id: "m", type: "movers" }, { id: "launch-cc", type: "launch" }, { id: "n", type: "news" }, { id: "p", type: "portfolio" }, { id: "guide", type: "guide" }]);
  const r = reflow(ws, 3);
  const by = Object.fromEntries(r.map((w) => [w.id, w]));
  assert.equal(by["launch-cc"].g.w, 12); assert.equal(by.guide.g.w, 12);
  assert.equal(by.m.g.w, 4); assert.equal(by.n.g.w, 4); assert.equal(by.p.g.w, 4);
  assert.equal(by["launch-cc"].g.y, 0);
  assert.equal(by.m.g.y, by.n.g.y); assert.equal(by.n.g.y, by.p.g.y);
  noOverlaps(r);
});

test("helpers", () => {
  assert.equal(legacyWidth({ w: "full" }, 3), 12);
  assert.equal(legacyWidth({ span: 1 }, 3), 4);
  assert.equal(rowsFor(pxFor(9)), 9);
  assert.ok(sameGeometry([{ i: "a", x: 0, y: 0, w: 2, h: 3 }], [{ i: "a", x: 0, y: 0, w: 2, h: 3 }]));
  assert.ok(!sameGeometry([{ i: "a", x: 0, y: 0, w: 2, h: 3 }], [{ i: "a", x: 1, y: 0, w: 2, h: 3 }]));
});
