import test from "node:test";
import assert from "node:assert/strict";
import { basketPlan, basketDrift } from "../engine/basket.js";
import { dcf, dcfRange, placeInRange } from "../engine/dcf.js";
import { searchPages, termsOf } from "../engine/pageSearch.js";
import { joinPages, pageOf, createFilingText } from "../server/lib/filingText.mjs";
import { reportRows, createReportReader } from "../server/lib/reportReader.mjs";
import { figureBasis } from "../src/lib/figureBasis.js";

test("a basket buys whole shares, never more than the money, close to the weights", () => {
  const p = basketPlan([{ id: "a", weight: 50, price: 333 }, { id: "b", weight: 50, price: 70 }, { id: "c", weight: 10, price: null }], 10_000);
  assert.equal(p.left.length, 1); assert.ok(p.spent <= 10_000 && p.cash >= 0 && p.cash < 333); assert.ok(Math.abs(p.spent + p.cash - 10_000) < 1e-6);
  assert.ok(p.rows.every((r) => Number.isInteger(r.shares) && Math.abs(r.actual - 0.5) < 0.04));
  assert.deepEqual(basketPlan([{ id: "a", weight: 1, price: 10 }], 0).rows, []);
});
test("drift compares what is held with the basket's own weights", () => {
  const m = [{ id: "a", weight: 1, price: 100 }, { id: "b", weight: 1, price: 100 }], r = basketDrift(m, new Map([["a", 8], ["b", 2]]));
  assert.equal(r.now, 1000); assert.deepEqual(r.rows.map((x) => x.change), [-3, 3]);
});
test("three values from the reader's own numbers stay in order and the middle one is the plain DCF", () => {
  const i = { fcf: 100, g1: 0.1, g2: 0.06, terminal: 0.04, discount: 0.12, netDebt: 50, shares: 10 }, r = dcfRange(i);
  assert.equal(r.cases.mid.perShare, dcf(i).perShare); assert.ok(r.cases.low.perShare < r.cases.mid.perShare && r.cases.mid.perShare < r.cases.high.perShare);
  assert.equal(placeInRange(r.cases.low.perShare - 1, r), "below all three values"); assert.equal(placeInRange(1e9, r), "above all three values");
  const bad = dcfRange({ ...i, discount: 0.045 }); assert.ok(bad.cases.high.error); assert.equal(placeInRange(10, bad), null);
});
test("words in a report come back with their page, and quoted words stay together", () => {
  assert.deepEqual(termsOf('capital "order book"'), ["order book", "capital"]);
  const pages = ["Nothing here", "The ORDER   book stood at 500 crore. Capital work goes on.", "order placed, book closed, capital"];
  const h = searchPages(pages, 'capital "order book"'); assert.deepEqual(h.map((x) => x.page), [2]); assert.equal(h[0].snippets[0].hit, "ORDER book");
  assert.deepEqual(searchPages(pages, "zzz"), []); assert.deepEqual(searchPages(["a.b (c)"], '"(c)"').map((x) => x.page), [1]);
});
test("a hit inside a filing is traced to its page", async () => {
  const txt = joinPages(["first page words", "the solar module plant in Gujarat"]); assert.equal(pageOf(txt, txt.indexOf("solar")), 2); assert.equal(pageOf(txt, txt.indexOf("first")), 1);
  const pool = { query: async (sql) => ({ rows: /count\(\*\)::int from tas_filing\)/.test(sql) ? [{ filings: 5, read: 1, since: "2026-08-25" }] : [{ id: "1", at: "2026-12-01 10:00", symbol: "X", inside: true, txt, snippet: "the [[solar]] [[module]] plant in Gujarat" }, { id: "2", at: "2026-11-01", inside: false, txt: null, snippet: null, text: "solar order" }] }) };
  const r = await createFilingText({ pool }).search({ q: "solar module" }); assert.equal(r.rows[0].page, 2); assert.equal(r.rows[1].inside, false); assert.ok(!("txt" in r.rows[0]));
  await assert.rejects(createFilingText({ pool }).search({ q: "a" }), /two letters/);
});
test("a document that cannot be read is written down as such and does not stop the others", async () => {
  const wrote = []; const pool = { query: async (sql, a) => { if (/^insert/.test(sql)) { wrote.push(a); return { rows: [] }; } return { rows: [{ id: 1, url: "u1" }, { id: 2, url: "u2" }] }; } };
  await createFilingText({ pool, bytes: async (u) => { if (u === "u1") throw new Error("HTTP 404"); return Buffer.from(""); }, pages: async () => ["x".repeat(300)] }).tick();
  assert.equal(wrote.length, 2); assert.equal(wrote[0][4], null); assert.equal(wrote[0][5], "HTTP 404"); assert.ok(wrote[1][4].length > 300);
});
test("annual reports: only the exchange's own PDFs are listed or opened", async () => {
  const f = (fileName) => ({ fromYr: "2025", toYr: "2026", submission_type: "Revision", broadcast_dttm: "15-MAY-2026 23:48:30", fileName, attFileSize: "16.62 MB" });
  const rows = reportRows({ data: [f("https://nsearchives.nseindia.in/annual_reports/a.pdf"), f("https://evil.example/a.pdf"), f("https://nsearchives.nseindia.com/a.doc")] });
  assert.deepEqual(rows, [{ year: "2025-26", url: "https://nsearchives.nseindia.in/annual_reports/a.pdf", size: "16.62 MB", filed: "2026-05-15", revised: true }]);
  const rr = createReportReader({ pool: {}, bytes: async () => Buffer.from("%PDF"), pages: async () => ["hello"] });
  await assert.rejects(rr.open("https://evil.example/a.pdf"), /filed with NSE/); assert.equal((await rr.open(rows[0].url)).pages.length, 1); await assert.rejects(rr.upload(Buffer.from("hello")), /not a PDF/);
});
test("the basis line says only what is stored", () => {
  assert.match(figureBasis("roe", { fundAsOf: "2026-09-30" }), /2026-09-30/); assert.equal(figureBasis("roe", {}), null); assert.equal(figureBasis("ret1D", { fundAsOf: "2026-09-30" }), null);
});

