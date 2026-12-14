// Connection to the TA backend server (VITE_TA_SERVER_URL) and the login.
//
//   Login     Supabase Auth on the heatmap project (email link).
//             Required whenever the app reads live data; the server checks the
//             @gquants.com allow-list again on every call.
//   Server    alerts on Telegram, tasks, the GQ agent, push notifications and
//             account sync of watchlists / alerts / notes / layouts.
// Without VITE_TA_SERVER_URL the app still works; those features say so.
import { createClient } from "@supabase/supabase-js";
import { load, save, setSyncHook, localKeys, clearAccountData } from "./storage.js";

const env = import.meta.env;
export const SERVER_URL = (env.VITE_TA_SERVER_URL || "").replace(/\/$/, "");
export const SERVER_ON = !!SERVER_URL;
const SB_ON = !!(env.VITE_SUPABASE_URL && env.VITE_SUPABASE_ANON_KEY) && env.VITE_DATA_SOURCE !== "demo";
// Sign-in has its own Supabase project (owner, 2026-11-25), apart from the heatmap's data project above.
const AUTH_URL = env.VITE_AUTH_SUPABASE_URL || env.VITE_SUPABASE_URL;
const AUTH_KEY = env.VITE_AUTH_SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY;
export const LOGIN_REQUIRED = SB_ON && (env.VITE_REQUIRE_LOGIN !== "false" || (typeof window !== "undefined" && window.__GQ_CHAT_ONLY === true)); // GQ Chat always needs a login
export const ALLOWED_DOMAINS = String(env.VITE_ALLOWED_EMAIL_DOMAINS || "gquants.com").split(/[\s,]+/).filter(Boolean).map((x) => x.toLowerCase());
export const SYNC_KEYS = /^(watchlists|alerts\.rules|alerts\.inbox|notes|screens|workspaces|workspace\.current|layout\.[A-Za-z]+|paper|settings|assistant\.history|agent\.history|agent\.convos|research\.reports|tickers|navCollapsed|drawings|chartlab|chartlab\.templates|scanners|customIndices|deriv\.positions|deriv\.journal|deriv\.screens|deriv\.events|deriv\.alerts|deriv\.risk|deriv\.coach|customIndicators|projections|indSettings|tiles\.shortcuts|analyst\.studies|events|gp\.configs|brp\.baskets|portfolios|watchlists\.prefs|home\.layout|backtest\.patterns|indicatorSets|tiles\.studies|stock\.studies|portfolio\.cols|tiles\.current|stock\.tab|menu\.prefs|ui\.sounds|ui\.features|home\.launch|home\.cols|heatmaps\.order(\.v2)?|heatmaps\.hidden|navWidth(\.v2)?|analysis\.tiles|analysis\.tilesCols|intraday\.studies|intraday\.ma|paper\.deriv|pms\.limits|pms\.compare|orb\.list|stocks\.recent|newstv\.wall|tables\.[A-Za-z0-9_]+)$/;

export const auth = SB_ON ? createClient(AUTH_URL, AUTH_KEY, { auth: { persistSession: true, autoRefreshToken: true, storageKey: "gqta-auth", detectSessionInUrl: true } }).auth : null;

export const emailAllowed = (email) => ALLOWED_DOMAINS.includes(String(email || "").toLowerCase().split("@")[1] || "");

async function token() {
  if (!auth) return null;
  const { data } = await auth.getSession();
  return data.session?.access_token || null;
}

/** The login headers every call to the server carries (also used for file uploads / downloads). */
export async function authHeaders() {
  const t = await token();
  return { ...(t ? { authorization: `Bearer ${t}` } : {}), ...(!t && env.VITE_DEV_EMAIL ? { "x-dev-email": env.VITE_DEV_EMAIL } : {}) };
}

