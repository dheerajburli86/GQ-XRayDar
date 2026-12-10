// Sign in with a phone number + password (no SMS, no code). The phone only finds the account; the password is
// what proves it is you, checked by Supabase Auth. Accounts made with a phone alone carry an internal address
// on the never-registrable ".invalid" domain, so nobody can ever receive a reset mail for one.
import { HttpError } from "./http.mjs";
import { cleanPhone } from "./profile.mjs";

export const PHONE_EMAIL_SUFFIX = "@phone.xraydar.invalid";
export const phoneEmail = (phone) => `p${String(phone).replace(/\D/g, "")}${PHONE_EMAIL_SUFFIX}`;
export const isPhoneEmail = (email) => String(email || "").toLowerCase().endsWith(PHONE_EMAIL_SUFFIX);

export function createPhoneLogin({ pool, cfg, limiter, fetchImpl = fetch }) {
  return async function phoneLogin({ phone, password, ip }) {
    let p;
    try { p = cleanPhone(phone); } catch (e) { throw new HttpError(400, e.message); }
    if (!p) throw new HttpError(400, "Enter your phone number.");
    if (!password) throw new HttpError(400, "Enter your password.");
    limiter.check(`phone-ip:${ip}`); limiter.check(`phone:${p}`);
    const wrong = new HttpError(401, "Wrong phone number or password.");
    // a number may belong to more than one account (a person's work and personal ones): the password decides which
    const { rows } = await pool.query(`select email from tas_user where phone = $1 and coalesce(role,'analyst') <> 'disabled' order by created_at limit 5`, [p]);
    let busy = false;
    for (const row of rows) {
      let r;
      try {
        r = await fetchImpl(`${cfg.authUrl}/auth/v1/token?grant_type=password`, {
          method: "POST", signal: AbortSignal.timeout(15_000),
          headers: { apikey: cfg.authAnonKey, "content-type": "application/json" },
          body: JSON.stringify({ email: row.email, password }),
        });
      } catch { throw new HttpError(503, "the sign-in system did not answer; try again in a moment"); }
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.access_token) return { access_token: j.access_token, refresh_token: j.refresh_token };
      if (r.status >= 500) busy = true;
    }
    throw busy ? new HttpError(503, "the sign-in system is busy; try again in a moment") : wrong;
  };
}
