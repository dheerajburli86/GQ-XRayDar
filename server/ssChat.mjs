// GQ Chat, first called SS Chat (Shankar Sir, 29-30 Dec 2026): the chat of XRayDar (XRD Chat) as a product of its own, without anything of XRayDar. The chat itself is the same code (community.mjs);
// the accounts, the messages and the files are in its own database, and it holds no key of XRayDar. The page is plugins/ss-chat.
import http from "node:http";
import fs from "node:fs";
import crypto from "node:crypto";
import pg from "pg";
import { cleanUsername } from "./lib/profile.mjs";
import * as webpush from "web-push"; // its functions sit on the module itself
import { createRouter, HttpError, readJson, send, withTimeout, RateLimiter } from "./lib/http.mjs";
import { createAuth } from "./lib/auth.mjs";
import { createAudit } from "./lib/audit.mjs";
import { createOwnAuth, MIN_PASSWORD } from "./lib/ownAuth.mjs";
import { createPhoneLogin } from "./lib/phoneLogin.mjs";
import { createCommunity, attachmentLabel } from "./lib/community.mjs";
import { createFeatureFeed } from "./lib/featureFeed.mjs";
import { createCalls } from "./lib/calls.mjs";
import { createUserData } from "./lib/userdata.mjs";
import { webhookAllowed } from "./lib/channels.mjs";

