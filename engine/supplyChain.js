// Supply-chain links of a company: who it sells to and buys from. "Confirmed" = the other company is named in a document the company itself filed with
// the exchange, and the name was found in that document's text. "Possible" = named by a web page, or only in a memorandum the company filed.
// "Unnamed" = the filing describes the other side without naming it ("a leading global carmaker"). Pure helpers.
export const SUPPLY_VERSION = "1.1";
const tidy = (s, n = 120) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const bare = (s) => tidy(s, 200).replace(/\s*\([^)]*\)\s*/g, " "); // "Hindustan Aeronautics Limited (HAL)" is Hindustan Aeronautics
const key = (s) => (bare(s).trim() || tidy(s, 200)).toUpperCase().replace(/&/g, " AND ").replace(/\b(PRIVATE|PVT|LIMITED|LTD|LLP|INC|CORP|CORPORATION|COMPANY|CO|PLC|M\/S|MESSRS|THE)\b\.?/g, " ").replace(/[^A-Z0-9]+/g, " ").trim();
export const partyKey = key;
const VAGUE = /^(a|an|one of|our|its|the|leading|major|reputed|various|existing|certain|undisclosed|confidential|domestic|international|overseas|private|public|government)\b.*\b(customers?|clients?|company|companies|entity|entities|enterprise|player|manufacturer|suppliers?|vendors?|oem|oems|firm)\b/i;
const NAME = String.raw`((?:M\/s\.? ?)?(?:[A-Z][\w&.'’()-]*|of|and|for|the|&)(?: (?:[A-Z][\w&.'’()-]*|of|and|for|&)){0,9})`;
/** Customers named in plain order-win wording ("order from Bharat Electronics Limited"). Used when no AI reader is connected. */
export function orderParties(text) {
  const out = new Map(), t = String(text || "").replace(/\s+/g, " ");
  for (const m of t.matchAll(new RegExp(String.raw`\b(?:orders?|contracts?|LOA|letter of (?:award|acceptance|intent)|work order|purchase orders?)\b[^.;]{0,120}?\b(?:from|by|awarded by|placed by)\s+${NAME}`, "g"))) {
    let n = m[1].replace(/\b(?:for|and|of|the)$/i, "").replace(/ for .*$/, "").replace(/^(?:M\/s\.? ?|the )/i, "").replace(/[.,]+$/, "").trim();
    n = n.replace(/((?:Limited|Ltd|LLP|Corporation|Inc)\b\.?).*$/, "$1");
    if (n.split(" ").length < 2 && !/^[A-Z]{3,}$/.test(n)) continue;
    if (/^(?:The Company|Company|NSE|BSE|SEBI|Regulation|National Stock)/i.test(n) || VAGUE.test(n) || !key(n)) continue;
    out.set(key(n), n);
  }
  return [...out.values()].map((other) => ({ other, side: "customer", what: "Order won" }));
}
/** Is the name really in the document? At least the first two words of it (or its only word), in order. */
export function namedIn(other, text) { const k = key(other).split(" ").filter(Boolean); if (!k.length) return false; const need = k.slice(0, Math.min(k.length, 3)).join(" "); return need.length >= 3 && ` ${key2(text)} `.includes(` ${need} `); }
const key2 = (s) => String(s || "").toUpperCase().replace(/&/g, " AND ").replace(/[^A-Z0-9]+/g, " ");
// talks, bids and hopes are not a customer yet
const NOT_YET = /\b(in touch|in talks|discuss\w*|negotiat\w*|hop(?:e|ing)|expect\w*|bidd?(?:ing|s)?|likely|pipeline|target\w*|prospect\w*|exploring|approach(?:ed|ing)|would like|plan(?:s|ning)? to)\b/i;
/** The quoted words must really be in the document (its first six words, in order). */
const quoted = (q, text) => { const w = key2(q).trim().split(" ").slice(0, 6).join(" "); return w.length < 8 || ` ${key2(text)} `.includes(` ${w} `); };
const MOU = /\b(memorand\w+|mou|letter of intent|non-binding|framework agreement|teaming agreement|collaborat\w*|partnership)\b/i;
/** A short heading for the other side ("Defence buyers"), or null. */
export const cleanGroup = (g) => { const t = tidy(g, 40).replace(/[.:;]+$/, ""); return t.length >= 3 && !/^(other|others|none|n\/a|customers?|suppliers?|unknown)$/i.test(t) ? t[0].toUpperCase() + t.slice(1) : null; };
/** The other side described but not named: kept only with words quoted from the document. */
export function cleanUnnamed(rows, { text = "", source = null, url = null, date = null } = {}) {
  const out = new Map();
  for (const r of Array.isArray(rows) ? rows : []) {
    const side = /^supp/i.test(r?.side) ? "supplier" : /^cust/i.test(r?.side) ? "customer" : null, other = tidy(r?.other, 80), quote = tidy(r?.quote, 240);
    if (!side || other.length < 5 || key2(quote).trim().length < 8 || !quoted(quote, text) || NOT_YET.test(quote)) continue;
    const k = `${side}|${key(other)}`; if (!out.has(k)) out.set(k, { side, other: other[0].toUpperCase() + other.slice(1), what: tidy(r?.what, 200) || null, quote, grp: cleanGroup(r?.group), status: "unnamed", source: tidy(source, 160), url, date });
  }
  return [...out.values()].slice(0, 4);
}
/** Links of one side under their headings: the heading with a confirmed link and the most links first, "Other" and the unnamed last. */
export function groupLinks(links) {
  const by = new Map();
  for (const l of links) { const g = l.status === "unnamed" ? "Not named in the filing" : l.grp || "Other"; if (!by.has(g)) by.set(g, []); by.get(g).push(l); }
  const w = ([g, a]) => (g === "Not named in the filing" ? 3 : g === "Other" ? 2 : a.some((l) => l.status === "confirmed") ? 0 : 1);
  return [...by].sort((a, b) => w(a) - w(b) || b[1].length - a[1].length).map(([name, items]) => ({ name, items }));
}
/** AI rows -> usable links. With `text` (a filed document) a link is Confirmed only when the name is in it; without it every link is Possible and needs its own web address. */
export function cleanLinks(rows, { self = "", text = null, source = null, url = null, date = null } = {}) {
  const me = key(self), out = new Map();
  for (const r of Array.isArray(rows) ? rows : []) {
    const other = tidy(r?.other, 100), k = key(other), side = /^supp/i.test(r?.side) ? "supplier" : /^cust/i.test(r?.side) ? "customer" : null;
    if (!side || k.length < 3 || VAGUE.test(other) || (me && (k === me || me.startsWith(`${k} `) || k.startsWith(`${me} `)))) continue;
    let l;
    if (text != null) { if (!namedIn(other, text) || (r.quote && (NOT_YET.test(r.quote) || !quoted(r.quote, text)))) continue; l = { status: r.mou === true || (r.quote && MOU.test(r.quote) && !/\b(order|supplied|supply of|awarded)\b/i.test(r.quote)) ? "possible" : "confirmed", source: tidy(source, 160), url, date }; }
    else { const u = String(r?.url || ""); if (!/^https:\/\/[^\s"'<>]+$/.test(u) || u.length > 600) continue; l = { status: "possible", source: tidy(r?.source, 160) || new URL(u).hostname, url: u, date: /^\d{4}-\d{2}-\d{2}$/.test(r?.date || "") ? r.date : null }; }
    const id = `${side}|${k}`; if (!out.has(id)) out.set(id, { side, other, what: tidy(r?.what, 200) || null, quote: tidy(r?.quote, 240) || null, grp: cleanGroup(r?.group), ...l });
  }
  return [...out.values()];
}
/** One line per other company and side: a confirmed link beats a possible one, the newest document first. */
export function mergeLinks(links) {
  // a short name used alone ("GRSE") joins the full name that carries it in brackets
  const short = new Map(); for (const l of links) for (const m of String(l.other).matchAll(/\(([A-Z][A-Za-z&]{1,9})\)/g)) short.set(m[1].toUpperCase(), key(l.other));
  const ids = new Map(); for (const l of links) if (l.otherId) ids.set(key(l.other), l.otherId);
  const by = new Map();
  for (const l of links) { const n = short.get(key(l.other)) || key(l.other), k = `${l.side}|${ids.get(n) || l.otherId || n}`; if (!by.has(k)) by.set(k, []); by.get(k).push(l); }
  const rank = (l) => (l.status === "confirmed" ? 0 : l.status === "possible" ? 1 : 2);
  return [...by.values()].map((a) => { a.sort((x, y) => rank(x) - rank(y) || String(y.date || "").localeCompare(String(x.date || ""))); return { ...a[0], grp: a.find((l) => l.grp)?.grp || null, more: a.slice(1) }; }).sort((x, y) => rank(x) - rank(y) || String(y.date || "").localeCompare(String(x.date || "")));
}
