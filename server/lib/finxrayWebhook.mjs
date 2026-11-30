// Receiver for events the GQ FinXray / GQuants API feed pushes to us.
// The request is accepted only when its HMAC-SHA256 signature (hex, optional "sha256=" prefix) over the RAW body
// matches FINXRAY_WEBHOOK_SECRET. The header name is configurable; the common ones are tried. Nothing is trusted
// from the body before the signature passes. Stored in tas_finxray_event; a repeated event id is ignored.
import crypto from "node:crypto";
import { HttpError } from "./http.mjs";

const HEADERS = ["x-finxray-signature", "x-signature", "x-webhook-signature", "x-hub-signature-256"];

export function signatureOf(headers, extra) {
  for (const h of [extra, ...HEADERS].filter(Boolean)) { const v = headers[String(h).toLowerCase()]; if (v) return String(v).trim(); }
  return "";
}

export function verifySignature(secret, raw, given) {
  if (!secret || !given) return false;
  const want = crypto.createHmac("sha256", secret).update(raw).digest("hex");
  const got = given.replace(/^sha256=/i, "").toLowerCase();
  const a = Buffer.from(want), b = Buffer.from(got);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function readRaw(req, limit = 1_000_000) {
  let size = 0; const chunks = [];
  for await (const c of req) { size += c.length; if (size > limit) throw new HttpError(413, "request too large"); chunks.push(c); }
  return Buffer.concat(chunks);
}

export function createFinxrayWebhook({ pool, secret, headerName = "" }) {
  return {
    enabled: !!secret,
    async receive(req) {
      if (!secret) throw new HttpError(503, "webhook not configured");
      const raw = await readRaw(req);
      if (!verifySignature(secret, raw, signatureOf(req.headers, headerName))) throw new HttpError(401, "bad signature");
      let body;
      try { body = JSON.parse(raw.toString("utf8")); } catch { throw new HttpError(400, "invalid JSON"); }
      const eventId = String(req.headers["x-event-id"] || body?.id || body?.event_id || "").slice(0, 200) || null;
      const type = String(body?.type || body?.event || body?.event_type || "").slice(0, 100) || null;
      const r = await pool.query(
        `insert into tas_finxray_event (event_id, event_type, payload) values ($1, $2, $3::jsonb) on conflict do nothing returning id`,
        [eventId, type, JSON.stringify(body)]);
      return { ok: true, duplicate: r.rowCount === 0 };
    },
  };
}
