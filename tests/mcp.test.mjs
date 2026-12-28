// The MCP connector: protocol, sign-in, tools. No database: the pool, the data layer and the accounts are stand-ins.
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { createMcp, registerMcp, createSigner, goodRedirect, redirectAllowed, fitAnswer, checkArgs, MCP_SCOPES } from "../server/lib/mcp.mjs";
import { createMcpTools } from "../server/lib/mcpTools.mjs";
import { createRouter, readJson, HttpError } from "../server/lib/http.mjs";

const USERS = { u1: { id: "u1", email: "a@gquants.com", role: "analyst", audience: "inhouse" }, u2: { id: "u2", email: "x@else.com", role: "analyst", audience: "outside" }, u3: { id: "u3", email: "v@gquants.com", role: "viewer", audience: "inhouse" } };
const SEC = [{ id: "id-1", symbol: "INFY", name: "Infosys Limited", country: "India", exchange: "NSE", assetClass: "Stock", sector: "IT", currency: "INR" }, { id: "id-2", symbol: "VOD.L", name: "Vodafone", country: "United Kingdom", exchange: "LSE", assetClass: "Stock", sector: "Telecom", currency: "GBp" },
  { id: "id-3", symbol: "AAA", name: "Alpha One", country: "India", assetClass: "Stock", currency: "INR" }, { id: "id-4", symbol: "AAA", name: "Alpha Two", country: "Japan", assetClass: "Stock", currency: "JPY" }];

function world({ outsideAllowed = false } = {}) {
  const live = new Map(), audited = [];
  const tokens = {
    async create(user, { name, scopes }) { const token = `xr_${crypto.randomBytes(8).toString("hex")}`; live.set(token, { userId: user.id, scopes, name }); return { id: live.size, prefix: token.slice(0, 10), scopes, token }; },
    async verify(req) { const t = String(req.headers.authorization || "").replace(/^(Token|Bearer)\s+/i, ""); const x = live.get(t); if (!x) throw new HttpError(401, "token unknown or revoked"); return { ...x, prefix: t.slice(0, 10) }; },
  };
  const pool = { async query(sql, p) {
    if (/from tas_fx/.test(sql)) return { rows: [{ currency: "INR", d: ["2026-01-01"], rate: [0.0125] }, { currency: "GBP", d: ["2026-01-01"], rate: [1.25] }].filter((r) => p[0].includes(r.currency)) };
    if (/from tas_filing/.test(sql)) return { rows: [{ at: "2026-12-23 18:00", symbol: "INFY", name: "Infosys", kind: "Buyback", text: "Buyback approved", document: "https://x" }] };
    if (/revoked_at = now\(\) where token_hash/.test(sql)) { for (const t of live.keys()) if (crypto.createHash("sha256").update(t).digest("hex") === p[0]) live.delete(t); return { rows: [] }; }
    return { rows: [] };
  } };
  const today = new Date().toISOString().slice(0, 10);
  const bars = (c) => ({ time: ["2026-12-21", today], open: c, high: c, low: c, close: c, volume: [1, 1] });
  const data = {
    async resolve(q) { return SEC.filter((s) => s.id === q || s.symbol === String(q).toUpperCase() || s.name.toLowerCase().includes(String(q).toLowerCase())); },
    async get() { return { info: { asOf: "2026-12-23" }, secById: new Map(SEC.map((s) => [s.id, s])), rowById: new Map([["id-1", { flat: { ret1M: 4.2, glocomLabel: "US 80 80" } }]]), countries: ["India"], sectors: ["IT"] }; },
    api: { async barsMany(ids) { return new Map([["id-1", bars([1500, 1600])], ["id-2", bars([80, 100])]].filter(([k]) => ids.includes(k))); }, async bars() { return bars([1, 2]); }, async glocomGroups() { return null; } },
  };
  const analysis = { async stock(ref) { return ref === "BOOM" ? Promise.reject(new Error("secret table name")) : { instrument: { symbol: ref }, glocom: { label: "US 80 80" } }; }, async screen(a) { return { got: a, results: [{ symbol: "INFY", links: { a: 1 }, chart: "c" }] }; } };
  const saved = {};
  const userdata = { saved, async updateDoc(id, key, fn, fallback) { saved[key] = await fn(structuredClone(saved[key] ?? (await this.getDoc(id, key)) ?? fallback)); return {}; }, async getDoc(id, key) {
    if (saved[key]) return saved[key]; if (["screens", "alerts.rules", "notes"].includes(key)) return null;
    if (id !== "u1") return key === "portfolios" ? [] : {};
    return key === "watchlists" ? { w: { name: "Core", ids: ["id-1"], meta: { "id-1": { target: 1800 } } } }
      : [{ id: "p", name: "Demo Fund", base: "INR", txs: [{ id: "t1", type: "buy", ref: "s:id-1", date: "2026-02-01", qty: 10, price: 1000 }, { id: "t2", type: "buy", ref: "s:id-2", date: "2026-02-01", qty: 100, price: 80 }] }];
  } };
  const auth = { async byId(id) { return USERS[id] || null; }, async web(req) { const u = USERS[req.headers["x-user"]]; if (!u) throw new HttpError(401, "sign in required"); return u; } };
  const cfg = { agentSecret: "test-secret", appUrl: "https://app.example", publicUrl: "" };
  const mcp = createMcp({ cfg, tools: createMcpTools({ pool, data, analysis, userdata, digests: null, news: null, newsTv: null }), tokens, auth, audit: { event: (e) => audited.push(e) }, pool, outsideAllowed });
  const r = createRouter(); registerMcp(r, { mcp, auth, readJson });
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://x"), m = r.match(req.method, url.pathname);
    try { const out = await m.handler(req, m.params, url); if (out?.__raw) { res.writeHead(out.__raw.status, out.__raw.headers); return res.end(out.__raw.body); } res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(out)); }
    catch (e) { res.writeHead(e.status || 500, { "content-type": "application/json" }); res.end(JSON.stringify({ error: e.message })); }
  });
  return { server, tokens, live, audited };
}
async function withWorld(fn, opt) { const w = world(opt); await new Promise((r) => w.server.listen(0, "127.0.0.1", r)); w.base = `http://127.0.0.1:${w.server.address().port}`; try { await fn(w); } finally { w.server.closeAllConnections?.(); w.server.close(); } }
const rpc = async (w, token, method, params, extra = {}) => { const r = await fetch(`${w.base}/mcp`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(token ? { authorization: `Bearer ${token}` } : {}), ...extra }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }); return { status: r.status, headers: r.headers, json: await r.json().catch(() => null) }; };
const key = async (w, user = "u1", scopes = MCP_SCOPES) => (await w.tokens.create(USERS[user], { name: "k", scopes })).token;
const text = (x) => x.json.result.content[0].text;

