// GQ FinXray: register once with GQuants' FinXray, then read the same alerts it sends on WhatsApp.
import { useCallback, useEffect, useState } from "react";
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
  const [f, setF] = useState({ firstName: "", lastName: "", email: "", countryCode: "+91", phone: "" });
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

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

  if (!SERVER_ON || !me) return <><PageHead title="GQ FinXray" /><Empty>Sign in to use GQ FinXray.</Empty></>;
  const register = async (e) => {
    e.preventDefault(); setBusy(true); setMsg(null);
    try {
      const phone = f.phone.trim() ? (f.phone.trim().startsWith("+") ? f.phone.trim() : `${f.countryCode.trim()}${f.phone.trim().replace(/^0+/, "")}`) : "";
      const r = await api("POST", "/api/finxray/register", { ...f, phone });
      setMsg(r.message); await loadStatus();
    } catch (er) { setMsg(er.message); } finally { setBusy(false); }
  };

  return (
    <>
      <PageHead title="GQ FinXray" sub="The alerts GQ FinXray sends on WhatsApp, inside XRayDar." />
      {st && !st.enabled && <div className="note warn">GQ FinXray is not switched on for this server yet.</div>}
      {st?.enabled && !st.registered && (
        <form className="card stack" style={{ maxWidth: 520 }} onSubmit={register}>
          <b>Register with GQ FinXray</b>
          <div className="small muted">Give an email, a phone number, or both. Use the same ones you use for FinXray.</div>
          <label className="lbl-ctl">First name<input required value={f.firstName} onChange={set("firstName")} maxLength={80} /></label>
          <label className="lbl-ctl">Last name<input value={f.lastName} onChange={set("lastName")} maxLength={80} /></label>
          <label className="lbl-ctl">Email<input type="email" value={f.email} onChange={set("email")} /></label>
          <div className="row" style={{ gap: 8 }}>
            <label className="lbl-ctl" style={{ width: 90 }}>Country code<input value={f.countryCode} onChange={set("countryCode")} /></label>
            <label className="lbl-ctl" style={{ flex: 1 }}>Phone<input inputMode="tel" value={f.phone} onChange={set("phone")} placeholder="9876543210" /></label>
          </div>
          <div><button className="btn primary" disabled={busy}>Register</button></div>
        </form>
      )}
      {st?.registered && !st.linked && st.status !== "error" && <div className="note">Registered. Waiting for GQ FinXray to confirm your account… this page updates by itself.</div>}
      {st?.status === "error" && (
        <div className="note warn">GQ FinXray could not create the account: {st.error || "unknown reason"}.{" "}
          <button className="btn ghost" onClick={() => setSt({ ...st, registered: false })}>Try again</button></div>
      )}
      {st?.linked && (
        <div className="stack" style={{ maxWidth: 720 }}>
          <div className="row" style={{ justifyContent: "space-between" }}>
            <b>Your alerts</b>
            <button className="btn" disabled={busy} onClick={loadAlerts}>Refresh</button>
          </div>
          {al && !al.alerts.length && <Empty>No alerts yet. They appear here after FinXray sends them.</Empty>}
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
