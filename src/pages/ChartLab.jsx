// Chart lab (features 1.3-1.9, 4.4, 5.4, 6.8): one instrument with
//   chart styles   candles, Heikin-Ashi, line, Renko, Kagi, Point & Figure
//   overlays       EMA 20/50/200, MMA groups, support/resistance, compare line,
//                  busiest price levels (volume profile)
//   panes          volume, RSI, MACD
//   drawing        trend line, horizontal line, channel, text note (saved per stock)
//   explain        a plain-English read of the chart; ask the GQ Agent about it
//   export         PNG, PDF; notes saved next to the chart
// Everything shown is computed by the engine from stored prices.
import { newHoverRegistry, hoverSeries, hoverLine, hoverPick, fmtHover } from "../lib/chartHover.js";
import { TechnicalRatingPanel } from "../components/TechnicalRating.jsx";
import { SendChartButton } from "../components/SendToChat.jsx";
import { isHidden } from "../lib/features.js";
import { OhlcvLegend } from "../components/DataWindow.jsx";
import { reportHover } from "../lib/dataWindow.js";
import { useEffect, useMemo, useRef, useState } from "react";
import { createChart, CandlestickSeries, BarSeries, LineSeries, AreaSeries, BaselineSeries, HistogramSeries, createSeriesMarkers, LineStyle } from "lightweight-charts";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { navigate } from "../lib/router.js";
import { ChartLayoutToggle } from "../components/ChartLayoutToggle.jsx";
import { PageHead, Seg, Check, Loading, Badge, Empty } from "../components/ui.jsx";
import { InstrumentPicker, TfPicker } from "../components/pickers.jsx";
import { rowRankCmp } from "../../engine/turnover.js";
import { loadInstrument } from "../lib/series.js";
import { aggregate, emaStrict, rsi, macd } from "../../engine/indicators.js";
import { heikinAshi, supportResistance, renko, kagi, pointFigure, lineBreak, volumeProfile, fibonacci, valueArea, rangeBars, prevPeriodLevels, dataQuality } from "../../engine/chartTools.js";
import { chartPatterns } from "../../engine/patterns.js";
import { getDerivApi } from "../data/derivApi.js";
import { NSE_INDEX_UNDERLYINGS } from "../../engine/deriv/nse.js";
import { candlePatternsAt, CANDLE_PATTERNS } from "../../engine/candles.js";
import { describeChart } from "../../engine/chartRead.js";
import { usePersistent, uid } from "../lib/storage.js";
import { NoteBox } from "./Notes.jsx";
import { setAgentContext, openAgent } from "../components/AgentPanel.jsx";
import { downloadBlob } from "../lib/exporters.js";
import { cleanSeriesData } from "../components/TvChart.jsx";
import { QuickTicker } from "../components/QuickTicker.jsx";
import { useChartKeys } from "../lib/chartKeys.js";
import { useLastInstrument } from "../lib/instruments.js";
import { priceSeries } from "../lib/chartStyle.js";
import { Tabs } from "../components/ui.jsx";
import { StudiesPanel, FormulaPanel, DrawingsPanel, ProjectionPanel, ReplayPanel, SeasonalityPanel, TpoView, ConfluencePanel, EventsPanel, eventColor } from "../components/ChartLabPanels.jsx";
import { studyOverlays, drawingOverlays, formulaOverlays, projectionOverlays, indexAt } from "../lib/chartOverlays.js";
import { usePaneOrder } from "../lib/paneOrder.js";
import { useOverlayAll, overlayScale, usePanelMode } from "../lib/overlayPanes.js";
import { useLiveLine } from "../lib/livePrice.js";
import { syncLiveLines } from "../lib/liveLines.js";
import { useExchange } from "../lib/exchangePref.js";
import { ExchangePicker } from "../components/ExchangePicker.jsx";
import { DRAW_TOOLS, ANNOTATIONS, annotationShape, safeColor, shade, alertLevels } from "../../engine/drawings.js";
import { evalFormula } from "../../engine/formula.js";
import { alignFundamentals } from "../../engine/fundSeries.js";
// statement figures for formulas: a statement the chart cannot read must never take the chart down
const safeFund = (st, t) => { try { return alignFundamentals(st, t); } catch (e) { console.warn(`[chart lab] statement figures skipped: ${e.message}`); return {}; } };
import { loadStatements } from "../lib/fundLoad.js";
import { seasonality, seasonalOverlay } from "../../engine/seasonality.js";
import { rsc } from "../../engine/indicators.js";
import { alignCurrency, stockBenchmark } from "../lib/series.js";
import { useIndSettings, linesLabel, listLabel } from "../lib/indSettings.js";
import { IndicatorSettingsButton } from "../components/IndicatorSettings.jsx";
import { movingAverage } from "../../engine/studies.js";
import { confirmTwice } from "../lib/confirmTwice.js";
import { buildDrawingAlert, alertsFor, dropAlertsFor, undoLast, clearUnlocked } from "../../engine/drawingList.js";

const UP = "#16a34a", DOWN = "#dc2626";
const STYLES = [["candles", "Candles"], ["hollow", "Hollow candles"], ["bar", "Bars (OHLC)"], ["line", "Line"], ["area", "Area"], ["baseline", "Baseline"], ["ha", "Heikin-Ashi"], ["renko", "Renko"], ["rangebar", "Range bars"], ["kagi", "Kagi"], ["pnf", "Point & Figure"], ["linebreak", "Line Break (3)"], ["tpo", "Market profile"]];
const TIME_STYLES = new Set(["candles", "hollow", "ha", "line", "area", "baseline", "bar"]);
// Price scale (Chart Lab spec F): lightweight-charts PriceScaleMode 0 normal, 1 log, 2 percentage, 3 indexed to 100
const SCALES = [["linear", "Linear"], ["log", "Logarithmic"], ["pct", "Percentage"], ["idx100", "Indexed to 100"], ["inv", "Inverted"]];
const SCALE_MODE = { linear: 0, log: 1, pct: 2, idx100: 3, inv: 0 };
// Historical range presets per timeframe (spec B4); the choice is kept when the timeframe changes
const RANGES = { D: ["1M", "3M", "6M", "1Y", "2Y", "5Y"], W: ["6M", "1Y", "3Y", "5Y", "10Y"], M: ["1Y", "3Y", "5Y", "10Y", "20Y"], Q: ["3Y", "5Y", "10Y", "20Y"], H: ["5Y", "10Y", "20Y"], N: ["5Y", "10Y", "20Y"], Y: ["5Y", "10Y", "20Y"] };
const rangeFrom = (last, code) => { const m = code.match(/^(\d+)([MY])$/); if (!m) return null; const k = +m[1] * (m[2] === "Y" ? 12 : 1); const y = +last.slice(0, 4), mo = +last.slice(5, 7) - 1 - k; const yy = y + Math.floor(mo / 12), mm = ((mo % 12) + 12) % 12; return `${yy}-${String(mm + 1).padStart(2, "0")}-${last.slice(8, 10)}`; };
const TEMPLATE_KEYS = ["style", "ema", "sma", "mma", "sr", "vp", "vol", "rsi", "rscPane", "macd", "fib", "pat", "studies", "scale", "range", "prevHL"];
// a new account starts with plain candles and volume; every overlay is the user's own choice and is saved to the account (owner 2026-12-08)
const DEFAULT_VIEW = { tf: "D", style: "candles", ema: false, mma: true, sr: false, vp: false, vol: true, rsi: true, rscPane: true, macd: false, cmp: null, fib: false, pat: false, fo: false, studies: {} };

/** F&O underlying for a security (NSE stock symbol, or the index an NSE index contract tracks). */
function foUnderlying(sec) {
  if (!sec) return null;
  if (sec.universe === "india_stocks") return String(sec.symbol).replace(/-(EQ|BE|BZ|ST|SM)$/, "");
  if (sec.universe === "india_indices") { const e = Object.entries(NSE_INDEX_UNDERLYINGS).find(([, v]) => v.toUpperCase() === String(sec.symbol).toUpperCase()); return e ? e[0] : null; }
  return null;
}

function themeOpts() {
  const cs = getComputedStyle(document.documentElement);
  const v = (n) => cs.getPropertyValue(n).trim() || undefined;
  return { layout: { background: { color: "transparent" }, textColor: v("--chart-text"), fontFamily: v("--font"), fontSize: 11, attributionLogo: false, panes: { separatorColor: v("--line") } },
    grid: { vertLines: { color: v("--chart-grid") }, horzLines: { color: v("--chart-grid") } }, rightPriceScale: { borderColor: v("--line") }, timeScale: { borderColor: v("--line"), rightOffset: 6, minBarSpacing: 0.05, rightBarStaysOnScroll: true }, crosshair: { mode: 0 } };
}
const L = (time, vals) => { const out = []; for (let i = 0; i < time.length; i++) if (vals[i] != null && Number.isFinite(vals[i])) out.push({ time: time[i], value: vals[i] }); return out; };

