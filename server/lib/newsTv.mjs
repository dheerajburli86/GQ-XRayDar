// News TV: for each broadcaster in engine/newsTv.js, works out its channel id (from the @handle page, once a day), the
// video that is live now (every 3 minutes, only when someone has the page open) and its recent uploads (public feed).
// Nothing is downloaded or re-streamed: the browser plays the video in YouTube's own embedded player.
import { NEWS_CHANNELS, SEGMENTS, REGION_GROUPS, parseChannelId, parseLiveVideo, parseVideoFeed, matchVideos, watchUrl } from "../../engine/newsTv.js";

// what a /live page carried, for the start-up log (to see why a 24/7 channel would read as not live)
const probe = (h) => { const t = String(h).replace(/\\"/g, '"'); return `len=${t.length} canon=${(t.match(/rel="canonical" href="([^"]+)"/) || [])[1] || "-"} isLiveNow=${(t.match(/"isLiveNow":(true|false)/) || [])[1] || "-"} isLive=${(t.match(/"isLive":(true|false)/) || [])[1] || "-"} consent=${/consent\.youtube|before you continue/i.test(t)} bot=${/not a bot/i.test(t)}`; };
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

export function createNewsTv({ appUrl = "", fetchFn = fetch, now = () => Date.now(), concurrency = 2, liveTtl = 3 * 60e3, feedTtl = 15 * 60e3, idTtl = 24 * 3600e3, missTtl = 6 * 3600e3 } = {}) {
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
    try {
      const html = await get(`https://www.youtube.com/channel/${s.channelId}/live`);
      const live = parseLiveVideo(html); s.liveProbe = probe(html);
      // YouTube sometimes answers a server with its "confirm you're not a bot" page: then we do not know, so keep the last
      // answer, mark it unknown and look again in a minute (never report "not live" from that page)
      if (!live && /not a bot/i.test(html) && !/"videoDetails"/.test(html)) { s.liveBlocked = true; s.liveAt = now() - liveTtl + 60e3; return; }
      s.live = live; s.liveBlocked = false;
    } catch (e) { s.liveProbe = e.message; s.liveBlocked = true; }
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
  const view = (s) => ({ key: s.key, handle: s.handle, name: s.name, region: s.region, segment: s.segment, lang: s.lang, channelId: s.channelId, live: s.live, liveStatus: s.live ? "live" : s.liveBlocked ? "unknown" : s.liveAt ? "not live" : "unknown", checkedAt: s.liveAt ? new Date(s.liveAt).toISOString() : null, unresolved: s.idAt > 0 && !s.channelId ? s.idError || "not found" : null });

  const appLink = (key, videoId) => (appUrl ? `${appUrl}/#/newstv?${new URLSearchParams({ ch: key, ...(videoId ? { v: videoId } : {}) })}` : null);
  const inScope = (s, { region, segment, lang } = {}) => (!region || s.region.toLowerCase() === String(region).toLowerCase() || REGION_GROUPS[Object.keys(REGION_GROUPS).find((g) => g.toLowerCase() === String(region).toLowerCase())]?.includes(s.region))
    && (!segment || s.segment === String(segment).toLowerCase()) && (!lang || s.lang.toLowerCase() === String(lang).toLowerCase());
  async function freshen(list, needFeed) { // resolve / live / feed for a set of channels, 6 at a time, at most ~25 s
    const t0 = now(); let i = 0;
    const next = async () => { while (i < list.length && now() - t0 < 25_000) { const s = list[i++];
      if (!s.channelId && now() - s.idAt > (s.idAt ? missTtl : 0)) await resolve(s);
      if (s.channelId && now() - s.liveAt > liveTtl) await checkLive(s);
      if (needFeed && s.channelId && now() - s.feedAt > feedTtl) await loadFeed(s); } };
    await Promise.all(Array.from({ length: Math.min(3, list.length) }, next));
  }
  const brief = (s) => ({ key: s.key, name: s.name, region: s.region, segment: s.segment, lang: s.lang, liveStatus: s.live ? "live" : s.liveBlocked || !s.liveAt ? "unknown" : "not live", live: s.live ? { title: s.live.title, watch: watchUrl(s.live.videoId), link: appLink(s.key, s.live.videoId) } : null, link: appLink(s.key), channel: s.channelId ? `https://www.youtube.com/channel/${s.channelId}` : null });

  return {
    /** For the GQ agent and API bots: what is live now, filtered; compact, with links. */
    async overview({ region, segment, lang, liveOnly } = {}) {
      const list = [...st.values()].filter((s) => inScope(s, { region, segment, lang }));
      await freshen(list, false);
      const rows = list.filter((s) => s.channelId && (!liveOnly || s.live)).map(brief);
      return { asOf: new Date(now()).toISOString(), channels: rows.length, liveNow: rows.filter((r) => r.live).length, liveUnknown: rows.filter((r) => r.liveStatus === "unknown").length, items: rows,
        segments: SEGMENTS.map(([k, l]) => ({ key: k, label: l })), regions: Object.keys(REGION_GROUPS),
        note: "Official YouTube channels of TV broadcasters. liveStatus 'unknown' = YouTube did not let the server check just now (the channel may well be live; the dashboard player still finds its live stream). Titles and descriptions only: what was said on air is not transcribed." };
    },
    /** Search live titles and recent clips (title + description) across channels. */
    async search({ q, region, segment, lang, hours = 72, limit = 25 } = {}) {
      const list = [...st.values()].filter((s) => inScope(s, { region, segment, lang }));
      await freshen(list, true);
      const since = now() - Math.max(1, +hours || 72) * 3600e3;
      const items = [];
      for (const s of list) {
        if (s.live) items.push({ kind: "live", channel: s.name, channelKey: s.key, region: s.region, title: s.live.title || `${s.name} live`, description: null, published: null, videoId: s.live.videoId });
        for (const v of s.feed || []) if (!v.published || Date.parse(v.published) >= since) items.push({ kind: "clip", channel: s.name, channelKey: s.key, region: s.region, ...v });
      }
      const hits = matchVideos(items, q, { limit: Math.min(100, Math.max(1, +limit || 25)) }).map((v) => ({ ...v, watch: watchUrl(v.videoId), link: appLink(v.channelKey, v.videoId) }));
      return { asOf: new Date(now()).toISOString(), query: q || "", searched: { channels: list.length, videos: items.length, hours: +hours || 72 }, items: hits,
        note: "Matched on video titles and YouTube descriptions; nothing said on air is searched." };
    },
    /** Every channel with what is known now; stale ones are refreshed in the background (the page polls). */
    probes(keys) { return keys.map((k) => `${k}: ${st.get(k)?.liveProbe || "-"}`).join(" | "); },
    list() {
      for (const s of st.values()) if (stale(s)) queue.add(s.key);
      pump();
      const channels = [...st.values()].map(view);
      return { channels, pending: queue.size + running, live: channels.filter((c) => c.live).length, resolved: channels.filter((c) => c.channelId).length };
    },
    /** Recent uploads of a set of channels (feeds only: no live check), for the interview collector. */
    async clips({ regions, segment }) {
      const list = [...st.values()].filter((s) => regions.includes(s.region) && s.segment === segment); let i = 0;
      const next = async () => { while (i < list.length) { const s = list[i++]; if (!s.channelId && now() - s.idAt > (s.idAt ? missTtl : 0)) await resolve(s); if (s.channelId && now() - s.feedAt > feedTtl) await loadFeed(s); } };
      await Promise.all([next(), next()]);
      return list.flatMap((s) => (s.feed || []).map((v) => ({ ...v, channel: s.name, region: s.region })));
    },
    /** A channel's live video and its newest uploads. */
    async channel(key) {
      const s = st.get(String(key || "").toLowerCase());
      if (!s) return null;
      if (!s.channelId && now() - s.idAt > (s.idAt ? missTtl : 0)) await resolve(s);
      if (s.channelId && now() - s.liveAt > liveTtl) await checkLive(s);
      if (s.channelId && now() - s.feedAt > feedTtl) await loadFeed(s);
      return { ...view(s), link: appLink(s.key), videos: (s.feed || []).map((v) => ({ ...v, watch: watchUrl(v.videoId), link: appLink(s.key, v.videoId) })), feedError: s.feedError };
    },
  };
}
