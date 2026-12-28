// Sign-in for the small XRDinvesting app: email or phone + password in, a session out. The app itself holds no key.
import { HttpError } from "./http.mjs";
export function createAppLogin({ cfg, limiter, phoneLogin, fetchImpl = fetch }) {
  async function ask(grant, body, wrong) {
    let r; try { r = await fetchImpl(`${cfg.authUrl}/auth/v1/token?grant_type=${grant}`, { method: "POST", signal: AbortSignal.timeout(15_000), headers: { apikey: cfg.authAnonKey, "content-type": "application/json" }, body: JSON.stringify(body) }); } catch { throw new HttpError(503, "The sign-in system did not answer. Please try again."); }
    const j = await r.json().catch(() => ({}));
    if (r.ok && j.access_token) return { access_token: j.access_token, refresh_token: j.refresh_token, expires_in: j.expires_in || 3600 };
    const code = String(j.error_code || j.code || j.error || "none").slice(0, 60); console.log(`[app sign-in] refused: ${grant} ${r.status} ${code}`); // the reason only: never the address or the password
    if (/email_not_confirmed|user_banned/.test(code)) throw new HttpError(403, "This account is not active. Please ask an XRayDar admin.");
    if (grant === "password" && !/invalid_credentials|invalid_grant|validation_failed/.test(code) && r.status < 500 && r.status !== 429) throw new HttpError(502, `The sign-in system refused the request (${code}).`);
    throw r.status >= 500 || r.status === 429 ? new HttpError(503, "The sign-in system is busy. Please try again in a minute.") : new HttpError(401, wrong);
  }
  return {
    async login({ login, password, ip }) {
      const who = String(login || "").trim().slice(0, 200), pass = String(password || "").slice(0, 200); if (!who || !pass) throw new HttpError(400, "Enter your email or phone number, and your password.");
      if (!who.includes("@")) return { expires_in: 3600, ...(await phoneLogin({ phone: who, password: pass, ip })) };
      limiter.check(`app:${who.toLowerCase()}`); return ask("password", { email: who, password: pass }, "Wrong email or password.");
    },
    refresh: ({ refresh_token: t }) => { if (typeof t !== "string" || t.length < 8 || t.length > 2000) throw new HttpError(400, "no session"); return ask("refresh_token", { refresh_token: t }, "Please sign in again."); },
  };
}
