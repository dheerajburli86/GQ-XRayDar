// AI reports with their sources: the small numbered marks that open the exact words, the waiting state, and one view per kind of report.
// Everything shown was checked on the server: a sentence whose words were not found in a document never gets here (engine/aiReading.js).
import { createElement, useEffect, useRef, useState } from "react";
import { api, SERVER_ON } from "../lib/server.js";
import { AiReport } from "./AiReport.jsx";
import { Badge, Empty } from "./ui.jsx";
import { DataTable } from "./DataTable.jsx";
import { TRAITS } from "../../engine/aiReading.js";
import "./sourced.css";
export const fmtDay = (x) => (x ? new Date(x).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "");
const own = (u) => { try { const x = new URL(u, location.href); return x.origin === location.origin || x.hash.startsWith("#/") && !/^https?:\/\/(?!.*xraydar)/i.test(u); } catch { return false; } };

/** [1] [2]: press one to read the exact words and open the page they stand on. */
export function Src({ list, start = 1 }) {
  const [open, setOpen] = useState(null), box = useRef(null);
  useEffect(() => { if (open == null) return; const off = (e) => { if (!box.current?.contains(e.target)) setOpen(null); }, key = (e) => e.key === "Escape" && setOpen(null); document.addEventListener("mousedown", off); document.addEventListener("keydown", key); return () => { document.removeEventListener("mousedown", off); document.removeEventListener("keydown", key); }; }, [open]);
  if (!list?.length) return null; const s = open != null ? list[open] : null;
  return <span className="srcs" ref={box} data-nohelp="">{list.map((x, i) => <button type="button" key={i} className={`src-chip${open === i ? " on" : ""}`} title={`${x.label}${x.date ? `, ${fmtDay(x.date)}` : ""}${x.page ? `, page ${x.page}` : ""}`} aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>{start + i}</button>)}
    {s && <span className="src-pop" role="dialog" aria-label="Source"><b>{s.label}</b><span className="small muted">{[s.date && fmtDay(s.date), s.page && `page ${s.page}`].filter(Boolean).join(" · ")}</span><q>{s.quote}</q>{s.url && <a href={own(s.url) ? s.url.slice(s.url.indexOf("#/")) : s.url} target={own(s.url) ? undefined : "_blank"} rel="noreferrer">Open the source</a>}</span>}</span>;
}
export const Points = ({ list }) => <ul className="src-points">{list.map((p, i) => <li key={i}>{p.text} <Src list={p.src} /></li>)}</ul>;

/** One stored report: asks for it, waits while it is being made, and lets a person make it. */
export function useReading(kind, id, { auto = false } = {}) {
  const [s, setS] = useState({ status: "load" }), alive = useRef(true), timer = useRef(null);
  const wait = (n = 0) => { clearTimeout(timer.current); timer.current = setTimeout(async () => { try { const r = await api("GET", `/api/ai-read?kind=${kind}&id=${encodeURIComponent(id)}`); if (!alive.current) return; setS((o) => ({ ...r, data: r.data || o.data, waited: n })); if (["due", "busy"].includes(r.status)) wait(n + 1); } catch (e) { if (alive.current) setS((o) => ({ ...o, status: "error", note: e.message })); } }, n < 3 ? 4000 : 8000); };
  const make = async (again = false) => { setS((o) => ({ ...o, status: "due", waited: 0 })); try { const r = await api("POST", "/api/ai-read", { kind, id, again }); if (!alive.current) return; setS((o) => ({ ...r, data: r.data || o.data })); if (["due", "busy"].includes(r.status)) wait(); } catch (e) { if (alive.current) setS((o) => ({ ...o, status: "error", note: e.message })); } };
  useEffect(() => {
    alive.current = true; if (!SERVER_ON || !id) { setS({ status: "none" }); return () => {}; } setS({ status: "load" });
    api("GET", `/api/ai-read?kind=${kind}&id=${encodeURIComponent(id)}`).then((r) => { if (!alive.current) return; setS(r); if (["due", "busy"].includes(r.status)) wait(); else if (auto && r.status === "none") make(); }).catch((e) => alive.current && setS({ status: "error", note: e.message }));
    return () => { alive.current = false; clearTimeout(timer.current); };
  }, [kind, id]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ...s, make };
}
const WAIT = { walk: "It reads up to nine calls and checks each promise twice: about ten minutes.", ipo: "The offer document is hundreds of pages: two to four minutes.", ask: "" };
export function Reading({ kind, id, title, about, view, where, auto = false }) {
  const r = useReading(kind, id, { auto }), working = ["due", "busy"].includes(r.status);
  if (!SERVER_ON) return <Empty>This needs the TA server.</Empty>;
  return <div className="card stack ai-read" style={{ gap: 10 }}>
    <div className="row between wrap" style={{ gap: 8 }}><h3 style={{ margin: 0 }}>{title}</h3>{r.data && !working && <span className="small muted">Written by AI, {fmtDay(r.at)} <button className="btn sm ghost" onClick={() => r.make(true)}>Read again</button></span>}</div>
    {about && <div className="small muted">{about}</div>}
    {r.status === "load" ? <div className="small muted">Looking…</div> : working ? <div className="note" role="status"><span className="ai-dot" /> {r.status === "busy" ? "Reading the documents." : "In the line."} {WAIT[kind] || "This takes one to three minutes."} You can leave this page; it will be here when you come back.</div>
      : r.status === "error" ? <div className="note warn">It could not be made: {r.note}. <button className="btn sm" onClick={() => r.make(true)}>Try again</button></div>
        : !r.data ? <div><button className="btn primary" onClick={() => r.make()}>Make it</button></div> : null}
    {r.data && <>{createElement(view, { d: r.data })}
      {(r.data.docs?.length > 0) && <details className="small"><summary>What was read ({r.data.docs.length})</summary><ul style={{ margin: "6px 0", paddingLeft: 18 }}>{r.data.docs.map((x, i) => <li key={i}>{x.url ? <a href={own(x.url) ? x.url.slice(x.url.indexOf("#/")) : x.url} target={own(x.url) ? undefined : "_blank"} rel="noreferrer">{x.kind}</a> : x.kind}{x.date ? `, ${fmtDay(x.date)}` : ""}</li>)}{(r.data.unread || []).map((x, i) => <li key={`u${i}`} className="muted">{x.kind}{x.date ? `, ${fmtDay(x.date)}` : ""}: could not be read ({x.why})</li>)}</ul></details>}
      <div className="small muted">Every sentence rests on the words behind its number. {r.data.partial ? "The documents are long, so only the first part was read. " : ""}Open the source before relying on it. Not advice.</div>
      <AiReport where={where || title} answer={JSON.stringify(r.data).slice(0, 5000)} /></>}
  </div>;
}

