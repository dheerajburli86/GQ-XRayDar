// Connected bots for GQ Chat (Shankar Sir, 2026-11-30: "our bots in the group so they keep listening and recording
// everything"). A person creates a bot here and gets a token once; they add the bot to any conversation they are in.
// From then on the bot receives every message of that conversation, by polling GET /api/bot/v1/updates or by a signed
// webhook, and may post with POST /api/bot/v1/rooms/:id/messages. Everyone in the chat is told when a bot joins.
// A bot only ever sees the conversations it was added to; removing it (or revoking its token) stops that at once.
import { cleanBotNumber, showBotNumber, numberIdeas } from "../../engine/botNumber.js";
import crypto from "node:crypto";
import { HttpError } from "./http.mjs";
import { webhookAllowed } from "./channels.mjs";

export const BOT_TOKEN_PREFIX = "gqb_";
export const sha = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
export const signBody = (secret, body) => `sha256=${crypto.createHmac("sha256", secret).update(body).digest("hex")}`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const needUuid = (v, what) => { if (!UUID.test(String(v || ""))) throw new HttpError(400, `bad ${what} id`); };
const clean = (s, n) => [...String(s ?? "")].filter((ch) => { const c = ch.charCodeAt(0); return c === 9 || c === 10 || c === 13 || c >= 32; }).join("").trim().slice(0, n);

