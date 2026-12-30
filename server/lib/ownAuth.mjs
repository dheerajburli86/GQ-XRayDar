// GQ Chat's own sign-in: it answers the same calls as Supabase Auth (/auth/v1/...), so the page and auth.mjs work unchanged, but accounts and
// passwords stand in GQ Chat's own database. Passwords are kept only as scrypt hashes, sessions and reset codes only as SHA-256 hashes.
import crypto from "node:crypto";
import { promisify } from "node:util";
import { HttpError } from "./http.mjs";
import { isPhoneEmail } from "./phoneLogin.mjs";
const scrypt = promisify(crypto.scrypt), COST = { N: 32768, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };
const sha = (s) => crypto.createHash("sha256").update(String(s)).digest("hex"), b64 = (x) => Buffer.from(x).toString("base64url");
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
/** Any 4 characters (Sir and owner, 30 Dec 2026: simple and unrestricted). Wrong tries are limited, which is what protects a short password. */
export const MIN_PASSWORD = 4;
export async function hashPassword(p) { const salt = crypto.randomBytes(16); return `s1$${salt.toString("base64url")}$${(await scrypt(String(p), salt, 32, COST)).toString("base64url")}`; }
export async function checkPassword(p, stored) { const [v, s, h] = String(stored || "").split("$"); if (v !== "s1") return false; return same((await scrypt(String(p), Buffer.from(s, "base64url"), 32, COST)).toString("base64url"), h); }
const HOUR = 3600, SESSION_DAYS = 90;
const bad = (status, code, msg) => ({ status, body: { code: status, error_code: code, msg } });

