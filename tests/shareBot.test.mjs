import test from "node:test";
import assert from "node:assert/strict";
import { createShareBot } from "../server/lib/shareBot.mjs";

function setup(codeRows = [{ user_id: "u1" }]) {
  const sent = [], sql = [];
  const fetchImpl = async (url, opt) => { sent.push({ url, body: opt.body }); return { json: async () => ({ ok: true, result: [] }), status: 200 }; };
  const pool = { query: async (q, p) => { sql.push([q, p]); if (/delete from tas_link_code/.test(q)) return { rows: codeRows }; if (/returning email/.test(q)) return { rows: [{ email: "a@gquants.com" }] }; return { rows: [] }; } };
  const bot = createShareBot({ cfg: { shareBotToken: "T", telegramApiBase: "https://t.test", shareBotUsername: "B" }, pool, fetchImpl, log: () => {} });
  return { bot, sent, sql };
}
const upd = (text) => ({ update_id: 1, message: { text, chat: { id: 5, type: "private" }, from: { id: 9, first_name: "Ann" } } });

test("start with a valid code links the chat", async () => {
  const { bot, sql, sent } = setup();
  await bot.handle(upd("/start 123456"));
  assert.ok(sql.some(([q, p]) => /update tas_user set share_chat_id = \$2/.test(q) && p[0] === "u1" && p[1] === "5" && p[2] === "9"));
  assert.match(sent.at(-1).url, /sendMessage/);
  assert.match(sent.at(-1).body, /Linked/);
});
test("a wrong code links nothing", async () => {
  const { bot, sql, sent } = setup([]);
  await bot.handle(upd("/start 000000"));
  assert.ok(!sql.some(([q]) => /set share_chat_id = \$2/.test(q)));
  assert.match(sent.at(-1).body, /wrong or has expired/);
});
test("ordinary text is never executed, only answered", async () => {
  const { bot, sql } = setup();
  await bot.handle(upd("drop table tas_user"));
  assert.equal(sql.length, 0);
});
test("group chats are ignored", async () => {
  const { bot, sent } = setup();
  await bot.handle({ update_id: 2, message: { text: "/start 123456", chat: { id: 5, type: "group" }, from: { id: 9 } } });
  assert.equal(sent.length, 0);
});
test("photo goes to sendPhoto with an Open button only for https links", async () => {
  const { bot, sent } = setup();
  await bot.photo(5, Buffer.from("x"), "image/png", "<b>t</b>", "https://app.test/#/chart/1");
  assert.match(sent.at(-1).url, /sendPhoto/);
  assert.ok(sent.at(-1).body.get("reply_markup").includes("Open in XRayDar"));
  await bot.photo(5, Buffer.from("x"), "image/png", "t", "");
  assert.equal(sent.at(-1).body.get("reply_markup"), null);
});
test("the success reply tells the person to return to the dashboard", async () => {
  const { bot, sent } = setup();
  await bot.handle(upd("/start 123456"));
  assert.match(sent.at(-1).body, /dashboard/);
});
test("pressing Start records the Telegram username so people can send by @username; /stop removes it", async () => {
  const { bot, sql } = setup();
  await bot.handle({ update_id: 3, message: { text: "/start", chat: { id: 5, type: "private" }, from: { id: 9, first_name: "Ann", username: "Ann_B" } } });
  assert.ok(sql.some(([q, p]) => /insert into tas_tg_contact/.test(q) && p[2] === "ann_b" && p[1] === "5"));
  await bot.handle({ update_id: 4, message: { text: "/stop", chat: { id: 5, type: "private" }, from: { id: 9, username: "Ann_B" } } });
  assert.ok(sql.some(([q]) => /delete from tas_tg_contact/.test(q)));
});
