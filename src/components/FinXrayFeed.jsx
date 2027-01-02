// A person's GQ FinXray alerts, read from their own account on the server: the page (all of them, with search) and the Home widget (the newest).
import { useCallback, useEffect, useState } from "react";
import { api, SERVER_ON } from "../lib/server.js";
import { href } from "../lib/router.js";
import { usePersistent } from "../lib/storage.js";

const when = (t) => (t ? new Date(t).toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "");
const ask = (p) => api("GET", `/api/finxray/feed?${new URLSearchParams(p)}`);

/** The alert's text was already cut down to safe tags on the server (safeHtml in server/lib/finxray.mjs). */
function Alert({ a, isNew }) {
  return (
    <div className="card stack">
      <div className="small muted">{when(a.sentAt)}{isNew && <span className="badge" style={{ marginLeft: 8 }}>New</span>}</div>
      <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }} dangerouslySetInnerHTML={{ __html: a.html }} />
      {a.images.map((u) => <img key={u} src={u} alt="" loading="lazy" referrerPolicy="no-referrer" style={{ maxWidth: "100%", borderRadius: 6 }} onError={(e) => { e.currentTarget.style.display = "none"; }} />)}
    </div>
  );
}

export function FinXrayFeed({ onChange }) {
  const [d, setD] = useState(null), [q, setQ] = useState(""), [typed, setTyped] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState(""), [since, setSince] = useState(undefined);
  const load = useCallback(async (quiet) => {
    if (!quiet) setBusy(true);
    try { const r = await ask({ q, limit: 30, seen: 1 }); setD((o) => (quiet && o && o.alerts.length > 30 ? { ...r, alerts: [...r.alerts, ...o.alerts.filter((a) => !r.alerts.some((b) => b.id === a.id))] } : r)); setSince((s) => (s === undefined ? r.seenAt : s)); setErr(r.problem && !r.closed ? "FinXray did not answer just now. These are the alerts saved so far." : ""); }
    catch (e) { setErr(e.message); } finally { setBusy(false); }
  }, [q]);
  useEffect(() => { load(); const t = setInterval(() => { if (!document.hidden) load(true); }, 60_000); return () => clearInterval(t); }, [load]);
  useEffect(() => { const t = setTimeout(() => setQ(typed.trim()), 400); return () => clearTimeout(t); }, [typed]);
  const more = async () => { setBusy(true); try { const r = await ask({ q, limit: 30, offset: d.alerts.length }); setD((o) => ({ ...o, total: r.total, alerts: [...o.alerts, ...r.alerts.filter((a) => !o.alerts.some((b) => b.id === a.id))] })); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  if (!d) return <div className="small muted">{err || "Loading your alerts…"}</div>;
  return (
    <div className="stack" style={{ maxWidth: 720 }}>
      <div className="row wrap" style={{ gap: 8, justifyContent: "space-between" }}>
        <b>Your alerts ({d.total})</b>
        <div className="row" style={{ gap: 8 }}><input type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Search your alerts" aria-label="Search your alerts" /><button className="btn" disabled={busy} onClick={() => load()}>Refresh</button></div>
      </div>
      {err && <div className="note warn">{err}</div>}
      {d.closed && <div className="note warn">Your GQ FinXray account is linked, but FinXray has not opened its alerts to XRayDar yet. They appear here by themselves once it does.</div>}
      {!d.alerts.length && !d.closed && (q ? <div className="card">No alert has “{q}” in it.</div> : (
        <div className="card stack"><b>No alerts yet</b>
          <div className="small">New alerts that GQ FinXray sends you on WhatsApp or Telegram are saved here by themselves.</div>
          <div><button className="btn" onClick={onChange}>Change my registration details</button></div></div>))}
      {d.alerts.map((a) => <Alert key={a.id} a={a} isNew={!!since && a.sentAt > since} />)}
      {d.alerts.length < d.total && <div><button className="btn" disabled={busy} onClick={more}>Show older alerts</button></div>}
    </div>
  );
}

export function FinXrayWidget() {
  const [d, setD] = useState(null), [err, setErr] = useState("");
  useEffect(() => { if (!SERVER_ON) return undefined; const go = () => ask({ limit: 6 }).then((r) => { setD(r); setErr(""); }).catch((e) => setErr(e.message)); go(); const t = setInterval(() => { if (!document.hidden) go(); }, 120_000); return () => clearInterval(t); }, []);
  if (!SERVER_ON) return <div className="small muted">Sign in to see your alerts.</div>;
  if (!d) return <div className="small muted">{err || "Loading…"}</div>;
  if (!d.linked) return <div className="small">Your GQ FinXray account is not linked yet. <a href={href("finxray")}>Link it once</a></div>;
  if (d.closed && !d.alerts.length) return <div className="small muted">Linked. Waiting for FinXray to open your alerts to XRayDar.</div>;
  if (!d.alerts.length) return <div className="small muted">No alerts yet. New ones appear here by themselves.</div>;
  return <div className="stack" style={{ gap: 12 }}>{d.alerts.map((a) => <div key={a.id}><div className="small muted">{when(a.sentAt)}</div><div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }} dangerouslySetInnerHTML={{ __html: a.html }} /></div>)}<a href={href("finxray")}>See all {d.total} alerts</a></div>;
}

/** One line on Home: connect your alerts (until linked or closed), and, for an admin, people waiting to be confirmed. */
export function FinXrayNudge({ isAdmin }) {
  const [st, setSt] = useState(null), [wait, setWait] = useState(0), [off, setOff] = usePersistent("finxray.nudgeOff", false);
  useEffect(() => {
    if (!SERVER_ON) return;
    if (!off) api("GET", "/api/finxray/status").then(setSt).catch(() => {});
    if (isAdmin) api("GET", "/api/finxray/pending").then((r) => setWait(r.pending.length)).catch(() => {});
  }, [off, isAdmin]);
  const ask1 = !off && st?.enabled && !st.linked && st.status !== "pending" && st.status !== "verify";
  if (!ask1 && !wait) return null;
  return (
    <div className="note row wrap" style={{ gap: 10, alignItems: "center", margin: "0 0 12px" }}>
      {wait > 0 && <a className="btn sm" href={href("finxray")}>{wait === 1 ? "1 person is" : `${wait} people are`} waiting for you to confirm their GQ FinXray link</a>}
      {ask1 && <><span>Get your GQ FinXray alerts here, the same ones you get on WhatsApp and Telegram.</span><a className="btn sm primary" href={href("finxray")}>Connect</a><button className="btn sm ghost" onClick={() => setOff(true)}>Not now</button></>}
    </div>
  );
}