const DOCS = /^(chat\.look|chat\.nicks|chat\.prefs|chat\.starred|settings|ui\.[a-z]+)$/;
const raw = (status, body, headers) => ({ __raw: { status, body, headers: { "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "cache-control": "no-store", "content-length": Buffer.byteLength(body || ""), ...headers } } });
const csv = (v) => { let s = String(v ?? ""); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };

/** Address of the person: the page is served by Vercel, which passes it on. */
const ipOf = (req) => String(req.headers["x-vercel-forwarded-for"] || req.headers["x-real-ip"] || req.socket.remoteAddress || "").split(",")[0].trim();

export async function createSsChat(env = process.env, { pool: given = null, log = console.log, mail: givenMail = null, sendPush = webpush.sendNotification } = {}) {
  if (!env.DATABASE_URL && !given) throw new Error("DATABASE_URL is not set");
  const pool = given || new pg.Pool({ connectionString: env.DATABASE_URL, max: 10, connectionTimeoutMillis: 15_000, idleTimeoutMillis: 30_000, keepAlive: true, statement_timeout: 60_000, application_name: "ss-chat" });
  if (!given) pool.on("error", (e) => log(`[db] ${e.message}`));
  for (let i = 0; ; i++) { try { await pool.query(fs.readFileSync(new URL("./data/ssChat.sql", import.meta.url), "utf8")); break; } catch (e) { if (i >= 10 || given) throw e; log(`[db] not ready: ${e.message}`); await new Promise((r) => setTimeout(r, 3000)); } }
  // secrets are made here once and stay in the database: none has to be typed anywhere
  const keep = async (name, make) => { const { rows } = await pool.query(`select value from ss_key where name = $1`, [name]); if (rows[0]) return rows[0].value; await pool.query(`insert into ss_key (name, value) values ($1, $2) on conflict do nothing`, [name, make()]); return (await pool.query(`select value from ss_key where name = $1`, [name])).rows[0].value; };
  const secret = await keep("session", () => crypto.randomBytes(48).toString("base64url")), vapid = JSON.parse(await keep("vapid", () => JSON.stringify(webpush.generateVAPIDKeys())));
  const appUrl = String(env.APP_URL || "").replace(/\/$/, "");
  const mail = givenMail; // no reset emails: addresses may be made up, so one could belong to a stranger
  // the window is 15 minutes; an address shared by an office may try more often than one account
  const tries = new RateLimiter(10, 900_000), wide = new RateLimiter(60, 900_000), limiter = { check: (k, n) => (n ? wide : tries).check(k), clear: (k) => tries.clear(k) };
  const own = createOwnAuth({ pool, secret, limiter, mail, appUrl });
  const cfg = { openSignup: (env.OPEN_SIGNUP || "1") !== "0", allowedEmails: [], allowedDomains: [], adminEmails: String(env.ADMIN_EMAILS || "").toLowerCase().split(/[\s,]+/).filter(Boolean), authMode: "own", authUrl: "http://own", authAnonKey: "own" };
  const auth = createAuth(cfg, pool, own.fetchImpl), audit = createAudit(pool, log), community = createCommunity({ pool, audit, authAdmin: own.admin, shortUsernames: true, minPassword: MIN_PASSWORD, adminsPromote: true, openDirectory: true, anyFile: true, perMinute: 200, onAdded: (by, room, ids) => { told(by, room, ids).catch((e) => log(`[push] added: ${e.message}`)); } }), userdata = createUserData(pool);
  const phoneLogin = createPhoneLogin({ pool, cfg, limiter: { check: (k) => limiter.check(k, k.startsWith("phone-ip:") ? 60 : 0) }, fetchImpl: own.fetchImpl });
  const signups = new RateLimiter(30, 3_600_000), people = new RateLimiter(60), all = new RateLimiter(900), upl = new RateLimiter(120);
  const me = (req) => auth.web(req), q = (url, k, d) => url.searchParams.get(k) ?? d;

  // ---- a notification on the phone for every new message (never to the person who wrote it)
  webpush.setVapidDetails(appUrl || "https://sschat-app.vercel.app", vapid.publicKey, vapid.privateKey);
  const LEFT = { TTL: 86400, urgency: "high", timeout: 10_000 }, RINGS = { ...LEFT, TTL: 30 }; // a ringing push is of no use half a minute later
  const newest = new Map(); // device -> its last message push
  const sent = new Map(); // push id -> when it left; the phone answers when it has it, so the log shows whether a phone holds notifications back
  const pushTo = (x, body, how = LEFT) => { const id = crypto.randomUUID(), t = Date.now(); if (sent.size > 2000) for (const [k, x] of sent) if (t - x.at > 86_400_000 || sent.size > 5000) sent.delete(k); sent.set(id, { at: t, call: body.call, endpoint: x.endpoint, user: x.user_id, room: x.room, msg: x.msg }); if (x.msg) newest.set(x.endpoint, id); return sendPush({ endpoint: x.endpoint, keys: x.keys }, JSON.stringify({ ...body, id, at: body.at || t }), how).catch((e) => { if (e.statusCode === 404 || e.statusCode === 410) return pool.query(`delete from ss_push where endpoint = $1`, [x.endpoint]); log(`[push] ${e.statusCode || e.message}`); return null; }); };
  /** Added to a group: said on the phone, as nothing is written in the group itself. */
  async function told(by, room, ids) {
    const who = (ids || []).filter((x) => x !== by.id); if (!who.length) return; const { rows } = await pool.query(`select endpoint, keys from ss_push where user_id = any($1::uuid[])`, [who]);
    await Promise.all(rows.map((x) => pushTo(x, { title: room.name, body: `${by.displayName || by.name} added you`, tag: room.id, url: `/#/community/${room.id}` })));
  }
  async function notify(roomId, m) {
    // a muted chat (chat.prefs) stays quiet, except for the person who is tagged by name; the number on the app's icon goes along, so it is right while the app is closed
    const { rows: all } = await pool.query(`select p.endpoint, p.keys, p.user_id, r.kind, r.name, coalesce(d.value->'muted' ? $1::text, false) as muted from ss_push p join tas_room_member rm on rm.user_id = p.user_id and rm.room_id = $1 join tas_room r on r.id = rm.room_id
      left join tas_user_doc d on d.user_id = p.user_id and d.key = 'chat.prefs' where p.user_id is distinct from $2::uuid`, [roomId, m.author?.id || null]), named = new Set((m.mentions || []).map((x) => x.id)), rows = all.filter((x) => !x.muted || named.has(x.user_id));
    const text = (m.title || m.body || attachmentLabel(m.attachments)).slice(0, 180), who = m.author?.name || "Someone", counts = new Map();
    await Promise.all([...new Set(rows.map((r) => r.user_id))].map(async (id) => counts.set(id, (await community.unread({ id })).unread)));
    await Promise.all(rows.map((r) => pushTo({ ...r, room: roomId, msg: m.id }, { ...(r.kind === "dm" ? { title: who, body: text } : { title: r.name, body: `${who}${named.has(r.user_id) || named.has("all") ? " tagged you" : ""}: ${text}` }), tag: roomId, url: `/#/community/${roomId}`, unread: counts.get(r.user_id) })));
  }
  community.onMessage(notify);
  // ---- calls: the phone rings by a push every few seconds, as an app that is closed cannot play a sound of its own
  const devices = async (id, room) => (await pool.query(`select p.endpoint, p.keys, coalesce(d.value->'muted' ? $2::text, false) as muted from ss_push p left join tas_user_doc d on d.user_id = p.user_id and d.key = 'chat.prefs' where p.user_id = $1`, [id, room])).rows, kindOf = (c) => (c.video ? "video call" : "voice call");
  const calls = createCalls({ relay: { url: env.TURN_URL, secret: env.TURN_SECRET }, log,
    room: async (u, id) => { const r = await community.roomInfo(u, id); if (r.kind !== "dm" || !r.with?.id) throw new HttpError(400, "Calls work in a chat with one person."); return { from: r.members.filter((m) => m.id === u.id).map((m) => ({ id: m.id, name: m.name, avatarV: m.avatarV }))[0], to: { id: r.with.id, name: r.with.name, avatarV: r.with.avatarV } }; },
    ring: async (c) => { const l = await devices(c.to.id, c.room); if (calls.ringingFor(c.id)) await Promise.all(l.map((x) => pushTo(x, { type: "call", call: c.id, key: c.key, at: Date.now(), title: c.from.name, body: `Incoming ${kindOf(c)}`, room: c.room, url: `/#/community/${c.room}` }, RINGS))); },
    quiet: async (c, status) => { const l = (await devices(c.to.id, c.room)).filter((x) => status !== "missed" || x.muted); /* a missed call comes as a message, unless the chat is muted */ await Promise.all(l.map((x) => pushTo(x, { type: "call-end", call: c.id, room: c.room, title: c.from.name, body: status === "taken" ? "Answered" : status === "missed" ? "Missed call" : "Call declined", url: `/#/community/${c.room}` }, RINGS))); },
    record: (c, status, secs) => community.callLine(c.from, c.to, c.room, { video: c.video, status, secs }) });
  const dial = new RateLimiter(12);
  const feed = createFeatureFeed({ pool, community, keyHash: env.FEATURE_FEED_KEY_SHA256, notify, told, log }), feedTries = new RateLimiter(30);

  const r = createRouter();
  r.get("/health", async () => { await pool.query("select 1"); return { ok: true, app: "ss-chat" }; });
  // ---- accounts
  r.post("/api/auth/signup", async (req) => {
    if (!cfg.openSignup) throw new HttpError(403, "New accounts are closed. Ask the person who invited you."); signups.check(ipOf(req)); const b = await readJson(req, 10_000);
    if (cfg.adminEmails.includes(String(b.email || "").trim().toLowerCase())) throw new HttpError(403, "This address is reserved."); 
    // username, email (real or made up: it only identifies the person) and password
    let username; try { username = cleanUsername(b.username, { short: true }); } catch (e) { throw new HttpError(400, e.message); }
    if (!username) throw new HttpError(400, "Write your name."); const taken = new HttpError(409, "Somebody already uses that name. Add something to it, like a second name.");
    if ((await pool.query("select 1 from tas_user where lower(username) = $1", [username])).rowCount) throw taken;
    const u = await community.signup({ email: String(b.email || "").trim() || `${crypto.randomUUID()}@gqchat.invalid`, password: b.password, name: String(b.username).trim().replace(/^@/, "").replace(/\s+/g, " ") });
    try { await pool.query("update tas_user set username = $2 where id = $1", [u.id, username]); } // two people at the same moment: the second one tries again
    catch (e) { await pool.query("delete from tas_user where id = $1", [u.id]); await pool.query("delete from ss_login where id = $1", [u.id]); throw e.code === "23505" ? taken : e; }
    return { ...u, username };
  });
  r.post("/api/auth/phone-login", async (req) => { const b = await readJson(req, 4_000); return phoneLogin({ phone: b.phone, password: b.password, ip: ipOf(req) }); });
  r.get("/api/me", async (req) => ({ ...(await auth.fresh(req)), shareBot: null, pushKey: vapid.publicKey, agentConnected: false, resetMail: !!mail }));
  r.patch("/api/me", async (req) => { const u = await me(req), out = await community.setProfile(u, await readJson(req, 400_000)); auth.forgetUser(u.id); return out; });
  r.get("/api/me/profile", async (req) => community.profile(await me(req)));
  r.get("/api/me/export", async (req) => { const u = await me(req), [{ rows: [account] }, { rows: messages }] = await Promise.all([pool.query("select email, display_name, username, phone, created_at from tas_user where id = $1", [u.id]), pool.query("select room_id, created_at, body from tas_message where user_id = $1 order by id", [u.id])]); return { made: new Date().toISOString(), account, messages }; });
  r.get("/api/avatar/:id", async (_req, { id }) => { const a = await community.avatar(id); return raw(200, a.data, { "content-type": a.mime, "content-length": a.data.length, "cache-control": "public, max-age=86400" }); });
  r.get("/api/people", async (req, _p, url) => { const u = await me(req); people.check(u.id); return community.people(u, q(url, "q", "")); });
  r.get("/api/docs", async (req, _p, url) => userdata.allDocs((await me(req)).id, { versions: url.searchParams.get("v") === "2" }));
  r.put("/api/docs/:key", async (req, { key }) => { const u = await me(req), b = await readJson(req, 1_000_000); if (!DOCS.test(key)) return { key, value: b.value, version: null }; const out = await userdata.putDoc(u.id, key, b.value, "base" in b ? { base: b.base } : {}); if (out.conflict) throw new HttpError(409, "changed elsewhere", { conflict: true, value: out.value, version: out.version }); return { key, value: out.value, version: out.version }; });
  r.post("/api/push/subscribe", async (req) => {
    const u = await me(req), b = await readJson(req, 5_000); if (!webhookAllowed(b.endpoint) || !b.keys?.p256dh || !b.keys?.auth) throw new HttpError(400, "bad subscription");
    await pool.query(`insert into ss_push (endpoint, user_id, keys) values ($1, $2, $3) on conflict (endpoint) do update set user_id = excluded.user_id, keys = excluded.keys`, [String(b.endpoint).slice(0, 1000), u.id, JSON.stringify({ p256dh: String(b.keys.p256dh).slice(0, 200), auth: String(b.keys.auth).slice(0, 100) })]);
    if (b.replaces && b.replaces !== b.endpoint) await pool.query(`delete from ss_push where endpoint = $1 and user_id = $2`, [String(b.replaces).slice(0, 1000), u.id]); // the same phone, from the old address
    return { ok: true };
  });
  r.post("/api/push/unsubscribe", async (req) => { const u = await me(req), b = await readJson(req, 5_000); await pool.query(`delete from ss_push where endpoint = $1 and user_id = $2`, [String(b.endpoint || ""), u.id]); return { ok: true }; });
  r.post("/api/push/test", async (req) => { // to the person's own devices, after 5 seconds: time to close the app and hear what the phone does
    const u = await me(req); tries.check(`test:${u.id}`); const { rows } = await pool.query(`select endpoint, keys from ss_push where user_id = $1`, [u.id]); if (!rows.length) throw new HttpError(400, "Turn on message notifications first.");
    setTimeout(() => rows.forEach((x) => pushTo(x, { title: "GQ Chat", body: "This is a test notification.", tag: "test", url: "/" })), 5000).unref(); return { ok: true };
  });
  // No sign-in: the service worker has none, and an id is only known to the phone that got it. A phone that held a push back asks here whether the message is
  // still news (Shankar Sir, 2 Jan 2027: "the beeps come when I go inside the app"): {read, newer, unread}.
  r.post("/api/push/got", async (req) => {
    const { id } = await readJson(req, 500), x = sent.get(id); if (!x?.at) return { ok: true }; sent.delete(id); if (x.call) calls.rang(x.call);
    const ua = String(req.headers["user-agent"] || ""), s = (Date.now() - x.at) / 1000; log(`[push] arrived after ${s.toFixed(1)} s, ${/android/i.test(ua) ? "Android" : /iphone|ipad/i.test(ua) ? "iPhone" : "computer"}`);
    if (!x.msg) return { ok: true };
    if (s > 90 && /android/i.test(ua)) await pool.query(`update ss_push set late = late + 1, late_at = now() where endpoint = $1 and (late_at is null or late_at < now() - interval '30 minutes')`, [x.endpoint]);
    const { rows: [m] } = await pool.query(`select (t.last_read_id >= $3 or x.id is null or x.deleted_at is not null) as read from tas_room_member t left join tas_message x on x.id = $3 where t.room_id = $1 and t.user_id = $2`, [x.room, x.user, x.msg]);
    return { ok: true, read: m ? m.read : true, newer: newest.get(x.endpoint) !== id, unread: (await community.unread({ id: x.user })).unread };
  });
  r.post("/api/push/health", async (req) => { const u = await me(req), b = await readJson(req, 5_000); const { rows: [x] } = await pool.query(`select late from ss_push where endpoint = $1 and user_id = $2`, [String(b.endpoint || ""), u.id]); return { late: (x?.late || 0) >= 3 }; });
  // a phone whose push service refuses: which browser and what it said, in the log only
  r.post("/api/push/problem", async (req) => { const u = await me(req); people.check(u.id); const b = await readJson(req, 3_000), one = (v, n) => String(v || "").replace(/[^\x20-\x7e]/g, " ").slice(0, n); log(`[push] refused on a device: ${one(b.error, 200)}${b.brave ? " (Brave)" : ""} | ${one(req.headers["user-agent"], 200)}`); return { ok: true }; });
  // ---- online, last seen, typing: in memory (one replica), last seen also in the database once a minute
  const seen = new Map(), saved = new Map(), typing = new Map(), ONLINE = 12_000, TYPING = 6_000;
  const here = (u) => { const t = Date.now(); seen.set(u.id, t); if (t - (saved.get(u.id) || 0) > 60_000) { saved.set(u.id, t); pool.query("update tas_user set seen_at = now() where id = $1", [u.id]).catch(() => {}); } };
  async function presence(u, roomId) {
    const { rows } = await pool.query(`select r.kind, u.id, coalesce(u.display_name, u.name) name, u.seen_at from tas_room r join tas_room_member m on m.room_id = r.id join tas_user u on u.id = m.user_id where r.id = $1 and u.id <> $2`, [roomId, u.id]), t = Date.now(), ty = typing.get(roomId) || new Map();
    const at = (x) => Math.max(seen.get(x.id) || 0, x.seen_at ? new Date(x.seen_at).getTime() : 0), dm = rows[0]?.kind === "dm";
    return { typing: rows.filter((x) => t - (ty.get(x.id) || 0) < TYPING).map((x) => ({ id: x.id, name: x.name })), online: rows.filter((x) => t - at(x) < ONLINE).length, ...(dm && at(rows[0]) ? { lastSeen: new Date(at(rows[0])).toISOString() } : {}) };
  }
  r.post("/api/rooms/:id/typing", async (req, { id }) => { const u = await me(req); await community.canRead(u, id); here(u); if (!typing.has(id)) typing.set(id, new Map()); typing.get(id).set(u.id, Date.now()); return { ok: true }; });
  // words inside one chat, and its pictures, videos, sounds and documents; what a person deleted for themselves stays out
  const inChat = `x.room_id = $1 and x.deleted_at is null and not exists (select 1 from tas_message_hidden h where h.message_id = x.id and h.user_id = $2)`;
  r.get("/api/rooms/:id/search", async (req, { id }, url) => {
    const u = await me(req), t = q(url, "q", "").trim().slice(0, 100); await community.canRead(u, id); if (t.length < 2) return [];
    return (await pool.query(`select x.id::float8 id, left(x.body, 200) body, x.created_at at, coalesce(u.display_name, u.name) "by" from tas_message x left join tas_user u on u.id = x.user_id where ${inChat} and position(lower($3) in lower(x.body)) > 0 order by x.id desc limit 100`, [id, u.id, t])).rows;
  });
  r.get("/api/rooms/:id/media", async (req, { id }) => { const u = await me(req); await community.canRead(u, id); return (await pool.query(`select x.id::float8 id, a.v as file, x.created_at at from tas_message x, jsonb_array_elements(x.attachments) a(v) where ${inChat} and a.v->>'type' = 'file' order by x.id desc limit 200`, [id, u.id])).rows; });
  // ---- calls
  r.get("/api/calls", async (req) => community.callLog(await me(req)));
  r.get("/api/calls/events", async (req, _p, url) => { const u = await me(req); let end = null; const gone = () => end?.(), so = req.socket; so.once("close", gone); return calls.events(u, { after: Number(q(url, "after", -1)), call: q(url, "call", "") }, (f) => { end = f; }).finally(() => so.off("close", gone)); });
  r.post("/api/calls", async (req) => { const u = await me(req); dial.check(u.id); return calls.start(u, await readJson(req, 2_000)); });
  r.post("/api/calls/:id/rang", async (req, { id }) => { await me(req); calls.rang(id); return { ok: true }; });
  r.post("/api/calls/:id/answer", async (req, { id }) => calls.answer(await me(req), id, await readJson(req, 2_000)));
  r.post("/api/calls/:id/signal", async (req, { id }) => calls.signal(await me(req), id, await readJson(req, 100_000)));
  r.post("/api/calls/:id/end", async (req, { id }) => calls.end(await me(req), id, await readJson(req, 2_000)));
  r.post("/api/calls/:id/decline", async (req, { id }) => calls.declineByKey(id, (await readJson(req, 500)).key)); // from the notification: no sign-in there, the key came with the push
  // ---- chats
  r.get("/api/rooms", async (req, _p, url) => { const u = await me(req); if (!url.searchParams.has("quiet")) here(u); // a look from the background does not make a person "online"
    return community.myRooms(u); });
  r.get("/api/rooms/public", async (req, _p, url) => community.publicRooms(await me(req), q(url, "kind", "")));
  r.get("/api/unread", async (req) => community.unread(await me(req)));
  r.post("/api/rooms", async (req) => community.createRoom(await me(req), await readJson(req, 50_000)));
  r.post("/api/rooms/dm", async (req) => community.dm(await me(req), (await readJson(req, 2_000)).userId));
  r.get("/api/rooms/:id", async (req, { id }) => community.roomInfo(await me(req), id));
  r.patch("/api/rooms/:id", async (req, { id }) => community.updateRoom(await me(req), id, await readJson(req, 10_000)));
  r.delete("/api/rooms/:id", async (req, { id }) => community.deleteRoom(await me(req), id));
  r.get("/api/rooms/:id/features", async (req, { id }) => feed.list(await me(req), id));
  r.post("/api/rooms/:id/features", async (req, { id }) => feed.add(await me(req), id, await readJson(req, 10_000)));
  r.patch("/api/rooms/:id/features/:fid", async (req, { id, fid }) => feed.change(await me(req), id, fid, await readJson(req, 10_000)));
  r.post("/api/feed/features", async (req) => { if (!feed.allowed(req.headers.authorization)) { feedTries.check(`feed:${ipOf(req)}`); throw new HttpError(401, "not allowed"); } return feed.take(await readJson(req, 6_000_000)); });
  // One short notification to every device (owner, 2 Jan 2027). Only with the feed key, which is in XRayDar's vault: nobody can do this from the app.
  r.post("/api/feed/notify", async (req) => {
    if (!feed.allowed(req.headers.authorization)) { feedTries.check(`feed:${ipOf(req)}`); throw new HttpError(401, "not allowed"); }
    const text = String((await readJson(req, 2_000)).text || "").trim().slice(0, 200); if (!text) throw new HttpError(400, "text is needed");
    const { rows } = await pool.query(`select endpoint, keys, user_id from ss_push`), got = await Promise.all(rows.map((x) => pushTo(x, { title: "GQ Chat", body: text, tag: "test", url: "/" })));
    const out = { people: new Set(rows.map((x) => x.user_id)).size, devices: rows.length, accepted: got.filter((x) => x?.statusCode >= 200 && x.statusCode < 300).length }; log(`[push] to everyone: ${JSON.stringify(out)}`); return out;
  });
  r.post("/api/rooms/:id/join", async (req, { id }) => community.join(await me(req), id));
  r.post("/api/rooms/:id/members", async (req, { id }) => community.addMembers(await me(req), id, (await readJson(req, 50_000)).userIds));
  r.delete("/api/rooms/:id/members/:uid", async (req, { id, uid }) => community.removeMember(await me(req), id, uid));
  r.patch("/api/rooms/:id/members/:uid", async (req, { id, uid }) => community.setMemberRole(await me(req), id, uid, (await readJson(req, 2_000)).role));
  r.get("/api/rooms/:id/messages", async (req, { id }, url) => { const u = await me(req); here(u); return { ...(await community.messages(u, id, { after: q(url, "after", 0), before: q(url, "before", 0), parent: url.searchParams.get("parent"), threads: q(url, "threads", "") === "1", limit: q(url, "limit", 60) })), presence: await presence(u, id) }; });
  r.post("/api/rooms/:id/messages", async (req, { id }) => { const u = await me(req); typing.get(id)?.delete(u.id); return community.post(u, id, await readJson(req, 400_000)); });
  r.post("/api/rooms/:id/read", async (req, { id }) => community.markRead(await me(req), id, (await readJson(req, 2_000)).lastId));
  r.post("/api/messages/:id/react", async (req, { id }) => community.react(await me(req), id, (await readJson(req, 2_000)).emoji));
  r.patch("/api/messages/:id", async (req, { id }) => community.editMessage(await me(req), id, await readJson(req, 50_000)));
  r.delete("/api/messages/:id", async (req, { id }, url) => community.deleteMessage(await me(req), id, { scope: q(url, "scope", "everyone") }));
  r.post("/api/rooms/:id/files", async (req, { id }, url) => {
    const u = await me(req); upl.check(u.id); const parts = []; let size = 0; for await (const c of req) { size += c.length; if (size > 10 * 1024 * 1024) throw new HttpError(413, "Files can be at most 10 MB."); parts.push(c); }
    return community.upload(u, id, { name: q(url, "name", "file"), mime: req.headers["content-type"], data: Buffer.concat(parts) });
  });
  // something shared from XRayDar or XRDinvesting (server/lib/shareOut.mjs there): it waits under a random name; fetched only from that one address
  const SHARES = String(env.SHARE_FROM || "https://ta-server-production.up.railway.app").replace(/\/$/, ""), takes = new RateLimiter(20);
  const waiting = async (u, key) => {
    takes.check(u.id); if (!/^[\w-]{43}$/.test(key)) throw new HttpError(400, "This link is not complete.");
    const a = await fetch(`${SHARES}/api/share/take/${key}`, { redirect: "error", signal: AbortSignal.timeout(20_000) }).catch(() => null); if (a?.status === 404) throw new HttpError(404, "This is no longer waiting. Share it again."); if (!a?.ok) throw new HttpError(502, "What you shared could not be fetched. Try again."); return a.json();
  };
  r.get("/api/shared/:key", async (req, { key }) => { const x = await waiting(await me(req), key); return { title: x.title || x.file?.name || "Shared", file: x.file?.name || null }; });
  r.post("/api/shared/:key/send", async (req, { key }) => {
    const u = await me(req), b = await readJson(req, 20_000), x = await waiting(u, key), to = (Array.isArray(b.rooms) ? b.rooms : []).slice(0, 5).map(String); if (!to.length) throw new HttpError(400, "Choose a chat.");
    const body = [String(b.note || "").trim().slice(0, 4000), [x.title, x.link].filter(Boolean).join("\n")].filter(Boolean).join("\n\n");
    for (const id of to) { const f = x.file ? await community.upload(u, id, { name: x.file.name, mime: x.file.mime, data: Buffer.from(x.file.data, "base64") }) : null; await community.post(u, id, { body, attachments: f ? [{ type: "file", fileId: f.id, name: f.name, mime: f.mime, size: f.size }] : [] }); }
    return { ok: true, sent: to.length };
  });
  const fileOut = (f) => raw(200, f.data, { "content-type": f.mime, "content-length": f.data.length, "content-disposition": `${/^image\//.test(f.mime) ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(f.name)}`, "content-security-policy": "default-src 'none'; sandbox" });
  r.get("/api/files/:id", async (req, { id }) => fileOut(await community.download(await me(req), id)));
  // the record of a chat, for one's own files: everything a member can read, in India time
  r.get("/api/rooms/:id/export", async (req, { id }) => {
    const u = await me(req), info = await community.roomInfo(u, id);
    const { rows } = await pool.query(`select x.id, to_char(x.created_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD') d, to_char(x.created_at at time zone 'Asia/Kolkata', 'HH24:MI:SS') t, coalesce(eb.name || ' (bot)', u.display_name, u.name, 'Former member') who, x.title, x.body, x.attachments, x.reply_to, x.edited_at is not null edited, x.deleted_at is not null deleted
      from tas_message x left join tas_user u on u.id = x.user_id left join tas_ext_bot eb on eb.id = x.ext_bot_id where x.room_id = $1 and not exists (select 1 from tas_message_hidden h where h.message_id = x.id and h.user_id = $2) order by x.id limit 200000`, [id, u.id]);
    const body = "\uFEFF" + [["Message No", "Date (IST)", "Time (IST)", "From", "Message", "Files", "Reply To No", "Edited"], ...rows.map((m) => [m.id, m.d, m.t, m.who, m.deleted ? "[deleted]" : [m.title, m.body].filter(Boolean).join("\n"), m.deleted ? "" : (m.attachments || []).map((a) => a.name || a.title || a.type).join("; "), m.reply_to || "", m.edited ? "yes" : ""])].map((x) => x.map(csv).join(",")).join("\r\n");
    return raw(200, body, { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(`${info.name} chat record.csv`)}` });
  });

  const server = http.createServer(async (req, res) => {
    const path = String(req.url).split("?")[0];
    try {
      const url = new URL(req.url, "http://x"); if (path !== "/health") all.check(req.headers.authorization || ipOf(req));
      if (path.startsWith("/auth/v1/")) {
        const x = await own.handle(req.method, path.slice(8), { headers: req.headers, query: url.searchParams, body: req.method === "GET" ? {} : await readJson(req, 10_000), ip: ipOf(req) });
        if (x.body && path === "/auth/v1/user" && req.method === "PUT") auth.forgetUser(x.body.id); if (path === "/auth/v1/logout") auth.forget(req);
        if (x.status === 204) { res.writeHead(204); return res.end(); } return send(res, x.status, x.body, req);
      }
      const m = r.match(req.method, path); if (!m) return send(res, 404, { error: "not found" }, req);
      const out = await withTimeout(Promise.resolve().then(() => m.handler(req, m.params, url)), 60_000);
      if (out?.__raw) { res.writeHead(out.__raw.status, out.__raw.headers); return res.end(out.__raw.body); }
      return send(res, 200, out ?? { ok: true }, req);
    } catch (e) {
      if (!e.status || e.status >= 500) log(`[${req.method} ${path}] ${e.stack || e.message}`); // never the query
      return send(res, e.status || 500, { ...(e.body || {}), error: e.status ? e.message : "Something went wrong. Try again.", msg: e.status ? e.message : undefined }, req);
    }
  });
  server.requestTimeout = 120_000; server.on("close", () => calls.stop());
  return { server, pool };
}
if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  process.on("unhandledRejection", (e) => console.log(`[unhandled] ${e?.stack || e}`));
  const { server, pool } = await createSsChat(), port = Number(process.env.PORT) || 8788;
  server.listen(port, "0.0.0.0", () => console.log(`[ss-chat] listening on ${port}`));
  process.on("SIGTERM", () => { server.close(() => pool.end().finally(() => process.exit(0))); setTimeout(() => process.exit(0), 8000).unref(); });
}
