// SS Chat end to end against an EMPTY local Postgres (SS_TEST_DATABASE_URL); without it only the password part runs.
import test from "node:test";
import assert from "node:assert/strict";
import { hashPassword, checkPassword } from "../server/lib/ownAuth.mjs";
test("a password is kept only as a salted hash", async () => {
  const a = await hashPassword("correct horse"), b = await hashPassword("correct horse"); assert.notEqual(a, b); assert.ok(!a.includes("horse"));
  assert.equal(await checkPassword("correct horse", a), true); assert.equal(await checkPassword("wrong horse", a), false); assert.equal(await checkPassword("x", null), false);
});
const DB = process.env.SS_TEST_DATABASE_URL;
test("SS Chat: accounts, chats, record", { skip: !DB && "set SS_TEST_DATABASE_URL" }, async () => {
  assert.match(DB, /localhost|127\.0\.0\.1/); const { createSsChat } = await import("../server/ssChat.mjs"), sent = [];
  const { server, pool } = await createSsChat({ DATABASE_URL: DB, APP_URL: "https://chat.test" }, { log: () => {}, mail: async (...a) => { sent.push(a); } });
  await pool.query("delete from tas_room; delete from tas_user; delete from ss_login"); await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body, key, h = {}) => { const r = await fetch(base + path, { method, headers: { ...(body && !Buffer.isBuffer(body) ? { "content-type": "application/json" } : {}), ...(key ? { authorization: key.startsWith("gqb_") ? `Bot ${key}` : `Bearer ${key}` } : {}), ...h }, body: body ? (Buffer.isBuffer(body) ? body : JSON.stringify(body)) : undefined }), t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* text */ } return { s: r.status, j, t }; };
  try {
    const join = async (email, username) => { assert.equal((await call("POST", "/api/auth/signup", { email, password: "password-1", username })).s, 200); const r = await call("POST", "/auth/v1/token?grant_type=password", { email, password: "password-1" }); assert.equal(r.s, 200); assert.equal(r.j.user.email, email); return r.j; };
    const A = await join("ann@x.test", "Ann"), B = await join("bob@x.test", "Bob"), C = await join("cat@x.test", "Cat"), a = A.access_token, b = B.access_token, c = C.access_token;
    assert.equal((await call("POST", "/api/auth/signup", { email: "ann@x.test", password: "password-1", username: "ann2" })).s, 409);
    assert.equal((await call("POST", "/api/auth/signup", { email: "other@x.test", password: "password-1", username: "ANN" })).s, 409); assert.equal((await call("POST", "/api/auth/signup", { email: "other@x.test", password: "password-1", username: "a@b" })).s, 400); assert.equal((await call("POST", "/api/auth/signup", { email: "gb@made.up", password: "password-1", username: "GB" })).s, 200);
    for (let i = 0; i < 12; i++) assert.equal((await call("POST", "/auth/v1/token?grant_type=password", { email: "gb", password: "password-1" })).s, 200);
    assert.equal((await call("POST", "/auth/v1/token?grant_type=password", { email: "ann@x.test", password: "nope-nope" })).j.error_code, "invalid_credentials"); assert.equal((await call("GET", "/api/rooms")).s, 401);
    assert.equal((await call("GET", "/api/rooms", null, `${a.slice(0, -3)}abc`)).s, 401);
    assert.equal((await call("POST", "/auth/v1/token?grant_type=refresh_token", { refresh_token: A.refresh_token })).s, 200);
    const sir = await call("POST", "/api/auth/signup", { email: "sir@x.test", password: "simple", username: " Shankar  Sharma " }); assert.equal(sir.s, 200); assert.equal((await call("POST", "/auth/v1/token?grant_type=password", { email: "shankar sharma", password: "simple" })).s, 200);
    assert.equal((await call("GET", "/api/people?q=shankar%20sh", null, a)).j[0].name, "Shankar Sharma"); assert.equal((await call("POST", "/api/auth/signup", { email: "s2@x.test", password: "123", username: "zz" })).s, 400);
    assert.equal((await call("POST", "/api/auth/signup", { password: "1234", username: "No Mail" })).s, 200); assert.equal((await call("POST", "/auth/v1/token?grant_type=password", { email: "No Mail", password: "1234" })).s, 200);
    // found by name, @username, exact email and a made-up number; the number belongs to one person
    assert.equal((await call("PATCH", "/api/me", { phone: "+999 1234 5678" }, b)).s, 200); assert.ok((await call("PATCH", "/api/me", { phone: "99912345678" }, c)).s >= 400);
    for (const q of ["Bo", "@bob", "bob@x.test", "+999 1234 5678", "12345678", "1234"]) { const x = (await call("GET", `/api/people?q=${encodeURIComponent(q)}`, null, a)).j; assert.equal(x[0]?.name, "Bob", q); assert.ok(!JSON.stringify(x).includes("5678") && !JSON.stringify(x).includes("x.test")); }
    // everybody can be found: nothing typed = all, a letter = the names that start with it; no email or number in the answer
    const names = async (q) => (await call("GET", `/api/people?q=${encodeURIComponent(q)}`, null, a)).j.map((x) => x.name);
    assert.ok((await names("")).includes("Bob") && (await names("")).length >= 4 && !(await names("")).includes("Ann")); assert.deepEqual(await names("b"), ["Bob"]); assert.deepEqual(await names("S"), ["Shankar Sharma"]); assert.deepEqual(await names("%"), []); assert.equal((await names("sharma"))[0], "Shankar Sharma");
    assert.ok(!(await call("GET", "/api/people?q=", null, a)).t.includes("@"));
    // chats: only members read them
    const bobId = (await call("GET", "/api/people?q=bob", null, a)).j[0].id, g = (await call("POST", "/api/rooms", { kind: "group", name: "Custody", members: [bobId] }, a)).j;
    // an admin of a group makes admins too; a member does not; the owner stays
    const caraId = (await call("GET", "/api/people?q=cara", null, a)).j[0]?.id, role = (id, r, t) => call("PATCH", `/api/rooms/${g.id}/members/${id}`, { role: r }, t);
    if (caraId) { await call("POST", `/api/rooms/${g.id}/members`, { userIds: [caraId] }, a); assert.equal((await role(caraId, "admin", b)).s, 403); assert.equal((await role(bobId, "admin", a)).s, 200); assert.equal((await role(caraId, "admin", b)).s, 200); await role(bobId, "member", a); assert.equal((await call("DELETE", `/api/rooms/${g.id}/members/${caraId}`, null, a)).s, 200); }
    const m1 = (await call("POST", `/api/rooms/${g.id}/messages`, { body: "Please settle ABC, 100%" }, a)).j; await call("POST", `/api/rooms/${g.id}/messages`, { body: "=1+1", replyTo: m1.id }, b);
    assert.equal((await call("GET", `/api/rooms/${g.id}/messages`, null, b)).j.messages.length, 2); assert.equal((await call("GET", `/api/rooms/${g.id}/messages`, null, c)).s, 403); assert.equal((await call("GET", `/api/rooms/${g.id}/export`, null, c)).s, 403);
    const f = (await call("POST", `/api/rooms/${g.id}/files?name=note.txt`, Buffer.from("hello"), a, { "content-type": "text/plain" })).j; await call("POST", `/api/rooms/${g.id}/messages`, { body: "", attachments: [{ type: "file", fileId: f.id, name: f.name, mime: f.mime, size: f.size }] }, a); assert.equal((await call("GET", `/api/files/${f.id}`, null, c)).s, 403);
    const csv = (await call("GET", `/api/rooms/${g.id}/export`, null, b)).t; assert.match(csv, /"Ann","Please settle ABC, 100%"/); assert.match(csv, /"'=1\+1"/); assert.match(csv, /note\.txt/);
    // voice notes, search inside a chat, its files, typing and last seen
    const v = (await call("POST", `/api/rooms/${g.id}/files?name=voice-7s.webm`, Buffer.from("sound"), b, { "content-type": "audio/webm;codecs=opus" })).j; assert.equal(v.mime, "audio/webm");
    await call("POST", `/api/rooms/${g.id}/messages`, { body: "", attachments: [{ type: "file", fileId: v.id, name: v.name, mime: v.mime, size: v.size }] }, b); assert.equal((await call("GET", "/api/rooms", null, a)).j[0].last.body, "🎤 Voice message");
    assert.deepEqual((await call("GET", `/api/rooms/${g.id}/search?q=SETTLE`, null, b)).j.map((x) => x.id), [m1.id]); assert.equal((await call("GET", `/api/rooms/${g.id}/search?q=settle`, null, c)).s, 403); assert.equal((await call("GET", `/api/rooms/${g.id}/media`, null, a)).j.length, 2); assert.equal((await call("GET", `/api/rooms/${g.id}/media`, null, c)).s, 403);
    await call("POST", `/api/rooms/${g.id}/typing`, {}, b); let pr = (await call("GET", `/api/rooms/${g.id}/messages`, null, a)).j.presence; assert.deepEqual([pr.typing[0].name, pr.online], ["Bob", 1]); assert.equal((await call("POST", `/api/rooms/${g.id}/typing`, {}, c)).s, 403);
    const d = (await call("POST", "/api/rooms/dm", { userId: bobId }, a)).j; pr = (await call("GET", `/api/rooms/${d.id}/messages`, null, a)).j.presence; assert.ok(Date.now() - new Date(pr.lastSeen) < 60_000);
    // a bot signs in like a person: same form, same rules, no other door
    const gb = (await call("POST", "/auth/v1/token?grant_type=password", { email: "GB", password: "password-1" })).j, gbId = (await call("GET", "/api/people?q=gb", null, a)).j[0].id; assert.equal((await call("GET", `/api/rooms/${g.id}/messages`, null, gb.access_token)).s, 403);
    await call("POST", `/api/rooms/${g.id}/members`, { userIds: [gbId] }, a); assert.equal((await call("POST", `/api/rooms/${g.id}/messages`, { body: "Noted" }, gb.access_token)).s, 200); assert.equal((await call("GET", `/api/rooms/${g.id}/messages`, null, b)).j.messages.at(-1).author.name, "GB");
    assert.equal((await call("POST", "/mcp", {})).s, 404); assert.equal((await call("GET", "/api/bot/v1/read?key=x")).s, 404);
    // the reset mail works once; a new password ends the other sessions
    assert.equal((await call("POST", "/auth/v1/recover", { email: "nobody@x.test" })).s, 200); assert.equal((await call("POST", "/auth/v1/recover", { email: "bob@x.test" })).s, 200); assert.equal(sent.length, 1); const hash = /token_hash=([\w-]+)/.exec(sent[0][2])[1];
    const R = await call("POST", "/auth/v1/verify", { token_hash: hash, type: "recovery" }); assert.equal(R.s, 200); assert.equal((await call("POST", "/auth/v1/verify", { token_hash: hash })).s, 403);
    assert.equal((await call("PUT", "/auth/v1/user", { password: "password-2" }, R.j.access_token)).s, 200); assert.equal((await call("GET", "/api/rooms", null, b)).s, 401); assert.equal((await call("POST", "/auth/v1/token?grant_type=refresh_token", { refresh_token: B.refresh_token })).s, 400);
    assert.equal((await call("POST", "/auth/v1/logout?scope=local", null, a)).s, 204); assert.equal((await call("GET", "/api/me", null, a)).s, 401); assert.equal((await call("GET", "/health")).j.app, "ss-chat");
  } finally { server.close(); await pool.end(); }
});

