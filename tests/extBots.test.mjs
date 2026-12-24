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

test("find: an exact number finds only discoverable (or own) bots; digits so far find only own bots", async () => {
  const seen = [];
  const f = fakes((sql, args) => { if (sql.includes("from tas_ext_bot b left join")) { seen.push({ sql, args }); return [{ id: "b1", name: "Grok", description: "", owner_id: "u2", owner_name: "Ryan" }]; } return []; });
  const x = createExtBots({ pool: f.pool, community: f.community });
  const r = await x.find({ id: "u1" }, "+999 1234 5678");
  assert.equal(r.length, 1); assert.equal(r[0].mine, false); assert.ok(!("phone" in r[0]));
  assert.match(seen[0].sql, /b\.discoverable or b\.owner_id = \$1/); assert.equal(seen[0].args[1], "+99912345678");
  await x.find({ id: "u1" }, "1234");
  assert.match(seen[1].sql, /b\.owner_id = \$1 and \(b\.phone like/);
  assert.deepEqual(await x.find({ id: "u1" }, "Grok"), []);
});

test("someone else's bot can be added to a chat only if its owner made it discoverable by number", async () => {
  const mk = (b) => fakes((sql) => (sql.includes("from tas_ext_bot where id") ? [b] : sql.includes("insert into tas_room_ext_bot") ? [{ room_id: "r" }] : []));
  const room = { my_role: "member", kind: "group" };
  const run = async (b) => { const f = mk(b); f.community.canRead = async () => room; f.community.extBotPost = async () => {}; return createExtBots({ pool: f.pool, community: f.community }).addToRoom({ id: "u1" }, "r", "11111111-1111-4111-8111-111111111111"); };
  await assert.rejects(run({ id: "b", owner_id: "u2", name: "G", discoverable: false, phone: "+99912345678" }), /no such bot/);
  await assert.rejects(run({ id: "b", owner_id: "u2", name: "G", discoverable: true, phone: null }), /no such bot/);
  assert.equal((await run({ id: "b", owner_id: "u2", name: "G", discoverable: true, phone: "+99912345678" })).added, true);
});

test("bot numbers are made up, one per bot, and a clash is refused in plain words", async () => {
  const { cleanBotNumber, showBotNumber, numberIdeas } = await import("../engine/botNumber.js");
  assert.equal(cleanBotNumber("1234 5678"), "+99912345678"); assert.equal(cleanBotNumber("+999 1234-5678"), "+99912345678"); assert.equal(cleanBotNumber(" "), null);
  for (const bad of ["+91 98765 43210", "9876543210", "1234567", "+12345678", "abc12345"]) assert.throws(() => cleanBotNumber(bad), /digits/);
  assert.equal(showBotNumber("+99912345678"), "+999 1234 5678");
  const ideas = numberIdeas("+99912345678"); assert.equal(new Set(ideas).size, ideas.length); assert.ok(ideas.length >= 10 && ideas.every((n) => /^\+999\d{8}$/.test(n) && n !== "+99912345678"));
  const { cleanPhone } = await import("../server/lib/profile.mjs"); assert.throws(() => cleanPhone("+99912345678"), /bots only/);
  const f = fakes((sql, args) => { if (sql.includes("count(*)")) return [{ n: 0 }]; if (sql.startsWith("insert")) { const e = new Error("dup"); e.code = "23505"; throw e; } if (sql.includes("phone = any")) return [{ id: "b9", phone: args[0][0] }]; return []; });
  const x = createExtBots({ pool: f.pool, community: f.community });
  await assert.rejects(x.create({ id: "u" }, { name: "Grok", phone: "12345678" }), /already has that number/);
  const n = await x.number({ id: "u" }, "12345678"); assert.equal(n.free, false); assert.equal(n.ideas.length, 5);
  assert.equal((await x.number({ id: "u" }, "12345678", "b9")).free, true, "a bot's own number is not a clash");
});
