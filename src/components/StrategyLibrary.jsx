// Eight well-known trading rules replayed on stored prices, side by side.
import { useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { usePersistent } from "../lib/storage.js";
import { Select, Seg, Badge } from "./ui.jsx";
import { DataTable } from "./DataTable.jsx";
import { rowRankCmp } from "../../engine/turnover.js";
import { STRATEGIES, strategyTable } from "../../engine/strategies.js";
const pc = (v, k = 1) => (v == null ? "—" : `${v >= 0 ? "" : "−"}${Math.abs(v * 100).toFixed(k)}%`);
export function StrategyLibrary() {
  const d = useData(), [wls] = usePersistent("watchlists", {}), [market, setMarket] = useState("India"), [n, setN] = useState(50), [wl, setWl] = useState(null), [cost, setCost] = useState("0.1"), [busy, setBusy] = useState(null), [res, setRes] = useState(null);
  const ids = useMemo(() => (wl && wls[wl] ? wls[wl].ids.slice(0, 200) : d.rows.filter((r) => (r.sec.assetClass || "Stock") === "Stock" && r.sec.country === market).sort(rowRankCmp).slice(0, n).map((r) => r.id)), [d.rows, wls, wl, market, n]);
  const run = async () => {
    const bars = new Map(), queue = [...ids]; let k = 0; setRes(null);
    await Promise.all(Array.from({ length: 6 }, async () => { while (queue.length) { const id = queue.shift(); try { const b = await d.api.bars(id); if (b) bars.set(id, b); } catch { /* one missing stock does not stop the run */ } setBusy(`Loading prices ${++k} of ${ids.length}`); } }));
    setBusy("Replaying the rules…"); await new Promise((r) => setTimeout(r, 30));
    setRes({ rows: strategyTable(bars, { cost: Math.max(0, +cost || 0) / 100 }), n: bars.size }); setBusy(null);
  };
  const by = new Map(STRATEGIES.map((s) => [s.id, s]));
  return <div className="stack">
    <div className="card stack"><h3>Strategy Library</h3><div className="small">Eight well-known rules with a fixed way in and a fixed way out. Each is replayed on the stored prices of the chosen stocks: the signal is read at a close and acted on at the next close, one position at a time.</div>
      <div className="row wrap" style={{ gap: 8 }}><Seg value={market} options={[{ value: "India", label: "India" }, { value: "United States", label: "US" }]} onChange={(m) => { setMarket(m); setWl(null); }} /><Seg value={n} options={[25, 50, 100].map((v) => ({ value: v, label: `Largest ${v}` }))} onChange={setN} /><Select label="or a watchlist" value={wl} options={Object.entries(wls || {}).map(([k, v]) => ({ value: k, label: v.name }))} onChange={setWl} allowEmpty="—" /><label className="lbl-ctl">Cost per trade side (%)<input type="number" step="0.05" min="0" value={cost} onChange={(e) => setCost(e.target.value)} style={{ width: 70 }} /></label>
        <button className="btn primary" disabled={!!busy || !ids.length} onClick={run}>{busy ? "Working…" : `Run on ${ids.length} stocks`}</button></div>{busy && <div className="small muted">{busy}</div>}</div>
    {res && <DataTable title={`Results On ${res.n} Stocks`} tableId="strategies" exportName="strategies" rows={res.rows} rowKey={(r) => r.id} initialSort={{ key: "avg", dir: "desc" }}
      columns={[{ key: "name", label: "Rule", value: (r) => r.name }, { key: "kind", label: "Kind", value: (r) => r.kind }, { key: "trades", label: "Trades", num: true, value: (r) => r.trades }, { key: "win", label: "Ended Higher", num: true, value: (r) => r.win, render: (r) => pc(r.win, 0) }, { key: "we", label: "Earlier Half", num: true, value: (r) => r.winEarly, render: (r) => pc(r.winEarly, 0) }, { key: "wl", label: "Later Half", num: true, value: (r) => r.winLate, render: (r) => pc(r.winLate, 0) }, { key: "avg", label: "Average Trade", num: true, value: (r) => r.avg, render: (r) => pc(r.avg) }, { key: "mid", label: "Middle Trade", num: true, value: (r) => r.middle, render: (r) => pc(r.middle) }, { key: "aw", label: "Average Gain", num: true, value: (r) => r.avgWin, render: (r) => pc(r.avgWin) }, { key: "al", label: "Average Loss", num: true, value: (r) => r.avgLoss, render: (r) => pc(r.avgLoss) }, { key: "worst", label: "Worst Trade", num: true, value: (r) => r.worst, render: (r) => pc(r.worst) }]} />}
    {res && <div className="small muted">A record of the past, not a suggestion. Today&apos;s largest stocks have done well by definition, so every rule looks better here than it would have at the time. Compare the earlier and later halves: a rule that worked in only one is weak evidence.</div>}
    <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", gap: 10 }}>{STRATEGIES.map((s) => <div key={s.id} className="card stack" style={{ margin: 0, gap: 4 }}><div className="row between"><b>{by.get(s.id).name}</b><Badge>{s.kind}</Badge></div><div className="small"><b>In:</b> {s.enter}.</div><div className="small"><b>Out:</b> {s.exit}.</div><div className="small muted">{s.why}</div></div>)}</div>
  </div>;
}
