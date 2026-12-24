import test from "node:test";
import assert from "node:assert/strict";
import { cellNumber, filingLines, filingRows, linesBehind } from "../engine/filingLine.js";
import { sectorKpis } from "../engine/sectorKpis.js";
const row = (...c) => `<tr>${c.map((x) => `<td class="a">${x}</td>`).join("")}</tr>`, html = `<html><head><title>x</title></head><body><table><tr><th>Amount in (Lakhs)</th></tr>${row("", "Revenue from operations", "73,18,800.00", "1,45,46,300.00")}${row("", "Other income", "1,33,700.00", "2,90,500.00")}${row("(e)", "Finance costs", "25,200.00", "1")}${row("(f)", "Depreciation &amp; more", "1,26,200.00", "1")}${row("3", "Total profit before exceptional items and tax", "18,63,800.00", "1")}${row("16", "Total profit (loss) for period", "13,93,400.00", "1")}${row("", "Profit or loss, attributable to owners of parent", "13,88,400.00", "1")}${row("", "Basic earnings (loss) per share", "38.37", "75.27")}</table><script>steal()</script></body></html>`;
test("a figure is found by label and value, in the document's own unit", () => {
  const d = filingRows(html), l = filingLines(d, { rev: 73188, oi: 1337, int: 252, dep: 1262, pbe: 18638, own: 13884, pat: 13934, eps: 38.37 });
  assert.equal(d.unit, "Lakhs"); assert.ok(!JSON.stringify(d.rows).includes("steal")); assert.equal(d.rows[l.rev.row][1], "Revenue from operations"); assert.equal(l.rev.col, 2);
  assert.equal(d.rows[linesBehind(l, "profit")[0].row][1], "Profit or loss, attributable to owners of parent"); assert.equal(linesBehind(l, "op").length, 4); assert.equal(d.rows[linesBehind(l, "eps")[0].row][2], "38.37");
});
test("a figure that is not in the document points at nothing", () => { const l = filingLines(filingRows(html), { rev: 99999, eps: 1.2 }); assert.equal(l.rev, undefined); assert.deepEqual(linesBehind(l, "eps"), []); });
test("numbers in cells", () => { assert.equal(cellNumber("(1,900.00)"), -1900); assert.equal(cellNumber("01-07-2026"), null); assert.equal(cellNumber(""), null); });
test("raw material cost is a share of sales, and a service company has none", () => {
  const t = (n, v) => `<in-capmkt:${n} contextRef="OneD" unitRef="INR" decimals="0">${v}</in-capmkt:${n}>`, f = (m, b, i) => sectorKpis(t("RevenueFromOperations", 533555e6) + t("CostOfMaterialsConsumed", m) + t("PurchasesOfStockInTrade", b) + t("ChangesInInventoriesOfFinishedGoodsWorkInProgressAndStockInTrade", i), "INDAS");
  assert.equal(f(374885e6, 59410e6, -28392e6).find((x) => x.key === "mat").value.toFixed(4), "0.7608"); assert.deepEqual(f(0, 0, 0), []);
});
