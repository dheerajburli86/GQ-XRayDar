// The five data items of 25 Dec 2026: NSE weights from PDFs, BSE weights from funds, more fund houses, total return outside India.
import { test } from "node:test";
import assert from "node:assert/strict";
import { weightPdf, fundIndex, weightsFromFund, bseInside, weightGap, indexKey } from "../engine/indexWeights.js";
import { BSE_BROAD, BSE_CHECK } from "../engine/reference/bseMembers.js";
import { portfolioLinks, FUND_SOURCES } from "../engine/fundSources.js";
import { readPortfolioSheet } from "../engine/fundPortfolio.js";
import { dividendLift } from "../engine/reference/trBenchmarks.js";
import { runTrBenchmarks } from "../cli/trBenchmarksJob.mjs";
import { createIndexWeights } from "../server/lib/indexWeights.mjs";

test("NSE's PDF: wrapped names, a missing gap before the industry, the date and a total of 100", () => {
  const t = weightPdf(["Constituents of NIFTY 50", "November 30, 2026", "Index Mcap  Weightage", "Symbol  Security Name  Industry  Close Price", "(Rs. Crores)  (%)", "ADANIENT  Adani Enterprises Ltd.  Metals & Mining  2639.10  89237  20.74", "Adani Ports and Special Economic", "ADANIPORTS  Services  1854.00  144898  11.20", "Zone Ltd.", "M&M  Mahindra & Mahindra Ltd.  Automobile and Auto Components  3500.00  311852  18.06", "POWERGRID  Power Grid Corporation of India Ltd. Power  279.75  126331  25.00", "COALINDIA  Coal India Ltd.  Oil, Gas & Consumable Fuels  390.95  93400  25.00", "1"].join("\n"));
  assert.deepEqual([t.index, t.date, t.rows.length], ["Nifty 50", "2026-11-30", 5]);
  assert.deepEqual(t.rows.find((r) => r.symbol === "ADANIPORTS"), { symbol: "ADANIPORTS", name: null, industry: "Services", weight: 11.2 });
  assert.deepEqual([t.rows[3].name, t.rows[3].industry], ["Power Grid Corporation of India Ltd.", "Power"]);
  assert.equal(weightPdf("Constituents of NIFTY 50\nABC  Abc Ltd.  Power  1.00  2  40.00"), null, "a part of a table is not a table");
});
test("which index a fund copies", () => {
  const T = { "DSP BSE Sensex Next 30 ETF": "bsesensexnext30", "HDFC BSE 500 INDEX FUND": "bse500", "Nippon India ETF BSE Sensex": "bsesensex", "Nippon India Index Fund - BSE Sensex Plan": "bsesensex", "Tata BSE Quality Index Fund": "bsequality", "NIPPON INDIA ETF NIFTY 50 BEES": "nifty50", "DSP Nifty Midcap 150 Qlty 50 Index Fund": "niftymidcap150quality50", "HDFC NIFTY100 Low Volatility 30 Index Fund": "nifty100lowvolatility30", "Nippon India ETF Nifty IT": "niftyit" };
  for (const [s, k] of Object.entries(T)) assert.equal(indexKey(fundIndex(s)), k, s);
  assert.deepEqual(["TATA NIFTY FINANCIAL SERVICES INDEX FUND", "HDFC NIFTY PSU BANK ETF", "TATA BSE SELECT BUSINESS GROUPS INDEX FUND", "HDFC Nifty50 Value 20 ETF"].map(fundIndex), ["Nifty Financial Services", "Nifty PSU Bank", "BSE Select Business Groups", "Nifty 50 Value 20"]);
  for (const s of ["DSP Nifty SDL Plus G-Sec Sep 2027 50:50 Index Fund", "HDFC Nifty Metal ETF FOF", "HDFC Flexi Cap Fund", "DSP Nifty 10 Yr Benchmark G-Sec ETF", "HDFC NIFTY 1D RATE LIQUID ETF", "DSP Banking & Financial Services Fund"]) assert.equal(fundIndex(s), null, s);
});
test("fund holdings become weights that add up to 100; a part-cash fund is refused", () => {
  const h = [...Array(10)].map((_, i) => ({ isin: `INE00000000${i}`, symbol: `S${i}`, weight: 9.9 }));
  const w = weightsFromFund([...h, { isin: "INF000000001", weight: 1 }]); assert.equal(w.length, 10); assert.equal(+w.reduce((a, x) => a + x.weight, 0).toFixed(2), 100);
  assert.equal(weightsFromFund(h.map((x) => ({ ...x, weight: 8 }))), null);
});
test("an index inside the BSE 500 follows from it, only while its member list is in force", () => {
  const all = [...new Set([...Object.values(BSE_BROAD).flat(), ...BSE_CHECK["BSE SENSEX"]])], rows = all.map((c, i) => ({ symbol: `C${c}`, scrip: c, weight: 1 + (i % 7) }));
  const out = bseInside(rows, "2026-11-30"), x = out.find((t) => t.index === "BSE 100");
  assert.equal(x.rows.length, 100); assert.equal(x.kind, "derived"); assert.ok(Math.abs(x.rows.reduce((a, r) => a + r.weight, 0) - 100) < 0.01);
  const w = new Map(rows.map((r) => [r.symbol, r.weight])), [a, b] = [x.rows[0], x.rows.at(-1)]; assert.ok(Math.abs(a.weight / b.weight - w.get(a.symbol) / w.get(b.symbol)) < 0.01, "relative size is kept");
  assert.deepEqual(bseInside(rows, "2026-12-31"), []); assert.equal(BSE_BROAD["BSE 150 MidCap"].length, 150);
  assert.equal(weightGap([{ symbol: "BAJAJ-AUTO", weight: 5 }], [{ symbol: "BAJAJ_AUTO", weight: 5.2 }]).toFixed(1), "0.2");
});
test("fund house pages: escaped links, version stamps, a name with no year, sheet codes", () => {
  const S = (n) => FUND_SOURCES.find((x) => x.amc.startsWith(n)), L = (n, html) => { const s = S(n); return portfolioLinks(html, s.page, s.match, "2026-11-30", s.undated); };
  assert.equal(L("Tata", String.raw`\"url\":\"https://www.tatamutualfund.com/system/files/2026-12/Monthly%20Portfolio%20as%20on%2030th%20November%202026.xlsx\",\"x\":\"https://www.tatamutualfund.com/system/files/2025-12/Monthly%20Portfolio%20as%20on%2030th%20November%202025.xlsx\"`).length, 1);
  assert.equal(L("HDFC", `<a href="https://files.hdfcfund.com/s3fs-public/2026-12/Monthly%20HDFC%20BSE%20500%20ETF%20-%2030%20November%202026_0.xlsx?VersionId=YA5/c_x">`).length, 1);
  assert.equal(L("Baroda", `<a href="https://www.barodabnpparibasmf.in/assets/download_documents/Monthly_Portfolio_BOBBNPMF_30th_Nov_21254.xls"><a href="https://www.barodabnpparibasmf.in/assets/download_documents/Monthly_Portfolio_BOBBNPMF_31st_Oct_20254.xls">`).length, 1);
  assert.equal(L("Groww", `<a href="https://a.in/2026 -2027/Monthly Portfolio- Nov 30 2026.xlsx"><a href="https://a.in/2026 -2027/Fortnightly Portfolio- Nov 30, 2026.xlsx">`).length, 1);
  assert.equal(L("HDFC", `<a href="https://files.hdfcfund.com/x/Monthly%20HDFC%20BSE%20500%20ETF%20-%2030%20November%202026.xlsx" title="Monthly HDFC BSE 500 ETF - 30 November 2026.xlsx">`).length, 1, "the link's own text is not a second file");
  const p = readPortfolioSheet([["BC", "IB01-Groww Large Cap Fund"], [null, "Portfolio as on 30-NOV-2026"], [null, "ISIN", "Name of Instrument", "Rating/Industry", "Quantity", "Market Value (In Rs. lakh)", "% To Net Assets"], [null, "INE040A01034", "HDFC Bank Limited", "Banks", 1, 100, 0.088]], { sheet: "IB01" });
  assert.deepEqual([p.scheme, p.date], ["Groww Large Cap Fund", "2026-11-30"]);
});
test("total return outside India: dividends only add; a series that does not is left out", async () => {
  const D = [...Array(600)].map((_, i) => new Date(Date.parse("2023-01-02") + i * 86400e3).toISOString().slice(0, 10)), plain = D.map((date) => ({ date, close: 100 })), total = D.map((date, i) => ({ date, close: 97 + (3 * i) / 599 }));
  assert.ok(dividendLift(plain, total) > 1); assert.equal(dividendLift(total, plain.slice(0, 100)), null); assert.equal(dividendLift(total.map((x, i) => ({ ...x, close: 100 + i })), total), null);
  const saved = [], pool = { query: async (sql, a) => { if (/insert/.test(sql)) saved.push(a); return { rows: [] }; } };
  const fetchImpl = async (u) => ({ ok: true, json: async () => (/dividend-adjusted/.test(u) ? total.map((x) => ({ date: x.date, adjClose: x.close })) : plain) });
  assert.equal(await runTrBenchmarks(pool, { key: "k", log() {}, fetchImpl, funds: [{ etf: "SPY", index: "S&P 500", region: "Americas", country: "United States" }] }), 1); assert.match(saved[0][1], /S&P 500 Total Return/);
});
test("weights job: funds fill what NSE does not publish, and the BSE 500 fills the indices inside it", async () => {
  const codes = [...new Set([...Object.values(BSE_BROAD).flat(), ...BSE_CHECK["BSE SENSEX"]])], ins = [];
  const h = codes.map((c, i) => ({ amc: "HDFC Mutual Fund", scheme: "HDFC BSE 500 ETF", d: "2026-11-30", isin: `INE${String(i).padStart(9, "0")}`, name: `C${c}`, industry: "X", weight: 100 / codes.length, symbol: `C${c}`, scrip: c }));
  const query = async (sql, a) => (/information_schema/.test(sql) ? { rows: [{ t: true }] } : /max\(d\)::text d from tas_index_weight where kind/.test(sql) ? { rows: [{ d: "2999-01-01" }] } : /from tas_mf_holding/.test(sql) ? { rows: h } : (/insert into tas_index_weight/.test(sql) && ins.push([a[0], a[3], JSON.parse(a[2]).length]), { rows: [] }));
  const r = await createIndexWeights({ pool: { query, connect: async () => ({ query, release() {} }) }, log() {} }).tick();
  assert.equal(r.funds, 1); assert.deepEqual(ins.find((x) => x[0] === "BSE 200"), ["BSE 200", "derived", 200]); assert.deepEqual(ins[0].slice(0, 2), ["BSE 500", "fund"]);
});