export function createOwnAuth({ pool, secret, limiter, mail = null, appUrl = "", now = () => Date.now() }) {
  const one = async (sql, args) => (await pool.query(sql, args)).rows[0] || null;
  let dummy = null; // a sign-in for an unknown address takes as long as one with a wrong password
  const sign = (p) => { const h = `${b64('{"alg":"HS256","typ":"JWT"}')}.${b64(JSON.stringify(p))}`; return `${h}.${crypto.createHmac("sha256", secret).update(h).digest("base64url")}`; };
  function read(token) {
    const [h, p, s] = String(token || "").split("."); if (!s || !same(crypto.createHmac("sha256", secret).update(`${h}.${p}`).digest("base64url"), s)) return null;
    try { const j = JSON.parse(Buffer.from(p, "base64url").toString()); return j.exp * 1000 > now() ? j : null; } catch { return null; }
  }
  const userOut = (u) => ({ id: u.id, aud: "authenticated", role: "authenticated", email: u.email, email_confirmed_at: u.created_at, user_metadata: { full_name: u.name, name: u.name }, app_metadata: { provider: "email", providers: ["email"] }, identities: [], created_at: u.created_at });
  function session(u, refresh) {
    const iat = Math.floor(now() / 1000), access_token = sign({ sub: u.id, aud: "authenticated", role: "authenticated", email: u.email, session_id: sha(refresh).slice(0, 32), iat, exp: iat + HOUR });
    return { access_token, token_type: "bearer", expires_in: HOUR, expires_at: iat + HOUR, refresh_token: refresh, user: userOut(u) };
  }
  async function open(u) { // one session a device; it lasts 90 days from the last use
    const t = crypto.randomBytes(32).toString("base64url");
    await pool.query(`insert into ss_session (token_hash, user_id, expires_at) values ($1, $2, now() + $3::int * interval '1 day')`, [sha(t), u.id, SESSION_DAYS]);
    pool.query(`delete from ss_session where expires_at < now()`).catch(() => {});
    return { status: 200, body: session(u, t) };
  }
  const current = async (headers) => { // the access token is good only while its session still exists: signing out or a new password ends it
    const j = read(String(headers.authorization || headers.Authorization || "").replace(/^Bearer /, "")); if (!j) return null;
    const u = await one(`select l.* from ss_login l join ss_session s on s.user_id = l.id and left(s.token_hash, 32) = $2 and s.expires_at > now() where l.id = $1`, [j.sub, j.session_id]); return u ? { u, sid: j.session_id } : null;
  };
  const passOk = (p) => (String(p || "").length < MIN_PASSWORD ? `Use a password of at least ${MIN_PASSWORD} characters.` : String(p).length > 72 ? "Use a password of at most 72 characters." : null);
  async function setPass(id, p) { return (await pool.query(`update ss_login set pass = $2 where id = $1`, [id, await hashPassword(p)])).rowCount > 0; }

  /** One /auth/v1 call: {status, body}. */
  async function handle(method, path, { headers = {}, body = {}, query = new URLSearchParams(), ip = "" } = {}) {
    if (method === "POST" && path === "/token") {
      const grant = query.get("grant_type");
      if (grant === "password") {
        const email = String(body.email || "").trim().replace(/\s+/g, " ").toLowerCase().slice(0, 200); limiter.check(`pw:${email}`); if (ip) limiter.check(`pw-ip:${ip}`, 60);
        // an address (real or made up) or a username, which never holds an @
        const u = await one(email.includes("@") ? `select * from ss_login where email = $1` : `select l.* from ss_login l join tas_user t on t.id = l.id where lower(t.username) = $1`, [email]); dummy ||= await hashPassword("no such account");
        if (!(await checkPassword(String(body.password || "").slice(0, 200), u?.pass || dummy)) || !u) return bad(400, "invalid_credentials", "Invalid login credentials");
        limiter.clear?.(`pw:${email}`); return open(u); // only wrong passwords count: a bot may sign in often
      }
      if (grant === "refresh_token") {
        const h = sha(body.refresh_token), u = await one(`with s as (update ss_session set expires_at = now() + $2::int * interval '1 day' where token_hash = $1 and expires_at > now() returning user_id) select l.* from ss_login l join s on s.user_id = l.id`, [h, SESSION_DAYS]);
        return u ? { status: 200, body: session(u, body.refresh_token) } : bad(400, "refresh_token_not_found", "Invalid Refresh Token: Refresh Token Not Found");
      }
      return bad(400, "validation_failed", "unsupported grant");
    }
    if (method === "POST" && path === "/recover") {
      const email = String(body.email || "").trim().toLowerCase(); limiter.check(`reset:${email}`); if (ip) limiter.check(`reset-ip:${ip}`);
      if (!mail) return bad(400, "smtp_not_set", "Error sending recovery email");
      const u = isPhoneEmail(email) ? null : await one(`select * from ss_login where email = $1`, [email]);
      if (u) { // said the same way whether or not the account exists
        const t = crypto.randomBytes(32).toString("base64url"), code = String(crypto.randomInt(0, 1e8)).padStart(8, "0");
        await pool.query(`insert into ss_reset (user_id, token_hash, code_hash, expires_at) values ($1, $2, $3, now() + interval '1 hour') on conflict (user_id) do update set token_hash = excluded.token_hash, code_hash = excluded.code_hash, tries = 0, expires_at = excluded.expires_at`, [u.id, sha(t), sha(`${u.id}:${code}`)]);
        mail(u.email, "Reset your GQ Chat password", `Open this link to choose a new password:\n${appUrl}/?token_hash=${t}&type=recovery\n\nOr type this code in the app: ${code}\n\nBoth work once, for one hour. If you did not ask for this, ignore this email.`).catch((e) => console.log(`[auth] reset mail: ${e.message}`));
      }
      return { status: 200, body: {} };
    }
    if (method === "POST" && path === "/verify") {
      if (ip) limiter.check(`verify-ip:${ip}`); let r = null;
      if (body.token_hash) r = await one(`select * from ss_reset where token_hash = $1 and expires_at > now()`, [sha(body.token_hash)]);
      else if (body.email && body.token) { r = await one(`update ss_reset set tries = tries + 1 where user_id = (select id from ss_login where email = $1) and expires_at > now() and tries < 6 returning *`, [String(body.email).trim().toLowerCase()]); if (r && !same(r.code_hash, sha(`${r.user_id}:${body.token}`))) r = null; }
      if (!r) return bad(403, "otp_expired", "Token has expired or is invalid");
      await pool.query(`delete from ss_reset where user_id = $1`, [r.user_id]); return open(await one(`select * from ss_login where id = $1`, [r.user_id]));
    }
    const me = await current(headers); if (!me) return bad(403, "bad_jwt", "invalid or expired session");
    if (method === "GET" && path === "/user") return { status: 200, body: userOut(me.u) };
    if (method === "PUT" && path === "/user") {
      if (body.password !== undefined) {
        const why = passOk(body.password); if (why) return bad(422, "weak_password", why); if (await checkPassword(body.password, me.u.pass)) return bad(422, "same_password", "New password should be different from the old password.");
        await setPass(me.u.id, body.password); await pool.query(`delete from ss_session where user_id = $1 and left(token_hash, 32) <> $2`, [me.u.id, me.sid]);
      }
      return { status: 200, body: userOut(me.u) };
    }
    if (method === "POST" && path === "/logout") { await pool.query(query.get("scope") === "global" ? `delete from ss_session where user_id = $1` : `delete from ss_session where user_id = $1 and left(token_hash, 32) = $2`, query.get("scope") === "global" ? [me.u.id] : [me.u.id, me.sid]); return { status: 204, body: null }; }
    return bad(404, "not_found", "not found");
  }
  /** The same interface as authAdmin.mjs, for signing up. */
  const admin = {
    async createUser(email, password, name) {
      const why = passOk(password); if (why) throw new HttpError(400, why);
      const r = await one(`insert into ss_login (email, pass, name) values ($1, $2, $3) on conflict (email) do nothing returning id`, [email.toLowerCase(), await hashPassword(password), name]);
      if (!r) throw new HttpError(409, "An account with this email already exists. Sign in instead."); return r.id;
    },
    async setPassword(id, p) { const ok = await setPass(id, p); await pool.query(`delete from ss_session where user_id = $1`, [id]); return ok; },
  };
  /** auth.mjs and phoneLogin.mjs ask the sign-in system over HTTP; here it is the same process. */
  const fetchImpl = async (url, o = {}) => {
    const u = new URL(url), h = Object.fromEntries(Object.entries(o.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
    const r = await handle(o.method || "GET", u.pathname.replace(/^\/auth\/v1/, ""), { headers: h, query: u.searchParams, body: o.body ? JSON.parse(o.body) : {} }).catch((e) => ({ status: e.status || 500, body: { msg: e.message } }));
    return { ok: r.status < 400, status: r.status, json: async () => r.body };
  };
  return { handle, admin, fetchImpl };
}
