// User workspace state (watchlists, notes, saved screens, layouts, alerts,
// settings). Kept in this browser's localStorage and, when the TA server is
// connected and the user is signed in, mirrored to their account (lib/server.js)
// so the phone, the laptop and the Telegram agent see the same lists.
// Every read is guarded because storage can be unavailable.
import { useEffect, useState, useCallback } from "react";
import { clearAllDirty } from "./syncDirty.js";

const PREFIX = "gqta.v1.";
export function load(key, fallback) {
  try { const v = localStorage.getItem(PREFIX + key); return v == null ? fallback : JSON.parse(v); } catch { return fallback; }
}
let syncHook = null, beforeSave = null;
/** The server sync (lib/server.js) registers here; local saves are mirrored to the account. */
export const setSyncHook = (fn) => { syncHook = fn; };
/** Called with the key just before a change made here is written (lib/server.js notes changes made before the account is connected). */
export const setBeforeSave = (fn) => { beforeSave = fn; };
export function save(key, value, { fromServer = false } = {}) {
  if (!fromServer && beforeSave) beforeSave(key);
  try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); } catch { /* storage full or blocked */ }
  window.dispatchEvent(new CustomEvent("gqta-store", { detail: key }));
  if (!fromServer && syncHook) syncHook(key, value);
}
export function localKeys() {
  const out = [];
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k?.startsWith(PREFIX)) out.push(k.slice(PREFIX.length)); } } catch { /* blocked */ }
  return out;
}
// What one account makes (lists, layouts, charts, portfolios, settings ...) must never show for another account that signs
// in on the same browser (owner, 9 Dec 2026). Kept on a switch: only these few look-and-feel choices of the device itself.
const DEVICE_KEYS = new Set(["help.icons", "nav.open.v2", "ticker.category", "chat.theme"]);
/** Remove every saved item of the account that was signed in here (its own copy stays on the server). */
export function clearAccountData() {
  for (const k of localKeys()) if (!DEVICE_KEYS.has(k)) { try { localStorage.removeItem(PREFIX + k); } catch { /* blocked */ } }
  clearAllDirty();
}
export function usePersistent(key, fallback) {
  const [v, setV] = useState(() => load(key, fallback));
  useEffect(() => {
    const h = (e) => { if (e.detail === key) setV(load(key, fallback)); };
    window.addEventListener("gqta-store", h);
    return () => window.removeEventListener("gqta-store", h);
    // fallback is a literal at every call site
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const set = useCallback((next) => {
    const val = typeof next === "function" ? next(load(key, fallback)) : next;
    save(key, val);
    setV(val);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return [v, set];
}
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
