// The four stacked screens in the look of the owner's "Analyst" software
// (black background, two timeframes side by side, log scale everywhere):
//   RSIMMA / RSIACC  Price | RSI | RSI of RSI | RSI of RSI of RSI
//   RSCMMA / RSCACC  Price | RSC | RSI of RSC | RSI of RSI of RSC | RSI of RSI of RSI of RSC
// MMA = short EMA 3-15 (yellow) + long EMA 30-60 (red); ACC = EMA 8 / 14 / 26 / 39.
// All maths is engine/analyst.js; this page only draws it.
import { setAgentContext } from "../components/AgentPanel.jsx";
import { rowBars } from "../lib/dataWindow.js";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { navigate } from "../lib/router.js";
import { Seg, Check, Badge, Loading, Empty, Tabs } from "../components/ui.jsx";
import { ChartSync } from "../components/TvChart.jsx";
import { useLiveLine } from "../lib/livePrice.js";
import { Pane, StudyPane, PRESETS, DEFAULT_VIEW } from "../components/AnalystPane.jsx";
import { usePaneOrder } from "../lib/paneOrder.js";
import { overlaySpecs, splitOverlay, mergePanes, usePanelMode } from "../lib/overlayPanes.js";
import { useExchange } from "../lib/exchangePref.js";
import { ExchangePicker } from "../components/ExchangePicker.jsx";
import { useIndSettings, listLabel } from "../lib/indSettings.js";
import { IndicatorSettingsButton } from "../components/IndicatorSettings.jsx";
import { StudiesPanel, FormulaPanel, ProjectionPanel } from "../components/ChartLabPanels.jsx";
import { studyOverlays, formulaOverlays, projectionOverlays } from "../lib/chartOverlays.js";
import { InstrumentPicker, TfPicker } from "../components/pickers.jsx";
import { QuickTicker } from "../components/QuickTicker.jsx";
import { useChartKeys } from "../lib/chartKeys.js";
import { decodeRef, encodeRef, useLastInstrument } from "../lib/instruments.js";
import { PRICE_STYLES } from "../lib/chartStyle.js";
import { sizeText } from "../lib/etfAum.js";
import { loadInstrument, alignCurrency, defaultBenchmark } from "../lib/series.js";
import { dropTest } from "../../engine/grir.js";
import { usePersistent } from "../lib/storage.js";
import { SendChartButton } from "../components/SendToChat.jsx";
import { captureStack, savePng, savePdf } from "../lib/snapshot.js";
import { tfLabel } from "../../engine/calendar.js";
import { applyWhatIf, nextWeekday, keepWhatIf } from "../../engine/whatif.js";
import { ANALYST_MODES, buildAnalystColumn, analystDate } from "../../engine/analyst.js";
import { Ic } from "../components/Ic.jsx";

const fmt = (v) => (v == null ? "—" : v.toFixed(2));

let carryFocus = null;

