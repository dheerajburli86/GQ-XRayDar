import test from "node:test";
import assert from "node:assert/strict";
import { tradeCharges, stampCharges, chargesByYear, taxEvents, taxYear, taxOn, tdsYear, netGains, newClient, taxClass, STATUSES, PRESETS } from "../engine/indiaTax.js";
const near = (a, b, e = 0.01) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);
const SEC = { "s:a": { country: "India", exchange: "NSE", universe: "india_stocks", assetClass: "Stock", name: "Alpha" }, "s:b": { country: "India", exchange: "BSE", universe: "india_stocks", assetClass: "Stock", name: "Beta" }, "s:g": { country: "India", exchange: "NSE", universe: "india_etfs", assetClass: "ETF", name: "Nippon Gold ETF" }, "s:e": { country: "India", exchange: "NSE", universe: "india_etfs", assetClass: "ETF", name: "Nifty 50 ETF" }, "s:u": { country: "United States", currency: "USD", universe: "us_stocks", assetClass: "Stock", name: "US" }, "s:i": { country: "India", universe: "india_indices", assetClass: "Index", name: "Nifty" } };
const secOf = (r) => SEC[r], buy = (ref, date, qty, price, x) => ({ type: "buy", ref, date, qty, price, ...x }), sell = (ref, date, qty, price, x) => ({ type: "sell", ref, date, qty, price, ...x });
const free = (status, x) => ({ ...newClient(status), preset: "statutory", ...x }), run = (txs, c, fy = "FY2026-27") => taxYear(taxEvents(txs, c, secOf), c, fy);

