// Multi-chart workspace: any securities, indices, benchmarks and indicator
// panels side by side, saved as named layouts.
import { useEffect, useMemo, useRef, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { SendChartButton } from "../components/SendToChat.jsx";
import { captureStack } from "../lib/snapshot.js";
import { PageHead, Seg, Select, Loading } from "../components/ui.jsx";
import { TvChart, ChartSync, lineData } from "../components/TvChart.jsx";
import { InstrumentPicker, TfPicker } from "../components/pickers.jsx";
import { PRESETS } from "../components/AnalystPane.jsx";
import { tfLabel } from "../../engine/calendar.js";
import { loadInstrument, alignCurrency } from "../lib/series.js";
import { aggregate, ema, emaStrict, rsi, macd, rsc } from "../../engine/indicators.js";
import { priceSeries } from "../lib/chartStyle.js";
import { STUDIES, movingAverage } from "../../engine/studies.js";
import { useIndSettings, linesLabel, listLabel } from "../lib/indSettings.js";
import { IndicatorSettingsButton } from "../components/IndicatorSettings.jsx";
import { studyOverlays, projectionOverlays } from "../lib/chartOverlays.js";
import { usePersistent, uid } from "../lib/storage.js";
import { StudySets } from "../components/StudySets.jsx";
import { useChartKeys } from "../lib/chartKeys.js";
import { rowRankCmp } from "../../engine/turnover.js";
import { ShareButton } from "../components/Share.jsx";
import { localToday } from "../lib/today.js";
import { Ic } from "../components/Ic.jsx";

const newPanel = (inst) => ({ id: uid(), inst, tf: "D", base: "price", adds: [], bench: { kind: "index", key: "CW|USD|G", label: "Global CW (USD)" } });

export default function Workspace() {
  const d = useData();
  const top = useMemo(() => [...d.rows].sort(rowRankCmp).slice(0, 4), [d.rows]);
  const [layouts, setLayouts] = usePersistent("workspaces", {});
  const [loaded, setLoaded] = useState(null); // the saved layout last loaded (what "Share" refers to)
  const [cur, setCur] = usePersistent("workspace.current", null);
  const panels = cur?.panels || top.map((r) => newPanel({ kind: "sec", id: r.id, label: `${r.sec.symbol} · ${r.sec.name}` }));
  const cols = cur?.cols || 2;
  // synchronisation (owner's list 44b): "stock" = Scrip (every panel shows the same instrument), "time" = Time (scroll, zoom and date range together), "none"
  const syncMode = cur?.syncMode || (cur?.linked === false ? "none" : "time");
  const linked = syncMode === "time";
  const update = (patch) => setCur({ panels, cols, linked, syncMode, ...patch });
  const setSyncMode = (m) => update({ syncMode: m, linked: m === "time", panels: m === "stock" && syncMode !== "stock" ? panels.map((x) => ({ ...x, own: x.inst, inst: panels[0].inst })) // each panel remembers its own instrument ...
    : m !== "stock" ? panels.map((x) => { const { own, ...p } = x; return own ? { ...p, inst: own } : p; }) : panels }); // ... and gets it back when scrip sync is switched off
  const move = (i, dir) => { const a = [...panels], j = i + dir; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; update({ panels: a }); };
  const [sync] = useState(() => new ChartSync({ hover: true }));
  const [name, setName] = useState("");
  const [wls] = usePersistent("watchlists", {});
  // a watchlist fills the workspace (owner 2026-12-03): one panel per stock, up to 12, with the first panel's period and indicators
  const fromWatchlist = (key) => {
    const w = wls?.[key];
    if (!w) return;
    const tpl = panels[0] || newPanel(null);
    const ids = (w.ids || []).filter((id) => d.secById.has(id)).slice(0, 12);
    update({ panels: ids.map((id) => { const sec = d.secById.get(id); return { ...tpl, id: uid(), inst: { kind: "sec", id, label: `${sec.symbol} · ${sec.name}` } }; }), cols: ids.length > 6 ? 3 : 2 });
    setLoaded(null);
  };
  const gridRef = useRef(null);
  const sendBlob = () => new Promise((res) => { if (!gridRef.current) return res(null); captureStack(gridRef.current, { title: loaded || "Multi-chart workspace", subtitle: `GQ XRayDar · ${localToday()}` }).toBlob(res, "image/png"); });
  // D W M Q H Y set every panel's period
  useChartKeys({ onTf: (tf) => update({ panels: panels.map((p) => ({ ...p, tf })) }) });

  return (
    <div className="stack">
      <PageHead title="Multi-chart workspace" sub="Several instruments, benchmarks and indicator panels at once. Layouts are saved in this browser.">
        <div className="seg" title="Period pairs: the panels take the left and right period in turn">{PRESETS.map(([a, b]) => <button key={a + b} className={panels.length > 0 && panels.every((x, k) => x.tf === (k % 2 ? b : a)) ? "on" : ""} onClick={() => update({ panels: panels.map((x, k) => ({ ...x, tf: k % 2 ? b : a })) })}>{`${tfLabel(a)} | ${tfLabel(b)}`}</button>)}</div>
        <Seg value={cols} options={[1, 2, 3].map((c) => ({ value: c, label: `${c} col` }))} onChange={(c) => update({ cols: c })} />
        <Seg value={syncMode} options={[{ value: "stock", label: "Scrip Synchronisation" }, { value: "time", label: "Time Synchronisation" }, { value: "none", label: "None" }]} onChange={setSyncMode} />
        <button className="btn sm" onClick={() => update({ panels: [...panels, newPanel(panels[0]?.inst || { kind: "index", key: "CW|USD|G", label: "Global CW (USD)" })] })}>+ Panel</button>
        <select className="input sm" value="" title="One panel per stock of a watchlist (up to 12)" onChange={(e) => e.target.value && fromWatchlist(e.target.value)}>
          <option value="">From watchlist…</option>
          {Object.entries(wls || {}).map(([k, w]) => <option key={k} value={k}>{w.name || k} ({(w.ids || []).length})</option>)}
        </select>
        <input placeholder="Layout name" value={name} onChange={(e) => setName(e.target.value)} style={{ width: 130 }} />
        <button className="btn sm" disabled={!name} onClick={() => { setLayouts({ ...layouts, [name]: { panels, cols, linked, syncMode } }); setName(""); }}>Save</button>
        <Select label="Load" value="" options={Object.keys(layouts)} onChange={(v) => { if (v) { setCur(layouts[v]); setLoaded(v); } }} allowEmpty="—" />
        {loaded && layouts[loaded] && <ShareButton sourceKey="workspaces" item={loaded} title={loaded} label={`Share "${loaded}"`} />}
        <SendChartButton title={loaded || "Multi-chart workspace"} getBlob={sendBlob} link={() => window.location.hash || "#/workspace"} />
        <IndicatorSettingsButton />
      </PageHead>
      <div className="grid" ref={gridRef} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {panels.map((p, i) => (
          <ChartPanel key={p.id} p={p} sync={linked ? sync : null} canLeft={i > 0} canRight={i < panels.length - 1} onMove={(dir) => move(i, dir)}
            onChange={(patch) => update({ panels: panels.map((x, k) => (k === i || (syncMode === "stock" && patch.inst) ? { ...x, ...(k === i ? patch : { inst: patch.inst }) } : x)) })}
            onRemove={() => update({ panels: panels.filter((_, k) => k !== i) })} />
        ))}
      </div>
    </div>
  );
}

// Base drawing of a panel; every other indicator is added on top (price studies) or in its own pane below.
const BASES = (ind) => [
  { value: "price", label: `Candles + ${linesLabel(ind.lines.filter((l) => !l.off))}` },
  { value: "candles", label: "Candles only" },
  { value: "line", label: "Price line (green up / red down)" },
  { value: "mma", label: `Candles + MMA ${listLabel(ind.mmaShort)} | ${listLabel(ind.mmaLong)}` },
];
const BUILTIN_ADDS = (ind) => [{ value: "rsi", label: `RSI ${ind.rsi}` }, { value: "macd", label: `MACD ${ind.macdFast}/${ind.macdSlow}/${ind.macdSignal}` }, { value: "volume", label: "Volume" }, { value: "rsc", label: "RSC vs benchmark" }];
const ADDABLE_STUDIES = STUDIES.filter((x) => !["avwap", "pivots"].includes(x.key));
/** Panels saved before 2026-12-03 had one "ind": read it as a base plus at most one indicator. */
function panelShape(p) {
  if (p.base) return { base: p.base, adds: p.adds || [] };
  const i = p.ind || "price";
  if (["price", "line", "mma"].includes(i)) return { base: i, adds: [] };
  return { base: "price", adds: [i] };
}

/** Searchable checklist of indicators (several at once). */
function IndicatorMulti({ value, onChange, ind }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const all = useMemo(() => [...BUILTIN_ADDS(ind), ...ADDABLE_STUDIES.map((x) => ({ value: `st:${x.key}`, label: x.label, price: x.pane === "price" }))], [ind]);
  const shown = all.filter((x) => !q || x.label.toLowerCase().includes(q.toLowerCase()));
  const toggle = (v) => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  return (
    <span style={{ position: "relative" }}>
      <button className={`btn sm ${value.length ? "primary" : ""}`} onClick={() => setOpen(!open)} title="Add one or more indicators">Indicators{value.length ? ` (${value.length})` : ""} ▾</button>
      {open && (
        <div className="ind-multi">
          <input className="input sm" autoFocus placeholder="Search indicators…" value={q} onChange={(e) => setQ(e.target.value)} />
          {value.length > 0 && <button className="btn sm ghost" onClick={() => onChange([])}>Clear all</button>}
          <StudySets kind="adds" value={value} onLoad={onChange} />
          <div className="ind-multi-list">
            {shown.map((x) => (
              <label key={x.value} className="ind-multi-row"><input type="checkbox" checked={value.includes(x.value)} onChange={() => toggle(x.value)} />
                <span>{x.label}</span>{x.price && <span className="small muted">on price</span>}</label>))}
          </div>
        </div>
      )}
    </span>
  );
}

function ChartPanel({ p, onChange, onRemove, sync, onMove, canLeft, canRight }) {
  const d = useData();
  const { base, adds } = panelShape(p);
  const addsKey = adds.join(",");
  const needBench = adds.includes("rsc");
  const { data, loading } = useAsync(async () => {
    const inst = await loadInstrument(d.api, p.inst, d);
    let bench = null, aligned = null;
    if (needBench && p.bench) { bench = await loadInstrument(d.api, p.bench, d); if (inst && bench) aligned = await alignCurrency(d.api, inst, bench); }
    return { inst, bench, aligned };
  }, [p.inst?.id, p.inst?.key, needBench, p.bench?.key, p.bench?.id]);
  // projections drawn in the chart lab are shared by instrument; shown here on the price panels (edit them in the lab)
  const [allProj] = usePersistent("projections", {});
  const [ind] = useIndSettings();
  // studies take the settings typed in the chart lab's Indicators list (same boxes, one place)
  const [lab] = usePersistent("chartlab", {});
  const labStudies = useMemo(() => lab?.studies || {}, [lab]);
  const projList = useMemo(() => allProj[p.inst?.id ?? p.inst?.key] || [], [allProj, p.inst?.id, p.inst?.key]);
  const bars = useMemo(() => (data?.inst ? aggregate({ ...data.inst, volume: data.inst.volume || data.inst.close.map(() => 0) }, p.tf) : null), [data, p.tf]);
  const [paneSync] = useState(() => new ChartSync({ logical: true }));
  const { main, panes } = useMemo(() => {
    if (!bars) return { main: [], panes: [] };
    const b = bars, C = ind.colors;
    const L = (vals, color, w = 1, title) => ({ type: "line", data: lineData(b.time, vals), options: { color, lineWidth: w, title, lastValueVisible: false } });
    const candles = { type: "candles", data: b.time.map((t, i) => ({ time: t, open: b.open[i], high: b.high[i], low: b.low[i], close: b.close[i] })), options: { upColor: C.up, downColor: C.down, borderVisible: false, wickUpColor: C.up, wickDownColor: C.down } };
    const priceBase = data.inst.kind === "sec" ? candles : L(b.close, C.priceLine, 2);
    let proj = [];
    try { proj = projList.length ? projectionOverlays(b, projList, p.tf).price : []; } catch { proj = []; }
    const m = base === "line" ? [priceSeries(b.time, b, "line", { up: C.up, down: C.down })]
      : base === "candles" ? [priceBase]
        : base === "mma" ? [priceBase, ...ind.mmaShort.map((n) => L(emaStrict(b.close, n), C.mmaShort)), ...ind.mmaLong.map((n) => L(emaStrict(b.close, n), C.mmaLong))]
          : [priceBase, ...ind.lines.filter((l) => !l.off).map((l) => L(movingAverage(l.kind, b.close, l.n), l.color, 1, `${l.kind}${l.n}`))];
    const studyKeys = adds.filter((a) => a.startsWith("st:")).map((a) => a.slice(3));
    const o = studyKeys.length ? studyOverlays(b, Object.fromEntries(studyKeys.map((k) => [k, { ...(labStudies[k] || {}), on: true }])), p.tf) : { price: [], panes: [] };
    const out = [];
    for (const a of adds) {
      if (a === "rsi") out.push({ key: "rsi", title: `RSI ${ind.rsi}`, specs: [{ ...L(rsi(b.close, ind.rsi), C.rsi, 2, `RSI ${ind.rsi}`), priceLines: [{ price: ind.rsiHigh, color: C.rsiHighLine }, { price: ind.rsiLow, color: C.rsiLowLine }] }] });
      if (a === "macd") { const mc = macd(b.close, ind.macdFast, ind.macdSlow, ind.macdSignal); out.push({ key: "macd", title: "MACD", specs: [{ type: "histogram", data: lineData(b.time, mc.hist).map((x) => ({ ...x, color: x.value >= 0 ? C.histUp : C.histDown })) }, L(mc.line, C.macd, 2, "MACD"), L(mc.signal, C.macdSignal, 1, "signal")] }); }
      if (a === "volume") out.push({ key: "vol", title: "Volume", specs: [{ type: "histogram", data: lineData(b.time, b.volume), options: { color: C.volume } }] });
      if (a === "rsc") {
        if (data.aligned) { const r = rsc(data.inst.time, data.aligned.a, data.bench.time, data.aligned.b, p.tf, ind.rscBase); out.push({ key: "rsc", title: `RSC vs ${p.bench?.label || "benchmark"}`, specs: [{ type: "line", data: lineData(r.time, r.value), options: { color: C.rsc, lineWidth: 2, title: "RSC" } }, { type: "line", data: lineData(r.time, ema(r.value, ind.rscAvg)), options: { color: C.rscAvg, lineWidth: 1, title: `EMA${ind.rscAvg}` } }] });
        } else out.push({ key: "rsc", title: "RSC: pick a benchmark", specs: [] });
      }
    }
    return { main: [...m, ...o.price, ...proj], panes: [...out, ...o.panes] };
  }, [bars, data, base, addsKey, projList, ind, labStudies, p.tf, p.bench?.label]); // eslint-disable-line react-hooks/exhaustive-deps

  const [fullSync] = useState(() => new ChartSync({ logical: true }));
  const [big, setBig] = useState(false);
  useEffect(() => {
    if (!big) return undefined;
    const h = (e) => { if (e.key === "Escape") setBig(false); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [big]);
  const BASE_OPTS = useMemo(() => BASES(ind), [ind]);
  // the same controls in the panel head and in full screen (owner 2026-12-03: nothing disappears in full screen)
  const controls = (dark) => (<>
    <InstrumentPicker value={p.inst} onChange={(r) => onChange({ inst: r })} width={dark ? 240 : 200} />
    <TfPicker dark={dark} value={p.tf} onChange={(tf) => onChange({ tf })} />
    <Select value={base} options={BASE_OPTS} onChange={(v) => onChange({ base: v || "price", adds, ind: undefined })} />
    <IndicatorMulti value={adds} ind={ind} onChange={(list) => onChange({ base, adds: list, ind: undefined })} />
    {needBench && <InstrumentPicker value={p.bench} onChange={(r) => onChange({ bench: r })} width={170} placeholder="Benchmark…" />}
  </>);
  const stack = (mainH, paneH, syncMain) => (loading ? <Loading /> : (
    <div>
      <TvChart height={mainH} series={main} sync={syncMain ?? paneSync} outer={syncMain ? null : sync} timeline={bars?.time || null} rangeKey={`${p.tf}|${p.inst?.id || p.inst?.key}`} ohlcv={bars ? { name: data?.inst?.label || p.inst?.label || "", tf: p.tf, bars } : null} legend />
      {panes.map((pn) => (
        <div key={pn.key} className="ws-pane">
          <div className="ws-pane-t">{pn.title}{adds.length > 0 && <button className="btn sm ghost" title="Remove this indicator" onClick={() => onChange({ base, adds: adds.filter((a) => a !== pn.key && a !== `st:${pn.key}` && !(pn.key === "vol" && a === "volume")), ind: undefined })}>✕</button>}</div>
          {pn.specs.length ? <TvChart height={paneH} series={pn.specs} sync={syncMain ?? paneSync} timeline={bars?.time || null} rangeKey={`${p.tf}|${p.inst?.id || p.inst?.key}|${pn.key}`} /> : <div className="small muted" style={{ padding: 6 }}>Pick a benchmark above.</div>}
        </div>))}
    </div>
  ));
  const fullH = Math.max(320, window.innerHeight - 110);
  return (
    <div className="card tight ws-panel" style={{ padding: 0 }}>
      {big && (
        <div className="anl-full">
          <div className="anl-fbar">
            {controls(true)}
            <div className="seg">{["D", "W", "M", "Q", "H", "N", "Y"].map((t) => <button key={t} className={p.tf === t ? "on" : ""} onClick={() => onChange({ tf: t })}>{tfLabel(t)}</button>)}</div>
          </div>
          <button className="anl-x" title="Back to all charts (Esc)" onClick={() => setBig(false)}>✕</button>
          {stack(Math.round(fullH * (panes.length ? 0.62 : 1)), Math.max(90, Math.round((fullH * 0.38) / Math.max(1, panes.length))), fullSync)}
        </div>
      )}
      <div className="panel-head">
        <div className="row" style={{ gap: 4, flexWrap: "wrap" }}>{controls(false)}</div>
        <div className="row">
          <button className="btn sm ghost" disabled={!canLeft} onClick={() => onMove(-1)} title="Move this chart one place back">◂</button>
          <button className="btn sm ghost" disabled={!canRight} onClick={() => onMove(1)} title="Move this chart one place on">▸</button>
          <button className="btn sm ghost" onClick={() => setBig(true)} title="Open this chart full screen"><Ic n="max" /></button>
          <button className="btn sm ghost" onClick={onRemove} title="Remove panel">✕</button>
        </div>
      </div>
      {stack(280, 110)}
    </div>
  );
}
