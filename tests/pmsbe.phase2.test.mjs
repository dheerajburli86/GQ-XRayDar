import test from "node:test";
import assert from "node:assert/strict";
import { createPms } from "../server/lib/pmsBackend.mjs";
import { memoryStore } from "../server/lib/pmsStore.mjs";
import { strike, navPerUnit } from "../engine/pmsbe/units.js";
import { managementAccrual, performanceFee } from "../engine/pmsbe/fees.js";
import { benchmarkGroups, portfolioGroups, sectorAttribution } from "../engine/pmsbe/attribution.js";

test("units: first subscription at 10, later ones at NAV per unit, over-redemption refused", () => {
  assert.equal(navPerUnit("0", "0").toString(), "10");
  const a = strike({ kind: "SUBSCRIPTION", amount: "100000", nav: "0", outstanding: "0" }); assert.equal(a.units, "10000");
  const b = strike({ kind: "SUBSCRIPTION", amount: "55000", nav: "110000", outstanding: "10000" }); assert.equal(b.nav_per_unit, "11"); assert.equal(b.units, "5000");
  assert.throws(() => strike({ kind: "REDEMPTION", amount: "999999", nav: "110000", outstanding: "10000", investorUnits: "10000" }), (e) => e.code === "INSUFFICIENT_UNITS");
});
test("fees: daily management accrual and high-water-mark performance fee", () => {
  assert.equal(managementAccrual({ nav: "36500000", mgmtPct: "0.02", days: 1 }).toString(2), "2000.00");
  const none = performanceFee({ navPerUnit: "11", hwm: "12", units: "100", perfPct: "0.2" }); assert.equal(none.fee, "0"); assert.equal(none.new_hwm, "12");
  const some = performanceFee({ navPerUnit: "13", hwm: "12", units: "100", perfPct: "0.2" }); assert.equal(some.fee, "20"); assert.equal(some.new_hwm, "12.8");
  const hurdle = performanceFee({ navPerUnit: "12.5", hwm: "12", units: "100", perfPct: "0.2", hurdlePct: "0.1" }); assert.equal(hurdle.fee, "0");
});
test("attribution: allocation + selection + interaction equals the active return", () => {
  const b = benchmarkGroups([{ sector: "IT", cap: 60, ret: 0.1 }, { sector: "Banks", cap: 40, ret: 0.05 }]);
  const p = portfolioGroups([{ sector: "IT", mv0: 50, mv1: 60 }, { sector: "Banks", mv0: 50, mv1: 52.5 }, { sector: "Not in index", mv0: 0, mv1: 0 }]);
  const r = sectorAttribution(p, b); assert.ok(Math.abs(r.allocation + r.selection + r.interaction - r.active) < 1e-12); assert.ok(Math.abs(r.benchmark - 0.08) < 1e-12);
});
test("service: unit requests need an approved NAV and a different approver; fees accrue once per day", async () => {
  const svc = createPms({ store: memoryStore(), now: () => new Date("2026-12-18T10:00:00Z"), log() {} });
  const maker = { id: "m", role: "analyst" }, checker = { id: "c", role: "analyst" };
  const p = await svc.createPortfolio(maker, { name: "U" }); await svc.grant(maker, p.id, { user_id: "c", level: "APPROVE" });
  const inv = await svc.addInvestor(maker, p.id, { name: "Investor A" });
  await assert.rejects(() => svc.requestUnitTxn(maker, p.id, { investor_id: inv.id, kind: "SUBSCRIPTION", trade_date: "2026-12-01", amount: "100000" }), (e) => e.body?.code === "NO_APPROVED_NAV");
  for (const [d, n] of [["2026-12-01", "100000"], ["2026-12-02", "100100"], ["2026-12-03", "100250"]]) await svc.store.insert("nav_snapshot", { run_id: `r${d}`, portfolio_id: p.id, as_of: d, nav: n, components: {} });
  const r = await svc.requestUnitTxn(maker, p.id, { investor_id: inv.id, kind: "SUBSCRIPTION", trade_date: "2026-12-01", amount: "100000" });
  await assert.rejects(() => svc.decideUnitTxn(maker, r.unit_txn.id, true), (e) => e.body?.code === "SELF_APPROVAL");
  await svc.decideUnitTxn(checker, r.unit_txn.id, true);
  assert.equal((await svc.unitRegister(maker, p.id, "2026-12-03")).investors[0].units, "10000");
  await svc.setFeeSchedule(checker, p.id, { mgmt_pct: "0.02", perf_pct: "0.2", effective_from: "2026-12-01" });
  assert.equal((await svc.accrueFees(maker, p.id, "2026-12-03")).accrued_days, 2); assert.equal((await svc.accrueFees(maker, p.id, "2026-12-03")).accrued_days, 0);
  const v = await svc.feeView(maker, p.id, "2026-12-03"); assert.ok(Number(v.management_accrued) > 0); assert.ok(Number(v.net_nav) < 100250);
  const hold = createPms({ store: memoryStore(), market: { benchmarkRows: async () => ({ name: "Nifty 500", source: "t", rows: [{ isin: "X", sector: "IT", cap: 1, ret: 0.1 }] }) } });
  assert.ok(hold.attribution);
});

