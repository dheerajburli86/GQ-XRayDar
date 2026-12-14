// GQ Chat "Delete for me" / "Delete for everyone" end to end against the LOCAL Postgres (same setup as community.test.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";

const DB = process.env.TEST_DATABASE_URL;
test("chat delete: for me hides one person's copy only; for everyone is sender / manager only", { skip: !DB && "set TEST_DATABASE_URL to a local Postgres" }, async () => {
  const { createServer } = await import("../server/index.mjs");
  const { loadConfig } = await import("../server/lib/config.mjs");
  const cfg = loadConfig({ DATABASE_URL: DB, AUTH_MODE: "dev", TA_API_SECRET: "s3cret", PORT: "0", ADMIN_EMAILS: "boss@del.test", JOBS_ENABLED: "false" });
  const app = await createServer(cfg, { fetch: async (u) => { throw new Error(`unexpected fetch ${u}`); } });
  const P = app.pool;
  await new Promise((r) => app.server.listen(0, r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const call = async (method, path, body, who) => {
    const headers = { "x-dev-email": who };
    let payload; if (body !== undefined) { payload = JSON.stringify(body); headers["content-type"] = "application/json"; }
    const r = await fetch(base + path, { method, headers, body: payload });
    return { status: r.status, json: (r.headers.get("content-type") || "").includes("json") ? await r.json() : null };
  };
  const A = "alice@del.test", B = "bob@del.test", C = "carol@del.test";
  try {
    const id = {};
    for (const w of [A, B, C]) id[w] = (await call("GET", "/api/me", undefined, w)).json.id;
    const grp = (await call("POST", "/api/rooms", { kind: "group", name: "Del test", members: [id[B], id[C]] }, A)).json;
    const post = async (who, body) => (await call("POST", `/api/rooms/${grp.id}/messages`, { body }, who)).json;
    const a1 = await post(A, "from alice 1"), b1 = await post(B, "from bob 1"), a2 = await post(A, "from alice 2");
    const list = async (who) => (await call("GET", `/api/rooms/${grp.id}/messages`, undefined, who)).json.messages;

    // Delete for me: Carol hides Alice's message; only Carol stops seeing it
    assert.equal((await call("DELETE", `/api/messages/${a1.id}?scope=me`, undefined, C)).status, 200);
    assert.ok(!(await list(C)).some((m) => m.id === a1.id), "hidden for Carol");
    assert.ok((await list(A)).some((m) => m.id === a1.id && !m.deleted), "still there for Alice");
    assert.ok((await list(B)).some((m) => m.id === a1.id && !m.deleted), "still there for Bob");
    assert.equal((await call("DELETE", `/api/messages/${a1.id}?scope=me`, undefined, C)).status, 200, "hiding twice is fine");
    // it is not counted as unread for Carol and does not show as the chat's last message
    await call("POST", `/api/rooms/${grp.id}/read`, { lastId: 0 }, C);
    // Delete for me never needs to be the sender, and a stranger cannot hide into a private group
    assert.equal((await call("DELETE", `/api/messages/${b1.id}?scope=me`, undefined, "dave@del.test")).status, 403, "not a member: refused");

    // Delete for everyone: only the sender (or a manager)
    assert.equal((await call("DELETE", `/api/messages/${b1.id}?scope=everyone`, undefined, C)).status, 403, "Carol cannot remove Bob's message for everyone");
    assert.equal((await call("DELETE", `/api/messages/${b1.id}`, undefined, C)).status, 403, "default scope is everyone, as before");
    assert.equal((await call("DELETE", `/api/messages/${b1.id}?scope=everyone`, undefined, B)).status, 200);
    for (const w of [A, B, C]) {
      const m = (await list(w)).find((x) => x.id === b1.id);
      assert.equal(m.deleted, true, `${w} sees the placeholder`); assert.equal(m.body, "");
    }
    assert.equal((await list(B)).find((x) => x.id === b1.id).deletedBy, id[B], "the sender is told it was them");
    assert.equal((await list(A)).find((x) => x.id === b1.id).deletedBy, id[B]);
    assert.equal((await call("DELETE", `/api/messages/${b1.id}?scope=me`, undefined, A)).status, 404, "already deleted for everyone");
    assert.equal((await call("DELETE", `/api/messages/${a2.id}?scope=bogus`, undefined, A)).status, 400);
    // the group owner may moderate
    assert.equal((await call("DELETE", `/api/messages/${a2.id}?scope=everyone`, undefined, A)).status, 200);

    // unread and the chat list ignore what I hid
    const d1 = await post(B, "hidden by carol");
    await call("DELETE", `/api/messages/${d1.id}?scope=me`, undefined, C);
    const rooms = (await call("GET", "/api/rooms", undefined, C)).json;
    assert.notEqual(rooms.find((r) => r.id === grp.id)?.last?.id, d1.id, "last message skips a hidden one");
    await call("POST", `/api/rooms/${grp.id}/read`, { lastId: d1.id }, C);
    const d2 = await post(B, "hide me too");
    await call("DELETE", `/api/messages/${d2.id}?scope=me`, undefined, C);
    assert.equal((await call("GET", "/api/unread", undefined, C)).json.unread, 0, "a hidden message is never unread");
    // a quote of a message I hid reads "Message deleted"
    const q = (await call("POST", `/api/rooms/${grp.id}/messages`, { body: "reply", replyTo: d2.id }, A)).json;
    const seen = (await list(C)).find((x) => x.id === q.id);
    assert.equal(seen.replyTo?.body, "Message deleted");
  } finally {
    await P.query(`delete from tas_room where name = 'Del test'; delete from tas_user where email like '%@del.test'`);
    app.server.close();
  }
});
