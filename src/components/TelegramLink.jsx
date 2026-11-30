// Linking Telegram, made easy: the Link button opens the bot with the code already in the link (one tap on Start in
// Telegram). While a link is pending this watches the account, so when the person comes back to the dashboard it says
// "linked successfully, please refresh" by itself, with no manual Refresh button to find.
import { useEffect, useRef, useState } from "react";
import { api } from "../lib/server.js";
import { useAccount } from "./Account.jsx";
import { TelegramIcon } from "./TelegramIcon.jsx";

const KEY = "gq.tgLinkPending";
const pending = () => { try { const t = Number(localStorage.getItem(KEY)); return t && Date.now() - t < 20 * 60_000; } catch { return false; } };

/** Ask the server for a code and open Telegram on it. Returns the code info. */
export async function startTelegramLink() {
  const c = await api("POST", "/api/telegram/share-code");
  try { localStorage.setItem(KEY, String(Date.now())); } catch { /* private mode */ }
  window.dispatchEvent(new Event("gq-tg-pending"));
  window.open(c.deepLink, "_blank", "noopener");
  return c;
}

export function TelegramLinkWatcher() {
  const acct = useAccount();
  const [on, setOn] = useState(pending);
  const [done, setDone] = useState(false);
  const refresh = useRef(acct.refreshMe);
  useEffect(() => { refresh.current = acct.refreshMe; }, [acct.refreshMe]);
  useEffect(() => { const f = () => setOn(pending()); window.addEventListener("gq-tg-pending", f); return () => window.removeEventListener("gq-tg-pending", f); }, []);
  const linked = !!acct.me?.shareLinked;
  useEffect(() => {
    if (!on) return undefined;
    if (linked) { try { localStorage.removeItem(KEY); } catch { /* ignore */ } setOn(false); setDone(true); return undefined; }
    const check = () => { if (!pending()) setOn(false); else refresh.current?.(); };
    const t = setInterval(check, 3000);
    const vis = () => { if (document.visibilityState === "visible") check(); };
    document.addEventListener("visibilitychange", vis); window.addEventListener("focus", check);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", vis); window.removeEventListener("focus", check); };
  }, [on, linked]);
  if (!done) return null;
  return (
    <div className="note row between" role="status" style={{ position: "fixed", top: 10, left: "50%", transform: "translateX(-50%)", zIndex: 1000, boxShadow: "0 4px 18px rgba(0,0,0,.35)", gap: 12, maxWidth: "min(560px, 94vw)" }}>
      <span><TelegramIcon size={18} /> <b>Linked to Telegram successfully.</b> Please refresh the dashboard.</span>
      <span className="row" style={{ gap: 6 }}><button className="btn sm primary" onClick={() => window.location.reload()}>Refresh now</button><button className="btn sm ghost" onClick={() => setDone(false)} aria-label="Close">✕</button></span>
    </div>
  );
}