import { companyKey, crossListed } from "../engine/crossListing.js";
import { IndexBuilder } from "../engine/indexEngine.js";
import { computeWeightWatcher } from "../engine/weightWatcher.js";
import { METHODOLOGY } from "../engine/methodology.js";
test("a company listed at home and in the US is paired by name and value, never by name alone", () => {
  assert.equal(companyKey("Sanofi American Depositary Shares (Each representing one-half)"), companyKey("Sanofi SA")); assert.equal(companyKey("Genmab A/S ADS"), companyKey("Genmab A/S")); assert.equal(companyKey("Taiwan Semiconductor Manufacturing Company Ltd."), companyKey("Taiwan Semiconductor Manufacturing Co., Ltd."));
  const S = (id, name, country, capUsd, x = {}) => ({ id, name, country, capUsd, ...x });
  const m = crossListed([S("tsm", "Taiwan Semiconductor Manufacturing Company Ltd.", "United States", 1800, { homeCountry: "TW" }), S("2330", "Taiwan Semiconductor Manufacturing Co., Ltd.", "Taiwan", 1667),
    S("eqtc", "EQT CORP", "United States", 30, { homeCountry: "US" }), S("eqta", "EQT AB", "Sweden", 36), S("btsA", "BTS Group AB", "Sweden", 1), S("btsT", "BTS Group Holdings", "Thailand", 1),
    S("rba", "RB Global, Inc.", "United States", 16, { homeCountry: "US" }), S("rbaC", "RB Global, Inc.", "Canada", 16.4), S("stM", "Stellantis N.V.", "Italy", 9, { isin: "NL00150001Q9" }), S("stP", "Stellantis N.V.", "France", 9.1, { isin: "NL00150001Q9" })]);
  assert.deepEqual(Object.fromEntries(m), { tsm: "2330", rbaC: "rba", stM: "stP" });
});
test("the second listing stays in its own country's index and is left out of Global", () => {
  const dates = ["2026-01-01", "2026-01-02", "2026-01-05", "2026-01-06"], T = 4, fx = () => ({ rate: new Float64Array(T).fill(1) });
  const m = { ...METHODOLOGY, eligibility: { ...METHODOLOGY.eligibility, minListingDays: 0, minCapUsd: null } };
  const mk = (id, close, homeListingId = null) => ({ sec: { id, sector: "IT", industryGroup: "Software", currency: "USD", capUsd: 1e9, capLocal: 1e9, homeListingId }, first: 0, last: T - 1, close: Float64Array.from(close), traded: new Uint8Array(T).fill(1) });
  const run = (home) => { const b = new IndexBuilder({ dates, rebalanceIdx: [0], fx, methodology: m }); b.addCountry("Taiwan", "USD", [mk("2330", [10, 11, 12, 13])], "Asia", "Emerging Markets"); b.addCountry("United States", "USD", [mk("tsm", [10, 11, 12, 13], home), mk("us", [10, 10, 10, 10])], "North America", "US"); b.finish(); return b; };
  const one = run("2330"), two = run(null), n = (b, k) => b.series.get(k).n.at(-1);
  assert.equal(n(one, "CW|USD|C:United States"), 2); assert.equal(n(two, "CW|USD|G"), 3); assert.equal(n(one, "CW|USD|G"), 2);
  assert.deepEqual([...one.series.get("CW|USD|C:United States").values], [...two.series.get("CW|USD|C:United States").values]);
  const g = computeWeightWatcher(one.memberships, { Taiwan: { region: "Asia", classification: "E" }, "United States": { region: "NA", classification: "D" } }).find((x) => x.parentKey === "G" && x.childType === "country"); assert.equal(g.children.length, 2);
  for (const c of g.children) assert.ok(c.weights.at(-1) > 30 && c.weights.at(-1) < 70);
});

import JSZip from "jszip";
import { pdfFromZip } from "../server/lib/reportReader.mjs";
test("a report filed as a ZIP: the largest PDF inside is read", async () => {
  const z = new JSZip(); z.file("cover.pdf", "%PDF a"); z.file("x/Report.PDF", "%PDF the long one"); z.file("n.txt", "x".repeat(99));
  assert.equal((await pdfFromZip(await z.generateAsync({ type: "nodebuffer" }))).toString(), "%PDF the long one");
  await assert.rejects(pdfFromZip(await new JSZip().file("a.txt", "x").generateAsync({ type: "nodebuffer" })), /no PDF/);
});
