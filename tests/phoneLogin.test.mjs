import test from "node:test";
import assert from "node:assert/strict";
import { createPhoneLogin, phoneEmail, isPhoneEmail } from "../server/lib/phoneLogin.mjs";
import { RateLimiter } from "../server/lib/http.mjs";

const cfg = { authUrl: "https://auth.test", authAnonKey: "anon" };
const mk = (rows, resp, limiter = new RateLimiter(10, 900_000)) => {
  const seen = [];
  const pool = { async query(sql, a) { seen.push(a); return { rows }; } };
  const fetchImpl = async (u, i) => { seen.push(JSON.parse(i.body)); return resp; };
  return { run: createPhoneLogin({ pool, cfg, limiter, fetchImpl }), seen };
};
const ok = { ok: true, status: 200, json: async () => ({ access_token: "a", refresh_token: "r" }) };
const bad = { ok: false, status: 400, json: async () => ({ error: "invalid_grant" }) };

test("phone + right password returns the session; the number is normalised", async () => {
  const { run, seen } = mk([{ email: "x@y.com" }], ok);
  const t = await run({ phone: "98765 43210", password: "pw123456", ip: "1" });
  assert.equal(t.access_token, "a"); assert.equal(seen[0][0], "+919876543210"); assert.equal(seen[1].email, "x@y.com");
});
test("unknown number and wrong password give the same answer", async () => {
  await assert.rejects(() => mk([], ok).run({ phone: "+919876543210", password: "x", ip: "1" }), /Wrong phone number or password/);
  await assert.rejects(() => mk([{ email: "x@y.com" }], bad).run({ phone: "+919876543210", password: "x", ip: "1" }), /Wrong phone number or password/);
});
test("repeated tries are limited", async () => {
  const { run } = mk([], ok, new RateLimiter(3, 900_000));
  for (let i = 0; i < 3; i++) await assert.rejects(() => run({ phone: "+919876543210", password: "x", ip: "9" }), /Wrong/);
  await assert.rejects(() => run({ phone: "+919876543210", password: "x", ip: "9" }), /too many/);
});
test("the internal address of a phone account is recognised", () => {
  assert.ok(isPhoneEmail(phoneEmail("+91 98765 43210"))); assert.ok(!isPhoneEmail("a@b.com"));
});
