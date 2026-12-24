// Made-up numbers for GQ Chat bots: "+999" and 8 digits the owner chooses. +999 belongs to no country, so a bot number can never be a real
// person's. It is a name to find the bot by, not a line that can be called or texted. Uniqueness is decided by the database (tas_ext_bot_phone_uq).
export const BOT_PREFIX = "+999";
export const BOT_DIGITS = 8;
/** "1234 5678" or "+999 1234 5678" -> "+99912345678"; null when blank; throws a plain message otherwise. */
export function cleanBotNumber(v) {
  const s = String(v ?? "").trim();
  if (!s) return null;
  if (/[^\d+\s()-]/.test(s)) throw new Error("A bot number has digits only.");
  let d = s.replace(/\D/g, "");
  if (d.length === BOT_DIGITS + 3 && d.startsWith("999")) d = d.slice(3);
  if (d.length !== BOT_DIGITS || (s.startsWith("+") && !s.replace(/[^\d+]/g, "").startsWith(BOT_PREFIX))) throw new Error(`Choose any ${BOT_DIGITS} digits, for example 1234 5678. Real phone numbers are not used for bots.`);
  return BOT_PREFIX + d;
}
/** "+99912345678" -> "+999 1234 5678" */
export const showBotNumber = (n) => (/^\+999\d{8}$/.test(String(n || "")) ? `${n.slice(0, 4)} ${n.slice(4, 8)} ${n.slice(8)}` : n || "");
/** Numbers close to the one wanted (same start), then random ones. `rnd` is injectable for tests. */
export function numberIdeas(want, count = 12, rnd = Math.random) {
  const base = want ? want.slice(4) : null, out = new Set();
  const dig = (n) => Array.from({ length: n }, () => Math.floor(rnd() * 10)).join("");
  for (let i = 0; base && i < 40 && out.size < count / 2; i++) out.add(BOT_PREFIX + base.slice(0, 6) + dig(2));
  for (let i = 0; i < 60 && out.size < count; i++) { const a = dig(2), b = dig(2); out.add(BOT_PREFIX + (i % 2 ? a + a + b + b : a + b + a + b)); }
  if (want) out.delete(want);
  return [...out];
}
