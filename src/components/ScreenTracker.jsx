// Forward tracking (tracker item, Dec 2026): freeze today's result of a screen and watch what those stocks do from here. Maths: engine/screenTrack.js.
import { useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { usePersistent, uid } from "../lib/storage.js";
import { stockBenchmark, loadInstrument } from "../lib/series.js";
import { Pct, StockLink } from "./ui.jsx";
import { DataTable } from "./DataTable.jsx";
import { trackScreen } from "../../engine/screenTrack.js";
import { rowRankCmp } from "../../engine/turnover.js";

const MAX = 200;
export function ScreenTracker({ name, rows, asOf, ready }) {
  const [list0, setList] = usePersistent("screens.tracked", []);
  const list = Array.isArray(list0) ? list0 : [];
  const [open, setOpen] = useState(null);
  const start = () => setList([{ id: uid(), name: name || `Screen of ${asOf}`, start: asOf, matched: rows.length, ids: [...rows].sort(rowRankCmp).slice(0, MAX).map((r) => r.id) }, ...list].slice(0, 40));
  return (
    <div className="card stack" style={{ gap: 8 }}>
      <div className="row wrap" style={{ gap: 10, alignItems: "center" }}>
        <b>Track This Screen From Today</b>
        <button className="btn sm" disabled={!ready || !rows.length || !asOf} onClick={start}>Start tracking {rows.length ? Math.min(rows.length, MAX) : ""} {rows.length === 1 ? "stock" : "stocks"}</button>
        <span className="small muted">Keeps today's list as it is and shows how those stocks do from here{rows.length > MAX ? ` (the ${MAX} largest)` : ""}.</span>
      </div>
      {list.map((t) => (
        <div key={t.id} className="stack" style={{ gap: 6 }}>
          <div className="row wrap small" style={{ gap: 8 }}><button className="btn sm" onClick={() => setOpen(open === t.id ? null : t.id)}>{open === t.id ? "Hide" : "Show result"}</button><b>{t.name}</b><span className="muted">{t.ids.length} stocks since {t.start}</span><button className="btn sm ghost" title="Stop tracking" onClick={() => window.confirm(`Stop tracking "${t.name}"?`) && setList(list.filter((x) => x.id !== t.id))}>✕</button></div>
          {open === t.id && <Result t={t} />}
        </div>))}
    </div>
  );
}

function Result({ t }) {
  const d = useData();
  const { data, loading } = useAsync(async () => {
    const bench = new Map(), bars = d.api.closesSince ? await d.api.closesSince(t.ids, t.start) : new Map();
    const refOf = (id) => stockBenchmark(d.secById.get(id), d.secs), key = (b) => b.id || b.key;
    for (const b of new Map(t.ids.map((id) => { const r = refOf(id); return [key(r), r]; })).values()) { try { bench.set(key(b), await loadInstrument(d.api, b, d)); } catch { /* shown without a comparison */ } }
    return trackScreen(t, (id) => bars.get(id), (id) => bench.get(key(refOf(id))));
  }, [t.id]);
  if (loading || !data) return <div className="small muted">Loading prices…</div>;
  return (
    <>
      <div className="small">Average <Pct v={data.average} d={2} /> · middle stock <Pct v={data.median} d={2} /> · {data.up == null ? "—" : `${data.up.toFixed(0)}%`} are up · their markets <Pct v={data.bench} d={2} /> · prices to {data.asOf || "—"}{data.asOf === t.start ? ". Tracking began on the latest close, so results appear after the next session." : ""}</div>
      <DataTable exportName="tracked_screen" tableId="tracked-screen" rows={data.rows} rowKey={(r) => r.id} pageSize={50} initialSort={{ key: "ret", dir: "desc" }} columns={[
        { key: "sym", label: "Stock", value: (r) => d.secById.get(r.id)?.symbol || "", render: (r) => { const s = d.secById.get(r.id); return s ? <StockLink sec={s} /> : "—"; } },
        { key: "from", label: "Price at start", num: true, value: (r) => r.from, render: (r) => r.from?.toFixed(2) ?? "—" }, { key: "to", label: "Latest close", num: true, value: (r) => r.to, render: (r) => r.to?.toFixed(2) ?? "—" },
        { key: "ret", label: "Return since", num: true, value: (r) => r.ret, render: (r) => <Pct v={r.ret} d={2} /> }, { key: "bench", label: "Its market", num: true, value: (r) => r.bench, render: (r) => <Pct v={r.bench} d={2} /> },
        { key: "diff", label: "Difference (points)", num: true, value: (r) => r.diff, render: (r) => <Pct v={r.diff} d={2} /> }, { key: "worst", label: "Lowest point since", num: true, value: (r) => r.worst, render: (r) => <Pct v={r.worst} d={2} /> }]} />
    </>
  );
}
