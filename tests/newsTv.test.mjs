import test from "node:test";
import assert from "node:assert/strict";
import { NEWS_CHANNELS, parseChannelId, parseLiveVideo, parseVideoFeed, uploadsPlaylist } from "../engine/newsTv.js";
import { createNewsTv } from "../server/lib/newsTv.mjs";

const ID = "UCmRbHAgG2k2vDUvb3xsEunQ";
const chPage = `<html><link rel="canonical" href="https://www.youtube.com/channel/${ID}"></html>`;
const livePage = `<link rel="canonical" href="https://www.youtube.com/watch?v=abcdefghijk"><meta name="title" content="Markets &amp; more LIVE">"isLiveNow":true`;
const feed = `<feed><entry><yt:videoId>AAAAAAAAAAA</yt:videoId><title>Sensex at record</title><published>2026-12-05T10:00:00+00:00</published><media:statistics views="1234"/></entry><entry><title>no id</title></entry></feed>`;

test("catalogue: unique keys, known segments", () => {
  const keys = NEWS_CHANNELS.map((c) => c.key);
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(NEWS_CHANNELS.length >= 80);
});
test("parsers", () => {
  assert.equal(parseChannelId(chPage), ID);
  assert.equal(parseChannelId(`"externalId":"${ID}"`), ID);
  assert.equal(parseChannelId("<html></html>"), null);
  assert.deepEqual(parseLiveVideo(livePage), { videoId: "abcdefghijk", title: "Markets & more LIVE" });
  assert.equal(parseLiveVideo(livePage.replace('"isLiveNow":true', '"isLiveNow":false')), null);
  assert.equal(parseLiveVideo(livePage + '"isUpcoming":true'), null);
  assert.deepEqual(parseLiveVideo('{"videoDetails":{"videoId":"ZZZZZZZZZZZ","title":"Al Jazeera English | Live","isLive":true}}'), { videoId: "ZZZZZZZZZZZ", title: "Al Jazeera English | Live" });
  assert.equal(parseLiveVideo('{"videoDetails":{"videoId":"ZZZZZZZZZZZ","isLiveContent":true}}'), null);
  assert.deepEqual(parseVideoFeed(feed), [{ videoId: "AAAAAAAAAAA", title: "Sensex at record", published: "2026-12-05T10:00:00+00:00", views: 1234, description: null }]);
  assert.equal(uploadsPlaylist(ID), "UUmRbHAgG2k2vDUvb3xsEunQ");
});
test("server: resolves, checks live, lists clips; a missing handle is reported, not guessed", async () => {
  const fetchFn = async (url) => {
    const ok = (t) => ({ ok: true, text: async () => t });
    if (url.includes("/@cnbctv18")) return ok(chPage);
    if (/\/(@|c\/|user\/)/.test(url)) return { ok: false, status: 404, text: async () => "" };
    if (url.endsWith("/live")) return ok(livePage);
    if (url.includes("feeds/videos.xml")) return ok(feed);
    throw new Error("unexpected " + url);
  };
  const tv = createNewsTv({ fetchFn });
  const c = await tv.channel("cnbctv18");
  assert.equal(c.channelId, ID); assert.equal(c.live.videoId, "abcdefghijk"); assert.equal(c.videos.length, 1);
  const n = await tv.channel("ndtv");
  assert.equal(n.channelId, null); assert.match(n.unresolved, /404/);
  assert.equal(await tv.channel("nope"), null);
  tv.list(); await new Promise((r) => setTimeout(r, 50));
  const l = tv.list();
  assert.ok(l.resolved >= 1 && l.channels.find((x) => x.key === "ndtv").unresolved);
});

import { matchVideos } from "../engine/newsTv.js";
test("matchVideos: all words first, then any; newest first", () => {
  const items = [
    { title: "Sensex falls 500 points", description: "RBI policy", published: "2026-12-05T10:00:00Z", videoId: "a" },
    { title: "RBI keeps repo rate", description: "", published: "2026-12-06T10:00:00Z", videoId: "b" },
    { title: "Cricket score", description: "", published: "2026-12-06T11:00:00Z", videoId: "c" },
  ];
  assert.deepEqual(matchVideos(items, "RBI sensex").map((x) => x.videoId), ["a"]);
  assert.deepEqual(matchVideos(items, "rbi").map((x) => x.videoId), ["b", "a"]);
  assert.deepEqual(matchVideos(items, "gold oil").map((x) => x.videoId), []);
  assert.equal(matchVideos(items, "").length, 3);
});
test("server: search and overview carry links", async () => {
  const ID = "UCmRbHAgG2k2vDUvb3xsEunQ";
  const fetchFn = async (url) => {
    const ok = (t) => ({ ok: true, text: async () => t });
    if (/\/(@|c\/|user\/)/.test(url)) return ok(`<link rel="canonical" href="https://www.youtube.com/channel/${ID}">`);
    if (url.endsWith("/live")) return ok("<html></html>");
    return ok(`<feed><entry><yt:videoId>BBBBBBBBBBB</yt:videoId><title>RBI policy decision</title><published>${new Date().toISOString()}</published><media:description>Repo rate unchanged</media:description></entry></feed>`);
  };
  const tv = createNewsTv({ fetchFn, appUrl: "https://x.app" });
  const o = await tv.overview({ region: "India", segment: "business" });
  assert.ok(o.channels > 0 && o.items.every((c) => c.region === "India" && c.segment === "business"));
  const r = await tv.search({ q: "repo rate", region: "India", segment: "business" });
  assert.ok(r.items.length > 0);
  assert.equal(r.items[0].watch, "https://www.youtube.com/watch?v=BBBBBBBBBBB");
  assert.match(r.items[0].link, /^https:\/\/x\.app\/#\/newstv\?ch=.+&v=BBBBBBBBBBB$/);
});
test("server: a YouTube bot-check page is 'unknown', never 'not live', and keeps the last answer", async () => {
  const ID = "UCmRbHAgG2k2vDUvb3xsEunQ";
  let bot = false;
  const fetchFn = async (url) => {
    const ok = (t) => ({ ok: true, text: async () => t });
    if (/\/(@|c\/|user\/)/.test(url)) return ok(`<link rel="canonical" href="https://www.youtube.com/channel/${ID}">`);
    if (url.endsWith("/live")) return ok(bot ? "Sign in to confirm you're not a bot" : '{"videoDetails":{"videoId":"LLLLLLLLLLL","title":"Live","isLive":true}}');
    return ok("<feed></feed>");
  };
  let t = 1e12;
  const tv = createNewsTv({ fetchFn, now: () => t });
  assert.equal((await tv.channel("cnbctv18")).live.videoId, "LLLLLLLLLLL");
  bot = true; t += 10 * 60e3;
  const c = await tv.channel("cnbctv18");
  assert.equal(c.live.videoId, "LLLLLLLLLLL");
  const t2 = createNewsTv({ fetchFn, now: () => 1e12 });
  const d = await t2.channel("cnbctv18");
  assert.equal(d.live, null); assert.equal(d.liveStatus, "unknown");
});