test("without a key the answer says where to sign in", () => withWorld(async (w) => {
  const r = await rpc(w, null, "initialize", {});
  assert.equal(r.status, 401);
  const url = r.headers.get("www-authenticate").match(/resource_metadata="([^"]+)"/)[1];
  const meta = await (await fetch(url)).json();
  assert.equal(meta.resource, `${w.base}/mcp`);
  const as = await (await fetch(`${meta.authorization_servers[0]}/.well-known/oauth-authorization-server`)).json();
  assert.deepEqual(as.code_challenge_methods_supported, ["S256"]);
}));

/** Walks the whole sign-in as an AI app would. */
async function signIn(w, { user = "u1", allow = true, scopes, tamper = {} } = {}) {
  const redirect = "https://claude.example/callback";
  const reg = await (await fetch(`${w.base}/oauth/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Claude <b>", redirect_uris: [redirect] }) })).json();
  const verifier = crypto.randomBytes(32).toString("base64url"), challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  const q = new URLSearchParams({ client_id: reg.client_id, redirect_uri: redirect, response_type: "code", code_challenge: challenge, code_challenge_method: "S256", state: "s/1", scope: "market personal", resource: `${w.base}/mcp` });
  const a = await fetch(`${w.base}/oauth/authorize?${q}`, { redirect: "manual" });
  assert.equal(a.status, 302);
  const go = new URL(a.headers.get("location")); assert.equal(go.origin, "https://app.example");
  const req = new URLSearchParams(go.hash.split("?")[1]).get("req");
  const ask = await fetch(`${w.base}/api/mcp/request?req=${encodeURIComponent(req)}`, { headers: { "x-user": user } });
  const d = await fetch(`${w.base}/api/mcp/decide`, { method: "POST", headers: { "x-user": user, "content-type": "application/json" }, body: JSON.stringify({ req, allow, scopes }) });
  const dj = await d.json();
  if (!d.ok) return { ask: await ask.json(), refused: d.status };
  const back = new URL(dj.redirect);
  const form = { grant_type: "authorization_code", code: back.searchParams.get("code") || "", redirect_uri: redirect, client_id: reg.client_id, code_verifier: verifier, ...tamper };
  const tok = () => fetch(`${w.base}/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(form) });
  return { ask: await ask.json(), back, tok, reg };
}

