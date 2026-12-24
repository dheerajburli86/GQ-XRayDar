import test from "node:test";
import assert from "node:assert/strict";
import { createCmots } from "../server/lib/cmots.mjs";
const reply = (status, body) => ({ status, headers: { get: () => "application/json" }, text: async () => (typeof body === "string" ? body : JSON.stringify(body)) });
test("without settings it says so and calls nothing", async () => {
  const c = createCmots({ env: {}, fetchImpl: () => { throw new Error("called"); } });
  assert.deepEqual([c.status().ready, c.status().address, c.status().token], [false, false, false]);
  await assert.rejects(() => c.look("x"), /not set up/);
});
test("an address that is not CMOTS's is refused, and a path cannot leave the address", async () => {
  assert.equal(createCmots({ env: { CMOTS_BASE_URL: "https://evil.example", CMOTS_TOKEN: "t" } }).status().ready, false);
  assert.equal(createCmots({ env: { CMOTS_BASE_URL: "https://cmots.com.evil.example", CMOTS_TOKEN: "t" } }).status().ready, false);
  const c = createCmots({ env: { CMOTS_BASE_URL: "https://gq.cmots.com/api", CMOTS_TOKEN: "t" }, fetchImpl: () => { throw new Error("called"); } });
  await assert.rejects(() => c.look("https://evil.example/x"), /Only paths/);
});
test("sends the token as a header, then as apikey, and never shows it", async () => {
  const seen = [];
  const c = createCmots({ env: { CMOTS_BASE_URL: "https://gq.cmots.com/api", CMOTS_TOKEN: "SECRET99" }, fetchImpl: async (u, o) => { seen.push([String(u), o.headers.authorization]); return String(u).includes("apikey=") ? reply(200, { data: [{ co_code: 1, echo: "SECRET99" }] }) : reply(401, "no"); } });
  const r = await c.look("/CompanyMaster");
  assert.equal(seen[0][0], "https://gq.cmots.com/api/CompanyMaster"); assert.equal(seen[0][1], "Bearer SECRET99");
  assert.equal(r.sentAs, "apikey"); assert.equal(r.rows, 1); assert.deepEqual(r.fields, ["co_code", "echo"]);
  assert.ok(!JSON.stringify(r).includes("SECRET99"));
});
