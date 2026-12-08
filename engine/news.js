// Free economic / market news from publishers' public RSS feeds. Headlines only: title, source, time and the link to the
// publisher's own page (we never copy article text). Parsing is regex-based on purpose: RSS 2.0 <item> and Atom <entry>
// are simple enough, and it keeps the server free of an XML dependency.

export const NEWS_FEEDS = [
  { id: "et-economy", source: "Economic Times", topic: "India economy", url: "https://economictimes.indiatimes.com/news/economy/rssfeeds/1373380680.cms" },
  { id: "et-markets", source: "Economic Times", topic: "India markets", url: "https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms" },
  { id: "mint-economy", source: "Mint", topic: "India economy", url: "https://www.livemint.com/rss/economy" },
  { id: "mint-markets", source: "Mint", topic: "India markets", url: "https://www.livemint.com/rss/markets" },
  { id: "bs-economy", source: "Business Standard", topic: "India economy", url: "https://www.business-standard.com/rss/economy-102.rss" },
  { id: "gn-business-in", source: "Google News", topic: "India business", url: "https://news.google.com/rss/headlines/section/topic/BUSINESS?hl=en-IN&gl=IN&ceid=IN:en" },
  { id: "gn-business-us", source: "Google News", topic: "World business", url: "https://news.google.com/rss/headlines/section/topic/BUSINESS?hl=en-US&gl=US&ceid=US:en" },
  { id: "cnbc-economy", source: "CNBC", topic: "World economy", url: "https://www.cnbc.com/id/20910258/device/rss/rss.html" },
];
export const NEWS_TOPICS = [...new Set(NEWS_FEEDS.map((f) => f.topic))];

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
export function decodeEntities(s) {
  return String(s ?? "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m);
}
const strip = (s) => decodeEntities(s).replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
const tag = (block, name) => {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"));
  return m ? m[1] : null;
};

/** [{title, link, published (ISO or null), publisher}] from an RSS or Atom document. */
export function parseFeed(xml) {
  const out = [];
  const blocks = String(xml || "").match(/<item[\s>][\s\S]*?<\/item>|<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  for (const b of blocks) {
    const title = strip(tag(b, "title"));
    let link = strip(tag(b, "link") || "");
    if (!link) { const m = b.match(/<link[^>]*href="([^"]+)"/i); link = m ? decodeEntities(m[1]) : ""; }
    if (!title || !/^https?:\/\//i.test(link)) continue;
    const when = strip(tag(b, "pubDate") || tag(b, "published") || tag(b, "updated") || tag(b, "dc:date") || "");
    const t = when ? Date.parse(when) : NaN;
    const publisher = strip(tag(b, "source") || "") || null; // Google News names the real publisher here
    out.push({ title: title.slice(0, 300), link, published: Number.isFinite(t) ? new Date(t).toISOString() : null, publisher });
  }
  return out;
}

const norm = (t) => t.toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim();
/** Newest first, one copy of a headline across feeds (Google News repeats publishers' stories). */
export function mergeNews(lists, { limit = 80, now = Date.now(), maxAgeH = 72 } = {}) {
  const seen = new Set(), out = [];
  const all = lists.flat().filter((x) => !x.published || now - Date.parse(x.published) <= maxAgeH * 3600e3);
  all.sort((a, b) => (b.published || "").localeCompare(a.published || ""));
  for (const it of all) {
    // Google News titles end in " - Publisher"; compare without it
    const k = norm(it.publisher ? it.title.replace(new RegExp(`\\s+-\\s+${it.publisher.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`), "") : it.title);
    if (!k || seen.has(k)) continue;
    seen.add(k); out.push(it);
    if (out.length >= limit) break;
  }
  return out;
}

// ---------------------------------------------------------------- hourly editions (home page news widget)
/**
 * Start of the edition hour containing t, as an ISO string. Editions follow India's clock hours (IST is UTC+5:30, so an
 * edition starts at :30 UTC): the team reads them as 09:00-10:00, not 09:30-10:30.
 */
const OFFSET = 30 * 60e3;
export const hourStart = (t) => { const ms = typeof t === "number" ? t : Date.parse(t); return new Date(Math.floor((ms - OFFSET) / 3600e3) * 3600e3 + OFFSET).toISOString(); };
const headKey = (it) => it.link || norm(it.title || "");
/**
 * One hour's edition: headlines first seen this hour come first (flagged new), then the rest newest first, so the
 * widget visibly changes each hour even when publishers are slow. prevItems = the previous edition's items.
 */
export function buildEdition(items, prevItems = [], { limit = 80 } = {}) {
  const before = new Set((prevItems || []).map(headKey));
  const fresh = [], old = [];
  for (const it of items || []) (before.has(headKey(it)) ? old : fresh).push(it);
  const pick = (it, isNew) => ({ title: it.title, link: it.link, source: it.source, topic: it.topic, published: it.published || null, ...(isNew ? { new: true } : {}) });
  const out = [...fresh.map((x) => pick(x, true)), ...old.map((x) => pick(x, false))].slice(0, limit);
  return { items: out, fresh: Math.min(fresh.length, limit) };
}
