import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { Readable } from "node:stream";
import { createFinxrayWebhook, verifySignature } from "../server/lib/finxrayWebhook.mjs";

const sign = (s, b) => crypto.createHmac("sha256", s).update(b).digest("hex");
const mk = (body, headers) => Object.assign(Readable.from([Buffer.from(body)]), { headers });
const pool = () => { const rows = []; return { rows, query: async (_q, a) => { if (rows.some((r) => r[0] && r[0] === a[0])) return { rowCount: 0 }; rows.push(a); return { rowCount: 1 }; } }; };

test("signature must match the raw body", () => {
  assert.ok(verifySignature("s", "abc", sign("s", "abc")));
  assert.ok(verifySignature("s", "abc", "sha256=" + sign("s", "abc")));
  assert.ok(!verifySignature("s", "abd", sign("s", "abc")));
  assert.ok(!verifySignature("", "abc", sign("", "abc")));
});
test("accepts a signed event once, ignores a repeat, rejects bad signature", async () => {
  const p = pool(), h = createFinxrayWebhook({ pool: p, secret: "s" }), body = JSON.stringify({ id: "e1", type: "news" });
  assert.deepEqual(await h.receive(mk(body, { "x-signature": sign("s", body) })), { ok: true, duplicate: false });
  assert.deepEqual(await h.receive(mk(body, { "x-signature": sign("s", body) })), { ok: true, duplicate: true });
  await assert.rejects(h.receive(mk(body, { "x-signature": "bad" })), { status: 401 });
  await assert.rejects(createFinxrayWebhook({ pool: p, secret: "" }).receive(mk(body, {})), { status: 503 });
});
