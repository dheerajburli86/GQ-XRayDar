// SS Chat as an app on the phone or computer: installing it, notifications for new messages, and the number of unread messages on its icon.
import { useEffect, useState } from "react";
import { api } from "../lib/server.js";
import { onUnread } from "../lib/community.js";
import { Ic } from "../components/Ic.jsx";

const standalone = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const iPhone = /iphone|ipad|ipod/i.test(navigator.userAgent) || (/mac/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1), android = /android/i.test(navigator.userAgent);
export const wantsInstallPage = () => window.__SS_CHAT === true && window.location.pathname === "/install" && !standalone();

/** The browser's own install window, when it offers one (Android and Chrome / Edge on a computer). index.html keeps the event that comes before React is ready. */
function useInstall() {
  const [ask, setAsk] = useState(() => window.__installAsk || null), [done, setDone] = useState(false);
  useEffect(() => {
    const got = () => setAsk(window.__installAsk || null), ok = () => { window.__installAsk = null; setAsk(null); setDone(true); };
    window.addEventListener("ss-install", got); window.addEventListener("appinstalled", ok); got(); return () => { window.removeEventListener("ss-install", got); window.removeEventListener("appinstalled", ok); };
  }, []);
  const run = async () => { const a = window.__installAsk; if (!a) return; window.__installAsk = null; setAsk(null); a.prompt(); await a.userChoice.catch(() => null); };
  return { ask, done, run };
}
export function InstallPage() {
  const { ask, done, run } = useInstall();
  const steps = iPhone ? ["Open this page in Safari.", "Tap the Share button (a square with an arrow pointing up).", "Tap Add to Home Screen, then Add."]
    : android ? ["Open this page in Chrome.", "Tap the three dots at the top right.", "Tap Install app or Add to Home screen, then Install."] : ["Open this page in Chrome or Edge.", "Press the install sign at the right end of the address bar.", "Press Install."];
  return (
    <div className="loading-screen"><div className="box card stack signin" style={{ maxWidth: 400, width: "100%", textAlign: "center", alignItems: "center" }}>
      <img src="/icons/icon-192.png" width="88" height="88" alt="" style={{ borderRadius: 20 }} />
      <h1 style={{ margin: 0, fontSize: 24 }}>{done ? "Installed" : "Get SS Chat"}</h1>
      <div>{done ? "SS Chat is now with your other apps. Open it from there." : "Your chats and your bots, one tap from your home screen."}</div>
      {!done && ask && <button className="btn primary" style={{ width: "100%", minHeight: 46 }} onClick={run}>Install app</button>}
      {!done && <div style={{ textAlign: "left", width: "100%" }}><b>{ask ? "Or do it by hand" : "How to install"}</b><ol style={{ margin: "8px 0 0", paddingLeft: "1.3em", display: "grid", gap: 8 }}>{steps.map((s) => <li key={s}>{s}</li>)}</ol></div>}
      <a className="btn" style={{ width: "100%", minHeight: 46, justifyContent: "center" }} href="/">{done ? "Continue here" : "Open in the browser instead"}</a>
    </div></div>
  );
}

const bytes = (b64) => Uint8Array.from(atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const canPush = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const current = async () => (canPush() ? (await navigator.serviceWorker.ready).pushManager.getSubscription() : null);
/** The buttons of the top bar: notifications on / off, install. */
export function SsTools({ me }) {
  const { ask, run } = useInstall(), [on, setOn] = useState(null), [msg, setMsg] = useState(null);
  useEffect(() => onUnread((n) => { document.title = n ? `(${n}) SS Chat` : "SS Chat"; try { n ? navigator.setAppBadge?.(n)?.catch(() => {}) : navigator.clearAppBadge?.()?.catch(() => {}); } catch { /* no badge here */ } }), []);
  useEffect(() => { // a device that already receives them now receives them for the account that is signed in
    current().then((s) => { const yes = !!s && Notification.permission === "granted"; setOn(canPush() ? yes : null); if (yes) api("POST", "/api/push/subscribe", s.toJSON()).catch(() => {}); }).catch(() => {});
    window.__beforeSignOut = async () => { try { const s = await current(); if (s) { await api("POST", "/api/push/unsubscribe", { endpoint: s.endpoint }); await s.unsubscribe(); } } catch { /* signing out goes on */ } };
    return () => { delete window.__beforeSignOut; };
  }, [me.id]);
  useEffect(() => { if (!msg) return undefined; const t = setTimeout(() => setMsg(null), 6000); return () => clearTimeout(t); }, [msg]);
  const toggle = async () => {
    try {
      if (on) { await window.__beforeSignOut?.(); setOn(false); return setMsg("Notifications are off on this device."); }
      if ((await Notification.requestPermission()) !== "granted") return setMsg("Notifications are blocked. Allow them for SS Chat in the browser's or the phone's settings.");
      const sw = await navigator.serviceWorker.ready, s = (await sw.pushManager.getSubscription()) || (await sw.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(me.pushKey) }));
      await api("POST", "/api/push/subscribe", s.toJSON()); setOn(true); return setMsg("Notifications are on for this device.");
    } catch (e) { return setMsg(e.message || "Could not switch notifications on."); }
  };
  const hint = iPhone && !standalone() && !canPush();
  return (
    <>
      {(on !== null || hint) && <button className={`btn sm ${on ? "ghost" : ""}`} aria-pressed={!!on} title={on ? "Notifications are on. Press to switch them off" : "Get a notification for new messages"} onClick={hint ? () => setMsg("On an iPhone, install SS Chat first; notifications work in the installed app.") : toggle}><Ic n="bell" /><span className="ss-word">{on ? "On" : "Notify me"}</span></button>}
      {!standalone() && (ask ? <button className="btn sm ss-inst" onClick={run}>Install</button> : <a className="btn sm ss-inst" href="/install">Install</a>)}
      {msg && <div className="wa-toast ss-toast" role="status">{msg}</div>}
    </>
  );
}