test("one index under two names is one index", () => {
  for (const [a, b] of [["Nifty", "Nifty 50"], ["ind_niftyfinancelist.csv", "Nifty Financial Services"], ["ind_niftyinfralist.csv", "Nifty Infrastructure"], ["Nifty Consumption", "Nifty India Consumption"]]) assert.equal(indexKey(a), indexKey(b));
  assert.notEqual(indexKey("Nifty 500"), indexKey("Nifty 50")); assert.notEqual(indexKey("Nifty Next 50"), indexKey("Nifty 50"));
});

test("every return period on the PMS sector comparison is a real screen field", async () => {
  const { readFileSync } = await import("node:fs"), src = readFileSync(new URL("../src/pages/Pms.jsx", import.meta.url), "utf8"), F = await import("../engine/fields.js");
  const known = new Set(Object.values(F).flatMap((v) => (Array.isArray(v) ? v.map((x) => x?.key) : v instanceof Map ? [...v.keys()] : v && typeof v === "object" ? Object.keys(v) : [])));
  const used = [...new Set(src.match(/\bret\d+[DWMY]\b/g))]; assert.ok(used.length >= 4); for (const k of used) assert.ok(known.has(k), k);
});

test("the benchmark search finds total-return lines under INDIA, and looks everywhere when a category has none", async () => {
  const { searchInstruments } = await import("../src/lib/instruments.js"), d = { secs: [], indices: [] };
  const x = [{ symbol: "GQTRI:Nifty 50", label: "Nifty 50 Total Return (INR)", category: "Index", country: "India" }, { symbol: "GQTRF:SPY", label: "S&P 500 Total Return (SPY fund) (USD)", category: "Index", country: "United States" }];
  assert.deepEqual(searchInstruments(d, x, "total return", "India").map((r) => r.key), ["GQTRI:Nifty 50"]);
  assert.deepEqual(searchInstruments(d, x, "s&p 500 total", "India").map((r) => r.key), ["GQTRF:SPY"]);
});

