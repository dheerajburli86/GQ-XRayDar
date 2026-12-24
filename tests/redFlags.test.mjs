import test from "node:test";
import assert from "node:assert/strict";
import { redFlags, redFlagSummary } from "../engine/redFlags.js";

const fs = (o) => ({ unit: "₹ crore", annual: { periods: ["2022-03-31", "2023-03-31", "2024-03-31", "2025-03-31"], m: o } });
const by = (l, k) => l.find((x) => x.key === k);

test("good company: every rule passes", () => {
  const f = fs({ netProfit: [10, 12, 14, 16], cfo: [11, 12, 15, 16], otherIncome: [1, 1, 1, 1], pbt: [14, 16, 18, 21], debt: [5, 5, 5, 5], equity: [50, 60, 70, 80], revenue: [80, 90, 100, 115], opProfit: [16, 18, 20, 23], interest: [1, 1, 1, 1], fcf: [8, 9, 10, 11], dividends: [2, 2, 3, 3], shareIssue: [0, 0, 0, 0], receivables: [10, 11, 12, 14], contingent: [0, 0, 5, 5] });
  const h = { columns: ["Mar 25", "Jun 25"], rows: [{ label: "Pledged % of promoter shares", values: ["0.00%", "0.00%"] }, { label: "Promoter holding %", values: ["60.00%", "59.50%"] }] };
  const r = redFlags({ fs: f, holding: h, filings: [{ at: "2026-01-01", topic: "Change in Auditors", text: "x" }] });
  assert.deepEqual(r.map((x) => x.status), Array(19).fill("ok"));
  assert.equal(redFlagSummary(r).flags, 0);
});

test("weak cash, big other income, pledge and promoter selling are flagged with numbers", () => {
  const f = fs({ netProfit: [10, 12, 14, 16], cfo: [1, 2, -3, 1], otherIncome: [1, 1, 1, 9], pbt: [14, 16, 18, 20], debt: [100, 100, 100, 100], equity: [50, 50, 50, 50] });
  const h = { columns: ["Mar 24", "Jun 24", "Sep 24", "Dec 24"], rows: [{ label: "Pledged % of promoter shares", values: ["10.00%", "20.00%", "30.00%", "35.50%"] }, { label: "Promoter holding %", values: ["70.00%", "68.00%", "66.00%", "64.00%"] }] };
  const r = redFlags({ fs: f, holding: h });
  assert.equal(by(r, "cash").status, "flag"); assert.match(by(r, "cash").detail, /0\.\d\d×/);
  assert.equal(by(r, "other").status, "flag"); assert.match(by(r, "other").detail, /45%/);
  assert.equal(by(r, "debt").status, "flag");
  assert.equal(by(r, "pledge").status, "flag"); assert.match(by(r, "pledge").detail, /35\.5% .*Dec 24/);
  assert.equal(by(r, "promoter").status, "flag"); assert.match(by(r, "promoter").detail, /70\.0% to 64\.0%/);
});

test("missing inputs say not available, never a pass", () => {
  const r = redFlags({ fs: null, holding: null });
  assert.ok(r.every((x) => x.status === "na"));
  const f = redFlags({ fs: fs({ netProfit: [1, 2], cfo: [1, 2] }) });
  assert.equal(by(f, "cash").status, "na");
  assert.equal(by(f, "other").status, "na");
});
