// Early-stage opportunity scanner: every stock placed on the path
// downtrend -> slowing decline -> consolidation -> MMA compression -> RSC turn
// -> breakout -> volume confirmation -> established uptrend, with the evidence.
// Reworked 2026-12-03 (owner): the stages are explained, the scores are split into technical / fundamental /
// combined, and an index drill-down tree (Global -> regions -> countries -> sectors / sizes) picks the market.
import { useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { PageHead, Badge, STAGE_BADGE, Loading, ScoreBar, Seg } from "../components/ui.jsx";
import { DataTable } from "../components/DataTable.jsx";
import { applyScope, idColumns, fieldColumn } from "../components/pickers.jsx";
import { STAGES } from "../../engine/signals.js";
import { parseIndexKey, parseScope, scopeName } from "../../engine/indexEngine.js";
import { splitScores } from "../../engine/scoring.js";
import { IndexTree, geoMaps } from "../components/IndexTree.jsx";

// What each stage means, in the words of the rule the engine applies (engine/signals.js classifyStage, weekly candles)
const STAGE_HELP = {
  0: "Weekly MMA in bearish alignment, or price below a falling weekly trend average.",
  1: "Still in a downtrend, but the 13-week rate of change and the RSI are both higher than 4 weeks ago: the fall is losing speed.",
  2: "The last 20 weeks trade inside a range no wider than 4 average true ranges: a base is forming.",
  3: "The short weekly moving averages have squeezed together (small spread): energy building inside the base.",
  4: "While the price is still basing, its weekly relative strength against its country index has turned up.",
  5: "The weekly or daily close has broken above the consolidation range.",
  6: "That breakout came in the last 5 sessions on volume at least 1.5x its 50-bar average.",
  7: "The weekly MMA has been in bullish alignment for 8 weeks or more: the move is established.",
};

/** Index scope key -> the stock filter it means. */
function scopeFilter(sk) {
  const p = parseScope(sk || "G");
  const f = {};
  if (p.scopeType === "R") f.region = p.scopeValue;
  if (p.scopeType === "M") f.classification = p.scopeValue;
  if (p.scopeType === "C") f.country = p.scopeValue;
  if (p.sector) f.sector = p.sector;
  if (p.cap) f.cap = p.cap;
  return f;
}

export default function EarlyStage() {
  const d = useData();
  const [scopeKey, setScopeKey] = useState("C:India");
  const [stage, setStage] = useState(null);
  const [sel, setSel] = useState(null);
  const [rankBy, setRankBy] = useState("scoreCombined");
  const geo = useMemo(() => geoMaps(d.secs), [d.secs]);
  const treeItems = useMemo(() => {
    const best = new Map();
    for (const x of d.indices) {
      if (x.family !== "CW") continue;
      const p0 = parseIndexKey(x.key);
      if (p0.tech) continue;
      const want = p0.scopeType === "C" ? "LCL" : "USD", prev = best.get(p0.scopeKey);
      if (!prev || (x.ccy === want && prev.ccy !== want)) best.set(p0.scopeKey, { ...x, scopeKey: p0.scopeKey, name: scopeName(p0.scopeKey) || x.name });
    }
    if (!best.has("G")) best.set("G", { key: "CW|USD|G", scopeKey: "G", name: "Global" });
    return [...best.values()];
  }, [d.indices]);
  const scope = useMemo(() => scopeFilter(scopeKey), [scopeKey]);
  // stocks only: ETFs and indices have their own screens (owner, 2026-12-03)
  const inScope = useMemo(() => applyScope(d.rows, scope).filter((r) => (r.sec.assetClass || "Stock") === "Stock"), [d.rows, scope]);
  const counts = useMemo(() => { const c = {}; for (const r of inScope) { const k = r.flat.stageId; c[k ?? "none"] = (c[k ?? "none"] || 0) + 1; } return c; }, [inScope]);
  const rows = useMemo(() => (stage == null ? inScope.filter((r) => r.flat.stageId != null) : inScope.filter((r) => r.flat.stageId === stage)), [inScope, stage]);
  const { data: snap, loading } = useAsync(() => (sel ? d.api.snapshot(sel) : null), [sel]);
  const total = inScope.length || 1;
  const sp = snap?.score ? splitScores(snap.score) : null;
  return (
    <div className="stack">
      <PageHead title="Early-stage opportunity scanner" sub="Weekly classification. Each stock sits at the most advanced stage whose conditions it meets; the evidence behind every classification is one click away.">
        <Seg value={rankBy} options={[{ value: "scoreCombined", label: "Rank by Combined score" }, { value: "scoreTech", label: "Technical" }, { value: "scoreFund", label: "Fundamental" }, { value: "stageId", label: "Stage" }]} onChange={setRankBy} />
      </PageHead>

      <details className="card small" style={{ lineHeight: 1.5 }}>
        <summary style={{ cursor: "pointer" }}><b>How the stages and the scores work</b></summary>
        <div style={{ marginTop: 6 }}>
          <div className="muted">A stock moves left to right as a base forms and breaks out. It is placed at the most advanced stage it meets this week:</div>
          <ol start={0} style={{ margin: "6px 0 6px 18px", padding: 0 }}>{STAGES.map((s) => <li key={s.id}><b>{s.label}</b>: {STAGE_HELP[s.id]}</li>)}</ol>
          <div className="muted"><b>Scores</b> (0-100): <b>Technical</b> = price trend (MMA alignment, 50 / 200-day averages, RSI 50-75, near the 52-week high, breakout, accumulation) 25%,
            relative strength (weekly RSC vs country / sector / global, RS rank) 25%, sector participation 10%, timeframe agreement (D / W / M MMA) 20%, re-spread over the parts with data.
            <b> Fundamental</b> = revenue and EPS growth, operating margin and ROE as percentiles, plus whether they are improving. <b>Combined</b> = 60% technical + 40% fundamental (technical alone when a stock has no fundamentals).
            Open AI setup scores for the evidence behind any stock's numbers.</div>
        </div>
      </details>

      <div className="grid" style={{ gridTemplateColumns: "minmax(240px, 300px) minmax(0, 1fr)" }}>
        <div className="card tight">
          <div className="small muted" style={{ padding: "2px 6px" }}>Market: tap to drill down</div>
          <IndexTree items={treeItems} countryRegion={geo.region} countryClass={geo.cls} selectedScope={scopeKey} onSelect={(it) => { setScopeKey(it.scopeKey); setStage(null); }} maxHeight={760} />
        </div>
        <div className="stack">
          <div className="small"><b>{treeItems.find((x) => x.scopeKey === scopeKey)?.name || scopeKey}</b> · {inScope.length.toLocaleString()} stocks</div>
          <div className="grid" style={{ gridTemplateColumns: `repeat(${STAGES.length}, minmax(0,1fr))`, gap: 6 }}>
            {STAGES.map((s) => (
              <div key={s.id} className="card tight" title={STAGE_HELP[s.id]} style={{ cursor: "pointer", outline: stage === s.id ? "2px solid var(--gq)" : "none" }} onClick={() => setStage(stage === s.id ? null : s.id)}>
                <div className="small muted">{s.id}. {s.label}</div>
                <div style={{ fontSize: 20, fontWeight: 700 }}>{counts[s.id] || 0}</div>
                <div className="scorebar"><div style={{ width: `${((counts[s.id] || 0) / total) * 100}%` }} /></div>
              </div>))}
          </div>
          {stage != null && <div className="note small"><b>{STAGES[stage].label}</b>: {STAGE_HELP[stage]}</div>}
          <div className="grid" style={{ gridTemplateColumns: "minmax(0,1fr) 300px" }}>
            <DataTable key={rankBy} exportName="early_stage" rows={rows} initialSort={{ key: rankBy, dir: "desc" }} onRowClick={(r) => setSel(r.id)} selectedId={sel}
              columns={[...idColumns(["country", "sector", "cap"]), { key: "stageId", label: "Stage", num: true, value: (r) => r.flat.stageId, render: (r) => <Badge kind={STAGE_BADGE[r.flat.stageId]}>{r.flat.stage}</Badge> },
                { key: "scoreCombined", label: "Combined", num: true, value: (r) => r.flat.scoreCombined, render: (r) => <ScoreBar v={r.flat.scoreCombined} /> },
                { key: "scoreTech", label: "Technical", num: true, value: (r) => r.flat.scoreTech, render: (r) => <ScoreBar v={r.flat.scoreTech} /> },
                { key: "scoreFund", label: "Fundamental", num: true, value: (r) => r.flat.scoreFund, render: (r) => (r.flat.scoreFund == null ? <span className="muted small">no data</span> : <ScoreBar v={r.flat.scoreFund} />) },
                fieldColumn("shortSpreadW"), fieldColumn("rscRising_country_W", { label: "RSC rising (W)" }), fieldColumn("volRatio"), fieldColumn("ret3M"), fieldColumn("glocom", { label: "GLOCOM" })]} />
            <div className="card">
              <h3>Evidence</h3>
              {!sel ? <div className="small muted">Select a stock.</div> : loading ? <Loading /> : snap ? (
                <div className="stack" style={{ gap: 6 }}>
                  <b>{d.secById.get(sel)?.symbol} — {snap.snap.stage.label}</b>
                  {sp && <div className="grid g3" style={{ gap: 4 }}>
                    <div><div className="small muted">Technical</div><ScoreBar v={sp.technical} /></div>
                    <div><div className="small muted">Fundamental</div>{sp.fundamental == null ? <span className="small muted">no data</span> : <ScoreBar v={sp.fundamental} />}</div>
                    <div><div className="small muted">Combined</div><ScoreBar v={sp.combined} /></div>
                  </div>}
                  {snap.snap.stage.evidence.map((e, i) => <div key={i} className="small">✓ {e}</div>)}
                  <h3 style={{ marginTop: 8 }}>All stage conditions</h3>
                  {Object.entries(snap.snap.stage.flags || {}).map(([k, v]) => <div key={k} className="row between small"><span>{k}</span><span className={v ? "ev-ok" : "ev-na"}>{v ? "yes" : "no"}</span></div>)}
                  <div className="row"><a className="small" href={`#/screens/RSIMMA/${sel}`}>Open RSIMMA →</a><a className="small" href={`#/scores?id=${sel}`}>Score evidence →</a></div>
                </div>) : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
