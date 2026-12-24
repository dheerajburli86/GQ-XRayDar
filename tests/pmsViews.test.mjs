import test from "node:test";
import assert from "node:assert/strict";
import { createPms } from "../server/lib/pmsBackend.mjs";
import { memoryStore } from "../server/lib/pmsStore.mjs";

test("approvals, reconciliation and before / after fee views run on a new portfolio", async () => {
  const svc = createPms({ store: memoryStore(), now: () => new Date("2026-12-18T10:00:00Z"), log() {} }), user = { id: "u1", role: "admin" };
  const made = await svc.createPortfolio(user, { name: "T", base_currency: "INR" }), id = made.id || made.portfolio.id;
  assert.ok(Array.isArray(await svc.waiting(user)));
  await svc.reconcile(user, id, { kind: "POSITIONS", external: [{ account: "ALL", instrument_id: "XYZ", quantity: "5" }] });
  const r = await svc.reconView(user, id); assert.equal(r.runs.length, 1); assert.equal(r.exceptions[0].kind, "MISSING_INTERNAL");
  const g = await svc.grossNet(user, id); assert.equal(g.gross, null);
});

test("an account added to a portfolio is listed for it", async () => {
  const svc = createPms({ store: memoryStore(), now: () => new Date("2026-12-18T10:00:00Z"), log() {} }), user = { id: "u1", role: "admin" };
  const p = await svc.createPortfolio(user, { name: "T", base_currency: "INR" });
  await svc.addAccount(user, p.id, { name: "Main", cash_currencies: ["INR"] });
  assert.deepEqual((await svc.listAccounts(user, p.id)).map((a) => a.name), ["Main"]);
});

test("return before and after the management fee, from two approved NAVs", async () => {
  let clock = "2026-12-18T10:00:00Z";
  const svc = createPms({ store: memoryStore(), now: () => new Date(clock), log() {} }), maker = { id: "maker", role: "analyst" }, checker = { id: "checker", role: "analyst" };
  const p = await svc.createPortfolio(maker, { name: "Fees", base_currency: "INR" });
  await svc.grant(maker, p.id, { user_id: "checker", level: "APPROVE" });
  const acc = await svc.addAccount(maker, p.id, { name: "Main", cash_currencies: ["INR"] });
  await svc.submitTransaction(maker, { portfolio_id: p.id, transaction_type: "DEPOSIT", account_id: acc.id, trade_date: "2026-12-01", amount: "1000000", currency: "INR", source_system: "BROKER", source_transaction_id: "D1" });
  await svc.setFeeSchedule(maker, p.id, { mgmt_pct: "0.02", effective_from: "2026-12-01" });
  for (const d of ["2026-12-02", "2026-12-12"]) { const { run } = await svc.runNav(maker, p.id, d); await svc.submitNav(maker, run.id); await svc.approveNav(checker, run.id); }
  assert.equal((await svc.accrueFees(maker, p.id, "2026-12-12")).accrued_days, 1);
  const g = await svc.grossNet(maker, p.id, "2026-12-12");
  // cash only, so the return before fees is nil and the fee (2% a year for 10 days, about 0.055%) is the whole difference
  assert.ok(Math.abs(g.gross) < 1e-9, String(g.gross)); assert.ok(g.net < 0 && g.net > -0.001, String(g.net)); assert.ok(Math.abs(g.cost - (g.gross - g.net)) < 1e-9);
});
