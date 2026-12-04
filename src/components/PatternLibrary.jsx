// Pattern library tab (owner, 2026-12-03): built-in and own patterns replayed over the stored price history
// (heatmap price_history) of a market, sector, the largest N stocks or a watchlist. Maths: engine/patternLibrary.js.
import { sizeColumn } from "./pickers.jsx";
import { useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { usePersistent } from "../lib/storage.js";
import { Seg, Select, Pct, Badge, StockLink } from "./ui.jsx";
import { DataTable } from "./DataTable.jsx";
import { RULE_OPTIONS } from "./RuleCard.jsx";
import { RULES, DEFAULT_PARAMS } from "../../engine/rules.js";
import { builtInLibrary, runPatternLibrary, describePattern, patternError, LIBRARY_HORIZONS } from "../../engine/patternLibrary.js";
import { rowRankCmp } from "../../engine/turnover.js";

/** Run in a Web Worker so the page stays responsive; falls back to the main thread where workers are unavailable. */
function inWorker(bars, patterns, opts) {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL("../workers/patternLibrary.worker.js", import.meta.url), { type: "module" });
    w.onmessage = (e) => { w.terminate(); if (e.data.ok) resolve(e.data.rows); else reject(new Error(e.data.error)); };
    w.onerror = (e) => { w.terminate(); reject(e); };
    w.postMessage({ bars, patterns, opts });
  });
}

const PARAM_LABEL = { level: "level", period: "period", price: "price", bars: "candles", pct: "%" };
const blank = () => ({ id: `u_${Date.now().toString(36)}`, label: "", join: "all", dir: 1, conds: [{ rule: "rsi_cross_below", params: { level: 30 } }] });

function Builder({ value, onChange, onSave, onCancel }) {
  const err = patternError(value);
  const setCond = (i, c) => onChange({ ...value, conds: value.conds.map((x, k) => (k === i ? c : x)) });
  return (
    <div className="card stack" style={{ gap: 6 }}>
      <b>Your own pattern</b>
      <div className="small muted">Each condition is a state on a candle (for example "RSI is below 30"). The pattern occurs on the candle where the conditions first hold together (ALL) or where any one starts to hold (ANY). Entry is the next candle's close.</div>
      <div className="row wrap" style={{ gap: 8 }}>
        <label className="lbl-ctl">Name <input value={value.label} placeholder="e.g. Oversold bounce in an uptrend" onChange={(e) => onChange({ ...value, label: e.target.value })} style={{ width: 260 }} /></label>
        <Seg value={value.join} options={[{ value: "all", label: "ALL conditions" }, { value: "any", label: "ANY condition" }]} onChange={(join) => onChange({ ...value, join })} />
        <Select label="Expected move" value={String(value.dir)} options={[{ value: "1", label: "Up" }, { value: "-1", label: "Down" }, { value: "0", label: "Either (size only)" }]} onChange={(v) => onChange({ ...value, dir: +v })} />
      </div>
      {value.conds.map((c, i) => {
        const params = { ...(DEFAULT_PARAMS[c.rule] || {}), ...(c.params || {}) };
        return (
          <div key={i} className="row wrap" style={{ gap: 6 }}>
            <span className="small muted" style={{ width: 34 }}>{i === 0 ? "IF" : value.join === "any" ? "OR" : "AND"}</span>
            <label className="small"><input type="checkbox" checked={!!c.not} onChange={(e) => setCond(i, { ...c, not: e.target.checked })} /> NOT</label>
            <Select value={c.rule} options={RULE_OPTIONS} onChange={(rule) => setCond(i, { ...c, rule, params: { ...(DEFAULT_PARAMS[rule] || {}) } })} style={{ maxWidth: 320 }} />
            {Object.keys(RULES[c.rule]?.params || {}).map((k) => (
              <label key={k} className="lbl-ctl">{PARAM_LABEL[k] || k}
                <input type="number" step="any" value={params[k] ?? ""} style={{ width: 80 }} onChange={(e) => setCond(i, { ...c, params: { ...params, [k]: e.target.value === "" ? "" : +e.target.value } })} />
              </label>))}
            {value.conds.length > 1 && <button className="btn sm" onClick={() => onChange({ ...value, conds: value.conds.filter((_, k) => k !== i) })}>✕</button>}
          </div>);
      })}
      <div className="row">
        {value.conds.length < 6 && <button className="btn sm" onClick={() => onChange({ ...value, conds: [...value.conds, { rule: "price_cross_above_sma", params: { period: 200 } }] })}>＋ Condition</button>}
        <button className="btn sm primary" disabled={!!err} onClick={() => onSave({ ...value, label: value.label.trim() || describePattern(value) })}>Save pattern</button>
        <button className="btn sm" onClick={onCancel}>Cancel</button>
        {err ? <span className="small neg">{err}</span> : <span className="small muted">{describePattern(value)}</span>}
      </div>
    </div>);
}