test("charges: the document's own Rs 10 lakh purchase comes to Rs 1,187.41", () => {
  const c = tradeCharges([buy("s:a", "2026-12-29", 1000, 1000)], free("res_ind"), secOf).get(0);
  near(c.stt, 1000); near(c.stamp, 150); near(c.txn, 30.7); near(c.sebi, 1); near(c.gst, 5.71); near(c.total, 1187.41);
  near(tradeCharges([sell("s:b", "2026-12-31", 1000, 1000)], free("res_ind"), secOf).get(0).txn, 37.5); near(tradeCharges([sell("s:b", "2027-01-01", 1000, 1000)], free("res_ind"), secOf).get(0).txn, 30); // the BSE rate changes on 1 Jan 2027
});
test("charges: one order in two fills pays one brokerage, same-day shares are intraday, ETFs and foreign shares differ", () => {
  const c = newClient("nri_pis"), m = tradeCharges([buy("s:a", "2026-12-01", 300, 1000), buy("s:a", "2026-12-01", 700, 1000)], c, secOf);
  near(m.get(0).brokerage + m.get(1).brokerage, 200); near(m.get(0).pis + m.get(1).pis, 50); near(m.get(0).brokerage, 60);
  const d = tradeCharges([buy("s:a", "2026-12-01", 100, 1000), sell("s:a", "2026-12-01", 100, 1000)], free("res_ind"), secOf); near(d.get(0).stt, 0); near(d.get(1).stt, 25); near(d.get(0).stamp, 3);
  const e = tradeCharges([sell("s:e", "2026-12-01", 100, 1000), sell("s:g", "2026-12-01", 100, 1000), buy("s:u", "2026-12-01", 1, 9)], free("res_ind"), secOf); near(e.get(0).stt, 1); near(e.get(1).stt, 0); assert.equal(e.has(2), false);
});
test("writing charges into trades never touches a typed charge and can be undone", () => {
  const txs = [buy("s:a", "2026-12-01", 1000, 1000), buy("s:a", "2026-12-02", 10, 1000, { fees: 7 })], c = free("res_ind"), on = stampCharges(txs, c, secOf);
  assert.equal(on[0].feesEst, true); near(on[0].fees, 1187.41); assert.equal(on[1].fees, 7); assert.equal(on[1].feesEst, undefined);
  assert.deepEqual(stampCharges(on, c, secOf), on); const off = stampCharges(on, c, secOf, false); assert.equal(off[0].fees, 0); assert.equal(off[1].fees, 7); near(chargesByYear(txs, c, secOf)["FY2026-27"].turnover, 1010000);
});
test("what each thing is for tax", () => assert.deepEqual(["s:a", "s:e", "s:g", "s:u", "s:i"].map((r) => taxClass(SEC[r])), ["eq", "eq", "other", "foreign", null]));
test("lots: same-day first, then first in first out; STT is not in the cost; over 12 months is long term", () => {
  const ev = taxEvents([buy("s:a", "2025-06-01", 100, 100, { fees: 15 }), buy("s:a", "2026-06-10", 50, 200), sell("s:a", "2026-06-10", 120, 210)], free("res_ind"), secOf).sales;
  assert.deepEqual(ev.map((e) => [e.kind, e.qty]), [["spec", 50], ["lt_eq", 70]]); near(ev[1].cost, 70 * (100 + (15 - 10) / 100)); // Rs 10 of the Rs 15 is STT
  assert.equal(taxEvents([buy("s:a", "2025-06-10", 1, 1), sell("s:a", "2026-06-10", 1, 2)], free("res_ind"), secOf).sales[0].kind, "st_eq"); // exactly 12 months is still short
  const sp = taxEvents([buy("s:a", "2025-01-01", 10, 100), { type: "split", ref: "s:a", date: "2025-06-01", ratio: 2 }, sell("s:a", "2026-06-10", 20, 60)], free("res_ind"), secOf).sales; near(sp[0].gain, 200);
});
test("losses: short term against any gain, long term only against long term", () => {
  const a = netGains({ stEq: -100, ltEq: 300 }); assert.equal(a.ltEq, 200); const b = netGains({ stEq: 100, ltEq: -300 }); assert.equal(b.stEq, 100); assert.equal(b.left.lt, 300);
  const c = netGains({ stEq: 100, spec: -50 }, { st: 30 }); assert.equal(c.stEq, 70); assert.equal(c.left.spec, 50);
});
test("tax: NRI 20% with surcharge and cess as in the document, the Rs 1.25 lakh once, FPI and company rates", () => {
  const nri = free("nri_nonpis"); near(taxOn(nri, { stEq: 1000000 }).total, 208000); const x = taxOn(nri, { stEq: 6000000 }); near(x.surcharge, 120000); near(x.total, 1372800);
  near(taxOn(nri, { ltEq: 225000 }).total, 13000); near(taxOn(free("fpi_corp"), { stOther: 100000 }).total, 31200); near(taxOn(free("for_comp"), { ord: 100000 }).total, 36400); near(taxOn(nri, { div: 100000 }).total, 20800);
});
test("tax: a resident's empty basic exemption covers gains first; a non-resident's does not", () => {
  const r = free("res_ind"); near(taxOn(r, { stEq: 500000 }).total, 20800); near(taxOn(free("nri_pis"), { stEq: 500000 }).total, 104000);
  near(taxOn(r, { ord: 1200000 }).total, 0); near(taxOn(r, { ord: 1210000 }).total, 10400); near(taxOn(free("res_huf"), { ord: 1200000 }).total, 62400); // the rebate and its relief are for persons
  near(taxOn(r, { ord: 2400000 }).ord, 300000); near(taxOn(free("res_ind", { regime: "old", age: "senior" }), { ord: 1000000 }).ord, 110000);
});
test("tax: marginal relief, one rupee over a line never costs thousands", () => {
  for (const [s, line] of [["res_ind", 5e6], ["res_ind", 1e7], ["res_ind", 2e7], ["for_comp", 1e7], ["for_comp", 1e8], ["fpi_non", 5e6]]) for (const k of ["ord", "stEq"]) { const c = free(s), a = taxOn(c, { [k]: line }).total, b = taxOn(c, { [k]: line + 100 }).total; assert.ok(b >= a && b - a <= 104.01, `${s} ${k} ${line}: ${b - a}`); }
  const c = free("res_ind"), big = taxOn(c, { stEq: 3e7 }); near(big.surcharge / big.base, 0.15, 1e-9); // gains never pay more than 15% surcharge
});
test("TDS: the broker's example (Rs 10,000 loss, then Rs 20,000 profit = Rs 2,392), none for residents and FPIs", () => {
  const txs = [buy("s:a", "2026-05-01", 100, 1000), sell("s:a", "2026-06-01", 100, 900), buy("s:b", "2026-06-02", 100, 1000), sell("s:b", "2026-07-01", 100, 1200)], c = free("nri_nonpis"), y = run(txs, c); // charges are not booked, so the gains are round
  near(y.tds.total, 2392); assert.deepEqual(y.tds.rows.map((r) => Math.round(r.on)), [0, 10000]); near(y.tax.total, 2080); near(y.balance, -312); // 15% surcharge taken at source comes back with the return
  near(run(txs, free("nri_nonpis", { tdsSurcharge: "income" })).tds.total, 2080); for (const s of ["res_ind", "fpi_corp", "fpi_non"]) near(run(txs, free(s)).tds.total, 0);
  near(run(txs, free("for_ind", { certificate: 5 })).tds.total, 500); near(run(txs, free("nri_pis", { tdsPaid: { "FY2026-27": 1000 } })).balance, 1080);
  const back = [...txs, buy("s:a", "2026-08-01", 100, 1000), sell("s:a", "2026-09-01", 100, 800)]; near(run(back, c).tds.total, 2392); near(run(back, c).tax.total, 0); // a later loss does not undo a TDS already taken
});
test("TDS: long-term gains, with and without the Rs 1.25 lakh at source", () => {
  const txs = [buy("s:a", "2025-01-01", 1000, 100), sell("s:a", "2026-06-01", 1000, 300)], c = free("nri_nonpis"); near(run(txs, c).tds.total, 200000 * 0.1495); near(run(txs, { ...c, tdsFree: true }).tds.total, 75000 * 0.1495); near(run(txs, c).tax.total, 75000 * 0.13);
});
test("TDS on dividends: Rs 10,000 line per company, HUF, no PAN, non-resident, treaty with and without papers", () => {
  const div = (a, date = "2026-08-01") => ({ type: "div", ref: "s:a", date, amount: a }), t = (l, c) => run(l, c).tds.total;
  near(t([div(9000)], free("res_ind")), 0); near(t([div(9000), div(6000, "2026-11-01")], free("res_ind")), 1500); near(t([div(9000)], free("res_huf")), 900); near(t([div(20000)], free("res_ind", { pan: false })), 4000);
  near(t([div(10000)], free("nri_pis")), 2080); near(t([div(10000)], free("fpi_corp")), 2080);
  const tr = { div: 15 }; near(t([div(10000)], free("for_ind", { treaty: tr })), 2080); const y = run([div(10000)], free("for_ind", { treaty: { ...tr, papers: true } })); near(y.tds.total, 1500); near(y.tax.total, 1500);
});
test("a non-resident's shares abroad are not taxed in India; a resident's are, after 24 months at 12.5%", () => {
  const txs = [buy("s:u", "2024-05-01", 10, 100), sell("s:u", "2026-06-01", 10, 200)], fx = { fxAt: () => 80 }, c = free("res_ind", { otherIncome: 1500000 });
  assert.equal(taxYear(taxEvents(txs, free("nri_pis"), secOf, fx), free("nri_pis"), "FY2026-27").sales.length, 0); near(taxYear(taxEvents(txs, c, secOf, fx), c, "FY2026-27").tax.d.ltOther, 80000 * 0.125);
});
test("years before FY 2025-26 give gains only; typed rates win; every status works", () => {
  const txs = [buy("s:a", "2024-05-01", 10, 100), sell("s:a", "2024-06-01", 10, 200)]; const y = run(txs, free("res_ind"), "FY2024-25"); assert.equal(y.known, false); near(y.raw.stEq, 1000); assert.equal(y.tax, undefined);
  near(taxOn(free("nri_pis", { rates: { stcg: 10, surcharge: 0, cess: 0 } }), { stEq: 1000 }).total, 100);
  for (const s of STATUSES) { assert.ok(PRESETS[s.preset]); const t = taxOn(newClient(s.key), { ord: 1e6, div: 1e5, stEq: 1e6, stOther: 1e5, ltEq: 1e6, ltOther: 1e5 }); assert.ok(t.total > 0 && Number.isFinite(t.total), s.key); }
  assert.deepEqual(tdsYear({ sales: [], divs: [] }, newClient("nri_pis")).rows, []);
});
