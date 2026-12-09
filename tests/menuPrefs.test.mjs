import test from "node:test";
import assert from "node:assert/strict";
import { applyMenuPrefs, moveIn, moveToGroup } from "../src/lib/menuPrefs.js";
import { inQuietHours } from "../src/lib/sound.js";

const tree = [["A", [["a1", "", "A1"], ["a2", "", "A2", [["c1", "", "C1"], ["c2", "", "C2"]]]]], ["B", [["b1", "", "B1"]]]];
test("menu order, hidden items and new items", () => {
  const out = applyMenuPrefs(tree, { groups: ["B"], items: { A: ["a2"] }, hidden: ["c1", "b1"] });
  assert.deepEqual(out.map(([g]) => g), ["B", "A"]);
  assert.deepEqual(out[0][1], []);
  assert.deepEqual(out[1][1].map(([k]) => k), ["a2", "a1"]);
  assert.deepEqual(out[1][1][0][3].map(([k]) => k), ["c2"]);
  assert.deepEqual(applyMenuPrefs(tree, null).map(([g]) => g), ["A", "B"]);
  assert.equal(applyMenuPrefs(tree, { hidden: ["b1"] }, { keepHidden: true })[1][1].length, 1);
  assert.deepEqual(moveIn(["x", "y", "z"], 2, -1), ["x", "z", "y"]);
});
test("quiet hours wrap past midnight", () => {
  const p = { quietHours: true, quietFrom: "22:00", quietTo: "07:00" };
  assert.equal(inQuietHours(p, new Date(2026, 0, 1, 23, 0)), true);
  assert.equal(inQuietHours(p, new Date(2026, 0, 1, 6, 59)), true);
  assert.equal(inQuietHours(p, new Date(2026, 0, 1, 12, 0)), false);
  assert.equal(inQuietHours({ quietHours: false }, new Date()), false);
});

import { toggleHidden } from "../src/lib/menuPrefs.js";
test("dropdown options follow the saved order and hidden options can come back", () => {
  const tree = [["Main", [["analysis", "a", "Analysis", [["analysis?view=fa", "", "FA"], ["analysis?view=ta", "", "TA"], ["sectors", "", "Sectors"]]]]]];
  const prefs = { kids: { analysis: ["sectors", "analysis?view=ta"] }, hidden: ["analysis?view=ta"] };
  assert.deepEqual(applyMenuPrefs(tree, prefs)[0][1][0][3].map(([k]) => k), ["sectors", "analysis?view=fa"]);
  assert.deepEqual(applyMenuPrefs(tree, prefs, { keepHidden: true })[0][1][0][3].map(([k]) => k), ["sectors", "analysis?view=ta", "analysis?view=fa"]);
  const back = toggleHidden(prefs, "analysis?view=ta", false);
  assert.deepEqual(back.hidden, []);
  assert.deepEqual(toggleHidden(back, "x", true).hidden, ["x"]);
});

test("an item dragged out of More into the main section stays there, in the dropped place", () => {
  const tree = [["Main", [["a"], ["b"]]], ["More", [["c"], ["d", "x", "D", [["d1"]]]]]];
  const p = moveToGroup({}, { Main: ["a", "b"], More: ["c", "d"] }, "d", "Main", "b");
  const out = applyMenuPrefs(tree, p);
  assert.deepEqual(out[0][1].map(([k]) => k), ["a", "d", "b"]);
  assert.deepEqual(out[1][1].map(([k]) => k), ["c"]);
  assert.deepEqual(out[0][1][1][3].map(([k]) => k), ["d1"], "its dropdown options go with it");
});

import { moveLeaf } from "../src/lib/menuPrefs.js";
test("an option can be dragged from one dropdown into another, out to the top level, and a page into a dropdown", () => {
  const tree = [["Main", [["p2", "i", "P2", [["p2a"], ["p2b"]]], ["solo", "i", "Solo"], ["p10", "i", "P10", [["p10a"], ["p10b"]]]]]];
  const now = () => applyMenuPrefs(tree, prefs, { keepHidden: true });
  let prefs = {};
  // 10.1 goes into dropdown 2 at position 2 (before p2b)
  prefs = moveLeaf(prefs, now(), "p10a", { parent: "p2" }, "p2b");
  let out = now()[0][1];
  assert.deepEqual(out[0][3].map(([k]) => k), ["p2a", "p10a", "p2b"]);
  assert.deepEqual(out[2][3].map(([k]) => k), ["p10b"]);
  // a top-level page into dropdown 10
  prefs = moveLeaf(prefs, now(), "solo", { parent: "p10" });
  out = now()[0][1];
  assert.deepEqual(out.map(([k]) => k), ["p2", "p10"]);
  assert.deepEqual(out[1][3].map(([k]) => k), ["p10b", "solo"]);
  // an option out to the top level, before p10
  prefs = moveLeaf(prefs, now(), "p2b", { group: "Main" }, "p10");
  out = now()[0][1];
  assert.deepEqual(out.map(([k]) => k), ["p2", "p2b", "p10"]);
  assert.deepEqual(out[0][3].map(([k]) => k), ["p2a", "p10a"]);
  // hidden pages stay hidden wherever they are
  assert.equal(applyMenuPrefs(tree, { ...prefs, hidden: ["p10a"] })[0][1][0][3].length, 1);
  // a dropdown that holds pages cannot be moved into another one
  assert.deepEqual(applyMenuPrefs(tree, { kidMove: { p2: "p10" } })[0][1].map(([k]) => k), ["p2", "solo", "p10"]);
});

test("a dropdown's own page (10.1 = the parent's page) can move under another dropdown and the parent stays", () => {
  const tree = [["Main", [["a", "i", "A", [["a", "", "A page"], ["a2", "", "A2"]]], ["b", "i", "B", [["b1"], ["b2"]]]]]];
  const prefs = moveLeaf({}, applyMenuPrefs(tree, {}, { keepHidden: true }), "self:a", { parent: "b" }, "b2");
  const out = applyMenuPrefs(tree, prefs)[0][1];
  assert.deepEqual(out.map(([k]) => k), ["a", "b"]);
  assert.deepEqual(out[0][3].map(([k]) => k), ["a2"]);
  assert.deepEqual(out[1][3].map(([k]) => k), ["b1", "a", "b2"]);
  assert.deepEqual(applyMenuPrefs(tree, { kidMove: { "self:a": "@Main" } })[0][1].map(([k]) => k), ["a", "b"]); // never a second top-level "a"
});
