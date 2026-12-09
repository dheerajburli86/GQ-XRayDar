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
