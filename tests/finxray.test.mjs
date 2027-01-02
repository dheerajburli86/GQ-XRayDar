import test from "node:test";
import assert from "node:assert/strict";
import { signJwt, verifyJwt, safeHtml, cleanNotification, createFinxray, dialCode } from "../server/lib/finxray.mjs";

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
  await assert.rejects(() => bad.register({ id: "u1" }, { firstName: "A", email: "a@b.com", phone: "+919876543210" }), /Invalid login source/);
  await assert.rejects(() => ok.register({ id: "u1" }), /no name or email/);
  await ok.register({ id: "u2", email: "Ravi.K@Gquants.com", name: "Ravi Kumar Rao" }, { phone: "+919812345678" });
  const c2 = verifyJwt(JSON.parse(sent.i.body).jwt_token, S);
  assert.equal(c2.first_name, "Ravi"); assert.equal(c2.last_name, "Kumar Rao"); assert.equal(c2.email, "ravi.k@gquants.com");
});

// 10 Dec 2026: a phone that already has a FinXray account links to it (in-house at once, outside after an admin approves)
async function errorEvent(audience, taken = false) {
  const calls = [];
  const pool = { async query(sql, p) {
    calls.push([sql, p]);
    if (/insert into tas_finxray_event/.test(sql)) return { rowCount: 1, rows: [] };
    if (/select t.user_id, u.audience/.test(sql)) return { rowCount: 1, rows: [{ user_id: "u1", audience, role: "analyst" }] };
    if (/where finxray_user_id = \$1 and user_id <> \$2/.test(sql)) return { rowCount: taken ? 1 : 0, rows: taken ? [{ user_id: "u2" }] : [] };
    return { rowCount: 1, rows: [] };
  } };
  const fx = createFinxray({ pool, secret: S });
  const ours = signJwt({ login_source: "gqxraydar", phone_number: "+919999999999", email: "a@b.com" }, S, -10); // already expired: still read
  await fx.webhook(signJwt({ event_type: "signup_error", user_id: 9629, data: { jwt: ours, error: "Phone number is already registered." } }, S));
  return calls;
}
test("existing FinXray account: in-house links at once, outside waits, a shared one is allowed", async () => {
  let c = await errorEvent("inhouse");
  assert.ok(c.some(([s, p]) => /set finxray_user_id=\$2, status='active'/.test(s) && p[1] === "9629"));
  assert.equal(c.find(([s]) => /select t.user_id, u.audience/.test(s))[1][1], "+919999999999");
  c = await errorEvent("outside");
  assert.ok(c.some(([s, p]) => /status='verify', pending_finxray_id=\$2/.test(s) && p[1] === "9629"));
  assert.ok(!c.some(([s]) => /set finxray_user_id=\$2/.test(s)));
  c = await errorEvent("inhouse", true); // the same person's second account shares it
  assert.ok(c.some(([s, p]) => /set finxray_user_id=\$2, status='active'/.test(s) && p[1] === "9629"));
});
test("register needs a phone number", async () => {
  const pool = { async query() { return { rowCount: 1, rows: [{}] }; } };
  const fx = createFinxray({ pool, secret: S, fetchImpl: async () => ({ status: 200, text: async () => "{}" }) });
  await assert.rejects(() => fx.register({ id: "u1", email: "a@b.com", name: "A B" }, {}), /phone number/);
});

