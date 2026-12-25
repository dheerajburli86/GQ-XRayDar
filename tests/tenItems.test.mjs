// 25 Dec 2026, ten items: index weights, fund portfolios, total return, offer-document checks, figures in annual reports.
import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs";
import { weightTable, indexKey, lastMonths, sectorWeights } from "../engine/indexWeights.js";
import { readPortfolioSheet, schemeKey, dateIn, fundOverlap } from "../engine/fundPortfolio.js";
import { portfolioLinks, monthEnd, FUND_SOURCES } from "../engine/fundSources.js";
import { totalReturnLevel } from "../engine/indexTotalReturn.js";
import { offerChecks, looksLikeOffer } from "../engine/offerChecks.js";
import { findFigure, reportYear } from "../engine/reportFigure.js";
import { readXls, isXls } from "../engine/xls.js";
import { sheetsOf, createIndexWeights } from "../server/lib/indexWeights.mjs";
import { createFundHoldings } from "../server/lib/fundHoldings.mjs";

test("a weights table is used only when it adds up to 100", () => {
  const rows = [["NIFTY 50"], ["Symbol", "Security Name", "Industry", "Weightage (%)"], ...Array.from({ length: 10 }, (_, i) => [`S${i}`, `Co ${i}`, i < 5 ? "Banks" : "IT", 10])], t = weightTable(rows, { file: "nifty50_Nov2026.csv" });
  assert.equal(t.index, "NIFTY 50"); assert.equal(t.rows.length, 10); assert.deepEqual(sectorWeights(t.rows, () => null), [{ sector: "Banks", weight: 50 }, { sector: "IT", weight: 50 }]);
  rows[5][3] = 40; assert.equal(weightTable(rows), null); assert.equal(weightTable([["a", "b"]]), null);
  assert.equal(indexKey("ind_nifty50list.csv"), indexKey("Nifty 50")); assert.equal(indexKey("nifty500_Nov2026.csv"), indexKey("NIFTY 500")); assert.notEqual(indexKey("Nifty 50"), indexKey("Nifty 500"));
  assert.deepEqual(lastMonths(new Date("2026-12-25T00:00:00Z"), 2).map((m) => [m.tag, m.end]), [["Nov2026", "2026-11-30"], ["Oct2026", "2026-10-31"]]);
});
const sheet = [["Example Mutual Fund"], ["Example Flexi Cap Fund (An open ended dynamic equity scheme)"], ["Monthly Portfolio Statement as on November 30, 2026"], ["", "Name of the Instrument", "ISIN", "Industry / Rating", "Quantity", "Market/Fair Value (Rs. in Lakhs)", "% to Net Assets"], ["", "Equity"], ["", "HDFC Bank Limited", "INE040A01034", "Banks", 10, 5000, 0.6], ["", "Infosys Limited", "INE009A01021", "IT", 5, 2500, "0.35"], ["", "Total", "", "", "", 7500, 0.95]];
test("a fund house's sheet gives the scheme, the date and the holdings, whatever the unit of the weights", () => {
  const p = readPortfolioSheet(sheet); assert.equal(p.scheme, "Example Flexi Cap Fund"); assert.equal(p.date, "2026-11-30"); assert.deepEqual(p.rows.map((r) => [r.isin, r.weight, r.valueCr]), [["INE040A01034", 60, 50], ["INE009A01021", 35, 25]]);
  assert.equal(readPortfolioSheet([["nothing"]]), null); assert.equal(schemeKey("DSP Flexi Cap Fund"), schemeKey("DSP Flexicap Fund - Direct Plan - Growth"));
  assert.equal(fundOverlap(p.rows, [{ isin: "INE040A01034", weight: 10 }, { isin: "X", weight: 90 }]).pct, 10);
  assert.deepEqual(["30th November, 2026", "November_30_2026", "30-Nov-26", "no date"].map(dateIn), ["2026-11-30", "2026-11-30", "2026-11-30", null]);
});
test("only the month asked for is taken from a page, never a fortnightly list", () => {
  const html = `<a href="/x/NIMF-MONTHLY-PORTFOLIO-30-Nov-26.xls">a</a><a href="/x/NIMF-FORTNIGHTLY-PORTFOLIO-30-Nov-26.xls">b</a><a href="/x/NIMF-MONTHLY-PORTFOLIO-31-Oct-26.xls">c</a><a href="https://t.in/Monthly%20Portfolio%20as%20on%2030th%20November%202026.xlsx">d</a>`;
  assert.deepEqual(portfolioLinks(html, "https://n.in/p", /MONTHLY.?PORTFOLIO|Monthly%20Portfolio/i, "2026-11-30"), ["https://n.in/x/NIMF-MONTHLY-PORTFOLIO-30-Nov-26.xls", "https://t.in/Monthly%20Portfolio%20as%20on%2030th%20November%202026.xlsx"]);
  assert.deepEqual([monthEnd(new Date("2026-12-25T00:00:00Z")).iso, monthEnd(new Date("2026-12-25T00:00:00Z")).month], ["2026-11-30", "November"]); assert.ok(FUND_SOURCES.every((s) => s.amc && (s.edge || s.names || (s.list && s.pick) || (s.page && (s.match || s.links)))));
});
test("an old Excel file is read cell by cell", async () => {
  const b = fs.readFileSync(new URL("./fixtures/portfolio.xls", import.meta.url)); assert.ok(isXls(b)); const s = readXls(b); assert.equal(s[0].name, "FLEXI"); const p = readPortfolioSheet(s[0].rows);
  assert.equal(p.scheme, "Example Flexi Cap Fund"); assert.equal(p.rows.length, 400); assert.equal(p.rows[399].isin, "INE000399A0" + "9"); assert.deepEqual(s[1].rows[0], ["hello", 1, 0.25, 1e10, -3.5, 3]); assert.equal((await sheetsOf("a.xls", b)).length, 2);
});
test("total return: the year's dividend points are added on their day, and a new year starts from zero", () => {
  const rows = [["2026-12-29", 100], ["2026-12-30", 100], ["2026-12-31", 100], ["2027-01-01", 100]].map(([d, close]) => ({ d, close, dy: 1.2 }));
  const x = totalReturnLevel(rows, new Map([["2026-12-29", 200], ["2026-12-30", 201], ["2026-12-31", 201], ["2027-01-01", 0.5]])); assert.deepEqual(x.level, [100, 101, 101, 101.505]); assert.equal(x.exact, 3);
  const e = totalReturnLevel(Array.from({ length: 249 }, (_, i) => ({ d: String(i), close: 100, dy: 1.24 }))); assert.ok(Math.abs(e.level.at(-1) - 101.2477) < 0.01); assert.equal(e.exact, 0);
});
test("offer document: a subject is shown with its page and words, or not found", () => {
  const pages = ["DRAFT RED HERRING PROSPECTUS", "Offer for sale of up to 5,000,000 equity shares aggregating up to ₹ 500 million by the promoter.", "Our top 10 customers contributed 78.4% of our revenue from operations in Fiscal 2026.", "Nothing here"], c = Object.fromEntries(offerChecks(pages).map((x) => [x.key, x]));
  assert.ok(looksLikeOffer(pages)); assert.equal(looksLikeOffer(["Annual report"]), false); assert.equal(c.ofs.page, 2); assert.equal(c.customers.page, 3); assert.match(c.customers.text, /78\.4%/); assert.equal(c.criminal.found, false); assert.equal(c.criminal.text, null);
});
test("a statement figure is pointed at only where its name and amount stand together", () => {
  const pages = ["Chairman's letter 1,234", "Revenue from operations 21 1,23,456.78 98,765.43", "Employees 1,234.57 people", "Revenue from operations 555.00"];
  assert.deepEqual(findFigure(pages, "Sales", 1234.57).map((x) => [x.page, x.unit]), [[2, "lakhs"]]); assert.equal(findFigure(pages, "Sales", 1235)[0].page, 2);
  const g = findFigure(["Revenue from operations 21 1,234.57 987.00"], "Sales", 1234.57); assert.equal(g[0].page, 1); assert.equal(g[0].unit, "crore");
  assert.equal(findFigure(pages, "Sales", 0.4).length, 0); assert.equal(findFigure(["Total assets 98% 2,024 5,678.9"], "Total Assets", 777).length, 0); assert.deepEqual(["Mar 2024", "FY26", "Mar 24"].map(reportYear), ["2023-24", "2025-26", "2023-24"]);
});
test("jobs wait quietly until their tables exist", async () => {
  const pool = { query: async () => ({ rows: [{ t: null }] }) }; assert.ok((await createIndexWeights({ pool, log() {} }).tick()).skipped); assert.ok((await createFundHoldings({ pool, log() {} }).tick()).skipped); assert.deepEqual(await createFundHoldings({ pool }).schemes(), []);
});
