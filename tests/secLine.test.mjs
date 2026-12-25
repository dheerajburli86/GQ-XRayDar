import test from "node:test";
import assert from "node:assert/strict";
import { secLine, contextsOf, noLineReason } from "../engine/secLine.js";
import { createSecFilings } from "../server/lib/secFilings.mjs";
const ctx = (id, a, b, seg = "") => `<xbrli:context id="${id}"><xbrli:entity><xbrli:identifier scheme="x">1</xbrli:identifier>${seg}</xbrli:entity><xbrli:period>${a ? `<xbrli:startDate>${a}</xbrli:startDate><xbrli:endDate>${b}</xbrli:endDate>` : `<xbrli:instant>${b}</xbrli:instant>`}</xbrli:period></xbrli:context>`;
const fx = (name, c, t, x = "") => `<ix:nonFraction unitRef="usd" contextRef="${c}" decimals="-6" name="us-gaap:${name}" scale="6" ${x}>${t}</ix:nonFraction>`;
const HTML = `${ctx("y", "2025-09-28", "2026-09-26")}${ctx("p", "2024-09-29", "2025-09-27")}${ctx("s", "2025-09-28", "2026-09-26", "<xbrli:segment><a/></xbrli:segment>")}${ctx("q", "2026-06-28", "2026-09-26")}${ctx("i", null, "2026-09-26")}
<p>Sales were ${fx("Revenues", "y", "500", 'id="text"')} this year</p>
<table><tr><td>Products</td><td>$</td><td>${fx("Revenues", "s", "500", 'id="seg"')}</td></tr></table>
<table><tr><td>Year</td><td>2026</td><td>2025</td></tr><tr><td>Total net sales</td><td>$</td><td>${fx("Revenues", "y", "500", 'id="f-1"')}</td><td>$</td><td>${fx("Revenues", "p", "450", 'id="f-2"')}</td></tr><tr><td>Net loss</td><td>(</td><td>${fx("NetIncomeLoss", "y", "12", 'id="f-3" sign="-"')}</td><td>)</td></tr><tr><td>Payments for equipment</td><td>${fx("PaymentsToAcquirePropertyPlantAndEquipment", "y", "1,234", 'id="f-4"')}</td></tr><tr><td>Total assets</td><td>${fx("Assets", "i", "9,000", 'id="f-5"')}</td></tr></table>`;
test("a figure is found by concept, period and value, in the statement's own table", () => {
  const h = secLine(HTML, { key: "revenue", value: 500e6, end: "2026-09-26", period: "annual" });
  assert.equal(h.id, "f-1"); assert.deepEqual(h.rows[h.row], ["Total net sales", "$500", "$450"]); // not the sentence, not the segment
  assert.equal(secLine(HTML, { key: "revenue", value: 450e6, end: "2025-09-27", period: "annual" }).id, "f-2");
});
test("minus signs, payments and balance-sheet dates are read as filed", () => {
  assert.equal(secLine(HTML, { key: "netIncome", value: -12e6, end: "2026-09-26", period: "annual" }).id, "f-3"); assert.equal(secLine(HTML, { key: "netIncome", value: 12e6, end: "2026-09-26", period: "annual" }), null);
  assert.equal(secLine(HTML, { key: "capitalExpenditure", value: -1234e6, end: "2026-09-26", period: "annual" }).id, "f-4"); assert.equal(secLine(HTML, { key: "totalAssets", value: 9000e6, end: "2026-09-26", period: "annual" }).id, "f-5");
});
test("no agreement, no pointer", () => {
  assert.equal(secLine(HTML, { key: "revenue", value: 510e6, end: "2026-09-26", period: "annual" }), null); assert.equal(secLine(HTML, { key: "revenue", value: 500e6, end: "2026-09-26", period: "quarter" }), null);
  assert.equal(secLine(HTML, { key: "ebitda", value: 1, end: "2026-09-26", period: "annual" }), null); assert.match(noLineReason("ebitda"), /worked out/); assert.ok(!contextsOf(HTML).has("s"));
});
test("the server finds the filing of the period and says why when there is none", async () => {
  const seen = []; const fetchImpl = async (u) => { seen.push(u); const t = /company_tickers/.test(u) ? JSON.stringify({ 0: { cik_str: 320193, ticker: "AAPL" } }) : /submissions/.test(u) ? JSON.stringify({ filings: { recent: { accessionNumber: ["0000320193-26-000026"], form: ["10-K"], reportDate: ["2026-09-26"], filingDate: ["2026-10-30"], primaryDocument: ["a.htm"] } } }) : HTML; return { ok: true, text: async () => t }; };
  const s = createSecFilings({ fetchImpl, log() {} }), r = await s.line({ symbol: "AAPL", key: "revenue", value: "500000000", end: "2026-09-27", period: "annual" });
  assert.equal(r.found, true); assert.equal(r.url, "https://www.sec.gov/Archives/edgar/data/320193/000032019326000026/a.htm#f-1"); assert.ok(seen.every((u) => /^https:\/\/(www|data)\.sec\.gov\//.test(u)));
  assert.match((await s.line({ symbol: "AAPL", key: "revenue", value: 1, end: "2026-09-26", period: "quarter" })).why, /fourth quarter/i); assert.equal((await s.line({ symbol: "ZZZ", key: "revenue", value: 1, end: "2026-09-26", period: "annual" })).found, false);
  await assert.rejects(s.line({ symbol: "AAPL", key: "revenue", value: "x", end: "2026-09-26", period: "annual" }), /not a figure/);
});
