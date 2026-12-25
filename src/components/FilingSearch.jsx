// Words inside every filing (not only calls), and annual reports or an uploaded PDF such as a DRHP with the page of every hit. No AI anywhere here.
import { useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { api, SERVER_ON, SERVER_URL, authHeaders } from "../lib/server.js";
import { usePersistent } from "../lib/storage.js";
import { Empty, Loading, Select, StockLink } from "./ui.jsx";
import { InstrumentPicker } from "./pickers.jsx";
import { searchPages, REPORT_TOPICS } from "../../engine/pageSearch.js";
import { offerChecks, looksLikeOffer } from "../../engine/offerChecks.js";
const Marked = ({ t }) => <>{String(t).split(/(\[\[.*?\]\])/).map((p, i) => (p.startsWith("[[") ? <mark key={i}>{p.slice(2, -2)}</mark> : p))}</>;
export function FilingSearch({ cats }) {
  const d = useData(), [text, setText] = useState(""), [ask, setAsk] = useState(""), [cat, setCat] = useState(""), [wls] = usePersistent("watchlists", {}), [wl, setWl] = useState("");
  const { data, error, loading } = useAsync(() => (ask && SERVER_ON ? api("POST", "/api/filings/search", { q: ask, ids: wl ? wls[wl]?.ids || [] : null, cat: cat || null }) : null), [ask, wl, cat]);
  if (!SERVER_ON) return <Empty>Searching inside filings needs the server.</Empty>;
  return <div className="card"><h4 style={{ margin: "0 0 6px" }}>Search Inside Every Filing</h4>
    <form className="row wrap" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); setAsk(text.trim()); }}><input className="input" aria-label="Words to find in filings" style={{ flex: "1 1 260px" }} value={text} onChange={(e) => setText(e.target.value)} placeholder='Words, or "exact words" in quotes, e.g. "solar module" Gujarat' />
      <Select label="Kind" value={cat} onChange={(v) => setCat(v || "")} allowEmpty="All kinds" options={cats.map((c) => ({ value: c, label: c }))} /><Select label="Companies" value={wl} onChange={(v) => setWl(v || "")} allowEmpty="All" options={Object.entries(wls || {}).map(([k, l]) => ({ value: k, label: l.name }))} /><button className="btn primary" disabled={text.trim().length < 2}>Search</button></form>
    {error ? <Empty>{error.message}</Empty> : loading ? <Loading what="filings" /> : data ? <><div className="small muted" style={{ margin: "8px 0" }}>{data.rows.length === 60 ? "The newest 60 filings" : `${data.rows.length} ${data.rows.length === 1 ? "filing" : "filings"}`} found, newest first. Searched: the exchange&apos;s line on all {data.filings.toLocaleString("en-IN")} filings since {data.since}, and the full text of {data.read.toLocaleString("en-IN")} documents read so far.</div>
      {data.rows.map((r) => { const s = d.secById.get(r.instrumentId); return <div key={r.id} style={{ padding: "8px 0", borderTop: "1px solid var(--line)" }}><div className="row wrap" style={{ gap: 8 }}>{s ? <StockLink sec={s} /> : <b>{r.symbol}</b>}<span className="small muted">{r.name} · {r.at.slice(0, 10)}</span><span className="badge">{r.cat}</span>{r.url && <a className="btn sm" href={r.page ? `${r.url}#page=${r.page}` : r.url} target="_blank" rel="noreferrer">{r.page ? `Open at page ${r.page}` : "Open the document"}</a>}</div>
        <div className="small" style={{ marginTop: 4, lineHeight: 1.55 }}>{r.snippet ? <Marked t={r.snippet} /> : r.text}</div></div>; })}{!data.rows.length && <Empty>No filing holds these words.</Empty>}</> : <div className="small muted" style={{ marginTop: 8 }}>Finds words inside the documents themselves. New filings are read within a few minutes; older ones are being read from the newest back.</div>}
  </div>;
}
export function ReportReader() {
  const [ref, setRef] = useState(null), [doc, setDoc] = useState(null), [busy, setBusy] = useState(null), [err, setErr] = useState(null), [q, setQ] = useState(""), [page, setPage] = useState(null);
  const { data: list, error, loading } = useAsync(() => (ref?.id && SERVER_ON ? api("GET", `/api/reports/list/${ref.id}`) : null), [ref?.id]);
  const hits = useMemo(() => (doc ? searchPages(doc.pages, q) : []), [doc, q]);
  const offer = useMemo(() => (doc?.readable && looksLikeOffer(doc.pages) ? offerChecks(doc.pages) : null), [doc]);
  const start = async (name, url, get) => { setBusy(name); setErr(null); setDoc(null); setPage(null); try { const r = await get(); setDoc({ ...r, name, url }); } catch (e) { setErr(e.message); } finally { setBusy(null); } };
  const upload = (f) => f && start(f.name, null, async () => { const r = await fetch(`${SERVER_URL}/api/reports/upload`, { method: "POST", headers: { "content-type": "application/pdf", ...(await authHeaders()) }, body: f }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || "The PDF could not be read."); return j; });
  if (!SERVER_ON) return <Empty>Reading reports needs the server.</Empty>;
  return <div className="stack">
    <div className="card"><h4 style={{ margin: "0 0 6px" }}>Annual Reports And Offer Documents</h4>
      <div className="row wrap" style={{ gap: 8 }}><InstrumentPicker value={ref} secOnly placeholder="Pick an Indian company" onChange={setRef} /><label className="btn">Upload a PDF (DRHP or any report)<input type="file" accept="application/pdf" style={{ display: "none" }} onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} /></label></div>
      {error ? <Empty>{error.message}</Empty> : loading ? <Loading what="the list of reports" /> : list && (!list.reports.length ? <Empty>NSE lists no annual report for this company.</Empty> : <div className="row wrap" style={{ gap: 8, marginTop: 8 }}>{list.reports.map((r) => <button key={r.url} className={`btn sm ${doc?.url === r.url ? "primary" : ""}`} title={`Filed ${r.filed || ""}${r.size ? `, ${r.size}` : ""}`} disabled={!!busy} onClick={() => start(`${list.name}, annual report ${r.year}`, r.url, () => api("POST", "/api/reports/open", { url: r.url }))}>{r.year}{r.revised ? " (revised)" : ""}</button>)}</div>)}
      {busy && <div style={{ marginTop: 8 }}><Loading what={`${busy}. A long report takes up to a minute`} /></div>}{err && <Empty>{err}</Empty>}
      <div className="small muted" style={{ marginTop: 8 }}>An uploaded PDF is read for you and not kept.</div></div>
    {offer && <div className="card"><h4 style={{ margin: "0 0 6px" }}>What To Read In This Offer Document</h4><div className="small muted">{offer.filter((c) => c.found).length} of {offer.length} subjects are in the document. Found by fixed rules, not by AI: read the page itself before you conclude anything. This is not a view on the issue.</div>
      <div style={{ overflowX: "auto" }}><table className="tbl"><thead><tr><th>Subject</th><th>What the document says</th><th className="num">Page</th></tr></thead><tbody>{offer.map((c) => <tr key={c.key}><td style={{ whiteSpace: "normal", minWidth: 190 }}><b>{c.label}</b><div className="small muted">{c.why}</div></td><td className="small" style={{ whiteSpace: "normal", lineHeight: 1.55 }}>{c.found ? c.text : <span className="muted">Not found by these rules</span>}</td><td className="num">{c.page ? <button className="btn sm" onClick={() => { setQ(`"${c.text.split(" ").slice(0, 5).join(" ")}"`); setPage(c.page); }}>{c.page}</button> : "—"}{c.pages > 1 && <div className="small muted">{c.pages} pages</div>}</td></tr>)}</tbody></table></div></div>}
    {doc && <div className="card"><h4 style={{ margin: "0 0 6px" }}>{doc.name}</h4><div className="small muted">{doc.pages.length} pages.{!doc.readable && " It is a scan, so its words cannot be searched."}{doc.url && <> <a href={doc.url} target="_blank" rel="noreferrer">Open the filed document</a></>}</div>
      <input className="input" aria-label="Words to find in this report" style={{ width: "100%", margin: "8px 0" }} value={q} onChange={(e) => setQ(e.target.value)} placeholder='Words to find, or "exact words" in quotes' />
      <div className="row wrap" style={{ gap: 6 }}>{REPORT_TOPICS.map(([l, w]) => <button key={l} className="btn sm" onClick={() => { setQ(w); setPage(null); }}>{l}</button>)}</div>
      {q.trim().length > 1 && <div className="small muted" style={{ margin: "8px 0" }}>{hits.length} {hits.length === 1 ? "page holds" : "pages hold"} these words. The page number is the PDF&apos;s own.</div>}
      {hits.map((h) => <div key={h.page} style={{ padding: "8px 0", borderTop: "1px solid var(--line)" }}><div className="row wrap" style={{ gap: 8 }}><b>Page {h.page}</b><span className="small muted">{h.count} {h.count === 1 ? "place" : "places"}</span><button className="btn sm" onClick={() => setPage(page === h.page ? null : h.page)}>{page === h.page ? "Close the page" : "Read the page"}</button>{doc.url && !/\.zip$/i.test(doc.url) && <a className="btn sm" href={`${doc.url}#page=${h.page}`} target="_blank" rel="noreferrer">Open the PDF here</a>}</div>
        {page === h.page ? <div className="small" style={{ whiteSpace: "pre-wrap", maxHeight: "50vh", overflow: "auto", marginTop: 6 }}>{doc.pages[h.page - 1]}</div> : h.snippets.map((s, i) => <div key={i} className="small" style={{ marginTop: 4, lineHeight: 1.55 }}>… {s.before}<mark>{s.hit}</mark>{s.after} …</div>)}</div>)}</div>}
  </div>;
}
