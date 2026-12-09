import { clearAccountData } from "./storage.js";
// Several accounts on one browser (owner, 9 Dec 2026): every account signed in here is remembered with its session, so
// switching is one click and needs no password again. Only the Supabase session (an access + refresh token) is kept,
// never the password itself; the browser's own password manager can still remember passwords for the sign-in form.
// A remembered account stops working only if it signs out (or an admin ends its sessions); then it asks for the password.
const KEY = "gq.accounts";
const AUTH_KEY = "gqta-auth"; // supabase-js storageKey (lib/server.js)

const read = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };
const write = (list) => { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* storage full or blocked */ } };

/** Remembered accounts, most recently used first: [{email, name, savedAt}] (tokens are not returned). */
export const savedAccounts = () => read().map(({ email, name, savedAt }) => ({ email, name, savedAt }));

/** Keep (or refresh) the remembered session of the account that is signed in. */
export function rememberSession(session, name) {
  const email = session?.user?.email?.toLowerCase();
  if (!email || !session.refresh_token) return;
  const old = read().find((a) => a.email === email);
  const rest = read().filter((a) => a.email !== email);
  write([{ email, name: name || old?.name || null, access_token: session.access_token, refresh_token: session.refresh_token, savedAt: new Date().toISOString() }, ...rest]);
}
export function setAccountName(email, name) {
  write(read().map((a) => (a.email === String(email || "").toLowerCase() ? { ...a, name } : a)));
}
export function forgetAccount(email) { write(read().filter((a) => a.email !== String(email || "").toLowerCase())); }

/** Switch to a remembered account. Returns false when its session has ended (the caller then asks for the password). */
export async function switchTo(auth, email) {
  const a = read().find((x) => x.email === String(email || "").toLowerCase());
  if (!a || !auth) return false;
  // leave the current session valid on the server (no signOut call), so switching back is also one click
  try { localStorage.removeItem(AUTH_KEY); } catch { /* blocked */ }
  const { data, error } = await auth.setSession({ access_token: a.access_token, refresh_token: a.refresh_token });
  if (error || !data?.session) { forgetAccount(email); return false; }
  rememberSession(data.session, a.name);
  clearAccountData(); // the previous account's lists and layouts must not show, even for a moment, under this one
  window.location.reload(); // every page reloads its data for the new account
  return true;
}

/** Open the sign-in screen for another account while keeping this one remembered. */
export function addAnotherAccount(prefill = "") {
  try { localStorage.removeItem(AUTH_KEY); sessionStorage.setItem("gq.signinEmail", prefill); } catch { /* blocked */ }
  clearAccountData();
  window.location.hash = "#/home";
  window.location.reload();
}
export function takePrefillEmail() {
  try { const v = sessionStorage.getItem("gq.signinEmail") || ""; sessionStorage.removeItem("gq.signinEmail"); return v; } catch { return ""; }
}
