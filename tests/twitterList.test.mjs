// The features taken from the X posts Shankar Sir shared (24 Dec 2026): interviews, supply chain, market picture, stakes, other assets, comparison.
import test from "node:test";
import assert from "node:assert/strict";
import { isInterviewTitle, companyMatcher, callKind, cleanReading, lookFirst } from "../engine/interviews.js";
import { orderParties, cleanLinks, mergeLinks, namedIn } from "../engine/supplyChain.js";
import { marketMood, industryMap } from "../engine/marketPicture.js";
import { holderGroup, stakeChange, latestStakes } from "../engine/holders.js";
import { cleanAsset, valueAssets, byClass } from "../engine/otherAssets.js";
import { compareLines, commonWindow } from "../engine/compareLines.js";
import { cagrOver, fromProwess, qualityGrade } from "../engine/fundCharts.js";
import { createInterviews } from "../server/lib/interviews.mjs";
import { createSupplyChain } from "../server/lib/supplyChain.mjs";
import { filedText, isFiledUrl } from "../server/lib/filedDoc.mjs";

test("a clip is an interview only when management is talking", () => {
  for (const t of ["Titan MD on Q3 outlook and demand", "Exclusive: Dixon Technologies management on new plant", "In conversation with Zomato CEO", "BEL Chairman explains order book", "Robinhood CEO Vlad Tenev says accounts are growing", "Hotel Polo Towers का ग्रोथ प्लान क्या है? CEO Deval Tibrewalla से जानें"]) assert.ok(isInterviewTitle(t), t);
  for (const t of ["Stocks to buy today: Titan, BEL", "Nifty falls 200 points", "LIVE: Markets open | CEO panel", "Titan shares jump 5%", "Air India CEO resigns"]) assert.ok(!isInterviewTitle(t), t);
});
test("company names are matched as people say them, never on ordinary or shared words", () => {
  const S = (id, name) => ({ id, name }), m = companyMatcher([S(1, "Titan Company Limited"), S(2, "Tata Consumer Products Limited"), S(3, "Tata Motors Limited"), S(4, "Page Industries Limited"), S(5, "Global Limited"), S(6, "Apollo Tyres Limited"), S(7, "Larsen & Toubro Limited"), S(8, "Robinhood Markets, Inc."), S(9, "Apollo Hospitals Enterprise Limited")]);
  const ids = (t) => m(t).map((x) => x.id);
  assert.deepEqual(ids("Titan MD on demand"), [1]); assert.deepEqual(ids("Tata Consumer Products CEO speaks"), [2]); assert.deepEqual(ids("Tata group chairman speaks"), []);
  assert.deepEqual(ids("Robinhood CEO says so"), [8]); assert.deepEqual(ids("Robinhood app is down"), []); assert.deepEqual(ids("Tata CEO speaks"), []);
  assert.deepEqual(ids("titanic loss, says CEO"), []); assert.deepEqual(ids("Global CEO interview"), []); assert.deepEqual(ids("Apollo CEO interview"), []); assert.deepEqual(ids("Larsen & Toubro CFO on orders"), [7]);
});
test("call filings: transcript, recording or neither", () => {
  assert.equal(callKind("X Limited has informed the Exchange about Transcript"), "transcript"); assert.equal(callKind("about Link of Recording"), "recording");
  assert.equal(callKind("Intimation", "https://a/HFCL_STX_Investor_Call_Transcript_14122026.pdf"), "transcript"); assert.equal(callKind("Schedule of meet"), null);
});
test("a reading is bounded and checked; look first needs all three facts", () => {
  assert.equal(cleanReading({ tone: "Buy", summary: "x".repeat(40) }), null); assert.equal(cleanReading("no"), null);
  const r = cleanReading({ tone: "positive", summary: "Sales grew and the order book is full.", positives: ["Orders up", 5, ""], negatives: "none" });
  assert.equal(r.tone, "Positive"); assert.deepEqual(r.positives, ["Orders up"]); assert.deepEqual(r.negatives, []);
  assert.equal(lookFirst({ tone: "Positive", epsGrowth: 5, aboveAvg: true }).pass, true); assert.equal(lookFirst({ tone: "Positive", epsGrowth: null, aboveAvg: true }).pass, false);
});
test("supply links: Confirmed only when the filed document names the company", () => {
  const doc = "The Company has received an order worth Rs 50 crore from Bharat Electronics Limited for supply of radar parts.";
  assert.deepEqual(orderParties(doc).map((x) => x.other), ["Bharat Electronics Limited"]);
  assert.deepEqual(orderParties("received an order from a leading customer"), []);
  assert.ok(namedIn("Bharat Electronics Ltd", doc)); assert.ok(!namedIn("Bharat Forge Ltd", doc));
  const c = cleanLinks([{ side: "customer", other: "Bharat Electronics Limited" }, { side: "customer", other: "Tesla Inc" }, { side: "customer", other: "a leading customer" }, { side: "supplier", other: "Acme Radars Limited" }], { self: "Acme Radars Limited", text: doc, source: "Order filing", url: "https://nsearchives.nseindia.com/a.pdf", date: "2026-12-01" });
  assert.deepEqual(c.map((x) => [x.other, x.status]), [["Bharat Electronics Limited", "confirmed"]]);
  const talk = "We are in touch with Goa Shipyard for the next ship. We supplied radars to Cochin Shipyard Limited last year.";
  assert.deepEqual(cleanLinks([{ side: "customer", other: "Goa Shipyard", quote: "We are in touch with Goa Shipyard" }, { side: "customer", other: "Cochin Shipyard Limited", quote: "We supplied radars to Cochin Shipyard" }, { side: "customer", other: "Cochin Shipyard", quote: "Cochin ordered ten more radars today" }], { text: talk, source: "s", url: "u" }).map((x) => x.other), ["Cochin Shipyard Limited"], "talks and invented quotes are not Confirmed");
  assert.equal(mergeLinks([{ side: "customer", other: "GRSE", status: "confirmed" }, { side: "customer", other: "Garden Reach Shipbuilders & Engineers (GRSE)", status: "possible" }]).length, 1);
  const w = cleanLinks([{ side: "customer", other: "Bharat Electronics Ltd", url: "https://example.com/x" }, { side: "customer", other: "Tesla", url: "javascript:alert(1)" }, { side: "supplier", other: "Foo Metals" }]);
  assert.deepEqual(w.map((x) => x.status), ["possible"]);
  const m = mergeLinks([...w, ...c]); assert.equal(m.length, 1); assert.equal(m[0].status, "confirmed"); assert.equal(m[0].more.length, 1);
});
test("mood and industry map are plain counts", () => {
  const R = (g, up, rs, eps) => ({ sec: { industryGroup: g, sector: "S" }, flat: { above200: up, above50: up, ret1M: up ? 2 : -2, ret3M: up ? 5 : -5, nearHigh52: up, pctFromLow52: up ? 80 : 2, rsRank: rs, epsGrowthYoY: eps } });
  const rows = [...Array(30)].map((_, i) => R(i < 15 ? "A" : "B", i % 3 !== 0, i, i < 15 ? 10 : null));
  const m = marketMood(rows); assert.ok(Math.abs(m.score - 66.67) < 0.1); assert.equal(m.band, "Strong"); assert.equal(m.parts.length, 5);
  assert.equal(marketMood(rows.slice(0, 5)).score, null, "too few stocks: no reading");
  const im = industryMap(rows); assert.deepEqual(im.map((x) => [x.name, x.n, x.rs, x.eps]), [["B", 15, 22, null], ["A", 15, 7, 10]]);
});
test("stakes: new, raised, cut, gone; names in any word order", () => {
  assert.equal(holderGroup("DetailsOfSharesHeldByResidentIndividualShareholdersHoldingNominalShareCapitalInExcessOfRsTwoLakh"), "Person"); assert.equal(holderGroup("MutualFundsOrUTI"), "Mutual fund"); assert.equal(holderGroup("InstitutionsForeignPortfolioInvestorCategoryOne"), "Foreign fund");
  assert.deepEqual([[2, null], [2, 1], [1, 2], [null, 1], [1, 1.02]].map(([a, b]) => stakeChange(a, b).change), ["New above 1%", "Raised", "Cut", "Now below 1%", "No change"]);
  const l = latestStakes([{ symbol: "X", h: "ASHISH KACHOLIA", d: "2026-09-30", pct: 3, latest: true }, { symbol: "X", h: "Kacholia Ashish", d: "2026-06-30", pct: 2, latest: false }, { symbol: "Y", h: "ASHISH KACHOLIA", d: "2026-06-30", pct: 1.5, latest: false }]);
  assert.deepEqual(l.map((x) => [x.symbol, x.pct, x.prev, x.change]), [["X", 3, 2, "Raised"], ["Y", null, 1.5, "Now below 1%"]]);
});
test("other assets: funds by NAV, the rest by hand, currencies converted, nothing guessed", () => {
  assert.throws(() => cleanAsset({ kind: "mf", name: "F", units: 5 }), /Pick the fund/); assert.throws(() => cleanAsset({ kind: "aif", name: "A" }), /worth now/);
  const mf = { id: 1, ...cleanAsset({ kind: "mf", name: "F", code: "100", units: "1,000", cost: "50000", date: "2024-12-24" }) }, aif = { id: 2, ...cleanAsset({ kind: "aif", name: "A", value: 100, cost: 80, ccy: "USD", valueDate: "2026-01-01" }) }, gone = { id: 3, ...cleanAsset({ kind: "mf", name: "G", code: "9", units: 1 }) };
  const r = valueAssets([mf, aif, gone], { today: "2026-12-24", nav: (c) => (c === "100" ? { nav: 72, date: "2026-12-24" } : null), fx: (c) => (c === "USD" ? 90 : 1) });
  assert.equal(r[0].value, 72000); assert.ok(Math.abs(r[0].yearly - 0.2) < 0.001); assert.equal(r[1].value, 9000); assert.equal(r[1].old, true); assert.equal(r[2].value, null);
  const b = byClass([...r.map((x) => ({ label: x.kind, value: x.value })), { label: "Stocks", value: 9000 }]); assert.equal(b.total, 90000); assert.equal(b.rows[0].share, 0.8);
});
test("comparison: one start day, a late line is named and not drawn", () => {
  const days = [...Array(800)].map((_, i) => new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10)), A = { key: "a", label: "A", dates: days, values: days.map((_, i) => 100 + i) }, B = { key: "b", label: "B", dates: days.slice(400), values: days.slice(400).map((_, i) => (i === 3 ? null : 50)) };
  assert.deepEqual(commonWindow([A, B]), { from: days[400], to: days[799] });
  const r = compareLines([A, B], { from: days[400], to: days[799] }); assert.ok(Math.abs(r.lines[0].ret - 399 / 500) < 1e-9); assert.equal(r.lines[1].ret, 0); assert.equal(r.lines[0].idx[0], 100); assert.ok(r.lines[0].cagr > 0.7);
  assert.deepEqual(compareLines([A, B], { from: days[0], to: days[799] }).late.map((x) => x.key), ["b"]);
});
test("growth over 3 and 5 years needs both ends", () => {
  const fs = { annual: { periods: ["2021-03-31", "2022-03-31", "2023-03-31", "2024-03-31", "2025-03-31", "2026-03-31"], m: { revenue: [100, 110, 120, 140, 150, 161.051], eps: [-1, 2, 2, 2, 2, 4] } } };
  assert.ok(Math.abs(cagrOver(fs, "revenue", 5) - 10) < 0.01); assert.equal(cagrOver(fs, "eps", 5), null); assert.ok(Math.abs(cagrOver(fs, "eps", 3) - 26) < 0.1); assert.equal(cagrOver(fs, "nope", 3), null);
});
test("only the exchange's own archive is fetched", async () => {
  assert.ok(isFiledUrl("https://nsearchives.nseindia.com/corporate/a.pdf")); for (const u of ["http://nsearchives.nseindia.com/a", "https://nseindia.com.evil.io/a", "https://user@nsearchives.nseindia.com/a", "https://169.254.169.254/"]) assert.ok(!isFiledUrl(u), u);
  await assert.rejects(filedText("https://evil.io/a.pdf"), /not an exchange document/);
  const res = (b) => async () => ({ ok: true, headers: new Map(), arrayBuffer: async () => b }); await assert.rejects(filedText("https://nsearchives.nseindia.com/a.pdf", { fetchImpl: res(Buffer.from("<html>")) }), /not a PDF/);
  assert.equal(await filedText("https://nsearchives.nseindia.com/a.pdf", { fetchImpl: res(Buffer.from("%PDF-1.4")), read: async () => "hi\0" }), "hi");
});
const facade = (secs) => ({ facade: async () => ({ secs, secById: new Map(secs.map((s) => [s.id, s])) }) });
test("an interview is read once for everybody and a failure is kept, not shown as a reading", async () => {
  let asks = 0; const row = { id: "nse:1", kind: "transcript", at: new Date(), title: "t", url: "https://nsearchives.nseindia.com/a.pdf", name: "X" };
  const pool = { query: async (sql, a) => { if (/^select \* from tas_interview where id/.test(sql)) return { rows: a[0] === row.id ? [row] : [] }; if (/set tone/.test(sql)) { Object.assign(row, { tone: a[1], summary: a[2], positives: JSON.parse(a[3]), negatives: [], basis: a[5], read_at: new Date() }); return { rows: [row] }; } if (/read_error=\$2/.test(sql)) row.read_error = a[1]; return { rows: [], rowCount: 0 }; } };
  let text = "short"; const ai = { model: "m", ask: async () => { asks++; return { tone: "Mixed", summary: "Orders rose but margins fell this quarter.", positives: ["Orders"], negatives: [] }; } };
  const iv = createInterviews({ pool, ai, data: facade([]), docText: async () => text });
  await assert.rejects(iv.read("nse:1"), /no readable text/); assert.match(row.read_error, /readable text/); assert.equal(asks, 0);
  text = "word ".repeat(1000); const [a, b] = await Promise.all([iv.read("nse:1"), iv.read("nse:1")]); assert.equal(asks, 1); assert.equal(a.tone, "Mixed"); assert.equal(b.tone, "Mixed"); await iv.read("nse:1"); assert.equal(asks, 1);
  await assert.rejects(iv.read("nse:9"), /no such interview/);
});
test("a supply map stores what the filing names, links listed companies, and is not rebuilt within a week", async () => {
  const secs = [{ id: "a", name: "Acme Radars Limited", symbol: "ACME", country: "India", assetClass: "Stock" }, { id: "b", name: "Bharat Electronics Limited", symbol: "BEL", country: "India", assetClass: "Stock" }], ins = []; let run = null, done;
  const fin = new Promise((r) => { done = r; });
  const query = async (sql, a) => { if (/from tas_filing/.test(sql)) return { rows: [{ text: "order", url: "https://nsearchives.nseindia.com/a.pdf", d: "2026-12-01", k: "Order filing" }] }; if (/^insert into tas_supply_link/.test(sql)) ins.push(a); if (/^update tas_supply_run set status = \$2/.test(sql)) { run = { status: a[1], finished_at: new Date() }; } if (sql === "commit") done(); if (/^select finished_at/.test(sql)) return { rows: run ? [run] : [] }; return { rows: [] }; };
  const sc = createSupplyChain({ pool: { query, connect: async () => ({ query, release() {} }) }, data: facade(secs), log() {}, docText: async () => `${"x ".repeat(150)} received an order worth Rs 5 crore from Bharat Electronics Limited for parts.`, ai: { ask: async () => ({ links: [{ side: "customer", other: "Bharat Electronics Limited", what: "Radar parts" }, { side: "customer", other: "Made Up Corp" }] }), web: async () => { throw new Error("down"); } } });
  assert.deepEqual(await sc.build("a"), { started: true }); await fin; await new Promise((r) => setTimeout(r, 5));
  assert.equal(ins.length, 1); assert.equal(ins[0][4], "b"); assert.equal(ins[0][5], "confirmed"); assert.equal(run.status, "ok"); assert.deepEqual(await sc.build("a"), { started: false, fresh: true });
  await assert.rejects(sc.build("zz"), /no such stock/);
});

test("Indian statements: the TTM column is not taken for the latest year", () => {
  const columns = ["FY21", "FY22", "FY23", "FY24", "FY25", "FY26"], row = (label, v) => ({ label, values: v });
  const fs = fromProwess({ pnl_annual: { columns: [...columns, "TTM"], rows: [row("Sales", ["100", "110", "120", "140", "150", "1,610", "2,000"]), row("Net Profit", ["10", "11", "12", "14", "15", "20", "25"])] }, balance_sheet: { columns, rows: [row("Shareholders' funds", ["50", "55", "60", "70", "80", "100"]), row("Borrowings", ["0", "0", "0", "0", "0", "10"])] } });
  assert.equal(fs.annual.periods.at(-1), "2026-03-31"); assert.ok(Math.abs(cagrOver(fs, "revenue", 5) - 74.3) < 0.1); assert.equal(qualityGrade(fs).parts[0].raw, 20);
});
