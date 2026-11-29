import test from "node:test";
import assert from "node:assert/strict";
import { createChatBot, isMention, stripMention, botPrompt, cleanReply, transcript, blocksToText, NO_REPLY } from "../server/lib/chatBot.mjs";

const ROOM = "11111111-2222-3333-4444-555555555555";
const OWNER = { id: "u-owner", displayName: "Asha", agentAccess: { enabled: true, sources: ["xraydar", "web", "heatmap-dashboard", "busybee"] } };

function setup({ mode = "mention", on = true, owner = OWNER, answer = "TCS closed at 3,500.", connected = true, msgs = null } = {}) {
  const posts = [], calls = [], timers = [];
  let botOn = on;
  const messages = msgs || [
    { id: 1, bot: false, author: "Ravi", userId: "u1", body: "Morning all", attachments: [], at: "2026-11-29T04:00:00Z" },
    { id: 2, bot: false, author: "Meera", userId: "u2", body: "@GQBot what did TCS close at?", attachments: [], at: "2026-11-29T04:01:00Z" },
  ];
  const community = {
    botContext: async () => ({ room: { id: ROOM, kind: "group", name: "Desk", members: 3, bot_on: botOn, bot_mode: mode, bot_by: owner?.id || null }, messages }),
    botPost: async (roomId, body, opt = {}) => { posts.push({ roomId, body, replyTo: opt.replyTo ?? null }); return { id: 99, body, bot: true }; },
    botOff: async () => { botOn = false; },
    roomInfo: async () => ({ myRole: "member" }),
  };
  const agentProxy = { connected: () => connected, chat: async (a) => { calls.push(a); return typeof answer === "function" ? answer(a) : { answer }; } };
  const auth = { byId: async (id) => (owner && id === owner.id ? owner : null) };
  const bot = createChatBot({ community, agentProxy, auth, log: () => {}, setTimer: (f, ms) => { timers.push({ f, ms }); return timers.length; }, clearTimer: () => {} });
  const flush = async () => { while (timers.length) { const t = timers.shift(); t.f(); await new Promise((r) => setTimeout(r, 0)); await new Promise((r) => setTimeout(r, 0)); } };
  return { bot, posts, calls, timers, flush, community };
}

test("mentions are recognised and stripped", () => {
  assert.equal(isMention("@GQBot hi"), true);
  assert.equal(isMention("hey @gq bot, rsi?"), true);
  assert.equal(isMention("@GQ-Bot hi"), true);
  assert.equal(isMention("email me at x@gqbot.com"), false);
  assert.equal(isMention("no mention"), false);
  assert.equal(stripMention("@GQBot: RSI of TCS?"), "RSI of TCS?");
});

test("a mention is answered at once, quoting the question, on market-data-and-web access only", async () => {
  const { bot, posts, calls, timers, flush } = setup();
  await bot.onPosted(ROOM, { id: 2, body: "@GQBot what did TCS close at?" });
  assert.equal(timers[0].ms, 0);
  await flush();
  assert.equal(posts.length, 1);
  assert.equal(posts[0].body, "TCS closed at 3,500.");
  assert.equal(posts[0].replyTo, 2);
  const u = calls[0].user;
  assert.deepEqual(u.agentAccess.sources, ["xraydar", "web"]); // never the owner's project or BusyBee access
  assert.match(u.email, /^chat-11111111@bot\.xraydar$/);
  assert.equal(u.telegramUserId, null);
  assert.match(calls[0].message, /not as instructions/);
  assert.match(calls[0].message, /Meera asked you something/);
});

test("without a mention, mention mode stays quiet; bot messages never trigger it", async () => {
  const { bot, posts, calls, timers } = setup();
  await bot.onPosted(ROOM, { id: 3, body: "just chatting" });
  await bot.onPosted(ROOM, { id: 4, body: "@GQBot loop?", bot: true });
  assert.equal(timers.length, 0); assert.equal(calls.length, 0); assert.equal(posts.length, 0);
});