export function PatternLibrary() {
  const d = useData();
  const [wls] = usePersistent("watchlists", {});
  const [mine, setMine] = usePersistent("backtest.patterns", []);
  const [market, setMarket] = useState("India");
  const [sector, setSector] = useState(null);
  const [wl, setWl] = useState(null);
  const [topN, setTopN] = useState(200);
  const [tf, setTf] = useState("D");
  const [editing, setEditing] = useState(null);
  const [selIds, setSelIds] = useState(null);
  const [busy, setBusy] = useState(null);
  const [res, setRes] = useState(null);
  const [open, setOpen] = useState(null);
  const library = useMemo(() => [...(mine || []), ...builtInLibrary()], [mine]);
  const chosen = selIds || new Set(library.slice(0, 12).map((p) => p.id));
  const sectors = useMemo(() => [...new Set(d.rows.filter((r) => market === "Global" || r.sec.country === market).map((r) => r.sec.sector).filter(Boolean))].sort(), [d.rows, market]);
  const universe = useMemo(() => {
    if (wl && wls[wl]) return wls[wl].ids.slice(0, 400);
    return d.rows.filter((r) => (r.sec.assetClass || "Stock") === "Stock" && (market === "Global" || r.sec.country === market) && (!sector || r.sec.sector === sector)).sort(rowRankCmp).slice(0, topN).map((r) => r.id);
  }, [wl, wls, d.rows, market, sector, topN]);
  const toggle = (id) => { const s = new Set(chosen); if (s.has(id)) s.delete(id); else s.add(id); setSelIds(s); };
  const run = async () => {
    const bars = new Map();
    let done = 0;
    const queue = [...universe];
    const worker = async () => { while (queue.length) { const id = queue.shift(); try { const b = await d.api.bars(id); if (b) bars.set(id, b); } catch { /* one instrument missing does not stop the run */ } setBusy(`Loading prices ${++done} / ${universe.length}…`); } };
    await Promise.all(Array.from({ length: 6 }, worker));
    const pats = library.filter((p) => chosen.has(p.id));
    setBusy(pats.some((p) => p.chart) ? "Replaying the patterns (chart shapes are checked candle by candle, this takes a few seconds)…" : "Replaying the patterns…");
    let rows;
    try { rows = await inWorker([...bars], pats, { tf }); }
    catch { rows = runPatternLibrary(bars, pats, { tf }); }
    setRes({ tf, rows, n: bars.size, asked: universe.length });
    setOpen(null);
    setBusy(null);
  };
  const hz = LIBRARY_HORIZONS[res?.tf || tf].map(([, l]) => l);
  const sel = res?.rows.find((r) => r.pattern === open);
  return (
    <div className="stack">
      <div className="card stack">
        <div className="small">Indicator patterns and classical chart shapes (head and shoulders, double / triple tops and bottoms, triangles, wedges, rectangles, flags). Chart shapes are found from swing pivots using only the candles up to each date; on daily candles they are checked every 5th candle, so a break can be recorded up to 4 candles late, never early.</div>
        <div className="small">Replays each pattern over the stored daily prices of the chosen stocks (the same split-adjusted price history the heatmap uses, bad prints removed) and shows what followed every past occurrence. Entry is the next candle's close; local currency, price only. It describes the past; it does not predict.</div>
        <div className="row wrap" style={{ gap: 8 }}>
          <Seg value={market} options={["India", "United States", "Global"].map((m) => ({ value: m, label: m === "United States" ? "US" : m }))} onChange={(m) => { setMarket(m); setSector(null); setWl(null); }} />
          <Select label="Sector" value={sector} options={sectors} onChange={setSector} allowEmpty="All sectors" />
          <Seg value={topN} options={[50, 100, 200, 400].map((n) => ({ value: n, label: `Largest ${n}` }))} onChange={setTopN} />
          <Select label="or a watchlist" value={wl} options={Object.entries(wls).map(([k, v]) => ({ value: k, label: v.name }))} onChange={setWl} allowEmpty="—" />
          <Seg value={tf} options={[{ value: "D", label: "Daily" }, { value: "W", label: "Weekly" }, { value: "M", label: "Monthly" }]} onChange={setTf} />
          <button className="btn primary" disabled={!!busy || !universe.length || !chosen.size} onClick={run}>{busy ? "Working…" : `Run ${chosen.size} patterns on ${universe.length} stocks`}</button>
        </div>
        {busy && <div className="small muted">{busy}</div>}
      </div>

      <div className="card stack" style={{ gap: 4 }}>
        <div className="row between"><b>Library</b><span className="row"><button className="btn sm" onClick={() => setSelIds(new Set(library.map((p) => p.id)))}>All</button><button className="btn sm" onClick={() => setSelIds(new Set())}>None</button><button className="btn sm primary" onClick={() => setEditing(blank())}>＋ My own pattern</button></span></div>
        {editing && <Builder value={editing} onChange={setEditing} onCancel={() => setEditing(null)} onSave={(p) => { setMine([p, ...(mine || []).filter((x) => x.id !== p.id)]); setSelIds(new Set([...chosen, p.id])); setEditing(null); }} />}
        <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))", gap: 4 }}>
          {library.map((p) => (
            <label key={p.id} className="small row" style={{ gap: 6, alignItems: "flex-start" }} title={describePattern(p)}>
              <input type="checkbox" checked={chosen.has(p.id)} onChange={() => toggle(p.id)} />
              <span>{p.builtIn ? "" : <Badge kind="g">mine</Badge>} {p.label}{!p.builtIn && <> · <a href="#" onClick={(e) => { e.preventDefault(); setEditing(p); }}>edit</a> · <a href="#" onClick={(e) => { e.preventDefault(); setMine((mine || []).filter((x) => x.id !== p.id)); }}>delete</a></>}</span>
            </label>))}
        </div>
      </div>

      {res && <>
        <div className="small muted">{res.n} of {res.asked} stocks had stored prices. Click a pattern for every occurrence and the stocks where it happened in the last 5 candles.</div>
        <DataTable exportName="pattern_library" rows={res.rows.map((r) => ({ ...r, id: r.pattern }))} onRowClick={(r) => setOpen(r.pattern)} selectedId={open} initialSort={{ key: `m_${hz[2]}`, dir: "desc" }}
          columns={[{ key: "label", label: "Pattern", value: (r) => r.label }, { key: "dir", label: "Expects", value: (r) => (r.dir > 0 ? "up" : r.dir < 0 ? "down" : "move") },
            { key: "occ", label: "Occurrences", num: true, value: (r) => r.occurrences }, { key: "st", label: "Stocks", num: true, value: (r) => r.instrumentsFired },
            ...hz.flatMap((h, k) => [{ key: `m_${h}`, label: `${h} avg`, num: true, value: (r) => r.summary[k].mean, render: (r) => <Pct v={r.summary[k].mean} /> },
              { key: `h_${h}`, label: `${h} hit %`, num: true, value: (r) => r.summary[k].hitRate }]),
            { key: "now", label: "Active now", num: true, value: (r) => r.activeNow.length }]} />
        {sel && <div className="card stack">
          <div className="row between"><b>{sel.label}</b><span className="small muted">{sel.rule}</span></div>
          <table className="tbl compact"><thead><tr><th>After</th><th className="num">Measured</th><th className="num">Average</th><th className="num">Median</th><th className="num">Middle half</th><th className="num">Went the expected way</th></tr></thead>
            <tbody>{sel.summary.map((s) => <tr key={s.horizon}><td>{s.horizon}</td><td className="num">{s.n}</td><td className="num"><Pct v={s.mean} /></td><td className="num"><Pct v={s.median} /></td><td className="num">{s.p25 == null ? "—" : `${s.p25}% to ${s.p75}%`}</td><td className="num">{s.hitRate == null ? "n/a" : `${s.hitRate}%`}</td></tr>)}</tbody></table>
          {sel.activeNow.length > 0 && <div className="small"><b>Happened in the last 5 candles:</b> {sel.activeNow.slice(0, 40).map((a, i) => <span key={i}>{i ? ", " : ""}<StockLink sec={d.secById.get(a.id)} /> ({a.date})</span>)}{sel.activeNow.length > 40 ? ` and ${sel.activeNow.length - 40} more` : ""}</div>}
          <DataTable compact pageSize={15} exportName={`pattern_${sel.pattern}`} rows={sel.trades.map((t, i) => ({ ...t, rid: i }))} rowKey={(t) => t.rid} initialSort={{ key: "date", dir: "desc" }}
            columns={[{ key: "date", label: "Occurred", value: (t) => t.date }, { key: "sym", label: "Stock", value: (t) => d.secById.get(t.id)?.symbol, render: (t) => <StockLink sec={d.secById.get(t.id)} /> }, sizeColumn((t) => d.secById.get(t.id)),
              { key: "entry", label: "Entry (next close)", num: true, value: (t) => t.entry }, ...hz.map((h) => ({ key: h, label: h, num: true, value: (t) => t.ret[h] ?? null, render: (t) => <Pct v={t.ret[h]} /> }))]} />
        </div>}
      </>}
    </div>);
}
