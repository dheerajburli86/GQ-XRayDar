// Investor calls: search the words of every transcript, read one with its recording and slides beside it, and mark lines with notes (engine/callText.js).
import { useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { api, SERVER_ON } from "../lib/server.js";
import { usePersistent, uid } from "../lib/storage.js";
import { Empty, Loading, Seg, Select, StockLink, Check } from "./ui.jsx";
import { Modal } from "./Share.jsx";
import { turnsOf, questionsFrom, findIn, pieces } from "../../engine/callText.js";
const day = (x) => new Date(x).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const KIND = { transcript: "Transcript", recording: "Recording", slides: "Slides", tv: "TV clip", result: "Result", insider: "Insider trade" };
const COLORS = [["#facc1566", "Yellow"], ["#22c55e55", "Green"], ["#ef444455", "Red"], ["#3b82f655", "Blue"]];
const isAudio = (u) => /\.(mp3|m4a|wav|ogg)(\?|$)/i.test(u || "");

export function CallReader({ id, onClose, start = "" }) {
  const { data, error } = useAsync(() => api("GET", `/api/calls/one?id=${encodeURIComponent(id)}`), [id]);
  const { data: co } = useAsync(() => (data?.instrumentId ? api("GET", `/api/calls/company/${data.instrumentId}`) : null), [data?.instrumentId]);
  const [marks, setMarks] = usePersistent("call.marks", {}), [q, setQ] = useState(start), [part, setPart] = useState("all"), [color, setColor] = useState(COLORS[0][0]), [mine, setMine] = useState(false);
  const turns = useMemo(() => (data?.txt ? turnsOf(data.txt) : []), [data]), qa = questionsFrom(turns);
  const my = marks?.[id] || [], hits = q.trim().length > 1 ? new Set(findIn(turns, q)) : null;
  const save = (list) => setMarks((cur) => { const n = { ...(cur || {}) }; if (list.length) n[id] = list; else delete n[id]; return n; });
  const mark = () => { const s = window.getSelection(), quote = String(s || "").trim(), el = s?.anchorNode?.parentElement?.closest("[data-turn]"); if (!el || quote.length < 3) return; const t = +el.dataset.turn; if (!turns[t]?.text.includes(quote)) return; save([...my, { id: uid(), t, quote: quote.slice(0, 1500), color, note: "", at: new Date().toISOString() }]); s.removeAllRanges(); };
  const near = (co?.items || []).filter((x) => data && Math.abs(new Date(x.at) - new Date(data.at)) < 21 * 864e5 && x.id !== id);
  const show = turns.map((x, i) => [x, i]).filter(([, i]) => (part === "all" || qa < 0 || (part === "qa" ? i >= qa : i < qa)) && (!hits || hits.has(i)) && (!mine || my.some((m) => m.t === i)));
  return <Modal title={data ? `${data.name}: investor call, ${day(data.at)}` : "Investor call"} onClose={onClose} width={980}>
    {error ? <Empty>{error.message}</Empty> : !data ? <Loading what="the transcript" /> : !data.txt ? <Empty>This document has no readable text ({data.note || "it is scanned"}). <a href={data.url} target="_blank" rel="noreferrer">Open the document</a>.</Empty> : <div className="stack">
      <div className="row wrap" style={{ gap: 8 }}><input className="input sm" style={{ width: 220 }} placeholder="Find words in this call" value={q} onChange={(e) => setQ(e.target.value)} />{hits && <span className="small muted">{hits.size} places</span>}
        {qa >= 0 && <Seg value={part} onChange={setPart} options={[{ value: "all", label: "Whole call" }, { value: "talk", label: "Management talk" }, { value: "qa", label: "Questions" }]} />}
        <Check checked={mine} onChange={setMine}>Only my marks ({my.length})</Check><a className="btn sm" href={data.url} target="_blank" rel="noreferrer">Filed document</a></div>
      {near.length > 0 && <div className="card tight" style={{ margin: 0 }}><b>Around this call</b><div className="row wrap" style={{ gap: 8, marginTop: 4 }}>{near.slice(0, 8).map((x) => <a key={x.id} className="chip" href={x.url} target="_blank" rel="noreferrer">{KIND[x.kind]} · {day(x.at)}</a>)}</div>{near.filter((x) => isAudio(x.url)).slice(0, 1).map((x) => <audio key={x.id} controls preload="none" src={x.url} style={{ width: "100%", marginTop: 6 }} />)}</div>}
      <div className="row wrap small" style={{ gap: 6 }}><span className="muted">Select a line in the text, then</span>{COLORS.map(([c, l]) => <button key={c} className="btn sm" aria-label={`Marker colour ${l}`} title={l} style={{ background: c, outline: color === c ? "2px solid var(--ink)" : "none" }} onClick={() => setColor(c)}>&nbsp;&nbsp;</button>)}<button className="btn sm primary" onMouseDown={(e) => e.preventDefault()} onClick={mark}>Mark it</button></div>
      <div style={{ maxHeight: "58vh", overflowY: "auto", userSelect: "text" }}>{show.map(([x, i]) => { const here = my.filter((m) => m.t === i); return <div key={i} style={{ padding: "8px 0", borderBottom: "1px solid var(--line)" }}>{x.who && <b>{x.who}</b>}<div data-turn={i} style={{ lineHeight: 1.6 }}>{pieces(x.text, here, q).map((p, k) => (p.m ? <mark key={k} style={{ background: p.m.find ? "#facc1599" : p.m.color, color: "inherit" }}>{p.t}</mark> : <span key={k}>{p.t}</span>))}</div>
        {here.map((m) => <div key={m.id} className="row" style={{ gap: 6, marginTop: 4 }}><span style={{ width: 12, height: 12, background: m.color, flex: "none" }} /><input className="input sm" style={{ flex: 1 }} placeholder="Your note on this line" value={m.note} onChange={(e) => save(my.map((z) => (z.id === m.id ? { ...z, note: e.target.value.slice(0, 1000) } : z)))} /><button className="btn sm ghost" title="Remove this mark" onClick={() => save(my.filter((z) => z.id !== m.id))}>✕</button></div>)}</div>; })}
        {!show.length && <Empty>Nothing to show with these choices.</Empty>}</div>
      <div className="small muted">The text comes out of the filed PDF by machine, so a word or a speaker&apos;s name can be wrong. Your marks are saved to your account only.</div></div>}
  </Modal>;
}

export function CallSearch({ ids = null }) {
  const d = useData(), [text, setText] = useState(""), [ask, setAsk] = useState(""), [open, setOpen] = useState(null), [wls] = usePersistent("watchlists", {}), [wl, setWl] = useState("");
  const list = ids || (wl ? wls[wl]?.ids || [] : null);
  const { data, error, loading } = useAsync(() => (ask && SERVER_ON ? api("POST", "/api/calls/search", { q: ask, ids: list }) : null), [ask, wl, ids?.join()]);
  return <div className="card"><h4 style={{ margin: "0 0 6px" }}>Search What Managements Said</h4>
    <form className="row wrap" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); setAsk(text.trim()); }}><input className="input" style={{ flex: "1 1 260px" }} value={text} onChange={(e) => setText(e.target.value)} placeholder='Words, or "exact words" in quotes, e.g. "capacity expansion" Gujarat' />{!ids && <Select label="Companies" value={wl} onChange={(v) => setWl(v || "")} allowEmpty="All" options={Object.entries(wls || {}).map(([k, v]) => ({ value: k, label: v.name }))} />}<button className="btn primary">Search</button></form>
    {error ? <Empty>{error.message}</Empty> : loading ? <Loading what="transcripts" /> : data && <><div className="small muted" style={{ margin: "8px 0" }}>{data.rows.length} calls found in {data.searched.toLocaleString("en-IN")} transcripts, newest first.</div>
      {data.rows.map((r) => { const s = d.secById.get(r.instrumentId); return <div key={r.id} style={{ padding: "8px 0", borderTop: "1px solid var(--line)" }}><div className="row wrap" style={{ gap: 8 }}>{s ? <StockLink sec={s} /> : <b>{r.symbol}</b>}<span className="small muted">{r.name} · {day(r.at)}</span><button className="btn sm" onClick={() => setOpen(r.id)}>Read</button></div><div className="small" style={{ marginTop: 4 }}>{r.snippet.split(/(\[\[.*?\]\])/).map((x, i) => (x.startsWith("[[") ? <mark key={i}>{x.slice(2, -2)}</mark> : x))}</div></div>; })}</>}
    {open && <CallReader id={open} start={ask} onClose={() => setOpen(null)} />}</div>;
}

