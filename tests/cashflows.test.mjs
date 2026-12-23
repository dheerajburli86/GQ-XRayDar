import { test } from "node:test";
import assert from "node:assert/strict";
import { makeCashTx, parseCashFlows, rejectedCsv, restateCash, cashTotals } from "../engine/cashflows.js";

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

test("changing the portfolio's currency converts deposits at their own date and changing back is exact", () => {
  const txs = [{ id: 1, date: "2026-01-05", type: "cash_in", amount: 100000 }, { id: 2, date: "2026-06-01", type: "cash_in", amount: 84500, ccy: "USD", orig: 1000, rate: 84.5 }, { id: 3, date: "2026-06-02", type: "buy", qty: 1, price: 5, ref: "s:x" }];
  const usd = restateCash(txs, "INR", "USD", (c, d) => (c === "INR" ? (d < "2026-03" ? 1 / 80 : 1 / 90) : null));
  assert.deepEqual(usd.missing, []);
  assert.equal(usd.txs[0].amount, 1250); assert.equal(usd.txs[0].ccy, "INR"); assert.equal(usd.txs[0].orig, 100000);
  assert.equal(usd.txs[1].amount, 1000); assert.equal(usd.txs[1].ccy, undefined);
  assert.equal(usd.txs[2], txs[2]);
  const back = restateCash(usd.txs, "USD", "INR", () => 999);
  assert.equal(back.txs[0].amount, 100000); assert.equal(back.txs[1].amount, 84500); assert.equal(back.txs[1].rate, 84.5); // the typed rate, not 999
});
test("no rate = reported, and the row is left as it was", () => {
  const r = restateCash([{ date: "2026-01-05", type: "cash_in", amount: 5 }], "INR", "AED", () => null);
  assert.deepEqual(r.missing, ["INR"]); assert.equal(r.txs[0].amount, 5);
});
test("deposits and withdrawals add up per currency and in the base currency", () => {
  const t = cashTotals([{ type: "cash_in", amount: 84500, ccy: "USD", orig: 1000 }, { type: "cash_in", amount: 100 }, { type: "cash_out", amount: 8450, ccy: "USD", orig: 100 }, { type: "fee", amount: 3 }], "INR");
  assert.equal(t.netBase, 84600 - 8450); assert.deepEqual(t.byCurrency[0], { currency: "USD", in: 1000, out: 100, inBase: 84500, outBase: 8450 });
});
test("one file can fill several portfolios, each in its own currency", () => {
  const f = "Date,Portfolio,Type,Currency,Amount\n2026-12-01,P,Deposit,USD,10\n2026-12-01,Fund B,Deposit,USD,10\n2026-12-01,Nope,Deposit,USD,10\n2026-12-01,,Deposit,,7";
  const r = parseCashFlows(f, { portfolioName: "P", portfolios: [{ id: "p", name: "P", base: "INR", existing: [], fxAt: () => 90 }, { id: "b", name: "Fund B", base: "USD", existing: [], fxAt: () => null }] });
  assert.deepEqual(r.accepted.map((x) => [x.pfId, x.amount]), [["p", 900], ["b", 10], ["p", 7]]);
  assert.match(r.rejected[0].why, /no portfolio is called “Nope”/);
});
