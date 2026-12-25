import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
test("Excel functions ask once for many cells and hand each cell its own figure", async () => {
  const fns = {}, calls = [];
  class Err extends Error { constructor(code, m) { super(m); this.code = code; } }
  const ctx = { setTimeout, encodeURIComponent, JSON, Math, Promise, String, CustomFunctions: { associate: (n, f) => { fns[n] = f; }, Error: Err, ErrorCode: { notAvailable: "#N/A" } }, OfficeRuntime: { storage: { getItem: async () => JSON.stringify({ url: "https://x.test/", token: "xr_1" }) } },
    fetch: async (u, o) => { calls.push([u, o]); const b = o.body ? JSON.parse(o.body) : null; return { ok: true, json: async () => (u.endsWith("/v1/values") ? { values: b.items.map(([r, f]) => (r === "BAD" ? { error: "no single stock matches BAD" } : `${r}.${f}`)) } : u.includes("/v1/series") ? { rows: [{ date: "2026-01-01", close: 5 }] } : { results: [{ symbol: "TCS", name: "Tata", rsiD: 25 }] }) }; } };
  vm.runInNewContext(fs.readFileSync(new URL("../public/excel/functions.js", import.meta.url), "utf8"), ctx);
  const meta = JSON.parse(fs.readFileSync(new URL("../public/excel/functions.json", import.meta.url), "utf8")); assert.deepEqual(meta.functions.map((f) => f.id).sort(), Object.keys(fns).sort());
  const [a, b, c] = await Promise.allSettled([fns.VALUE("TCS", "pe"), fns.VALUE("INFY", "roe"), fns.VALUE("BAD", "pe")]);
  assert.equal(a.value, "TCS.pe"); assert.equal(b.value, "INFY.roe"); assert.match(c.reason.message, /no single stock/); assert.equal(calls.length, 1); assert.equal(calls[0][0], "https://x.test/v1/values");
  assert.equal(JSON.stringify(await fns.SERIES("^TNX")), '[["2026-01-01",5]]'); assert.equal(JSON.stringify(await fns.SCREEN("rsiD", "<", 30, "India")), '[["Symbol","Name","rsiD"],["TCS","Tata",25]]');
});
test("the add-in can open inside Excel: its pages may be framed, and every address in the manifest is a file we serve", () => {
  const v = JSON.parse(fs.readFileSync(new URL("../vercel.json", import.meta.url), "utf8")), hit = (p) => v.headers.filter((h) => new RegExp(`^${h.source}$`).test(p)).flatMap((h) => h.headers.map((x) => x.key));
  assert.ok(!hit("/excel/pane.html").includes("X-Frame-Options")); assert.ok(hit("/excel/functions.json").includes("Access-Control-Allow-Origin")); assert.ok(hit("/index.html").includes("X-Frame-Options")); assert.ok(hit("/").includes("X-Frame-Options"));
  const m = fs.readFileSync(new URL("../public/excel/manifest.xml", import.meta.url), "utf8"), urls = [...m.matchAll(/https:\/\/gq-xraydar\.vercel\.app(\/[^"<]*\.[a-z]+)"/g)].map((x) => x[1]); assert.ok(urls.length > 6);
  for (const u of urls) assert.ok(fs.existsSync(new URL(`../public${u}`, import.meta.url)), u);
  const ids = new Set([...m.matchAll(/<bt:\w+ id="([^"]+)"/g)].map((x) => x[1])); for (const [, r] of m.matchAll(/resid="([^"]+)"/g)) { assert.ok(ids.has(r), r); assert.ok(r.length <= 32); }
});
