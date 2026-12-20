// Forward-return proof for the screener (owner's list, 20 Dec 2026): every past date this exact filter turned true on a
// stock's stored prices, and what the price did next. Maths: engine/forwardProof.js. Only price / volume conditions can be
// replayed (the rest have no stored history) and the page says which were left out. Not a forecast.
import { useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { Seg, Pct, StockLink } from "./ui.jsx";
import { runForwardProof, PROOF_HORIZONS } from "../../engine/forwardProof.js";
import { rowRankCmp } from "../../engine/turnover.js";
import { FIELD } from "../../engine/fields.js";

const MAX = 60;
const nap = () => new Promise((r) => setTimeout(r, 0));
async function loadBars(d, ids) {
  const out = new Map(); let next = 0;
  const worker = async () => { while (next < ids.length) { const id = ids[next++]; try { const b = await d.api.bars(id); if (b?.close?.length) out.set(id, b); } catch { /* one stock failing never stops the proof */ } } };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return out;
}
const f1 = (v) => (v == null ? "—" : `${v > 0 ? "+" : ""}${v.toFixed(1)}%`);

export function ForwardProof({ conds, match, matched, scoped }) {
  const d = useData();
  const [on, setOn] = useState(false);
  const [basis, setBasis] = useState("today");
  const pool = basis === "today" ? matched : scoped;
  const ids = [...pool].sort(rowRankCmp).slice(0, MAX).map((r) => r.id);
  const key = JSON.stringify([conds, match, basis, ids]);
  const { data, loading } = useAsync(async () => {
    if (!on || !conds.length || !ids.length) return null;
    const bars = await loadBars(d, ids);
    await nap();
    return runForwardProof(bars, { conditions: conds, match });
  }, [on, key]);
  const rowOf = (id) => d.secById?.get(id);
  return (
    <div className="card stack" style={{ gap: 8 }}>
      <div className="row wrap" style={{ gap: 10, alignItems: "center" }}>
        <b>How did this filter do in the past?</b>
        <button className="btn sm" onClick={() => setOn(!on)}>{on ? "Hide" : "Show forward-return proof"}</button>
        {on && <Seg value={basis} onChange={setBasis} options={[{ value: "today", label: "Stocks matching today" }, { value: "scope", label: `Whole scope (largest ${MAX})` }]} />}
      </div>
      {!on && <div className="small muted">Replays this exact filter on each stock's stored prices: every date it turned true, then the return after 1 week, 1 month, 3 months and 1 year, the win rate and the worst drop.</div>}
      {on && loading && <div className="muted small">Replaying on stored prices…</div>}
      {on && !loading && data?.error && <div className="note">{data.error}</div>}
      {on && data && !data.error && (
        <>
          <div className="small">Replayed: {data.replayed.map((c) => FIELD[c.field]?.label || c.field).join(match === "any" ? "  OR  " : "  AND  ")} · {data.stocks.length} stocks · {data.trades.length} occurrences</div>
          {data.skipped.length > 0 && <div className="note small">Left out, because they have no stored history: {data.skipped.map((s) => `${FIELD[s.c.field]?.label || s.c.kind || s.c.field}`).join(", ")}. {data.skipped[0].why}</div>}
          <div style={{ overflowX: "auto" }}>
            <table className="tbl"><thead><tr><th>After the signal</th><th className="num">Cases</th><th className="num">Win rate</th><th className="num">Median</th><th className="num">Average</th><th className="num">Middle half of cases</th><th className="num">Worst case</th><th className="num">Worst drop on the way</th></tr></thead>
              <tbody>{PROOF_HORIZONS.map(([k]) => { const s = data.pooled[k]; const name = { "1W": "1 week", "1M": "1 month", "3M": "3 months", "1Y": "1 year" }[k]; return s ? (
                <tr key={k}><td>{name}</td><td className="num">{s.n}</td><td className="num">{s.winRate}%</td><td className="num"><Pct v={s.median} /></td><td className="num"><Pct v={s.mean} /></td><td className="num">{f1(s.p25)} to {f1(s.p75)}</td><td className="num"><Pct v={s.worst} /></td><td className="num"><Pct v={s.worstDrop} /></td></tr>
              ) : <tr key={k}><td>{name}</td><td colSpan={7} className="muted">No occurrence is old enough yet</td></tr>; })}</tbody></table>
          </div>
          <details><summary className="small">By stock ({data.stocks.length})</summary>
            <div style={{ overflowX: "auto", maxHeight: 320, overflowY: "auto" }}><table className="tbl"><thead><tr><th>Stock</th><th className="num">Times it triggered</th><th className="num">Win rate 1M</th><th className="num">Median 1M</th><th className="num">Median 3M</th><th>True today</th></tr></thead><tbody>
              {data.stocks.filter((s) => s.occurrences).sort((a, b) => b.occurrences - a.occurrences).map((s) => { const r = rowOf(s.id); return (
                <tr key={s.id}><td>{r ? <StockLink sec={r} /> : s.id}</td><td className="num">{s.occurrences}</td><td className="num">{s.summary["1M"] ? `${s.summary["1M"].winRate}%` : "—"}</td><td className="num"><Pct v={s.summary["1M"]?.median} /></td><td className="num"><Pct v={s.summary["3M"]?.median} /></td><td>{s.activeNow ? "Yes" : ""}</td></tr>); })}
            </tbody></table></div>
          </details>
          <details><summary className="small">Latest dates it triggered</summary>
            <div style={{ overflowX: "auto", maxHeight: 320, overflowY: "auto" }}><table className="tbl"><thead><tr><th>Date</th><th>Stock</th><th className="num">Entry (next close)</th><th className="num">1W</th><th className="num">1M</th><th className="num">3M</th><th className="num">1Y</th><th className="num">Worst drop in 1M</th></tr></thead><tbody>
              {data.trades.slice(0, 80).map((t, i) => { const r = rowOf(t.id); return (
                <tr key={i}><td>{t.date}</td><td>{r ? <StockLink sec={r} /> : t.id}</td><td className="num">{t.entry.toFixed(2)}</td>{["1W", "1M", "3M", "1Y"].map((k) => <td key={k} className="num">{t.ret[k] == null ? "" : <Pct v={t.ret[k]} />}</td>)}<td className="num">{t.drop["1M"] == null ? "" : <Pct v={t.drop["1M"]} />}</td></tr>); })}
            </tbody></table></div>
          </details>
          <div className="small muted">{data.note} "Stocks matching today" can flatter a filter (it picks stocks that did well lately); the whole-scope view does not.</div>
        </>
      )}
    </div>
  );
}
