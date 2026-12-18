import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { D, currencyDp } from "../engine/pmsbe/dec.js";
import { xirr } from "../engine/pmsbe/performance.js";
import { bs, impliedVol } from "../engine/pmsbe/deriv.js";
import { fxReturnSplit } from "../engine/pmsbe/fx.js";
import { balanceJournal, line } from "../engine/pmsbe/ledger.js";

test("decimals are exact", () => { assert.equal(D("0.1").add("0.2").toString(), "0.3"); assert.equal(D("2.5").round(0).toString(), "2"); assert.equal(currencyDp("JPY"), 0); });
test("xirr one-year 10%", () => { const r = xirr([{ date: "2025-01-01", amount: "-1000" }], { date: "2026-01-01", value: "1100" }); assert.ok(Math.abs(r.rate - 0.1) < 1e-6); });
test("black-scholes and implied vol round trip", () => { const c = bs({ type: "CALL", S: 100, K: 100, T: 1, r: 0.05, sigma: 0.2 }); assert.ok(Math.abs(c.price - 10.4506) < 1e-3); assert.ok(Math.abs(impliedVol({ type: "CALL", S: 100, K: 100, T: 1, r: 0.05, price: c.price }) - 0.2) < 1e-4); });
test("fx return split compounds", () => { const r = fxReturnSplit("0.10", "-0.05"); assert.equal(D(r.total).toString(3), "0.045"); });
test("an unbalanced journal is refused", () => { assert.throws(() => balanceJournal([line("3100", "D", "100", "INR", { fx: 1, baseCurrency: "INR" }), line("3200", "C", "90", "INR", { fx: 1, baseCurrency: "INR" })], { baseCurrency: "INR", toleranceMinor: 0 }), (e) => e.code === "UNBALANCED"); });
test("the migration matches the schema definition", () => { execFileSync("node", ["scripts/gen_pmsbe_sql.mjs", "--check"], { stdio: "pipe" }); });
