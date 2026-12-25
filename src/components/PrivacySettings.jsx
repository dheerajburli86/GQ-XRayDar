// Settings > Privacy: read the terms, take a copy of your data, ask for the account to be deleted. Also the one-time storage notice.
import { useState } from "react";
import { api, SERVER_ON } from "../lib/server.js";
import { usePersistent } from "../lib/storage.js";
import { localToday } from "../lib/today.js";
const L = ({ to, children }) => <a href={`${import.meta.env.BASE_URL || "/"}legal/${to}.html`} target="_blank" rel="noreferrer">{children}</a>;
export const LegalLinks = () => <div className="small muted">By using XRayDar you accept the <L to="terms">terms of use</L> and the <L to="privacy">privacy policy</L>.</div>;
export function PrivacySettings() {
  const [s, setS] = useState(null), [word, setWord] = useState("");
  const copy = async () => { setS("busy"); try { const j = await api("GET", "/api/me/export"); const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(j, null, 2)], { type: "application/json" })); a.download = `xraydar_my_data_${localToday()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); setS(null); } catch (e) { setS(e.message); } };
  const ask = async () => { setS("busy"); try { const r = await api("POST", "/api/me/delete-request", { confirm: word }); setS(r.already ? "Your request is already with the team." : "Request sent. The team will delete the account and tell you when it is done."); setWord(""); } catch (e) { setS(e.message); } };
  return <div className="stack">
    <div className="card stack"><h3 style={{ margin: 0 }}>Terms and Privacy</h3><div className="row wrap" style={{ gap: 14 }}><L to="terms">Terms of use</L><L to="privacy">Privacy policy</L><L to="data">What is kept, and how to delete it</L></div></div>
    {SERVER_ON && <><div className="card stack"><h3 style={{ margin: 0 }}>A Copy of My Data</h3><div>Everything saved to your account, such as watchlists, portfolios, notes, alerts and the messages you sent, in one file.</div><div><button className="btn" disabled={s === "busy"} onClick={copy}>Download my data</button></div></div>
      <div className="card stack"><h3 style={{ margin: 0 }}>Delete My Account</h3><div>This asks the team to delete your sign-in and everything saved with it. It cannot be undone, so download your data first if you want to keep it.</div>
        <div className="row wrap" style={{ gap: 8 }}><label className="lbl-ctl">Type DELETE to confirm <input className="input" style={{ width: 120 }} value={word} onChange={(e) => setWord(e.target.value)} /></label><button className="btn" disabled={word !== "DELETE" || s === "busy"} onClick={ask}>Ask for deletion</button></div></div></>}
    {s && s !== "busy" && <div className="note" role="status">{s}</div>}
  </div>;
}
/** Shown once per browser. Nothing here tracks people, so there is nothing to refuse: it says what is stored and why. */
export function StorageNotice() {
  const [seen, setSeen] = usePersistent("legal.storage", false);
  if (seen) return null;
  return <div className="storage-note" role="region" aria-label="What is stored in this browser" data-nohelp><span>XRayDar keeps your sign-in and your settings in this browser so it works. It uses no advertising or tracking cookies. <L to="privacy">Read more</L></span><button className="btn sm primary" onClick={() => setSeen(true)}>OK</button></div>;
}
