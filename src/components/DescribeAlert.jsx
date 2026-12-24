// "Tell me when an Indian stock with low debt crosses its 200-day average": plain words turned into an alert the person checks before it is switched on.
import { useState } from "react";
import { useData } from "../data/store.jsx";
import { api, SERVER_ON } from "../lib/server.js";
import { runScreen, FIELD } from "../../engine/fields.js";
import { uid } from "../lib/storage.js";
const TRY = ["Indian stocks above the 200-day average with RSI below 35", "US stocks with sales growth above 20% and low debt", "Indian stocks at a new 52-week high with high volume"];
const words = (c) => `${FIELD[c.field]?.label || c.field} ${c.op}${c.value != null ? ` ${c.value}` : ""}${c.value2 != null ? ` and ${c.value2}` : ""}`;
export function DescribeAlert({ onAdd }) {
  const d = useData(), [text, setText] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState(null), [r, setR] = useState(null), [done, setDone] = useState(false);
  const go = async (t = text) => { if (t.trim().length < 5) return; setText(t); setBusy(true); setErr(null); setR(null); setDone(false); try { const x = await api("POST", "/api/describe-screen", { text: t }); const m = runScreen(d.rows, { conditions: x.conditions, scope: x.scope }); setR({ ...x, now: (Array.isArray(m) ? m : m?.rows || []).length }); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  if (!SERVER_ON) return null;
  return <div className="card stack describe-alert" style={{ gap: 8 }}><h3>Describe It In Words</h3><div className="small muted">Write what should happen. It is turned into conditions you can read, and nothing is switched on until you press Add this alert.</div>
    <form className="row wrap" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); go(); }}><input value={text} onChange={(e) => setText(e.target.value)} placeholder="Tell me when…" aria-label="Describe the alert" style={{ flex: "1 1 260px" }} /><button className="btn primary" disabled={busy || text.trim().length < 5}>{busy ? "Reading…" : "Turn into an alert"}</button></form>
    {!r && !busy && <div className="row wrap" style={{ gap: 6 }}>{TRY.map((t) => <button key={t} className="btn sm ghost" onClick={() => go(t)}>{t}</button>)}</div>}
    {err && <div className="note warn small">{err}</div>}
    {r && <><ul style={{ margin: 0, paddingLeft: 18 }}>{r.conditions.map((c, i) => <li key={i}>{words(c)}</li>)}{r.scope?.country && <li>Only {r.scope.country}</li>}{r.scope?.sector && <li>Only {r.scope.sector}</li>}</ul>
      {r.leftOut?.length > 0 && <div className="note warn small">Not covered, because no stored figure says it: {r.leftOut.join("; ")}.</div>}
      <div className="small">{r.now} {r.now === 1 ? "stock matches" : "stocks match"} today. You hear about a stock on the day it starts to match.</div>
      {done ? <div className="small pos">Added. It is in the list below.</div> : <div className="row" style={{ gap: 8 }}><button className="btn primary sm" onClick={() => { onAdd({ id: uid(), name: text.slice(0, 80), template: "custom", conditions: r.conditions, universe: r.scope || {}, enabled: true }); setDone(true); }}>Add this alert</button><button className="btn sm ghost" onClick={() => setR(null)}>Start again</button></div>}</>}
  </div>;
}
