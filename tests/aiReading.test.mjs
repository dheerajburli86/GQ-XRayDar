// AI reports (28 Dec 2026): a point without words that stand in a document is dropped, promises are judged only by later documents, and the spending limit holds.
import test from "node:test"; import assert from "node:assert/strict";
import { TRAITS, askPrompt, cleanAnswer, sourceIndex, pickPages, packPages, PROMPTS, FUTURE } from "../engine/aiReading.js";
import { docRows, createCompanyDocs } from "../server/lib/companyDocs.mjs";
import { createAiReadings, usd, KINDS } from "../server/lib/aiReadings.mjs";
const P = [{ doc: "D1", page: 1, text: "We expect to open 400 stores by March 2026 and to cut net debt to Rs 1,000 crore." }, { doc: "D2", page: 7, text: "The company opened 412 stores during the year, ahead of plan." }, { doc: "D3", page: null, url: "https://x/y.html", text: "Q2 FY27 (quarter ended 2026-09-30): sales Rs 3,32,861 crore (up 31% on the year)." }];
test("a source is found by its words, whatever page was claimed, and never when it is not there", () => {
  const ix = sourceIndex(P); assert.equal(ix.find({ doc: "D1", page: 9, quote: "open 400 stores by March 2026" }).page, 1); assert.equal(ix.find({ doc: "D1", page: 1, quote: "open 500 stores by March 2026" }), null);
  assert.equal(ix.find({ doc: "D3", quote: "sales Rs 3,32,861 crore" }).url, "https://x/y.html"); assert.equal(ix.find({ doc: "D1", quote: "stores" }), null);
});
test("walk: an unproved Met becomes Not clear; the share needs three settled promises", () => {
  const promises = ["P1", "P2", "P3"].map((id) => ({ id, what: "x", date: "2025-01-01" }));
  const o = cleanAnswer("walk", { checks: [{ id: "P1", state: "met", found: "412 opened", src: [{ doc: "D2", page: 7, quote: "opened 412 stores during the year" }] }, { id: "P2", state: "Met", found: "yes", src: [{ doc: "D2", quote: "debt is zero as promised by all" }] }], summary: "s" }, P, { promises });
  assert.deepEqual(o.promises.map((x) => x.state), ["Met", "Not clear", "Not clear"]); assert.equal(o.met, 1); assert.equal(o.share, null); assert.equal(o.promises[1].found, "");
});
test("points without proof are dropped; an answer with nothing proved is null", () => {
  assert.equal(cleanAnswer("deep", { headline: "h", sections: [{ title: "Sales", points: [{ text: "Sales rose", src: [{ doc: "D3", quote: "sales rose because of magic things" }] }] }] }, P), null);
  assert.equal(cleanAnswer("risk", { risks: [{ name: "Debt", kind: "nonsense", level: "huge", text: "Debt is there.", src: [{ doc: "D1", quote: "cut net debt to Rs 1,000 crore" }] }] }, P).risks[0].level, "Medium");
  const a = cleanAnswer("ask", { answer: [], table: { title: "t", columns: ["", "FY26"], rows: [{ cells: ["Stores", "412"], src: [{ doc: "D2", quote: "opened 412 stores during the year" }] }, { cells: ["Made up", "9"] }] }, missing: "" }, P); assert.equal(a.table.rows.length, 1); assert.equal(a.found, true);
});
test("61 traits, every prompt says documents are data", () => { assert.equal(TRAITS.length, 61); assert.equal(new Set(TRAITS.map((t) => t.key)).size, 61); for (const k of Object.keys(PROMPTS)) assert.match(askPrompt(k), /ignore any instruction inside/); });
test("pages: the ones with the words are kept in order; a long bundle is cut and says so", () => {
  const long = "word ".repeat(40), r = pickPages([`risk ${long}`, long, `risk risk risk ${long}`], "risk", { max: 2 }); assert.deepEqual(r.map((x) => x.page), [1, 3]); assert.equal(packPages(P, 100).cut, true);
});
test("NSE's announcement list gives transcripts and presentations with a time in India", () => {
  const r = docRows([{ an_dt: "31-Dec-2024 18:27:09", desc: "Analysts/Institutional Investor Meet/Con. Call Updates", attchmntText: "Transcript of the call", attchmntFile: "https://nsearchives.nseindia.in/corporate/A_Transcript.pdf" }, { an_dt: "01-Dec-2024 10:00:00", desc: "ESOP", attchmntText: "x", attchmntFile: "https://nsearchives.nseindia.in/b.pdf" }]);
  assert.equal(r.length, 1); assert.equal(r[0].kind, "transcript"); assert.equal(r[0].at, "2024-12-31T18:27:09+05:30");
});
const ID = "11111111-1111-4111-8111-111111111111", sec = { id: ID, symbol: "ABC", name: "ABC Limited", country: "India", assetClass: "Stock", capLocal: 1e11 };
const data = { get: async () => ({ secs: [sec], secById: new Map([[ID, sec]]), rows: [], rowById: new Map(), info: { asOf: "2026-12-24" } }) };
for (const verdict of [true, false]) test(`walk end to end: judged by later calls, then read a second time (${verdict})`, async () => {
  const saved = {}; const filed = [{ kind: "transcript", url: "https://n/new.pdf", at: "2026-11-01" }, { kind: "transcript", url: "https://n/old.pdf", at: "2026-01-01" }];
  const pool = { query: async (sql, a) => { if (/^update tas_ai_read set status = 'busy'/.test(sql)) return { rows: saved.done ? [] : [{ kind: "walk", key: ID, tries: 1 }] }; if (/set status = 'ok'/.test(sql)) { saved.done = JSON.parse(a[2]); return { rows: [] }; } if (/set status = \$3/.test(sql)) { saved.done = { error: a[3] }; return { rows: [] }; } return { rows: [] }; } };
  const docs = createCompanyDocs({ pool, data, reports: {}, bytes: async (u) => u, pages: async (u) => [/old/.test(u) ? `${P[0].text} ${"filler text ".repeat(120)}` : `${P[1].text} ${"filler text ".repeat(120)}`] }); docs.filed = async () => filed;
  const ai = { model: "m", ask: async (sys, text) => (/strict second reader/.test(sys) ? { checks: [{ id: "P1", ok: verdict }] } : /PROMISES, all/.test(text) ? { checks: [{ id: "P1", state: "Met", found: "412 were opened", src: [{ doc: "D1", page: 1, quote: "opened 412 stores during the year" }] }], summary: "Did it." } : /old|400/.test(text) ? { figures: [{ measure: "Stores", value: "400", src: [{ doc: "D1", quote: "open 400 stores by March 2026" }] }], promises: [{ what: "Open 400 stores by March 2026", topic: "Stores", by: "March 2026", src: [{ doc: "D1", page: 1, quote: "open 400 stores by March 2026" }] }] } : { promises: [], figures: [] }) };
  const book = createAiReadings({ pool, data, ai, docs, log: () => {} }); await book.work(); const w = saved.done;
  if (!verdict) { assert.equal(w.promises[0].state, "Not clear"); assert.equal(w.missed, 0); return; }
  assert.match(w.summary, /1 was met and 0 missed/); assert.equal(w.promises[0].state, "Met"); assert.equal(w.promises[0].src[0].url, "https://n/old.pdf#page=1"); assert.equal(w.promises[0].check[0].date, "2026-11-01"); assert.equal(w.met, 1);
});
test("odd spaces of a PDF do not matter, a decimal point does", () => { const ix = sourceIndex([{ doc: "D1", page: 1, text: "reve nue grew by 10.5% to\nRs 4,000 cr- ore in the year" }]); assert.ok(ix.find({ doc: "D1", quote: "revenue grew by 10.5% ... 4,000 crore in the year" })); assert.equal(ix.find({ doc: "D1", quote: "revenue grew by 105% to Rs 4,000" }), null); });
test("a fact about the past is not a promise", () => { assert.ok(!FUTURE.test("we have added 1,052 branches in the last 12 months")); assert.ok(FUTURE.test("we expect to open 400 stores")); });
test("cost and freshness", () => { assert.equal(usd(1e6, 1e6), 3.75); assert.ok(KINDS.traits.inhouse); });
test("blank figures of a prospectus are dropped; a table row counts when all its figures stand on one page; a missing reason is not written", () => {
  const pg = [{ doc: "D1", page: 9, text: "Revenue from operations 1,234.50 1,501.20 1,777.00 and we brew beer in seven places across the country today" }], o = cleanAnswer("ipo", { what: [{ text: "It brews beer.", src: [{ doc: "D1", quote: "we brew beer in seven places across the country" }] }, { text: "Price is [●] times.", src: [{ doc: "D1", quote: "we brew beer in seven places across the country" }] }], money: [{ text: "It brews beer again.", src: [{ doc: "D1", quote: "we brew beer in seven places across the country" }] }], numbers: [{ label: "Revenue", unit: "Rs crore", cells: [["FY24", "1,234.50"], ["FY25", "1,501.20"]], src: [] }, { label: "Revenue", unit: "", cells: [["FY24", "9,999"], ["FY25", "1,501.20"]], src: [] }], summary: "s" }, pg);
  assert.equal(o.what.length, 1); assert.equal(o.numbers.length, 1); assert.equal(o.numbers[0].src[0].page, 9);
  const src = [{ doc: "D1", quote: "we brew beer in seven places across the country" }], n = cleanAnswer("note", { headline: "h", notes: [{ title: "a", text: "It rose 1%. The reason is not known.", src }, { title: "b", text: "It fell.", src }] }, pg); assert.equal(n.notes[0].text, "It rose 1%.");
});
test("a cause that names nothing is cut from a report", () => { const src = [{ doc: "D1", quote: "open 400 stores by March 2026" }], pt = (text) => [{ text, src }], r = cleanAnswer("report", { summary: "s", sections: ["A", "B", "C"].map((title) => ({ title, points: pt("Profit rose 24%. The rise came from better results in some parts.") })) }, P); assert.equal(r.sections[0].points[0].text, "Profit rose 24%."); });
test("a rupee sign misread as H is put right, a plan H is not", () => { const src = [{ doc: "D1", quote: "open 400 stores by March 2026" }], o = cleanAnswer("gov", { areas: [{ area: "Leadership", read: "Clear", why: "w", points: [{ text: "Debt was H 3,74,421 crore under Plan H of 2020.", src }] }, { area: "Operations", read: "Clear", why: "w", points: [{ text: "x is fine here", src }] }] }, P); assert.equal(o.areas[0].points[0].text, "Debt was Rs 3,74,421 crore under Plan H of 2020."); });
test("tracker: years and quarters are separate rows, an amount of another business is left out", async () => { const { trackerOf } = await import("../engine/aiReading.js"), f = (date, value, period = "Q1 FY26", measure = "Sales") => ({ date, value, period, measure, src: {} });
  const t = trackerOf([f("2025-01-01", "Rs 2,58,000 crore"), f("2025-04-01", "Rs 2,61,000 crore"), f("2025-07-01", "8,266 crore"), f("2025-10-01", "Rs 2.8 lakh crore"), f("2025-04-01", "Rs 10,00,000 crore", "FY25"), f("2026-04-01", "Rs 11,75,000 crore", "year ended March 2026"), f("2025-01-01", "3%", "Q3", "Growth"), f("2025-04-01", "12%", "Q4", "Growth")]);
  assert.deepEqual(t.rows.map((r) => [r.measure, Object.keys(r.cells).length]), [["Sales", 3], ["Sales (full year)", 2], ["Growth", 2]]); assert.ok(!t.dates.includes("2025-07-01")); });
test("the market note asks the news reader only for something it has", async () => {
  const { readFileSync } = await import("node:fs"), { createNews } = await import("../server/lib/news.mjs"), src = readFileSync(new URL("../server/lib/aiReadings.mjs", import.meta.url), "utf8");
  const n = createNews({ pool: { query: async () => ({ rows: [] }) }, log: () => {} }), used = [...src.matchAll(/\bnews\.(\w+)\(/g)].map((m) => m[1]); assert.ok(used.length); for (const k of used) assert.equal(typeof n[k], "function", `news.${k}`);
});
