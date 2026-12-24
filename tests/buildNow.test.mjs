// Features built 24 Dec 2026 (evening) from data already held.
import test from "node:test";
import assert from "node:assert/strict";
import { shareView, changeView } from "../engine/statementView.js";
import { rupeesIn, isCapex, impactOf, kindOfFiling } from "../engine/filingRank.js";
import { sectorResults, quartersOf } from "../engine/sectorResults.js";
import { MORE_SCANS, packScreen, unpackScreen } from "../engine/scanMore.js";
import { LIST_PRESETS } from "../engine/indicatorCatalog.js";
import { FIELD, OPS } from "../engine/fields.js";
import { rollingReturns, goalPlan } from "../engine/mutualFunds.js";
import { earningsDensity } from "../engine/fundCharts.js";
import { redFlags, healthSummary } from "../engine/redFlags.js";

const t = { columns: ["FY24", "FY25", "TTM"], rows: [{ label: "Sales", values: ["1,000", "1,200", "1,300"] }, { label: "Expenses", values: ["800", "900", null] }, { label: "OPM %", values: ["20%", "25%", "26%"] }, { label: "Net Profit", values: ["-50", "50", "60"] }] };
test("a statement as a share of sales, and as change on the year", () => {
  const s = shareView(t, ["Sales"]);
  assert.deepEqual(s.rows.map((r) => r.label), ["Sales", "Expenses", "Net Profit"]);
  assert.deepEqual(s.rows[1].values, ["80.0%", "75.0%", null]);
  const c = changeView(t);
  assert.deepEqual(c.columns, ["FY25"]); assert.deepEqual(c.rows.map((r) => r.values[0]), ["+20.0%", "+12.5%", "+200.0%"]);
  assert.equal(shareView(t, ["Total Assets"]), null);
});
test("the rupee amount in a filing is read only with its sign and unit", () => {
  assert.equal(rupeesIn("order worth Rs. 1,234.50 crore from NHAI"), 1234.5); assert.equal(rupeesIn("₹ 45 Lakhs"), 0.45); assert.equal(rupeesIn("INR 2.5 billion"), 250);
  assert.equal(rupeesIn("value of Rs 4,50,00,000/-"), 4.5); assert.equal(rupeesIn("face value Rs. 10 each"), null); assert.equal(rupeesIn("4,200,000 equity shares in 2025"), null); assert.equal(rupeesIn("over Rs 9,292-crore cash splitting"), 9292); assert.equal(rupeesIn("amounting to Rs. 1,867.69 Cr. approx."), 1867.69); assert.equal(rupeesIn("Rs. 3,35,00,00,000 /- (Rupees Three Hundred"), 335); assert.equal(rupeesIn("Rs 5 crore and Rs 80 crore"), 80);
});
test("impact is about size and rarity; a tax order is not an order won", () => {
  assert.equal(impactOf({ cat: "Buyback", text: "" }).level, "High");
  const o = { cat: "Order won", text: "bagged an order of Rs 100 crore" };
  assert.equal(impactOf(o, 1000).level, "High"); assert.equal(impactOf(o, 50000).level, "Medium"); assert.equal(impactOf(o).level, "Medium"); assert.equal(impactOf({ cat: "Other", text: "Intimation" }).level, "Low");
  assert.equal(kindOfFiling({ cat: "Order won", text: "SHREE CEMENT LIMITED has informed the Exchange about Company has received GST Demand Order from the Deputy Commissioner" }), "Risk / legal");
  assert.equal(kindOfFiling({ cat: "Order won", text: "Letter of Award from Ministry of External Affairs" }), "Order won");
  assert.equal(impactOf({ cat: "Other", text: "there is no default on interest" }).level, "Low"); assert.equal(impactOf({ cat: "Other", text: "Company defaulted on its loan" }).level, "High");
  assert.ok(isCapex("about commissioning of additional capacity")); assert.ok(!isCapex("achievement of CMMI Maturity Level 3 (ML3) Appraisal")); assert.ok(isCapex("about Capacity addition")); assert.ok(isCapex("setting up a greenfield plant")); assert.ok(!isCapex("Intimation of board meeting"));
});
test("a sector adds up the same companies this year and last", () => {
  const row = (symbol, s, pat, patY, revenue, revY, qe = "2026-09-30") => ({ symbol, s, qe, card: { pat, patY, revenue, revY } });
  const rows = [row("A", "IT", 120, 100, 1000, 900), row("B", "IT", 40, 50, 500, 500), row("C", "IT", 30, null, 300, null), row("D", "Bank", 5, -5, 50, 40), row("E", "IT", 1, 1, 1, 1, "2026-06-30")];
  const out = sectorResults(rows, "2026-09-30", (r) => r.s), it = out[0];
  assert.deepEqual([it.sector, it.filed, it.compared, it.pat, it.patYoY, it.revYoY, it.upPct, it.best.r.symbol, it.worst.r.symbol], ["IT", 3, 2, 160, 6.7, 7.1, 50, "A", "B"]);
  assert.deepEqual(quartersOf(rows).map((x) => x.n), [4, 1]);
});
test("every ready-made scan uses real fields, operators and values, once", () => {
  const all = [...MORE_SCANS, ...LIST_PRESETS]; assert.equal(new Set(all.map((s) => s.name)).size, all.length);
  for (const s of MORE_SCANS) for (const c of s.conditions) { const f = FIELD[c.field]; assert.ok(f, `${s.name}: ${c.field}`); assert.ok(OPS[f.type].includes(c.op), `${s.name}: ${c.op} on ${f.type}`); if (f.values && c.op === "is") assert.ok(f.values.includes(c.value), `${s.name}: ${c.value}`); assert.notEqual(f.group, "GLOCOM"); }
  assert.ok(MORE_SCANS.length + 27 + LIST_PRESETS.length >= 100, String(MORE_SCANS.length));
  assert.ok(!MORE_SCANS.some((s) => /\b(buy|sell|hold)\b/i.test(s.name)));
});
test("a screen survives a link; anything unknown in the link is dropped", () => {
  const s = { name: "Mine", match: "any", scope: { country: "India" }, conditions: [{ field: "roe", op: ">=", value: 20 }, { field: "pe", op: "between", value: 5, value2: 15 }] };
  assert.deepEqual(unpackScreen(packScreen(s)), s);
  assert.equal(unpackScreen("{bad"), null); assert.equal(unpackScreen(JSON.stringify({ c: [["constructor", ">=", 1], ["roe", "drop", 1]] })), null);
});
test("rolling returns look at every start month", () => {
  const pts = []; for (let i = 0; i < 48; i++) pts.push({ d: new Date(Date.UTC(2020, i + 1, 0)).toISOString().slice(0, 10), nav: 100 * 1.01 ** i });
  const r = rollingReturns(pts, 1); assert.equal(r.windows, 36); assert.ok(Math.abs(r.middle - 12.6825) < 1e-3 && Math.abs(r.worst.r - r.best.r) < 1e-9); assert.equal(r.positive, 100); assert.equal(rollingReturns(pts, 5), null);
});
test("the goal plan pays for itself", () => {
  const g = goalPlan({ target: 1e6, years: 10, rate: 12, saved: 50000, inflation: 6 }), i = 1.12 ** (1 / 12) - 1;
  let v = 50000; for (let k = 0; k < 120; k++) v = (v + g.monthly) * (1 + i);
  assert.ok(Math.abs(v - 1e6 * 1.06 ** 10) < 1); assert.equal(goalPlan({ target: 1000, years: 1, rate: 0, saved: 2000 }).monthly, 0); assert.ok(Math.abs(goalPlan({ target: 1200, years: 1, rate: 0 }).monthly - 100) < 1e-9);
});
test("the added checks, and the two plain lists", () => {
  const P = ["2023-03-31", "2024-03-31", "2025-03-31", "2026-03-31"], m = { revenue: [100, 110, 120, 90], opProfit: [20, 22, 24, 9], interest: [2, 2, 2, 6], debt: [10, 10, 10, 40], equity: [50, 55, 60, 60] };
  const of = (l, k) => l.find((x) => x.key === k).status, l = redFlags({ fs: { annual: { periods: P, m } } });
  for (const k of ["cover", "debtJump", "sales", "margin"]) assert.equal(of(l, k), "flag", k);
  const b = redFlags({ fs: { lender: true, annual: { periods: P, m } } }); for (const k of ["cover", "debtJump", "margin"]) assert.equal(of(b, k), "na", k);
  assert.equal(l.length, 10); const h = healthSummary(l); assert.equal(h.good.length + h.look.length, l.filter((x) => x.status !== "na").length);
});
test("the results grid can keep Saturdays", () => {
  const d = ["2026-12-26", "2026-12-28"]; assert.equal(earningsDensity(d, "2026-12-24").total, 1); const g = earningsDensity(d, "2026-12-24", 8, 7); assert.equal(g.total, 2); assert.equal(g.grid[0].days[5], 1); assert.equal(g.grid[0].dates[6], "2026-12-27");
});
