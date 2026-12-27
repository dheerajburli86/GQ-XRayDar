// Market commentary (Market Briefs): short notes after every session, written by AI from our figures, filings and headlines, each with its source.
import { useEffect, useState } from "react";
import { useData } from "../data/store.jsx";
import { api, SERVER_ON } from "../lib/server.js";
import { Empty, Loading, PageHead, Seg, Select } from "./ui.jsx";
import { NoteView, fmtDay } from "./Sourced.jsx";
import { AiReport } from "./AiReport.jsx";
export function MarketNotes() {
  const d = useData(), [m, setM] = useState(d.settings.market === "US" ? "US" : "India"), [rows, setRows] = useState(null), [err, setErr] = useState(null), [day, setDay] = useState(""), [topic, setTopic] = useState("");
  useEffect(() => { let on = true; if (SERVER_ON) api("GET", "/api/ai-reads?kind=note&limit=400").then((r) => on && setRows(r.rows)).catch((e) => on && setErr(e.message)); return () => { on = false; }; }, []);
  const list = (rows || []).filter((r) => r.market === m).sort((a, b) => (a.date < b.date ? 1 : -1)), cur = list.find((r) => r.date === day) || list[0], topics = [...new Set((cur?.notes || []).map((n) => n.topic))];
  return <div className="stack"><PageHead title="Market Commentary" sub="What happened, in a few short notes after each session. Every note shows what it rests on."><Seg value={m} onChange={(v) => { setM(v); setDay(""); setTopic(""); }} options={[{ value: "India", label: "India" }, { value: "US", label: "US" }]} />{list.length > 1 && <Select label="Session" value={cur?.date} onChange={setDay} options={list.map((r) => ({ value: r.date, label: fmtDay(r.date) }))} />}{topics.length > 1 && <Select label="Subject" value={topic} onChange={(v) => setTopic(v || "")} allowEmpty="All" options={topics.map((t) => ({ value: t, label: t }))} />}</PageHead>
    {!SERVER_ON ? <Empty>The commentary needs the TA server.</Empty> : err ? <Empty>{err}</Empty> : !rows ? <Loading what="the notes" /> : !cur ? <Empty>No note has been written yet. The first one comes after the next data update.</Empty>
      : <div className="card stack ai-read" style={{ gap: 12 }}><div className="small muted">Session of {fmtDay(cur.date)}. Written by AI on {fmtDay(cur.at)}.</div><NoteView d={{ ...cur, notes: cur.notes.filter((n) => !topic || n.topic === topic) }} /><div className="small muted">Facts from stored figures, exchange filings and public headlines. A reason is given only when a source gives one. Not advice.</div><AiReport where={`Market commentary ${m} ${cur.date}`} answer={cur.headline} /></div>}
  </div>;
}
