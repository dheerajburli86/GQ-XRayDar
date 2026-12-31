// The Ventura back-office trade file. All rows here are made up.
import test from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { parseTradesCsv } from "../engine/portfolio.js";
import { xlsxToCsv } from "../server/lib/importer.mjs";
import { tradeResolver, splitNew } from "../server/lib/tradeResolve.mjs";

const secs = [["a", "AAA", "INE000A01011"], ["b", "BBB", "INE000B01019"]].map(([id, symbol, isin]) => ({ id, symbol, isin, name: symbol, universe: "india_stocks", country: "India", currency: "INR", assetClass: "Stock" }));
const HEAD = ["Client\nCode", "Client\nName", "BSECode", "Scrip\nName", "ISIN\nNumber", "Trade\nDate", "Contarct\nNumber", "Exchange", "Settlement\nType", "Market\nType", "Settlement\nNumber", "Series", "Type", "Quantity", "Gross\nRate", "Brokerage", "Gross\nBrokerage", "Net\nRate", "Other\nCharges", "Turnover\nCharges", "GST", "Stamp\nDuty", "STT\nCTT", "IPF", "Demat\nCharges", "SEBIFee", "Auction Charges", "Gross\nValue", "Value", "Terminal", "Bill\nNumber", "CP\nCode"];
const row = ({ client = "X1", s, isin, d = "2026-12-01", ex = "NSE Cash", side = "Bought", q, r, fees = 12.34 }) => { const g = q * r, brk = +(g * 0.001).toFixed(2), rest = +(fees - brk).toFixed(4);
  return [client, "SOMEBODY", 500000, s, isin, new Date(`${d}T00:00:00Z`), 1, ex, "Normal", "N", 1, "EQ", side, q, r, r * 0.001, brk, r * 1.001, 0, 0, rest, 0, 0, 0, 0, 0, 0, g, side === "Bought" ? g + fees : g - fees, "1", "EQ/1", "Z"]; };
const TOTAL = Array(32).fill(null); TOTAL[13] = 15; TOTAL[14] = 300; TOTAL[27] = 2100; TOTAL[28] = 2137;
const read = async (rows) => { const wb = new ExcelJS.Workbook(); wb.addWorksheet("Sheet").addRows([HEAD, ...rows, TOTAL]); return parseTradesCsv(await xlsxToCsv(Buffer.from(await wb.xlsx.writeBuffer())), tradeResolver(secs)); };

test("Ventura: gross rate as the price, every charge in the cost, the totals row left out", async () => {
  const r = await read([row({ s: "AAA", isin: "INE000A01011", q: 10, r: 100 }), row({ s: "BBB", isin: "INE000B01019", q: 5, r: 220, ex: "BSE Cash" }), row({ s: "AAA", isin: "INE000A01011", d: "2026-12-05", side: "Sold", q: 4, r: 110, fees: 5 })]);
  assert.equal(r.format, "ventura"); assert.equal(r.skipped, 0); assert.deepEqual(r.errors, []); assert.deepEqual(r.missing, []);
  assert.deepEqual(r.txs.map((t) => [t.date, t.type, t.ref, t.qty, t.price, t.fees]), [["2026-12-01", "buy", "s:a", 10, 100, 12.34], ["2026-12-01", "buy", "s:b", 5, 220, 12.34], ["2026-12-05", "sell", "s:a", 4, 110, 5]]);
  assert.equal(splitNew(r.txs, r.txs).fresh.length, 0, "the same file again adds nothing");
});
test("Ventura: F&O rows are left out and counted, an unknown stock is named, two clients are pointed out", async () => {
  const r = await read([row({ s: "AAA", isin: "INE000A01011", q: 1, r: 100 }), row({ s: "NIFTY", isin: "", ex: "NSE F&O", q: 65, r: 20 }), row({ client: "X2", s: "ZZZ", isin: "INE000Z01010", q: 1, r: 9 })]);
  assert.equal(r.txs.length, 1); assert.equal(r.skippedOther, 1); assert.deepEqual(r.missing, ["ZZZ"]); assert.match(r.errors[0], /2 clients/);
});
test("a stray inch mark in an ordinary CSV does not join its lines", () => {
  const r = parseTradesCsv('Date,Symbol,Type,Quantity,Price,Note\n2026-12-01,AAA,buy,1,10,5" pipe\n2026-12-02,AAA,buy,2,10,\n2026-12-03,AAA,buy,3,10,6" pipe', tradeResolver(secs));
  assert.equal(r.txs.length, 3);
});
