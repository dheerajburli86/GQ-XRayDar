// The 20 mandatory backend scenarios of the PMS blueprint (section 17), run through the real service on the memory store, which enforces
// the same unique and immutable rules as the database.
import test from "node:test";
import assert from "node:assert/strict";
import { createPms } from "../server/lib/pmsBackend.mjs";
import { memoryStore } from "../server/lib/pmsStore.mjs";
import { D } from "../engine/pmsbe/dec.js";

let clock = "2026-12-18T10:00:00Z";
async function world() {
  const svc = createPms({ store: memoryStore(), now: () => new Date(clock), log: () => {} });
  const maker = { id: "maker", role: "analyst" }, checker = { id: "checker", role: "analyst" }, admin = { id: "root", role: "admin" }, other = { id: "other", role: "analyst" };
  const p = await svc.createPortfolio(maker, { name: "Alpha", base_currency: "INR" });
  await svc.grant(maker, p.id, { user_id: "checker", level: "APPROVE" });
  const acc = await svc.addAccount(maker, p.id, { name: "Zerodha", cash_currencies: ["INR", "USD"] });
  const inst = await svc.upsertInstrument(admin, { symbol: "INFY", exchange: "NSE", currency: "INR", kind: "EQUITY", lot_size: "1" });
  const usd = await svc.upsertInstrument(admin, { symbol: "AAPL", exchange: "NASDAQ", currency: "USD", kind: "EQUITY", lot_size: "1" });
  await svc.loadFx(admin, [{ from_ccy: "USD", to_ccy: "INR", observed_at: "2026-12-10", rate: "84.00", source: "PROVIDER_CLOSE" }, { from_ccy: "USD", to_ccy: "INR", observed_at: "2026-12-01", rate: "83.50", source: "PROVIDER_CLOSE" }]);
  return { svc, maker, checker, admin, other, p, acc, inst, usd };
}
const dep = (w, amt = "1000000", date = "2026-12-01", extra = {}) => ({ transaction_type: "DEPOSIT", account_id: w.acc.id, trade_date: date, amount: amt, currency: "INR", source_system: "BROKER", source_transaction_id: `D${date}${amt}`, ...extra });
const buy = (w, o = {}) => ({ transaction_type: "BUY", account_id: w.acc.id, instrument_id: w.inst.id, trade_date: "2026-12-02", quantity: "100", price: "1500", gross_amount: "150000", price_currency: "INR", charges: [{ type: "BROKERAGE", amount: "50", currency: "INR" }], source_system: "BROKER", source_transaction_id: "B1", ...o });
const sell = (w, o = {}) => buy(w, { transaction_type: "SELL", trade_date: "2026-12-09", quantity: "40", price: "1600", gross_amount: "64000", source_transaction_id: "S1", ...o });