test("fund houses that answer with a list: only this month's spreadsheets and ZIPs are taken", async () => {
  const { pickedLinks, monthEnd } = await import("../engine/fundSources.js"), e = monthEnd(new Date("2026-12-25")), S = (n) => FUND_SOURCES.find((s) => s.amc === n);
  assert.deepEqual(pickedLinks(S("UTI Mutual Fund"), { rows: [{ month: "November", year: "2026", url: "https://x.net/a/p_30.11.2026.zip?VersionId=1" }, { month: "October", year: "2026", url: "https://x.net/o.zip" }] }, e), ["https://x.net/a/p_30.11.2026.zip?VersionId=1"]);
  assert.deepEqual(pickedLinks(S("Mirae Asset Mutual Fund"), { Data: [{ Title: "Portfolio Details as on 30th November 2026 for Mirae Asset Large Cap Fund", URL: "/docs/a_nov2026.xlsx" }, { Title: "Portfolio Details as on 31st October 2026 for Mirae Asset Large Cap Fund", URL: "/docs/a_oct2026.xlsx" }] }, e), ["https://www.miraeassetmf.co.in/docs/a_nov2026.xlsx"]);
  assert.deepEqual(pickedLinks(S("Invesco Mutual Fund"), [{ Name: "A", OctUrl: "https://i.com/o.xlsx", NovUrl: "https://i.com/n.xlsx?sfvrsn=1" }, { Name: "B", NovUrl: "" }], e), ["https://i.com/n.xlsx?sfvrsn=1"]);
  assert.match(S("Aditya Birla Sun Life Mutual Fund").names(e)[0], /\/2026\/30112026_abslmf_monthlydisclosure\.zip$/); assert.match(S("Motilal Oswal Mutual Fund").names(monthEnd(new Date("2027-01-10")))[0], /\/2027\/jan\/Scheme%20Portfolio%20Details%20December%202026\.xlsx$/);
  const h = S("HSBC Mutual Fund"); assert.deepEqual(h.links('<a href="-/media/Files/portfolios/document-30112026/a-30-nov-2026">x</a><a href="-/media/Files/portfolios/document-31102026/a-31-oct-2026">y</a><a href="-/media/Files/portfolio-allocation-and-composition/document-30112026/b">z</a>', h.page, e), ["https://www.assetmanagement.hsbc.co.in/en/mutual-funds/investor-resources/-/media/Files/portfolios/document-30112026/a-30-nov-2026"]);
});

