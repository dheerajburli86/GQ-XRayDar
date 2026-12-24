// Six fundamental pillars and the momentum score, each with one plain sentence. Maths: engine/pillars.js. A reading of held numbers, not advice.
import { useMemo } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { loadStatements } from "../lib/fundLoad.js";
import { Badge, ScoreBar } from "./ui.jsx";
import { sixPillars, momentumScore, scoreSentence } from "../../engine/pillars.js";

const KIND = { Bullish: "g", Neutral: "a", Bearish: "r" };
export const MomentumBadge = ({ flat, score = true }) => { const m = flat ? momentumScore((k) => flat[k]) : null; return m?.score == null ? <span className="muted">—</span> : <Badge kind={KIND[m.band]} title={m.parts.map((p) => `${p.label} ${p.score}`).join(" · ")}>{score ? `${m.score} ` : ""}{m.band}</Badge>; };

export function MomentumRead({ flat }) {
  const m = momentumScore((k) => flat?.[k]);
  return (
    <div className="card" style={{ margin: 0 }}><div className="row between wrap"><h4 style={{ margin: 0 }}>Momentum Score</h4>{m.band && <Badge kind={KIND[m.band]}>{m.band}</Badge>}</div>
      {m.score == null ? <div className="small muted">Not enough price history.</div> : <><ScoreBar v={m.score} /><div className="small" style={{ margin: "4px 0" }}>{scoreSentence("momentum", m.score, m.parts)}</div>
        <div className="small muted">{m.parts.map((p) => `${p.label} ${p.score}`).join(" · ")}. Five equal parts; 65 and above is bullish, 35 and below is bearish.</div></>}
    </div>
  );
}

export function SixPillars({ sec, fs: given }) {
  const d = useData(), flat = d.rowById.get(sec.id)?.flat;
  const { data, loading } = useAsync(() => (given !== undefined ? given : loadStatements(d, sec).catch(() => null)), [sec.id, given]);
  const r = useMemo(() => (data ? sixPillars(data, { pe: flat?.pe }) : null), [data, flat]);
  return (
    <div className="card" style={{ margin: 0 }}>
      <div className="row between wrap"><h4 style={{ margin: 0 }}>Six Fundamental Pillars</h4>{r?.score != null && <b>{r.score} / 100</b>}</div>
      {loading ? <div className="small muted">Loading statements…</div> : !r ? <div className="small muted">No statements held for this company.</div> : <>
        <div className="small" style={{ margin: "4px 0 8px" }}>{r.sentence}</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,230px),1fr))", gap: 12 }}>
          {r.pillars.map((p) => <div key={p.key} title={p.what}><div className="row between small"><b>{p.label}</b></div>{p.score == null ? <div className="small muted">—</div> : <ScoreBar v={p.score} />}<div className="small muted">{p.sentence}</div></div>)}
        </div>
        <div className="small muted" style={{ marginTop: 8 }}>Year to {r.asOf}. Each pillar runs from 0 to 100 on a fixed scale and the total is their plain average. {sec.country === "India" ? "Standalone CMIE Prowess statements." : "Reported statements."}</div></>}
    </div>
  );
}