export default function ChartLab({ route }) {
  const d = useData();
  const [lastInst, setLastInst] = useLastInstrument();
  // only the address picks the chart: Back to the plain Chart lab page shows the empty "pick an instrument" state, not the last stock
  const id = route.args[0] || null;
  const sec = d.secById.get(id);
  const exch = useExchange(sec);
  useEffect(() => { if (id && lastInst !== `s:${id}`) setLastInst(`s:${id}`); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [picking, setPicking] = useState(null);
  const [view, setView] = usePersistent("chartlab", DEFAULT_VIEW);
  const [ind] = useIndSettings();
  const v = { ...DEFAULT_VIEW, ...view };
  const set = (patch) => setView({ ...v, ...patch });
  // The comparison belongs to ONE chart. It used to be saved once and carried to every stock (a Sensex picked once stayed on
  // every chart). Now it is kept per instrument; with none picked no compare line is drawn and RSC-based studies use the
  // stock's own benchmark (BSE 500 for India, S&P 500 for the US, else its country index).
  const cmpSel = id ? (v.cmpBy || {})[id] || null : null;
  const setCmp = (r) => { const by = { ...(v.cmpBy || {}) }; if (r) by[id] = r; else delete by[id]; setView({ ...v, cmp: null, cmpBy: by }); };
  const defBench = useMemo(() => stockBenchmark(sec, d.secs), [sec, d.secs]);
  const rscRef = cmpSel || defBench;
  useChartKeys({ onTf: (tf) => set({ tf }), onSearch: (ch) => setPicking({ initial: ch }) });
  // a chart link shared in a chat opens on its own period (#/chart/<id>?tf=W)
  useEffect(() => { const t = route.query?.tf; if (t && /^[0-9]*[DWMQHNY]$/i.test(t) && t !== v.tf) set({ tf: t.toUpperCase() }); }, [route.query?.tf]); // eslint-disable-line react-hooks/exhaustive-deps
  // ... and on its own chart style (#/chart/<id>?style=ha), so the GQ agent can change the open chart
  // ... and on its own comparison (#/chart/<id>?cmp=s:<id> or cmp=i:<index key>), so a chart sent to a chat reopens as sent
  useEffect(() => {
    const c = route.query?.cmp; if (!c) return;
    const ref = c.startsWith("s:") ? { kind: "sec", id: c.slice(2) } : c.startsWith("i:") ? { kind: "index", key: c.slice(2), label: c.slice(2).replace(/\|/g, " ") } : c.startsWith("x:") ? { kind: "x", key: c.slice(2) } : null;
    if (ref && (cmpSel?.id !== ref.id || cmpSel?.key !== ref.key)) setCmp(ref);
  }, [route.query?.cmp]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const st = route.query?.style; if (st && STYLES.some((x) => x[0] === st) && st !== v.style) set({ style: st }); }, [route.query?.style]); // eslint-disable-line react-hooks/exhaustive-deps
  const [allDrawings, setAllDrawings] = usePersistent("drawings", {});
  const drawings = useMemo(() => allDrawings[id] || [], [allDrawings, id]);
  const setDrawings = (list) => setAllDrawings({ ...allDrawings, [id]: list });
  const [tool, setTool] = useState("none");
  const [moreInd, setMoreInd] = usePersistent("chartlab.moreInd", false);
  const [explain, setExplain] = useState(null);
  const chartRef = useRef(null);

  const { data, loading } = useAsync(async () => {
    if (!id) return null;
    const [inst, snap, cmp] = await Promise.all([loadInstrument(d.api, { kind: "sec", id }, d), d.api.snapshot(id), rscRef ? loadInstrument(d.api, rscRef, d).catch(() => null) : null]);
    if (cmp && !cmp.label) cmp.label = rscRef.label || d.secById.get(rscRef.id)?.symbol || rscRef.key;
    const aligned = inst && cmp ? await alignCurrency(d.api, inst, cmp) : null;
    return { inst, snap, cmp, aligned, picked: !!cmpSel };
  }, [id, rscRef?.id, rscRef?.key, exch.key]);

  const fullBars0 = useMemo(() => (data?.inst ? aggregate({ ...data.inst, volume: data.inst.volume || data.inst.close.map(() => 0) }, v.tf) : null), [data, v.tf]);
  // relative strength vs the "Compare with" series on these candles (formula name: rsc)
  const fullBars = useMemo(() => {
    if (!fullBars0 || !data?.aligned || !data?.cmp) return fullBars0;
    const r = rsc(data.inst.time, data.aligned.a, data.cmp.time, data.aligned.b, v.tf, ind.rscBase);
    const m = new Map(r.time.map((t, i) => [t, r.value[i]]));
    return { ...fullBars0, rsc: fullBars0.time.map((t) => m.get(t) ?? null) };
  }, [fullBars0, data, v.tf, ind.rscBase]);
  // bar replay: everything after the replay point is hidden
  const [replay, setReplay] = useState(null);
  useEffect(() => { setReplay(null); }, [id, v.tf]);
  useEffect(() => {
    if (!replay?.playing || !fullBars) return undefined;
    const h = setInterval(() => setReplay((r) => (r && r.playing ? (r.idx >= fullBars.time.length - 1 ? { ...r, playing: false } : { ...r, idx: r.idx + 1 }) : r)), 1000 / (replay.speed || 1));
    return () => clearInterval(h);
  }, [replay?.playing, replay?.speed, fullBars]);
  const bars = useMemo(() => {
    if (!fullBars || !replay) return fullBars;
    const k = replay.idx + 1, cut = (a) => (Array.isArray(a) ? a.slice(0, k) : a);
    return { ...fullBars, time: cut(fullBars.time), open: cut(fullBars.open), high: cut(fullBars.high), low: cut(fullBars.low), close: cut(fullBars.close), volume: cut(fullBars.volume), rsc: cut(fullBars.rsc) };
  }, [fullBars, replay?.idx]); // eslint-disable-line react-hooks/exhaustive-deps
  const [customs, setCustoms] = usePersistent("customIndicators", []);
  const [allProj, setAllProj] = usePersistent("projections", {});
  const projs = useMemo(() => allProj[id] || [], [allProj, id]);
  const setProjs = (list) => setAllProj({ ...allProj, [id]: list });
  const [seasonOn, setSeasonOn] = useState(false);
  // events typed in by the user (no calendar feed): per instrument, or on every chart
  const [allEvents, setAllEvents] = usePersistent("events", {});
  const events = useMemo(() => allEvents[id] || [], [allEvents, id]);
  const setEvents = (list) => setAllEvents({ ...allEvents, [id]: list });
  const everyEvents = useMemo(() => Object.values(allEvents).flat().filter((e) => e.all), [allEvents]);
  const [toolTab, setToolTab] = usePersistent("chartlab.toolTab", "studies");
  const [scan, setScan] = useState(null);
  const paneOrd = usePaneOrder("lab");
  const [overlayOn] = useOverlayAll();
  const liveLine = useLiveLine(sec);
  const { data: stmts } = useAsync(() => loadStatements(d, sec).catch(() => null), [sec?.id]);
  const overlays = useMemo(() => {
    if (!bars || !TIME_STYLES.has(v.style)) return null;
    const so = studyOverlays(bars, v.studies, v.tf), dw = drawingOverlays(bars, drawings), fo = formulaOverlays(stmts ? { ...bars, fund: safeFund(stmts, bars.time) } : bars, customs), pj = projectionOverlays(bars, projs, v.tf);
    const price = [...so.price, ...dw.price, ...fo.price, ...pj.price];
    if (seasonOn && data?.inst) {
      const s = seasonality(data.inst.time, data.inst.close);
      const y = bars.time.at(-1).slice(0, 4), i0 = bars.time.findIndex((t) => t >= `${y}-01-01`);
      if (s.path.length && i0 >= 0) price.push({ type: "line", data: seasonalOverlay(s.path, `${y}-01-01`, bars.close[Math.max(0, i0 - 1)]), options: { color: "#c084fc", lineWidth: 2, lineStyle: 2, title: `seasonal (${s.years}y avg)`, lastValueVisible: false, priceLineVisible: false } });
    }
    const evMarks = [...events, ...everyEvents.filter((e) => !events.some((x) => x.id === e.id))].filter((e) => e.date >= bars.time[0] && e.date <= bars.time.at(-1))
      .map((e) => ({ time: bars.time[indexAt(bars.time, e.date)], position: "aboveBar", shape: "circle", color: eventColor(e.kind), text: e.label.slice(0, 18) }));
    const markers = [...(so.markers || []), ...dw.markers, ...fo.markers, ...evMarks, ...(replay?.trades || []).map((t) => ({ time: t.date, position: t.side === "buy" ? "belowBar" : "aboveBar", shape: t.side === "buy" ? "arrowUp" : "arrowDown", color: t.side === "buy" ? "#16a34a" : "#dc2626", text: `${t.side} ${t.price.toFixed(2)}` }))];
    return { price, panes: paneOrd.apply([...so.panes, ...fo.panes]), markers, levels: [...so.levels, ...dw.levels, ...pj.levels], notes: [...so.notes, ...dw.notes], errors: fo.errors, projections: pj.results, paneMas: so.paneMas || [] };
  }, [bars, v.style, v.studies, v.tf, drawings, customs, projs, seasonOn, data, stmts, replay?.trades, events, everyEvents, paneOrd.saved]); // eslint-disable-line react-hooks/exhaustive-deps
  const levels = useMemo(() => (bars && v.sr ? supportResistance(bars, { lookback: ind.srLookback || (v.tf === "D" ? 250 : 150) }) : []), [bars, v.sr, v.tf, ind.srLookback]);
  const lastPatterns = useMemo(() => (bars ? candlePatternsAt(bars, bars.time.length - 1).map((p) => CANDLE_PATTERNS[p]) : []), [bars]);
  const fib = useMemo(() => (bars && v.fib ? fibonacci(bars, { lookback: ind.fibLookback || (v.tf === "D" ? 250 : 120), ratios: ind.fibRatios }) : null), [bars, v.fib, v.tf, ind.fibLookback, ind.fibRatios]);
  const patterns = useMemo(() => (bars && v.pat ? chartPatterns(bars) : []), [bars, v.pat]);
  const und = foUnderlying(sec);
  const foStats = useAsync(async () => { if (!und || !v.fo) return null; const h = await getDerivApi().history(und); return h?.at(-1) || null; }, [und, v.fo]);
  const foLevels = useMemo(() => { const s = foStats.data; if (!s) return []; return [["Call OI wall", s.callWall, "#dc2626"], ["Put OI wall", s.putWall, "#16a34a"], ["Max pain", s.maxPain, "#a78bfa"], ["Gamma flip (est.)", s.gammaFlip, "#f59e0b"]].filter((x) => x[1] > 0).map(([title, price, color]) => ({ title, price, color, asOf: s.date })); }, [foStats.data]);
  const instD = data?.inst || null;
  const prevHL = useMemo(() => (v.prevHL && instD ? prevPeriodLevels(instD).map((l) => ({ price: l.price, color: /high/.test(l.label) ? "#0ea5e9" : "#f97316", title: `${l.label} ${fmtHover(l.price)}` })) : []), [v.prevHL, instD]);
  const extraLines = useMemo(() => [...(fib ? fib.levels.map((l) => ({ price: l.price, color: l.kind === "extension" ? ind.colors.fibExtension : ind.colors.fibRetrace, title: `Fib ${(l.ratio * 100).toFixed(1)}%` })) : []), ...foLevels, ...prevHL], [fib, foLevels, prevHL, ind.colors.fibExtension, ind.colors.fibRetrace]);
  const quality = useMemo(() => (instD ? dataQuality(instD) : null), [instD]);
  const [templates, setTemplates] = usePersistent("chartlab.templates", []);
  const tplList = Array.isArray(templates) ? templates : [];

  useEffect(() => { if (sec) setAgentContext({ page: "chart", instrumentId: id, symbol: sec.symbol, name: sec.name, tf: v.tf, view: STYLES.find((s) => s[0] === v.style)?.[1] }); return () => setAgentContext(null); }, [id, sec, v.tf, v.style]);
  useEffect(() => { setExplain(null); }, [id, v.tf]);

  // an alert from a drawing: a one-instrument custom rule with the drawing's level(s) / line
  const [alertRules, setAlertRules] = usePersistent("alerts.rules", null);
  const [alertMsg, setAlertMsg] = useState(null);
  const alertFromDrawing = (dw, lv) => {
    if (dw.id && alertsFor(alertRules, dw.id).length) { setAlertMsg("This drawing already has an alert. Pause or remove it in the list."); return; }
    const rule = buildDrawingAlert(dw, lv, { id, symbol: sec.symbol, lastClose: bars.close.at(-1), lastTime: bars.time.at(-1), label: DRAW_TOOLS.find((x) => x.value === dw.type)?.label || dw.type, uid });
    if (!rule) { setAlertMsg("Nothing to alert on for this drawing."); return; }
    setAlertRules([...(alertRules || []), rule]);
    const n = rule.conditions.length;
    setAlertMsg(`Alert added: ${rule.name} (${n} level${n > 1 ? "s" : ""}; it fires when the close crosses ${n > 1 ? "any of them" : "it"}, once each time it does). It is linked to the drawing: removing the drawing removes it. Manage it under Alerts → Combination alerts.`);
  };
  const [alertOnDraw, setAlertOnDraw] = usePersistent("chartlab.alertOnDraw", false);
  const addDrawing = (dw) => {
    const nd = { id: uid(), ...dw };
    setDrawings([...drawings, nd]);
    if (!alertOnDraw || !bars?.time?.length) return;
    const last = bars.time.length - 1, pt = (p) => p && { i: indexAt(bars.time, p.time), price: p.price };
    const lv = nd.type === "trend" || nd.type === "channel" ? "line" : alertLevels({ ...nd, a: pt(nd.a), b: pt(nd.b), c: pt(nd.c) }, last);
    if (lv === "line" || lv.length) alertFromDrawing(nd, lv);
  };
  // practice order at the latest stored close (the practice portfolio)
  const [paper, setPaper] = usePersistent("paper", { cash: 100000, start: 100000, trades: [], createdAt: new Date().toISOString() });
  const practice = (side) => {
    const r = d.rowById.get(id), n = Math.floor(+prompt(`${side === "buy" ? "Buy" : "Sell"} how many ${sec.symbol} shares at the latest close?`, "10"));
    if (!r?.flat?.closeUsd || !(n > 0)) return;
    const held = paper.trades.filter((t) => t.id === id).reduce((q, t) => q + (t.side === "buy" ? t.qty : -t.qty), 0);
    if (side === "buy" && n * r.flat.closeUsd > paper.cash) { alert("Not enough practice cash."); return; }
    if (side === "sell" && n > held) { alert(`You hold ${held} practice shares.`); return; }
    setPaper({ ...paper, cash: paper.cash + (side === "buy" ? -1 : 1) * n * r.flat.closeUsd, trades: [...paper.trades, { tid: uid(), id, side, qty: n, priceUsd: r.flat.closeUsd, priceLocal: r.flat.close, date: d.info.asOf, at: new Date().toISOString() }] });
    setAlertMsg(`Practice ${side} of ${n} ${sec.symbol} recorded at ${r.flat.close}. See Practice portfolio.`);
  };
  if (!sec) return <div className="stack"><PageHead title="Chart lab" sub="Pick an instrument to chart." /><InstrumentPicker secOnly value={null} onChange={(r) => r.kind === "sec" && navigate(`chart/${r.id}`)} placeholder="Search stock…" width={260} /></div>;
  const timeStyle = TIME_STYLES.has(v.style);
  const extrasOn = !!(v.sr || v.vp || v.fib || v.pat || v.fo || v.macd);

  const doExplain = () => {
    if (!data?.snap || !data?.inst) return;
    const tfs = [...new Set([v.tf, "D", "W", "M"].filter((t) => data.snap.snap.tf[t]))].slice(0, 3);
    setExplain(describeChart({ sec, snap: data.snap.snap, bars: data.inst, tfs, mode: STYLES.find((s) => s[0] === v.style)?.[1] }));
  };
  const png = () => {
    const c = chartRef.current?.takeScreenshot?.();
    if (!c) return;
    c.toBlob((b) => downloadBlob(b, `${sec.symbol}_${v.tf}_${bars?.time.at(-1)}.png`));
  };
  const shareLink = () => {
    const c = cmpSel, q = new URLSearchParams({ tf: v.tf, style: v.style });
    if (c) q.set("cmp", c.kind === "sec" ? `s:${c.id}` : c.kind === "index" ? `i:${c.key}` : c.kind === "x" ? `x:${c.key}` : "");
    if (!q.get("cmp")) q.delete("cmp");
    return `#/chart/${id}?${q}`;
  };
  const shareBlob = () => new Promise((res) => { const c = chartRef.current?.takeScreenshot?.(); if (!c) return res(null); c.toBlob(res, "image/png"); });
  const pdf = async () => {
    const c = chartRef.current?.takeScreenshot?.();
    if (!c) return;
    const { jsPDF } = await import("jspdf");
    const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
    const W = doc.internal.pageSize.getWidth();
    doc.setFontSize(14); doc.text(`${sec.symbol} · ${sec.name}`, 30, 32);
    doc.setFontSize(9); doc.text(`${sec.country} · ${sec.sector} · ${v.tf} · ${STYLES.find((s) => s[0] === v.style)?.[1]} · data to ${bars?.time.at(-1)} · GQ Technical Analysis`, 30, 46);
    const ratio = c.height / c.width, w = W - 60;
    doc.addImage(c.toDataURL("image/png"), "PNG", 30, 56, w, w * ratio);
    const ex = explain || describeChart({ sec, snap: data.snap.snap, bars: data.inst, tfs: [v.tf], mode: null });
    const lines = doc.splitTextToSize(ex.lines.join("\n\n"), w);
    doc.addPage(); doc.setFontSize(11); doc.text("What the chart shows", 30, 32); doc.setFontSize(9); doc.text(lines, 30, 50);
    doc.text(ex.note, 30, doc.internal.pageSize.getHeight() - 24);
    doc.save(`${sec.symbol}_${v.tf}_${bars?.time.at(-1)}.pdf`);
  };

  return (
    <div className="stack">
      {picking && <QuickTicker initial={picking.initial} secOnly onClose={() => setPicking(null)} onPick={(r) => navigate(`chart/${r.id}`)} />}
      <PageHead title={`${sec.symbol} · ${sec.name}`} sub={`${sec.country} · ${sec.sector}${sec.assetClass !== "Stock" ? ` · ${sec.assetClass}` : ""} · chart lab: styles, levels, drawings, compare and a plain-English read`}>
        <InstrumentPicker secOnly value={{ label: `${sec.symbol} · ${sec.name}` }} onChange={(r) => r.kind === "sec" && navigate(`chart/${r.id}`)} width={240} />
        <a className="btn sm" href={`#/stock/${id}`}>Stock page</a>
      </PageHead>
      <div className="card tight">
        <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
          <TfPicker value={v.tf} onChange={(tf) => set({ tf })} />
          <Seg value={v.style} options={STYLES.map(([value, label]) => ({ value, label }))} onChange={(style) => set({ style })} />
        </div>
        <div className="row" style={{ flexWrap: "wrap", gap: 8, marginTop: 6 }}>
          <label className="lbl-ctl small">Scale <select className="input sm" value={v.scale || "linear"} onChange={(e) => set({ scale: e.target.value })}>{SCALES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <span className="small muted">Range</span>
          <Seg value={v.range && !v.range.startsWith("c:") ? v.range : v.range ? "custom" : "max"} options={[...(RANGES[v.tf.replace(/^\d+/, "").slice(-1)] || RANGES.D).map((x) => ({ value: x, label: x })), { value: "max", label: "Max" }, { value: "custom", label: "Custom" }]}
            onChange={(r) => set({ range: r === "max" ? null : r === "custom" ? `c:${v.rangeFrom || bars?.time?.[Math.max(0, (bars?.time?.length || 1) - 250)] || ""}` : r })} />
          {v.range?.startsWith("c:") && <>
            <input className="input sm" type="date" value={v.range.slice(2, 12)} onChange={(e) => set({ range: `c:${e.target.value}${v.range.slice(12)}`, rangeFrom: e.target.value })} title="From" />
            <input className="input sm" type="date" value={v.range.slice(13) || ""} onChange={(e) => set({ range: `c:${v.range.slice(2, 12)}|${e.target.value}` })} title="To (blank = latest)" />
          </>}
          <span className="sep" />
          <label className="lbl-ctl small">Template <select className="input sm" value="" onChange={(e) => { const tp = tplList.find((x) => x.id === e.target.value); if (tp) set(Object.fromEntries(TEMPLATE_KEYS.filter((k) => tp.view?.[k] != null || DEFAULT_VIEW[k] === undefined || DEFAULT_VIEW[k] === null).map((k) => [k, tp.view?.[k] != null ? JSON.parse(JSON.stringify(tp.view[k])) : DEFAULT_VIEW[k] ?? null]))); }}>
            <option value="">{tplList.length ? "Apply a saved template…" : "No templates yet"}</option>
            {tplList.map((tp) => <option key={tp.id} value={tp.id}>{tp.name}</option>)}
          </select></label>
          <button className="btn sm ghost" title="Save the chart type, indicators, panes, scale and range as a template (the instrument is not part of it)" onClick={() => { const nm = prompt("Template name", `${STYLES.find((x) => x[0] === v.style)?.[1] || "Chart"} · ${v.tf}`); if (!nm) return; const view = Object.fromEntries(TEMPLATE_KEYS.map((k) => [k, v[k] ?? null])); setTemplates([...tplList.filter((x) => x.name !== nm), { id: uid(), name: nm.slice(0, 60), view, at: new Date().toISOString() }]); }}>Save As Template</button>
          {tplList.length > 0 && <button className="btn sm ghost" title="Delete a saved template" onClick={() => { const nm = prompt(`Delete which template? (${tplList.map((x) => x.name).join(", ")})`); if (nm) setTemplates(tplList.filter((x) => x.name !== nm)); }}>Delete Template</button>}
        </div>
        <ChartLayoutToggle value={1} onChange={(n) => n > 1 && navigate("tiles", { inst: `s:${id}`, cols: n, tf: v.tf })} />
        <div className="row cl-ind" style={{ flexWrap: "wrap", gap: 8, marginTop: 6 }}>
          <span className="small muted">Indicators</span>
          <Check checked={v.ema} onChange={(x) => set({ ema: x })}>{linesLabel(ind.lines.filter((l) => !l.off))}</Check>
          <Check checked={!!v.sma} onChange={(x) => set({ sma: x })}>SMA {ind.lines.filter((l) => !l.off).map((l) => l.n).join(" / ")} (dashed)</Check>
          <Check checked={v.rsi} onChange={(x) => set({ rsi: x })}>RSI</Check>
          <Check checked={v.mma} onChange={(x) => set({ mma: x })}>MMA {listLabel(ind.mmaShort)} | {listLabel(ind.mmaLong)}</Check>
          <Check checked={v.vol} onChange={(x) => set({ vol: x })}>Volume</Check>
          <button className={`btn sm ${moreInd || extrasOn ? "" : "ghost"}`} onClick={() => setMoreInd(!moreInd)} title="Key levels, volume profile, Fibonacci, patterns, RSC, MACD and the indicator settings">{moreInd ? "Fewer ▴" : `More${extrasOn ? " (on)" : ""} ▾`}</button>
          {(moreInd || extrasOn) && <>
            <span className="sep" />
            <Check checked={v.sr} onChange={(x) => set({ sr: x })}>Key levels</Check>
            <Check checked={v.vp} onChange={(x) => set({ vp: x })}>Volume profile (visible range)</Check>
            <Check checked={v.fib} onChange={(x) => set({ fib: x })}>Fibonacci</Check>
            <Check checked={!!v.prevHL} onChange={(x) => set({ prevHL: x })}>Prev day / week / month high-low</Check>
            <Check checked={v.pat} onChange={(x) => set({ pat: x })}>Chart patterns</Check>
            {und && <Check checked={v.fo} onChange={(x) => set({ fo: x })}>F&O levels</Check>}
            <Check checked={v.rscPane} onChange={(x) => set({ rscPane: x })}>RSC</Check>
            {v.rscPane && <><span className="small muted">vs</span><InstrumentPicker value={cmpSel || defBench} onChange={(r) => setCmp(r)} width={200} placeholder="RSC base…" /></>}
            <Check checked={v.macd} onChange={(x) => set({ macd: x })}>MACD</Check>
            <IndicatorSettingsButton />
          </>}
        </div>
        <div className="row" style={{ flexWrap: "wrap", gap: 8, marginTop: 8 }}>
          <span className="small muted">Compare with</span>
          <InstrumentPicker value={cmpSel} onChange={(r) => setCmp(r)} width={220} placeholder="Index or stock…" />
          {cmpSel && <button className="btn sm ghost" onClick={() => setCmp(null)}>✕</button>}
          <button className="btn sm" onClick={() => setCmp(defBench)} title="BSE 500 for India, S&P 500 for the US, else the country index">vs {defBench?.label?.split(" (")[0] || "its market"}</button>
          <span className="sep" />
          <span className="small muted">Draw</span>
          <select className="input sm" value={tool} onChange={(e) => setTool(e.target.value)} title="Drawing tools (saved for this instrument)">
            <option value="none">Off</option>
            {DRAW_TOOLS.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
          </select>
          <Check checked={!!alertOnDraw} onChange={setAlertOnDraw}>Alert on what I draw</Check>
          {drawings.length > 0 && <button className="btn sm ghost" onClick={() => { const nx = undoLast(drawings), gone = drawings.find((x) => !nx.includes(x)); setDrawings(nx); if (gone && alertsFor(alertRules, gone.id).length) setAlertRules(dropAlertsFor(alertRules || [], gone.id)); }} title="Undo last drawing (locked ones stay)">↶</button>}
          {drawings.length > 0 && <button className="btn sm ghost" onClick={() => { if (!confirmTwice("Remove every drawing on this chart that is not locked?")) return; const nx = clearUnlocked(drawings); const gone = drawings.filter((x) => !nx.includes(x)); if (gone.some((g) => alertsFor(alertRules, g.id).length)) setAlertRules(gone.reduce((r, g) => dropAlertsFor(r, g.id), alertRules || [])); setDrawings(nx); }}>Clear</button>}
          <span className="sep" />
          <button className="btn sm primary" onClick={doExplain}>Explain this chart</button>
          <button className="btn sm" onClick={() => openAgent(`Read the ${v.tf === "W" ? "weekly" : v.tf === "M" ? "monthly" : "daily"} chart of ${sec.symbol} and explain what it shows`, { page: "chart", instrumentId: id, symbol: sec.symbol, tf: v.tf })}>Ask GQ Agent</button>
          <button className="btn sm" style={{ color: "#16a34a" }} onClick={() => practice("buy")} title="Practice portfolio: buy at the latest close">Practice buy</button>
          <button className="btn sm" style={{ color: "#dc2626" }} onClick={() => practice("sell")} title="Practice portfolio: sell at the latest close">Practice sell</button>
          <button className="btn sm" onClick={png}>PNG</button>
          <SendChartButton title={`${sec.symbol}${cmpSel ? ` vs ${(cmpSel.label || cmpSel.key || "").split(" · ")[0]}` : ""} · ${v.tf}`} getBlob={shareBlob} link={shareLink} />
          <button className="btn sm" onClick={pdf}>PDF</button>
        </div>
        {tool !== "none" && !timeStyle && <div className="note small" style={{ marginTop: 6 }}>Drawings work on Candles, Heikin-Ashi and Line.</div>}
        {tool !== "none" && timeStyle && <div className="small muted" style={{ marginTop: 6 }}>{({ trend: "Click two points.", hline: "Click a price.", channel: "Click two points for the line, then a third for the parallel.", note: "Click where the note goes.", rect: "Click two opposite corners; you then pick the colour, shading and an optional label.", ellipse: "Click two opposite corners of the oval.", arrow: "Click the tail, then the point the arrow aims at.", timeband: "Click the start and the end candle of the period to shade (e.g. a milestone or event).", callout: "Click where the callout goes; you then pick its text, background and text colour.",
          fib: "Click the start and the end of the move.", fibext: "Click the start and end of the move, then the point to project from.", fibfan: "Click the start and end of the move.", fibarc: "Click the start and end of the move.", fibtime: "Click two candles: their distance is the time unit.",
          pitchfork: "Click the handle, then the two reaction points.", schiff: "Click the handle, then the two reaction points.", modschiff: "Click the handle, then the two reaction points.",
          gannfan: "Click the origin, then a point that sets the 1x1.", ganngrid: "Click two points: span and slope of the grid.", rr: "Click entry, then stop, then target.", measure: "Click the start and the end: return, CAGR, dates and prices appear on the chart and under Drawings (change either date there).",
          avwap: "Click the candle to anchor the VWAP on.", avp: "Click the candle the volume profile starts from." })[tool]}</div>}
      </div>
      <ExchangePicker sec={sec} ex={exch} inst={data?.inst} />
      {loading || !bars ? <Loading what="prices" /> : v.style === "tpo" ? <div className="card"><TpoView bars={bars} /></div> : (
        <div className="card" style={{ padding: 6, position: "relative" }}>
          <ChartCanvas live={liveLine} key={`${id}|${v.style}`} name={exch.india && exch.chosen ? `${sec.symbol} · ${exch.chosen}` : sec.symbol} bars={bars} v={v} levels={levels} extraLines={extraLines} patterns={patterns} cmp={data.picked ? data.cmp : null} rscLabel={data.cmp?.label || null} drawings={timeStyle ? drawings.filter((x) => !x.hidden) : []} tool={timeStyle ? tool : "none"}
            onDraw={addDrawing} onChart={(c) => { chartRef.current = c; }} extra={overlays} />
          {overlays?.errors?.length > 0 && <div className="note warn small">{overlays.errors.join(" · ")}</div>}
          {!overlayOn && (overlays?.panes?.length || 0) >= 2 && <div className="row small" style={{ gap: 6, flexWrap: "wrap", marginTop: 4 }} title="Move an indicator pane up or down; the indicators and their settings stay as they are">
            <span className="muted">Pane order (top to bottom)</span>
            {overlays.panes.map((pn, i, all) => { const mv = paneOrd.mover(all, i); return (
              <span key={pn.key} className="badge" style={{ display: "inline-flex", gap: 4, alignItems: "center" }}>{i + 1}. {String(pn.title || pn.key).slice(0, 28)}
                <a style={{ cursor: mv.canUp ? "pointer" : "default", opacity: mv.canUp ? 1 : .3 }} title="Move up" onClick={() => mv.canUp && mv.up()}>▲</a>
                <a style={{ cursor: mv.canDown ? "pointer" : "default", opacity: mv.canDown ? 1 : .3 }} title="Move down" onClick={() => mv.canDown && mv.down()}>▼</a></span>); })}
            {paneOrd.arranged && <button className="btn sm ghost" onClick={paneOrd.reset} title="Back to the default order">Reset order</button>}
          </div>}
          {replay && <div className="note small">Replay: candles after {bars.time.at(-1)} are hidden.</div>}
          <div className="row small" style={{ gap: 8, marginTop: 4, flexWrap: "wrap" }}>
            <span className="muted">{bars.time.length} candles · {bars.time[0]} → {bars.time.at(-1)} · Home / End = first / latest candle</span>
            {quality && (quality.ok ? <Badge kind="g" title="No missing prices, high-below-low, out-of-range open/close, negative volume, duplicate dates, stale runs or one-day jumps of 40%+ in the daily data">Data check: OK</Badge>
              : <Badge kind="r" title={quality.issues.slice(0, 12).map((x) => `${x.date}: ${x.text}`).join("\n")}>Data check: {Object.entries(quality.counts).map(([k, n]) => `${n} ${k}`).join(", ")}</Badge>)}
            {lastPatterns.filter((p) => p.dir !== 0).map((p) => <Badge key={p.label} kind={p.dir > 0 ? "g" : "r"}>{p.label}</Badge>)}
            {levels.map((l) => <Badge key={l.kind + l.price} kind={l.kind === "support" ? "g" : "r"}>{l.kind} {l.price.toFixed(2)} · {l.touches}×</Badge>)}
            {patterns.map((p) => <Badge key={p.key} kind={p.dir > 0 ? "g" : p.dir < 0 ? "r" : ""} title={`${p.start} → ${p.end}${p.level ? ` · level ${p.level.toFixed(2)}` : ""}${p.target ? ` · measured move ${p.target.toFixed(2)}` : ""}`}>{p.label} · {p.status}</Badge>)}
            {foLevels.length > 0 && <span className="muted">F&O levels from the {foLevels[0].asOf} session (OI walls and max pain are exchange OI; gamma flip is a model estimate)</span>}
            {fib && <span className="muted">Fibonacci: {fib.note}</span>}
            {cmpSel && <span className="muted">Compare line rebased to {sec.symbol}'s first close in view</span>}
          </div>
        </div>
      )}
      {explain && (
        <div className="card brief">
          <div className="row" style={{ justifyContent: "space-between" }}><h3>What the chart shows · data to {explain.asOf}</h3><button className="btn sm ghost" onClick={() => setExplain(null)}>✕</button></div>
          {explain.lines.map((l, i) => <p key={i}>{l}</p>)}
          <div className="small muted">{explain.note}</div>
        </div>
      )}
      {fullBars && v.style !== "tpo" && (
        <div className="card">
          <Tabs value={toolTab} onChange={setToolTab} tabs={[{ value: "studies", label: "Indicators" }, { value: "formula", label: `My formulas (${customs.length})` }, { value: "draw", label: `Drawings (${drawings.length})` },
            { value: "proj", label: `Projections (${projs.length})` }, { value: "replay", label: replay ? "Replay ●" : "Replay & practice" }, { value: "season", label: "Seasonality" }, { value: "rating", label: "Technical rating" }, { value: "conf", label: "Confluence" }, ...(isHidden("chartEvents") ? [] : [{ value: "events", label: `Events (${events.length})` }])]} />
          <div style={{ marginTop: 8 }}>
            {toolTab === "studies" && <StudiesPanel studies={v.studies} onChange={(studies) => set({ studies })} />}
            {toolTab === "formula" && <FormulaPanel list={customs} setList={setCustoms} onScan={(f) => setScan({ f })} />}
            {toolTab === "draw" && <DrawingsPanel drawings={drawings} setDrawings={setDrawings} bars={fullBars} sec={sec} notes={overlays?.notes || []} onAlert={alertFromDrawing} alertRules={alertRules || []} setAlertRules={setAlertRules} />}
            {toolTab === "proj" && <ProjectionPanel list={projs} setList={setProjs} results={overlays?.projections} bars={fullBars} tf={v.tf} onAlert={alertFromDrawing} shareId={id} shareTitle={`Projections on ${sec?.symbol || id}`} />}
            {toolTab === "replay" && <ReplayPanel replay={replay} setReplay={setReplay} fullBars={fullBars} sec={sec} />}
            {toolTab === "rating" && <TechnicalRatingPanel daily={data?.inst} />}
            {toolTab === "conf" && <ConfluencePanel snap={data?.snap} />}
            {toolTab === "events" && !isHidden("chartEvents") && <EventsPanel list={events} setList={setEvents} />}
            {toolTab === "season" && <SeasonalityPanel daily={data?.inst} overlay={seasonOn} setOverlay={setSeasonOn} />}
          </div>
          {alertMsg && <div className="note small" style={{ marginTop: 6 }}>{alertMsg}</div>}
        </div>
      )}
      {scan && <FormulaScan f={scan.f} onClose={() => setScan(null)} />}
      <div className="card"><h3>Notes on {sec.symbol}</h3><NoteBox target={`sec:${id}`} label={sec.symbol} /></div>
    </div>
  );
}

/** The chart itself. Re-created when the instrument or style changes; series are rebuilt on option changes. */
function ChartCanvas({ live = null, name = "", bars, v, levels, extraLines = [], patterns = [], cmp, rscLabel = null, drawings, tool, onDraw, onChart, extra = null }) {
  const [ind] = useIndSettings();
  const el = useRef(null), chartRef = useRef(null), mainRef = useRef(null), seriesRef = useRef([]), pending = useRef([]), regRef = useRef(newHoverRegistry()), cmpRef = useRef(null), baseRef = useRef(null);
  const [hover, setHover] = useState(null);
  const toolRef = useRef(tool), onDrawRef = useRef(onDraw), srcRef = useRef(null);
  const src = useMemo(() => ({ name, tf: v.tf, bars }), [name, v.tf, bars]);
  useEffect(() => { toolRef.current = tool; onDrawRef.current = onDraw; srcRef.current = src; });
  const [vpBars, setVpBars] = useState([]);
  const [vpInfo, setVpInfo] = useState(null);
  const [boxes, setBoxes] = useState([]);
  const [shapes, setShapes] = useState([]);
  const [overlayOn] = useOverlayAll();
  const [paneLabels, setPaneLabels] = useState([]);
  const timeStyle = TIME_STYLES.has(v.style);
  const wantMa = (src) => (extra?.paneMas || []).some((m) => m.src === src); // an average of RSI / RSC needs that pane, and is drawn on it
  const showRsi = v.rsi || wantMa("rsi"), showRsc = v.rscPane || wantMa("rsc");
  const [panelMode] = usePanelMode();
  const rscHas = timeStyle && Array.isArray(bars?.rsc) && bars.rsc.some((x) => Number.isFinite(x));
  const indPanes = [showRsi, showRsc && rscHas, v.macd && timeStyle, ...(timeStyle ? (extra?.panes || []).filter((p) => !p.overlay).map((p) => (p.own ? "own" : true)) : [])].filter(Boolean);
  const ownN = indPanes.filter((x) => x === "own").length, poolN = indPanes.length - ownN;
  const panes = (v.vol && timeStyle ? 1 : 0) + ownN + (panelMode === "separate" ? poolN : poolN ? 1 : 0);
  const height = 460 + panes * 190;

  useEffect(() => {
    const chart = createChart(el.current, { ...themeOpts(), autoSize: true, height });
    if (typeof window !== "undefined" && window.__GQ_TEST_CHARTS) window.__GQ_TEST_CHARTS.push(chart); // headless tests only
    chartRef.current = chart;
    onChart?.(chart);
    if (!timeStyle) chart.applyOptions({ timeScale: { visible: false }, localization: { timeFormatter: () => "" } });
    const mo = new MutationObserver(() => { try { chart.applyOptions(themeOpts()); } catch { /* removed */ } });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const onClick = (p) => {
      const t = toolRef.current;
      if (t === "none" || !p.point || p.time == null || !mainRef.current) return;
      const price = mainRef.current.coordinateToPrice(p.point.y);
      if (price == null) return;
      const pt = { time: p.time, price: +price.toFixed(4) };
      if (t === "hline") return onDrawRef.current({ type: "hline", a: pt });
      if (t === "note") { const text = prompt("Note text"); if (text) onDrawRef.current({ type: "note", a: pt, text: text.slice(0, 60) }); return; }
      if (t === "callout") {
        const text = prompt("Callout text"); if (!text) return;
        const bg = prompt("Background colour (name or #hex)", "#facc15") || "#facc15", fg = prompt("Text colour (name or #hex)", "#111827") || "#111827";
        onDrawRef.current({ type: "callout", a: pt, text: text.slice(0, 120), bg, fg }); return;
      }
      const need = DRAW_TOOLS.find((x) => x.value === t)?.clicks || 2;
      if (need === 1) return onDrawRef.current({ type: t, a: pt });
      pending.current.push(pt);
      if (pending.current.length >= need) { const [a, b, c] = pending.current; pending.current = [];
        if (ANNOTATIONS.includes(t)) {
          if (t !== "arrow" && a.time === b.time) return;
          const def = { rect: "#16a34a", ellipse: "#2563eb", arrow: "#dc2626", timeband: "#f59e0b" }[t];
          const color = safeColor(prompt("Colour (name or #hex)", def), def);
          const o = { type: t, a, b, color };
          if (t === "arrow") { o.width = Math.min(8, Math.max(1, parseInt(prompt("Thickness 1-8", "2"), 10) || 2)); const tx = prompt("Label (optional)", ""); if (tx) o.text = tx.slice(0, 60); }
          else {
            o.fill = safeColor(prompt("Shading colour (name or #hex)", color), color); o.opacity = shade(prompt("Shading strength 0-100 %", "25"), 0.25);
            const tx = prompt(t === "timeband" ? "Label, e.g. the event (optional)" : "Label (optional)", ""); if (tx) o.text = tx.slice(0, 60);
          }
          return onDrawRef.current(o);
        }
        if (a.time !== b.time || need === 3) onDrawRef.current({ type: t, a, b, c }); }
    };
    // a quick second click arrives as a double-click, not a click
    chart.subscribeCrosshairMove((p) => { if (srcRef.current) reportHover(srcRef.current, p?.time ?? null); });
    chart.subscribeCrosshairMove((p) => setHover(hoverPick(chart, p, regRef.current, el.current, 9)));
    chart.subscribeClick(onClick);
    chart.subscribeDblClick(onClick);
    return () => { mo.disconnect(); try { chart.remove(); } catch { /* already removed */ } chartRef.current = null; onChart?.(null); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { pending.current = []; }, [tool]);
  const liveRef = useRef({});
  useEffect(() => { syncLiveLines(liveRef.current, mainRef.current, live, { up: ind.colors?.up, down: ind.colors?.down }); }); // live price and previous close, updated in place (list 44e)
  useEffect(() => { chartRef.current?.applyOptions({ height }); }, [height]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const C = ind.colors, UP = C.up, DOWN = C.down;
    for (const s of seriesRef.current) { try { chart.removeSeries(s); } catch { /* gone */ } }
    seriesRef.current = [];
    const reg = newHoverRegistry();
    regRef.current = reg;
    cmpRef.current = null; baseRef.current = null;
    try {
    // names and levels are not printed on the price axis; they show next to the pointer on hover (owner 2026-12-08)
    // where = a pane number, or { pane, sid } for an indicator drawn ON the price chart on its own invisible scale (one chart for everything)
    const add = (type, raw, opts0 = {}, where = 0) => {
      const P = typeof where === "object" ? where : { pane: where, sid: null }, pane = P.pane;
      const opts = P.sid ? { ...opts0, lastValueVisible: false, priceScaleId: P.sid } : opts0;
      const data = cleanSeriesData(raw);
      if (!data.length) return null;
      let s = null;
      const primary = opts.lastValueVisible === true;
      try { s = chart.addSeries(type, { priceLineVisible: false, lastValueVisible: false, ...opts, title: "" }, pane); s.setData(data); if (P.sid) s.priceScale().applyOptions(overlayScale(type === HistogramSeries ? "histogram" : "line")); }
      catch (e) { console.warn(`[chart lab] a series was skipped: ${e.message}`); if (s) { try { chart.removeSeries(s); } catch { /* not added */ } } return null; }
      if (opts.title && (!primary || pane > 0)) hoverSeries(reg, s, opts.title, opts.color, pane);
      seriesRef.current.push(s); return s;
    };
    const overlay = overlayOn && timeStyle;
    let ovN = 0;
    // "shared" (default): every indicator without a panel of its own lands in ONE panel under the price, the first on the visible
    // scale, each further one on its own hidden scale, so they overlap with exact shapes (owner, 21 Dec 2026)
    let sharedPane = null;
    const openPane = (name, force, own) => {
      if (overlay || (force && timeStyle)) return { pane: 0, sid: `ov${ovN++}` };
      if (panelMode === "shared" && !own) {
        if (sharedPane == null) { pane++; sharedPane = pane; paneNames[pane] = name; return { pane, sid: null, shared: true }; }
        paneNames[sharedPane] = `${paneNames[sharedPane]} · ${name}`;
        return { pane: sharedPane, sid: `ov${ovN++}`, shared: true };
      }
      pane++; paneNames[pane] = name; return { pane, sid: null };
    };
    const level = (s, o, where = 0) => { const pane = typeof where === "object" ? where.pane : where; if (!s || !Number.isFinite(o.price)) return; s.createPriceLine({ ...o, axisLabelVisible: false, title: "" }); hoverLine(reg, s, o.price, o.title || `level ${fmtHover(o.price)}`, o.color, pane); };
    const t = bars.time;
    let main = null, pane = 0;
    const paneNames = { 0: null };

    if (timeStyle) {
      const src = v.style === "ha" ? heikinAshi(bars) : bars;
      main = v.style === "line"
        ? add(LineSeries, priceSeries(t, bars, "line", { up: C.priceLine, down: C.priceLine }).data, { color: C.priceLine, lineWidth: 2, lastValueVisible: true })
        : v.style === "area" ? add(AreaSeries, L(t, bars.close), { lineColor: C.priceLine, topColor: `${C.priceLine}55`, bottomColor: `${C.priceLine}05`, lineWidth: 2, lastValueVisible: true })
        : v.style === "baseline" ? (() => { const b0 = bars.close[Math.max(0, t.length - 400)]; const sb = add(BaselineSeries, L(t, bars.close), { baseValue: { type: "price", price: b0 }, topLineColor: UP, bottomLineColor: DOWN, topFillColor1: `${UP}44`, topFillColor2: `${UP}05`, bottomFillColor1: `${DOWN}05`, bottomFillColor2: `${DOWN}44`, lineWidth: 2, lastValueVisible: true }); baseRef.current = sb ? { s: sb, close: bars.close } : null; return sb; })()
        : v.style === "hollow" ? add(CandlestickSeries, t.map((x, i) => ({ time: x, open: src.open[i], high: src.high[i], low: src.low[i], close: src.close[i] })), { upColor: "rgba(0,0,0,0)", downColor: DOWN, borderVisible: true, borderUpColor: UP, borderDownColor: DOWN, wickUpColor: UP, wickDownColor: DOWN, lastValueVisible: true })
        : v.style === "bar" ? add(BarSeries, t.map((x, i) => ({ time: x, open: src.open[i], high: src.high[i], low: src.low[i], close: src.close[i] })), { upColor: UP, downColor: DOWN, lastValueVisible: true })
        : add(CandlestickSeries, t.map((x, i) => ({ time: x, open: src.open[i], high: src.high[i], low: src.low[i], close: src.close[i] })), { upColor: UP, downColor: DOWN, borderVisible: false, wickUpColor: UP, wickDownColor: DOWN, lastValueVisible: true });
      if (v.ema) ind.lines.filter((l) => !l.off).forEach((l) => add(LineSeries, L(t, movingAverage(l.kind, bars.close, l.n)), { color: l.color, lineWidth: 1, title: `${l.kind}${l.n}` }));
      if (v.sma) ind.lines.filter((l) => !l.off).forEach((l) => add(LineSeries, L(t, movingAverage("SMA", bars.close, l.n)), { color: l.color, lineWidth: 1, lineStyle: 2, title: `SMA${l.n}` }));
      if (v.mma) { ind.mmaShort.forEach((n) => add(LineSeries, L(t, emaStrict(bars.close, n)), { color: C.mmaShort, lineWidth: 1 })); ind.mmaLong.forEach((n) => add(LineSeries, L(t, emaStrict(bars.close, n)), { color: C.mmaLong, lineWidth: 1 })); }
      if (cmp?.close?.length) {
        const cb = aggregate({ time: cmp.time, open: cmp.close, high: cmp.close, low: cmp.close, close: cmp.close, volume: cmp.close.map(() => 0) }, v.tf);
        const cm = new Map(cb.time.map((x, i) => [x, cb.close[i]]));
        const common = t.map((x, i) => (cm.has(x) ? i : -1)).filter((i) => i >= 0);
        if (common.length) {
          // rebased to the stock's close at the first bar IN VIEW, and again whenever the view moves (owner 2026-12-08:
          // rebased to the first bar of 2000, an S&P 500 line next to Apple was a flat line at zero)
          const label = (cmp.label || "compare").split(" · ")[0];
          const s = add(LineSeries, common.map((i) => ({ time: t[i], value: cm.get(t[i]) })), { color: C.compare, lineWidth: 2, title: label });
          if (s) cmpRef.current = { s, common, cm, t, close: bars.close };
        }
      }
      for (const l of levels) level(main, { price: l.price, color: l.kind === "support" ? UP : DOWN, lineStyle: LineStyle.Dotted, lineWidth: 1, title: `${l.kind === "support" ? "Support" : "Resistance"} ${fmtHover(l.price)} · ${l.touches} touches` });
      for (const l of extraLines) level(main, { price: l.price, color: l.color, lineStyle: LineStyle.Dashed, lineWidth: 1, title: l.title });
      // chart patterns: their pivots as a thin line, the breakout level as a price line
      for (const p of patterns) {
        const pts = p.points.filter((q, i, a) => i === 0 || q.time > a[i - 1].time).map((q) => ({ time: q.time, value: q.price }));
        if (pts.length >= 2) add(LineSeries, pts, { color: p.dir > 0 ? "#4ade80" : p.dir < 0 ? "#f87171" : "#cbd5e1", lineWidth: 1, lineStyle: LineStyle.Dotted, crosshairMarkerVisible: false, title: p.label });
        if (p.level) level(main, { price: p.level, color: p.dir > 0 ? UP : p.dir < 0 ? DOWN : "#94a3b8", lineStyle: LineStyle.SparseDotted, lineWidth: 1, title: `${p.label} level` });
      }
      // drawings
      const notes = [];
      for (const dw of drawings) {
        if (dw.type === "hline") level(main, { price: dw.a.price, color: C.drawing, lineWidth: 1, lineStyle: LineStyle.Solid, title: `Line ${fmtHover(dw.a.price)}` });
        else if (dw.type === "note") notes.push({ time: dw.a.time, position: "aboveBar", shape: "square", color: C.drawing, text: dw.text });
        else if (dw.type === "trend" || dw.type === "channel") {
          const [a, b] = [dw.a, dw.b].sort((x, y) => (x.time < y.time ? -1 : 1));
          const line = (off) => add(LineSeries, [{ time: a.time, value: a.price + off }, { time: b.time, value: b.price + off }], { color: C.drawing, lineWidth: 2, crosshairMarkerVisible: false });
          line(0);
          if (dw.type === "channel" && dw.c) {
            // offset of the third point from the line at its own time (linear in index space)
            const ia = t.indexOf(a.time), ib = t.indexOf(b.time), ic = t.indexOf(dw.c.time);
            const atC = ia >= 0 && ib > ia && ic >= 0 ? a.price + ((b.price - a.price) * (ic - ia)) / (ib - ia) : (a.price + b.price) / 2;
            line(dw.c.price - atC);
          }
        }
      }
      // studies, drawing tools, custom formulas, projections and the seasonal path
      if (extra) {
        for (const sp of extra.price || []) add(sp.type === "histogram" ? HistogramSeries : LineSeries, sp.data, sp.options);
        for (const l of extra.levels || []) level(main, { price: l.price, color: l.color, lineStyle: LineStyle.Dashed, lineWidth: 1, title: l.title || "" });
        notes.push(...(extra.markers || []));
      }
      if (notes.length && main) createSeriesMarkers(main, notes.filter((m) => m.time >= t[0] && m.time <= t[t.length - 1]).sort((x, y) => (x.time < y.time ? -1 : 1)));
      if (v.vol) { pane++; paneNames[pane] = "Volume"; add(HistogramSeries, t.map((x, i) => ({ time: x, value: bars.volume[i] || 0, color: (bars.close[i] >= bars.open[i] ? UP : DOWN) + "8c" })), { priceFormat: { type: "volume" }, title: "Volume" }, pane); }
    } else {
      // non-time styles: one point per brick / swing / column on a sequence axis
      const seq = (i) => i + 1;
      if (v.style === "rangebar") {
        const r = rangeBars(bars, ind.renkoBox || undefined);
        main = add(CandlestickSeries, r.bars.map((b, i) => ({ time: seq(i), open: b.open, high: b.high, low: b.low, close: b.close })), { upColor: UP, downColor: DOWN, borderVisible: false, lastValueVisible: true, title: `Range ${+r.range.toPrecision(4)} (built from daily candles)` });
      } else if (v.style === "renko") {
        const r = ind.renkoBox ? renko(bars, ind.renkoBox) : renko(bars);
        main = add(CandlestickSeries, r.bricks.map((b, i) => ({ time: seq(i), open: b.open, high: b.high, low: b.low, close: b.close })), { upColor: UP, downColor: DOWN, borderVisible: false, wickVisible: false, lastValueVisible: true, title: `Renko box ${r.box}` });
      } else if (v.style === "linebreak") {
        const r = lineBreak(bars, 3);
        main = add(CandlestickSeries, r.map((b, i) => ({ time: seq(i), open: b.open, high: Math.max(b.open, b.close), low: Math.min(b.open, b.close), close: b.close })), { upColor: UP, downColor: DOWN, borderVisible: false, wickVisible: false, lastValueVisible: true, title: "Three-line break" });
      } else if (v.style === "kagi") {
        const k = kagi(bars, ind.kagiPct);
        main = add(LineSeries, k.map((p, i) => ({ time: seq(i), value: p.price, color: p.yang === false ? DOWN : UP })), { lineWidth: 2, lineType: 1, lastValueVisible: true, title: `Kagi ${ind.kagiPct}%` });
      } else {
        const p = ind.pfBox ? pointFigure(bars, ind.pfBox, ind.pfRev) : pointFigure(bars, undefined, ind.pfRev);
        main = add(CandlestickSeries, p.cols.map((c, i) => ({ time: seq(i), open: c.kind === "X" ? c.from : c.from, close: c.to, high: Math.max(c.from, c.to), low: Math.min(c.from, c.to) })), { upColor: UP, downColor: DOWN, borderVisible: true, borderUpColor: UP, borderDownColor: DOWN, wickVisible: false, lastValueVisible: true, title: `P&F box ${p.box} × ${p.rev}` });
      }
    }
    mainRef.current = main;
    const paneMas = (src, base, pane) => (extra?.paneMas || []).filter((m) => m.src === src).forEach((m) => add(LineSeries, L(t, movingAverage(m.kind, base, m.n)), { color: m.color, lineWidth: m.width || 2, title: `${m.kind} ${m.n}`, lastValueVisible: false }, pane));
    if (showRsi) {
      const P = openPane(`RSI (${ind.rsi})`);
      const r = rsi(bars.close, ind.rsi);
      const series = timeStyle ? (vals) => L(t, vals) : null;
      if (series) {
        const s = add(LineSeries, series(r), { color: C.rsi, lineWidth: 2, title: `RSI ${ind.rsi}`, lastValueVisible: true }, P);
        level(s, { price: ind.rsiHigh, color: C.rsiHighLine, lineStyle: LineStyle.Dashed, lineWidth: 1, title: `RSI ${ind.rsiHigh}` }, P); level(s, { price: ind.rsiLow, color: C.rsiLowLine, lineStyle: LineStyle.Dashed, lineWidth: 1, title: `RSI ${ind.rsiLow}` }, P);
        if (v.mma) { ind.mmaShort.forEach((n) => add(LineSeries, L(t, emaStrict(r, n)), { color: C.mmaShort, lineWidth: 1, lastValueVisible: false }, P)); ind.mmaLong.forEach((n) => add(LineSeries, L(t, emaStrict(r, n)), { color: C.mmaLong, lineWidth: 1, lastValueVisible: false }, P)); }
        paneMas("rsi", r, P);
      } else if (!overlay && !P.shared) pane--;
    }
    if (showRsc && timeStyle && Array.isArray(bars.rsc) && bars.rsc.some((x) => Number.isFinite(x))) {
      const P = openPane(rscLabel ? `RSC vs ${rscLabel}` : "RSC");
      add(LineSeries, L(t, bars.rsc), { color: C.rsc, lineWidth: 2, title: "RSC", lastValueVisible: true }, P);
      if (v.mma) { ind.mmaShort.forEach((n) => add(LineSeries, L(t, emaStrict(bars.rsc, n)), { color: C.mmaShort, lineWidth: 1, lastValueVisible: false }, P)); ind.mmaLong.forEach((n) => add(LineSeries, L(t, emaStrict(bars.rsc, n)), { color: C.mmaLong, lineWidth: 1, lastValueVisible: false }, P)); }
      paneMas("rsc", bars.rsc, P);
    }
    if (v.macd && timeStyle) {
      const P = openPane("MACD");
      const m = macd(bars.close, ind.macdFast, ind.macdSlow, ind.macdSignal);
      add(HistogramSeries, L(t, m.hist).map((x) => ({ ...x, color: x.value >= 0 ? C.histUp : C.histDown })), { title: "MACD hist" }, P);
      add(LineSeries, L(t, m.line), { color: C.macd, lineWidth: 2, title: "MACD" }, P);
      add(LineSeries, L(t, m.signal), { color: C.macdSignal, lineWidth: 1, title: "signal" }, P);
    }
    if (extra?.panes?.length && timeStyle) {
      for (const pn of extra.panes) {
        const P = openPane(pn.title, pn.overlay, pn.own);
        let first = null;
        for (const sp of pn.specs) {
          const s = add(sp.type === "histogram" ? HistogramSeries : LineSeries, sp.data, sp.options, P);
          if (s && !first) first = s;
          for (const pl of sp.priceLines || []) level(s, { lineStyle: LineStyle.Dashed, lineWidth: 1, ...pl }, P);
        }
        if (!first && !overlay && !P.sid && !P.shared) pane--;
      }
    }
    const panesNow = chart.panes();
    panesNow.forEach((p, i) => { try { p.setStretchFactor(i === 0 ? 5 : (paneNames[i] === "Volume" ? 1 : 2)); } catch { /* older api */ } });
    const placeLabels = () => {
      if (chartRef.current !== chart) return;
      try {
        let top = 0; const out = [];
        chart.panes().forEach((p, i) => { if (i > 0 && paneNames[i]) out.push({ top: top + 4, name: paneNames[i] }); top += p.getHeight() + 1; });
        setPaneLabels(out);
      } catch { /* older api */ }
    };
    placeLabels(); setTimeout(placeLabels, 120); setTimeout(placeLabels, 500);
    const nPts = main ? main.data().length : 0, show = timeStyle ? 400 : 250;
    const fit = () => {
      if (chartRef.current !== chart) return;
      try {
        // a chosen range (1Y, 5Y ... or custom dates) wins; else the last ~400 candles
        const rg = v.range, last = t[t.length - 1];
        if (timeStyle && rg && last) {
          const [from, to] = rg.startsWith("c:") ? [rg.slice(2, 12), rg.slice(13) || null] : [rangeFrom(last, rg), null];
          const i0 = from ? t.findIndex((x) => x >= from) : 0, i1 = to ? t.findLastIndex((x) => x <= to) : t.length - 1;
          if (i0 >= 0 && i1 >= i0) { chart.timeScale().setVisibleLogicalRange({ from: i0, to: i1 + (to ? 0.5 : 5) }); return; }
        }
        if (nPts > show) chart.timeScale().setVisibleLogicalRange({ from: nPts - show, to: nPts + 5 }); else chart.timeScale().fitContent();
      } catch { /* chart removed */ }
    };
    fit(); setTimeout(fit, 60);
    } catch (e) { console.warn(`[chart lab] drawing failed: ${e.message}`); }
  }, [bars, rscLabel, v.ema, v.sma, v.mma, v.vol, v.rsi, v.rscPane, showRsi, showRsc, v.macd, v.style, levels, extraLines, patterns, cmp, drawings, timeStyle, v.tf, extra, ind, v.range, overlayOn, panelMode]);

  // price scale: linear / log / percentage / indexed to 100 / inverted (main pane)
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    try { chart.priceScale("right").applyOptions({ mode: SCALE_MODE[v.scale || "linear"] ?? 0, invertScale: v.scale === "inv" }); } catch { /* older api */ }
  }, [v.scale, bars, v.style]);

  // Home / End: first / latest candle (spec F11)
  useEffect(() => {
    const h = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || "")) return;
      const chart = chartRef.current; if (!chart || (e.key !== "Home" && e.key !== "End")) return;
      e.preventDefault();
      try {
        const r = chart.timeScale().getVisibleLogicalRange(), w = r ? r.to - r.from : 200;
        if (e.key === "Home") chart.timeScale().setVisibleLogicalRange({ from: -2, to: w - 2 });
        else chart.timeScale().scrollToRealTime();
      } catch { /* chart removed */ }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  // the baseline sits at the close of the first candle in view, and follows as the view moves
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || v.style !== "baseline") return undefined;
    let raf = 0;
    const rebase = () => {
      raf = 0; const b = baseRef.current; if (!b) return;
      const r = chart.timeScale().getVisibleLogicalRange();
      const i0 = Math.min(b.close.length - 1, Math.max(0, Math.ceil(r?.from ?? 0)));
      try { b.s.applyOptions({ baseValue: { type: "price", price: b.close[i0] } }); } catch { /* removed */ }
    };
    const onRange = () => { if (!raf) raf = requestAnimationFrame(rebase); };
    const t0 = setTimeout(rebase, 100);
    chart.timeScale().subscribeVisibleLogicalRangeChange(onRange);
    return () => { clearTimeout(t0); if (raf) cancelAnimationFrame(raf); try { chart.timeScale().unsubscribeVisibleLogicalRangeChange(onRange); } catch { /* removed */ } };
  }, [v.style, bars, v.range]);

  // the compare line starts at the stock's close on the first candle in view, and follows as the view moves
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !cmp) return undefined;
    let raf = 0, lastK = null;
    const rebase = () => {
      raf = 0;
      const c = cmpRef.current;
      if (!c) return;
      const r = chart.timeScale().getVisibleLogicalRange();
      const from = Math.max(0, Math.ceil(r?.from ?? 0));
      const i0 = c.common.find((i) => i >= from) ?? c.common[0];
      const k = c.close[i0] / c.cm.get(c.t[i0]);
      if (!Number.isFinite(k) || k === lastK) return;
      lastK = k;
      try { c.s.setData(c.common.map((i) => ({ time: c.t[i], value: c.cm.get(c.t[i]) * k }))); } catch { /* removed */ }
    };
    const onRange = () => { if (!raf) raf = requestAnimationFrame(rebase); };
    const t0 = setTimeout(rebase, 80);
    chart.timeScale().subscribeVisibleLogicalRangeChange(onRange);
    return () => { clearTimeout(t0); if (raf) cancelAnimationFrame(raf); try { chart.timeScale().unsubscribeVisibleLogicalRangeChange(onRange); } catch { /* removed */ } };
  }, [cmp, bars, v.tf, v.style, v.ema, v.mma, v.vol, v.rsi, v.macd, levels, extraLines, patterns, drawings, extra, ind]);

  // callouts: text boxes pinned to a candle and a price, kept in place while the chart moves
  useEffect(() => {
    const chart = chartRef.current, list = drawings.filter((d) => d.type === "callout" && !d.hidden);
    if (!chart || !timeStyle || !list.length) { setBoxes([]); return; }
    const place = () => {
      try {
        setBoxes(list.map((d) => {
          const x = chart.timeScale().timeToCoordinate(d.a.time), y = mainRef.current?.priceToCoordinate(d.a.price);
          return x == null || y == null ? null : { id: d.id, x, y, text: d.text, bg: d.bg, fg: d.fg };
        }).filter(Boolean));
      } catch { setBoxes([]); }
    };
    place();
    chart.timeScale().subscribeVisibleLogicalRangeChange(place);
    chart.subscribeCrosshairMove(place);
    return () => { try { chart.timeScale().unsubscribeVisibleLogicalRangeChange(place); chart.unsubscribeCrosshairMove(place); } catch { /* removed */ } };
  }, [drawings, bars, timeStyle, v.style, v.tf, v.vol, v.rsi, v.macd]);

  // boxes, ellipses, arrows and period bands: SVG pinned to candle times and prices
  useEffect(() => {
    const chart = chartRef.current, list = drawings.filter((d) => ANNOTATIONS.includes(d.type) && !d.hidden);
    if (!chart || !timeStyle || !list.length) { setShapes([]); return; }
    const place = () => {
      try {
        const x = (t) => chart.timeScale().timeToCoordinate(t), y = (p) => mainRef.current?.priceToCoordinate(p);
        setShapes(list.map((d) => { const sh = annotationShape(d, x, y); return sh && { id: d.id, ...sh }; }).filter(Boolean));
      } catch { setShapes([]); }
    };
    place();
    chart.timeScale().subscribeVisibleLogicalRangeChange(place);
    chart.subscribeCrosshairMove(place);
    return () => { try { chart.timeScale().unsubscribeVisibleLogicalRangeChange(place); chart.unsubscribeCrosshairMove(place); } catch { /* removed */ } };
  }, [drawings, bars, timeStyle, v.style, v.tf, v.vol, v.rsi, v.macd]);

  // busiest price levels, drawn as bars against the price axis of the visible window
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !v.vp || !timeStyle) { setVpBars([]); return; }
    const draw = () => {
      try { drawVp(); } catch (e) { console.warn(`[chart lab] volume profile: ${e.message}`); setVpBars([]); }
    };
    const drawVp = () => {
      const r = chart.timeScale().getVisibleLogicalRange();
      if (!r || !mainRef.current) return;
      const from = Math.max(0, Math.floor(r.from)), to = Math.min(bars.time.length - 1, Math.ceil(r.to));
      const sub = { time: bars.time.slice(from, to + 1), open: bars.open.slice(from, to + 1), high: bars.high.slice(from, to + 1), low: bars.low.slice(from, to + 1), close: bars.close.slice(from, to + 1), volume: bars.volume.slice(from, to + 1) };
      const vp = volumeProfile(sub, { bins: ind.vpBins });
      const max = Math.max(...vp.bins.map((b) => b.volume), 1);
      const va = valueArea(vp, ind.vpValueArea / 100);
      setVpBars(vp.bins.map((b) => {
        const y1 = mainRef.current.priceToCoordinate(b.hi), y2 = mainRef.current.priceToCoordinate(b.lo);
        return y1 == null || y2 == null ? null : { top: Math.min(y1, y2), h: Math.max(1, Math.abs(y2 - y1) - 1), w: (b.volume / max) * 100, poc: b === vp.poc,
          inVa: va && b.lo >= va.val - 1e-9 && b.hi <= va.vah + 1e-9, hvn: va?.hvn.includes(b), lvn: va?.lvn.includes(b) };
      }).filter(Boolean));
      setVpInfo(va ? `Visible range: POC ${va.poc.toFixed(2)} · value area ${va.val.toFixed(2)} – ${va.vah.toFixed(2)} (${Math.round(va.share * 100)}% of volume) · ${va.hvn.length} high / ${va.lvn.length} low volume nodes` : null);
    };
    draw();
    chart.timeScale().subscribeVisibleLogicalRangeChange(draw);
    return () => { try { chart.timeScale().unsubscribeVisibleLogicalRangeChange(draw); } catch { /* removed */ } };
  }, [v.vp, bars, timeStyle, v.style, v.vol, v.rsi, v.macd, ind.vpBins, ind.vpValueArea]);

  return (
    <div style={{ position: "relative" }}>
      <div ref={el} className="chartbox" style={{ height, cursor: tool !== "none" ? "crosshair" : undefined }} />
      {timeStyle && <OhlcvLegend src={src} />}
      {paneLabels.map((l) => <div key={l.name + l.top} className="chart-title" style={{ top: l.top, left: 8, zIndex: 3, pointerEvents: "none" }}>{l.name}</div>)}
      {hover && <div className="chart-hover" style={{ left: hover.x + 12, top: Math.max(0, hover.y - 22), borderColor: hover.color }}><span style={{ color: hover.color }}>●</span> {hover.name} <b>{fmtHover(hover.v)}</b></div>}
      {shapes.length > 0 && (
        <svg style={{ position: "absolute", left: 0, top: 0, width: "100%", height: "100%", pointerEvents: "none", zIndex: 4, overflow: "hidden" }}>
          {shapes.map((s) => (
            <g key={s.id}>
              {s.kind === "rect" && <rect x={s.x} y={s.y} width={s.w} height={s.h} fill={s.fill} fillOpacity={s.op} stroke={s.color} strokeWidth="1.5" />}
              {s.kind === "ellipse" && <ellipse cx={s.cx} cy={s.cy} rx={s.rx} ry={s.ry} fill={s.fill} fillOpacity={s.op} stroke={s.color} strokeWidth="1.5" />}
              {s.kind === "band" && <rect x={s.x} y="0" width={s.w} height="100%" fill={s.fill} fillOpacity={s.op} stroke={s.color} strokeWidth="1" strokeDasharray="4 3" />}
              {s.kind === "arrow" && <><line x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} stroke={s.color} strokeWidth={s.width} strokeLinecap="round" /><polygon points={s.head.map((p) => p.join(",")).join(" ")} fill={s.color} /></>}
              {s.text && <text x={s.kind === "rect" || s.kind === "band" ? s.x + 4 : s.kind === "ellipse" ? s.cx : s.x1} y={s.kind === "rect" ? s.y + 14 : s.kind === "band" ? 14 : s.kind === "ellipse" ? s.cy : s.y1 - 6} textAnchor={s.kind === "ellipse" ? "middle" : "start"} fontSize="11" fontWeight="600" fill={s.color} stroke="var(--bg, #fff)" strokeWidth="3" paintOrder="stroke">{s.text}</text>}
            </g>
          ))}
        </svg>
      )}
      {boxes.map((b) => <div key={b.id} style={{ position: "absolute", left: b.x, top: b.y, transform: "translate(-50%, -100%)", background: b.bg, color: b.fg, padding: "2px 6px", borderRadius: 4, fontSize: 11, fontWeight: 600, pointerEvents: "none", zIndex: 5, whiteSpace: "nowrap", boxShadow: "0 1px 3px rgba(0,0,0,.4)" }}>{b.text}</div>)}
      {vpInfo && v.vp && <div className="small muted" style={{ position: "absolute", left: 8, bottom: 2, zIndex: 4 }}>{vpInfo}</div>}
      {vpBars.length > 0 && (
        <div className="vp-overlay" title="Busiest price levels in view: volume traded at each price band">
          {vpBars.map((b, i) => <div key={i} title={b.poc ? "point of control" : b.hvn ? "high volume node" : b.lvn ? "low volume node" : b.inVa ? "value area" : ""} style={{ top: b.top, height: b.h, width: `${b.w}%`, background: b.poc ? "rgba(245,158,11,.55)" : b.inVa ? "rgba(96,165,250,.32)" : "rgba(148,163,184,.16)", outline: b.hvn ? "1px solid rgba(34,197,94,.7)" : b.lvn ? "1px dashed rgba(244,63,94,.6)" : "none" }} />)}
        </div>
      )}
    </div>
  );
}

