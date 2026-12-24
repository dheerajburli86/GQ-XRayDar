import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createFeatures, FEATURE_STATUS } from "../server/lib/features.mjs";
const make = (room, rows = []) => { const seen = []; return { seen, f: createFeatures({ community: { membership: async () => room, manage: (u, r) => r.my_role === "owner" }, pool: { query: async (q, p) => { seen.push([q, p]); return { rows: /^select no, title/.test(q) ? rows : [{ id: 1, no: "N-1", title: p?.[0] || "x", status: "Not started" }] }; } } }) }; };
test("only members of a group that has the list can read it", async () => {
  await assert.rejects(() => make(null).f.list({}, "r"), /not a member/);
  await assert.rejects(() => make({ my_role: "member", features_on: false }).f.list({}, "r"), /no feature list/);
  assert.equal((await make({ my_role: "member", features_on: true }).f.list({}, "r")).canEdit, false);
});
test("a member can add, a name already on the list is refused, only the owner changes a status", async () => {
  const room = { my_role: "member", features_on: true };
  assert.equal((await make(room).f.add({ name: "A" }, "r", { title: "Industry map" })).title, "Industry map");
  await assert.rejects(() => make(room, [{ no: "1.1", title: "Industry map" }]).f.add({}, "r", { title: "industry MAP" }), /already on the list as 1\.1/);
  await assert.rejects(() => make(room).f.add({}, "r", { title: "ab" }), /name/);
  await assert.rejects(() => make(room).f.change({}, "r", 1, { status: "Live" }), /only the owner/);
  await assert.rejects(() => make({ ...room, my_role: "owner" }).f.change({}, "r", 1, { status: "Sold" }), /unknown status/);
});
test("the first fill has every row with a number, a name and a known status", () => {
  const list = JSON.parse(readFileSync(new URL("../server/data/features_20261224.json", import.meta.url)));
  assert.equal(list.length, 788); assert.equal(new Set(list.map((x) => x[0])).size, 788);
  for (const x of list) assert.ok(x[0] && x[1] && x[3] && FEATURE_STATUS.includes(x[6]), x[0]);
});