test("GQ Chat: the feature list group is fed by XRayDar", { skip: !DB && "set SS_TEST_DATABASE_URL" }, async () => {
  const { createSsChat } = await import("../server/ssChat.mjs"), { createHash } = await import("node:crypto"), key = "k".repeat(40);
  const { server, pool } = await createSsChat({ DATABASE_URL: DB, APP_URL: "https://chat.test", FEATURE_FEED_KEY_SHA256: createHash("sha256").update(key).digest("hex") }, { log: () => {} });
  await pool.query("delete from tas_room; delete from tas_user; delete from ss_login; delete from tas_feature; delete from ss_feature_change; update ss_feature_feed set post = 0, hash = null"); await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body, auth) => { const r = await fetch(base + path, { method, headers: { "content-type": "application/json", ...(auth ? { authorization: auth } : {}) }, body: body && JSON.stringify(body) }); return { s: r.status, j: await r.json().catch(() => null) }; };
  const feed = (b, k = key) => call("POST", "/api/feed/features", b, `Feed ${k}`), F = (id, title, status = "Not started") => ({ id, no: `N-${id}`, section: "New ideas", title, status, progress: 0, updated_at: new Date().toISOString() });
  try {
    const join = async (username) => { await call("POST", "/api/auth/signup", { username, password: "1234" }); return `Bearer ${(await call("POST", "/auth/v1/token?grant_type=password", { email: username, password: "1234" })).j.access_token}`; };
    const dj = await join("Dheeraj"), alok = await join("Alok Sir"), other = await join("Someone");
    assert.equal((await feed({}, "x".repeat(40))).s, 401); assert.equal((await call("POST", "/api/feed/features", {}, dj)).s, 401); assert.equal((await feed({ posts: [] })).j.waiting, "no group yet");
    assert.deepEqual((await feed({ people: true })).j.people.map((p) => p.name), ["Dheeraj", "Alok Sir", "Someone"]);
    assert.equal((await feed({ setup: { name: "List", members: [{ username: "nobody", role: "owner" }] } })).s, 400);
    const at = "2026-12-24T09:00:00Z", png = Buffer.from("picture"), fileId = "135c0a27-558e-4f75-881a-48d6fed108eb";
    assert.equal((await feed({ part: { fileId, n: 1, of: 2, data: png.toString("base64").slice(4) } })).j.part, 1); assert.equal((await feed({ part: { fileId, n: 0, of: 2, data: png.toString("base64").slice(0, 4) } })).j.part, 2); // a picture comes in pieces
    const one = await feed({ setup: { name: "XRayDar Feature List", members: [{ username: "Dheeraj", role: "owner" }, { username: "alok sir" }] }, posts: [{ id: 1, at, body: "Old post", quiet: true }, { id: 2, at, by: "Alok Sir", body: "Please add", quiet: true, files: [{ fileId, name: "a.png", mime: "image/png", size: png.length, }] }], rows: [F(1, "First thing")], more: true });
    assert.equal(one.s, 200); assert.equal(one.j.post, 2); assert.equal(one.j.rows, true); assert.equal((await feed({ rows: [F(2, "Second thing")] })).j.rows, true); const room = one.j.setup.room;
    const m = (await call("GET", `/api/rooms/${room}/messages`, null, alok)).j.messages; assert.deepEqual(m.map((x) => [x.author.name, x.body]), [["GQ Bot", "Old post"], ["Alok Sir", "Please add"]]); assert.equal(m[1].attachments[0].fileId, fileId); assert.equal(Buffer.from(await (await fetch(`${base}/api/files/${fileId}`, { headers: { authorization: alok } })).arrayBuffer()).toString(), "picture");
    assert.equal((await call("GET", "/api/unread", null, dj)).j.unread, 0); assert.equal((await call("GET", `/api/rooms/${room}/features`, null, other)).s >= 403, true);
    // a repeated call writes nothing twice; a new post counts as unread
    await feed({ posts: [{ id: 2, at, body: "Please add" }, { id: 3, at: new Date().toISOString(), body: "Feature list update" }] }); assert.equal((await call("GET", `/api/rooms/${room}/messages`, null, dj)).j.messages.length, 3); assert.equal((await call("GET", "/api/unread", null, dj)).j.unread, 1);
    // added and changed here: shown at once, handed over until it is confirmed, never overwritten by an older list
    assert.equal((await call("POST", `/api/rooms/${room}/features`, { title: "Third thing" }, alok)).s, 200); assert.equal((await call("PATCH", `/api/rooms/${room}/features/1`, { status: "Live" }, alok)).s, 403); assert.equal((await call("PATCH", `/api/rooms/${room}/features/1`, { status: "Live" }, dj)).s, 200);
    const two = await feed({ rows: [F(1, "First thing")] }); assert.equal(two.j.rows, false); assert.deepEqual(two.j.changes.map((x) => [x.kind, x.detail.title, x.detail.askedBy || x.detail.status]), [["add", "Third thing", "Alok Sir"], ["status", "First thing", "Live"]]);
    const three = await feed({ done: two.j.changes.at(-1).id, rows: [F(1, "First thing", "Live"), F(3, "Third thing")], gone: [2] }); assert.equal(three.j.rows, true); assert.deepEqual(three.j.changes, []); assert.equal((await call("GET", `/api/rooms/${room}/features`, null, dj)).j.features.length, 2);
  } finally { server.close(); await pool.end(); }
});

