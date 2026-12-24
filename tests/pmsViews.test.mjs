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
