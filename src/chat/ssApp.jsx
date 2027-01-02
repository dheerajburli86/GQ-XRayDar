// GQ Chat as an app on the phone or computer: installing it, notifications for new messages, and the number of unread messages on its icon.
import { useEffect, useState } from "react";
import { api } from "../lib/server.js";
import { onUnread } from "../lib/community.js";
import { ring } from "./wxSound.js";

const standalone = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const iPhone = /iphone|ipad|ipod/i.test(navigator.userAgent) || (/mac/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1), android = /android/i.test(navigator.userAgent);
// The app was first installed as "SS Chat" from another address. A phone keeps the name an app was installed with and writes it over every notification, and
// nothing on our side can change that: only installing it from the new address does. The app itself says nothing about it (Shankar Sir, 2 Jan 2027: it is GQ Chat already).
const NEW_HOST = "gqchat-app.vercel.app";
const OLD_HOST = window.__SS_CHAT === true && /^(sschat-app|ss-chat-neon)\.vercel\.app$/.test(window.location.hostname);
const newAddress = async (path) => { const s = await Promise.race([current().catch(() => null), new Promise((ok) => setTimeout(() => ok(null), 1500))]); return `https://${NEW_HOST}${path}${s ? `#old=${encodeURIComponent(s.endpoint)}` : ""}`; };
/** In the browser the old address moves on to the new one by itself. True while it does. */
export function moveOn() { if (!OLD_HOST || standalone()) return false; newAddress(window.location.pathname === "/install" ? "/install" : "/").then((u) => window.location.replace(u)); return true; }
// the notifications of the old address end when they are switched on here, so no message is announced twice
const OLD = "gq.oldPush"; try { const m = /^#old=(.+)$/.exec(window.location.hash); if (window.__SS_CHAT && m) { localStorage.setItem(OLD, decodeURIComponent(m[1])); window.history.replaceState(null, "", window.location.pathname); } } catch { /* not kept */ }
const oldPush = () => { try { return localStorage.getItem(OLD) || undefined; } catch { return undefined; } }, dropOld = () => { try { localStorage.removeItem(OLD); } catch { /* fine */ } };
export const wantsInstallPage = () => window.__SS_CHAT === true && window.location.pathname === "/install" && !standalone();

/** The browser's own install window, when it offers one (Android and Chrome / Edge on a computer). index.html keeps the event that comes before React is ready. */
export function useInstall() {
  const [ask, setAsk] = useState(() => window.__installAsk || null), [done, setDone] = useState(false);
  useEffect(() => {
    const got = () => setAsk(window.__installAsk || null), ok = () => { window.__installAsk = null; setAsk(null); setDone(true); };
    window.addEventListener("ss-install", got); window.addEventListener("appinstalled", ok); got(); return () => { window.removeEventListener("ss-install", got); window.removeEventListener("appinstalled", ok); };
  }, []);
  const run = async () => { const a = window.__installAsk; if (!a) return; window.__installAsk = null; setAsk(null); a.prompt(); await a.userChoice.catch(() => null); };
  return { ask, done, run, installed: standalone() };
}
export function InstallPage() {
  const { ask, done, run } = useInstall();
  const steps = iPhone ? ["Open this page in Safari.", "Tap the Share button (a square with an arrow pointing up).", "Tap Add to Home Screen, then Add."]
    : android ? ["Open this page in Chrome.", "Tap the three dots at the top right.", "Tap Install app or Add to Home screen, then Install."] : ["Open this page in Chrome or Edge.", "Press the install sign at the right end of the address bar.", "Press Install."];
  return (
    <div className="loading-screen"><div className="box card stack signin" style={{ maxWidth: 400, width: "100%", textAlign: "center", alignItems: "center" }}>
      <img src="/icons/icon-192.png" width="88" height="88" alt="" style={{ borderRadius: 20 }} />
      <h1 style={{ margin: 0, fontSize: 24 }}>{done ? "Installed" : "Get GQ Chat"}</h1>
      <div>{done ? "GQ Chat is now with your other apps. Open it from there." : "Your chats, one tap from your home screen."}</div>
      {!done && ask && <button className="btn primary" style={{ width: "100%", minHeight: 46 }} onClick={run}>Install app</button>}
      {!done && <div style={{ textAlign: "left", width: "100%" }}><b>{ask ? "Or do it by hand" : "How to install"}</b><ol style={{ margin: "8px 0 0", paddingLeft: "1.3em", display: "grid", gap: 8 }}>{steps.map((s) => <li key={s}>{s}</li>)}</ol></div>}
      <a className="btn" style={{ width: "100%", minHeight: 46, justifyContent: "center" }} href="/">{done ? "Continue here" : "Open in the browser instead"}</a>
    </div></div>
  );
}

const bytes = (b64) => Uint8Array.from(atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const canPush = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const current = async () => (canPush() ? (await navigator.serviceWorker.ready).pushManager.getSubscription() : null);
// Chrome hands the registration to Google's push service on the phone. When that refuses ("push service error") the page cannot repair it, so: try again a few
// times with a clean start, then fall back to notifications the app shows by itself while it is open or in the background, and say what to change on the phone.
const LOCAL = "gq.localNotify", localOn = () => { try { return localStorage.getItem(LOCAL) === "1"; } catch { return false; } }, setLocal = (v) => { try { if (v) localStorage.setItem(LOCAL, "1"); else localStorage.removeItem(LOCAL); } catch { /* not kept */ } };
const isBrave = async () => { try { return !!(await navigator.brave?.isBrave?.()); } catch { return false; } };
const within = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("The phone's push service did not answer.")), ms))]);
async function subscribe(key) {
  let last;
  for (const wait of [0, 1500, 4000]) {
    if (wait) await new Promise((ok) => setTimeout(ok, wait));
    try {
      const sw = await navigator.serviceWorker.ready, had = await sw.pushManager.getSubscription();
      if (had && !wait) return had;
      if (had) await had.unsubscribe().catch(() => {});
      return await within(sw.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) }), 20000);
    } catch (e) { last = e; if (e.name === "NotAllowedError") break; }
  }
  throw last;
}
/** Without the push service: looks every 20 seconds while the app is in the background, and shows what is new. The phone may put a background app to sleep after some minutes. */
function useLocalNotify() {
  useEffect(() => {
    let was = null; const look = async () => {
      if (!localOn() || !document.hidden || !("Notification" in window) || Notification.permission !== "granted") { was = null; return; }
      const rooms = await api("GET", "/api/rooms?quiet=1").catch(() => null); if (!rooms) return;
      let muted = []; try { muted = JSON.parse(localStorage.getItem("gqta.v1.chat.prefs") || "{}")?.muted || []; } catch { /* none */ }
      const now = new Map(rooms.map((r) => [r.id, r.unread || 0])), sw = await navigator.serviceWorker.ready;
      let played = null; if (was) for (const r of rooms) if (r.unread > (was.get(r.id) || 0) && (!muted.includes(r.id) || r.tagged) && r.last && !r.last.mine) { played ??= (await ring("push")) !== "no"; await sw.showNotification(r.name || "GQ Chat", { body: r.kind !== "dm" && r.last.by ? `${r.last.by}${r.tagged === r.last.id ? " tagged you" : ""}: ${r.last.body}` : r.last.body || "New message", icon: "/icons/icon-192.png", badge: "/icons/gq-badge-96.png", tag: r.id, renotify: true, silent: played, ...(played ? {} : { vibrate: [250, 120, 250] }), data: { url: `/#/community/${r.id}` } }).catch(() => {}); }
      was = now;
    };
    const t = setInterval(look, 20000), v = () => document.hidden && look(); document.addEventListener("visibilitychange", v); return () => { clearInterval(t); document.removeEventListener("visibilitychange", v); };
  }, []);
}
/** Notifications of this device: {on: true | false | null (not possible here), toggle, hint, msg}. */
export function useNotify(me) {
  const [on, setOn] = useState(null), [msg, setMsg] = useState(null);
  useEffect(() => { // a device that already receives them now receives them for the account that is signed in
    if (!window.__SS_CHAT) return undefined;
    current().then((s) => { const ok = canPush() && Notification.permission === "granted", yes = !!s && ok; if (yes) setLocal(false); setOn(canPush() ? yes || (ok && localOn()) : null); if (yes) api("POST", "/api/push/subscribe", s.toJSON()).catch(() => {}); }).catch(() => {});
    window.__beforeSignOut = async () => { try { const s = await current(); if (s) { await api("POST", "/api/push/unsubscribe", { endpoint: s.endpoint }); await s.unsubscribe(); } } catch { /* signing out goes on */ } };
    return () => { delete window.__beforeSignOut; };
  }, [me.id]);
  useEffect(() => { if (!msg) return undefined; const t = setTimeout(() => setMsg(null), msg.length > 90 ? 15000 : 6000); return () => clearTimeout(t); }, [msg]);
  const toggle = async () => {
    try {
      if (on) { setLocal(false); await window.__beforeSignOut?.(); setOn(false); return setMsg("Notifications are off on this device."); }
      if ((await Notification.requestPermission()) !== "granted") return setMsg("Notifications are blocked. Allow them for GQ Chat in the browser's or the phone's settings.");
      setMsg("Switching notifications on…"); let s;
      try { s = await subscribe(me.pushKey); } catch (e) {
        const brave = await isBrave(); api("POST", "/api/push/problem", { error: `${e.name}: ${e.message}`, brave }).catch(() => {}); setLocal(true); setOn(true);
        return setMsg(brave ? "Notifications work while the app is open or in the background. To get them always: in Brave open Settings, Privacy and security, switch on \"Use Google services for push messaging\", then switch this off and on again."
          : "Notifications work while the app is open or in the background. To get them always, update Chrome and Google Play services on the phone, restart it, then switch this off and on again.");
      }
      setLocal(false); await api("POST", "/api/push/subscribe", { ...s.toJSON(), replaces: oldPush() }); dropOld(); setOn(true); return setMsg("Notifications are on for this device.");
    } catch (e) { return setMsg(e.message || "Could not switch notifications on."); }
  };
  const test = async () => { // in 5 seconds, so there is time to close the app or lock the phone
    try {
      if (localOn()) { setMsg("A test comes in 5 seconds."); setTimeout(async () => { const played = (await ring("push")) !== "no"; (await navigator.serviceWorker.ready).showNotification("GQ Chat", { body: "This is a test notification.", icon: "/icons/icon-192.png", badge: "/icons/gq-badge-96.png", tag: "test", renotify: true, silent: played }); }, 5000); return; }
      await api("POST", "/api/push/test", {}); setMsg("A test comes in 5 seconds. Close the app or lock the phone now to hear it.");
    } catch (e) { setMsg(e.message); }
  };
  return { on, toggle, test, msg, hint: iPhone && !standalone() ? "On an iPhone, install the app first; then turn them on here." : "This browser has no notifications." };
}
/** A chat was read: its notification goes away at once. On Android the notifications that are left are the number on the app's icon. */
export function clearNotes(unreadRooms) {
  if (!window.__SS_CHAT) return; const still = new Set(unreadRooms), t = Date.now();
  navigator.serviceWorker?.getRegistration().then((r) => r?.getNotifications()).then((l) => l?.forEach((x) => { if (!x.data?.call && x.tag && x.tag !== "test" && !still.has(x.tag) && !(t - (x.data?.at || 0) < 15000)) x.close(); })).catch(() => {}); // one that has just come may be newer than the list
}
/** True when this phone has handed notifications over minutes late several times: only its own battery setting can change that. */
export function useLatePhone(on) {
  const [late, setLate] = useState(false);
  useEffect(() => { if (!on || !android || !window.__SS_CHAT) return; current().then((s) => s && api("POST", "/api/push/health", { endpoint: s.endpoint })).then((x) => setLate(!!x?.late)).catch(() => {}); }, [on]);
  return late;
}
/** The unread count: in the tab's title, on the app's icon, and the notifications of chats that were read go away (on Android they are what marks the icon). */
export function UnreadBadge() {
  useLocalNotify();
  useEffect(() => onUnread((n) => {
    document.title = n ? `(${n}) GQ Chat` : "GQ Chat";
    try { (n ? navigator.setAppBadge?.(n) : navigator.clearAppBadge?.())?.catch(() => {}); } catch { /* no badge here */ }
    if (!n) navigator.serviceWorker?.getRegistration().then((r) => r?.getNotifications()).then((l) => l?.forEach((x) => x.data?.call || x.close())).catch(() => {});
  }), []);
  return null;
}
