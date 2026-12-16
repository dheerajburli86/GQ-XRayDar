import test from "node:test";
import assert from "node:assert/strict";
import { createGroupBot } from "../server/lib/groupBot.mjs";

// a tiny in-memory stand-in for the few tables the bot touches
function fakePool() {
  const t = { chat: [], msg: [], ins: [], rem: [], key: [] }; let id = 1;
  return { t, async query(sql, p = []) {
    const s = sql.replace(/\s+/g, " ").trim();
    if (s.startsWith("select chat_id, title from tas_group_chat")) return { rows: t.chat.filter((c) => c.active).slice(-1) };
    if (s.startsWith("update tas_group_chat set active = false")) { t.chat.forEach((c) => { if (c.chat_id !== p[0]) c.active = false; }); return { rowCount: 1, rows: [] }; }
    if (s.startsWith("insert into tas_group_chat")) { t.chat = t.chat.filter((c) => c.chat_id !== p[0]); t.chat.push({ chat_id: p[0], title: p[1], active: true }); return { rows: [] }; }
    if (s.startsWith("insert into tas_group_msg") && s.includes("'text',$4")) { const row = { id: id++, chat_id: p[0], text: p[3], from_name: p[2], kind: "text", created_at: new Date() }; t.msg.push(row); return { rows: [row] }; }
    if (s.startsWith("insert into tas_group_msg")) { const row = { id: id++, chat_id: p[0], text: p[6], from_name: p[3], kind: p[5], created_at: new Date() }; t.msg.push(row); return { rows: [row] }; }
    if (s.startsWith("insert into tas_group_instruction")) { const r = { id: id++, chat_id: p[0], text: p[1], by_name: p[2], active: true, created_at: new Date() }; t.ins.push(r); return { rows: [r] }; }
    if (s.startsWith("select id, text, by_name, created_at from tas_group_instruction")) return { rows: t.ins.filter((r) => r.active) };
    if (s.startsWith("update tas_group_instruction")) { const r = t.ins.find((x) => x.id === p[0] && x.active); if (r) r.active = false; return { rowCount: r ? 1 : 0, rows: [] }; }
    if (s.startsWith("insert into tas_group_reminder")) { const r = { id: id++, chat_id: p[0], text: p[1], due_at: new Date(p[2] * 1000), recur: p[3], by_name: p[4], sent_at: null, cancelled: false }; t.rem.push(r); return { rows: [r] }; }
    if (s.startsWith("select id, text, due_at, recur from tas_group_reminder where chat_id = $1 and sent_at is null")) return { rows: t.rem.filter((r) => !r.sent_at && !r.cancelled) };
    if (s.startsWith("select id, text, due_at, recur from tas_group_reminder where chat_id = $1 and recur is not null")) return { rows: [] };
    if (s.startsWith("select id, text, due_at, recur, by_name from tas_group_reminder")) return { rows: t.rem.filter((r) => !r.sent_at && !r.cancelled && r.due_at.getTime() <= p[1] * 1000) };
    if (s.startsWith("update tas_group_reminder set sent_at")) { const r = t.rem.find((x) => x.id === p[0] && !x.sent_at && !x.cancelled); if (r) r.sent_at = new Date(); return { rowCount: r ? 1 : 0, rows: [] }; }
    if (s.startsWith("update tas_group_reminder set cancelled")) { const r = t.rem.find((x) => x.id === p[0] && !x.cancelled); if (r) r.cancelled = true; return { rowCount: r ? 1 : 0, rows: [] }; }
    throw new Error("unexpected sql: " + s.slice(0, 80));
  } };
}
const mk = (over = {}) => {
  const sent = []; const pool = fakePool();
  const fetchImpl = async (url, o) => { const body = JSON.parse(o.body); sent.push({ method: url.split("/").pop(), ...body }); return { ok: true, json: async () => ({ ok: true, result: { message_id: 900 + sent.length } }) }; };
  const NOW = Date.UTC(2026, 11, 16, 6, 30);
  const bot = createGroupBot({ cfg: { groupBotToken: "T", groupBindCode: "secret-code-1", telegramApiBase: "http://x", groupBotUsername: "g", ...over }, pool, fetchImpl, log: () => {}, now: () => NOW });
  return { bot, pool, sent };
};
const grp = (text, chat = -100, extra = {}) => ({ update_id: 1, message: { message_id: 5, date: 1, chat: { id: chat, type: "supergroup", title: "Team" }, from: { id: 7, first_name: "Dheeraj" }, text, ...extra } });

test("an unbound group is ignored; the right code binds it; a wrong code does not", async () => {
  const { bot, pool, sent } = mk();
  await bot.handle(grp("hello", -100)); assert.equal(sent.length, 0); assert.equal(pool.t.msg.length, 0);
  await bot.handle(grp("/bind wrong-code-xx")); assert.match(sent.at(-1).text, /not right/); assert.equal(pool.t.chat.length, 0);
  await bot.handle(grp("/bind secret-code-1")); assert.equal(pool.t.chat.length, 1);
  await bot.handle(grp("now stored")); assert.equal(pool.t.msg.at(-1).text, "now stored");
  await bot.handle(grp("elsewhere", -999)); assert.equal(pool.t.msg.length, 1, "another group is never stored");
});
test("instructions and reminders", async () => {
  const { bot, pool, sent } = mk(); await bot.handle(grp("/bind secret-code-1"));
  await bot.handle(grp("/instruct always cite the source")); assert.equal(pool.t.ins.length, 1);
  await bot.handle(grp("/instructions")); assert.match(sent.at(-1).text, /always cite the source/);
  await bot.handle(grp("/forget " + pool.t.ins[0].id)); assert.equal(pool.t.ins[0].active, false);
  await bot.handle(grp("/remind in 1h | review the fix")); assert.equal(pool.t.rem.length, 1);
  await bot.handle(grp("/remind whenever | nothing")); assert.match(sent.at(-1).text, /could not read/);
  assert.equal(pool.t.rem.length, 1);
});
test("a due reminder is sent once", async () => {
  const { bot, pool, sent } = mk(); await bot.handle(grp("/bind secret-code-1"));
  pool.t.rem.push({ id: 99, chat_id: "-100", text: "call Sir", due_at: new Date(Date.UTC(2026, 11, 16, 5, 0)), recur: null, by_name: "D", sent_at: null, cancelled: false });
  await bot.remindTick(); await bot.remindTick();
  assert.equal(sent.filter((x) => /call Sir/.test(x.text || "")).length, 1);
});
test("a Grok post is attributed and says it is a Grok", async () => {
  const { bot, pool, sent } = mk(); await bot.handle(grp("/bind secret-code-1"));
  await bot.api.post("Shankar", "<b>hi</b>");
  assert.match(sent.at(-1).text, /Shankar's Grok/); assert.match(sent.at(-1).text, /&lt;b&gt;/); assert.equal(pool.t.msg.at(-1).from_name, "Shankar");
});
test("keys must have the right shape", async () => {
  const { bot } = mk(); assert.equal(await bot.api.keyFrom("nope"), null); assert.equal(await bot.api.keyFrom(undefined), null);
});
