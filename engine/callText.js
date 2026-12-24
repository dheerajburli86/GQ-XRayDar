// An investor-call transcript as turns of speech, found by fixed rules in the document's text: who spoke, the questions part, and a search inside it. Pure.
export const CALL_TEXT_VERSION = 1;
// "Rajesh Gopinathan:" / "Moderator:" / "Mr. A B Rao – CFO:" at the start of a sentence
const N = "(?:[A-Z]\\.|[A-Z][A-Za-z'’-]*)";
const SPEAKER = new RegExp(`(^|[.?!)\\]”"\\s])\\s*((?:(?:Mr|Ms|Mrs|Dr)\\.?\\s+)?${N}(?:\\s+(?:${N}|&)){0,5}(?:\\s*[–-]\\s*[A-Z][^:.?!]{2,60})?)\\s*:\\s+(?=\\S)`, "g");
const NOT_NAMES = /^(note|source|date|time|page|email|website|tel|phone|cin|subject|sub|ref|scrip code|symbol|isin|address|regd|registered office|disclaimer|participants|management|q|a|safe harbor|dear sir|www|https?)$/i;
const clean = (s) => String(s || "").replace(/\s+/g, " ").trim();
export function turnsOf(text) {
  const t = clean(text), at = [];
  for (const m of t.matchAll(SPEAKER)) { const who = clean(m[2]); if (who.length < 3 || NOT_NAMES.test(who)) continue; at.push({ who, i: m.index + m[1].length, from: m.index + m[0].length }); }
  // a name counts as a speaker when it is seen twice; a single "Total income:" is not a person
  const n = new Map(); for (const x of at) n.set(x.who, (n.get(x.who) || 0) + 1);
  // an analyst who asks once is a full name said after the moderator has opened the call
  const mod = at.findIndex((x) => /moderator|operator/i.test(x.who));
  const real = at.filter((x, i) => n.get(x.who) > 1 || /moderator|operator/i.test(x.who) || (mod >= 0 && i > mod && /^\S+\s+\S+/.test(x.who)));
  if (real.length < 4) { const out = []; for (let i = 0; i < t.length;) { let e = Math.min(t.length, i + 900); if (e < t.length) { const p = t.lastIndexOf(". ", e); if (p > i + 200) e = p + 1; } out.push({ who: "", text: t.slice(i, e).trim() }); i = e; } return out.filter((x) => x.text); }
  const out = real[0].i > 0 ? [{ who: "", text: t.slice(0, real[0].i).trim() }] : [];
  real.forEach((x, k) => { const text = t.slice(x.from, k + 1 < real.length ? real[k + 1].i : t.length).trim(); if (!text) return; const last = out.at(-1); if (last && last.who === x.who) last.text += ` ${text}`; else out.push({ who: x.who, text }); });
  return out.filter((x) => x.text);
}
/** Index of the turn where questions start (the moderator opens the floor), else -1. */
export const questionsFrom = (turns) => turns.findIndex((x, i) => i > 1 && /(question.and.answer session|open the (?:floor|line|call|lines) for (?:the )?q|first question (?:is|comes|today)|begin (?:with )?the q)/i.test(x.text));
/** Turns holding every word of the search (or the exact words in quotes). */
export function findIn(turns, q) {
  const s = clean(q).toLowerCase(); if (s.length < 2) return [];
  const words = /^".*"$/.test(s) ? [s.slice(1, -1)] : s.split(" ").filter((w) => w.length > 1);
  return turns.map((x, i) => [x, i]).filter(([x]) => { const t = x.text.toLowerCase(); return words.every((w) => t.includes(w)); }).map(([, i]) => i);
}
/** Text cut into plain and marked pieces. marks: [{quote, color, id}] */
export function pieces(text, marks = [], q = "") {
  const cuts = [], low = text.toLowerCase();
  for (const m of marks) { const i = m.quote ? text.indexOf(m.quote) : -1; if (i >= 0) cuts.push([i, i + m.quote.length, m]); }
  for (const w of clean(q).toLowerCase().replace(/"/g, "").split(" ").filter((x) => x.length > 2)) for (let i = low.indexOf(w); i >= 0; i = low.indexOf(w, i + w.length)) cuts.push([i, i + w.length, { find: true }]);
  cuts.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const out = []; let at = 0;
  for (const [a, b, m] of cuts) { if (a < at) continue; if (a > at) out.push({ t: text.slice(at, a) }); out.push({ t: text.slice(a, b), m }); at = b; }
  if (at < text.length) out.push({ t: text.slice(at) });
  return out;
}
