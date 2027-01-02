// GQ FinXray partner integration (GQuants). Secret comes ONLY from the environment (FINXRAY_JWT_SECRET), never from git.
// - register(): POST <base>/accounts/partner/register/ with a short-lived HS256 JWT
// - alerts():   GET  <base>/admin/partner/get-notifications/ with X-API-Key = HS256 JWT (login_source + user_id)
// - webhook():  POST /api/webhooks/finxray?jwt=<HS256 token>, empty body; verified with the same secret.
// Alert text is HTML from a third party: it is reduced to a small safe subset here before it reaches the browser.
import crypto from "node:crypto";
import { HttpError } from "./http.mjs";
import { isPhoneEmail } from "./phoneLogin.mjs";

const b64u = (b) => Buffer.from(b).toString("base64url");

export function signJwt(claims, secret, ttlSec = 300) {
  const iat = Math.floor(Date.now() / 1000);
  const head = b64u(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64u(JSON.stringify({ ...claims, iat, exp: iat + ttlSec }));
  const sig = crypto.createHmac("sha256", secret).update(`${head}.${body}`).digest("base64url");
  return `${head}.${body}.${sig}`;
}

export function verifyJwt(token, secret, { allowExpired = false } = {}) {
  if (!secret || typeof token !== "string") return null;
  const p = token.split(".");
  if (p.length !== 3) return null;
  let head;
  try { head = JSON.parse(Buffer.from(p[0], "base64url").toString("utf8")); } catch { return null; }
  if (head?.alg !== "HS256") return null;
  const want = crypto.createHmac("sha256", secret).update(`${p[0]}.${p[1]}`).digest();
  let got; try { got = Buffer.from(p[2], "base64url"); } catch { return null; }
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
  let claims; try { claims = JSON.parse(Buffer.from(p[1], "base64url").toString("utf8")); } catch { return null; }
  if (!claims || typeof claims !== "object") return null;
  if (!allowExpired && claims.exp != null && Number(claims.exp) < Math.floor(Date.now() / 1000)) return null;
  return claims;
}

const ALLOWED = new Set(["b", "strong", "i", "em", "u", "br", "p", "ul", "ol", "li", "s", "code"]);
const esc = (s) => s.replace(/&(?!(amp|lt|gt|quot|#39|#\d+);)/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// Keep a few formatting tags (no attributes) and https links; everything else is text.
export function safeHtml(html) {
  const src = String(html ?? "").slice(0, 20000).replace(/<(script|style)[\s\S]*?<\/\1>/gi, "");
  let out = "", last = 0, m;
  const re = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)([^<>]*)>/g;
  while ((m = re.exec(src))) {
    out += esc(src.slice(last, m.index)); last = re.lastIndex;
    const name = m[2].toLowerCase();
    if (ALLOWED.has(name)) out += `<${m[1]}${name}>`;
    else if (name === "a") {
      if (m[1]) out += "</a>";
      else {
        const h = /href\s*=\s*"(https:\/\/[^"\s<>]*)"/i.exec(m[3]) || /href\s*=\s*'(https:\/\/[^'\s<>]*)'/i.exec(m[3]);
        out += h ? `<a href="${h[1].replace(/"/g, "%22")}" target="_blank" rel="noopener noreferrer">` : "<a>";
      }
    }
  }
  return out + esc(src.slice(last));
}

const httpsOnly = (u) => (typeof u === "string" && /^https:\/\/[^\s"<>]+$/i.test(u) ? u : null);

export function cleanNotification(n) {
  return {
    id: String(n?.id ?? ""),
    html: safeHtml(n?.text),
    images: (Array.isArray(n?.image_urls) ? n.image_urls : []).map(httpsOnly).filter(Boolean).slice(0, 6),
    sentAt: n?.sent_at ?? null,
  };
}

/** "+97150..." -> "+971": FinXray refuses a number without its country code written apart. */
export function dialCode(phone) {
  const d = /^\+([1-9]\d{6,14})$/.exec(String(phone ?? ""))?.[1];
  if (!d) return "";
  if (d[0] === "1" || d[0] === "7") return `+${d[0]}`;
  return `+${/^(2[07]|3[0-469]|4[013-9]|5[1-8]|6[0-6]|8[1246]|9[0-58])/.test(d) ? d.slice(0, 2) : d.slice(0, 3)}`;
}

const clean = (s, n) => String(s ?? "").trim().slice(0, n);

export function createFinxray({ pool, secret, baseUrl = "https://gquants.com/api", loginSource = "gqxraydar", fetchImpl = fetch }) {
  const base = String(baseUrl).replace(/\/+$/, "");
  const need = () => { if (!secret) throw new HttpError(503, "GQ FinXray is not switched on for this server yet."); };
  const call = async (path, init) => {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 20000);
    try {
      const res = await fetchImpl(`${base}${path}`, { ...init, signal: ctl.signal });
      const text = await res.text(); let body = null; try { body = JSON.parse(text); } catch { /* not json */ }
      return { status: res.status, body };
    } catch { throw new HttpError(502, "GQ FinXray did not answer. Try again in a minute."); } finally { clearTimeout(t); }
  };
  const words = (x) => (x && typeof x === "object" ? Object.values(x).map(words).filter(Boolean).join(" ") : String(x ?? ""));
  const msgOf = (r) => clean(words(r.body?.message) || words(r.body?.error) || words(r.body?.detail) || (r.status === 404 ? "No users found" : `FinXray answered ${r.status}`), 200);

  // One question to FinXray about one account's alerts. 404 = it knows of none.
  const ask = async (fid, params) => {
    const r = await call(`/admin/partner/get-notifications/?${new URLSearchParams(params)}`, { headers: { "X-API-Key": signJwt({ login_source: loginSource, user_id: fid }, secret) } });
    if (r.status === 404) return { list: [], more: false, missing: msgOf(r) };
    if (r.status >= 300 || (r.body && Number(r.body.error_code) > 0)) throw new HttpError(502, msgOf(r));
    return { list: (r.body?.data?.notifications || []).map(cleanNotification).filter((a) => a.id), more: r.body?.data?.pagination?.has_next === true };
  };
  const keep = async (fid, list) => {
    if (!list.length) return 0;
    const rows = list.map((a) => ({ id: a.id, html: a.html, images: a.images, sent: a.sentAt && !Number.isNaN(Date.parse(a.sentAt)) ? new Date(a.sentAt).toISOString() : null }));
    const r = await pool.query(`insert into tas_finxray_alert (finxray_user_id, alert_id, html, images, sent_at)
      select $1, x.id, x.html, x.images, coalesce(x.sent, now()) from jsonb_to_recordset($2::jsonb) x(id text, html text, images jsonb, sent timestamptz)
      on conflict (finxray_user_id, alert_id) do nothing`, [fid, JSON.stringify(rows)]);
    return r.rowCount || 0;
  };
  // Everything new in one account, page by page. FinXray answers a time range only for the last 7 days; the first time the newest 50 are asked too,
  // because they can be older than that. A day is read again each time, so an alert that arrives late is not missed.
  const syncOne = async (fid) => {
    const last = (await pool.query(`select max(sent_at) t from tas_finxray_alert where finxray_user_id = $1`, [fid])).rows[0]?.t;
    const iso = (t) => `${new Date(t).toISOString().slice(0, 19)}Z`, now = Date.now(), week = now - 7 * 86400_000 + 120_000;
    const from = last ? Math.max(week, new Date(last).getTime() - 86400_000) : week;
    let added = last ? 0 : await keep(fid, (await ask(fid, { n: "50", page_size: "50" })).list);
    for (let page = 1; page <= 60; page++) {
      const r = await ask(fid, { start_datetime: iso(from), end_datetime: iso(now), page: String(page), page_size: "50" });
      added += await keep(fid, r.list);
      // "No users found": FinXray does not open this account to us. Kept as the reason, or an empty page could not be told from a quiet week.
      if (r.missing && page === 1 && !last && !added) throw new HttpError(404, `FinXray: ${r.missing}`);
      if (!r.more) break;
    }
    return added;
  };
  const syncUser = async (x) => {
    try {
      const added = await syncOne(x.finxray_user_id);
      await pool.query(`update tas_finxray_user set sync_at = now(), sync_error = null where user_id = $1`, [x.user_id]);
      return added;
    } catch (e) { await pool.query(`update tas_finxray_user set sync_at = now(), sync_error = $2 where user_id = $1`, [x.user_id, clean(e.message, 200)]); throw e; }
  };

  return {
    enabled: !!secret,
    // Every linked account, one after the other; one person's failure never stops the others.
    async syncAll(log = () => {}) {
      if (!secret) return { people: 0, added: 0, failed: 0 };
      const { rows } = await pool.query(`select f.user_id, f.finxray_user_id from tas_finxray_user f join tas_user u on u.id = f.user_id
        where f.finxray_user_id is not null and u.role <> 'disabled' order by f.sync_at nulls first`);
      let added = 0, failed = 0;
      const done = new Set();
      for (const x of rows) { if (done.has(x.finxray_user_id)) continue; done.add(x.finxray_user_id); try { added += await syncUser(x); } catch (e) { failed++; log(`[finxray] one account not read: ${e.message}`); } }
      if (added) log(`[finxray] ${added} new alerts for ${rows.length} linked people`);
      return { people: rows.length, added, failed };
    },
    /** In-house people who have a phone number in their profile are linked without having to press anything: one person a call, so answers cannot be mixed up. */
    async linkNext(log = () => {}) {
      if (!secret) return null;
      const u = (await pool.query(`select u.id, u.email, u.display_name from tas_user u where u.role <> 'disabled' and (u.audience = 'inhouse' or u.role = 'admin')
        and u.phone ~ '^\\+[1-9][0-9]{7,14}$' and u.phone not like '+999%' and not exists (select 1 from tas_finxray_user f where f.user_id = u.id and not (f.status = 'error' and f.finxray_user_id is null and f.updated_at < now() - interval '1 day'))
        and not exists (select 1 from tas_finxray_user f where f.status = 'pending' and f.updated_at > now() - interval '15 minutes') order by u.created_at limit 1`)).rows[0];
      if (!u) return null;
      try { await this.register({ id: u.id, email: u.email, name: u.display_name }); log("[finxray] one in-house account sent for linking"); return u.id; }
      catch (e) { log(`[finxray] linking failed: ${e.message}`); return null; }
    },
    /** The person's own feed from our store: newest first, 30 at a time, searchable. Only ever the account linked to THIS person. */
    async feed(userId, { q = "", offset = 0, limit = 30, seen = false } = {}) {
      const x = (await pool.query(`select user_id, finxray_user_id, sync_at, sync_error, seen_at from tas_finxray_user where user_id = $1`, [userId])).rows[0];
      if (!x?.finxray_user_id) return { linked: false, alerts: [], total: 0, fresh: 0 };
      let problem = x.sync_error || null;
      if (secret && !offset && (!x.sync_at || Date.now() - new Date(x.sync_at).getTime() > 60_000)) await syncUser(x).then(() => { problem = null; }, (e) => { problem = e.message; });
      const lim = Math.min(100, Math.max(1, limit | 0)), off = Math.max(0, offset | 0), like = clean(q, 80).replace(/[\\%_]/g, "\\$&");
      const args = [x.finxray_user_id, like ? `%${like}%` : ""];
      const where = `finxray_user_id = $1 and ($2 = '' or regexp_replace(html, '<[^>]*>', '', 'g') ilike $2)`;
      const [{ rows }, { rows: [c] }] = await Promise.all([
        pool.query(`select alert_id, html, images, sent_at from tas_finxray_alert where ${where} order by sent_at desc, alert_id desc limit ${lim} offset ${off}`, args),
        pool.query(`select count(*)::int n, count(*) filter (where sent_at > coalesce($3::timestamptz, 'infinity'))::int fresh from tas_finxray_alert where ${where}`, [...args, x.seen_at])]);
      if (seen) await pool.query(`update tas_finxray_user set seen_at = now() where user_id = $1`, [userId]);
      return { linked: true, total: c.n, fresh: c.fresh, seenAt: x.seen_at, problem, closed: /no users found/i.test(problem || ""), alerts: rows.map((a) => ({ id: a.alert_id, html: a.html, images: a.images || [], sentAt: a.sent_at })) };
    },
    async status(userId) {
      const r = await pool.query(`select finxray_user_id, status, email, phone, first_name, last_name, error, registered_at, updated_at from tas_finxray_user where user_id = $1`, [userId]);
      const x = r.rows[0];
      return { enabled: !!secret, registered: !!x, status: x?.status || "none", firstName: x?.first_name || "", lastName: x?.last_name || "", email: x?.email || "", phone: x?.phone || "", error: x?.error || "", linked: !!x?.finxray_user_id, updatedAt: x?.updated_at || null };
    },
    // The person is already signed in to XRayDar, so their account supplies the details; a body, if any, only overrides.
    async register(user, b = {}) {
      need();
      const full = clean(user?.name || user?.displayName, 160) || (isPhoneEmail(user?.email) ? "" : String(user?.email || "").split("@")[0]);
      const parts = full.split(/\s+/).filter(Boolean);
      const firstName = clean(b.firstName, 80) || clean(parts[0], 80);
      const lastName = clean(b.lastName, 80) || clean(parts.slice(1).join(" "), 80);
      let email = (clean(b.email, 200) || clean(user?.email, 200)).toLowerCase();
      if (isPhoneEmail(email)) email = ""; // a phone-only account has no real email: register with its phone number
      let phone = clean(b.phone, 25).replace(/[^\d+]/g, ""), countryCode = clean(b.countryCode, 6).replace(/[^\d+]/g, "");
      // FinXray sends its alerts on WhatsApp and Telegram: add the account's own phone when it has one so FinXray can find the account
      if (!phone && user?.id) { phone = String((await pool.query(`select phone from tas_user where id = $1`, [user.id])).rows[0]?.phone || ""); }
      if (phone) countryCode = dialCode(phone) || countryCode;
      if (!firstName) throw new HttpError(400, "Your XRayDar account has no name or email to register with.");
      // FinXray keys its accounts (and its WhatsApp / Telegram alerts) on the phone number: without it, FinXray creates a
      // new, empty account instead of finding the one that already follows the person's stocks (10 Dec 2026)
      if (!phone) throw new HttpError(400, "Add your phone number, the one your GQ FinXray WhatsApp / Telegram alerts go to.");
      if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, "That email does not look right.");
      if (phone && (!phone.startsWith("+") || phone.length < 8)) throw new HttpError(400, "Write the phone number with its country code, like +919876543210.");
      const claims = { login_source: loginSource, first_name: firstName, last_name: lastName };
      if (phone) { claims.phone_number = phone; if (countryCode) claims.country_code = countryCode; }
      if (email) claims.email = email;
      await pool.query(
        `insert into tas_finxray_user (user_id, status, email, phone, first_name, last_name, error, registered_at, updated_at)
         values ($1,'pending',$2,$3,$4,$5,null,now(),now())
         on conflict (user_id) do update set status = 'pending',
           email=$2, phone=$3, first_name=$4, last_name=$5, error=null, updated_at=now()`,
        [user.id, email || null, phone || null, firstName, lastName || null]);
      const r = await call("/accounts/partner/register/", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jwt_token: signJwt(claims, secret) }) });
      if (r.status >= 300 || (r.body && Number(r.body.errorCode) > 0)) {
        const e = msgOf(r);
        // The person already has a GQ FinXray account: the webhook brings its id, before or after this answer, so the registration goes on waiting for it
        if (/already\s+registered/i.test(e)) return { ok: true, message: "You already have a GQ FinXray account. Linking it now." };
        await pool.query(`update tas_finxray_user set status = case when finxray_user_id is null then 'error' else 'active' end, error=$2, updated_at=now() where user_id=$1`, [user.id, e]);
        throw new HttpError(400, e);
      }
      return { ok: true, message: "Registered. FinXray confirms your account in a moment." };
    },
    async pending() {
      const r = await pool.query(`select t.user_id, t.pending_finxray_id, t.email, t.phone, t.first_name, t.last_name, t.updated_at, u.email as login
        from tas_finxray_user t left join tas_user u on u.id = t.user_id where t.status='verify' order by t.updated_at desc limit 200`);
      return { pending: r.rows.map((x) => ({ userId: x.user_id, finxrayId: x.pending_finxray_id, login: x.login, name: [x.first_name, x.last_name].filter(Boolean).join(" "), email: x.email, phone: x.phone, at: x.updated_at })) };
    },
    async approve(userId, ok) {
      const x = (await pool.query(`select pending_finxray_id from tas_finxray_user where user_id=$1 and status='verify'`, [userId])).rows[0];
      if (!x) throw new HttpError(404, "Nothing waiting for that person.");
      if (!ok) { await pool.query(`update tas_finxray_user set status = case when finxray_user_id is null then 'error' else 'active' end, pending_finxray_id=null, error='An admin could not confirm the phone number is yours.', updated_at=now() where user_id=$1`, [userId]); return { ok: true }; }
      await pool.query(`update tas_finxray_user set finxray_user_id=pending_finxray_id, pending_finxray_id=null, status='active', error=null, updated_at=now() where user_id=$1`, [userId]).catch((e) => { throw e.code === "23505" ? new HttpError(409, "That GQ FinXray account is already linked to another XRayDar account.") : e; });
      return { ok: true };
    },
    async alerts(userId, { n = 20, page = 1, pageSize = 20, start = "", end = "" } = {}) {
      need();
      const x = (await pool.query(`select finxray_user_id from tas_finxray_user where user_id=$1`, [userId])).rows[0];
      if (!x?.finxray_user_id) return { linked: false, alerts: [], pagination: null };
      const qs = new URLSearchParams();
      if (start || end) { if (start) qs.set("start_datetime", start); if (end) qs.set("end_datetime", end); qs.set("page", String(Math.max(1, page | 0))); qs.set("page_size", String(Math.min(50, Math.max(1, pageSize | 0)))); }
      else qs.set("n", String(Math.min(50, Math.max(1, n | 0))));
      const r = await call(`/admin/partner/get-notifications/?${qs}`, { headers: { "X-API-Key": signJwt({ login_source: loginSource, user_id: x.finxray_user_id }, secret) } });
      if (r.status === 404) return { linked: true, alerts: [], pagination: null };
      if (r.status >= 300 || (r.body && Number(r.body.error_code) > 0)) throw new HttpError(502, msgOf(r));
      return { linked: true, alerts: (r.body?.data?.notifications || []).map(cleanNotification), pagination: r.body?.data?.pagination || null };
    },
    // POST /api/webhooks/finxray?jwt=...  Reply fast; FinXray does not retry.
    async webhook(token) {
      if (!secret) throw new HttpError(503, "webhook not configured");
      const c = verifyJwt(token, secret);
      if (!c) throw new HttpError(401, "bad token");
      const type = clean(c.event_type, 40) || null;
      const fid = c.user_id != null ? String(c.user_id).slice(0, 100) : null;
      const eid = crypto.createHash("sha256").update(token).digest("hex");
      const ins = await pool.query(`insert into tas_finxray_event (event_id, event_type, payload) values ($1,$2,$3::jsonb) on conflict do nothing returning id`, [eid, type, JSON.stringify(c)]);
      if (!ins.rowCount) return { ok: true, duplicate: true };
      if (type === "signup" && fid) {
        const d = c.data && typeof c.data === "object" ? c.data : {};
        const ours = typeof d.jwt === "string" ? verifyJwt(d.jwt, secret, { allowExpired: true }) : null; // our own register token, sent back
        const em = clean(ours?.email || d.email, 200).toLowerCase(), ph = clean(ours?.phone_number || d.phone_number || d.phone, 25).replace(/[^\d+]/g, "");
        let r = await pool.query(
          `update tas_finxray_user set finxray_user_id=$1, status='active', error=null, updated_at=now()
           where user_id = (select user_id from tas_finxray_user where status='pending'
             and ((($2::text <> '') and email = $2) or (($3::text <> '') and phone = $3)) order by (phone is not distinct from nullif($3, '')) desc, updated_at desc limit 1)
             and not exists (select 1 from tas_finxray_user o where o.finxray_user_id = $1) returning user_id`, [fid, em, ph]);
        if (!r.rowCount && !em && !ph) {
          // no identifying data in the event: link only when exactly one registration is waiting (last 15 min)
          r = await pool.query(
            `update tas_finxray_user set finxray_user_id=$1, status='active', error=null, updated_at=now()
             where status='pending' and updated_at > now() - interval '15 minutes'
               and (select count(*) from tas_finxray_user where status='pending' and updated_at > now() - interval '15 minutes') = 1
               and not exists (select 1 from tas_finxray_user o where o.finxray_user_id = $1) returning user_id`, [fid]);
        }
      } else if (type === "signup_error") {
        // FinXray echoes our own register token in data.jwt (signed with our secret, so its claims are ours); its email /
        // phone find the XRayDar registration this answer belongs to
        const d = c.data && typeof c.data === "object" ? c.data : {};
        const ours = typeof d.jwt === "string" ? verifyJwt(d.jwt, secret, { allowExpired: true }) : null;
        const em = clean(ours?.email || d.email, 200).toLowerCase(), ph = clean(ours?.phone_number || d.phone_number || d.phone, 25).replace(/[^\d+]/g, "");
        const reason = clean(d.message || d.error || "FinXray could not create the account", 200);
        const row = (await pool.query(
          `select t.user_id, u.audience, u.role from tas_finxray_user t left join tas_user u on u.id = t.user_id where (t.status='pending' or (t.status='error' and t.updated_at > now() - interval '15 minutes'))
             and ((($1::text <> '') and t.email = $1) or (($2::text <> '') and t.phone = $2)) order by (t.phone is not distinct from nullif($2, '')) desc, t.updated_at desc limit 1`, [em, ph])).rows[0];
        if (row && fid && /already\s+registered/i.test(reason)) {
          // The person already has a GQ FinXray account (the one their WhatsApp / Telegram alerts come from): link to it.
          // Two XRayDar accounts of one person (in-house and personal) may share it.
          if (row.audience === "inhouse" || row.role === "admin")
            await pool.query(`update tas_finxray_user set finxray_user_id=$2, status='active', error=null, updated_at=now() where user_id=$1`, [row.user_id, fid]).catch(async (e) => {
              if (e.code !== "23505") throw e; // the database still allows one XRayDar account each until 20270102000200 has run
              await pool.query(`update tas_finxray_user set status = case when finxray_user_id is null then 'error' else 'active' end, error=$2, updated_at=now() where user_id=$1`, [row.user_id, "That phone number's GQ FinXray account is already linked to another XRayDar account."]);
            });
          // An outside member typed the phone number themselves and nothing proves it is theirs: an admin confirms it first,
          // or anyone could read someone else's alerts by typing their number.
          else await pool.query(`update tas_finxray_user set status='verify', pending_finxray_id=$2, error=null, updated_at=now() where user_id=$1`, [row.user_id, fid]);
        } else if (row) {
          await pool.query(`update tas_finxray_user set status = case when finxray_user_id is null then 'error' else 'active' end, error=$2, updated_at=now() where user_id=$1`, [row.user_id, reason]);
        }
      } else if ((type === "subscription" || type === "payment") && fid) {
        await pool.query(`update tas_finxray_user set plan = coalesce(plan,'{}'::jsonb) || jsonb_build_object($2::text, $3::jsonb), updated_at=now() where finxray_user_id=$1`, [fid, type, JSON.stringify(c.data ?? {})]);
      }
      return { ok: true };
    },
  };
}