test("the whole sign-in: ask, allow, key, use, disconnect; a code works once", () => withWorld(async (w) => {
  const s = await signIn(w);
  assert.equal(s.ask.app, "Claude b"); assert.equal(s.ask.returnsTo, "claude.example");
  assert.deepEqual(s.ask.scopes.map((x) => x.id), ["market", "personal"]);
  assert.equal(s.back.searchParams.get("state"), "s/1");
  const t1 = await s.tok(); const t = await t1.json();
  assert.equal(t.token_type, "Bearer"); assert.equal(t.scope, "market personal");
  assert.equal((await s.tok()).status, 400, "second use of the code");
  const list = await rpc(w, t.access_token, "tools/list");
  const names = list.json.result.tools.map((x) => x.name);
  assert.ok(names.includes("get_stock") && names.includes("get_my_portfolio")); assert.ok(!names.includes("get_option_chain"), "not allowed to read derivatives");
  await fetch(`${w.base}/oauth/revoke`, { method: "POST", body: new URLSearchParams({ token: t.access_token }) });
  assert.equal((await rpc(w, t.access_token, "ping")).status, 401);
}));

test("sign-in refuses what it should", () => withWorld(async (w) => {
  const no = await signIn(w, { allow: false });
  assert.equal(no.back.searchParams.get("error"), "access_denied"); assert.equal(no.back.searchParams.get("code"), null);
  assert.equal((await (await signIn(w, { tamper: { code_verifier: "x".repeat(43) } })).tok()).status, 400);
  assert.equal((await (await signIn(w, { tamper: { redirect_uri: "https://evil.example/" } })).tok()).status, 400);
  assert.equal((await (await signIn(w, { tamper: { client_id: "other" } })).tok()).status, 400);
  const out = await signIn(w, { user: "u2" }); assert.equal(out.ask.allowed, false); assert.equal(out.refused, 403);
  assert.equal((await signIn(w, { user: "u3" })).refused, 403, "a viewer has no keys");
  // an address the app did not register is never redirected to
  const reg = (await signIn(w)).reg;
  const a = await fetch(`${w.base}/oauth/authorize?${new URLSearchParams({ client_id: reg.client_id, redirect_uri: "https://evil.example/", response_type: "code" })}`, { redirect: "manual" });
  assert.equal(a.status, 400); assert.equal(a.headers.get("location"), null);
  const bad = await fetch(`${w.base}/oauth/register`, { method: "POST", body: JSON.stringify({ redirect_uris: ["javascript:alert(1)"] }) });
  assert.equal(bad.status, 400);
}));

test("addresses an app may return to", () => {
  for (const u of ["https://claude.ai/api/mcp/auth_callback", "http://localhost:3118/cb", "http://127.0.0.1/cb", "cursor://anysphere.cursor/cb"]) assert.ok(goodRedirect(u), u);
  for (const u of ["http://evil.example/", "javascript:alert(1)", "data:text/html,x", "https://a@b.example/", "https://x.example/#f", "nonsense"]) assert.ok(!goodRedirect(u), u);
  assert.ok(redirectAllowed(["http://localhost:1/cb"], "http://localhost:5555/cb"), "the port of this computer may change");
  assert.ok(!redirectAllowed(["http://localhost:1/cb"], "http://localhost:1/other"));
  assert.ok(!redirectAllowed(["https://a.example/cb"], "https://a.example/cb2"));
});

test("signed notes cannot be changed, mixed up or kept past their time", async () => {
  const s = createSigner("k"), t = s.seal("code", { a: 1 }, 1000);
  assert.equal(s.open("code", t).a, 1); assert.equal(s.open("client", t), null); assert.equal(createSigner("other").open("code", t), null);
  assert.equal(s.open("code", `${Buffer.from('{"a":2,"k":"code"}').toString("base64url")}.${t.split(".")[1]}`), null);
  assert.equal(s.open("code", s.seal("code", {}, -1)), null); assert.equal(s.open("code", ""), null);
});

