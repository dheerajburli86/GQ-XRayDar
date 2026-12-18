import { test } from "node:test";
import assert from "node:assert/strict";
import { num, parseDate, quarterLabel, parseIpots, fromRows, fromText, parseCsv, templateCsv, mergeStocks, reportFor, fieldOf } from "../engine/grirIngest.js";
import { checkStock } from "../engine/grir.js";

test("numbers, dates and quarters are read by fixed rules", () => {
  assert.equal(num("₹1,168.80"), 1168.8); assert.equal(num("31%"), 31); assert.equal(num("(12.5)"), -12.5); assert.equal(num("n/a"), null); assert.equal(num("abc"), null);
  assert.equal(parseDate("05-May-2026"), "2026-05-05"); assert.equal(parseDate("5/5/26"), "2026-05-05"); assert.equal(parseDate("2026-05-05T16:16"), "2026-05-05");
  assert.equal(parseDate("May 5, 2026"), "2026-05-05"); assert.equal(parseDate(46147), "2026-05-05"); assert.equal(parseDate("31/02/2026"), null);
  assert.equal(quarterLabel("Q4FY26"), "Q4 FY26"); assert.equal(quarterLabel("q4-fy2026"), "Q4 FY26"); assert.equal(quarterLabel("FY26 Q4"), "Q4 FY26"); assert.equal(quarterLabel("March"), null);
});

test("IPOTS text -> list", () => {
  const l = parseIpots("Q1 FY27: 49.9% 1★; Q2 FY27 (23-Oct-2026): 54.8% 1★");
  assert.equal(l.length, 2); assert.deepEqual(l[0], { quarter: "Q1 FY27", sales_yoy_pct: 49.9, stars: 1 });
  assert.equal(l[1].filed, "2026-10-23"); assert.equal(l[1].sales_yoy_pct, 54.8);
});

test("the template CSV reads back into the Coforge payload and passes the GRIR checks", () => {
  const r = fromRows(parseCsv(templateCsv()));
  assert.equal(r.stocks.length, 1);
  const s = r.stocks[0];
  assert.equal(s.isin, "INE591G01025"); assert.equal(s.nse_symbol, "COFORGE"); assert.equal(s.the_ipt.quarter, "Q4 FY26"); assert.equal(s.the_ipt.ipt_price, 1168.8);
  assert.deepEqual(s.the_ipt.ebitda_margin_pct, [19.7, 15.5]); assert.deepEqual(s.the_ipt.rbp_strong, { price: 1422.8, date: "2026-05-26", psc_session: 15, lead_pts: 12.1 });
  assert.equal(s.ipots.length, 2); assert.equal(s.pfrf.score, 88.62); assert.equal(s.pfrf.stars, 4); assert.equal(s.latest_close.price, 2268.5);
  assert.equal(checkStock(s).ok, true);
});

test("a sheet with other heading wording, a title row above it, blank and total rows", () => {
  const rows = [["IMB final buy list"], [], ["Scrip", "Company Name", "IPT Qtr", "Price at IPT", "IPT Date", "Grade", "CMP", "PFRF V16"],
    ["TCS", "Tata Consultancy", "Q2FY27", "3,450.50", "20/10/2026", 4, 3600, 82.1], ["", "", "", "", "", "", "", ""], ["Total", "", "", "", "", "", "", ""]];
  const r = fromRows(rows);
  assert.equal(r.stocks.length, 1); const s = r.stocks[0];
  assert.equal(s.nse_symbol, "TCS"); assert.equal(s.the_ipt.quarter, "Q2 FY27"); assert.equal(s.the_ipt.ipt_price, 3450.5); assert.equal(s.the_ipt.ipt_price_date, "2026-10-20");
  assert.equal(s.pfrf.stars, 3); assert.equal(s.latest_close.price, 3600);
  assert.equal(fromRows([["a", "b"], [1, 2]]), null);
});