const ST = { Met: "g", Missed: "r", "On track": "a", "Too early": "", "Not clear": "" };
export function WalkView({ d }) {
  const [f, setF] = useState(""), list = d.promises.filter((p) => !f || p.state === f), n = (s) => d.promises.filter((p) => p.state === s).length;
  return <>
    <div className="walk-top"><div className="walk-count"><b className="pos">{d.met}</b><span>met</span></div><div className="walk-count"><b className="neg">{d.missed}</b><span>missed</span></div><div className="walk-count"><b>{d.promises.length - d.met - d.missed}</b><span>still open or not clear</span></div><p>{d.summary}</p></div>
    <div className="row wrap" style={{ gap: 6 }}>{["", "Met", "Missed", "On track", "Too early", "Not clear"].filter((s) => !s || n(s)).map((s) => <button key={s} className={`btn sm${f === s ? " primary" : ""}`} onClick={() => setF(s)}>{s || "All"} ({s ? n(s) : d.promises.length})</button>)}</div>
    <ol className="walk">{list.map((p) => <li key={p.id}><div className="walk-said"><span className="small muted">Said {fmtDay(p.date)}{p.by ? `, due ${p.by}` : ""}{p.topic ? ` · ${p.topic}` : ""}</span><span>{p.what} <Src list={p.src} /></span></div><div className="walk-did"><Badge kind={ST[p.state]}>{p.state}</Badge> <span>{p.found || "No later document speaks of it."} <Src list={p.check} /></span></div></li>)}</ol>
    {d.tracker && <section><h4>Execution tracker: figures management gave, call by call</h4><div style={{ overflowX: "auto" }}><table className="tbl"><thead><tr><th>Measure</th>{d.tracker.dates.map((x) => <th key={x} className="num">{fmtDay(x)}</th>)}</tr></thead><tbody>{d.tracker.rows.map((r) => <tr key={r.measure}><td>{r.measure}</td>{d.tracker.dates.map((x) => { const c = r.cells[x]; return <td key={x} className="num" title={c?.period || ""}>{c ? <>{c.value} <Src list={c.src} /></> : ""}</td>; })}</tr>)}</tbody></table></div><div className="small muted">Dates are when the call was filed. A blank means the figure was not given on that call.</div></section>}
    <div className="small muted">Met and Missed are given only when a later filing or result shows it. {d.share != null ? `Of the ${d.settled} promises that can be judged, ${d.share}% were met.` : ""} The first call read is of {fmtDay(d.from?.map((x) => x.date).sort()[0])}.</div></>;
}
export const DeepView = ({ d }) => <><p className="ai-lead"><b>{d.quarter}:</b> {d.headline}</p><div className="ai-secs">{d.sections.map((s) => <section key={s.title}><h4>{s.title}</h4><Points list={s.points} /></section>)}</div>{d.check?.length > 0 && <section><h4>To check next quarter</h4><ul className="src-points">{d.check.map((x) => <li key={x}>{x}</li>)}</ul></section>}</>;
const AR = { Clear: "g", Mixed: "a", Concern: "r" };
export const GovView = ({ d }) => <><div className="ai-secs">{d.areas.map((a) => <section key={a.area}><h4>{a.area} <Badge kind={AR[a.read] || ""}>{a.read}</Badge></h4><p className="small">{a.why}</p><Points list={a.points} /></section>)}</div>{d.ask?.length > 0 && <section><h4>Questions a shareholder could ask</h4><ul className="src-points">{d.ask.map((x) => <li key={x}>{x}</li>)}</ul></section>}</>;
export const RiskView = ({ d }) => <><p className="ai-lead">{d.summary}</p><div className="risk-list">{d.risks.map((r) => <div key={r.name} className={`risk ${r.level.toLowerCase()}`}><div className="row wrap" style={{ gap: 6 }}><b>{r.name}</b><Badge kind={{ High: "r", Medium: "a" }[r.level] || ""}>{r.level}</Badge><span className="small muted">{r.kind}</span></div><div>{r.text} <Src list={r.src} /></div>{r.watch && <div className="small muted">Watch: {r.watch}</div>}</div>)}</div></>;
export function TraitsView({ d }) {
  const [g, setG] = useState(d.groups.find((x) => x.marked)?.group);
  return <><p className="small muted">{d.marked} of {d.of} traits could be marked from the documents. 0 = the opposite is true, 5 = both ways, 10 = strongly true. The rules are a draft for the team to agree.</p>
    <div className="trait-groups">{d.groups.map((x) => <button key={x.group} className={`trait-g${g === x.group ? " on" : ""}`} onClick={() => setG(x.group)}><span>{x.group}</span><b>{x.avg ?? "–"}</b><span className="small muted">{x.marked} of {x.of}</span></button>)}</div>
    <div>{d.traits.filter((t) => t.group === g || traitGroup(t.key) === g).map((t) => <div key={t.key} className="trait"><b className="mono">{t.score}</b><i style={{ width: `${t.score * 10}%` }} /><span><b>{traitWhat(t.key)}</b><br />{t.text} <Src list={t.src} /></span></div>)}</div></>;
}
const T = new Map(TRAITS.map((t) => [t.key, t])), traitGroup = (k) => T.get(k)?.group, traitWhat = (k) => { const w = T.get(k)?.what || k; return w[0].toUpperCase() + w.slice(1); };
export const ReportView = ({ d }) => <><p className="ai-lead">{d.summary}</p>{d.sections.map((s) => <section key={s.title}><h4>{s.title}</h4><Points list={s.points} /></section>)}</>;
export function IpoView({ d }) {
  const S = [["what", "What it does"], ["money", "Where the money goes"], ["owners", "Who owns it"], ["strengths", "Strengths it claims"], ["risks", "Risks it names"], ["price", "How the price was set"]], cols = [...new Set(d.numbers.flatMap((r) => r.cells.map(([c]) => c)))];
  return <><p className="ai-lead">{d.summary}</p>{d.numbers.length > 0 && <div style={{ overflowX: "auto" }}><table className="tbl"><thead><tr><th>From the document</th>{cols.map((c) => <th key={c} className="num">{c}</th>)}<th /></tr></thead><tbody>{d.numbers.map((r) => <tr key={r.label}><td>{r.label} <span className="small muted">{r.unit}</span></td>{cols.map((c) => <td key={c} className="num">{r.cells.find(([x]) => x === c)?.[1] ?? "—"}</td>)}<td><Src list={r.src} /></td></tr>)}</tbody></table></div>}
    <div className="ai-secs">{S.filter(([k]) => d[k]?.length).map(([k, t]) => <section key={k}><h4>{t}</h4><Points list={d[k]} /></section>)}</div></>;
}
export const NoteView = ({ d }) => <><p className="ai-lead">{d.headline}</p><div className="notes">{d.notes.map((n) => <article key={n.title}><span className="badge">{n.topic}</span><h4>{n.title}</h4><p>{n.text} <Src list={n.src} /></p></article>)}</div>{d.next?.length > 0 && <section><h4>Coming up</h4><ul className="src-points">{d.next.map((x) => <li key={x}>{x}</li>)}</ul></section>}</>;

/** Finished reports of one kind as a table. */
export function ReadingList({ kind, columns, title, open }) {
  const [rows, setRows] = useState(null), [err, setErr] = useState(null);
  useEffect(() => { let on = true; api("GET", `/api/ai-reads?kind=${kind}`).then((r) => on && setRows(r.rows)).catch((e) => on && setErr(e.message)); return () => { on = false; }; }, [kind]);
  if (err) return <Empty>{err}</Empty>; if (!rows) return <div className="small muted">Loading…</div>; if (!rows.length) return <Empty>None has been made yet. The largest companies are read first, a few every hour.</Empty>;
  return <DataTable title={title} exportName={`ai_${kind}`} tableId={`ai-${kind}`} rows={rows} rowKey={(r) => r.key} pageSize={25} columns={[...columns, { key: "at", label: "Read on", value: (r) => r.at, render: (r) => fmtDay(r.at) }, { key: "go", label: "", value: () => "", render: (r) => <button className="btn sm" onClick={() => open(r)}>Open</button> }]} />;
}
