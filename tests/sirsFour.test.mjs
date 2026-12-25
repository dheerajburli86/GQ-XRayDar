// The four items Sir sent on 25 Dec 2026: one-picture breadth, supply chain groups, more MCP tools, interview board.
import { test } from "node:test";
import assert from "node:assert/strict";
import { moodFromBreadth, moodFromCloses, moodOf } from "../engine/moodTrend.js";
import { scoreIndustries, strengthStrips, stepOf } from "../engine/marketPicture.js";
import { cleanLinks, cleanUnnamed, groupLinks, mergeLinks } from "../engine/supplyChain.js";
import { lookNow } from "../engine/interviews.js";
import { createMcpTools } from "../server/lib/mcpTools.mjs";
import { createMarketMood } from "../server/lib/marketMood.mjs";

const days = (n) => { const out = []; let t = Date.parse("2023-06-01"); while (out.length < n) { const d = new Date(t), w = d.getUTCDay(); if (w && w < 6) out.push(d.toISOString().slice(0, 10)); t += 86400e3; } return out; };
test("mood is the average of two shares, and rises only with rising stocks", () => {
  assert.equal(moodOf(40, 20), 30); assert.equal(moodOf(null, 20), null);
  const T = days(700), up = { time: T, close: T.map((_, i) => 100 * 1.002 ** i) }, dn = { time: T, close: T.map((_, i) => 100 * 0.998 ** i) };
  const s = moodFromCloses([up, up, up, dn]), e = s.at(-1);
  assert.equal(e.above, 75); assert.equal(e.yellow, 75); assert.equal(e.mood, 75); assert.deepEqual([e.nAbove, e.nBelow], [3, 1]); assert.equal(e.d, T.at(-1));
  assert.ok(s.length > 120 && s.length < 140, "about six months of sessions");
  const cut = moodFromCloses([up, up, up, dn].map((b) => ({ time: b.time.slice(0, -20), close: b.close.slice(0, -20) }))).at(-1);
  assert.deepEqual(cut, s.find((x) => x.d === cut.d), "later prices do not change an earlier day");
  assert.equal(moodFromCloses([{ time: T.slice(0, 100), close: up.close.slice(0, 100) }]), null, "too short a history");
  const b = moodFromBreadth({ dates: ["2026-12-18", "2026-12-19", "2026-12-21"], pct200: [40, 40, 50], pctBullMma: [20, 20, 30] });
  assert.deepEqual(b.map((x) => [x.d, x.mood]), [["2026-12-18", 30], ["2026-12-21", 40]], "weekends left out");
});
test("industry score: half strength, half EPS growth, weakest first", () => {
  const l = scoreIndustries([{ name: "A", n: 10, rs: 80, rising: 60, eps: 30 }, { name: "B", n: 5, rs: 20, rising: 0, eps: -10 }, { name: "C", n: 5, rs: 50, rising: 50, eps: null }, { name: "D", n: 1, rs: null, rising: null, eps: 5 }]);
  assert.deepEqual(l.map((x) => [x.name, x.score]), [["B", 5], ["C", 50], ["A", 85]]); assert.equal(l[1].noEps, true);
  const st = strengthStrips(l); assert.deepEqual(st.map((s) => s.items[0].name), ["B", "C", "A"]); assert.equal(st.reduce((a, s) => a + s.share, 0), 1); assert.equal(stepOf(100), 5);
});
test("supply links: headings, memoranda are only Possible, unnamed ones need quoted words", () => {
  const text = "The Company received an order from Bharat Electronics Limited. It signed a memorandum of understanding with Elbit Systems for guns. We sell to a leading global carmaker under a long contract.";
  const l = cleanLinks([{ side: "customer", other: "Bharat Electronics Limited", group: "defence buyers", quote: "received an order from Bharat Electronics Limited" }, { side: "supplier", other: "Elbit Systems", group: "Technology partners", quote: "signed a memorandum of understanding with Elbit Systems", mou: true }], { self: "X", text, source: "f", url: "u" });
  assert.deepEqual(l.map((x) => [x.status, x.grp]), [["confirmed", "Defence buyers"], ["possible", "Technology partners"]]);
  const u = cleanUnnamed([{ side: "customer", other: "a leading global carmaker", quote: "We sell to a leading global carmaker" }, { side: "customer", other: "a big bank", quote: "words that are not there at all" }], { text, source: "f", url: "u" });
  assert.equal(u.length, 1); assert.equal(u[0].status, "unnamed");
  const g = groupLinks([...u, ...l.filter((x) => x.side === "customer"), { side: "customer", other: "Z", status: "possible" }]);
  assert.deepEqual(g.map((x) => x.name), ["Defence buyers", "Other", "Not named in the filing"]);
  assert.equal(mergeLinks([{ side: "customer", other: "Foo Ltd", status: "possible", grp: "Exports" }, { side: "customer", other: "Foo", status: "confirmed" }])[0].grp, "Exports");
});
test("look right away: negative tone, a fall in tone, or words against the numbers", () => {
  const I = (id, at, tone) => ({ id: id + at, instrumentId: id, symbol: id, at, tone });
  const r = lookNow([I("A", "2026-12-20", "Negative"), I("B", "2026-12-20", "Mixed"), I("B", "2026-09-20", "Positive"), I("C", "2026-12-20", "Positive"), I("D", "2026-12-20", "Positive"), I("E", "2026-12-20", null)], (x) => (x.symbol === "C" ? { epsGrowth: -5, aboveAvg: false } : { epsGrowth: 5, aboveAvg: true }));
  assert.deepEqual(r.map((x) => x.item.symbol).sort(), ["A", "B", "C"]);
});
test("the new connector tools answer from the app's own figures", async () => {
  const sec = (i, g) => ({ id: `i${i}`, symbol: `S${i}`, name: `Co ${i}`, country: "India", assetClass: "Stock", sector: "X", industryGroup: g, capUsd: 1e9 });
  const rows = [...Array(8)].map((_, i) => ({ id: `i${i}`, sec: sec(i, i < 4 ? "Steel" : "Pharma"), flat: { rsRank: i < 4 ? 10 : 90, rscRising_country_W: i >= 4, epsGrowthYoY: i < 4 ? -5 : 20, above200: i >= 4, chartPatternD: i === 5 ? "Double bottom (confirmed)" : null, chartPatternBreakUpD: i === 5 } }));
  const data = { async get() { return { info: { asOf: "2026-12-24" }, rows, rowById: new Map(rows.map((r) => [r.id, r])) }; }, async resolve() { return [rows[0].sec]; }, api: {} };
  const pool = { async query() { return { rows: [{ data: { dates: ["2026-12-24"], pct200: [40], pctBullMma: [20] } }] }; } };
  const T = createMcpTools({ pool, data, analysis: { peers: async () => ({ rows: [] }) }, userdata: { getDoc: async () => [{ id: 1, name: "My screen" }] }, moodSvc: createMarketMood({ pool }), interviews: { list: async () => ({ items: [], note: "" }) }, supply: { get: async () => ({ name: "Co 0", symbol: "S0", links: [], run: null }) } });
  const call = (n, a) => T.find((t) => t.name === n).run(a, { user: { id: "u" } });
  assert.equal((await call("get_market_mood", { market: "india" })).mood, 30);
  assert.deepEqual((await call("get_industry_strength", {})).rows.map((r) => r.industry), ["Pharma", "Steel"]);
  assert.deepEqual((await call("scan_chart_patterns", { pattern: "double", state: "broke up" })).rows.map((r) => r.symbol), ["S5"]);
  assert.equal((await call("get_my_saved_items", { kind: "screens" })).count, 1); assert.match((await call("get_supply_chain", { stock: "S0" })).note, /No map/);
  for (const t of T) assert.ok(t.name && t.description && t.input.type === "object", t.name);
  assert.ok(T.length >= 30, `${T.length} tools`);
});
