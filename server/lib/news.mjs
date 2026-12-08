// Scrolling economic news: fetches the publishers' public RSS feeds (engine/news.js) at most every 10 minutes and keeps
// the merged headlines in memory. A feed that fails is skipped and reported; it never fails the request.
// Hourly editions: once per clock hour the current headlines are frozen into tas_news_edition, which is what the home
// widget shows, and every earlier hour stays readable.
import { NEWS_FEEDS, parseFeed, mergeNews, buildEdition, hourStart } from "../../engine/news.js";

export function createNews({ fetchFn = fetch, ttlMs = 10 * 60e3, now = () => Date.now(), pool = null, log = () => {} } = {}) {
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
  async function current() {
    if (!cache || now() - Date.parse(cache.fetchedAt) > ttlMs) { inflight ||= refresh().finally(() => { inflight = null; }); await (cache ? Promise.race([inflight, Promise.resolve()]) : inflight); }
    return cache;
  }
  const shape = (r) => r && ({ hour: new Date(r.hour).toISOString(), items: r.items, fresh: r.fresh, sources: r.sources });
  /**
   * First run only (empty archive): rebuild the past 72 hours from the headlines' own publish times, so the history
   * starts with something. Each past hour holds what had been published by its end; headlines published in that hour
   * are its new ones. Headlines with no publish time are left out of these reconstructed hours.
   */
  async function backfill(c, hour) {
    const dated = c.items.filter((x) => x.published && Number.isFinite(Date.parse(x.published)));
    if (!dated.length) return;
    const first = Date.parse(hourStart(Math.min(...dated.map((x) => Date.parse(x.published)))));
    let prevItems = [];
    for (let h = Math.max(first, Date.parse(hour) - 72 * 3600e3); h < Date.parse(hour); h += 3600e3) {
      const upTo = dated.filter((x) => Date.parse(x.published) < h + 3600e3).sort((a, b) => b.published.localeCompare(a.published));
      if (!upTo.length) continue;
      const ed = buildEdition(upTo, prevItems);
      prevItems = ed.items;
      await pool.query(`insert into tas_news_edition (hour, items, fresh, sources) values ($1, $2, $3, $4) on conflict (hour) do nothing`,
        [new Date(h).toISOString(), JSON.stringify(ed.items), ed.fresh, ["reconstructed from publish times"]]);
    }
    log(`[news] archive started: past hours rebuilt from publish times`);
  }
  /** Freeze this hour's edition if it does not exist yet. Safe to call often; two callers cannot write two rows. */
  async function ensureEdition() {
    if (!pool) return null;
    const hour = hourStart(now());
    const { rows: have } = await pool.query(`select hour, items, fresh, sources from tas_news_edition where hour = $1`, [hour]);
    if (have[0]) return shape(have[0]);
    const c = await (inflight || refresh());
    if (!c?.items?.length) return null;
    const { rows: prev } = await pool.query(`select items from tas_news_edition where hour < $1 order by hour desc limit 1`, [hour]);
    if (!prev.length) await backfill(c, hour);
    const ed = buildEdition(c.items, prev[0]?.items || []);
    const sources = [...new Set(c.feeds.filter((f) => f.ok).map((f) => f.source))];
    const { rows } = await pool.query(`insert into tas_news_edition (hour, items, fresh, sources) values ($1, $2, $3, $4)
      on conflict (hour) do update set hour = excluded.hour returning hour, items, fresh, sources`, [hour, JSON.stringify(ed.items), ed.fresh, sources]);
    log(`[news] edition ${hour}: ${ed.items.length} headlines, ${ed.fresh} new`);
    return shape(rows[0]);
  }
  return {
    async get({ topic } = {}) {
      const c = await current();
      const items = topic ? c.items.filter((x) => x.topic === topic) : c.items;
      return { ...c, items };
    },
    ensureEdition,
    /** The edition for the hour containing `at` (default: now; made on the spot if the job has not run yet). */
    async edition({ at } = {}) {
      if (!pool) { const c = await current(); return { hour: hourStart(now()), items: c.items.slice(0, 80), fresh: 0, sources: [], live: true }; }
      const t = at ? Date.parse(at) : now();
      if (!Number.isFinite(t)) throw new Error("bad time");
      if (hourStart(t) === hourStart(now())) { const e = await ensureEdition(); if (e) return e; }
      const { rows } = await pool.query(`select hour, items, fresh, sources from tas_news_edition where hour <= $1 order by hour desc limit 1`, [hourStart(t)]);
      return shape(rows[0]) || { hour: hourStart(t), items: [], fresh: 0, sources: [] };
    },
    /** Hours with an edition between two instants (both ISO), newest first, with counts only. */
    async editions({ from, to } = {}) {
      if (!pool) return { hours: [], first: null };
      const { rows } = await pool.query(`select hour, jsonb_array_length(items) n, fresh from tas_news_edition where hour >= $1 and hour < $2 order by hour desc`, [from, to]);
      const { rows: f } = await pool.query(`select min(hour) first from tas_news_edition`);
      return { hours: rows.map((r) => ({ hour: new Date(r.hour).toISOString(), count: r.n, fresh: r.fresh })), first: f[0]?.first ? new Date(f[0].first).toISOString() : null };
    },
  };
}