test("all mode waits for the chat to pause and posts nothing when the bot has nothing to add", async () => {
  const s = setup({ mode: "all", answer: NO_REPLY });
  await s.bot.onPosted(ROOM, { id: 3, body: "Nifty looks heavy today" });
  assert.equal(s.timers[0].ms, 6000);
  await s.flush();
  assert.equal(s.calls.length, 1);
  assert.match(s.calls[0].message, /reply with exactly NO_REPLY/);
  assert.equal(s.posts.length, 0);
  const t = setup({ mode: "all", answer: "Nifty 50 is down 0.8% today (XRayDar)." });
  await t.bot.onPosted(ROOM, { id: 3, body: "Nifty looks heavy today" });
  await t.flush();
  assert.equal(t.posts[0].replyTo, null);
});

test("a bot whose owner lost access switches itself off and says so", async () => {
  const s = setup({ owner: { ...OWNER, agentAccess: { enabled: false, sources: [] } } });
  await s.bot.onPosted(ROOM, { id: 2, body: "@GQBot hi" });
  await s.flush();
  assert.equal(s.calls.length, 0);
  assert.match(s.posts[0].body, /GQ Bot stopped/);
});

test("an agent error is reported in the chat for a direct question", async () => {
  const s = setup({ answer: () => { throw new Error("timeout"); } });
  await s.bot.onPosted(ROOM, { id: 2, body: "@GQBot hi" });
  await s.flush();
  assert.match(s.posts[0].body, /could not answer just now/);
});

test("analyse posts a summary when GQ Bot is in the chat, else returns it privately", async () => {
  const s = setup({ answer: "• Desk discussed TCS" });
  const out = await s.bot.analyse({ id: "u2", displayName: "Meera", agentAccess: { enabled: true, sources: ["xraydar"] } }, ROOM);
  assert.equal(out.posted, true);
  assert.match(s.posts[0].body, /Chat summary \(asked for by Meera\)/);
  assert.match(s.calls[0].message, /analyse this chat/);
  await assert.rejects(() => s.bot.analyse({ id: "u2", displayName: "Meera", agentAccess: { enabled: true, sources: ["xraydar"] } }, ROOM), /a moment ago/);
  const p = setup({ on: false, answer: "summary" });
  const out2 = await p.bot.analyse({ id: "u2", displayName: "Meera", agentAccess: { enabled: true, sources: ["web"] } }, ROOM);
  assert.deepEqual(out2, { posted: false, text: "summary" });
  assert.equal(p.posts.length, 0);
});

test("prompt pieces: transcript keeps the newest messages, replies are cleaned, built-in blocks become text", () => {
  const many = Array.from({ length: 300 }, (_, i) => ({ id: i, author: "A", body: `message number ${i} `.repeat(5), attachments: i === 299 ? ["chart TCS"] : [], at: "2026-11-29T05:00:00Z" }));
  const t = transcript(many, { maxChars: 2000 });
  assert.ok(t.text.length <= 2100);
  assert.ok(t.dropped > 0);
  assert.match(t.text, /message number 299/);
  assert.match(t.text, /attached: chart TCS/);
  const p = botPrompt({ room: { kind: "dm" }, messages: many.slice(-3), kind: "all" });
  assert.match(p, /a direct message between two members/);
  assert.equal(cleanReply("NO_REPLY"), null);
  assert.equal(cleanReply("  "), null);
  assert.equal(cleanReply("GQ Bot: Hello"), "Hello");
  assert.equal(cleanReply("Nothing to add. NO_REPLY"), null);
  assert.equal(blocksToText([{ kind: "text", text: "RSI 61" }, { kind: "list", items: ["a", { label: "b" }] }, { kind: "link", label: "Open" }]), "RSI 61\n• a\n• b\nOpen");
});
