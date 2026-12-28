import test from "node:test"; import assert from "node:assert/strict"; import { longQuery } from "../cli/pgSource.mjs";
test("a heavy read sets its own time limit inside a transaction and gives the connection back", async () => {
  const seen = []; let released = 0; const pool = { connect: async () => ({ query: async (s) => { seen.push(s); return { rows: [1] }; }, release: () => released++ }) };
  assert.deepEqual((await longQuery(pool, "select 1", [])).rows, [1]); assert.deepEqual(seen, ["begin", "set local statement_timeout = '10min'", "select 1", "commit"]); assert.equal(released, 1);
});
test("a real error is not hidden and the connection is dropped", async () => {
  let bad; const pool = { connect: async () => ({ query: async (s) => { if (s === "x") throw new Error("syntax"); return {}; }, release: (e) => (bad = e) }) };
  await assert.rejects(longQuery(pool, "x", []), /syntax/); assert.equal(bad.message, "syntax");
});
