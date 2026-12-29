// SS Chat end to end against an EMPTY local Postgres (SS_TEST_DATABASE_URL); without it only the password part runs.
import test from "node:test";
import assert from "node:assert/strict";
import { hashPassword, checkPassword } from "../server/lib/ownAuth.mjs";
test("a password is kept only as a salted hash", async () => {
  const a = await hashPassword("correct horse"), b = await hashPassword("correct horse"); assert.notEqual(a, b); assert.ok(!a.includes("horse"));
  assert.equal(await checkPassword("correct horse", a), true); assert.equal(await checkPassword("wrong horse", a), false); assert.equal(await checkPassword("x", null), false);
});
const DB = process.env.SS_TEST_DATABASE_URL;
test("SS Chat: accounts, chats, record and bots", { skip: !DB && "set SS_TEST_DATABASE_URL" }, async () => {
  assert.match(DB, /localhost|127\.0\.0\.1/); const { createSsChat } = await import("../server/ssChat.mjs"), sent = [];
  const { server, pool } = await createSsChat({ DATABASE_URL: DB, APP_URL: "https://chat.test" }, { log: () => {}, mail: async (...a) => { sent.push(a); } });
  await pool.query("delete from tas_room; delete from tas_user; delete from ss_login"); await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body, key, h = {}) => { const r = await fetch(base + path, { method, headers: { ...(body && !Buffer.isBuffer(body) ? { "content-type": "application/json" } : {}), ...(key ? { authorization: key.startsWith("gqb_") ? `Bot ${key}` : `Bearer ${key}` } : {}), ...h }, body: body ? (Buffer.isBuffer(body) ? body : JSON.stringify(body)) : undefined }), t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* text */ } return { s: r.status, j, t }; };
  try {
    const join = async (email, username) => { assert.equal((await call("POST", "/api/auth/signup", { email, password: "password-1", username })).s, 200); const r = await call("POST", "/auth/v1/token?grant_type=password", { email, password: "password-1" }); assert.equal(r.s, 200); assert.equal(r.j.user.email, email); return r.j; };
    const A = await join("ann@x.test", "Ann"), B = await join("bob@x.test", "Bob"), C = await join("cat@x.test", "Cat"), a = A.access_token, b = B.access_token, c = C.access_token;
    assert.equal((await call("POST", "/api/auth/signup", { email: "ann@x.test", password: "password-1", username: "ann2" })).s, 409);
    assert.equal((await call("POST", "/api/auth/signup", { email: "other@x.test", password: "password-1", username: "ANN" })).s, 409); assert.equal((await call("POST", "/api/auth/signup", { email: "other@x.test", password: "password-1", username: "a b" })).s, 400); assert.equal((await call("POST", "/api/auth/signup", { email: "gb@made.up", password: "password-1", username: "GB" })).s, 200);
    for (let i = 0; i < 12; i++) assert.equal((await call("POST", "/auth/v1/token?grant_type=password", { email: "gb", password: "password-1" })).s, 200);
    assert.equal((await call("POST", "/auth/v1/token?grant_type=password", { email: "ann@x.test", password: "nope-nope" })).j.error_code, "invalid_credentials"); assert.equal((await call("GET", "/api/rooms")).s, 401);
    assert.equal((await call("GET", "/api/rooms", null, `${a.slice(0, -3)}abc`)).s, 401);
    assert.equal((await call("POST", "/auth/v1/token?grant_type=refresh_token", { refresh_token: A.refresh_token })).s, 200);
    // chats: only members read them
    const bobId = (await call("GET", "/api/people?q=bob", null, a)).j[0].id, g = (await call("POST", "/api/rooms", { kind: "group", name: "Custody", members: [bobId] }, a)).j;
    const m1 = (await call("POST", `/api/rooms/${g.id}/messages`, { body: "Please settle ABC, 100%" }, a)).j; await call("POST", `/api/rooms/${g.id}/messages`, { body: "=1+1", replyTo: m1.id }, b);
    assert.equal((await call("GET", `/api/rooms/${g.id}/messages`, null, b)).j.messages.length, 2); assert.equal((await call("GET", `/api/rooms/${g.id}/messages`, null, c)).s, 403); assert.equal((await call("GET", `/api/rooms/${g.id}/export`, null, c)).s, 403);
    const f = (await call("POST", `/api/rooms/${g.id}/files?name=note.txt`, Buffer.from("hello"), a, { "content-type": "text/plain" })).j; await call("POST", `/api/rooms/${g.id}/messages`, { body: "", attachments: [{ type: "file", fileId: f.id, name: f.name, mime: f.mime, size: f.size }] }, a); assert.equal((await call("GET", `/api/files/${f.id}`, null, c)).s, 403);
    const csv = (await call("GET", `/api/rooms/${g.id}/export`, null, b)).t; assert.match(csv, /"Ann","Please settle ABC, 100%"/); assert.match(csv, /"'=1\+1"/); assert.match(csv, /note\.txt/);
    // a bot: only the chats it is in, by header, by link and by MCP
    const { bot, token } = (await call("POST", "/api/bots", { name: "GB" }, a)).j, rpc = (method, params) => call("POST", `/mcp?key=${token}`, { jsonrpc: "2.0", id: 1, method, params });
    assert.match((await call("GET", `/api/bot/v1/read?key=${token}`)).t, /not in any chat/); assert.equal((await call("GET", `/api/bot/v1/files/${f.id}?key=${token}`)).s, 404);
    await call("POST", `/api/rooms/${g.id}/bots`, { botId: bot.id }, a); const other = (await call("POST", "/api/rooms", { kind: "group", name: "Secret" }, c)).j; await call("POST", `/api/rooms/${other.id}/messages`, { body: "settle in secret" }, c);
    assert.match((await call("GET", `/api/bot/v1/read?key=${token}`)).t, /Ann: Please settle ABC/); assert.equal((await call("GET", `/api/bot/v1/files/${f.id}?key=${token}`)).t, "hello"); assert.equal((await call("GET", `/api/bot/v1/say?key=${token}&text=Noted`)).s, 200);
    assert.equal((await rpc("initialize", { protocolVersion: "2025-06-18" })).j.result.serverInfo.name, "ss-chat"); assert.equal((await rpc("tools/list")).j.result.tools.length, 5); assert.equal((await call("POST", `/mcp?key=${token}`, { jsonrpc: "2.0", method: "notifications/initialized" })).s, 202);
    const found = (await rpc("tools/call", { name: "search_messages", arguments: { query: "settle" } })).j.result.structuredContent.messages; assert.deepEqual(found.map((m) => m.chat), ["Custody"]); assert.equal((await rpc("tools/call", { name: "search_messages", arguments: { query: "%" } })).j.result.structuredContent.messages.length, 1);
    assert.equal((await rpc("tools/call", { name: "read_messages", arguments: { chat: other.id } })).j.result.isError, true); assert.equal((await rpc("tools/call", { name: "send_message", arguments: { chat: "custody", text: "Done" } })).j.result.structuredContent.sent, true);
    assert.equal((await call("GET", `/api/rooms/${g.id}/messages`, null, b)).j.messages.at(-1).author.name, "GB"); assert.equal((await call("POST", "/mcp?key=gqb_wrong", { jsonrpc: "2.0", id: 1, method: "ping" })).s, 401);
    // the reset mail works once; a new password ends the other sessions
    assert.equal((await call("POST", "/auth/v1/recover", { email: "nobody@x.test" })).s, 200); assert.equal((await call("POST", "/auth/v1/recover", { email: "bob@x.test" })).s, 200); assert.equal(sent.length, 1); const hash = /token_hash=([\w-]+)/.exec(sent[0][2])[1];
    const R = await call("POST", "/auth/v1/verify", { token_hash: hash, type: "recovery" }); assert.equal(R.s, 200); assert.equal((await call("POST", "/auth/v1/verify", { token_hash: hash })).s, 403);
    assert.equal((await call("PUT", "/auth/v1/user", { password: "password-2" }, R.j.access_token)).s, 200); assert.equal((await call("GET", "/api/rooms", null, b)).s, 401); assert.equal((await call("POST", "/auth/v1/token?grant_type=refresh_token", { refresh_token: B.refresh_token })).s, 400);
    assert.equal((await call("POST", "/auth/v1/logout?scope=local", null, a)).s, 204); assert.equal((await call("GET", "/api/me", null, a)).s, 401); assert.equal((await call("GET", "/health")).j.app, "ss-chat");
  } finally { server.close(); await pool.end(); }
});
