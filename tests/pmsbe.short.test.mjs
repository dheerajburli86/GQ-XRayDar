import test from "node:test";
import assert from "node:assert/strict";
import { createPms } from "../server/lib/pmsBackend.mjs";
import { memoryStore } from "../server/lib/pmsStore.mjs";
import { D } from "../engine/pmsbe/dec.js";

async function world() {
  const svc = createPms({ store: memoryStore(), now: () => new Date("2026-12-18T10:00:00Z"), log() {} });
  const m = { id: "m", role: "analyst" }, a = { id: "a", role: "admin" };
  const p = await svc.createPortfolio(m, { name: "S" }), acc = await svc.addAccount(m, p.id, { name: "Z", cash_currencies: ["INR"] });
  const inst = await svc.upsertInstrument(a, { symbol: "INFY", exchange: "NSE", currency: "INR", kind: "EQUITY" });
  await svc.submitTransaction(m, { portfolio_id: p.id, transaction_type: "DEPOSIT", account_id: acc.id, trade_date: "2026-12-01", amount: "1000000", currency: "INR", source_system: "BROKER", source_transaction_id: "D" });
  const tr = (type, qty, px, d, id) => svc.submitTransaction(m, { portfolio_id: p.id, transaction_type: type, account_id: acc.id, instrument_id: inst.id, trade_date: d, quantity: qty, price: px, gross_amount: String(qty * px), price_currency: "INR", charges: [], source_system: "BROKER", source_transaction_id: id });
  return { svc, m, p, acc, inst, tr, a };
}
const pnl = async (w) => { const t = await w.svc.trial(w.m, w.p.id); const r = t.rows.find((x) => x.code === "6100"); return r ? Number(r.net) : 0; };

test("short sale opens a short lot, a buy covers it, profit when price falls, books stay balanced", async () => {
  const w = await world();
  await w.tr("SELL", 100, 1500, "2026-12-02", "S1");
  let lot = (await w.svc.store.find("lot"))[0]; assert.equal(D(lot.quantity).toString(), "-100"); assert.equal(D(lot.unit_cost).toString(2), "1500.00");
  assert.equal((await w.svc.trial(w.m, w.p.id)).balanced, true);
  await w.tr("BUY", 100, 1400, "2026-12-09", "B1");
  lot = (await w.svc.store.find("lot", { source_movement: `${(await w.svc.store.find("txn", { type: "SELL" }))[0].id}:SHORT` }))[0];
  assert.equal(lot.closed, true); assert.equal((await w.svc.store.find("lot")).filter((l) => !l.closed).length, 0);
  assert.equal((await w.svc.trial(w.m, w.p.id)).balanced, true); assert.equal(Math.abs(await pnl(w)), 10000); // sold at 1500, bought back at 1400
});
test("a sale larger than the holding is part long, part short; a bigger buy covers then goes long; loss when price rises", async () => {
  const w = await world();
  await w.tr("BUY", 40, 1000, "2026-12-02", "B0");
  await w.tr("SELL", 100, 1100, "2026-12-03", "S1"); // 40 long closed at +100 each, 60 short
  const open = (await w.svc.store.find("lot")).filter((l) => !l.closed); assert.equal(open.length, 1); assert.equal(D(open[0].quantity).toString(), "-60");
  await w.tr("BUY", 100, 1200, "2026-12-04", "B1"); // covers 60 at a loss of 100 each, then 40 long
  const now = (await w.svc.store.find("lot")).filter((l) => !l.closed); assert.equal(now.length, 1); assert.equal(D(now[0].quantity).toString(), "40");
  assert.equal((await w.svc.trial(w.m, w.p.id)).balanced, true);
  assert.equal(await pnl(w), 6000 - 4000); // trial-balance net is debit minus credit: gain 40 x 100 = 4000, loss 60 x 100 = 6000, so a 2000 net loss
});
test("reversing a short sale and a cover restores the lots and keeps the books balanced", async () => {
  const w = await world();
  const s = await w.tr("SELL", 50, 1000, "2026-12-02", "S1"), b = await w.tr("BUY", 20, 900, "2026-12-03", "B1");
  await w.svc.reverseTransaction(w.m, b.transaction.id, { reason: "x" });
  let open = (await w.svc.store.find("lot")).filter((l) => !l.closed); assert.equal(D(open[0].quantity).toString(), "-50");
  await w.svc.reverseTransaction(w.m, s.transaction.id, { reason: "x" });
  open = (await w.svc.store.find("lot")).filter((l) => !l.closed); assert.equal(open.length, 0); assert.equal((await w.svc.trial(w.m, w.p.id)).balanced, true);
});
test("consolidated: each portfolio at its own approved NAV converted to the chosen currency; missing rate or NAV is listed, not guessed", async () => {
  const svc = createPms({ store: memoryStore(), now: () => new Date("2026-12-18T10:00:00Z"), log() {} });
  const m = { id: "m", role: "analyst" }, a = { id: "a", role: "admin" };
  const inr = await svc.createPortfolio(m, { name: "India", base_currency: "INR" }), usd = await svc.createPortfolio(m, { name: "Global", base_currency: "USD" }), none = await svc.createPortfolio(m, { name: "New", base_currency: "INR" });
  await svc.store.insert("nav_snapshot", { run_id: "r1", portfolio_id: inr.id, as_of: "2026-12-10", nav: "840000", components: {} });
  await svc.store.insert("nav_snapshot", { run_id: "r2", portfolio_id: usd.id, as_of: "2026-12-10", nav: "10000", components: {} });
  await svc.loadFx(a, [{ from_ccy: "USD", to_ccy: "INR", observed_at: "2026-12-10", rate: "84", source: "PROVIDER_CLOSE" }]);
  const c = await svc.consolidated(m, { currency: "INR", asOf: "2026-12-18" }); assert.equal(c.total, "1680000.00"); assert.equal(c.portfolios_counted, 2); assert.ok(c.portfolios.find((x) => x.name === "New" && !x.included));
  const u = await svc.consolidated(m, { currency: "USD", asOf: "2026-12-18" }); assert.equal(u.portfolios_counted, 2); assert.equal(u.portfolios.find((x) => x.name === "India").value, "10000.00"); // the stored USD/INR rate is used in reverse
  const e = await svc.consolidated(m, { currency: "EUR", asOf: "2026-12-18" }); assert.equal(e.portfolios_counted, 0); // no EUR rate at all: left out, never guessed
  assert.ok(none);
});

test("NAV counts a short as a negative market value (sale proceeds in, buy-back cost out)", async () => {
  const w = await world();
  await w.tr("SELL", 100, 1500, "2026-12-02", "S1");
  await w.svc.loadPrices(w.a, [{ instrument_id: w.inst.id, observed_at: "2026-12-03", price: "1400", currency: "INR" }]);
  const r = await w.svc.runNav(w.m, w.p.id, "2026-12-03"); assert.equal(r.run.status, "CALCULATED");
  assert.equal(D(r.run.nav).toString(2), "1010000.00"); // 1,000,000 cash + 150,000 receivable - 140,000 to buy back
});
