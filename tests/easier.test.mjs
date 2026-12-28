// Plain words under every title, the short menu, and "Where to go next" (29 Dec 2026).
import test from "node:test"; import assert from "node:assert/strict";
import { NEXT, MAIN_PAGES, inMain, shortWhat, stepsOf } from "../src/lib/nextSteps.js"; import { NAV, NAV_TREE, navPage } from "../src/lib/nav.js"; import { PAGE_HELP } from "../src/lib/help/pages.js";
import { breadthReading, marketReading, stockReading, rotationReading } from "../engine/plainReading.js";
const keys = new Set(NAV.flatMap(([, l]) => l.map(([k]) => k)));
test("every next step is a real page, never the page itself, and every menu page has some", () => {
  for (const [p, l] of Object.entries(NEXT)) for (const [k, q] of l) { assert.ok(keys.has(k), `${p} -> ${k}`); assert.notEqual(navPage(k), p); assert.ok(q.length > 8 && q.length < 60, q); }
  const skip = new Set(["heatmap", "screens", "tiles", "workspace", "newstv", "admin", "data", "settings"]);
  assert.deepEqual([...new Set([...keys].map((k) => navPage(k).split("/")[0]))].filter((p) => !skip.has(p) && !NEXT[p]), []);
});
test("the short menu only names entries and options that exist", () => {
  const tree = new Map(NAV_TREE.flatMap(([, l]) => l.map(([p, , , kids]) => [p, (kids || []).map(([k]) => k)])));
  for (const [p, m] of Object.entries(MAIN_PAGES)) { assert.ok(tree.has(p), p); if (Array.isArray(m)) for (const k of m) assert.ok(tree.get(p).includes(k), k); }
  assert.ok(inMain("home")); assert.ok(!inMain("dhome")); assert.ok(inMain("portfolio", "watchlists")); assert.ok(!inMain("portfolio", "pms"));
});
test("every page explanation gives a short line and steps", () => { for (const [k, h] of Object.entries(PAGE_HELP)) { const s = shortWhat(h.what); assert.ok(s.length > 10 && s.length <= 330, `${k}: ${s.length}`); assert.ok(stepsOf(h.how).length >= 1, k); } });
test("figures in words: only what is known, no forecast, no advice", () => {
  const b = breadthReading({ pct50: 30.6, pct200: 41.5, newHigh: 6, newLow: 19, flag: false }); assert.equal(b.tone, "bad"); assert.match(b.lines[0], /^31 of every 100/); assert.match(b.lines[2], /6 stocks .* high and 19/);
  assert.deepEqual(breadthReading({}).lines, []); assert.equal(breadthReading({}).tone, null); assert.equal(breadthReading({ pct50: 70, flag: true }).tone, "mixed");
  const m = marketReading({ name: "The Indian index", d1: -0.2, m1: -8.7, m3: -14, ew1m: -7.1, pct50: 26 }); assert.match(m.lines[0], /down 8\.7% over the last month and down 14% over three months; on the latest day it was down 0\.2%/); assert.match(m.lines[1], /average stock did better/);
  const s = stockReading({ ret12M: 14.7, ret1M: null, above200: false, rsRank: 72, pctFromHigh52: -12.4, pe: -5 }, "India"); assert.equal(s.lines.length, 4); assert.match(s.lines[2], /72 of every 100 stocks in India/); assert.deepEqual(stockReading(null).lines, []);
  assert.deepEqual(rotationReading([{ name: "IT", quadrant: "Lagging" }]).lines, ["Behind and still losing ground: IT."]);
  for (const t of [...b.lines, ...m.lines, ...s.lines]) assert.ok(!/\b(buy|sell|will|should)\b/i.test(t), t);
});
