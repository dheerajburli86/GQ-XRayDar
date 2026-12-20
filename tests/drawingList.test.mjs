import { test } from "node:test";
import assert from "node:assert/strict";
import { setLocked, setHidden, setAll, removeOne, undoLast, clearUnlocked, counts, buildDrawingAlert, alertsFor, dropAlertsFor, tileDrawings, lineValueAtTime } from "../engine/drawingList.js";

const L = [{ id: "a", type: "hline", a: { time: "2026-01-01", price: 100 } }, { id: "b", type: "trend", a: { time: "2026-01-01", price: 100 }, b: { time: "2026-01-11", price: 110 }, locked: true }, { id: "c", type: "note" }];

test("a locked drawing cannot be deleted, undone or cleared", () => {
  assert.equal(removeOne(L, "b"), L);
  assert.deepEqual(removeOne(L, "a").map((x) => x.id), ["b", "c"]);
  assert.deepEqual(undoLast(L).map((x) => x.id), ["a", "b"]);
  assert.deepEqual(undoLast(undoLast(L)).map((x) => x.id), ["b"]);
  assert.deepEqual(clearUnlocked(L).map((x) => x.id), ["b"]);
});

test("lock, hide and all-at-once switches", () => {
  assert.equal(setLocked(L, "a", true)[0].locked, true);
  assert.equal(setHidden(L, "c", true)[2].hidden, true);
  assert.ok(setAll(L, "hidden", true).every((x) => x.hidden));
  assert.deepEqual(counts(setAll(L, "locked", true)), { total: 3, hidden: 0, locked: 3 });
});

test("level alert: side is where the close is now, and it remembers the drawing", () => {
  const r = buildDrawingAlert(L[0], [{ price: 100, label: "horizontal line" }], { id: "X", symbol: "ABC", lastClose: 105, lastTime: "2026-02-01", label: "Horizontal", uid: () => "r1" });
  assert.equal(r.conditions[0].side, "below"); // close is above: fires when it falls below
  assert.equal(r.drawingId, "a");
  assert.deepEqual(r.universe, { ids: ["X"] });
  const r2 = buildDrawingAlert(L[0], [{ price: 120, label: "x" }], { id: "X", symbol: "ABC", lastClose: 105, lastTime: "2026-02-01", uid: () => "r2" });
  assert.equal(r2.conditions[0].side, "above");
});

test("line alert uses the line extended to the last bar", () => {
  assert.equal(lineValueAtTime(L[1].a, L[1].b, "2026-01-21"), 120);
  const r = buildDrawingAlert(L[1], "line", { id: "X", symbol: "ABC", lastClose: 125, lastTime: "2026-01-21", uid: () => "r3" });
  assert.equal(r.conditions[0].kind, "line");
  assert.equal(r.conditions[0].side, "below");
});

test("no price, no levels, or a bad line gives no rule", () => {
  assert.equal(buildDrawingAlert(L[0], [], { id: "X", symbol: "A", lastClose: 1, lastTime: "2026-01-01" }), null);
  assert.equal(buildDrawingAlert(L[0], [{ price: 1 }], { id: "X", symbol: "A", lastClose: NaN, lastTime: "2026-01-01" }), null);
  assert.equal(buildDrawingAlert({ id: "z", type: "trend" }, "line", { id: "X", symbol: "A", lastClose: 1, lastTime: "2026-01-01" }), null);
});

test("alerts are found and dropped by drawing", () => {
  const rules = [{ id: "1", drawingId: "a" }, { id: "2", drawingId: "b" }, { id: "3" }];
  assert.deepEqual(alertsFor(rules, "a").map((r) => r.id), ["1"]);
  assert.deepEqual(dropAlertsFor(rules, "a").map((r) => r.id), ["2", "3"]);
  assert.deepEqual(alertsFor(rules, undefined), []);
});

test("tile drawings: lines and levels only, hidden ones left out, trend runs to the last bar", () => {
  const time = ["2026-01-01", "2026-01-06", "2026-01-11", "2026-01-16"];
  const t = tileDrawings([...L, { id: "h", type: "hline", a: { time: "2026-01-01", price: 50 }, hidden: true }], time);
  assert.deepEqual(t.levels.map((x) => x.price), [100]);
  assert.equal(t.segments.length, 1);
  assert.deepEqual(t.segments[0].time, ["2026-01-01", "2026-01-16"]);
  assert.equal(t.segments[0].value[1], 115);
  assert.deepEqual(tileDrawings(L, []), { levels: [], segments: [] });
});
