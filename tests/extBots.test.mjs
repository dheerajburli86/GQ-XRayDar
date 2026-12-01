import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createExtBots, signBody, sha } from "../server/lib/extBots.mjs";

function fakes(rowsFor) {
  const calls = [];
  const pool = { query: async (sql, args) => { calls.push(sql); return { rows: rowsFor(sql, args) || [] }; } };
  let listener = null;
  const community = { onMessage: (f) => { listener = f; }, msgOut: (m) => m, withReplies: async (r) => r };
  return { pool, community, calls, fire: (...a) => listener(...a) };
}

test("webhook body is signed with the bot's secret and a bot never gets its own message back", async () => {
  const bots = [{ id: "b1", name: "Grok A", webhook_url: "https://hooks.example.com/a", webhook_secret: "s1" }, { id: "b2", name: "Grok B", webhook_url: "https://hooks.example.com/b", webhook_secret: "s2" }];
  const f = fakes((sql) => (sql.includes("from tas_room_ext_bot rb join tas_ext_bot") ? bots : sql.includes("from tas_room where id") ? [{ id: "r1", name: "Project", kind: "group" }] : []));
  const sent = [];
  createExtBots({ pool: f.pool, community: f.community, fetchFn: async (url, o) => { sent.push({ url, ...o }); return { ok: true }; } });
  await f.fire("r1", { id: 7, body: "hello", author: { name: "Grok A", bot: true, botId: "b1" } });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(sent.length, 1, "only the other bot is called");
  assert.equal(sent[0].url, "https://hooks.example.com/b");
  assert.equal(sent[0].headers["x-gq-signature"], signBody("s2", sent[0].body));
  assert.equal(JSON.parse(sent[0].body).message.room.name, "Project");
});

test("a bot authenticates only with its own unrevoked token", async () => {
  const tok = `gqb_${crypto.randomBytes(8).toString("hex")}`;
  const f = fakes((sql, args) => (sql.includes("where token_hash = $1") && args[0] === sha(tok) ? [{ id: "b1", name: "Grok" }] : []));
  const x = createExtBots({ pool: f.pool, community: f.community });
  assert.equal((await x.authBot({ headers: { authorization: `Bot ${tok}` } })).id, "b1");
  await assert.rejects(x.authBot({ headers: { authorization: "Bot gqb_wrong" } }), /unknown or revoked/);
  await assert.rejects(x.authBot({ headers: {} }), /bot token missing/);
});

test("a webhook must be a public https address", async () => {
  const f = fakes((sql) => (sql.includes("count(*)") ? [{ n: 0 }] : sql.startsWith("insert") ? [{ id: "b", name: "x", token_hint: "h" }] : []));
  const x = createExtBots({ pool: f.pool, community: f.community });
  await assert.rejects(x.create({ id: "u" }, { name: "Grok", webhookUrl: "http://127.0.0.1/x" }), /public https/);
  const r = await x.create({ id: "u" }, { name: "Grok", webhookUrl: "https://example.com/hook" });
  assert.match(r.token, /^gqb_/);
});
