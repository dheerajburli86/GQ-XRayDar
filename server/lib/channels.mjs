// Extra alert delivery channels besides Telegram and phone push:
//   email     from a Gmail account (GMAIL_USER and GMAIL_APP_PASSWORD, a Google app password), else through
//             Resend (RESEND_API_KEY, ALERT_EMAIL_FROM); off when neither is set
//   webhook   POST JSON to the user's own https URL, signed with HMAC-SHA256
//             (header x-xraydar-signature) using WEBHOOK_SIGNING_SECRET
import crypto from "node:crypto";
import nodemailer from "nodemailer";

const PRIVATE = /^(localhost\.?$|127\.|10\.|192\.168\.|169\.254\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[|metadata\.)|\.(internal|local|localhost)\.?$/i;
export function webhookAllowed(url) {
  try { const u = new URL(url); return u.protocol === "https:" && !PRIVATE.test(u.hostname); } catch { return false; }
}

export function createChannels(cfg, fetchImpl = fetch, log = console.log, transport = nodemailer.createTransport) {
  const gmail = cfg.gmailUser && cfg.gmailPassword ? transport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: cfg.gmailUser, pass: cfg.gmailPassword }, connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 20000 }) : null;
  const email = {
    enabled: !!gmail || !!cfg.resendKey,
    async send(to, subject, text, { file = null, replyTo } = {}) {
      if (gmail) { try { await gmail.sendMail({ from: { name: "GQ XRayDar", address: cfg.gmailUser }, to, subject, text, ...(replyTo ? { replyTo } : {}), ...(file ? { attachments: [{ filename: file.name, content: file.data, contentType: file.mime }] } : {}) }); return true; } catch (e) { throw new Error(e.code === "EAUTH" ? "Gmail refused the sign-in: check GMAIL_USER and GMAIL_APP_PASSWORD" : `email ${e.code || "failed"}`); } }
      const r = await fetchImpl("https://api.resend.com/emails", { method: "POST", headers: { authorization: `Bearer ${cfg.resendKey}`, "content-type": "application/json" }, body: JSON.stringify({ from: cfg.alertEmailFrom, to: [to], subject, text, ...(replyTo ? { reply_to: replyTo } : {}), ...(file ? { attachments: [{ filename: file.name, content: file.data.toString("base64") }] } : {}) }), signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error(`email HTTP ${r.status}`);
      return true;
    },
  };
  const webhook = {
    enabled: true,
    async send(url, payload) {
      if (!webhookAllowed(url)) throw new Error("webhook URL must be public https");
      const body = JSON.stringify(payload);
      const sig = cfg.webhookSecret ? crypto.createHmac("sha256", cfg.webhookSecret).update(body).digest("hex") : null;
      const r = await fetchImpl(url, { method: "POST", redirect: "error", headers: { "content-type": "application/json", ...(sig ? { "x-xraydar-signature": sig } : {}) }, body, signal: AbortSignal.timeout(10000) });
      if (!r.ok) throw new Error(`webhook HTTP ${r.status}`);
      return true;
    },
  };
  void log;
  return { email, webhook };
}
