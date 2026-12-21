import { test } from "node:test";
import assert from "node:assert/strict";
import { makeCashTx, parseCashFlows, rejectedCsv } from "../engine/cashflows.js";

test("a foreign deposit keeps the original amount and rate, and books base money", () => {
  const { tx } = makeCashTx({ date: "2026-12-05", type: "cash_in", amount: 1000, ccy: "usd", base: "INR", rate: 84.5 });
  assert.equal(tx.amount, 84500); assert.equal(tx.ccy, "USD"); assert.equal(tx.orig, 1000); assert.equal(tx.rate, 84.5);
  const same = makeCashTx({ date: "2026-12-05", type: "cash_out", amount: 5, base: "INR" }).tx;
  assert.equal(same.ccy, undefined); assert.equal(same.amount, 5);
});
test("a foreign amount with no rate is refused, never booked at 1", () => {
  assert.match(makeCashTx({ date: "2026-12-05", type: "cash_in", amount: 10, ccy: "EUR", base: "INR" }).error, /no exchange rate/);
});
const csv = `Transaction Date,Portfolio Name,Transaction Type,Currency,Amount,Exchange Rate,Remarks
2026-12-01,P,Deposit,INR,100000,,Open
2026-12-05,P,Deposit,USD,1000,,Wire
2026-12-05,P,Deposit,USD,1000,,Wire
2026-12-06,Other,Deposit,INR,1,,
31/13/2026,P,Deposit,INR,1,,
2026-12-07,P,Transfer,INR,1,,
2026-12-08,P,Withdrawal,INR,abc,,
2026-12-09,P,Withdrawal,EUR,10,,`;
test("import: accepted and rejected are separate, with reasons, duplicates and filled rates", () => {
  const r = parseCashFlows(csv, { base: "INR", portfolioName: "P", fxAt: (c) => (c === "USD" ? 84 : null) });
  assert.equal(r.accepted.length, 2);
  assert.equal(r.accepted[1].amount, 84000); assert.equal(r.accepted[1].rateFrom, "stored rate for that date");
  const why = r.rejected.map((x) => x.why).join("|");
  for (const w of ["duplicate", "is not “P”", "date", "Deposit or Withdrawal", "not a number", "no exchange rate for EUR"]) assert.ok(why.includes(w), w);
  assert.equal(r.rejected.length, 6);
  assert.match(rejectedCsv(r.rejected), /^row,reason,original line/);
});
test("import: an existing identical transaction is a duplicate; a missing column is reported", () => {
  const ex = [{ date: "2026-12-01", type: "cash_in", amount: 100000, note: "Open" }];
  assert.equal(parseCashFlows(csv, { base: "INR", portfolioName: "P", existing: ex, fxAt: () => 84 }).accepted.length, 2);
  assert.match(parseCashFlows("a,b\n1,2", {}).error, /missing column/);
});
