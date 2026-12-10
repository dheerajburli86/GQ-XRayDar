// GQ FinXray: your XRayDar account is registered automatically, then read the same alerts it sends on WhatsApp.
import { useCallback, useEffect, useRef, useState } from "react";
import { api, SERVER_ON } from "../lib/server.js";
import { useAccount } from "../components/Account.jsx";
import { PageHead, Empty } from "../components/ui.jsx";

export default function FinXray() {
  const acct = useAccount();
  const me = acct.me;
  const [st, setSt] = useState(null);
  const [al, setAl] = useState(null);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const autoTried = useRef(false);
  const loadStatus = useCallback(async () => { try { setSt(await api("GET", "/api/finxray/status")); } catch (e) { setMsg(e.message); } }, []);
  const loadAlerts = useCallback(async () => { setBusy(true); try { setAl(await api("GET", "/api/finxray/alerts?n=30")); setMsg(null); } catch (e) { setMsg(e.message); } finally { setBusy(false); } }, []);
  useEffect(() => { if (SERVER_ON && me) loadStatus(); }, [me, loadStatus]);
  // while waiting for FinXray to confirm the signup, look again every few seconds
  useEffect(() => {
    if (st?.status !== "pending") return undefined;
    const t = setInterval(loadStatus, 5000);
    return () => clearInterval(t);
  }, [st?.status, loadStatus]);
  useEffect(() => { if (st?.linked) loadAlerts(); }, [st?.linked, loadAlerts]);

  const register = useCallback(async () => {
    setBusy(true); setMsg(null);
    try { const r = await api("POST", "/api/finxray/register"); setMsg(r.message); await loadStatus(); }
    catch (er) { setMsg(er.message); await loadStatus(); } finally { setBusy(false); }
  }, [loadStatus]);
  // Signed in to XRayDar = enough: register with the account's own name and email, once, on first visit.
  useEffect(() => { if (st?.enabled && st.status === "none" && !autoTried.current) { autoTried.current = true; register(); } }, [st, register]);

  if (!SERVER_ON || !me) return <><PageHead title="GQ FinXray" /><Empty>Sign in to use GQ FinXray.</Empty></>;
  return (
    <>
      <PageHead title="GQ FinXray" sub="The alerts GQ FinXray sends on WhatsApp, inside XRayDar." />
      {st && !st.enabled && <div className="note warn">GQ FinXray is not switched on for this server yet.</div>}
      {st?.enabled && !st.registered && busy && <div className="note">Setting up GQ FinXray with your XRayDar account…</div>}
      {st?.registered && !st.linked && st.status !== "error" && <div className="note">Registered. Waiting for GQ FinXray to confirm your account… this page updates by itself.</div>}
      {st?.status === "error" && (
        <div className="note warn">GQ FinXray could not create the account: {st.error || "unknown reason"}.{" "}
          <button className="btn ghost" disabled={busy} onClick={register}>Try again</button></div>
      )}
      {st?.linked && (
        <div className="stack" style={{ maxWidth: 720 }}>
          <div className="row" style={{ justifyContent: "space-between" }}>
            <b>Your alerts</b>
            <button className="btn" disabled={busy} onClick={loadAlerts}>Refresh</button>
          </div>
          {al && !al.alerts.length && (
            <div className="card stack">
              <b>No alerts yet</b>
              <div className="small">FinXray lists here only the alerts it has sent to your WhatsApp. Alerts you get on Telegram are not included. FinXray sends WhatsApp alerts to the phone number on your FinXray account, so the number has to be on it.</div>
              <div><button className="btn" disabled={busy} onClick={register}>Send my phone number to FinXray again</button></div>
            </div>)}
          {al?.alerts.map((a) => (
            <div key={a.id} className="card stack">
              <div className="small muted">{a.sentAt ? new Date(a.sentAt).toLocaleString() : ""}</div>
              <div style={{ whiteSpace: "pre-wrap" }} dangerouslySetInnerHTML={{ __html: a.html }} />
              {a.images.map((u) => <img key={u} src={u} alt="" loading="lazy" referrerPolicy="no-referrer" style={{ maxWidth: "100%", borderRadius: 6 }} />)}
            </div>
          ))}
        </div>
      )}
      {msg && <div className="note" style={{ marginTop: 10 }}>{msg}</div>}
    </>
  );
}
