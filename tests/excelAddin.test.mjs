import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
test("Excel functions ask once for many cells and hand each cell its own figure", async () => {
  const fns = {}, calls = [];
  class Err extends Error { constructor(code, m) { super(m); this.code = code; } }
  const ctx = { setTimeout, encodeURIComponent, JSON, Math, Promise, String, CustomFunctions: { associate: (n, f) => { fns[n] = f; }, Error: Err, ErrorCode: { notAvailable: "#N/A" } }, OfficeRuntime: { storage: { getItem: async () => JSON.stringify({ url: "https://x.test/", token: "xr_1" }) } },
    fetch: async (u, o) => { calls.push([u, o]); const b = o.body ? JSON.parse(o.body) : null; return { ok: true, json: async () => (u.endsWith("/v1/values") ? { values: b.items.map(([r, f]) => (r === "BAD" ? { error: "no single stock matches BAD" } : `${r}.${f}`)) } : u.includes("/v1/series") ? { dates: ["2026-01-01"], close: [5] } : { results: [{ symbol: "TCS", name: "Tata", rsiD: 25 }] }) }; } };
  vm.runInNewContext(fs.readFileSync(new URL("../public/excel/functions.js", import.meta.url), "utf8"), ctx);
  const meta = JSON.parse(fs.readFileSync(new URL("../public/excel/functions.json", import.meta.url), "utf8")); assert.deepEqual(meta.functions.map((f) => f.id).sort(), Object.keys(fns).sort());
  const [a, b, c] = await Promise.allSettled([fns.VALUE("TCS", "pe"), fns.VALUE("INFY", "roe"), fns.VALUE("BAD", "pe")]);
  assert.equal(a.value, "TCS.pe"); assert.equal(b.value, "INFY.roe"); assert.match(c.reason.message, /no single stock/); assert.equal(calls.length, 1); assert.equal(calls[0][0], "https://x.test/v1/values");
  assert.equal(JSON.stringify(await fns.SERIES("^TNX")), '[["2026-01-01",5]]'); assert.equal(JSON.stringify(await fns.SCREEN("rsiD", "<", 30, "India")), '[["Symbol","Name","rsiD"],["TCS","Tata",25]]');
});