test("PDF-style text: label: value blocks, one per company", () => {
  const text = `Coforge Ltd
ISIN: INE591G01025
NSE Symbol: COFORGE
IPT Quarter: Q4 FY26
IPT Price: 1,168.80
IPT Date: 05-May-2026
IPT Grade: 5/5
PFRF Score: 88.62
IPOTS: Q1 FY27: 49.9% 1★; Q2 FY27: 54.8% 1★

Persistent Systems
ISIN: INE262H01021
Symbol: PERSISTENT
IPT Quarter: Q3 FY27
IPT Price: 5100
IPT Date: 2026-11-10
Mystery Field: 7`;
  const r = fromText(text);
  assert.equal(r.format, "text"); assert.equal(r.stocks.length, 2);
  assert.equal(r.stocks[0].company_name, "Coforge Ltd"); assert.equal(r.stocks[0].the_ipt.ipt_price, 1168.8); assert.equal(r.stocks[0].ipots.length, 2);
  assert.equal(r.stocks[1].nse_symbol, "PERSISTENT"); assert.equal(r.stocks[1].the_ipt.quarter, "Q3 FY27");
  assert.ok(r.unknown.includes("Mystery Field"));
});

test("PDF-style text that is a table (columns split by runs of spaces)", () => {
  const text = `Final buy list
ISIN            Symbol     IPT Quarter   IPT Price   IPT Date
INE591G01025    COFORGE    Q4 FY26       1168.80     05-May-2026
INE262H01021    PERSISTENT  Q3 FY27       5100        10-Nov-2026`;
  const r = fromText(text);
  assert.equal(r.format, "table"); assert.equal(r.stocks.length, 2); assert.equal(r.stocks[1].the_ipt.ipt_price, 5100);
});

test("merge fills blanks across files without overwriting; the report names what is missing", () => {
  const a = { isin: "INE591G01025", nse_symbol: "COFORGE", the_ipt: { quarter: "Q4 FY26" } };
  const b = { isin: "INE591G01025", the_ipt: { quarter: "WRONG", ipt_price: 1168.8 }, pfrf: { score: 88, stars: 4 } };
  const m = mergeStocks([a, b]);
  assert.equal(m.length, 1); assert.equal(m[0].the_ipt.quarter, "Q4 FY26"); assert.equal(m[0].the_ipt.ipt_price, 1168.8); assert.equal(m[0].pfrf.score, 88);
  const rep = reportFor([{ nse_symbol: "X" }, m[0]]);
  assert.equal(rep[0].ok, false); assert.ok(rep[0].missing.length >= 1); assert.equal(rep[1].ok, true);
  assert.equal(fieldOf("Price at IPT"), "ipt_price");
});

test("headings with a unit or a model version are read; a number in the symbol column is a BSE code; computed columns are not reported as unknown (Sir's V7 buy list)", () => {
  const rows = [["Current Holdings"], ["A", "B", null, "C"], ["#", "Company", "Symbol", "IPT Qtr", "IPT Price (Rs)", "IPT Date", "RBP Strong (Rs)", "RBP Strong Date", "CMP", "% Change from IPT", "30% CAGR Target", "% Of TORD", "TORD Stars", "PFRF V16 Score", "PFRF V16 Stars", "ISIN"],
    ["8", "Titan Biotech", "524717", "Q1 FY27", "313.24", "13 Aug 2026", "348.16", "03 Sep 2026", "367.65", 0.17, 1163, 0.31, "3", "97.28", "5", "INE150C01029"]];
  const r = fromRows(rows); assert.equal(r.stocks.length, 1); assert.deepEqual(r.unknown, []);
  const s = r.stocks[0]; assert.equal(s.bse_code, "524717"); assert.equal(s.nse_symbol, undefined); assert.equal(s.the_ipt.ipt_price, 313.24); assert.equal(s.the_ipt.rbp_strong.price, 348.16); assert.equal(s.pfrf.score, 97.28); assert.equal(s.latest_close.price, 367.65);
});
