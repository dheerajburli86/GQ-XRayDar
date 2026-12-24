// The team's feature list inside its GQ Chat group. New features and changes of status are posted in the chat by the
// database itself, so whoever adds one (here, or in a session with Claude), everybody in the group sees it.
import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../lib/server.js";
import { exportXlsx } from "../lib/exporters.js";
import { Ic } from "./Ic.jsx";

const KIND = { Live: "g", Done: "g", "In review": "g", "In progress": "y", Blocked: "r", "Not started": "" };
const COLS = [["No.", "no"], ["Section", "section"], ["Part", "sub"], ["Feature", "title"], ["Details", "detail"], ["Today", "today"], ["Status", "status"], ["Priority", "priority"], ["Target", "target"], ["Asked by", "askedBy"], ["Source", "source"], ["Note", "note"], ["Needs a paid source to finish", "needsPaid"]];

export function FeatureList({ roomId, onInfo }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState(null);
  const [q, setQ] = useState("");
  const [st, setSt] = useState("Open");
  const [open, setOpen] = useState({});
  const [add, setAdd] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api("GET", `/api/rooms/${roomId}/features`).then((r) => { setD(r); setErr(null); }).catch((e) => setErr(e.message)), [roomId]);
  useEffect(() => { load(); const t = setInterval(() => { if (!document.hidden) load(); }, 20000); return () => clearInterval(t); }, [load]);
  const all = useMemo(() => (d?.features || []).filter((f) => f.title), [d]);
  const count = (s) => all.filter((f) => f.status === s).length;
  const hit = useMemo(() => {
    const w = q.toLowerCase().split(/\s+/).filter(Boolean);
    return all.filter((f) => (st === "All" || (st === "Open" ? ["Not started", "In progress", "Blocked"].includes(f.status) : st === "Built" ? ["Live", "Done", "In review"].includes(f.status) : f.status === st)) && w.every((x) => `${f.no} ${f.title} ${f.detail} ${f.today} ${f.section} ${f.askedBy} ${f.source}`.toLowerCase().includes(x)));
  }, [all, q, st]);
  const groups = useMemo(() => { const m = new Map(); for (const f of hit) { if (!m.has(f.section)) m.set(f.section, []); m.get(f.section).push(f); } return [...m].sort((a, b) => (b[0] === "New ideas") - (a[0] === "New ideas")); }, [hit]);
  const save = async () => { setBusy(true); try { const f = await api("POST", `/api/rooms/${roomId}/features`, add); setAdd(null); setSt("Open"); setOpen((o) => ({ ...o, "New ideas": true })); onInfo?.(`Added as ${f.no}. The group has been told.`); await load(); } catch (e) { onInfo?.(e.message); } finally { setBusy(false); } };
  const change = async (f, status) => { try { await api("PATCH", `/api/rooms/${roomId}/features/${f.id}`, { status }); await load(); } catch (e) { onInfo?.(e.message); } };
  if (err) return <div className="wa-empty"><div className="note warn">{err}</div></div>;
  if (!d) return <div className="wa-empty">Opening the feature list…</div>;
  return (
    <div className="fl" data-nohelp>
      <div className="fl-top">
        <div className="fl-n"><b>{all.length}</b> features. <b>{count("Live") + count("Done")}</b> live or done, <b>{count("In review")}</b> built and waiting to be checked, <b>{all.filter((f) => f.status === "In progress" && !f.needsPaid).length}</b> partly built, <b>{all.filter((f) => f.status === "In progress" && f.needsPaid).length}</b> partly built (paid source to complete), <b>{count("Not started")}</b> not started, <b>{count("Blocked")}</b> blocked (need paid source).</div>
        <div className="row wrap" style={{ gap: 8 }}>
          <input className="input grow" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search the list" aria-label="Search the list" />
          <select className="input" value={st} onChange={(e) => setSt(e.target.value)} aria-label="Status">{["Open", "Built", "All", ...d.statuses].map((s) => <option key={s}>{s}</option>)}</select>
          <button className="btn primary" onClick={() => setAdd(add ? null : { title: "", detail: "", priority: "Medium", source: "" })}>Add a feature</button>
          <button className="btn" onClick={() => exportXlsx("XRayDar_Feature_List", [{ name: "Features", columns: COLS.map(([label, k]) => ({ label, value: (r) => r[k] })), rows: hit }])}><Ic n="down" /> Excel</button>
        </div>
        {add && <form className="card stack" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <input className="input" autoFocus value={add.title} onChange={(e) => setAdd({ ...add, title: e.target.value })} placeholder="Name of the feature" maxLength={200} />
          <textarea className="input" rows={2} value={add.detail} onChange={(e) => setAdd({ ...add, detail: e.target.value })} placeholder="What it should do" maxLength={1000} />
          <div className="row wrap" style={{ gap: 8 }}><input className="input grow" value={add.source} onChange={(e) => setAdd({ ...add, source: e.target.value })} placeholder="Link or where the idea came from (optional)" /><select className="input" value={add.priority} onChange={(e) => setAdd({ ...add, priority: e.target.value })} aria-label="Priority">{["High", "Medium", "Low"].map((x) => <option key={x}>{x}</option>)}</select><button className="btn primary" disabled={busy || add.title.trim().length < 4}>Add and tell the group</button></div>
        </form>}
      </div>
      <div className="fl-list">
        {groups.map(([g, list]) => {
          const on = open[g] ?? (q.trim() !== "" || groups.length < 4 || g === "New ideas");
          return (
            <section key={g}>
              <button className="fl-sec" onClick={() => setOpen({ ...open, [g]: !on })} aria-expanded={on}><span>{on ? "−" : "+"}</span><b>{g}</b><span className="muted">{list.length}</span></button>
              {on && list.map((f) => (
                <div key={f.id} className="fl-row">
                  <span className="fl-no">{f.no}</span>
                  <div className="fl-b"><b>{f.title}</b>{(f.detail || f.today) && <div className="small muted">{f.today || f.detail}</div>}{f.note && <div className="small muted">{f.note}</div>}
                    {f.source && <div className="small muted">{/^https?:\/\//.test(f.source.match(/https?:\/\/\S+/)?.[0] || "") ? <a href={f.source.match(/https?:\/\/\S+/)[0]} target="_blank" rel="noreferrer">Where it came from</a> : f.source}</div>}</div>
                  <span className="fl-s">{d.canEdit ? <select className={`input sm badge ${KIND[f.status]}`} value={f.status} onChange={(e) => change(f, e.target.value)} aria-label={`Status of ${f.title}`}>{d.statuses.map((s) => <option key={s}>{s}</option>)}</select> : <span className={`badge ${KIND[f.status]}`}>{f.status}</span>}{f.priority && <span className="small muted">{f.priority}</span>}</span>
                </div>))}
            </section>);
        })}
        {!hit.length && <div className="empty">Nothing on the list matches.</div>}
      </div>
    </div>
  );
}
