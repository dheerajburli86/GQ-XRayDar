// Sharing out of XRayDar and XRDinvesting (Shankar Sir, 1 Jan 2027): by email, or to GQ Chat.
// GQ Chat is a product of its own with its own accounts, so no key passes between the two: the thing to share waits here for 30 minutes under a random
// name, the person opens GQ Chat with that name in the address, and GQ Chat's server fetches it once they have chosen a chat.
import crypto from "node:crypto";
import { HttpError, RateLimiter } from "./http.mjs";

const EMAIL = /^[^\s@<>(),;:"\\]+@[a-z0-9.-]+\.[a-z]{2,}$/i, MAX = 10 * 1024 * 1024, KEEP = 30 * 60_000, HELD = 200 * 1024 * 1024;
const TYPES = { "image/png": "png", "image/jpeg": "jpg", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx" };
const line = (v, n) => String(v ?? "").replace(/\p{Cc}+/gu, " ").trim().slice(0, n);
export const addresses = (v) => [...new Set((Array.isArray(v) ? v : String(v || "").split(/[\s,;]+/)).map((x) => String(x).trim().toLowerCase()).filter(Boolean))];

/** A file sent by the page: a picture or an Excel file, nothing else. */
export function fileOf(f) {
  if (!f) return null; const mime = String(f.mime || "").toLowerCase(); if (!TYPES[mime]) throw new HttpError(415, "Only a picture or an Excel file can be shared.");
  const data = Buffer.from(String(f.data || ""), "base64"); if (!data.length) throw new HttpError(400, "The file is empty."); if (data.length > MAX) throw new HttpError(413, "The file is over 10 MB.");
  return { name: `${line(f.name, 80).replace(/[^\p{L}\p{N} ._-]+/gu, " ").replace(/\.(png|jpe?g|xlsx)$/i, "").trim() || "XRayDar"}.${TYPES[mime]}`, mime, data };
}

export function createShareOut({ channels, appUrl = "", chatUrl = "https://gqchat-app.vercel.app", audit = null, now = () => Date.now() }) {
  const held = new Map(), perHour = new RateLimiter(20, 3_600_000), perDay = new RateLimiter(60, 86_400_000), everybody = new RateLimiter(300, 86_400_000), hand = new RateLimiter(20);
  const sweep = () => { const t = now(); for (const [k, x] of held) if (x.until < t) held.delete(k); };
  const linkOf = (l) => (/^#\/[^\s]*$/.test(String(l || "")) && appUrl ? `${appUrl.replace(/\/$/, "")}/${String(l).slice(0, 2000)}` : null);
  return {
    async email(u, { to, note, title, link, file }) {
      if (!channels.email.enabled) throw new HttpError(503, "Email is not switched on yet.");
      const list = addresses(to); if (!list.length) throw new HttpError(400, "Write an email address."); if (list.length > 5) throw new HttpError(400, "Send to at most 5 addresses at a time.");
      const bad = list.find((x) => !EMAIL.test(x) || x.length > 200); if (bad) throw new HttpError(400, `This email address does not look right: ${line(bad, 80)}`);
      for (const _ of list) { perHour.check(u.id); perDay.check(u.id); everybody.check("all"); }
      const who = line(u.displayName || u.name || u.email, 80), what = line(title, 120) || "GQ XRayDar", said = String(note || "").replace(/[^\P{C}\n]/gu, "").trim().slice(0, 1000), at = linkOf(link);
      const text = [`${who} (${u.email}) shared this with you: ${what}`, said && `Message from ${who}:\n${said}`, at && `Open it in XRayDar: ${at}`, "Sent from GQ XRayDar because this person typed your address. Reply to this email to answer them."].filter(Boolean).join("\n\n");
      const sent = [], failed = []; for (const x of list) try { await channels.email.send(x, `${who} shared: ${what}`, text, { file, replyTo: u.email }); sent.push(x); } catch (e) { failed.push(x); if (!sent.length && failed.length === list.length) throw new HttpError(502, `The email could not be sent: ${e.message}`); } // one by one: nobody sees the others' addresses
      audit?.event({ userId: u.id, actor: u.email, category: "share", action: "email", detail: { count: sent.length, title: what } });
      return { ok: true, sent, failed };
    },
    /** Puts it aside for GQ Chat and answers the address that opens it there. */
    forChat(u, { title, link, file }) {
      hand.check(u.id); sweep(); let size = file?.data.length || 0; for (const x of held.values()) size += x.file?.data.length || 0; if (size > HELD) throw new HttpError(503, "Too much is being shared at this moment. Try again in a few minutes.");
      const key = crypto.randomBytes(32).toString("base64url"); held.set(key, { until: now() + KEEP, title: line(title, 120), link: linkOf(link), file }); return { url: `${chatUrl}/#take=${key}` };
    },
    /** No login: whoever has the 256-bit name is the one it was made for. */
    take(key) { sweep(); const x = held.get(String(key)); if (!x) throw new HttpError(404, "This is no longer waiting. Share it again."); return { title: x.title, link: x.link, file: x.file ? { name: x.file.name, mime: x.file.mime, data: x.file.data.toString("base64") } : null }; },
  };
}
