import test from "node:test";
import assert from "node:assert/strict";
import { periodEnd, inDollars, pickLines } from "../engine/statementMoney.js";
import { missingSplits } from "../engine/missingSplits.js";
import { searchBusiness, queryTerms } from "../engine/businessSearch.js";
test("statements in dollars use each period's own rate and leave ratios alone", () => {
  assert.equal(periodEnd("Mar 2026"), "2026-03-31"); assert.equal(periodEnd("Sep 2025†"), "2025-09-30"); assert.equal(periodEnd("TTM"), null);
  const t = inDollars({ columns: ["Mar 2025", "Mar 2026", "Mar 1999"], rows: [{ label: "Sales", values: ["1,000", "1,000", "5"] }, { label: "EPS in Rs", values: ["10", "10", "1"] }, { label: "OPM %", values: ["20%", "21%", ""] }] }, { dates: ["2025-03-28", "2026-03-31"], rate: [0.012, 0.01] });
  assert.deepEqual(t.rows[0].values, ["120", "100", ""]); assert.deepEqual(t.rows[1].values.slice(0, 2), ["0.12", "0.1"]); assert.deepEqual(t.rows[2].values, ["20%", "21%", ""]);
});
test("own statement: lines from different tables line up by period", () => {
  const r = pickLines({ a: { columns: ["Mar 2025", "Mar 2026"], rows: [{ label: "Sales", values: ["1", "2"] }] }, b: { columns: ["Mar 2026"], rows: [{ label: "Debt", values: ["9"] }] } }, ["a|Sales", "b|Debt", "b|Gone"]);
  assert.deepEqual(r.columns, ["Mar 2025", "Mar 2026"]); assert.deepEqual(r.rows[1].values, ["", "9"]); assert.equal(r.rows.length, 2);
});
test("a bonus while the stock was held and not booked is found, once", () => {
  const txs = [{ type: "buy", ref: "s:1", date: "2026-01-05", qty: 10, price: 100 }], acts = new Map([["s:1", [{ d: "2026-03-01", ratio: 2, note: "1 free for every 1 held" }, { d: "2025-01-01", ratio: 5 }, { d: "2027-01-01", ratio: 2 }]]]);
  const m = missingSplits(txs, acts, "2026-12-24"); assert.equal(m.length, 1); assert.deepEqual([m[0].before, m[0].after], [10, 20]);
  assert.equal(missingSplits([...txs, { type: "split", ref: "s:1", date: "2026-03-02", ratio: 2 }], acts, "2026-12-24").length, 0);
});
test("business search needs every word and knows common synonyms", () => {
  const docs = [["1", "Makes radar systems for the defence sector."], ["2", "Retail chain of footwear."], ["3", "Military radar and avionics."]].map(([id, text]) => ({ id, text, low: text.toLowerCase() }));
  assert.deepEqual(searchBusiness(docs, "companies that make defence radars").map((x) => x.id).sort(), ["1", "3"]);
  assert.deepEqual(searchBusiness(docs, "shoes").map((x) => x.id), ["2"]); assert.equal(queryTerms("companies in india").length, 0);
});
import { peopleChange, peopleSummary } from "../engine/peopleChanges.js";
import { THEMES, GROUPS } from "../engine/themes.js";
test("auditor, board and manager changes are read from the filing's topic", () => {
  assert.deepEqual(peopleChange("Change in Auditors", "X has informed regarding Change in Auditors"), { kind: "Auditor", move: "Changed" });
  assert.deepEqual(peopleChange("Resignation of Director/KMP/SMP", "resignation"), { kind: "Top manager", move: "Left" });
  assert.equal(peopleChange("Press Release", "new plant"), null); assert.equal(peopleChange("Credit Rating", "rating"), null);
  assert.equal(peopleSummary([{ symbol: "A", move: "Left", kind: "Director", at: "1" }, { symbol: "B", move: "Changed", kind: "Auditor", at: "1" }]).length, 1);
  assert.ok(THEMES.length > 15 && GROUPS.every((g) => g.symbols.length > 1));
});
test("statement column labels of every shape give the period's last day", () => {
  assert.equal(periodEnd("Sep 23"), "2023-09-30"); assert.equal(periodEnd("FY26"), "2026-03-31"); assert.equal(periodEnd("Mar 2026 (15m)"), "2026-03-31");
  assert.equal(periodEnd("Jun 26†"), "2026-06-30"); assert.equal(periodEnd("TTM"), null);
});