test("delete: archive hides the portfolio, reverse-all reverses everything, both need a reason and ADMIN", async () => {
  const svc = createPms({ store: memoryStore(), now: () => new Date("2026-12-18T10:00:00Z"), log() {} });
  const m = { id: "m", role: "analyst" }, other = { id: "o", role: "analyst" };
  const p = await svc.createPortfolio(m, { name: "D" }); const acc = await svc.addAccount(m, p.id, { name: "Z", cash_currencies: ["INR"] });
  await svc.submitTransaction(m, { portfolio_id: p.id, transaction_type: "DEPOSIT", account_id: acc.id, trade_date: "2026-12-01", amount: "1000", currency: "INR", source_system: "BROKER", source_transaction_id: "D1" });
  await assert.rejects(() => svc.reverseAll(m, p.id, {}), (e) => e.body?.code === "REASON_REQUIRED");
  await assert.rejects(() => svc.reverseAll(other, p.id, { reason: "x" }), (e) => e.status === 403);
  const r = await svc.reverseAll(m, p.id, { reason: "test clean-up" }); assert.equal(r.reversed, 1); assert.equal((await svc.trial(m, p.id)).balanced, true);
  await assert.rejects(() => svc.archivePortfolio(other, p.id, { reason: "x" }), (e) => e.status === 403);
  await svc.archivePortfolio(m, p.id, { reason: "not needed" }); assert.equal((await svc.listPortfolios(m)).length, 0);
});

test("provision: period close needs a second person only when the policy switch is on; fees are 0 by default", async () => {
  const on = { ...(await import("../engine/pmsbe/defaults.js")).POLICY }; on.approval = { ...on.approval, periodCloseSecondApprover: true };
  const svc = createPms({ store: memoryStore(), policy: on, now: () => new Date("2026-12-18T10:00:00Z"), log() {} });
  const a = { id: "a", role: "analyst" }, b = { id: "b", role: "analyst" };
  const p = await svc.createPortfolio(a, { name: "C" }); await svc.grant(a, p.id, { user_id: "b", level: "APPROVE" });
  assert.equal((await svc.closePeriod(a, p.id, { start: "2026-11-01", end: "2026-11-30" })).state, "CLOSE_REQUESTED");
  await svc.submitTransaction(a, { portfolio_id: p.id, transaction_type: "DEPOSIT", account_id: (await svc.addAccount(a, p.id, { name: "Z", cash_currencies: ["INR"] })).id, trade_date: "2026-11-15", amount: "10", currency: "INR", source_system: "BROKER", source_transaction_id: "X" }); // still open: posts
  await assert.rejects(() => svc.closePeriod(a, p.id, { start: "2026-11-01", end: "2026-11-30" }), (e) => e.body?.code === "SELF_APPROVAL");
  assert.equal((await svc.closePeriod(b, p.id, { start: "2026-11-01", end: "2026-11-30" })).state, "CLOSED");
  assert.equal((await svc.accrueFees(a, p.id)).accrued_days, 0);
});
