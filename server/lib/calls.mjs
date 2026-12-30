// Voice and video calls of GQ Chat (owner, 30 Dec 2026): who calls whom, who picked up, and passing the two browsers' connection notes to each other. The sound and the
// picture never come here: they go from phone to phone (WebRTC, encrypted), or, when a mobile network allows no direct way, through our own relay (coturn, service
// call-relay), which cannot read them. Running calls are in memory (one replica); what stays is one line in the chat, written by the server only.
import crypto from "node:crypto";
import { HttpError } from "./http.mjs";

export const RING_MS = 45_000, PUSH_EVERY = 6_000, WAIT_MS = 25_000, LOST_MS = 100_000;
const clip = (v, n) => String(v ?? "").slice(0, n), CID = /^[\w-]{6,40}$/;

/** What the browsers need to find a way to each other. The relay's password is made for one day (TURN REST scheme); its secret stays on the server. */
export function iceServers({ url, secret }, userId, now = Date.now()) {
  const list = [{ urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] }]; if (!url || !secret) return list;
  const username = `${Math.floor(now / 1000) + 86_400}:${userId}`;
  return [...list, { urls: String(url).split(/[\s,]+/).filter(Boolean), username, credential: crypto.createHmac("sha1", secret).update(username).digest("base64") }];
}

