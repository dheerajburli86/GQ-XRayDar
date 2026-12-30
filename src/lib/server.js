// Connection to the TA backend server (VITE_TA_SERVER_URL) and the login.
//
//   Login     Supabase Auth on the heatmap project (email link).
//             Required whenever the app reads live data; the server checks the
//             @gquants.com allow-list again on every call.
//   Server    alerts on Telegram, tasks, the GQ agent, push notifications and
//             account sync of watchlists / alerts / notes / layouts.
// Without VITE_TA_SERVER_URL the app still works; those features say so.
import { createClient } from "@supabase/supabase-js";
import { load, save, setSyncHook, setBeforeSave, localKeys, clearAccountData } from "./storage.js";
import { merge3, same } from "../../server/lib/merge3.mjs";
import { markDirty, clearDirty, isDirty, dirtyBase } from "./syncDirty.js";

const env = import.meta.env;
const trim = (u) => (u || "").replace(/\/$/, "");
// The FastAPI backend (backend/): features and market data through one address, with the login on every request and no database key in the
// browser. Without VITE_API_URL the page talks to ta-server and the database directly, as before.
// Trial: while only VITE_API_TRIAL_URL is set, opening the site with ?backend=new uses the backend in that browser alone (?backend=old goes back).
function trialUrl() {
  try {
    const want = new URLSearchParams(window.location.search).get("backend");
    if (want === "new" || want === "old") localStorage.setItem("gq.backend", want);
    return localStorage.getItem("gq.backend") === "new" ? trim(env.VITE_API_TRIAL_URL) : "";
  } catch { return ""; }
}
// SS Chat is served with its own server behind the same address (plugins/ss-chat/vercel.json), so its address can change without a new build.
const SS_ORIGIN = typeof window !== "undefined" && window.__SS_CHAT === true ? window.location.origin : "";
export const API_URL = SS_ORIGIN || trim(env.VITE_API_URL) || trialUrl();
export const SERVER_URL = API_URL || trim(env.VITE_TA_SERVER_URL);
// Where other programs connect (bots, /v1 with an API key, /mcp): always ta-server itself.
export const PUBLIC_API_URL = trim(env.VITE_TA_SERVER_URL) || SERVER_URL;
export const SERVER_ON = !!SERVER_URL;
const SB_ON = !!(API_URL || (env.VITE_SUPABASE_URL && env.VITE_SUPABASE_ANON_KEY)) && env.VITE_DATA_SOURCE !== "demo";
// Sign-in has its own Supabase project (owner, 2026-11-25), apart from the heatmap's data project above.
const AUTH_URL = SS_ORIGIN || env.VITE_AUTH_SUPABASE_URL || env.VITE_SUPABASE_URL;
const AUTH_KEY = SS_ORIGIN ? "ss-chat" : env.VITE_AUTH_SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY;
export const LOGIN_REQUIRED = SB_ON && (env.VITE_REQUIRE_LOGIN !== "false" || (typeof window !== "undefined" && window.__GQ_CHAT_ONLY === true)); // GQ Chat always needs a login
export const ALLOWED_DOMAINS = String(env.VITE_ALLOWED_EMAIL_DOMAINS || "gquants.com").split(/[\s,]+/).filter(Boolean).map((x) => x.toLowerCase());
export const SYNC_KEYS = /^(watchlists|metrics\.mine|metrics\.now|ask\.sources|learn\.courses|chat\.look|chat\.nicks|chat\.prefs|chat\.starred|alerts\.rules|alerts\.inbox|notes|screens|workspaces|workspace\.current|layout\.[A-Za-z]+|paper|settings|assistant\.history|agent\.history|agent\.convos|agent\.ansLang|call\.marks|fin\.ccy|fin\.lines|portfolio\.compare|portfolio\.charts|research\.reports|tickers|ui\.sizes|navCollapsed|drawings|chartlab|chartlab\.templates|scanners|customIndices|deriv\.positions|deriv\.journal|deriv\.screens|deriv\.events|deriv\.alerts|deriv\.risk|deriv\.coach|customIndicators|projections|indSettings|tiles\.shortcuts|analyst\.studies|events|gp\.configs|brp\.baskets|portfolios|watchlists\.prefs|home\.layout|backtest\.patterns|indicatorSets|tiles\.studies|stock\.studies|portfolio\.cols|tiles\.current|stock\.tab|menu\.prefs|ui\.sounds|ui\.features|ui\.font|guide\.done|guide\.prefs|home\.launch|home\.cols|heatmaps\.order(\.v2)?|heatmaps\.hidden|navWidth(\.v2)?|analysis\.tiles|analysis\.tilesCols|intraday\.studies|whatif\.prices|chart\.paneOrder|chart\.overlayAll|chart\.panelMode|chart\.notes|exchange\.pref|intraday\.ma|paper\.deriv|pms\.limits|pms\.compare|orb\.list|stocks\.recent|newstv\.wall|mf\.[A-Za-z]+|deals\.follow|screens\.tracked|dcf\.inputs|results\.view|tables\.[A-Za-z0-9_]+)$/;