export function createExtBots({ pool, community, fetchFn = fetch, log = console.log, now = () => Date.now() }) {
  const q = (sql, args) => pool.query(sql, args);
  const one = async (sql, args) => (await q(sql, args)).rows[0] || null;
  const out = (b, rooms = []) => ({ id: b.id, name: b.name, description: b.description || "", tokenHint: b.token_hint, webhookUrl: b.webhook_url || null, phone: b.phone ? showBotNumber(b.phone) : null, discoverable: !!b.discoverable, createdAt: b.created_at, lastSeenAt: b.last_seen_at, lastWebhookError: b.last_webhook_error || null, revoked: !!b.revoked_at, rooms });
  const newToken = () => `${BOT_TOKEN_PREFIX}${crypto.randomBytes(24).toString("base64url")}`;
  const checkHook = (url) => { const u = clean(url, 500); if (u && !webhookAllowed(u)) throw new HttpError(400, "The webhook must be a public https:// address."); return u || null; };

  // ---------------------------------------------------------------- owner side (signed-in person)
  async function mine(user) {
    const { rows } = await q(`select * from tas_ext_bot where owner_id = $1 and revoked_at is null order by created_at`, [user.id]);
    if (!rows.length) return [];
    const { rows: rr } = await q(`select rb.bot_id, r.id, r.kind, r.name from tas_room_ext_bot rb join tas_room r on r.id = rb.room_id where rb.bot_id = any($1::uuid[])`, [rows.map((b) => b.id)]);
    return rows.map((b) => out(b, rr.filter((x) => x.bot_id === b.id).map((x) => ({ id: x.id, kind: x.kind, name: x.name }))));
  }
  const botPhone = (v) => { try { return cleanBotNumber(v); } catch (e) { throw new HttpError(400, e.message); } };
  const dupPhone = (e) => { if (e.code === "23505") throw new HttpError(409, "Another bot already has that number. Pick a different one."); throw e; };
  async function create(user, { name, description, webhookUrl, phone, discoverable }) {
    const n = clean(name, 40);
    if (n.length < 2) throw new HttpError(400, "Give the bot a name (at least 2 characters).");
    const { rows: c } = await q(`select count(*)::int n from tas_ext_bot where owner_id = $1 and revoked_at is null`, [user.id]);
    if (c[0].n >= 10) throw new HttpError(400, "You can connect up to 10 bots. Remove one first.");
    const token = newToken(), secret = crypto.randomBytes(24).toString("hex");
    const ph = phone ? botPhone(phone) : null;
    const b = await one(`insert into tas_ext_bot (owner_id, name, description, token_hash, token_hint, webhook_url, webhook_secret, phone, discoverable) values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning *`,
      [user.id, n, clean(description, 300) || null, sha(token), `${token.slice(0, 8)}…${token.slice(-4)}`, checkHook(webhookUrl), secret, ph, !!(ph && discoverable)]).catch(dupPhone);
    return { bot: out(b), token, webhookSecret: secret };
  }
  async function own(user, id) {
    needUuid(id, "bot");
    const b = await one(`select * from tas_ext_bot where id = $1 and revoked_at is null`, [id]);
    if (!b || (b.owner_id !== user.id && !user.isAdmin)) throw new HttpError(404, "no such bot");
    return b;
  }
  async function update(user, id, { name, description, webhookUrl, phone, discoverable }) {
    const b = await own(user, id);
    const n = name != null ? clean(name, 40) : b.name;
    if (n.length < 2) throw new HttpError(400, "Give the bot a name (at least 2 characters).");
    const ph = phone !== undefined ? (phone ? botPhone(phone) : null) : b.phone;
    const disc = ph ? (discoverable !== undefined ? !!discoverable : !!b.discoverable) : false;   // a bot with no number cannot be found by number
    const r = await one(`update tas_ext_bot set name = $2, description = $3, webhook_url = $4, phone = $5, discoverable = $6, last_webhook_error = null where id = $1 returning *`,
      [b.id, n, description != null ? clean(description, 300) || null : b.description, webhookUrl !== undefined ? checkHook(webhookUrl) : b.webhook_url, ph, disc]).catch(dupPhone);
    return out(r);
  }
  async function rotate(user, id) {
    const b = await own(user, id);
    const token = newToken(), secret = crypto.randomBytes(24).toString("hex");
    await q(`update tas_ext_bot set token_hash = $2, token_hint = $3, webhook_secret = $4 where id = $1`, [b.id, sha(token), `${token.slice(0, 8)}…${token.slice(-4)}`, secret]);
    return { token, webhookSecret: secret };
  }
  async function remove(user, id) {
    const b = await own(user, id);
    const { rows } = await q(`select room_id from tas_room_ext_bot where bot_id = $1`, [b.id]);
    await q(`update tas_ext_bot set revoked_at = now(), token_hash = $2 where id = $1`, [b.id, sha(crypto.randomBytes(16))]);
    await q(`delete from tas_room_ext_bot where bot_id = $1`, [b.id]);
    for (const r of rows) await community.extBotPost(b, r.room_id, `🔌 ${b.name} was disconnected by its owner and no longer reads this chat.`);
    return { ok: true };
  }
  async function inRoom(user, roomId) {
    await community.canRead(user, roomId);
    const { rows } = await q(`select b.id, b.name, b.description, b.owner_id, coalesce(u.display_name, u.name) as owner_name, rb.added_at
      from tas_room_ext_bot rb join tas_ext_bot b on b.id = rb.bot_id left join tas_user u on u.id = b.owner_id where rb.room_id = $1 and b.revoked_at is null order by rb.added_at`, [roomId]);
    return rows.map((b) => ({ id: b.id, name: b.name, description: b.description || "", owner: { id: b.owner_id, name: b.owner_name || "Member" }, mine: b.owner_id === user.id, addedAt: b.added_at }));
  }
  async function addToRoom(user, roomId, botId) {
    const r = await community.canRead(user, roomId);
    if (!r.my_role) throw new HttpError(403, "Join this conversation first.");
    if (r.kind === "board") throw new HttpError(400, "Bots work in direct messages, groups and rooms, not on boards.");
    if (r.kind === "room" && !community.manage(user, r)) throw new HttpError(403, "In a room, only its owner or an admin can add a bot.");
    needUuid(botId, "bot");
    // the owner (or an admin) can add their bot; anyone else only a bot its owner made discoverable by number
    let b = await one(`select * from tas_ext_bot where id = $1 and revoked_at is null`, [botId]);
    if (!b || (b.owner_id !== user.id && !user.isAdmin && !(b.discoverable && b.phone))) throw new HttpError(404, "no such bot");
    const ins = await one(`insert into tas_room_ext_bot (room_id, bot_id, added_by) values ($1, $2, $3) on conflict do nothing returning room_id`, [roomId, b.id, user.id]);
    if (ins) await community.extBotPost(b, roomId, `🔌 ${b.name} (a bot of ${user.displayName || user.name || "a member"}) joined. It receives every message in this chat from now on and can reply. Anyone who manages the chat, or its owner, can remove it.`);
    return { ok: true, added: !!ins };
  }
  async function removeFromRoom(user, roomId, botId) {
    needUuid(botId, "bot");
    const r = await community.canRead(user, roomId);
    const b = await one(`select * from tas_ext_bot where id = $1`, [botId]);
    if (!b) throw new HttpError(404, "no such bot");
    if (b.owner_id !== user.id && !community.manage(user, r)) throw new HttpError(403, "Only the bot's owner or someone who manages this chat can remove it.");
    const del = await one(`delete from tas_room_ext_bot where room_id = $1 and bot_id = $2 returning room_id`, [roomId, botId]);
    if (del) await community.extBotPost(b, roomId, `🔌 ${b.name} left the chat (removed by ${user.displayName || user.name || "a member"}).`);
    return { ok: true };
  }

  /** Is a number free, and which others are. The answer is a help while typing: the unique index has the last word when saving. */
  async function number(user, text, exceptBot = null) {
    const want = botPhone(text), ideas = numberIdeas(want);
    const { rows } = await q(`select id, phone from tas_ext_bot where revoked_at is null and phone = any($1)`, [want ? [want, ...ideas] : ideas]);
    const taken = new Set(rows.filter((r) => r.id !== exceptBot).map((r) => r.phone));
    return { number: want ? showBotNumber(want) : null, free: want ? !taken.has(want) : null, ideas: ideas.filter((n) => !taken.has(n)).slice(0, 5).map(showBotNumber) };
  }

  /**
   * Find bots by number: a whole number matches a bot whose owner made it discoverable (the number is never listed or
   * returned); digits typed so far match only your own bots.
   */
  async function find(user, text) {
    const t = clean(text, 80), digits = t.replace(/\D/g, "");
    if (!/^[+\d\s()-]+$/.test(t) || digits.length < 2) return [];
    let exact = null; try { exact = cleanBotNumber(t); } catch { /* not a whole bot number yet */ }
    const where = exact ? `b.phone = $2 and (b.discoverable or b.owner_id = $1)` : `b.owner_id = $1 and (b.phone like '+999' || $2 || '%' or b.phone like '+' || $2 || '%')`;
    const { rows } = await q(`select b.id, b.name, b.description, b.owner_id, coalesce(u.display_name, u.name) as owner_name from tas_ext_bot b left join tas_user u on u.id = b.owner_id
      where b.revoked_at is null and ${where} order by b.name limit 10`, [user.id, exact || digits]);
    return rows.map((b) => ({ id: b.id, name: b.name, description: b.description || "", bot: true, mine: b.owner_id === user.id, owner: b.owner_name || "Member" }));
  }

  // ---------------------------------------------------------------- bot side (token)
  async function authBot(req) {
    const h = String(req.headers.authorization || "");
    const tok = h.startsWith("Bot ") ? h.slice(4).trim() : h.startsWith("Bearer ") ? h.slice(7).trim() : String(req.headers["x-bot-token"] || "");
    if (!tok.startsWith(BOT_TOKEN_PREFIX)) throw new HttpError(401, "bot token missing: send Authorization: Bot gqb_...");
    const b = await one(`select * from tas_ext_bot where token_hash = $1 and revoked_at is null`, [sha(tok)]);
    if (!b) throw new HttpError(401, "unknown or revoked bot token");
    q(`update tas_ext_bot set last_seen_at = now() where id = $1`, [b.id]).catch(() => {});
    return b;
  }
  async function botRooms(bot) {
    const { rows } = await q(`select r.id, r.kind, r.name, r.description, (select count(*)::int from tas_room_member m where m.room_id = r.id) as members
      from tas_room_ext_bot rb join tas_room r on r.id = rb.room_id where rb.bot_id = $1 order by r.name nulls last`, [bot.id]);
    return rows.map((r) => ({ id: r.id, kind: r.kind, name: r.name || "Direct message", description: r.description || "", members: r.members }));
  }
  async function inThisRoom(bot, roomId) {
    needUuid(roomId, "room");
    if (!(await one(`select 1 as ok from tas_room_ext_bot where room_id = $1 and bot_id = $2`, [roomId, bot.id]))) throw new HttpError(403, "this bot has not been added to that conversation");
  }
  const sel = `select x.*, coalesce(u.display_name, u.name) as author_name, eb.name as ext_bot_name, r.name as room_name, r.kind as room_kind
      from tas_message x left join tas_user u on u.id = x.user_id left join tas_ext_bot eb on eb.id = x.ext_bot_id join tas_room r on r.id = x.room_id`;
  const shape = (m) => ({ ...community.msgOut(m), room: { id: m.room_id, name: m.room_name || "Direct message", kind: m.room_kind } });
  /** Messages in the bot's conversations after `after` (its own excluded). Waits up to `wait` seconds for the first one. */
  async function updates(bot, { after = 0, limit = 100, wait = 0 } = {}) {
    const a = Math.max(0, Number(after) || 0), lim = Math.max(1, Math.min(500, Number(limit) || 100));
    const until = now() + Math.max(0, Math.min(25, Number(wait) || 0)) * 1000;
    for (;;) {
      const { rows } = await q(`${sel} where x.room_id in (select room_id from tas_room_ext_bot where bot_id = $1) and x.id > $2 and x.deleted_at is null
        and (x.ext_bot_id is null or x.ext_bot_id <> $1) and x.created_at >= (select added_at from tas_room_ext_bot where bot_id = $1 and room_id = x.room_id) - interval '1 second'
        order by x.id asc limit $3`, [bot.id, a, lim]);
      if (rows.length || now() >= until) {
        const msgs = (await community.withReplies(rows)).map(shape);
        return { messages: msgs, next: msgs.length ? msgs.at(-1).id : a };
      }
      await new Promise((res) => setTimeout(res, 1500));
    }
  }
  /** History of one conversation (including what was said before the bot joined), oldest first. */
  async function history(bot, roomId, { before = 0, limit = 100 } = {}) {
    await inThisRoom(bot, roomId);
    const b = Math.max(0, Number(before) || 0), lim = Math.max(1, Math.min(500, Number(limit) || 100));
    const { rows } = await q(`${sel} where x.room_id = $1 and x.deleted_at is null and ($2::bigint = 0 or x.id < $2) order by x.id desc limit $3`, [roomId, b, lim]);
    rows.reverse();
    return { messages: (await community.withReplies(rows)).map(shape) };
  }
  const sent = new Map(); // bot id -> recent post times (30 a minute)
  async function post(bot, roomId, { text, replyTo }) {
    await inThisRoom(bot, roomId);
    const body = clean(text, 8000);
    if (!body) throw new HttpError(400, "text is empty");
    const t = now(), xs = (sent.get(bot.id) || []).filter((x) => t - x < 60_000);
    if (xs.length >= 30) throw new HttpError(429, "too many messages: 30 a minute per bot");
    xs.push(t); sent.set(bot.id, xs);
    return community.extBotPost(bot, roomId, body, { replyTo });
  }

  // ---------------------------------------------------------------- webhooks: every new message to every bot in the chat
  async function deliver(roomId, msg) {
    const { rows } = await q(`select b.id, b.name, b.webhook_url, b.webhook_secret from tas_room_ext_bot rb join tas_ext_bot b on b.id = rb.bot_id
      where rb.room_id = $1 and b.revoked_at is null and b.webhook_url is not null`, [roomId]);
    const room = rows.length ? await one(`select id, name, kind from tas_room where id = $1`, [roomId]) : null;
    for (const b of rows) {
      if (msg.author?.botId === b.id) continue; // never echo a bot's own message back to it
      const body = JSON.stringify({ type: "message", bot: { id: b.id, name: b.name }, message: { ...msg, room: { id: roomId, name: room?.name || "Direct message", kind: room?.kind } } });
      fetchFn(b.webhook_url, { method: "POST", redirect: "error", headers: { "content-type": "application/json", "x-gq-signature": signBody(b.webhook_secret, body), "x-gq-event": "message" }, body, signal: AbortSignal.timeout(6000) })
        .then((r) => q(`update tas_ext_bot set last_webhook_error = $2 where id = $1`, [b.id, r.ok ? null : `HTTP ${r.status}`]))
        .catch((e) => { q(`update tas_ext_bot set last_webhook_error = $2 where id = $1`, [b.id, String(e.message).slice(0, 200)]).catch(() => {}); log(`[bots] webhook ${b.name}: ${e.message}`); });
    }
  }
  community.onMessage(deliver);

  return { mine, find, number, create, update, rotate, remove, inRoom, addToRoom, removeFromRoom, authBot, botRooms, updates, history, post, deliver };
}