// 2 Jan 2027: everything in a person's FinXray feed is kept in their own account
test("sync keeps every alert once; the feed reads only the caller's own linked account", async () => {
  const store = new Map(), links = { u1: "9", u2: "15" }, asked = [];
  const pool = { async query(sql, p = []) {
    if (/max\(sent_at\)/.test(sql)) return { rows: [{ t: null }] };
    if (/insert into tas_finxray_alert/.test(sql)) { let n = 0; for (const r of JSON.parse(p[1])) { const k = `${p[0]}|${r.id}`; if (!store.has(k)) { store.set(k, { fid: p[0], alert_id: r.id, html: r.html, images: r.images, sent_at: r.sent }); n++; } } return { rowCount: n }; }
    if (/join tas_user u on u.id = f.user_id/.test(sql)) return { rows: Object.entries(links).map(([user_id, finxray_user_id]) => ({ user_id, finxray_user_id })) };
    if (/select user_id, finxray_user_id, sync_at/.test(sql)) return { rows: links[p[0]] ? [{ user_id: p[0], finxray_user_id: links[p[0]], sync_at: new Date(), seen_at: null }] : [] };
    if (/select alert_id, html/.test(sql)) return { rows: [...store.values()].filter((x) => x.fid === p[0]) };
    if (/count\(\*\)::int n/.test(sql)) return { rows: [{ n: [...store.values()].filter((x) => x.fid === p[0]).length, fresh: 0 }] };
    return { rowCount: 1, rows: [] };
  } };
  const all = Array.from({ length: 120 }, (_, i) => ({ id: i + 1, text: `<b>Alert ${i}</b><script>x</script>`, sent_at: new Date(Date.now() - i * 60000).toISOString() }));
  const fetchImpl = async (u, i) => {
    const url = new URL(u), fid = verifyJwt(i.headers["X-API-Key"], S).user_id; asked.push(fid);
    if (!url.searchParams.get("n")) assert.match(url.searchParams.get("start_datetime"), /^\d{4}-\d\d-\d\dT[\d:]{8}Z$/);
    if (fid === "15") return { status: 500, text: async () => "{}" };
    const n = url.searchParams.get("n"), pg = Number(url.searchParams.get("page"));
    return { status: 200, text: async () => JSON.stringify({ data: { pagination: { has_next: !n && pg * 50 < 120 }, notifications: n ? all.slice(0, 50) : all.slice((pg - 1) * 50, pg * 50) } }) };
  };
  const fx = createFinxray({ pool, secret: S, fetchImpl });
  const r = await fx.syncAll();
  assert.deepEqual(r, { people: 2, added: 120, failed: 1 }); // one account failing does not stop the other
  assert.equal((await fx.syncAll()).added, 0);
  const mine = await fx.feed("u1"); assert.equal(mine.total, 120); assert.ok(!/script/.test(mine.alerts[0].html));
  assert.equal((await fx.feed("u2")).total, 0);
  assert.equal((await fx.feed("stranger")).linked, false);
});

test("the country code is sent apart for every country, and an error object is put in words", async () => {
  assert.deepEqual(["+971501234567", "+919876543210", "+14155550100", "+6581234567", "+85291234567", "+447700900123", "+35312345678", "junk"].map(dialCode), ["+971", "+91", "+1", "+65", "+852", "+44", "+353", ""]);
  let sent; const pool = { async query() { return { rowCount: 1, rows: [{ phone: "+971501234567" }] }; } };
  const fx = createFinxray({ pool, secret: S, fetchImpl: async (u, i) => { sent = i; return { status: 400, text: async () => '{"message":{"country_code":["Country code is required."]}}' }; } });
  await assert.rejects(() => fx.register({ id: "u", email: "a@b.com", name: "A B" }), /Country code is required/);
  assert.equal(verifyJwt(JSON.parse(sent.body).jwt_token, S).country_code, "+971");
});

test("already registered: the answer leaves the registration waiting, whichever of the two messages comes first", async () => {
  const sql = []; const pool = { async query(q) { sql.push(q); return { rowCount: 1, rows: [] }; } };
  const fx = createFinxray({ pool, secret: S, fetchImpl: async () => ({ status: 400, text: async () => '{"message":"Phone number is already registered."}' }) });
  assert.match((await fx.register({ id: "u", email: "a@b.com", name: "A" }, { phone: "+971501234567" })).message, /Linking it now/);
  assert.ok(!sql.some((q) => /'error' else/.test(q)));
});
