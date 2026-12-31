// Tagging people in a group ("@Alok Sir please check"; owner, 31 Dec 2026). The message stays plain text; who is meant is kept beside it as
// [{id, name}], with the name as it was written, so it is still right after somebody changes their name. Used by the server and by the page: no Node here.
export const ALL = { id: "all", name: "everyone" };
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** The text in pieces: strings, and {tag, text} where one of these people is tagged. The longest name wins ("Alok Sharma" before "Alok"); an email address is not a tag. */
export function splitTags(text, people) {
  const s = String(text || ""), names = [...new Set((people || []).map((p) => String(p.name || "").trim()).filter(Boolean))].sort((a, b) => b.length - a.length);
  if (!names.length || !s.includes("@")) return s ? [s] : [];
  const re = new RegExp(`(^|[^\\p{L}\\p{N}_@.])@(${names.map(esc).join("|")})(?![\\p{L}\\p{N}_])`, "giu"), out = []; let last = 0, m;
  while ((m = re.exec(s))) {
    const at = m.index + m[1].length, low = m[2].toLowerCase();
    if (at > last) out.push(s.slice(last, at));
    out.push({ tag: people.filter((p) => String(p.name || "").trim().toLowerCase() === low), text: m[2] }); last = re.lastIndex;
  }
  if (last < s.length) out.push(s.slice(last));
  return out;
}
/** Who is tagged: [{id, name}]. picked = the ids chosen from the list, which settle it when two people have the same name (else both are meant). */
export function findTags(text, people, picked = []) {
  const got = new Map();
  for (const x of splitTags(text, [...(people || []), ALL])) if (x.tag) { const sure = x.tag.filter((p) => picked.includes(p.id)); for (const p of sure.length ? sure : x.tag) got.set(p.id, { id: p.id, name: x.text }); }
  return [...got.values()].slice(0, 50);
}
export const tagsMe = (m, me) => (m?.mentions || []).some((x) => x.id === me || x.id === ALL.id);
/** What is being typed after an "@" just before the cursor, or null: {from, q}. A name may hold spaces, so up to two are allowed. */
export function typingTag(text, caret) {
  const m = /(^|[\s(])@([^\s@]{0,30}(?: [^\s@]{0,30}){0,2})$/u.exec(String(text || "").slice(0, caret)); return m ? { from: m.index + m[1].length, q: m[2].toLowerCase() } : null;
}
