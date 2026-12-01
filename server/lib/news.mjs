// Scrolling economic news: fetches the publishers' public RSS feeds (engine/news.js) at most every 10 minutes and keeps
// the merged headlines in memory. A feed that fails is skipped and reported; it never fails the request.
import { NEWS_FEEDS, parseFeed, mergeNews } from "../../engine/news.js";

export function createNews({ fetchFn = fetch, ttlMs = 10 * 60e3, now = () => Date.now() } = {}) {
  let cache = null, inflight = null;
  async function one(f) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 8000);
    try {
      const r = await fetchFn(f.url, { signal: ctl.signal, headers: { "user-agent": "Mozilla/5.0 (GQ XRayDar news reader)", accept: "application/rss+xml, application/xml, text/xml, */*" } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return { ok: true, items: parseFeed(await r.text()).slice(0, 40).map((x) => ({ ...x, source: x.publisher || f.source, topic: f.topic, feed: f.id })) };
    } catch (e) { return { ok: false, error: e.name === "AbortError" ? "timeout" : e.message, items: [] }; }
    finally { clearTimeout(t); }
  }
  async function refresh() {
    const res = await Promise.all(NEWS_FEEDS.map(one));
    const feeds = NEWS_FEEDS.map((f, i) => ({ id: f.id, source: f.source, topic: f.topic, ok: res[i].ok, count: res[i].items.length, error: res[i].error || null }));
    const items = mergeNews(res.map((r) => r.items), { limit: 150, now: now() });
    if (items.length || !cache) cache = { items, feeds, fetchedAt: new Date(now()).toISOString() };
    return cache;
  }
  return {
    async get({ topic } = {}) {
      if (!cache || now() - Date.parse(cache.fetchedAt) > ttlMs) { inflight ||= refresh().finally(() => { inflight = null; }); await (cache ? Promise.race([inflight, Promise.resolve()]) : inflight); }
      const items = topic ? cache.items.filter((x) => x.topic === topic) : cache.items;
      return { ...cache, items };
    },
  };
}