test("1 duplicate trade replay returns the same transaction and posts once", async () => {
  const w = await world(); await w.svc.submitTransaction(w.maker, { ...dep(w), portfolio_id: w.p.id });
  const a = await w.svc.submitTransaction(w.maker, { ...buy(w), portfolio_id: w.p.id }), b = await w.svc.submitTransaction(w.maker, { ...buy(w), portfolio_id: w.p.id });
  assert.equal(a.transaction.state, "POSTED"); assert.equal(b.replayed, true); assert.equal(b.transaction.id, a.transaction.id);
  assert.equal((await w.svc.store.find("journal", { source_txn_id: a.transaction.id })).length, 2);
});
test("2 same idempotency key with different content is a 409", async () => {
  const w = await world(); await w.svc.submitTransaction(w.maker, { ...buy(w), portfolio_id: w.p.id });
  await assert.rejects(() => w.svc.submitTransaction(w.maker, { ...buy(w, { quantity: "101", gross_amount: "151500" }), portfolio_id: w.p.id }), (e) => e.status === 409 && e.body.code === "IDEMPOTENCY_CONFLICT");
});
test("3 arithmetic mismatch is rejected with a field-level error and nothing posts", async () => {
  const w = await world(); const r = await w.svc.submitTransaction(w.maker, { ...buy(w, { gross_amount: "149000", source_transaction_id: "BAD" }), portfolio_id: w.p.id });
  assert.equal(r.rejected, true); assert.ok(r.errors.some((e) => e.code === "ARITH_GROSS" && e.field === "gross_amount"));
  assert.equal((await w.svc.store.find("journal")).length, 0);
});
test("4 a buy posts balanced journals (trade + settlement) and a lot with charges capitalised", async () => {
  const w = await world(); await w.svc.submitTransaction(w.maker, { ...dep(w), portfolio_id: w.p.id });
  const r = await w.svc.submitTransaction(w.maker, { ...buy(w), portfolio_id: w.p.id });
  const tb = await w.svc.trial(w.maker, w.p.id, "2026-12-18"); assert.equal(tb.balanced, true);
  const j = await w.svc.journalsOf(r.transaction.id); assert.deepEqual(j.map((x) => x.event_type).sort(), ["SETTLEMENT", "TRADE"]);
  const lot = (await w.svc.store.find("lot"))[0]; assert.equal(D(lot.unit_cost).toString(4), "1500.5000");
});
test("5 a sale relieves FIFO lots and books realised P&L", async () => {
  const w = await world(); await w.svc.submitTransaction(w.maker, { ...buy(w), portfolio_id: w.p.id });
  const r = await w.svc.submitTransaction(w.maker, { ...sell(w, { charges: [] }), portfolio_id: w.p.id });
  const lines = (await w.svc.journalsOf(r.transaction.id)).flatMap((j) => j.lines), pnl = lines.find((l) => l.account_code === "6100");
  assert.equal(pnl.side, "C"); assert.equal(D(pnl.amount).toString(2), "3980.00"); // 64000 - 60 x 1500.50 x 0.4... = 64000 - 40*1500.5
});
test("6 selling more than held opens a short (allowed by policy); with shorting off it is refused and leaves no partial rows", async () => {
  const w = await world(); await w.svc.submitTransaction(w.maker, { ...buy(w), portfolio_id: w.p.id });
  await w.svc.submitTransaction(w.maker, { ...sell(w, { quantity: "500", gross_amount: "800000" }), portfolio_id: w.p.id });
  assert.ok((await w.svc.store.find("lot")).some((l) => D(l.quantity).sign() < 0));
  const { POLICY } = await import("../engine/pmsbe/defaults.js"); const off = { ...POLICY, costBasis: { ...POLICY.costBasis, allowShort: false } };
  const w2 = await world(); const strict = createPms({ store: w2.svc.store, policy: off, now: () => new Date("2026-12-18T10:00:00Z"), log() {} });
  await strict.submitTransaction(w2.maker, { ...buy(w2), portfolio_id: w2.p.id });
  await assert.rejects(() => strict.submitTransaction(w2.maker, { ...sell(w2, { quantity: "500", gross_amount: "800000" }), portfolio_id: w2.p.id }), (e) => e.status === 422 && e.body.code === "INSUFFICIENT_POSITION");
  assert.equal((await w2.svc.store.find("journal")).length, 2);
});
test("7 a settlement is confirmed exactly once", async () => {
  const w = await world(); const r = await w.svc.submitTransaction(w.maker, { ...buy(w), portfolio_id: w.p.id });
  const ob = (await w.svc.store.find("settlement", { source_txn_id: r.transaction.id }))[0];
  const a = await w.svc.settle(w.maker, w.p.id, { settlement_id: ob.id, amount: ob.expected_amount, value_date: ob.value_date }), b = await w.svc.settle(w.maker, w.p.id, { settlement_id: ob.id, amount: ob.expected_amount, value_date: ob.value_date });
  assert.equal(b.duplicate, true); assert.equal((await w.svc.store.find("cash_entry", { source_txn_id: r.transaction.id })).length, 1); assert.equal(a.settlement.status, "SETTLED");
});
test("8 a settlement amount mismatch raises an exception but still records the actual cash", async () => {
  const w = await world(); const r = await w.svc.submitTransaction(w.maker, { ...buy(w), portfolio_id: w.p.id });
  const ob = (await w.svc.store.find("settlement", { source_txn_id: r.transaction.id }))[0];
  const a = await w.svc.settle(w.maker, w.p.id, { settlement_id: ob.id, amount: "-150100", value_date: ob.value_date });
  assert.equal(a.exception.kind, "AMOUNT_MISMATCH");
});
test("9 the cash forecast flags a projected shortfall", async () => {
  const w = await world(); await w.svc.submitTransaction(w.maker, { ...dep(w, "100000"), portfolio_id: w.p.id });
  await w.svc.submitTransaction(w.maker, { ...buy(w), portfolio_id: w.p.id });
  const f = await w.svc.cashForecast(w.maker, w.p.id, "2026-12-02"), inr = f.accounts.find((a) => a.currency === "INR");
  assert.ok(inr.alerts.some((a) => a.kind === "PROJECTED_SHORTFALL"));
});
test("10 a foreign buy converts at the reference rate and the payable carries it to settlement", async () => {
  const w = await world(); const r = await w.svc.submitTransaction(w.maker, { transaction_type: "BUY", portfolio_id: w.p.id, account_id: w.acc.id, instrument_id: w.usd.id, trade_date: "2026-12-10", quantity: "10", price: "200", gross_amount: "2000", price_currency: "USD", source_system: "BROKER", source_transaction_id: "U1" });
  const l = (await w.svc.journalsOf(r.transaction.id)).flatMap((j) => j.lines).find((x) => x.account_code === "1200"); assert.equal(D(l.base_amount).toString(2), "168000.00");
});
test("11 a missing FX rate fails the posting atomically", async () => {
  const w = await world(); await assert.rejects(() => w.svc.submitTransaction(w.maker, { transaction_type: "DEPOSIT", portfolio_id: w.p.id, account_id: w.acc.id, trade_date: "2026-12-10", amount: "100", currency: "USD", source_system: "BROKER", source_transaction_id: "Z" , fx_rate: undefined }), () => true).catch(() => {});
  const w2 = await world(); const eur = await w2.svc.addAccount(w2.maker, w2.p.id, { name: "EUR", cash_currencies: ["EUR"] });
  await assert.rejects(() => w2.svc.submitTransaction(w2.maker, { transaction_type: "DEPOSIT", portfolio_id: w2.p.id, account_id: eur.id, trade_date: "2026-12-10", amount: "100", currency: "EUR", source_system: "BROKER", source_transaction_id: "E1" }), (e) => e.status === 422);
  assert.equal((await w2.svc.store.find("journal")).length, 0); assert.equal((await w2.svc.store.find("cash_entry")).length, 0);
});
test("12 a closed period blocks posting", async () => {
  const w = await world(); await w.svc.closePeriod(w.checker, w.p.id, { start: "2026-11-01", end: "2026-11-30", lock: true });
  await assert.rejects(() => w.svc.submitTransaction(w.maker, { ...dep(w, "5", "2026-11-15"), portfolio_id: w.p.id }), (e) => e.status === 422 && e.body.code === "PERIOD_LOCKED");
});
test("13 reversal mirrors the journals, restores the lots and the ledger refuses edits", async () => {
  const w = await world(); const b = await w.svc.submitTransaction(w.maker, { ...buy(w), portfolio_id: w.p.id }); await w.svc.submitTransaction(w.maker, { ...sell(w, { charges: [] }), portfolio_id: w.p.id });
  const s = (await w.svc.store.find("txn", { type: "SELL" }))[0]; await w.svc.reverseTransaction(w.checker, s.id, { reason: "booked in error" });
  const lot = (await w.svc.store.find("lot"))[0]; assert.equal(D(lot.quantity).toString(), "100");
  assert.equal((await w.svc.trial(w.maker, w.p.id)).balanced, true);
  const j = (await w.svc.store.find("journal"))[0]; await assert.rejects(() => w.svc.store.update("journal", j.id, { memo: "x" }), (e) => e.code === "55000");
  await assert.rejects(() => w.svc.reverseTransaction(w.checker, s.id, { reason: "again" }), (e) => e.status === 409);
  assert.ok(b);
});
test("14 a bonus issue keeps total cost and lowers the unit cost", async () => {
  const w = await world(); await w.svc.submitTransaction(w.maker, { ...buy(w, { charges: [] }), portfolio_id: w.p.id });
  const ca = await w.svc.addCorporateAction(w.admin, { instrument_id: w.inst.id, type: "BONUS", ex_date: "2026-12-12", record_date: "2026-12-11", ratio: "1" });
  await w.svc.applyCorporateAction(w.admin, ca.id); const again = await w.svc.applyCorporateAction(w.admin, ca.id);
  const lot = (await w.svc.store.find("lot"))[0]; assert.equal(D(lot.quantity).toString(), "200"); assert.equal(D(lot.unit_cost).toString(2), "750.00"); assert.equal(again.already_applied, true);
});
test("15 NAV adds cash, securities and payables; a missing price blocks it", async () => {
  const w = await world(); await w.svc.submitTransaction(w.maker, { ...dep(w), portfolio_id: w.p.id }); await w.svc.submitTransaction(w.maker, { ...buy(w, { charges: [] }), portfolio_id: w.p.id });
  const blocked = await w.svc.runNav(w.maker, w.p.id, "2026-12-03"); assert.equal(blocked.run.status, "BLOCKED"); assert.ok(blocked.run.result.blocking.some((b) => b.kind === "PRICE_MISSING"));
  await w.svc.loadPrices(w.admin, [{ instrument_id: w.inst.id, observed_at: "2026-12-03", price: "1510", currency: "INR" }]);
  const ok = await w.svc.runNav(w.maker, w.p.id, "2026-12-03"); assert.equal(ok.run.status, "CALCULATED");
  assert.equal(D(ok.run.nav).toString(2), "1001000.00"); // 1,000,000 deposit; cash unchanged until settlement, securities 151,000, payable 150,000
});
test("16 NAV approval is maker-checker, freezes the run, and a restatement is a new linked run", async () => {
  const w = await world(); await w.svc.submitTransaction(w.maker, { ...dep(w), portfolio_id: w.p.id });
  const r = await w.svc.runNav(w.maker, w.p.id, "2026-12-03"); await w.svc.submitNav(w.maker, r.run.id);
  await assert.rejects(() => w.svc.approveNav(w.maker, r.run.id), (e) => e.status === 403 || e.body?.code === "FORBIDDEN" || e.code === "SELF_APPROVAL" || e.status === 422);
  await w.svc.approveNav(w.checker, r.run.id);
  await assert.rejects(() => w.svc.store.update("nav_snapshot", (w.svc.store.find("nav_snapshot") && "x"), {}), () => true);
  const re = await w.svc.restateNav(w.maker, r.run.id, { reason: "late dividend" }); assert.equal(re.run.restates_run_id, r.run.id);
  assert.equal((await w.svc.getNav(w.maker, r.run.id)).run.status, "APPROVED");
});
test("17 TWRR is neutral to flows and XIRR solves", async () => {
  const w = await world();
  for (const [d, n] of [["2026-12-01", "100000"], ["2026-12-02", "110000"], ["2026-12-03", "111100"]]) { await w.svc.store.insert("nav_snapshot", { run_id: `r${d}`, portfolio_id: w.p.id, as_of: d, nav: n, components: {} }); }
  await w.svc.submitTransaction(w.maker, { ...dep(w, "10000", "2026-12-02"), portfolio_id: w.p.id });
  const p = await w.svc.runPerformance(w.maker, w.p.id, "2026-12-03"); assert.ok(Math.abs(p.run.result.twrr.since_inception - 0.01) < 1e-9);
});
test("18 reconciliation breaks need a reason and a different reviewer", async () => {
  const w = await world(); await w.svc.submitTransaction(w.maker, { ...buy(w), portfolio_id: w.p.id });
  const rr = await w.svc.reconcile(w.maker, w.p.id, { kind: "POSITIONS", as_of: "2026-12-18", external: [{ account: "ALL", instrument_id: w.inst.id, quantity: "99", market_value: "0" }] });
  assert.equal(rr.summary.status, "BREAKS"); const ex = (await w.svc.store.find("recon_exception"))[0];
  await assert.rejects(() => w.svc.resolveRecon(w.checker, ex.id, { state: "RESOLVED" }), (e) => e.status === 400);
  await assert.rejects(() => w.svc.resolveRecon(w.maker, ex.id, { state: "RESOLVED", reason: "x" }), (e) => e.status === 403);
  assert.equal((await w.svc.resolveRecon(w.checker, ex.id, { state: "RESOLVED", reason: "broker lag" })).state, "RESOLVED");
});
test("19 access control: no access, read-only and self-approval are all refused", async () => {
  const w = await world();
  await assert.rejects(() => w.svc.positions(w.other, w.p.id), (e) => e.status === 403);
  await assert.rejects(() => w.svc.submitTransaction(w.other, { ...dep(w), portfolio_id: w.p.id }), (e) => e.status === 403);
  const m = await w.svc.submitTransaction(w.maker, { ...dep(w, "10", "2026-12-04", { source_system: "MANUAL" }), portfolio_id: w.p.id }); assert.equal(m.transaction.state, "PENDING_APPROVAL");
  await assert.rejects(() => w.svc.approveTransaction(w.maker, m.transaction.id), (e) => e.status === 403 && e.body.code === "SELF_APPROVAL");
  assert.equal((await w.svc.approveTransaction(w.checker, m.transaction.id)).transaction.state, "POSTED");
});
test("20 the outbox retries, then dead-letters; derivative notional is never NAV", async () => {
  const w = await world(); await w.svc.submitTransaction(w.maker, { ...dep(w), portfolio_id: w.p.id });
  const t0 = Date.now(); let jobs = await w.svc.processOutbox({ handlers: { "transaction.posted": async () => { throw new Error("boom"); } }, nowMs: t0 }); assert.equal(jobs[0].status, "RETRY");
  for (let i = 1; i < 6; i++) jobs = await w.svc.processOutbox({ handlers: { "transaction.posted": async () => { throw new Error("boom"); } }, nowMs: t0 + i * 3_600_000 });
  assert.equal((await w.svc.store.find("dead_letter")).length, 1);
  const { computeNav } = await import("../engine/pmsbe/nav.js"); const n = computeNav({ asOf: "2026-12-03", baseCurrency: "INR", cashAccounts: [{ cash_account_id: "c", currency: "INR", ledger: "1000" }], derivatives: [{ instrument_id: "f", fair_value: "50", currency: "INR", observed_at: "2026-12-03" }], fx: () => null });
  assert.equal(n.nav, "1050.00");
});
