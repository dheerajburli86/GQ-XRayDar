// In-house vs outside members and the Dec 9 2026 menu changes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveAudience, isRestricted, INHOUSE_ONLY, restrictedLinkCss } from "../src/lib/audience.js";
import { NAV_TREE, NO_HEADING } from "../src/lib/nav.js";
import { HEATMAP_CATS } from "../src/lib/heatmapCats.js";

test("outside members do not see in-house pages; in-house members and the local demo see everything", () => {
  resolveAudience({ serverOn: true, me: { audience: "outside" } });
  for (const k of ["indexsets", "imbeti", "pms", "paper", "ww", "etfperf", "indices", "glocom", "gport", "rsgloloc", "breadthan", "scores", "early", "rs", "screens/RSIMMA", "screens/RSCMMA", "screens/RSIACC", "screens/RSCACC", "glocom?m=G"]) assert.equal(isRestricted(k), true, k);
  for (const k of ["home", "market", "analysis", "scanners", "screener", "funnel", "heatmap", "portfolio", "watchlists", "chart", "idx"]) assert.equal(isRestricted(k), false, k);
  resolveAudience({ serverOn: true, me: { audience: "inhouse" } });
  assert.equal(isRestricted("glocom"), false);
  resolveAudience({ serverOn: false });
  assert.equal(isRestricted("pms"), false);
  resolveAudience({ serverOn: true, me: null, session: null }); // signed out with a server: public view
  assert.equal(isRestricted("pms"), true);
  assert.match(restrictedLinkCss(), /a\[href="#\/glocom"\]/);
  assert.ok(INHOUSE_ONLY.has("indexsets"));
});

test("menu names and order from the Dec 9 2026 meeting", () => {
  const flat = new Map(NAV_TREE.flatMap(([, it]) => it.flatMap(([k, , l, kids]) => [[k, l], ...(kids || []).map(([c, , l2]) => [`${k}>${c}`, l2])])));
  assert.equal(flat.get("scanners"), "Screener");
  assert.equal(flat.get("scanners>screener"), "Create Your Own Screener");
  assert.equal(flat.get("funnel"), "Global Sky Eye");
  assert.equal(flat.get("portfolio>portfolio"), "Your Portfolio Manager");
  assert.equal(flat.get("market>market?m=C:India"), "Indian Central Command");
  assert.equal(flat.get("analysis>sectors"), "Sectoral (Coming Soon)");
  assert.ok(NO_HEADING.has("Start") && NO_HEADING.has("Main"));
  const main = NAV_TREE.find(([g]) => g === "Main")[1].map(([k]) => k);
  assert.deepEqual(main, ["analysis", "dhome", "scanners", "funnel", "macro", "mktmacro", "heatmap", "portfolio"]);
});

test("Heatmaps: no Sector or Watchlist Heatmap, Cross Asset Comparison right after Global", () => {
  const keys = HEATMAP_CATS.map((c) => c.key);
  assert.ok(!keys.includes("sector") && !keys.includes("watchlist"));
  assert.equal(keys.indexOf("xasset"), keys.indexOf("global") + 1);
  assert.deepEqual(keys.slice(0, 3), ["india", "us", "global"]);
});

test("an older server without audience: outside by the listed emails only", async () => {
  const { fallbackAudience } = await import("../src/lib/audience.js");
  assert.equal(fallbackAudience("alok.4677@gmail.com"), "outside");
  assert.equal(fallbackAudience("Dheeraj.Burli86@gmail.com"), "outside");
  assert.equal(fallbackAudience("dheeraj.burli@gquants.com"), "inhouse");
});

test("GLOCOM / LOCOM fields, columns and categories are hidden from outside members only", async () => {
  const { isGlocomRestricted, glocomHidden } = await import("../src/lib/audience.js");
  const { FIELDS } = await import("../engine/fields.js");
  resolveAudience({ serverOn: true, me: { audience: "outside" } });
  assert.equal(glocomHidden(), true);
  for (const k of ["glocom", "glocomCode", "locom", "industryGlocom", "sectorGlocomCode", "industryRankJump1W", "band"]) assert.equal(isGlocomRestricted(k), true, k);
  for (const k of ["ret1W", "rsiD", "score", "capUsd", "sector"]) assert.equal(isGlocomRestricted(k), false, k);
  assert.ok(FIELDS.filter((f) => f.group === "GLOCOM").every((f) => isGlocomRestricted(f)));
  resolveAudience({ serverOn: true, me: { audience: "inhouse" } });
  assert.equal(isGlocomRestricted("glocom"), false);
});

test("API answers for outside members carry no GLOCOM / LOCOM (server filter)", async () => {
  const { stripGlocom, stripGlocomText } = await import("../engine/audienceFilter.js");
  const out = stripGlocom({ ok: true, rows: [{ symbol: "INFY", glocom: "US 80 80", glocomCode: 1, locom: "LTS 80", industryRankJump1W: 2, rsiD: 55 }], groups: { sectorGlocom: [1] }, text: "Bullish weekly trend. GLOCOM is UW 30 30. Volume is rising." });
  assert.deepEqual(out, { ok: true, rows: [{ symbol: "INFY", rsiD: 55 }], groups: {}, text: "Bullish weekly trend. Volume is rising." });
  assert.equal(stripGlocomText("No band words here."), "No band words here.");
});
