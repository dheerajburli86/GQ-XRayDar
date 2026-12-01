import test from "node:test";
import assert from "node:assert/strict";
import { parseFeed, mergeNews, decodeEntities } from "../engine/news.js";
import { createNews } from "../server/lib/news.mjs";

const RSS = `<rss><channel><item><title><![CDATA[RBI holds repo rate at 5.5% &amp; keeps stance]]></title><link>https://ex.com/a</link><pubDate>Tue, 01 Dec 2026 05:00:00 GMT</pubDate></item>
<item><title>GDP grows 7.1% - Mint</title><link>https://news.google.com/x</link><source url="https://mint">Mint</source><pubDate>Tue, 01 Dec 2026 06:00:00 GMT</pubDate></item>
<item><title>No link here</title></item></channel></rss>`;
const ATOM = `<feed><entry><title>GDP grows 7.1%</title><link href="https://mint.com/g"/><updated>2026-12-01T04:00:00Z</updated></entry></feed>`;

test("RSS and Atom items are parsed, entities decoded, items without a link dropped", () => {
  const a = parseFeed(RSS);
  assert.equal(a.length, 2);
  assert.equal(a[0].title, "RBI holds repo rate at 5.5% & keeps stance");
  assert.equal(a[1].publisher, "Mint");
  assert.equal(parseFeed(ATOM)[0].link, "https://mint.com/g");
  assert.equal(decodeEntities("&#8377;100"), "₹100");
});
test("merge is newest first and drops the same headline from another feed", () => {
  const now = Date.parse("2026-12-01T07:00:00Z");
  const m = mergeNews([parseFeed(RSS), parseFeed(ATOM)], { now });
  assert.deepEqual(m.map((x) => x.title), ["GDP grows 7.1% - Mint", "RBI holds repo rate at 5.5% & keeps stance"]);
});
test("a failing feed is reported, never fatal", async () => {
  const fetchFn = async (url) => (url.includes("livemint.com/rss/economy") ? { ok: true, text: async () => RSS } : { ok: false, status: 403 });
  const n = createNews({ fetchFn, now: () => Date.parse("2026-12-01T07:00:00Z") });
  const r = await n.get();
  assert.equal(r.items.length, 2);
  assert.ok(r.feeds.some((f) => !f.ok && f.error === "HTTP 403"));
});
