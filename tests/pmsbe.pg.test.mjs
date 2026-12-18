// Runs the same scenarios against a real Postgres (TEST_DATABASE_URL) to prove unique keys, immutability triggers and transactions behave as the memory store does.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import pg from "pg";
import { createPms } from "../server/lib/pmsBackend.mjs";
import { pgStore } from "../server/lib/pmsStore.mjs";

const url = /localhost|127\.0\.0\.1/.test(process.env.TEST_DATABASE_URL || "") ? process.env.TEST_DATABASE_URL : null; // drops the public schema: local throw-away databases only
test("PMS backend on a real database", { skip: !url && "needs a LOCAL TEST_DATABASE_URL" }, async () => {
  const pool = new pg.Pool({ connectionString: url });
  await pool.query("drop schema public cascade; create schema public;");
  await pool.query(fs.readFileSync(new URL("../supabase/migrations/20261218000000_tas_pms_backend.sql", import.meta.url), "utf8"));
  const svc = createPms({ store: pgStore(pool, pg), now: () => new Date("2026-12-18T10:00:00Z"), log() {} });
  const m = { id: "00000000-0000-0000-0000-000000000001", role: "analyst" }, a = { id: "00000000-0000-0000-0000-000000000009", role: "admin" };
  const p = await svc.createPortfolio(m, { name: "PG" }), acc = await svc.addAccount(m, p.id, { name: "Z", cash_currencies: ["INR"] });
  const inst = await svc.upsertInstrument(a, { symbol: "INFY", exchange: "NSE", currency: "INR", kind: "EQUITY" });
  const dep = { portfolio_id: p.id, transaction_type: "DEPOSIT", account_id: acc.id, trade_date: "2026-12-01", amount: "1000000", currency: "INR", source_system: "BROKER", source_transaction_id: "D1" };
  await svc.submitTransaction(m, dep);
  const again = await svc.submitTransaction(m, dep); assert.equal(again.replayed, true);
  const b = await svc.submitTransaction(m, { portfolio_id: p.id, transaction_type: "BUY", account_id: acc.id, instrument_id: inst.id, trade_date: "2026-12-02", quantity: "100", price: "1500", gross_amount: "150000", price_currency: "INR", charges: [], source_system: "BROKER", source_transaction_id: "B1" });
  assert.equal(b.transaction.state, "POSTED"); assert.equal((await svc.trial(m, p.id)).balanced, true);
  await assert.rejects(() => pool.query("update tas_pms_journal set memo='x'"), /immutable|55000|not allowed|refus/i);
  await svc.reverseTransaction(a, b.transaction.id, { reason: "test" }); assert.equal((await svc.trial(m, p.id)).balanced, true);
  await pool.end();
});