/** A formula condition run over a watchlist (or the 40 largest stocks): who meets it on the last candle. */
function FormulaScan({ f, onClose }) {
  const d = useData();
  const [wls] = usePersistent("watchlists", {});
  const [wl, setWl] = useState(Object.keys(wls)[0] || "");
  const [tf, setTf] = useState("D");
  const ids = useMemo(() => (wl && wls[wl]?.ids?.length ? wls[wl].ids : [...d.rows].sort(rowRankCmp).slice(0, 40).map((r) => r.id)).slice(0, 80), [wl, wls, d.rows]);
  const { data, loading } = useAsync(async () => {
    const out = [];
    for (const sid of ids) {
      try {
        const inst = await loadInstrument(d.api, { kind: "sec", id: sid }, d);
        if (!inst) continue;
        const b = aggregate({ ...inst, volume: inst.volume || inst.close.map(() => 0) }, tf);
        const vals = evalFormula(f.formula, b);
        out.push({ id: sid, sec: d.secById.get(sid), now: vals.at(-1) === 1, started: vals.at(-1) === 1 && vals.at(-2) !== 1, date: b.time.at(-1) });
      } catch (e) { out.push({ id: sid, sec: d.secById.get(sid), err: e.message }); }
    }
    return out;
  }, [ids.join(","), f.formula, tf]);
  const hits = (data || []).filter((x) => x.now);
  return (
    <div className="card">
      <div className="row between"><h3>"{f.name}" on {wl && wls[wl] ? wls[wl].name : "the 40 largest stocks"}</h3><button className="btn sm ghost" onClick={onClose}>✕</button></div>
      <div className="row small" style={{ gap: 6 }}>
        <select className="input sm" value={wl} onChange={(e) => setWl(e.target.value)}><option value="">40 largest stocks</option>{Object.entries(wls).map(([k, w]) => <option key={k} value={k}>{w.name}</option>)}</select>
        <TfPicker value={tf} onChange={setTf} />
        <span className="muted mono">{f.formula}</span>
      </div>
      {loading ? <Loading what={`${ids.length} charts`} /> : (
        <div className="small" style={{ marginTop: 6 }}>
          <b>{hits.length} of {data.length}</b> meet it on their last candle{hits.length ? ":" : "."} {hits.map((x) => <a key={x.id} href={`#/chart/${x.id}`} style={{ marginRight: 8 }}>{x.sec?.symbol}{x.started ? " (new)" : ""}</a>)}
          {data.some((x) => x.err) && <div className="muted">Could not run on {data.filter((x) => x.err).length}: {data.find((x) => x.err).err}</div>}
        </div>
      )}
    </div>
  );
}
