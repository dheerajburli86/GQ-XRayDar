import { test } from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { jsPDF } from "jspdf";
import { ingestDocuments, pdfLayoutText } from "../server/lib/grirIngest.mjs";
import { templateCsv } from "../engine/grirIngest.js";

const b64 = (buf) => Buffer.from(buf).toString("base64");
const file = (name, type, buf) => ({ name, type, data: b64(buf) });

test("an Excel file (title row, other headings, a date cell) is read, every sheet tried", async () => {
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet("Notes").addRow(["nothing useful here"]);
  const ws = wb.addWorksheet("Buy list");
  ws.addRow(["IMB final buy list"]); ws.addRow([]);
  ws.addRow(["Scrip", "Company", "IPT Qtr", "Price at IPT", "IPT Date", "Grade", "PFRF V16"]);
  ws.addRow(["TCS", "Tata Consultancy", "Q2FY27", 3450.5, new Date(Date.UTC(2026, 9, 20)), 4, 82.1]);
  const r = await ingestDocuments({ files: [file("buy.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", await wb.xlsx.writeBuffer())] });
  assert.equal(r.stocks.length, 1); assert.equal(r.stocks[0].the_ipt.ipt_price_date, "2026-10-20"); assert.equal(r.stocks[0].pfrf.stars, 3);
  assert.equal(r.report[0].ok, true);
});

test("a CSV in the template layout, and JSON, and a file that holds nothing useful", async () => {
  const r = await ingestDocuments({ files: [file("t.csv", "text/csv", Buffer.from(templateCsv())), file("junk.txt", "text/plain", Buffer.from("hello world")), file("p.png", "image/png", Buffer.from("x"))] });
  assert.equal(r.stocks.length, 1); assert.equal(r.stocks[0].nse_symbol, "COFORGE");
  assert.equal(r.files.filter((f) => f.error).length, 2);
  await assert.rejects(() => ingestDocuments({}), /send files/);
});

test("a PDF table keeps its columns, so it is read as a table", async () => {
  const doc = new jsPDF({ orientation: "landscape" });
  const cols = [["ISIN", 10], ["Symbol", 55], ["IPT Quarter", 90], ["IPT Price", 130], ["IPT Date", 165]];
  const rows = [["INE591G01025", "COFORGE", "Q4 FY26", "1168.80", "05-May-2026"], ["INE262H01021", "PERSISTENT", "Q3 FY27", "5100", "10-Nov-2026"]];
  doc.setFontSize(10);
  cols.forEach(([t, x]) => doc.text(t, x, 20)); rows.forEach((row, i) => row.forEach((t, j) => doc.text(t, cols[j][1], 30 + i * 8)));
  const buf = Buffer.from(doc.output("arraybuffer"));
  assert.match(await pdfLayoutText(buf), /ISIN\s{2,}Symbol/);
  const r = await ingestDocuments({ files: [file("list.pdf", "application/pdf", buf)] });
  assert.equal(r.stocks.length, 2); assert.equal(r.stocks[1].the_ipt.ipt_price, 5100); assert.equal(r.files[0].read, "PDF table");
});