test("GQ Chat: a forwarded picture is copied into the other chat, and only by somebody who can see it", { skip: !DB && "set SS_TEST_DATABASE_URL" }, async () => {
  const { createSsChat } = await import("../server/ssChat.mjs"), { server, pool } = await createSsChat({ DATABASE_URL: DB, APP_URL: "https://chat.test" }, { log: () => {} });
  await pool.query("delete from tas_room; delete from tas_user; delete from ss_login"); await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body, auth, type = "application/json") => { const r = await fetch(base + path, { method, headers: { "content-type": type, ...(auth ? { authorization: auth } : {}) }, body: body && (Buffer.isBuffer(body) ? body : JSON.stringify(body)) }), b = Buffer.from(await r.arrayBuffer()); let j = null; try { j = JSON.parse(b); } catch { /* a file */ } return { s: r.status, j, b }; };
  try {
    const join = async (username) => { const u = (await call("POST", "/api/auth/signup", { username, password: "1234" })).j; return { id: u.id, key: `Bearer ${(await call("POST", "/auth/v1/token?grant_type=password", { email: username, password: "1234" })).j.access_token}` }; };
    const a = await join("Ann"), b = await join("Bob"), c = await join("New Person"), ab = (await call("POST", "/api/rooms/dm", { userId: b.id }, a.key)).j.id, bc = (await call("POST", "/api/rooms/dm", { userId: c.id }, b.key)).j.id, ac = (await call("POST", "/api/rooms/dm", { userId: c.id }, a.key)).j.id, pic = Buffer.from("picture");
    const up = (await call("POST", `/api/rooms/${ab}/files?name=a.png`, pic, a.key, "image/png")).j, m = (await call("POST", `/api/rooms/${ab}/messages`, { body: "look", attachments: [{ type: "file", fileId: up.id, name: "a.png", mime: "image/png", size: 7 }] }, a.key)).j;
    const f = await call("POST", `/api/rooms/${bc}/messages`, { body: m.body, attachments: m.attachments }, b.key); assert.equal(f.s, 200); const id = f.j.attachments[0].fileId; assert.notEqual(id, up.id); // Bob forwards Ann's picture
    assert.deepEqual((await call("GET", `/api/files/${id}`, null, c.key)).b, pic); assert.ok((await call("GET", `/api/files/${up.id}`, null, c.key)).s >= 403);
    assert.ok((await call("POST", `/api/rooms/${ac}/messages`, { body: "", attachments: m.attachments }, c.key)).s >= 403); // the new person cannot pull a file out of a chat they are not in
  } finally { server.close(); await pool.end(); }
});
