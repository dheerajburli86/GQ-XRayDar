// News TV: for each broadcaster in engine/newsTv.js, works out its channel id (from the @handle page, once a day), the
// video that is live now (every 3 minutes, only when someone has the page open) and its recent uploads (public feed).
// Nothing is downloaded or re-streamed: the browser plays the video in YouTube's own embedded player.
import { NEWS_CHANNELS, parseChannelId, parseLiveVideo, parseVideoFeed } from "../../engine/newsTv.js";

// what a /live page carried, for the start-up log (to see why a 24/7 channel would read as not live)
const probe = (h) => { const t = String(h).replace(/\\"/g, '"'); return `len=${t.length} canon=${(t.match(/rel="canonical" href="([^"]+)"/) || [])[1] || "-"} isLiveNow=${(t.match(/"isLiveNow":(true|false)/) || [])[1] || "-"} isLive=${(t.match(/"isLive":(true|false)/) || [])[1] || "-"} consent=${/consent\.youtube|before you continue/i.test(t)} bot=${/not a bot/i.test(t)}`; };
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

export function createNewsTv({ fetchFn = fetch, now = () => Date.now(), concurrency = 4, liveTtl = 3 * 60e3, feedTtl = 15 * 60e3, idTtl = 24 * 3600e3, missTtl = 6 * 3600e3 } = {}) {
  const st = new Map(NEWS_CHANNELS.map((c) => [c.key, { ...c, channelId: null, idAt: 0, idError: null, live: null, liveAt: 0, feed: null, feedAt: 0, feedError: null }]));
  const queue = new Set(); let running = 0;

  async function get(url) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 10_000);
    try {
      const r = await fetchFn(url, { signal: ctl.signal, headers: { "user-agent": UA, "accept-language": "en-US,en;q=0.9", cookie: "CONSENT=YES+cb; SOCS=CAI" } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.text();
    } catch (e) { throw new Error(e.name === "AbortError" ? "timeout" : e.message); }
    finally { clearTimeout(t); }
  }
  async function resolve(s) {
    s.channelId = null; s.idError = null;
    for (const h of s.handles || [s.handle]) {
      for (const path of [`@${encodeURIComponent(h)}`, `c/${encodeURIComponent(h)}`, `user/${encodeURIComponent(h)}`]) {
        try { const id = parseChannelId(await get(`https://www.youtube.com/${path}`)); if (id) { s.channelId = id; s.handle = h; s.idError = null; break; } s.idError = "no channel id on the page"; }
        catch (e) { s.idError = e.message; }
      }
      if (s.channelId) break;
    }
    s.idAt = now();
  }
  async function checkLive(s) {
    try { const html = await get(`https://www.youtube.com/channel/${s.channelId}/live`); s.live = parseLiveVideo(html); s.liveProbe = probe(html); } catch (e) { s.liveProbe = e.message; }
    s.liveAt = now();
  }
  async function loadFeed(s) {
    try { s.feed = parseVideoFeed(await get(`https://www.youtube.com/feeds/videos.xml?channel_id=${s.channelId}`)); s.feedError = null; }
    catch (e) { s.feedError = e.message; }
    s.feedAt = now();
  }
  const stale = (s) => (now() - s.idAt > (s.channelId ? idTtl : s.idAt ? missTtl : 0)) || (s.channelId && now() - s.liveAt > liveTtl);
  async function work(s) {
    if (now() - s.idAt > (s.channelId ? idTtl : s.idAt ? missTtl : 0)) await resolve(s);
    if (s.channelId && now() - s.liveAt > liveTtl) await checkLive(s);
  }
  function pump() {
    while (running < concurrency && queue.size) {
      const k = queue.values().next().value; queue.delete(k); running++;
      work(st.get(k)).finally(() => { running--; pump(); });
    }
  }
  const view = (s) => ({ key: s.key, handle: s.handle, name: s.name, region: s.region, segment: s.segment, lang: s.lang, channelId: s.channelId, live: s.live, checkedAt: s.liveAt ? new Date(s.liveAt).toISOString() : null, unresolved: s.idAt > 0 && !s.channelId ? s.idError || "not found" : null });

  return {
    /** Every channel with what is known now; stale ones are refreshed in the background (the page polls). */
    probes(keys) { return keys.map((k) => `${k}: ${st.get(k)?.liveProbe || "-"}`).join(" | "); },
    list() {
      for (const s of st.values()) if (stale(s)) queue.add(s.key);
      pump();
      const channels = [...st.values()].map(view);
      return { channels, pending: queue.size + running, live: channels.filter((c) => c.live).length, resolved: channels.filter((c) => c.channelId).length };
    },
    /** A channel's live video and its newest uploads. */
    async channel(key) {
      const s = st.get(String(key || "").toLowerCase());
      if (!s) return null;
      if (!s.channelId && now() - s.idAt > (s.idAt ? missTtl : 0)) await resolve(s);
      if (s.channelId && now() - s.liveAt > liveTtl) await checkLive(s);
      if (s.channelId && now() - s.feedAt > feedTtl) await loadFeed(s);
      return { ...view(s), videos: s.feed || [], feedError: s.feedError };
    },
  };
}
