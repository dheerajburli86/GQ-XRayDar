import test from "node:test";
import assert from "node:assert/strict";
import { nameMatches, dealsByStock, followedDeals } from "../engine/deals.js";
import { trackScreen } from "../engine/screenTrack.js";
const D = (symbol, client, side, qty, price = 100, d = "2026-12-22") => ({ d, symbol, name: symbol, client, side, qty, price, value_cr: qty * price / 1e7 });

test("a followed name matches whole words only, with or without Ltd", () => {
  assert.ok(nameMatches("DALMIA POWER LIMITED", "Dalmia Power Ltd")); assert.ok(nameMatches("KUMAR RAVI A", "Ravi Kumar")); assert.ok(!nameMatches("RAVINDRA KUMAR", "Ravi Kumar")); assert.ok(!nameMatches("ANY", " "));
  assert.equal(followedDeals([D("A", "X FUND LTD", "BUY", 1), D("A", "Y", "BUY", 1)], ["x fund"]).length, 1);
});
test("same-day in-and-out trading by one name does not count as buying", () => {
  const l = [D("A", "HFT", "BUY", 1e6), D("A", "HFT", "SELL", 0.99e6), D("A", "FUND", "BUY", 2e6), D("B", "SOMEONE", "SELL", 1e6)];
  const r = dealsByStock(l); assert.deepEqual(r.map((x) => [x.symbol, x.net, x.buyers]), [["A", 20, 1], ["B", -10, 0]]); assert.equal(dealsByStock(l, { net: false })[0].buyers, 2);
  const twice = [{ ...D("C", "FUND", "BUY", 1e6), kind: "bulk" }, { ...D("C", "FUND", "BUY", 1e6), kind: "block" }]; assert.equal(dealsByStock(twice)[0].buy, 10);
});
test("a tracked screen measures from the last close on or before the start day and keeps losers", () => {
  const bars = { a: { time: ["2026-12-18", "2026-12-21", "2026-12-22"], close: [100, 90, 120] }, b: { time: ["2026-12-18", "2026-12-22"], close: [50, 40] }, late: { time: ["2026-12-22"], close: [9] }, m: { time: ["2026-12-18", "2026-12-22"], close: [1000, 1010] } };
  const t = trackScreen({ ids: ["a", "b", "late"], start: "2026-12-20" }, (i) => bars[i], () => bars.m);
  assert.deepEqual(t.rows.map((r) => r.ret == null ? null : +r.ret.toFixed(6)), [20, -20, null]); assert.equal(+t.rows[0].worst.toFixed(6), -10); assert.equal(t.n, 2); assert.equal(+t.average.toFixed(6), 0); assert.equal(t.up, 50); assert.equal(+t.bench.toFixed(6), 1); assert.equal(t.asOf, "2026-12-22");
});