export const auth = SB_ON ? createClient(AUTH_URL, AUTH_KEY, { auth: { persistSession: true, autoRefreshToken: true, storageKey: "gqta-auth", detectSessionInUrl: true } }).auth : null;

export const emailAllowed = (email) => ALLOWED_DOMAINS.includes(String(email || "").toLowerCase().split("@")[1] || "");

export async function token() {
  if (!auth) return null;
  const { data } = await auth.getSession();
  return data.session?.access_token || null;
}

/** The login headers every call to the server carries (also used for file uploads / downloads). */
export async function authHeaders() {
  const t = await token();
  return { ...(t ? { authorization: `Bearer ${t}` } : {}), ...(!t && env.VITE_DEV_EMAIL ? { "x-dev-email": env.VITE_DEV_EMAIL } : {}) };
}

export async function api(method, path, body, { signal, keepalive } = {}) {
  if (!SERVER_ON) throw new Error("The Technical Analysis server is not connected (VITE_TA_SERVER_URL).");
  const t = await token();
  let r;
  // the agent can think for a couple of minutes; everything else should answer well within one
  const ms = /\/api\/agent/.test(path) ? 180_000 : 60_000;
  try { r = await fetch(SERVER_URL + path, {
    signal: signal || (typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined),
    method, ...(keepalive ? { keepalive } : {}),
    headers: { "content-type": "application/json", ...(t ? { authorization: `Bearer ${t}` } : {}), ...(!t && env.VITE_DEV_EMAIL ? { "x-dev-email": env.VITE_DEV_EMAIL } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  }); } catch (e) { throw new Error(e?.name === "TimeoutError" ? "The server took too long to answer. Try again." : "Could not reach the server. Check the connection and try again."); }
  let j = null;
  try { j = await r.json(); } catch { /* empty */ }
  if (!r.ok) throw new Error(j?.error || `server answered HTTP ${r.status}`);
  return j;
}

// ---- account sync of user documents ------------------------------------------
// Every document carries the server's version. A save sends the version it started from; when another tab, device,
// bot or the agent saved in between, the server answers 409 with its copy and the two are merged item by item
// (server/lib/merge3.mjs) instead of the last writer wiping the other's change (Indo MIM, 14 Dec 2026). Open pages
// also pull newer copies when the window regains focus and every minute while visible.
const timers = new Map();
const versions = new Map(); // key -> server version (null = not on the server)
const bases = new Map();    // key -> the server copy that version belongs to
let syncing = false;
let synced = false; // the account's documents have been read; until then a change made here is only marked, with the copy it started from
if (SERVER_ON) setBeforeSave((key) => { if (!synced && SYNC_KEYS.test(key)) markDirty(key, load(key, undefined)); });
async function putDoc(key, value) {
  const t = await token();
  const body = { value, ...(versions.has(key) ? { base: versions.get(key) } : {}) };
  const r = await fetch(`${SERVER_URL}/api/docs/${encodeURIComponent(key)}`, { method: "PUT",
    headers: { "content-type": "application/json", ...(t ? { authorization: `Bearer ${t}` } : {}), ...(!t && env.VITE_DEV_EMAIL ? { "x-dev-email": env.VITE_DEV_EMAIL } : {}) },
    body: JSON.stringify(body) });
  let j = null; try { j = await r.json(); } catch { /* empty */ }
  return { status: r.status, j };
}
async function pushNow(key, value) {
  for (let i = 0; i < 4; i++) {
    const { status, j } = await putDoc(key, value);
    if (status === 200) { versions.set(key, j?.version ?? null); bases.set(key, value); clearDirty(key); if (timers.has(key) || !same(load(key, value), value)) markDirty(key, value); return; }
    if (status !== 409 || !j?.conflict) throw Object.assign(new Error(j?.error || `server answered HTTP ${status}`), { status });
    // someone else saved first: merge their copy with ours and show the result here
    const merged = merge3(bases.get(key), load(key, value), j.value);
    versions.set(key, j.version ?? null); bases.set(key, j.value);
    value = merged;
    save(key, merged, { fromServer: true });
  }
  throw new Error("kept changing elsewhere");
}
function push(key, value, wait = 800, tries = 0) {
  if (!SYNC_KEYS.test(key)) return;
  markDirty(key, bases.get(key));
  clearTimeout(timers.get(key));
  timers.set(key, setTimeout(() => {
    timers.delete(key);
    pushNow(key, load(key, value)).catch((e) => {
      console.warn(`[sync] ${key}: ${e.message}`);
      // no answer, a restarting server or a busy one: try again (5 s, 10 s, 20 s ... at most 2 minutes apart). A refused document is not retried.
      if (timers.has(key) || (e.status >= 400 && e.status < 500 && ![401, 408, 429].includes(e.status))) return;
      push(key, value, Math.min(120_000, 5000 * 2 ** tries), tries + 1);
    });
  }, wait));
}
/** Send what is still waiting now (before signing out, when the page is hidden). Never throws. */
export async function flushSync() {
  const keys = [...timers.keys()];
  for (const k of keys) { clearTimeout(timers.get(k)); timers.delete(k); }
  await Promise.all(keys.map((k) => pushNow(k, load(k, null)).catch(() => push(k, load(k, null), 5000))));
}
/** Save a document to the account right now (sharing reads the saved copy). */
export async function flushDocNow(key) {
  clearTimeout(timers.get(key)); timers.delete(key);
  const v = load(key, undefined);
  if (v === undefined) throw new Error("Nothing saved yet.");
  if (!syncing) return api("PUT", `/api/docs/${encodeURIComponent(key)}`, { value: v });
  return pushNow(key, v);
}
/** Take newer server copies of documents that are not being saved from this page right now. */
let lastPull = 0;
export async function pullDocs({ force = false } = {}) {
  if (!SERVER_ON || !syncing || (!force && Date.now() - lastPull < 10_000)) return;
  lastPull = Date.now();
  let remote;
  try { remote = await api("GET", "/api/docs?v=2"); } catch { return; }
  for (const [k, v] of Object.entries(remote.docs || {})) {
    if (!SYNC_KEYS.test(k) || timers.has(k)) continue;
    const ver = remote.versions?.[k] ?? null;
    if (versions.has(k) && versions.get(k) === ver) continue;
    const mine = load(k, undefined);
    const merged = bases.has(k) ? merge3(bases.get(k), mine, v) : v;
    versions.set(k, ver); bases.set(k, v);
    save(k, merged, { fromServer: true });
    if (!same(merged, v)) push(k, merged); // this page had changes the server did not: send the merged copy
  }
}

/** After sign-in: the account's copy wins; keys only this browser has are uploaded. */
export async function startSync(owner, tries = 0) {
  if (!SERVER_ON || syncing) return;
  syncing = true;
  // Lists kept in this browser belong to whoever was signed in when they were saved. After a switch to another account
  // they must not be uploaded into it: drop them and take the new account's own copy from the server.
  const who = String(owner || "").toLowerCase();
  let prev = null; try { prev = localStorage.getItem("gq.syncOwner"); } catch { /* blocked */ }
  if (who && prev && prev !== who) clearAccountData();
  if (who) { try { localStorage.setItem("gq.syncOwner", who); } catch { /* blocked */ } }
  let remote;
  try { remote = await api("GET", "/api/docs?v=2"); }
  catch (e) { // a restarting server: without another try nothing changed in this visit would ever reach the account
    syncing = false;
    setTimeout(() => startSync(owner, Math.min(tries + 1, 6)).catch(() => {}), 5000 * 2 ** tries);
    throw e;
  }
  const docs = remote.docs || remote; // an older server answers the plain map
  for (const [k, v] of Object.entries(docs)) if (SYNC_KEYS.test(k)) {
    const mine = isDirty(k) ? load(k, undefined) : undefined; // a change made here that never reached the server
    const merged = mine === undefined ? v : merge3(dirtyBase(k), mine, v);
    save(k, merged, { fromServer: true }); bases.set(k, v); versions.set(k, remote.versions?.[k] ?? undefined); if (!remote.versions) versions.delete(k);
    if (same(merged, v)) clearDirty(k); else push(k, merged);
  }
  for (const k of localKeys()) if (SYNC_KEYS.test(k) && !(k in docs)) { const v = load(k, undefined); if (v !== undefined) { if (remote.versions) versions.set(k, null); push(k, v); } }
  setSyncHook(push); synced = true;
  lastPull = Date.now();
  if (typeof window !== "undefined") {
    window.addEventListener("focus", () => pullDocs());
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") pullDocs(); else flushSync(); });
    window.addEventListener("online", () => flushSync());
    setInterval(() => { if (document.visibilityState === "visible") pullDocs(); }, 60_000);
  }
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
