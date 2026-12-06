import test from "node:test";
import assert from "node:assert/strict";
import { turnoverUsd, secRankCmp, rankedByTurnover } from "../engine/turnover.js";
import { searchInstruments, INDIA_PROXY_LABEL } from "../src/lib/instruments.js";
import { countryFamily } from "../engine/geography.js";

test("turnover is the median of close x volume x fx over the last sessions, null when too thin", () => {
  const close = Array(80).fill(10), vol = Array(80).fill(100);
  vol[79] = 1e9; // one spike must not move a median
  assert.equal(turnoverUsd(close, vol, Array(80).fill(0.5)), 500);
  assert.equal(turnoverUsd(close.slice(0, 10), vol.slice(0, 10), null), null);
  assert.equal(turnoverUsd(close, null, null), null);
});

test("ranking: capped stocks by cap first, uncapped by turnover; a pure uncapped list says so", () => {
  const a = { capUsdNow: 5e9 }, b = { capUsdNow: 1e9 }, c = { turnoverUsd: 3e6 }, d = { turnoverUsd: 9e6 };
  assert.deepEqual([c, b, d, a].sort(secRankCmp), [a, b, d, c]);
  assert.equal(rankedByTurnover([c, d]), true);
  assert.equal(rankedByTurnover([a, d]), false);
});

test("India benchmark family is cap-weighted again (2026-11-28); Nifty 500 proxy is searchable and labelled", () => {
  assert.equal(countryFamily("India"), "CW");
  assert.equal(countryFamily("Japan"), "CW");
  const d = { secs: [{ id: "n5", symbol: "NIFTY 500", name: "Nifty 500", country: "India", assetClass: "Index" }], indices: [] };
  const hit = searchInstruments(d, [], "india nifty", "Indices").find((x) => x.label === INDIA_PROXY_LABEL);
  assert.ok(hit && hit.kind === "sec" && hit.id === "n5");
  assert.ok(/GQ indices/.test(hit.sub));
});

test("indices split into published, GQ house and derived (owner 2026-12-03)", async () => {
  const { searchInstruments: search, extraKind } = await import("../src/lib/instruments.js");
  const d = { secs: [{ id: "a", symbol: "NIFTY AUTO", name: "Nifty Auto", assetClass: "Index", country: "India" }, { id: "h:CW|USD|G", symbol: "GQ G", name: "Global CW", assetClass: "Index", universe: "house_indices" }],
    indices: [{ key: "CW|USD|R:Europe", name: "Europe CW (USD)", level: "4" }] };
  const extras = [{ symbol: "^BVSP", label: "Bovespa", category: "Index" }, { symbol: "USD:GL:^BVSP", label: "Bovespa (USD)", category: "Index" }, { symbol: "GQSET:GQAPEC", label: "GQAPEC", category: "Index" }];
  assert.equal(extraKind(extras[1]), "derived"); assert.equal(extraKind(extras[2]), "gq"); assert.equal(extraKind(extras[0]), "published");
  const lab = (cat) => search(d, extras, "", cat).map((x) => x.label);
  assert.ok(lab("Indices").some((l) => l.includes("NIFTY AUTO")) && lab("Indices").includes("Bovespa") && !lab("Indices").includes("GQAPEC"));
  assert.ok(lab("GQ indices").includes("GQAPEC") && lab("GQ indices").includes("Europe CW (USD)") && lab("GQ indices").some((l) => l.includes("Global CW")));
  assert.deepEqual(lab("Derived indices"), ["Bovespa (USD)"]);
});

import { capOf } from "../engine/turnover.js";
test("capOf falls back to the stored cap when the current estimate is missing", () => {
  assert.equal(capOf({ capUsdNow: 5, capUsd: 9 }), 5);
  assert.equal(capOf({ capUsdNow: null, capUsd: 9 }), 9);
  assert.equal(capOf({}), 0);
  assert.equal(capOf(null), 0);
});