/** ring(call, name) sends the ringing push, quiet(call, name, how) ends it on the phone, record(call, status, secs) writes the line into the chat. */
export function createCalls({ relay = {}, room, ring = async () => {}, quiet = async () => {}, record = async () => {}, log = () => {}, ringMs = RING_MS, pushEvery = PUSH_EVERY, waitMs = WAIT_MS, lostMs = LOST_MS }) {
  const calls = new Map(), box = new Map(); let n = Date.now(); // the numbers go on after a restart
  const safe = (p) => Promise.resolve(p).catch((e) => log(`[call] ${e.message}`));
  const inbox = (id) => { if (!box.has(id)) box.set(id, { events: [], waiting: new Set() }); return box.get(id); };
  function tell(userId, ev) { const b = inbox(userId); b.events.push({ n: ++n, at: Date.now(), ...ev }); b.events = b.events.filter((e) => Date.now() - e.at < 90_000).slice(-400); for (const w of [...b.waiting]) w(); }
  const busy = (id) => [...calls.values()].some((c) => c.state === "live" && (c.from.id === id || c.to.id === id));
  const show = (c) => ({ id: c.id, room: c.room, video: c.video, from: c.from, at: c.at });
  const mine = (user, id) => { const c = calls.get(id); if (!c || (c.from.id !== user.id && c.to.id !== user.id)) throw new HttpError(404, "This call has ended."); return c; };

  function finish(c, status) {
    if (!calls.delete(c.id)) return; clearTimeout(c.timer); clearInterval(c.push); const secs = c.liveAt ? Math.max(1, Math.round((Date.now() - c.liveAt) / 1000)) : 0;
    for (const p of [c.from, c.to]) tell(p.id, { t: "end", id: c.id, status, secs });
    if (!c.liveAt) safe(quiet(c, status)); safe(record(c, status, secs));
  }
  async function start(user, b) {
    if (!CID.test(b.cid)) throw new HttpError(400, "bad request"); const r = await room(user, b.roomId); // {from, to}: only a chat of two people
    if ([...calls.values()].some((c) => c.from.id === user.id || (c.to.id === user.id && c.state === "live"))) { for (const c of [...calls.values()]) if (c.from.id === user.id && c.state === "ringing") finish(c, "missed"); if (busy(user.id)) throw new HttpError(409, "You are already in a call."); }
    // both call each other at the same moment: the second one picks up the first call
    const cross = [...calls.values()].find((c) => c.state === "ringing" && c.from.id === r.to.id && c.to.id === user.id); if (cross) return { ...show(cross), pickUp: true };
    const c = { id: crypto.randomUUID(), key: crypto.randomBytes(18).toString("base64url"), room: b.roomId, video: !!b.video, from: r.from, to: r.to, fromCid: b.cid, toCid: null, at: Date.now(), state: "ringing", liveAt: 0, seen: {} };
    if (busy(r.to.id) || [...calls.values()].some((x) => x.state === "ringing" && x.to.id === r.to.id)) { safe(record(c, "missed", 0)); return { busy: true }; }
    calls.set(c.id, c); tell(c.to.id, { t: "ring", call: show(c) }); safe(ring(c)); c.push = setInterval(() => safe(ring(c)), pushEvery); c.timer = setTimeout(() => finish(c, "missed"), ringMs);
    return { ...show(c), ice: iceServers(relay, user.id) };
  }
  function rang(id) { const c = calls.get(id); if (c?.state === "ringing" && !c.rang) { c.rang = true; tell(c.from.id, { t: "ringing", id, cid: c.fromCid }); } }
  function answer(user, id, b) {
    const c = mine(user, id); if (c.to.id !== user.id || !CID.test(b.cid)) throw new HttpError(400, "bad request"); if (c.state === "live") throw new HttpError(409, "Answered on another device.");
    c.state = "live"; c.liveAt = Date.now(); c.toCid = b.cid; c.seen = { [c.from.id]: Date.now(), [c.to.id]: Date.now() }; clearTimeout(c.timer); clearInterval(c.push);
    c.timer = setInterval(() => { if (Object.values(c.seen).some((t) => Date.now() - t > lostMs)) finish(c, "answered"); }, 10_000);
    tell(c.from.id, { t: "answered", id }); tell(c.to.id, { t: "taken", id, by: b.cid }); safe(quiet(c, "taken")); return { ...show(c), ice: iceServers(relay, user.id) };
  }
  function signal(user, id, b) {
    const c = mine(user, id); if (c.state !== "live") throw new HttpError(409, "not connected yet"); const first = c.from.id === user.id; if (b.cid !== (first ? c.fromCid : c.toCid)) throw new HttpError(403, "This call is on another device.");
    c.seen[user.id] = Date.now(); if (b.data) tell(first ? c.to.id : c.from.id, { t: "signal", id, cid: first ? c.toCid : c.fromCid, data: b.data }); return { ok: true };
  }
  function end(user, id, b = {}) {
    const c = calls.get(id); if (!c) return { ok: true }; mine(user, id); if (c.state === "ringing") finish(c, c.to.id === user.id ? "declined" : "missed");
    else if (b.cid === (c.from.id === user.id ? c.fromCid : c.toCid)) finish(c, "answered"); return { ok: true };
  }
  /** Decline on the notification itself: the service worker has no sign-in, only the key that came with the push. */
  function declineByKey(id, key) { const c = calls.get(id), a = Buffer.from(clip(key, 60)), k = Buffer.from(c?.key || ""); if (c?.state === "ringing" && a.length === k.length && crypto.timingSafeEqual(a, k)) finish(c, "declined"); return { ok: true }; }
  /** Waits until something happens for this person (at most 25 s). after < 0: a page that has just opened, it gets the call that is ringing now. */
  async function events(user, { after, call }, gone = null) {
    if (call) { const c = calls.get(call); if (c && c.seen[user.id]) c.seen[user.id] = Date.now(); }
    if (!(after >= 0)) return { n, events: [...calls.values()].filter((c) => c.state === "ringing" && c.to.id === user.id).map((c) => ({ t: "ring", call: show(c) })) };
    const b = inbox(user.id), have = () => b.events.filter((e) => e.n > after);
    if (!have().length) await new Promise((ok) => { const t = setTimeout(done, waitMs); function done() { clearTimeout(t); b.waiting.delete(done); ok(); } b.waiting.add(done); gone?.(done); });
    const events = have(); return { n: events.length ? events.at(-1).n : Math.max(after, 0), events };
  }
  return { start, rang, answer, signal, end, declineByKey, events, ringingFor: (id) => calls.get(id)?.state === "ringing", stop: () => { for (const c of calls.values()) { clearTimeout(c.timer); clearInterval(c.push); } calls.clear(); } };
}
