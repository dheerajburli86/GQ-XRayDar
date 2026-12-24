import test from "node:test";
import assert from "node:assert/strict";
import { createPmsBook } from "../server/lib/pmsBook.mjs";
import { evaluateLimits } from "../engine/pmsAlerts.js";
test("the server works out cash, drawdown, volatility and days to sell for the limit alerts", async () => {
  const time = Array.from({ length: 120 }, (_, i) => new Date(Date.UTC(2026, 7, 1 + i)).toISOString().slice(0, 10)), close = time.map((_, i) => 100 + (i % 2) + (i < 100 ? i : 200 - i));
  const data = { api: { bars: async () => ({ time, close }) } }, pool = { query: async () => ({ rows: [{ currency: "INR", d: ["2020-01-01"], rate: [0.0125] }] }) };
  const st = { info: { asOf: time.at(-1) }, secById: new Map([["a", { currency: "INR", turnoverUsd: 100 }]]) };
  const pf = { id: "p", base: "INR", cashAccount: true, txs: [{ id: 1, type: "cash_in", date: time[0], amount: 20000 }, { id: 2, type: "buy", ref: "s:a", date: time[0], qty: 100, price: 100 }] };
  const f = await createPmsBook({ pool, data })("u", pf, st);
  assert.ok(f.cashWeight > 0.2 && f.cashWeight < 0.5); assert.ok(f.drawdown < -0.03); assert.ok(f.vol > 0); assert.equal(f.te, null); assert.ok(f.illiquidDays > 5);
  const r = evaluateLimits([{ ref: "s:a", usd: 100, sector: "IT" }], { maxCash: 0.1, maxTrackingError: 0.08 }, f);
  assert.equal(r.find((x) => x.key === "maxCash").state, "breach"); assert.equal(r.find((x) => x.key === "maxTrackingError"), undefined);
});
