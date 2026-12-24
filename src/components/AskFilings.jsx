// Questions answered from the documents a company filed (call transcripts, investor presentations), each with the exact words and the page they stand on.
import { useState } from "react";
import { api, SERVER_ON } from "../lib/server.js";
import { AiReport } from "./AiReport.jsx";
const TRY = ["What did management say about growth next year?", "Which new plants or products are coming, and when?", "What problems were mentioned?", "What was said about debt?"];
export function AskFilings({ sec }) {
  const [q, setQ] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState(null), [r, setR] = useState(null);
  if (!SERVER_ON || sec?.country !== "India") return null;
  const ask = async (text = q) => { if (text.trim().length < 5) return; setQ(text); setBusy(true); setErr(null); setR(null); try { setR(await api("POST", "/api/ask-filings", { instrumentId: sec.id, question: text })); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  return (
    <div className="card stack ask-filings" style={{ gap: 8 }}>
      <h3>Ask The Filings</h3>
      <div className="small muted">Answers come only from this company&apos;s latest call transcripts and investor presentation filed with NSE. Every answer shows the words it rests on.</div>
      <form className="row wrap" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); ask(); }}><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type a question about this company" aria-label="Question about the filings" style={{ flex: "1 1 260px" }} /><button className="btn primary" disabled={busy || q.trim().length < 5}>{busy ? "Reading… up to a minute" : "Ask"}</button></form>
      {!r && !busy && <div className="row wrap" style={{ gap: 6 }}>{TRY.map((t) => <button key={t} className="btn sm ghost" onClick={() => ask(t)}>{t}</button>)}</div>}
      {err && <div className="note warn small">{err}</div>}
      {r && <>
        <div style={{ lineHeight: 1.55 }}>{r.answer}</div>
        {r.quotes.map((x, i) => { const doc = r.docs.find((k) => k.key === x.doc) || r.docs[0]; return <blockquote key={i} className="small" style={{ margin: 0, paddingLeft: 10, borderLeft: "2px solid var(--line)" }}>“{x.text}”<br /><a href={doc ? `${doc.url}#page=${x.page}` : "#"} target="_blank" rel="noreferrer">{doc?.kind}, filed {doc?.date}, page {x.page}</a></blockquote>; })}
        <div className="small muted">Read: {r.docs.map((k) => `${k.kind} of ${k.date}`).join(", ")}.{r.partial ? " The documents are long, so only the first part was read." : ""} The answer is written by AI. Open the page before relying on it.</div>
        <AiReport where="Ask the filings" question={r.question} answer={r.answer} /></>}
    </div>);
}
