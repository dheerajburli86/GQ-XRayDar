// Bonus issues and splits of holdings (India: NSE's calendar, US: FMP) that the portfolio has not booked yet, each added with one click.
import { useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { uid } from "../lib/storage.js";
import { localToday } from "../lib/today.js";
import { actionInfo } from "../../engine/corpActions.js";
import { missingSplits } from "../../engine/missingSplits.js";
import { api, SERVER_ON } from "../lib/server.js";
export function MissingSplits({ pf, put, labelOf }) {
  const d = useData(), [skip, setSkip] = useState([]);
  const refs = useMemo(() => [...new Set((pf.txs || []).map((t) => t.ref))].filter((r) => r?.startsWith("s:") && ["India", "United States"].includes(d.secById.get(r.slice(2))?.country)), [pf.txs, d.secById]), from = (pf.txs || []).map((t) => t.date).sort()[0];
  const { data } = useAsync(async () => { if (!refs.length || !d.api.exchangeEvents) return null; const m = new Map(), us = refs.map((k) => [k, d.secById.get(k.slice(2))]).filter(([, s]) => s.country === "United States");
    if (us.length && SERVER_ON) { const got = await api("POST", "/api/fmp/splits", { symbols: us.map(([, s]) => s.symbol) }).catch(() => ({})); for (const [k, s] of us) if (got[s.symbol]) m.set(k, got[s.symbol].map((x) => ({ d: x.date, ratio: x.ratio, note: x.ratio > 1 ? `${+x.ratio.toFixed(3)}-for-1 split` : `1-for-${+(1 / x.ratio).toFixed(3)} consolidation` }))); }
    const want = new Set(refs.map((r) => r.slice(2))); for (const e of await d.api.exchangeEvents({ kind: "action", from, to: localToday(), cats: ["Bonus", "Split", "Consolidation"] })) if (want.has(e.instrument_id)) { const i = actionInfo(e.cat, e.text), k = `s:${e.instrument_id}`; if (i.ratio > 0) m.set(k, [...(m.get(k) || []), { d: e.d, ratio: i.ratio, note: i.note, text: e.text }]); } return m; }, [refs.join(","), from]);
  const todo = useMemo(() => (data ? missingSplits(pf.txs, data, localToday()).filter((x) => !skip.includes(x.ref + x.date)) : []), [data, pf.txs, skip]);
  if (!todo.length) return null;
  const add = (list) => put({ txs: [...(pf.txs || []), ...list.map((x) => ({ id: uid(), type: "split", ref: x.ref, date: x.date, ratio: x.ratio, note: `${x.note} (${d.secById.get(x.ref.slice(2))?.country === "India" ? "NSE" : "FMP"})` }))] });
  return <div className="note stack" style={{ gap: 6 }}><div className="row wrap" style={{ gap: 8 }}><b>{todo.length} bonus or split not booked yet</b>{todo.length > 1 && <button className="btn sm primary" onClick={() => add(todo)}>Add all {todo.length}</button>}</div>
    {todo.map((x) => <div key={x.ref + x.date} className="row wrap" style={{ gap: 8 }}><span>{x.date} · <b>{labelOf(x.ref)}</b>: {x.note}. {x.before.toLocaleString("en-IN")} shares become <b>{x.after.toLocaleString("en-IN")}</b>.</span><button className="btn sm primary" onClick={() => add([x])}>Add</button><button className="btn sm ghost" onClick={() => setSkip([...skip, x.ref + x.date])}>Not now</button></div>)}
    <div className="small muted">From NSE&apos;s corporate actions (India) and FMP&apos;s split list (US). If your quantities already include it (some broker files adjust old trades), do not add it.</div></div>;
}