test("protocol: versions, notifications, unknown methods and tools", () => withWorld(async (w) => {
  const k = await key(w);
  assert.equal((await rpc(w, k, "initialize", { protocolVersion: "2025-06-18" })).json.result.protocolVersion, "2025-06-18");
  assert.equal((await rpc(w, k, "initialize", { protocolVersion: "1999-01-01" })).json.result.protocolVersion, "2025-11-25");
  assert.equal((await rpc(w, k, "nope")).json.error.code, -32601);
  assert.equal((await rpc(w, k, "tools/call", { name: "nope" })).json.error.code, -32602);
  assert.equal((await rpc(w, k, "ping", {}, { "mcp-protocol-version": "1999-01-01" })).status, 400);
  const n = await fetch(`${w.base}/mcp`, { method: "POST", headers: { authorization: `Bearer ${k}` }, body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) });
  assert.equal(n.status, 202);
  assert.equal((await fetch(`${w.base}/mcp`)).status, 405);
}));

const EDITS = ["edit_my_watchlist", "save_my_screen", "save_my_alert", "add_my_note"];
test("tools: every one says whether it changes something, described, and has a checked input", () => withWorld(async (w) => {
  const { tools } = (await rpc(w, await key(w), "tools/list")).json.result;
  assert.ok(tools.length >= 18, `${tools.length} tools`);
  assert.equal(new Set(tools.map((t) => t.name)).size, tools.length);
  for (const t of tools) {
    assert.match(t.name, /^[a-z_]{3,40}$/); assert.equal(t.annotations.readOnlyHint, !EDITS.includes(t.name), t.name); assert.equal(t.inputSchema.type, "object");
    assert.ok(t.description.length > 30, t.name); assert.ok(!/\b(buy now|strong buy|recommend)/i.test(t.description), t.name);
    for (const r of t.inputSchema.required) assert.ok(t.inputSchema.properties[r], `${t.name}: ${r}`);
    for (const [k, p] of Object.entries(t.inputSchema.properties)) assert.ok(p.description || p.type === "array", `${t.name}.${k}`);
  }
}));

test("tools: wrong inputs and faults come back as words, never as internals", () => withWorld(async (w) => {
  const k = await key(w), call = (name, args) => rpc(w, k, "tools/call", { name, arguments: args });
  let r = await call("get_stock", {}); assert.ok(r.json.result.isError); assert.match(text(r), /missing: stock/);
  r = await call("get_stock", { stock: "INFY", extra: 1 }); assert.match(text(r), /unknown input "extra"/);
  r = await call("get_stock", { stock: "BOOM" }); assert.ok(r.json.result.isError); assert.ok(!/secret/.test(text(r)));
  r = await call("read_chart", { stock: "AAA" }); assert.match(text(r), /more than one.*id-3.*id-4/s);
  r = await call("get_company_filings", { stock: "VOD.L" }); assert.match(text(r), /Indian companies only/);
  r = await call("get_price_history", { stock: "INFY", from: "last week" }); assert.match(text(r), /must be a date/);
  assert.ok(w.audited.some((e) => e.action === "mcp:get_stock" && e.detail.ok === false));
}));

test("tools: own portfolio in its own currency, pence handled, only your own", () => withWorld(async (w) => {
  const r = await rpc(w, await key(w), "tools/call", { name: "get_my_portfolio", arguments: { name: "demo" } });
  const p = JSON.parse(text(r));
  assert.equal(p.currency, "INR"); assert.equal(p.holdings.length, 2);
  const infy = p.holdings.find((x) => x.symbol === "INFY"), vod = p.holdings.find((x) => x.symbol === "VOD.L");
  assert.equal(infy.value, 16000); assert.equal(infy.profit_pct, 60);
  assert.equal(vod.value, 10000); // 100 shares x 100 pence = GBP 100 x (1.25 / 0.0125)
  assert.equal(p.totals.value, 26000);
  const w1 = JSON.parse(text(await rpc(w, await key(w), "tools/call", { name: "get_my_watchlists", arguments: { name: "Core" } })));
  assert.equal(w1.rows[0].target, 1800); assert.equal(w1.rows[0].ret1M, 4.2);
  const noScope = await rpc(w, await key(w, "u1", ["market"]), "tools/call", { name: "get_my_portfolio", arguments: {} });
  assert.ok(noScope.json.result.isError);
}));

