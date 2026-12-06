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
  assert.deepEqual(parseVideoFeed(feed), [{ videoId: "AAAAAAAAAAA", title: "Sensex at record", published: "2026-12-05T10:00:00+00:00", views: 1234 }]);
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