export function CompanyCalls({ sec }) {
  const { data, error } = useAsync(() => (SERVER_ON ? api("GET", `/api/calls/company/${sec.id}`) : null), [sec.id]), [open, setOpen] = useState(null);
  if (error || !data) return null;
  const by = new Map(); for (const x of data.items) { const k = new Date(x.at).toISOString().slice(0, 7); (by.get(k) || by.set(k, []).get(k)).push(x); }
  return <div className="stack"><CallSearch ids={[sec.id]} /><div className="card"><h4 style={{ margin: "0 0 6px" }}>Transcripts, Recordings And Slides</h4>
    {!data.items.length ? <Empty>No call document is on file since August 2026.</Empty> : [...by].map(([k, l]) => <div key={k} style={{ padding: "6px 0", borderTop: "1px solid var(--line)" }}><b>{new Date(`${k}-15`).toLocaleDateString("en-IN", { month: "long", year: "numeric" })}</b><div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,220px),1fr))", gap: 8, marginTop: 4 }}>{["transcript", "recording", "slides"].map((kind) => <div key={kind}><div className="small muted">{KIND[kind]}</div>{l.filter((x) => x.kind === kind).map((x) => <div key={x.id} className="row wrap" style={{ gap: 6 }}><span className="small">{day(x.at)}</span>{x.readable && <button className="btn sm" onClick={() => setOpen(x.id)}>Read</button>}<a className="btn sm ghost" href={x.url} target="_blank" rel="noreferrer">Open file</a></div>)}{!l.some((x) => x.kind === kind) && <span className="small muted">None filed</span>}</div>)}</div></div>)}
    </div>{open && <CallReader id={open} onClose={() => setOpen(null)} />}</div>;
}

