// Profile fields for GQ Chat: validation only (pure, unit-tested). The SQL lives in community.mjs.
export const USERNAME_RE = /^[a-z][a-z0-9_]{3,31}$/;
/** GQ Chat, the separate app: "gb" and "Shankar Sharma" are both fine (Sir, 30 Dec 2026). No @, so a username can never be read as an email. */
export const SHORT_USERNAME_RE = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._-]{1,31}$/u;
/** "@Dheeraj_86" -> "dheeraj_86"; null when blank; throws a plain message when invalid. */
export function cleanUsername(v, { short = false } = {}) {
  let s = String(v ?? "").trim().replace(/^@/, "").toLowerCase();
  if (!s) return null;
  if (short) { s = s.replace(/\s+/g, " "); if (!SHORT_USERNAME_RE.test(s)) throw new Error("A username is 2 to 32 letters or digits; spaces and . _ - are fine."); return s; }
  if (!USERNAME_RE.test(s)) throw new Error("A username is 4 to 32 letters, digits or _, starting with a letter.");
  return s;
}
/** Phone in a single comparable form: "+" and digits only (an Indian 10-digit number gets +91). null when blank. */
export function cleanPhone(v, { madeUp = false } = {}) { // madeUp: SS Chat, where a number may be made up, only to be found by
  const raw = String(v ?? "").trim();
  if (!raw) return null;
  let d = raw.replace(/[^\d+]/g, "");
  if (!d.startsWith("+")) { d = d.replace(/^0+/, ""); d = d.length === 10 ? `+91${d}` : `+${d}`; }
  if (!madeUp && d.startsWith("+999")) throw new Error("Numbers starting +999 are for bots only."); // made-up range, engine/botNumber.js
  if (!/^\+\d{8,15}$/.test(d)) throw new Error("Enter the phone number with its country code, e.g. +91 98765 43210.");
  return d;
}
/** A profile photo: a JPEG / PNG / WebP data URL of at most 160 KB. null clears it. */
export function cleanAvatar(v) {
  if (v == null || v === "") return null;
  const s = String(v);
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s)) throw new Error("The photo must be a JPEG, PNG or WebP image.");
  if (s.length > 160_000) throw new Error("That photo is too large; use a smaller one.");
  return s;
}
/** What a search text could be: a username, a phone, an email or part of a name. */
export function searchKind(t) {
  const s = String(t || "").trim();
  if (s.startsWith("@")) return { kind: "username", value: s.slice(1).toLowerCase() };
  // a few digits typed so far ("83", "9321"): suggest people whose number starts that way (their number is never shown)
  if (/^[\d\s()-]{2,}$/.test(s) && s.replace(/\D/g, "").length >= 2 && s.replace(/\D/g, "").length < 10) return { kind: "phonePrefix", value: s.replace(/\D/g, "").replace(/^0+/, "") };
  if (/^\+?[\d\s()-]{8,}$/.test(s)) { try { return { kind: "phone", value: cleanPhone(s, { madeUp: true }) }; } catch { return { kind: "name", value: s }; } }
  if (s.includes("@")) return { kind: "email", value: s.toLowerCase() };
  return { kind: "name", value: s };
}
