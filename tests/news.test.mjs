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

import { buildEdition, hourStart } from "../engine/news.js";
test("hourly edition: new headlines first and flagged, previous ones after, hour start is UTC", () => {
  const prev = [{ title: "Old", link: "https://a/1" }];
  const e = buildEdition([{ title: "Old", link: "https://a/1", source: "X" }, { title: "Fresh", link: "https://a/2", source: "Y" }], prev);
  assert.deepEqual(e.items.map((x) => x.title), ["Fresh", "Old"]);
  assert.equal(e.items[0].new, true); assert.equal(e.items[1].new, undefined); assert.equal(e.fresh, 1);
  assert.equal(hourStart("2026-12-09T02:34:12.5Z"), "2026-12-09T02:30:00.000Z");
  assert.equal(hourStart("2026-12-09T02:14:00Z"), "2026-12-09T01:30:00.000Z");
});
test("edition store: one row per hour, earlier hours stay readable", async () => {
  const rows = new Map();
  const pool = { async query(sql, a) {
    if (/^select hour, items, fresh, sources from tas_news_edition where hour = \$1/.test(sql)) return { rows: rows.has(a[0]) ? [rows.get(a[0])] : [] };
    if (/where hour < \$1 order by hour desc limit 1/.test(sql)) { const k = [...rows.keys()].filter((h) => h < a[0]).sort().at(-1); return { rows: k ? [rows.get(k)] : [] }; }
    if (/^insert into tas_news_edition/.test(sql)) { const r = { hour: a[0], items: JSON.parse(a[1]), fresh: a[2], sources: a[3] }; rows.set(a[0], r); return { rows: [r] }; }
    if (/where hour <= \$1 order by hour desc limit 1/.test(sql)) { const k = [...rows.keys()].filter((h) => h <= a[0]).sort().at(-1); return { rows: k ? [rows.get(k)] : [] }; }
    throw new Error(sql);
  } };
  let t = Date.parse("2026-12-01T07:10:00Z"); let n = 0;
  const fetchFn = async () => ({ ok: true, text: async () => `<rss><channel><item><title>H${n}</title><link>https://ex.com/${n}</link><pubDate>${new Date(t).toUTCString()}</pubDate></item></channel></rss>` });
  const news = createNews({ fetchFn, now: () => t, pool, ttlMs: 0 });
  const a = await news.ensureEdition();
  assert.equal(a.hour, "2026-12-01T06:30:00.000Z");
  assert.equal((await news.ensureEdition()).items.length, a.items.length); // same hour: no second row
  n = 1; t = Date.parse("2026-12-01T07:35:00Z");
  const b = await news.edition();
  assert.equal(b.hour, "2026-12-01T07:30:00.000Z"); assert.equal(b.items[0].new, true);
  const old = await news.edition({ at: "2026-12-01T07:10:00Z" });
  assert.equal(old.hour, "2026-12-01T06:30:00.000Z");
});