export function MyTimeline() {
  const d = useData(), [wls] = usePersistent("watchlists", {}), [pfs] = usePersistent("portfolios", []), [src, setSrc] = useState(""), [kinds, setKinds] = useState(Object.fromEntries(Object.keys(KIND).map((k) => [k, true]))), [days, setDays] = useState("60"), [open, setOpen] = useState(null);
  const opts = [...Object.entries(wls || {}).map(([k, v]) => ({ value: `w:${k}`, label: `Watchlist: ${v.name}` })), ...(Array.isArray(pfs) ? pfs : []).map((p) => ({ value: `p:${p.id}`, label: `Portfolio: ${p.name}` }))], pick = opts.some((o) => o.value === src) ? src : opts[0]?.value;
  const ids = useMemo(() => (!pick ? [] : pick[0] === "w" ? (wls[pick.slice(2)]?.ids || []).map(String) : [...new Set((pfs.find((p) => p.id === pick.slice(2))?.txs || []).map((t) => t.ref).filter((r) => r?.startsWith("s:")).map((r) => r.slice(2)))]), [pick, wls, pfs]);
  const { data, error } = useAsync(() => (ids.length && SERVER_ON ? api("POST", "/api/calls/timeline", { ids, days: +days }) : { items: [] }), [ids.join(), days]);
  if (!opts.length) return <Empty>Make a watchlist or a portfolio first. This page then lists every call, slide deck, result and insider trade of those companies.</Empty>;
  const rows = (data?.items || []).filter((x) => kinds[x.kind]);
  return <div className="stack"><div className="row wrap" style={{ gap: 10 }}><Select label="Companies from" value={pick} onChange={setSrc} options={opts} /><Select label="Period" value={days} onChange={setDays} options={[["14", "14 days"], ["60", "60 days"], ["180", "6 months"], ["365", "1 year"]].map(([value, label]) => ({ value, label }))} />{Object.entries(KIND).map(([k, l]) => <Check key={k} checked={kinds[k]} onChange={(v) => setKinds({ ...kinds, [k]: v })}>{l}</Check>)}</div>
    {error ? <Empty>{error.message}</Empty> : !data ? <Loading what="your timeline" /> : !rows.length ? <Empty>Nothing filed by these companies in this period. Indian companies only.</Empty> : <div className="card">{rows.map((x) => { const s = d.secById.get(x.instrumentId); return <div key={x.id} style={{ padding: "8px 0", borderTop: "1px solid var(--line)" }}><div className="row wrap" style={{ gap: 8 }}><span className="badge">{KIND[x.kind]}</span>{s ? <StockLink sec={s} /> : <b>{x.symbol}</b>}<span className="small muted">{day(x.at)}</span>{x.kind === "transcript" && <button className="btn sm" onClick={() => setOpen(x.id)}>Read</button>}{x.url && <a className="btn sm ghost" href={x.url} target="_blank" rel="noreferrer">Open</a>}</div><div className="small" style={{ marginTop: 2 }}>{x.summary || x.title}</div>{isAudio(x.url) && <audio controls preload="none" src={x.url} style={{ width: "100%", marginTop: 4 }} />}</div>; })}</div>}
    {open && <CallReader id={open} onClose={() => setOpen(null)} />}</div>;
}
