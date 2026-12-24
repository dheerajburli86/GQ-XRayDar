// AI setup scoring with full explanation: component scores, the weights in
// force, the thresholds and evidence behind each component, and conflicts.
import { useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { PageHead, ScoreBar, Loading, Badge, Seg } from "../components/ui.jsx";
import { SixPillars, MomentumRead, MomentumBadge } from "../components/ScoreReads.jsx";
import { scoreSentence } from "../../engine/pillars.js";
import { DataTable } from "../components/DataTable.jsx";
import { ScopeFilter, applyScope, idColumns, fieldColumn } from "../components/pickers.jsx";
import { SCORE_COMPONENTS, splitScores, TECH_PARTS, COMBINED_MIX } from "../../engine/scoring.js";
import { METHODOLOGY } from "../../engine/methodology.js";

export default function Scores({ route }) {
  const d = useData();
  const [scope, setScope] = useState({ assetClass: "Stock" }); // stocks by default; ETFs and indices one click away
  const [sel, setSel] = useState(route.query.id || null);
  const w = d.settings.scoreWeights;
  const [rankBy, setRankBy] = useState("scoreCombined");
  const rows = useMemo(() => applyScope(d.rows, scope).filter((r) => r.flat.score != null), [d.rows, scope]);
  const { data: snap, loading } = useAsync(() => (sel ? d.api.snapshot(sel) : null), [sel]);
  const setW = (k, v) => d.setSetting("scoreWeights", { ...w, [k]: v });
  return (
    <div className="stack">
      <PageHead title="AI setup scores" sub="Three scores per stock, 0-100: Technical (price trend, relative strength, sector participation, timeframe agreement), Fundamental (growth, margins, ROE and their direction) and Combined (60% technical + 40% fundamental). Components without data are excluded and their weight re-spread, never scored as zero.">
        <Seg value={rankBy} options={[{ value: "scoreCombined", label: "Rank by Combined" }, { value: "scoreTech", label: "Technical" }, { value: "scoreFund", label: "Fundamental" }, { value: "momentum", label: "Momentum" }, { value: "score", label: "Custom weights" }]} onChange={setRankBy} />
        <button className="btn sm" onClick={() => d.setSetting("scoreWeights", METHODOLOGY.scoring.weights)}>Reset weights</button>
      </PageHead>
      <div className="card row">
        <b className="small">Custom weights (the "Custom" score only)</b>
        {SCORE_COMPONENTS.map((k) => (
          <label key={k} className="lbl-ctl">{k} <input type="range" min="0" max="0.5" step="0.05" value={w[k] ?? 0} onChange={(e) => setW(k, +e.target.value)} /> <span className="mono">{(w[k] ?? 0).toFixed(2)}</span></label>))}
      </div>
      <ScopeFilter scope={scope} onChange={setScope} />
      <div className="grid" style={{ gridTemplateColumns: "minmax(0,1fr) 320px" }}>
        <DataTable key={rankBy} exportName="scores" rows={rows} initialSort={{ key: rankBy, dir: "desc" }} onRowClick={(r) => setSel(r.id)} selectedId={sel}
          columns={[...idColumns(["country", "sector"]),
            { key: "scoreCombined", label: "Combined", num: true, value: (r) => r.flat.scoreCombined, render: (r) => <span title={r.flat.scoreBasis || ""}><ScoreBar v={r.flat.scoreCombined} />{r.flat.scoreBasis === "technical only" ? <span className="small muted"> tech only</span> : null}</span> },
            { key: "scoreTech", label: "Technical", num: true, value: (r) => r.flat.scoreTech, render: (r) => <ScoreBar v={r.flat.scoreTech} /> },
            { key: "scoreFund", label: "Fundamental", num: true, value: (r) => r.flat.scoreFund, render: (r) => (r.flat.scoreFund == null ? <span className="muted small">no data</span> : <ScoreBar v={r.flat.scoreFund} />) },
            { key: "momentum", label: "Momentum", num: true, value: (r) => r.flat.momentum ?? fieldColumn("momentum").value(r), render: (r) => <MomentumBadge flat={r.flat} /> },
            { key: "score", label: "Custom", num: true, value: (r) => r.flat.score, render: (r) => <span className="mono">{r.flat.score ?? "—"}</span> },
            ...["technical", "relative", "participation", "timeframe"].map((k) => fieldColumn(`score_${k}`, { label: k.slice(0, 5) }))]} />
        <div className="card">
          {!sel ? <div className="small muted">Select a stock to see why it scores what it does.</div> : loading ? <Loading /> : snap?.score ? <div className="stack"><Explain snap={snap} sec={d.secById.get(sel)} weights={w} /><MomentumRead flat={d.rowById.get(sel)?.flat} />{d.secById.get(sel)?.assetClass === "Stock" && <SixPillars sec={d.secById.get(sel)} />}</div> : <div className="small muted">No score.</div>}
        </div>
      </div>
    </div>
  );
}

/** fundamentalOnly: the Fundamental Analysis view shows the fundamental score and its evidence only (owner, 17 Dec 2026: no Technical / Relative / Participation there). */
export function Explain({ snap, sec, weights, fundamentalOnly = false }) {
  const sc = snap.score;
  const comps = sc.components;
  const avail = SCORE_COMPONENTS.filter((k) => comps[k]?.score != null);
  const ws = avail.reduce((a, k) => a + (weights[k] || 0), 0);
  const total = ws ? Math.round(avail.reduce((a, k) => a + (weights[k] || 0) * comps[k].score, 0) / ws) : null;
  return (
    <div className="stack" style={{ gap: 8 }}>
      <b>{sec?.symbol} · {sec?.name}</b>
      {(() => { const sp = splitScores(sc); return (
        fundamentalOnly ? <div className="card tight"><div className="small muted">Fundamental score</div>{sp.fundamental == null ? <span className="small muted">no data</span> : <><ScoreBar v={sp.fundamental} /><div className="small">{scoreSentence("fundamental", sp.fundamental)}</div></>}</div> :
        <div className="stack" style={{ gap: 6 }}>
          <div className="card tight"><div className="small muted">Technical</div><ScoreBar v={sp.technical} /><div className="small">{scoreSentence("technical", sp.technical, Object.keys(TECH_PARTS).map((k) => ({ label: k, score: comps[k]?.score })))}</div></div>
          <div className="card tight"><div className="small muted">Fundamental</div>{sp.fundamental == null ? <span className="small muted">no data</span> : <><ScoreBar v={sp.fundamental} /><div className="small">{scoreSentence("fundamental", sp.fundamental)}</div></>}</div>
          <div className="card tight"><div className="small muted">Combined</div><ScoreBar v={sp.combined} /><div className="small">{scoreSentence("combined", sp.combined, [{ label: "technical", score: sp.technical }, { label: "fundamental", score: sp.fundamental }])}</div><div className="small muted">{sp.combinedBasis}</div></div>
        </div>); })()}
      {fundamentalOnly ? <div className="small muted">As of {sc.asOf}. Fundamental score = growth, margins, ROE and their direction.</div> : <div className="small muted">As of {sc.asOf}. Technical = {Object.entries(TECH_PARTS).map(([k, v]) => `${k} ${Math.round(v * 100)}`).join(" / ")} (re-spread over the parts with data). Combined = {Math.round(COMBINED_MIX.technical * 100)}% technical + {Math.round(COMBINED_MIX.fundamental * 100)}% fundamental. Custom score under your weights: <b>{total ?? "—"}</b>.</div>}
      {SCORE_COMPONENTS.filter((k) => !fundamentalOnly || !["technical", "relative", "participation", "timeframe"].includes(k)).map((k) => {
        const c = comps[k];
        return (
          <div key={k} style={{ borderTop: "1px solid var(--line)", paddingTop: 6 }}>
            <div className="row between"><b className="small" style={{ textTransform: "capitalize" }}>{k}</b>
              <span className="small">{c.score != null ? <>score <b>{c.score}</b> · weight {ws ? ((weights[k] || 0) / ws).toFixed(2) : "—"}</> : <Badge>no data — excluded</Badge>}</span></div>
            {c.evidence?.map((e, i) => <div key={i} className={`small ${e.ok === true ? "ev-ok" : e.ok === false ? "ev-no" : "ev-na"}`}>{e.ok === true ? "✓" : e.ok === false ? "✗" : "•"} {e.text}</div>)}
            {c.thresholds && <div className="small muted">Rules: {c.thresholds}</div>}
          </div>);
      })}
      {sc.conflicts?.length > 0 && <div className="note warn"><b>Conflicting signals</b>{sc.conflicts.map((x, i) => <div key={i} className="small">• {x}</div>)}</div>}
    </div>
  );
}
