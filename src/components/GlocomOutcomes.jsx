// "Expected outcomes" of the GLOCOM / LOCOM portfolios (spec 18.11): runs the three portfolios at both rebalance
// frequencies plus a category-weight sweep on the universe being viewed, and answers questions (a) to (f) from the
// figures. Maths: engine/glocomOutcomes.js. (g), the research tool itself, is the page this sits on.
import { useRef, useState } from "react";
import { runOutcomeStudy, answers, sweepRows } from "../../engine/glocomOutcomes.js";
import { exportCsv } from "../lib/exporters.js";
import { Ic } from "./Ic.jsx";

const cache = new Map();

export default function GlocomOutcomes({ uk, ukLabel, members, bench, cost, rf }) {
  const key = `${uk}|${cost}|${rf}|${members.map((m) => m.key).join(",")}`;
  const [study, setStudy] = useState(() => cache.get(key) || null);
  const [shownKey, setShownKey] = useState(cache.has(key) ? key : null);
  const [prog, setProg] = useState(null);
  const stop = useRef(false);
  const fresh = study && shownKey === key;

  const run = async () => {
    stop.current = false; setProg({ d: 0, t: 1 });
    try {
      const s = await runOutcomeStudy(members, bench, { costBps: cost, rf, step: 10, progress: (d, t) => setProg({ d, t }), shouldStop: () => stop.current });
      if (!s.stopped) { cache.set(key, s); setStudy(s); setShownKey(key); }
    } finally { setProg(null); }
  };
  const A = fresh ? answers(study) : [];

  return (
    <div className="card">
      <div className="row between" style={{ flexWrap: "wrap", gap: 8 }}>
        <div className="h3">Expected outcomes (18.11): what this back-test says</div>
        <div className="row" style={{ gap: 8 }}>
          {prog ? <><span className="small muted">Running {prog.d} of {prog.t}…</span><button className="btn" onClick={() => { stop.current = true; }}>Stop</button></>
            : <button className="btn" onClick={run}>{fresh ? "↻ Run again" : "▶ Run the outcome study"}</button>}
          {fresh && !study.empty && <button className="btn" onClick={() => exportCsv(`glocom-outcome-sweep-${uk}`, [
            { label: "Portfolio", value: (r) => r.portfolio }, { label: "Rebalance", value: (r) => r.rebalance }, { label: "Category weights", value: (r) => r.weights },
            { label: "CAGR", value: (r) => r.cagr }, { label: "Sharpe", value: (r) => r.sharpe }, { label: "Max drawdown", value: (r) => r.maxDrawdown }, { label: "Volatility", value: (r) => r.volatility },
            { label: "CAGR minus benchmark", value: (r) => r.cagrMinusBenchmark }, { label: "Total return", value: (r) => r.totalReturn }, { label: "Turnover / yr", value: (r) => r.turnover },
            { label: "Sharpe 1st half", value: (r) => r.sharpeFirstHalf }, { label: "Sharpe 2nd half", value: (r) => r.sharpeSecondHalf },
          ], sweepRows(study))}><Ic n="down" /> CSV (every weight combination)</button>}
        </div>
      </div>
      <p className="legend-note">Runs all three portfolios, weekly and monthly, on <b>{ukLabel}</b>, then tries every split of the category weights in steps of 10% (each category at least 10%). One window for every run, {cost} bp cost per unit traded. {prog ? "" : "Takes a few seconds."}</p>
      {fresh && study.empty && <p className="muted">Not enough history to rate this universe in all three portfolios.</p>}
      {fresh && !study.empty && <>
        <p className="small muted">Window {study.start} to {study.end} · {study.members} indices · price returns, point-in-time ratings{study.skipped.length ? ` · no index ever qualified for: ${study.skipped.join(", ")}` : ""}. These describe the past window only; the best weights are picked on the data they are measured on.</p>
        {A.map((a) => (
          <div key={a.id} style={{ borderTop: "1px solid var(--line, #e5e7eb)", paddingTop: 8, marginTop: 8 }}>
            <div><b>({a.id})</b> {a.title}</div>
            <div style={{ margin: "4px 0", fontWeight: 600 }}>{a.headline}</div>
            {a.lines.map((l, i) => <div key={i} className="small">{l}</div>)}
            {a.table && a.table.rows.length > 0 && (
              <div className="tbl-wrap" style={{ marginTop: 6 }}><table className="tbl">
                <thead><tr>{a.table.head.map((h, i) => <th key={h} className={i > 1 ? "num" : ""}>{h}</th>)}</tr></thead>
                <tbody>{a.table.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={j > 1 ? "num" : ""}>{c}</td>)}</tr>)}</tbody>
              </table></div>
            )}
          </div>
        ))}
        <div style={{ borderTop: "1px solid var(--line, #e5e7eb)", paddingTop: 8, marginTop: 8 }}>
          <div><b>(g)</b> A flexible research and back-testing tool for category weights</div>
          <div className="small">This page is that tool: edit the category weights and individual index weights above, save and compare configurations, and every figure recalculates against the benchmark. The study above is the same engine run over the whole weight grid.</div>
        </div>
      </>}
    </div>
  );
}