test("a workbook whose picture cannot be opened still gives its cells", async () => {
  const { default: X } = await import("exceljs"), { default: JSZip } = await import("jszip"), { sheetsOf } = await import("../server/lib/indexWeights.mjs");
  const wb = new X.Workbook(), ws = wb.addWorksheet("A"); ws.addRow(["Name", "ISIN", "% to NAV"]); ws.addRow(["X", "INE000A01010", 5]);
  ws.addImage(wb.addImage({ buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"), extension: "png" }), "D1:E2");
  const z = await JSZip.loadAsync(await wb.xlsx.writeBuffer()); for (const n of Object.keys(z.files)) if (/^xl\/drawings\//.test(n)) z.remove(n);
  const bad = await z.generateAsync({ type: "nodebuffer" }); await assert.rejects(() => new X.Workbook().xlsx.load(bad), /anchors/);
  assert.deepEqual((await sheetsOf("a.xlsx", bad))[0].rows[1], ["X", "INE000A01010", 5]);
});

test("a scheme's own name is found under the fund house's lines, and side tables below the total are left out", () => {
  const p = readPortfolioSheet([["Back to Index"], ["Motilal Oswal Asset Management Company Limited"], ["(Investment Manager for Motilal Oswal Mutual Fund)"], ["Motilal Oswal Midcap Fund"], ["Portfolio as on November 30, 2026"], ["Name of Instrument", "ISIN", "Industry", "Market Value (Rs. in Lakhs)", "% to Net Assets"],
    ["A Ltd", "INE000A01010", "Banks", 100, 60], ["Alphabet Inc", "US02079K3059", "Software", 50, 39], ["GRAND TOTAL", "", "", 150, 100], ["Security in default", "INE111A07011", "", 5, 1469546102]]);
  assert.equal(p.scheme, "Motilal Oswal Midcap Fund"); assert.deepEqual(p.rows.map((r) => r.isin), ["INE000A01010", "US02079K3059"]); assert.equal(p.total, 99);
});

test("several schemes on one sheet come apart; one scheme stays as it is", async () => {
  const { splitSchemes } = await import("../engine/fundPortfolio.js"), H = ["Name", "ISIN", "Industry", "Market Value (Lakhs)", "% to NAV"], a = ["A", "INE000A01010", "x", 1, 99], b = ["B", "INE000B01018", "x", 1, 98], D = ["Portfolio as on 30-Nov-2026"];
  const names = (rows) => splitSchemes(rows).map((r) => { const p = readPortfolioSheet(r); return [p.scheme, p.rows.length, p.total]; }), want = [["UTI Flexi Cap Fund", 1, 99], ["UTI Mid Cap Fund", 1, 98]];
  assert.deepEqual(names([["UTI Flexi Cap Fund"], D, H, a, ["Net Assets"], ["Notes on the fund"], ["UTI Mid Cap Fund"], D, H, b]), want);
  assert.deepEqual(names([D, H, ["SCHEME: UTI Flexi Cap Fund"], a, ["SCHEME: UTI Mid Cap Fund"], b]), want);
  assert.deepEqual(names([D, ["Scheme Name", ...H], ["UTI Flexi Cap Fund", ...a], ["UTI Mid Cap Fund", ...b]]), want);
  assert.deepEqual(names([D, ["Scheme Name", ...H], ["UTI Flexi Cap Fund", ...a], ["TOTAL : UTI Flexi Cap Fund", "", "INE000A01010", "", 1, 0], ["UTI Mid Cap Fund", ...b]]), want);
  assert.deepEqual(names([["TATA Flexi Cap Fund"], D, H, a, ["GRAND TOTAL"], ["Derivatives"], H, b]), [["TATA Flexi Cap Fund", 1, 99]]);
  assert.deepEqual(names([["SCHEME CODE002STARTS"], ["UTI Flexi Cap Fund"], D, H, a, ["TOTAL : UTI Flexi Cap Fund"], H, b, ["SCHEME CODE003STARTS"], ["UTI Mid Cap Fund"], D, H, b]).map((x) => x[0]), ["UTI Flexi Cap Fund", "UTI Mid Cap Fund"]);
  const one = [["UTI Flexi Cap Fund"], H, a, b]; assert.equal(splitSchemes(one)[0], one);
});

test("a scheme name is read even when a long description follows it", () => {
  const H = ["Name", "ISIN", "Industry", "Value", "% to NAV"], a = ["A", "INE000A01010", "x", 1, 99], long = "investing across short term instruments ".repeat(6);
  for (const [t, want] of [[`Nippon India Ultra Short Term Fund (An open ended ultra-short scheme ${long})`, "Nippon India Ultra Short Term Fund"], [`HDFC Aggressive Hybrid Fund (An open-ended hybrid scheme ${long})`, "HDFC Aggressive Hybrid Fund"], ["TATA BALANCED ADVANTAGE FUND - An Open Ended Dynamic Scheme", "TATA BALANCED ADVANTAGE FUND"], ["An open ended equity scheme", "CODE"], ["DSP Flexi Cap Fund (Formerly DSP Opportunities Fund)", "DSP Flexi Cap Fund (Formerly DSP Opportunities Fund)"]]) assert.equal(readPortfolioSheet([[t], H, a], { sheet: "CODE" }).scheme, want);
});

test("a file added by hand must belong to the chosen fund house", async () => {
  const { matchHouse, monthEndOf, HAND_SOURCES, FUND_SOURCES } = await import("../engine/fundSources.js");
  const funds = [{ amc: "A", key: "a1" }, { amc: "A", key: "a2" }, { amc: "A", key: "a3" }, { amc: "B", key: "b1" }, { amc: "B", key: "b2" }];
  assert.equal(matchHouse(["a1", "a2", "zz"], "A", funds).ok, true);
  assert.deepEqual([matchHouse(["a1", "a2"], "B", funds).ok, matchHouse(["a1", "a2"], "B", funds).other], [false, "A"]);
  assert.equal(matchHouse([], "A", funds).ok, false); assert.equal(matchHouse(["zz", "yy", "a1"], "A", funds).ok, false);
  assert.equal(monthEndOf("2026-11-04"), "2026-11-30"); assert.equal(monthEndOf("2028-02-01"), "2028-02-29"); assert.equal(monthEndOf("2026-12-31"), "2026-12-31");
  assert.ok(HAND_SOURCES.every((h) => /^https:/.test(h.page) && h.how && !FUND_SOURCES.some((s) => s.amc === h.amc)));
});

test("a file added by hand: checked without saving, saved all or nothing, wrong month and wrong house refused", async () => {
  const { createFundHoldings } = await import("../server/lib/fundHoldings.mjs");
  const { default: ExcelJS } = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  for (const [name, date] of [["Alpha Fund", "November 30, 2026"], ["Beta Fund", "October 31, 2026"]]) {
    const ws = wb.addWorksheet(name.slice(0, 5));
    ws.addRows([[`Axis ${name}`], [`Monthly Portfolio Statement as on ${date}`], [], ["Name of the Instrument", "ISIN", "Industry", "Quantity", "Market Value (Rs. in Lakhs)", "% to Net Assets"],
      ["HDFC Bank Limited", "INE040A01034", "Banks", 100, 600, 0.6], ["Infosys Limited", "INE009A01021", "IT - Software", 50, 390, 0.39], ["Grand Total", null, null, null, 1000, 1]]);
  }
  const data = Buffer.from(await wb.xlsx.writeBuffer()).toString("base64"), log = [];
  const query = async (q) => { log.push(q.trim().slice(0, 40)); if (/to_regclass/.test(q)) return { rows: [{ t: "x" }] }; if (/distinct amc, fund/.test(q)) return { rows: [{ amc: "Axis Mutual Fund", fund: "Axis Alpha Fund" }, { amc: "Axis Mutual Fund", fund: "Axis Beta Fund" }, { amc: "UTI Mutual Fund", fund: "UTI Alpha Fund" }] }; return { rows: [] }; };
  const pool = { query, connect: async () => ({ query, release() {} }) };
  const h = createFundHoldings({ env: {}, pool, log: () => {}, now: () => new Date("2026-12-25T12:00:00Z") }), base = { files: [{ name: "axis.xlsx", data }], month: "2026-11-30" };
  const r = await h.upload({ ...base, amc: "Axis Mutual Fund" });
  assert.equal(r.ok, true); assert.deepEqual(r.schemes.map((x) => [x.scheme, x.holdings, x.known]), [["Axis Alpha Fund", 2, true]]); assert.match(r.skipped.join(), /2026-10-31, not 2026-11-30/);
  assert.ok(!log.some((q) => /insert|delete/.test(q)), "a check saves nothing");
  assert.equal((await h.upload({ ...base, amc: "Axis Mutual Fund", apply: true })).applied, true); assert.ok(log.indexOf("begin") < log.findIndex((q) => /^delete/.test(q)) && log.includes("commit"));
  const n = log.length; await assert.rejects(h.upload({ ...base, amc: "UTI Mutual Fund", apply: true }), /look like Axis/); assert.ok(!log.slice(n).some((q) => /insert|delete/.test(q)));
  await assert.rejects(h.upload({ ...base, amc: "Nobody" }), /choose the fund house/); await assert.rejects(h.upload({ ...base, amc: "Axis Mutual Fund", month: "2026-12-31" }), /month/);
  await assert.rejects(h.upload({ amc: "Axis Mutual Fund", month: "2026-11-30", files: [{ name: "x.pdf", data: "" }] }), /only Excel/);
});