export default function StackedScreens({ route }) {
  const d = useData();
  const mode = ANALYST_MODES[route.args[0]] ? route.args[0] : "RSIMMA";
  const cfg = ANALYST_MODES[mode];
  // the instrument: from the address, else the one last opened on any chart screen (owner:
  // changing screen keeps the ticker), else the largest stock. Stocks, indices and extras all chart.
  const [lastInst, setLastInst] = useLastInstrument();
  const instKey = route.args[1] || (route.query.id ? `s:${route.query.id}` : null) || lastInst || null;
  const inst = useMemo(() => decodeRef(instKey, d), [instKey, d]);
  const secId = inst?.kind === "sec" ? inst.id : null;
  const sec = secId ? d.secById.get(secId) : null;
  const liveLine = useLiveLine(sec);
  const exch = useExchange(sec);
  const instLabel = sec ? `${sec.symbol} · ${sec.name}` : inst?.label || "";
  // company basics beside the close in each window's ribbon (stocks: market cap, industry, TTM P/E; ETFs: AUM and type)
  const peTtm = secId ? d.rowById?.get(secId)?.flat?.pe : null;
  const basics = sec && (sec.assetClass === "Stock" || sec.assetClass === "ETF")
    ? [`  |  ${sec.assetClass === "ETF" ? "" : "M Cap "}${sizeText(sec)}`, sec.industryGroup && `  |  ${sec.industryGroup}`, sec.assetClass === "Stock" && Number.isFinite(+peTtm) && +peTtm > 0 ? `  |  P/E (TTM) ${(+peTtm).toFixed(1)}` : sec.assetClass === "Stock" ? "  |  P/E (TTM) —" : ""].filter(Boolean).join("")
    : "";
  const instShort = sec ? sec.symbol : (inst?.label || "").split(" · ")[0];
  useEffect(() => { if (instKey && instKey !== lastInst) setLastInst(instKey); }, [instKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const [picking, setPicking] = useState(null);
  const [view, setView] = usePersistent("analyst.view", DEFAULT_VIEW);
  // stable identity: the panes rebuild (and redraw ~130 lines) only when a view setting really changes
  const v = useMemo(() => ({ ...DEFAULT_VIEW, ...view, acc: { ...DEFAULT_VIEW.acc, ...(view?.acc || {}) } }), [view]);
  const setV = (patch) => setView({ ...v, ...patch });
  const [tfs, setTfs] = usePersistent(`analyst.tf.${mode}`, null);
  const left = tfs?.left || "D", right = tfs?.right || "W";
  const setTf = (side, tf) => setTfs({ left, right, [side]: tf });
  // the GQ agent sees what is open, so "switch to RSCACC" / "make it monthly" changes this screen
  useEffect(() => { if (instKey) setAgentContext({ page: "screens", mode, instKey, instrumentId: secId, symbol: instShort, left, right }); return () => setAgentContext(null); }, [instKey, mode, left, right, secId, instShort]);
  // a link may carry the periods (?l=D&r=W, sent by the GQ agent): they become this screen's saved pair
  useEffect(() => {
    const ok = (x) => (x && /^[0-9]*[DWMQHNY]$/i.test(x) ? x.toUpperCase() : null);
    const l = ok(route.query.l), r = ok(route.query.r);
    if ((l && l !== left) || (r && r !== right)) setTfs({ left: l || left, right: r || right });
  }, [route.query.l, route.query.r, mode]); // eslint-disable-line react-hooks/exhaustive-deps
  // date range: From opens the window (and, when "candles from From" is on, starts the candle grid); To ends the data
  const [range, setRange] = usePersistent("analyst.range.v2", { from: "", to: "", anchor: false });
  const rg = { from: "", to: "", anchor: false, ...(range || {}) };
  const setRg = (patch) => setRange({ ...rg, ...patch });
  const badRange = rg.from && rg.to && rg.from > rg.to;
  const from = badRange ? "" : rg.from, to = badRange ? "" : rg.to;
  const anchor = from && rg.anchor ? from : null;
  const [rsiN, setRsiN] = usePersistent("analyst.rsiPeriod", null); // null = the RSI in Settings
  const [ind] = useIndSettings();
  const [active, setActive] = useState(1);
  // switching screen inside full screen remounts the page; carry the full-screen choice over so it stays open
  const [focus, setFocus] = useState(() => { const f = carryFocus; carryFocus = null; return f; });
  const [toolsOpen, setToolsOpen] = useState(false); // phone: the second toolbar row folds away
  // what-if price: hypothetical closes added to the daily candles (never written to the data). A saved price stays saved for that instrument
  // (list 44f, 17 Dec 2026): it survives switching to another chart or security and coming back, until the person edits or deletes it, or the
  // actual price for that day arrives in the stored data (then it is retired and the real close is shown).
  const [wiStore, setWiStore] = usePersistent("whatif.prices", {}); // { [instrument key]: [{ date, close, base }] }
  const [wiState, setWiState] = useState({ open: false });
  const wiSaved = useMemo(() => wiStore?.[instKey] || [], [wiStore, instKey]);
  useEffect(() => {
    if (focus == null) return undefined;
    const h = (e) => { if (e.key === "Escape") setFocus(null); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [focus]);
  // studies, own formulas and projections on the price row (the same stores the chart lab uses)
  const [studies, setStudies] = usePersistent("analyst.studies", {});
  const paneOrd = usePaneOrder("stacked");
  const [panelMode] = usePanelMode();
  const [customs, setCustoms] = usePersistent("customIndicators", []);
  const [allProj, setAllProj] = usePersistent("projections", {});
  const projKey = secId || instKey || "";
  const projs = useMemo(() => allProj[projKey] || [], [allProj, projKey]);
  const setProjs = (list) => setAllProj({ ...allProj, [projKey]: list });
  const [tray, setTray] = usePersistent("analyst.tray", { open: false, tab: "studies" });
  const [rangeKey, setRangeKey] = useState(0);
  // logical sync: every pane of a window draws the same bar slots (see `timelines`), so wheel zoom / drag on the price,
  // the RSI or the RSI of RSI moves them all together. Full screen has its own pair so it never drives the small charts.
  const [syncs] = useState(() => [new ChartSync({ logical: true }), new ChartSync({ logical: true })]);
  const [fullSyncs] = useState(() => [new ChartSync({ logical: true }), new ChartSync({ logical: true })]);
  const [vh, setVh] = useState(window.innerHeight);
  useEffect(() => { const h = () => setVh(window.innerHeight); window.addEventListener("resize", h); return () => window.removeEventListener("resize", h); }, []);

  // benchmark: ?bench=, else BSE 500 for an Indian stock and the S&P 500 for a US one (the owner's references), else the country CW index
  const bse500 = useMemo(() => d.secs.find((x) => x.symbol === "BSE500"), [d.secs]);
  const spx = useMemo(() => d.secs.find((x) => x.symbol === "^GSPC" && x.assetClass === "Index"), [d.secs]); // US default: S&P 500 (owner, item 22)
  const benchRef = route.query.bench
    ? (route.query.bench.startsWith("idx:") ? { kind: "index", key: route.query.bench.slice(4) } : route.query.bench.startsWith("x:") ? { kind: "x", key: route.query.bench.slice(2) } : { kind: "sec", id: route.query.bench })
    : instKey?.startsWith("i:EW|") && d.indexByKey.has("CW|" + instKey.slice(5)) ? { kind: "index", key: "CW|" + instKey.slice(5) } // EWCW: an equal-weight house index is read against its own cap-weighted twin
    : sec?.country === "India" && bse500 && bse500.id !== secId ? { kind: "sec", id: bse500.id }
    : sec?.country === "United States" && spx && spx.id !== secId ? { kind: "sec", id: spx.id } : sec ? defaultBenchmark(sec) : { kind: "index", key: "CW|USD|G", label: "Global CW (USD)" };
  const benchLabel = benchRef.kind === "index" ? d.indexByKey.get(benchRef.key)?.name || benchRef.key : benchRef.kind === "x" ? benchRef.key.replace(/^FX:/, "") : d.secById.get(benchRef.id)?.symbol;

  const { data, loading, error } = useAsync(async () => {
    if (!inst) return null;
    const bars = await loadInstrument(d.api, inst, d);
    let bench = null, aligned = null;
    if (bars && cfg.base === "rsc") {
      bench = await loadInstrument(d.api, benchRef, d);
      if (bench) aligned = await alignCurrency(d.api, bars, bench);
    }
    return { inst: bars, bench, aligned };
  }, [instKey, cfg.base, benchRef.kind, benchRef.key, benchRef.id, exch.key]);

  useEffect(() => { setRangeKey((k) => k + 1); }, [instKey, mode, left, right, from, to, anchor]);

  const m0 = d.info.methodology.indicators;
  const rsiPer = Number.isInteger(rsiN) && rsiN >= 2 && rsiN <= 200 ? rsiN : ind.rsi;
  const m = useMemo(() => ({ ...m0, rsiPeriod: rsiPer, rscRebase: ind.rscBase, mmaShort: ind.mmaShort, mmaLong: ind.mmaLong, acc: ind.acc }), [m0, rsiPer, ind]);
  // one memo per side: changing the left timeframe does not rebuild (and redraw) the right column
  const lastStored = data?.inst?.time?.at(-1) || null;
  // retired = the stored data now holds the actual price for that day (a session newer than the one the price was saved against)
  const wiList = useMemo(() => keepWhatIf(wiSaved, lastStored), [wiSaved, lastStored]);
  const setWiList = (list) => setWiStore((st) => { const o = { ...(st || {}) }; if (list.length) o[instKey] = list.map((e) => ({ date: e.date, close: e.close, base: e.base || lastStored || e.date })); else delete o[instKey]; return o; });
  useEffect(() => { if (wiSaved.length && wiList.length !== wiSaved.length) setWiList(wiList); }, [wiSaved.length, wiList.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const wf = useMemo(() => (data?.inst && wiList.length ? applyWhatIf(data.inst, wiList, data.aligned?.a) : null), [data, wiList]);
  const wiOn = !!wf?.applied.length;
  const buildCol = (tf, base = false) => {
    if (!data?.inst) return null;
    const { inst, bench, aligned } = data;
    const hyp = wiOn && !base ? wf : null;
    return buildAnalystColumn({
      mode, tf, bars: hyp ? hyp.bars : inst, benchLabel,
      bench: bench && aligned ? { time: bench.time, close: aligned.b } : null, rscCloses: hyp ? hyp.rscCloses : aligned?.a,
      rsiPeriod: m.rsiPeriod, rsiMethod: m.rsiMethod, rscBase: m.rscRebase, to: to || null, anchor, mmaShort: m.mmaShort, mmaLong: m.mmaLong, accPeriods: m.acc,
    });
  };
  /* eslint-disable react-hooks/exhaustive-deps */
  const colL = useMemo(() => buildCol(left), [data, left, mode, benchLabel, m, to, anchor, wf]);
  const colR = useMemo(() => buildCol(right), [data, right, mode, benchLabel, m, to, anchor, wf]);
  const baseCols = useMemo(() => (wiOn ? [buildCol(left, true), buildCol(right, true)] : null), [data, left, right, mode, benchLabel, m, to, anchor, wf]); // before / after read-out
  /* eslint-enable react-hooks/exhaustive-deps */
  const columns = useMemo(() => (colL && colR ? [colL, colR] : null), [colL, colR]);

  // overlays per column, from that column's own candles (a weekly ADX uses weekly candles)
  const extras = useMemo(() => (columns || []).map((col) => {
    const o = col.rows[0]?.ohlc;
    if (!o || !col.rows[0].time.length) return null;
    const b = { time: col.rows[0].time, open: o.open, high: o.high, low: o.low, close: o.close, volume: o.volume };
    const so = studyOverlays(b, studies, col.tf), fo = formulaOverlays(b, customs), pj = projectionOverlays(b, projs, col.tf);
    const sp = splitOverlay([...so.panes, ...fo.panes]);
    return { bars: b, price: [...so.price, ...fo.price, ...pj.price, ...overlaySpecs(sp.over)], levels: [...so.levels, ...pj.levels], markers: fo.markers, panes: mergePanes(sp.rest, panelMode), notes: so.notes, errors: fo.errors, projections: pj.results };
  }), [columns, studies, customs, projs, panelMode]);
  // one timeline per window: the union of every row's candle dates (RSC rows only hold dates both markets traded)
  const timelines = useMemo(() => (columns || []).map((col) => {
    const set = new Set();
    for (const r of col.rows) for (const t of r.time || []) set.add(t);
    return [...set].sort();
  }), [columns]);
  const dwOf = (col) => { const b = rowBars(col.rows[0]); return b ? { name: instShort, tf: tfLabel(col.tf), bars: b, overlay: cfg.overlay } : null; };
  const nExtra = Math.max(0, ...extras.map((e) => e?.panes.length || 0));
  const nStudies = Object.values(studies).filter((x) => x?.on).length;

  const shotRef = useRef(null);
  const shotName = () => `${(instShort || "chart").replace(/[^\w.-]+/g, "_")}_${mode}_${left}-${right}_${columns?.[0]?.header?.date || ""}`;
  const shotMeta = () => ({
    title: `${instLabel} · ${mode}${cfg.base === "rsc" ? ` vs ${benchLabel}` : ""}`,
    subtitle: `${tfLabel(left)} | ${tfLabel(right)} · RSI ${rsiPer} · data to ${columns?.[0]?.header?.date ? analystDate(columns[0].header.date) : "n/a"} · GQ XRayDar`,
  });
  const sendBlob = () => new Promise((res) => { if (!shotRef.current) return res(null); captureStack(shotRef.current, shotMeta()).toBlob(res, "image/png"); });
  const sendLink = () => { const q = new URLSearchParams({ l: left, r: right }); if (route.query.bench) q.set("bench", route.query.bench); return `#/screens/${mode}/${encodeURIComponent(instKey || "")}?${q}`; };
  const savePicture = async (kind) => {
    if (!shotRef.current) return;
    const c = captureStack(shotRef.current, shotMeta());
    if (kind === "png") await savePng(c, `${shotName()}.png`);
    else await savePdf(c, `${shotName()}.pdf`, { footer: shotMeta().title });
  };

  const go = (r) => navigate(`screens/${mode}/${encodeURIComponent(encodeRef(r))}`, route.query.bench ? { bench: route.query.bench } : undefined);
  const setBench = (r) => navigate(`screens/${mode}/${encodeURIComponent(instKey)}`, { bench: r.kind === "index" ? `idx:${r.key}` : r.kind === "x" ? `x:${r.key}` : r.id });
  // keyboard: D W M Q H Y set the selected column's period; C (or typing) changes the instrument
  useChartKeys({ onTf: (tf) => setTfs({ left: tf, right: tf }), onSearch: (ch) => setPicking({ initial: ch }) });
  // panes fill the window below the toolbars, so the bottom row is visible without scrolling
  const nRows = (cfg.base === "rsc" ? 5 : 4) + nExtra * 0.8;
  const anlRef = useRef(null);
  const [top, setTop] = useState(170);
  const hasCols = !!columns;
  useLayoutEffect(() => { const el = anlRef.current; if (el) setTop(Math.max(60, el.getBoundingClientRect().top + window.scrollY)); }, [hasCols, vh, mode, v.avgOnly, rg.from, rg.to, picking, tray.open, tray.tab]);
  // at least 100 px a pane: below that an RSI pane is unreadable, so a short window scrolls a little instead
  const paneH = Math.max(100, Math.floor((vh - top - 22 - 34) / (nRows + 0.5)));

  const renderCol = (col, ci, full) => {
    const rowsH = col.rows.map((_, ri) => (ri === 0 ? Math.round(paneH * 1.5) : paneH));
    const exH = (extras[ci]?.panes || []).map(() => Math.round(paneH * 0.8));
    const total = rowsH.reduce((x, y) => x + y, 0) + exH.reduce((x, y) => x + y, 0);
    const k = full ? Math.max(0.6, (vh - fsBarH - 18 - 13 * (rowsH.length + exH.length)) / Math.max(1, total)) : 1;
    return (
      <div key={ci} className="anl-col" onMouseDown={() => setActive(ci)}>
        <div className={`anl-head ${active === ci ? "on" : ""}`} onDoubleClick={() => !full && setFocus("both")}>
          <span>{tfLabel(col.tf)}{col.header ? `  ${fmt(col.header.close)}  [ ${col.header.chg == null ? "—" : `${col.header.chg >= 0 ? "" : "-"}${Math.abs(col.header.chg * 100).toFixed(2)}%`} ] - ${analystDate(col.header.date)}${basics}` : "  no data"}</span>
          {!full && <button className="anl-exp" title="Full screen (both windows)" onClick={(e) => { e.stopPropagation(); setFocus("both"); }}><Ic n="max" /></button>}
        </div>
        {col.rows.map((row, ri) => (
          <Pane key={`${full ? "f" : ""}${ci}-${ri}`} row={row} ri={ri} last={ri === col.rows.length - 1 && !(extras[ci]?.panes?.length)} mode={mode} overlay={cfg.overlay} v={v} tf={col.tf} from={from}
            height={Math.round(rowsH[ri] * k)} sync={(full ? fullSyncs : syncs)[ci]} rangeKey={`${rangeKey}|${ci}${full ? "f" : ""}`} extra={ri === 0 ? extras[ci] : null} dw={dwOf(col)} timeline={timelines[ci]} live={liveLine} />
        ))}
        {paneOrd.apply(extras[ci]?.panes || []).map((pn, pi, all) => (
          <StudyPane key={`${full ? "f" : ""}${pn.key}`} onMove={paneOrd.mover(all, pi)} pane={pn} time={col.rows[0].time} last={pi === all.length - 1} tf={col.tf} from={from} height={Math.round(exH[pi] * k)} sync={(full ? fullSyncs : syncs)[ci]} rangeKey={`${rangeKey}|${ci}${full ? "f" : ""}`} dw={dwOf(col)} timeline={timelines[ci]} />
        ))}
      </div>
    );
  };

  // the whole toolbar and its panels are also shown in full screen (owner 2026-12-03: nothing disappears there)
  const toolsEls = (<>
        <InstrumentPicker value={inst ? { label: instLabel } : null} onChange={go} placeholder="Instrument… (or press C)" width={230} />
        {cfg.base === "rsc" && <><span className="small muted">vs</span><InstrumentPicker value={{ label: benchLabel }} onChange={setBench} placeholder="Comparison stock or index…" width={200} category={false} /></>}
        <select className="input sm" value={v.price} onChange={(e) => setV({ price: e.target.value })} title="Price drawn as a line (green up / red down), OHLC bars or candles">
          {PRICE_STYLES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <button className={`btn sm ${v.avgOnly ? "primary" : ""}`} onClick={() => setV({ avgOnly: !v.avgOnly })} title="Hide every price / RSI / RSC line and keep only the averages">{v.avgOnly ? "Averages only: ON" : "Averages only"}</button>
        <Check checked={v.log} onChange={(x) => setV({ log: x })}>Log scale</Check>
        <span className="row" style={{ gap: 4 }} title="GRIR layout in one click: averages only, log scale, two windows. The second button shows half-yearly instead of yearly when the stock has too few yearly candles for the averages (under 15)"><span className="small muted">GRIR</span>
          <button className="btn sm" onClick={() => { setV({ avgOnly: true, log: true }); setTfs({ left: "W", right: "M" }); setRangeKey((k) => k + 1); }}>W | M</button>
          <button className="btn sm" onClick={() => { setV({ avgOnly: true, log: true }); setTfs({ left: "Q", right: data?.inst ? (dropTest(data.inst, data.inst.time.at(-1), "Y").keep ? "Y" : "6M") : "Y" }); setRangeKey((k) => k + 1); }}>Q | Y or HY</button></span>
        <span className="small muted">RSI period</span>
        <input type="number" min="2" max="200" value={rsiPer} style={{ width: 56 }} title="RSI length in candles (blank = the RSI in Settings)"
          onChange={(e) => { const n = parseInt(e.target.value, 10); setRsiN(Number.isFinite(n) ? n : null); }} />
        {rsiN != null && rsiPer !== ind.rsi && <button className="btn sm" onClick={() => setRsiN(null)}>Use Settings ({ind.rsi})</button>}
        {cfg.overlay === "mma" ? <>
          <Check checked={v.short} onChange={(x) => setV({ short: x })} color={ind.colors.aShort}>Short EMA {listLabel(m.mmaShort)}</Check>
          <Check checked={v.long} onChange={(x) => setV({ long: x })} color={ind.colors.aLong}>Long EMA {listLabel(m.mmaLong)}</Check>
        </> : m.acc.map((p, k) => <Check key={p} checked={v.acc?.[p] !== false} onChange={(x) => setV({ acc: { ...v.acc, [p]: x } })} color={ind.colors.aAcc[k % ind.colors.aAcc.length]}>EMA {p}</Check>)}
        <IndicatorSettingsButton only={["groups", "osc", "colors"]} />
        <span className="small muted">From</span>
        <input type="date" value={rg.from} max={rg.to || undefined} onChange={(e) => setRg({ from: e.target.value })} title="Start date: the chart opens here" />
        <span className="small muted">To</span>
        <input type="date" value={rg.to} min={rg.from || undefined} onChange={(e) => setRg({ to: e.target.value })} title="End date: nothing after it is used" />
        <Check checked={rg.anchor} onChange={(x) => setRg({ anchor: x })}>Candles start from From date</Check>
        {(rg.from || rg.to) && <button className="btn sm" onClick={() => setRg({ from: "", to: "" })}>Clear dates</button>}
        {badRange && <Badge kind="r">From is after To: dates ignored</Badge>}
        {/* the dates are remembered between visits: say so loudly when they leave a short window, or the panes look broken */}
        {!badRange && rg.from && rg.to && (new Date(`${rg.to}T00:00:00Z`) - new Date(`${rg.from}T00:00:00Z`)) / 86400000 < 400 && <Badge kind="a" title="From and To are kept between visits">Only {rg.from} to {rg.to} is shown: few candles on long periods</Badge>}
        <button className="btn sm" onClick={() => setRangeKey((k) => k + 1)} title="Back to the default window">⇥ Latest</button>
        <button className={`btn sm ${tray.open ? "primary" : ""}`} onClick={() => setTray({ ...tray, open: !tray.open })} title="Indicators, your own formulas and projections on the price row">
          Indicators{nStudies + customs.filter((c) => c.on).length + projs.filter((p) => !p.hidden).length ? ` (${nStudies + customs.filter((c) => c.on).length + projs.filter((p) => !p.hidden).length})` : ""}</button>
        <button className={`btn sm ${wiOn || wiState.open ? "primary" : ""}`} onClick={() => setWiState((x) => ({ ...x, open: !x.open }))} title="Type a price (today's, or a later session's) and see the charts and indicators as if it had printed">
          What-if price{wiOn ? ` (${wf.applied.length})` : ""}</button>
        {wiOn && <Badge kind="r">HYPOTHETICAL price in charts</Badge>}
        {wiOn && <Badge kind="a" title="Saved prices stay for this instrument when you open another chart and come back. They end when you edit or delete them, or when the actual price for that day arrives.">Saved prices kept</Badge>}
        {sec && exch.india && exch.chosen && <span className="small"><span className="muted">Data:</span> {exch.dual ? <Seg value={exch.chosen} options={["NSE", "BSE"].map((v) => ({ value: v, label: v }))} onChange={exch.choose} /> : <Badge kind="g">{exch.chosen}</Badge>}</span>}
        {sec && <a className="btn sm" href={`#/stock/${sec.id}`}>Stock page</a>}
        <a className="btn sm" href={`#/tiles?inst=${encodeURIComponent(instKey)}&mode=${mode}`} title="This instrument on several tiles; change each tile on its own">Tiles</a>
        {columns && <SendChartButton title={shotMeta().title} getBlob={sendBlob} link={sendLink} />}
        {columns && <><button className="btn sm" onClick={() => savePicture("png")} title="Download this whole screen as a picture">Download PNG</button>
        <button className="btn sm" onClick={() => savePicture("pdf")} title="Download this whole screen as a PDF page">Download PDF</button></>}
        {data?.aligned && data.aligned.currency === "USD" && data.inst.currency !== "USD" && <Badge>RSC in USD (different currencies)</Badge>}
        {data?.inst?.adjustments?.length > 0 && <Badge kind="b">split-adjusted ({data.inst.adjustments.length})</Badge>}
  </>);
  const panelsEls = (<>
      {sec && exch.needsPrompt && <ExchangePicker sec={sec} ex={exch} inst={data?.inst} />}
      {wiState.open && data?.inst && <WhatIfPanel bars={data.inst} list={wiList} setList={setWiList} wf={wf} columns={columns} baseCols={baseCols} to={to} />}
      {tray.open && (
        <div className="card" style={{ padding: 8 }}>
          <Tabs value={tray.tab} onChange={(tab) => setTray({ ...tray, tab })} tabs={[{ value: "studies", label: "Indicators" }, { value: "formula", label: `My formulas (${customs.length})` }, { value: "proj", label: `Projections (${projs.length})` }]} />
          {tray.tab === "studies" && <StudiesPanel studies={studies} onChange={setStudies} />}
          {tray.tab === "formula" && <FormulaPanel list={customs} setList={setCustoms} />}
          {tray.tab === "proj" && (extras[active] || extras[0] ? <ProjectionPanel list={projs} setList={setProjs} results={(extras[active] || extras[0]).projections} bars={(extras[active] || extras[0]).bars} tf={columns[extras[active] ? active : 0]?.tf || left} /> : <Empty>No candles yet</Empty>)}
          {extras.flatMap((e) => e?.errors || []).slice(0, 3).map((m, i) => <div key={i} className="note warn small">{m}</div>)}
          {(extras[0]?.notes || []).map((m, i) => <div key={i} className="small muted">{m}</div>)}
        </div>
      )}
  </>);
  const [fsBarH, setFsBarH] = useState(96);
  const fsBarRef = useRef(null);
  useLayoutEffect(() => { const el = fsBarRef.current; if (el) { const h = el.getBoundingClientRect().height; if (Math.abs(h - fsBarH) > 1) setFsBarH(h); } }, [focus, tray.open, tray.tab, wiState.open, vh, fsBarH, mode, left, right]);

  return (
    <div className="stack" style={{ gap: 6 }}>
      {picking && <QuickTicker initial={picking.initial} onClose={() => setPicking(null)} onPick={go} />}
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <Seg value={mode} options={Object.keys(ANALYST_MODES)} onChange={(x) => navigate(`screens/${x}/${encodeURIComponent(instKey || "")}`, route.query.bench ? { bench: route.query.bench } : undefined)} />
        <div className="seg" title="Period pairs (keys D W M Q H Y set the selected column)">{PRESETS.map(([a, b]) => <button key={a + b} className={left === a && right === b ? "on" : ""} onClick={() => setTfs({ left: a, right: b })}>{`${tfLabel(a)} | ${tfLabel(b)}`}</button>)}</div>
        <span className="small muted">Left</span><TfPicker value={left} onChange={(tf) => setTf("left", tf)} />
        <span className="small muted">Right</span><TfPicker value={right} onChange={(tf) => setTf("right", tf)} />
        <button className={`btn sm m-only ${toolsOpen ? "primary" : ""}`} onClick={() => setToolsOpen(!toolsOpen)}>{toolsOpen ? "Hide controls ▴" : "More controls ▾"}</button>
        {columns && <button className="btn sm primary" onClick={() => setFocus("both")} title="Both windows on the whole screen (Esc or ✕ to come back)"><Ic n="max" /> Full screen</button>}
      </div>
      <div className={`row anl-tools ${toolsOpen ? "" : "closed"}`} style={{ gap: 8, flexWrap: "wrap" }}>
        {toolsEls}
      </div>
      {panelsEls}
      {!inst ? <Empty>Pick an instrument</Empty> : loading ? <Loading what="series" /> : error ? <div className="note warn">{String(error.message)}</div> : !columns ? <Empty>No price history</Empty> : (
        <>
          <div className="anl" ref={(el) => { shotRef.current = el; anlRef.current = el; }}>
            {columns.map((col, ci) => renderCol(col, ci, false))}
          </div>
          {focus != null && (focus === "both" || columns[focus]) && (
            <div className="anl-full">
              <div ref={fsBarRef}>
              <div className="anl-fbar">
                <Seg value={mode} options={Object.keys(ANALYST_MODES)} onChange={(x) => { carryFocus = focus; navigate(`screens/${x}/${encodeURIComponent(instKey || "")}`, route.query.bench ? { bench: route.query.bench } : undefined); }} />
                <InstrumentPicker value={inst ? { label: instLabel } : null} onChange={go} placeholder="Change instrument… (or press C)" width={260} />
                {cfg.base === "rsc" && <><span className="small muted">vs</span><InstrumentPicker value={{ label: benchLabel }} onChange={setBench} placeholder="Comparison…" width={200} category={false} /></>}
                <div className="seg" title="Period pairs">{PRESETS.map(([a, b]) => <button key={a + b} className={left === a && right === b ? "on" : ""} onClick={() => setTfs({ left: a, right: b })}>{`${tfLabel(a)} | ${tfLabel(b)}`}</button>)}</div>
                <span className="small">Left</span><TfPicker dark value={left} onChange={(tf) => setTf("left", tf)} />
                <span className="small">Right</span><TfPicker dark value={right} onChange={(tf) => setTf("right", tf)} />
                {wiOn && <Badge kind="r">HYPOTHETICAL</Badge>}
                <div className="seg" title="Show both windows, or one of them">{[["both", `Both (${tfLabel(left)} | ${tfLabel(right)})`], [0, `${tfLabel(left)} only`], [1, `${tfLabel(right)} only`]].map(([k, l]) => <button key={String(k)} className={focus === k ? "on" : ""} onClick={() => setFocus(k)}>{l}</button>)}</div>
              </div>
              <div className="anl-fbar anl-fbar2">{toolsEls}</div>
              <div className="anl-fpanels">{panelsEls}</div>
              </div>
              <button className="anl-x" title="Back (Esc)" onClick={() => setFocus(null)}>✕</button>
              <div className={`anl ${focus === "both" ? "" : "anl-one"}`}>{focus === "both" ? columns.map((col, ci) => renderCol(col, ci, true)) : renderCol(columns[focus], focus, true)}</div>
            </div>
          )}
        </>
      )}
      <div className="small muted">Keys: D W M Q H Y change the selected column's period · C (or start typing) changes the instrument. RSI {m.rsiPeriod} and every EMA are counted in candles of that column. {anchor ? `Candles of 2 months and longer are counted from ${analystDate(anchor)}; data before it still warms up the RSIs and averages.` : "n-month candles run on a fixed grid from January 2000 (2M, 4M and 2Y line up with the calendar)."}{to ? ` Nothing after ${analystDate(to)} is used.` : ""} Click a column to select it.</div>
    </div>
  );
}


/** Type a price for today or a later session; read what changes. Nothing is saved. */
function WhatIfPanel({ bars, list, setList, wf, columns, baseCols, to }) {
  const lastDate = bars.time.at(-1), lastClose = bars.close.at(-1);
  const [date, setDate] = useState(lastDate);
  const [price, setPrice] = useState("");
  const p = parseFloat(price);
  const ok = Number.isFinite(p) && p > 0 && date >= lastDate;
  const add = () => { if (!ok) return; setList([...list.filter((e) => e.date !== date), { date, close: p }].sort((a, b) => (a.date < b.date ? -1 : 1))); setPrice(""); setDate(nextWeekday(date)); };
  const chg = (v) => (lastClose > 0 ? `${v / lastClose - 1 >= 0 ? "+" : ""}${((v / lastClose - 1) * 100).toFixed(2)}%` : "");
  const rsiIdx = (col) => col.rows.findIndex((r) => r.kind === "rsi");
  const at = (col, i) => { const b = col?.rows[i]?.base; return b ? b[b.length - 1] : null; };
  const f = (v) => (v == null || !Number.isFinite(v) ? "—" : v.toFixed(2));
  return (
    <div className="card" style={{ padding: 8 }}>
      <div className="row wrap" style={{ gap: 8, alignItems: "center" }}>
        <b>What-if price</b>
        <span className="small muted">Last stored close {lastClose?.toFixed(2)} on {analystDate(lastDate)}. Same date as that = replace the close; a later date = a new candle.</span>
      </div>
      <div className="row wrap" style={{ gap: 8, marginTop: 6, alignItems: "center" }}>
        <span className="small muted">Date</span><input type="date" value={date} min={lastDate} onChange={(e) => setDate(e.target.value || lastDate)} />
        <button className="btn sm" onClick={() => setDate(lastDate)} title="Use the last stored session (today's price)">Today's session</button>
        <button className="btn sm" onClick={() => setDate(nextWeekday(list.length ? list.at(-1).date : lastDate))} title="The next weekday after the last one entered">Next day</button>
        <span className="small muted">Close price</span>
        <input type="number" step="any" min="0" value={price} placeholder={lastClose?.toFixed(2)} style={{ width: 110 }} onChange={(e) => setPrice(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
        {ok && <span className="small muted">{chg(p)} vs last close</span>}
        <button className="btn sm primary" disabled={!ok} onClick={add}>Add</button>
        {list.length > 0 && <button className="btn sm" onClick={() => setList([])}>Reset</button>}
      </div>
      {list.length > 0 && <div className="row wrap" style={{ gap: 6, marginTop: 6 }}>
        {list.map((e) => <span key={e.date} className="badge">{analystDate(e.date)} · {e.close} ({chg(e.close)}) <a style={{ cursor: "pointer" }} title="Remove" onClick={() => setList(list.filter((x) => x.date !== e.date))}>✕</a></span>)}
      </div>}
      {wf?.ignored.length > 0 && <div className="note warn small">Dates before the last stored session are ignored (history is not rewritten): {wf.ignored.map((e) => analystDate(e.date)).join(", ")}.</div>}
      {to && wf?.applied.some((e) => e.date > to) && <div className="note warn small">The “To” date ({analystDate(to)}) cuts off prices after it; clear it to see them.</div>}
      {baseCols && columns && (
        <table className="tbl" style={{ marginTop: 8 }}>
          <thead><tr><th>Window</th><th>Close before</th><th>Close with price</th><th>Indicator</th><th>Before</th><th>With price</th></tr></thead>
          <tbody>
            {columns.map((c, ci) => { const ri = rsiIdx(c); const bc = baseCols[ci]; return (
              <tr key={ci}><td>{tfLabel(c.tf)}</td><td>{f(bc?.header?.close)}</td><td>{f(c.header?.close)}</td><td>{ri >= 0 ? c.rows[ri].label : ""}</td><td>{f(at(bc, ri))}</td><td>{f(at(c, ri))}</td></tr>); })}
          </tbody>
        </table>)}
      <div className="small muted" style={{ marginTop: 4 }}>Hypothetical: the stored data is never changed, and the charts, RSIs and averages on both windows are recalculated with the typed price. A price you add stays saved for this instrument (also after you open another chart and come back) until you edit or delete it, or the actual price for that day is in the stored data: then it is retired and the real close shows. Exchange holidays are not known here, so a weekday that is a holiday is still accepted.</div>
    </div>
  );
}
