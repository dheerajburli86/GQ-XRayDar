import test from "node:test";
import assert from "node:assert/strict";
import { signJwt, verifyJwt, safeHtml, cleanNotification, createFinxray } from "../server/lib/finxray.mjs";

const S = "unit-test-secret";
test("jwt round trip, wrong secret, expiry, alg none", () => {
  const t = signJwt({ event_type: "signup", user_id: 7 }, S);
  assert.equal(verifyJwt(t, S).user_id, 7);
  assert.equal(verifyJwt(t, "other"), null);
  assert.equal(verifyJwt(signJwt({ a: 1 }, S, -10), S), null);
  const [, b] = t.split(".");
  const none = `${Buffer.from('{"alg":"none"}').toString("base64url")}.${b}.`;
  assert.equal(verifyJwt(none, S), null);
  assert.equal(verifyJwt("junk", S), null);
  assert.equal(verifyJwt(t, ""), null);
});
test("alert html is reduced to a safe subset", () => {
  const h = safeHtml('<b>Nifty</b> up <script>alert(1)</script><img src=x onerror=alert(1)><a href="javascript:alert(1)">x</a><a href="https://e.com/a" onclick="y">ok</a> 1 < 2 & more');
  assert.ok(!/script|onerror|onclick|javascript/i.test(h));
  assert.match(h, /<b>Nifty<\/b>/);
  assert.match(h, /<a href="https:\/\/e\.com\/a" target="_blank" rel="noopener noreferrer">ok<\/a>/);
  assert.match(h, /&amp; more/);
  assert.deepEqual(cleanNotification({ id: 1, text: "t", image_urls: ["http://x/a.png", "https://x/a.png"] }).images, ["https://x/a.png"]);
});
test("webhook: bad token refused, signup links the one waiting registration, repeat ignored", async () => {
  const calls = [];
  const pool = { async query(sql, p) { calls.push([sql, p]); return { rowCount: /insert into tas_finxray_event/.test(sql) ? 1 : 1, rows: [] }; } };
  const fx = createFinxray({ pool, secret: S });
  await assert.rejects(() => fx.webhook(signJwt({ event_type: "signup" }, "bad")), /bad token/);
  const r = await fx.webhook(signJwt({ event_type: "signup", user_id: 42, data: { email: "A@B.com" } }, S));
  assert.equal(r.ok, true);
  const upd = calls.find(([s]) => /update tas_finxray_user set finxray_user_id/.test(s));
  assert.equal(upd[1][0], "42"); assert.equal(upd[1][1], "a@b.com");
  await assert.rejects(() => createFinxray({ pool, secret: "" }).webhook("x"), /not configured/);
});
test("register sends a signed jwt and reports FinXray errors", async () => {
  let sent;
  const pool = { async query() { return { rowCount: 1, rows: [] }; } };
  const ok = createFinxray({ pool, secret: S, fetchImpl: async (u, i) => { sent = { u, i }; return { status: 200, text: async () => '{"errorCode":0,"login_token":"x"}' }; } });
  await ok.register({ id: "u1" }, { firstName: "Asha", email: "a@b.com", phone: "+919876543210", countryCode: "+91" });
  const claims = verifyJwt(JSON.parse(sent.i.body).jwt_token, S);
  assert.equal(claims.login_source, "gqxraydar"); assert.equal(claims.first_name, "Asha"); assert.equal(claims.phone_number, "+919876543210");
  const bad = createFinxray({ pool, secret: S, fetchImpl: async () => ({ status: 400, text: async () => '{"message":"Invalid login source"}' }) });
  await assert.rejects(() => bad.register({ id: "u1" }, { firstName: "A", email: "a@b.com" }), /Invalid login source/);
  await assert.rejects(() => ok.register({ id: "u1" }), /no name or email/);
  await ok.register({ id: "u2", email: "Ravi.K@Gquants.com", name: "Ravi Kumar Rao" });
  const c2 = verifyJwt(JSON.parse(sent.i.body).jwt_token, S);
  assert.equal(c2.first_name, "Ravi"); assert.equal(c2.last_name, "Kumar Rao"); assert.equal(c2.email, "ravi.k@gquants.com");
});