test("outside members: closed by default; when opened, no GLOCOM reaches them", async () => {
  await withWorld(async (w) => assert.equal((await rpc(w, await key(w, "u2"), "tools/list")).status, 403));
  await withWorld(async (w) => assert.ok(!/80 80|glocom/i.test(text(await rpc(w, await key(w, "u2"), "tools/call", { name: "get_stock", arguments: { stock: "INFY" } })))), { outsideAllowed: true });
});

test("long answers are shortened and say so; inputs are checked", () => {
  const big = { a: 1, rows: Array.from({ length: 5000 }, (_, i) => ({ i, t: "x".repeat(30) })) };
  const t = fitAnswer(big, 20_000); assert.ok(t.length <= 20_000); const j = JSON.parse(t); assert.match(j.shortened, /of 5000 shown/); assert.ok(j.rows.length > 100);
  assert.equal(fitAnswer({ a: 1 }), '{"a":1}');
  const s = { properties: { n: { type: "integer" }, e: { type: "string", enum: ["x"] } }, required: [] };
  assert.equal(checkArgs(s, { n: "5" }), null); assert.match(checkArgs(s, { n: "abc" }), /number/); assert.match(checkArgs(s, { e: "y" }), /one of x/); assert.match(checkArgs(s, []), /object/);
});

test("edit tools: only with the edit permission; they add, never overwrite, and say what changed", () => withWorld(async (w) => {
  const ro = await key(w, "u1", ["market", "personal"]);
  assert.ok(!(await rpc(w, ro, "tools/list")).json.result.tools.some((t) => EDITS.includes(t.name)));
  let r = await rpc(w, ro, "tools/call", { name: "add_my_note", arguments: { stock: "INFY", text: "x" } }); assert.match(text(r), /not given access/);
  const k = await key(w), call = async (name, args) => { const x = await rpc(w, k, "tools/call", { name, arguments: args }); return x.json.result.isError ? { err: text(x) } : JSON.parse(text(x)); };
  r = await call("edit_my_watchlist", { watchlist: "core", add: ["VOD.L", "INFY", "NOPE"] });
  assert.deepEqual([r.added, r.already_there, r.stocks_now, r.not_done.length, r.made], [["VOD.L"], ["INFY"], 2, 1, false]);
  assert.equal((await call("get_my_watchlists", { name: "Core" })).rows.find((x) => x.symbol === "INFY").target, 1800, "what was there stays");
  r = await call("edit_my_watchlist", { watchlist: "Core", remove: ["INFY"] }); assert.deepEqual([r.removed, r.stocks_now], [["INFY"], 1]);
  assert.match((await call("edit_my_watchlist", { watchlist: "New", add: ["INFY"] })).err, /no watchlist is called.*Core/);
  assert.equal((await call("edit_my_watchlist", { watchlist: "New", add: ["INFY"], create: true })).made, true);
  r = await call("save_my_screen", { name: "Hot", conditions: [{ field: "rsiW", op: "between", value: [60, 80] }] }); assert.deepEqual(r.conditions, [{ field: "rsiW", op: "between", value: 60, value2: 80 }]);
  assert.match((await call("save_my_screen", { name: "hot", conditions: [{ field: "rsiW", op: ">", value: 1 }] })).err, /exists already/);
  assert.match((await call("save_my_screen", { name: "Bad", conditions: [{ field: "nope", op: ">", value: 1 }] })).err, /unknown field/);
  assert.match((await call("save_my_screen", { name: "Bad", conditions: [{ field: "rsiW", op: "is", value: 1 }] })).err, /does not work/);
  r = await call("save_my_alert", { rule: "rsi_cross_above", stock: "INFY", settings: { level: 65 } }); assert.match(r.saved, /INFY: RSI\(14\) rises above 65 \(D\)/);
  assert.ok((await call("save_my_alert", { rule: "rsi_cross_above", stock: "INFY", settings: { level: 65 } })).already_there);
  assert.match((await call("save_my_alert", { rule: "rsi_cross_above" })).err, /either a stock or a watchlist/);
  assert.equal((await call("add_my_note", { stock: "INFY", text: " Look again " })).text, "Look again");
}));
