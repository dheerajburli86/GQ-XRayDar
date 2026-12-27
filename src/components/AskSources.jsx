// Ask a question about one to four companies. The answer comes only from their filings and our figures, as short lines and a table, and every line carries
// the words it rests on (server/lib/aiReadings.mjs, ask).
import { useEffect, useState } from "react";
import { api, SERVER_ON } from "../lib/server.js";
import { useData } from "../data/store.jsx";
import { usePersistent } from "../lib/storage.js";
import { InstrumentPicker } from "./pickers.jsx";
import { Points, Src, fmtDay } from "./Sourced.jsx";
import { AiReport } from "./AiReport.jsx";
const TRY = { one: ["How have sales, profit and borrowings moved over the last five years?", "Which business line earns the most, and how is it doing?", "What did management promise for next year?", "What problems were mentioned on the last call?"], many: ["Compare sales growth, margin and return on equity", "Which one has less debt, and how has that changed?", "What does each management expect for next year?"] };
export function AskSources({ sec = null }) {
  const d = useData(), [ids, setIds] = useState(sec ? [sec.id] : []), [q, setQ] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState(null), [r, setR] = useState(null), [past, setPast] = usePersistent("ask.sources", []);
  useEffect(() => { if (sec) { setIds([sec.id]); setR(null); setErr(null); } }, [sec?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!SERVER_ON) return null;
  const secs = ids.map((id) => d.secById.get(id)).filter(Boolean);
  const ask = async (text = q) => { if (text.trim().length < 5 || !ids.length) return; setQ(text); setBusy(true); setErr(null); setR(null); try { const x = await api("POST", "/api/ask-sources", { ids, question: text }); setR(x); setPast([{ q: text, ids, at: new Date().toISOString() }, ...(past || []).filter((p) => p.q !== text)].slice(0, 12)); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  return <div className="card stack ai-read" style={{ gap: 10 }}>
    <h3 style={{ margin: 0 }}>{sec ? "Ask The Filings" : "Ask With Sources"}</h3>
    <div className="small muted">Answers come only from filed documents and the figures XRayDar holds. Press a number to read the exact words.</div>
    <div className="row wrap" style={{ gap: 6 }}>{secs.map((s) => <span key={s.id} className="chip">{s.symbol}{(!sec || s.id !== sec.id) && <button type="button" className="btn sm ghost" aria-label={`Remove ${s.symbol}`} onClick={() => setIds(ids.filter((x) => x !== s.id))}>✕</button>}</span>)}{ids.length < 4 && <InstrumentPicker value={null} secOnly category={false} placeholder={ids.length ? "Add a company to compare" : "Pick a company"} width={220} onChange={(v) => { if (v?.kind === "sec" && !ids.includes(v.id) && d.secById.get(v.id)?.assetClass === "Stock") setIds([...ids, v.id]); }} />}</div>
    <form className="row wrap" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); ask(); }}><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type a question" aria-label="Question" style={{ flex: "1 1 260px" }} /><button className="btn primary" disabled={busy || !ids.length || q.trim().length < 5}>{busy ? "Reading… up to two minutes" : "Ask"}</button></form>
    {!r && !busy && <div className="row wrap" style={{ gap: 6 }}>{TRY[ids.length > 1 ? "many" : "one"].map((t) => <button key={t} className="btn sm ghost" disabled={!ids.length} onClick={() => ask(t)}>{t}</button>)}</div>}
    {err && <div className="note warn small">{err}</div>}
    {r && <>{r.answer.length > 0 && <Points list={r.answer} />}
      {r.table && <div style={{ overflowX: "auto" }}><table className="tbl"><caption style={{ textAlign: "left", fontWeight: 600, padding: "4px 0" }}>{r.table.title}</caption><thead><tr>{r.table.columns.map((c, i) => <th key={i} className={i ? "num" : ""}>{c}</th>)}<th>Source</th></tr></thead><tbody>{r.table.rows.map((x, i) => <tr key={i}>{r.table.columns.map((_, k) => <td key={k} className={k ? "num" : ""}>{x.cells[k] ?? ""}</td>)}<td><Src list={x.src} /></td></tr>)}</tbody></table></div>}
      {!r.found && <div className="note">The documents on file do not answer this.</div>}{r.missing && <div className="small muted">Not found: {r.missing}</div>}
      <div className="small muted">Read: {r.docs.map((x) => `${x.kind}${x.date ? ` (${fmtDay(x.date)})` : ""}`).join(", ")}. Written by AI. Open the source before relying on it.</div><AiReport where="Ask with sources" question={r.question} answer={JSON.stringify(r.answer)} /></>}
    {!sec && !r && past?.length > 0 && <div className="small"><span className="muted">Asked before: </span>{past.slice(0, 5).map((p) => <button key={p.q} className="btn sm ghost" onClick={() => { setIds(p.ids); setQ(p.q); }}>{p.q}</button>)}</div>}
  </div>;
}