export async function api(method, path, body) {
  if (!SERVER_ON) throw new Error("The Technical Analysis server is not connected (VITE_TA_SERVER_URL).");
  const t = await token();
  let r;
  // the agent can think for a couple of minutes; everything else should answer well within one
  const ms = /\/api\/agent/.test(path) ? 180_000 : 60_000;
  try { r = await fetch(SERVER_URL + path, {
    signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined,
    method,
    headers: { "content-type": "application/json", ...(t ? { authorization: `Bearer ${t}` } : {}), ...(!t && env.VITE_DEV_EMAIL ? { "x-dev-email": env.VITE_DEV_EMAIL } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  }); } catch (e) { throw new Error(e?.name === "TimeoutError" ? "The server took too long to answer. Try again." : "Could not reach the server. Check the connection and try again."); }
  let j = null;
  try { j = await r.json(); } catch { /* empty */ }
  if (!r.ok) throw new Error(j?.error || `server answered HTTP ${r.status}`);
  return j;
}

// ---- account sync of user documents ------------------------------------------
const timers = new Map();
let syncing = false;
function push(key, value) {
  if (!SYNC_KEYS.test(key)) return;
  clearTimeout(timers.get(key));
  timers.set(key, setTimeout(() => { api("PUT", `/api/docs/${encodeURIComponent(key)}`, { value }).catch((e) => console.warn(`[sync] ${key}: ${e.message}`)); }, 800));
}

/** After sign-in: the account's copy wins; keys only this browser has are uploaded. */
export async function startSync(owner) {
  if (!SERVER_ON || syncing) return;
  syncing = true;
  // Lists kept in this browser belong to whoever was signed in when they were saved. After a switch to another account
  // they must not be uploaded into it: drop them and take the new account's own copy from the server.
  const who = String(owner || "").toLowerCase();
  let prev = null; try { prev = localStorage.getItem("gq.syncOwner"); } catch { /* blocked */ }
  if (who && prev && prev !== who) clearAccountData();
  if (who) { try { localStorage.setItem("gq.syncOwner", who); } catch { /* blocked */ } }
  const remote = await api("GET", "/api/docs");
  for (const [k, v] of Object.entries(remote)) if (SYNC_KEYS.test(k)) save(k, v, { fromServer: true });
  for (const k of localKeys()) if (SYNC_KEYS.test(k) && !(k in remote)) { const v = load(k, undefined); if (v !== undefined) push(k, v); }
  setSyncHook(push);
}

/** Download a file from the server with the login token (the browser cannot add the header to a plain link). */
export async function downloadFromServer(path, filename) {
  if (!SERVER_ON) throw new Error("The Technical Analysis server is not connected (VITE_TA_SERVER_URL).");
  const r = await fetch(SERVER_URL + path, { headers: await authHeaders() });
  if (!r.ok) { let m = `server answered HTTP ${r.status}`; try { m = (await r.json()).error || m; } catch { /* not json */ } throw new Error(m); }
  const url = URL.createObjectURL(await r.blob());
  const a = document.createElement("a");
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** POST that answers with a file (PDF / ZIP): downloads it. Long timeout: GRIR batches render up to 200 charts. */
export async function postDownload(path, body, fallbackName = "download") {
  if (!SERVER_ON) throw new Error("The Technical Analysis server is not connected (VITE_TA_SERVER_URL).");
  const r = await fetch(SERVER_URL + path, { method: "POST", headers: { "content-type": "application/json", ...(await authHeaders()) }, body: JSON.stringify(body),
    signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(300_000) : undefined });
  if (!r.ok) { let m = `server answered HTTP ${r.status}`; try { m = (await r.json()).error || m; } catch { /* not json */ } throw new Error(m); }
  const name = (r.headers.get("content-disposition") || "").match(/filename="([^"]+)"/)?.[1] || fallbackName;
  const url = URL.createObjectURL(await r.blob());
  const a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return name;
}
/** POST with a long timeout that answers JSON (GRIR preview). */
export async function postLong(path, body, ms = 300_000) {
  if (!SERVER_ON) throw new Error("The Technical Analysis server is not connected (VITE_TA_SERVER_URL).");
  let r;
  try { r = await fetch(SERVER_URL + path, { method: "POST", headers: { "content-type": "application/json", ...(await authHeaders()) }, body: JSON.stringify(body),
    signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined }); }
  catch (e) { throw new Error(e?.name === "TimeoutError" ? "The server took too long to answer. Try fewer stocks." : "Could not reach the server."); }
  let j = null; try { j = await r.json(); } catch { /* empty */ }
  if (!r.ok) throw new Error(j?.error || `server answered HTTP ${r.status}`);
  return j;
}
