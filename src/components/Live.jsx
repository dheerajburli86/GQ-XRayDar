// Live price, market badge and intraday chart (India: Zerodha Kite via india-live; US: Massive via us-live).
import { useEffect, useMemo, useState } from "react";
import { api, SERVER_ON } from "../lib/server.js";
import { useLiveQuotes, fmtClock, MARKET_TZ } from "../lib/live.js";
import { marketOf, INTRADAY_TFS } from "../../engine/intraday.js";
import { usePersistent } from "../lib/storage.js";
import { TvChart, ChartSync, lineData } from "./TvChart.jsx";
import { StudyPane } from "./AnalystPane.jsx";
import { useOverlayAll, overlaySpecs, splitOverlay, mergePanes, usePanelMode } from "../lib/overlayPanes.js";
import { StudiesPanel } from "./ChartLabPanels.jsx";
import { StudySets } from "./StudySets.jsx";
import { IndicatorSettingsButton } from "./IndicatorSettings.jsx";
import { studyOverlays } from "../lib/chartOverlays.js";
import { movingAverage } from "../../engine/studies.js";
import { Seg } from "./ui.jsx";
import { signClass } from "../lib/format.js";
import { useIndSettings } from "../lib/indSettings.js";

const n2 = (v) => (v == null || !Number.isFinite(v) ? "—" : v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const pct = (v) => (v == null || !Number.isFinite(v) ? "—" : `${v > 0 ? "+" : ""}${v.toFixed(2)}%`);

/** "● LIVE" while the stock's market is open and its feed is fresh; else when the last price is from. */
export function MarketBadge({ market, state, asOf, tz }) {
  if (!market) return null;
  if (state?.live) return <span className="live-badge on" title={`Live: ${state.feed}`}>● LIVE</span>;
  if (state?.open) return <span className="live-badge stale" title={state.delayed ? `${state.feed}, up to 20 minutes behind` : "The market is open but the feed has not updated for 3 minutes"}>● DELAYED</span>;
  return <span className="live-badge off" title={state?.feed || ""}>Closed{asOf ? ` · ${fmtClock(asOf, tz || MARKET_TZ[market])}` : ""}</span>;
}

/** Last price, change and volume for one security (nothing for markets without a live feed). */
export function LiveQuote({ sec, compact = false }) {
  const market = marketOf(sec);
  const { quotes, markets } = useLiveQuotes(sec?.id && SERVER_ON ? [sec.id] : []);
  const q = quotes[sec?.id];
  if (!q || (!market && !q.delayed)) return null;
  const st = q.delayed ? { open: q.open, delayed: true, feed: q.source } : markets?.[market];
  if (compact) return <span className="live-q"><b className="mono">{n2(q.price)}</b> <span className={signClass(q.changePct)}>{pct(q.changePct)}</span></span>;
  return (
    <div className="live-strip">
      <span className="lp mono">{q.delayed && q.currency && q.currency !== "USD" ? `${q.currency} ` : q.currency === "INR" ? "₹" : q.currency === "USD" ? "$" : ""}{n2(q.price)}</span>
      <span className={`mono ${signClass(q.change)}`}>{q.change != null ? `${q.change > 0 ? "+" : ""}${n2(q.change)}` : ""} ({pct(q.changePct)})</span>
      {q.volume != null && <span className="small muted">Vol {Math.round(q.volume).toLocaleString("en-IN")}{market === "IN" ? " (NSE + BSE)" : ""}</span>}
      {q.prevClose != null && <span className="small muted">Prev close {n2(q.prevClose)}</span>}
      <MarketBadge market={market || "OTHER"} tz={q.tz} state={st} asOf={q.asOf} />
    </div>
  );
}

const TF_LABEL = { 1: "1m", 3: "3m", 5: "5m", 10: "10m", 15: "15m", 30: "30m", 45: "45m", 60: "1h", 120: "2h", 240: "4h" };

/** Intraday candles + volume for the current and recent sessions, refreshed every 15 s while the market is live. */
export function IntradayChart({ sec, height = 280 }) {
  const market = marketOf(sec);
  const [tf, setTf] = usePersistent("intraday.tf", 5);
  const [days, setDays] = usePersistent("intraday.days", 1);
  const [res, setRes] = useState({ id: null, data: null, err: null });
  const [sync] = useState(() => new ChartSync());
  const id = sec?.id;
  useEffect(() => {
    if (!market || !SERVER_ON || !id) return undefined;
    let on = true;
    const load = () => api("GET", `/api/live/bars?id=${id}&tf=${tf}&days=${days}`)
      .then((d) => { if (on) setRes({ id, data: d, err: null }); })
      .catch((e) => { if (on) setRes((r) => ({ id, data: r.id === id ? r.data : null, err: e.message })); });
    load();
    const t = setInterval(() => { if (!document.hidden) load(); }, 15_000);
    return () => { on = false; clearInterval(t); };
  }, [id, tf, days, market]);
  const data = res.id === id ? res.data : null;
  const [ind] = useIndSettings();
  const colors = ind.colors;
  const [studies, setStudies] = usePersistent("intraday.studies", {});
  const [ovl] = useOverlayAll();
  const [panelMode] = usePanelMode();
  const [showInd, setShowInd] = useState(false);
  const [maOn, setMaOn] = usePersistent("intraday.ma", true);
  // same studies and the same editable settings as the end-of-day charts, drawn on the intraday candles
  const extra = useMemo(() => {
    const b = data?.bars || [];
    if (!b.length) return { price: [], panes: [], markers: [], levels: [] };
    const time = b.map((x) => x.time), close = b.map((x) => x.close);
    const ma = maOn ? ind.lines.filter((l) => !l.off).map((l) => ({ type: "line", data: lineData(time, movingAverage(l.kind, close, l.n)), options: { color: l.color, lineWidth: 1, lastValueVisible: false, priceLineVisible: false, title: `${l.kind}${l.n}` } })) : [];
    let so = { price: [], panes: [], markers: [], levels: [] };
    // the study maths reads dates as text (VWAP sessions, Ichimoku's forward shift), so the bars go in as ISO times and come back as chart times
    const iso = time.map((x) => new Date(x * 1000).toISOString().slice(0, 19));
    const back = new Map(iso.map((x, i) => [x, time[i]]));
    const fix = (sp) => ({ ...sp, data: (sp.data || []).filter((d) => back.has(d.time)).map((d) => ({ ...d, time: back.get(d.time) })), ...(sp.markers ? { markers: sp.markers.filter((m) => back.has(m.time)).map((m) => ({ ...m, time: back.get(m.time) })) } : {}) });
    const bars = { time: iso, open: b.map((x) => x.open), high: b.map((x) => x.high), low: b.map((x) => x.low), close, volume: b.map((x) => x.volume) };
    for (const k of Object.keys(studies || {})) {
      if (!studies[k]?.on) continue;
      try {
        const r = studyOverlays(bars, { [k]: studies[k] }, "D");
        so.price.push(...r.price.map(fix)); so.panes.push(...r.panes.map((pn) => ({ ...pn, specs: pn.specs.map(fix) })));
        so.markers.push(...(r.markers || []).filter((m) => back.has(m.time)).map((m) => ({ ...m, time: back.get(m.time) }))); so.levels.push(...(r.levels || []));
      } catch { /* this study cannot be drawn on these bars; the others still are */ }
    }
    const sp = splitOverlay(so.panes, ovl);
    return { time, price: [...ma, ...so.price, ...overlaySpecs(sp.over)], panes: mergePanes(sp.rest, panelMode), markers: [...(so.markers || [])].sort((a, b) => a.time - b.time), levels: so.levels || [] };
  }, [data, studies, maOn, ind.lines, ovl, panelMode]);
  const series = useMemo(() => {
    const b = data?.bars || [];
    return {
      price: [{ type: "candles", data: b.map((x) => ({ time: x.time, open: x.open, high: x.high, low: x.low, close: x.close })), options: { upColor: colors.up, downColor: colors.down, borderVisible: false, wickUpColor: colors.up, wickDownColor: colors.down } }],
      vol: [{ type: "histogram", data: b.map((x, i) => ({ time: x.time, value: x.volume, color: (i && x.close >= b[i - 1].close ? colors.up : colors.down) + "99" })), options: { priceFormat: { type: "volume" } } }],
    };
  }, [data, colors.up, colors.down]);
  const priceSeries = useMemo(() => {
    const base = series.price[0];
    if (!base) return series.price;
    const first = { ...base, ...(extra.markers.length ? { markers: extra.markers } : {}), ...(extra.levels.length ? { priceLines: extra.levels.map((l) => ({ price: l.price, color: l.color, title: l.title || "" })) } : {}) };
    return [first, ...extra.price];
  }, [series.price, extra]);
  if (!market) return null;
  if (!SERVER_ON) return <div className="small muted">Intraday bars need the TA server.</div>;
  const timeOpts = (c) => { try { c.applyOptions({ timeScale: { timeVisible: true, secondsVisible: false } }); } catch { /* removed */ } };
  const bars = data?.bars || [];
  return (
    <div className="card tight">
      <div className="row between" style={{ padding: "0 4px 4px" }}>
        <span className="small muted">Intraday · {market === "IN" ? "NSE / BSE · Zerodha Kite feed · IST" : data?.delayed ? "US · Yahoo Finance, up to 20 minutes behind · New York time" : "US · New York time"}{data?.sessions?.length ? ` · ${data.sessions.join(", ")}` : ""}</span>
        <span className="row" style={{ gap: 6 }}>
          <Seg value={Number(tf)} options={INTRADAY_TFS.map((t) => ({ value: t, label: TF_LABEL[t] }))} onChange={setTf} />
          <Seg value={Number(days)} options={[{ value: 1, label: "Today" }, { value: 2, label: "2 days" }, { value: 3, label: "3 days" }]} onChange={setDays} />
          <button className={`btn sm ${showInd ? "" : "ghost"}`} onClick={() => setShowInd((v) => !v)}>Indicators</button>
        </span>
      </div>
      {showInd && (
        <div className="stack" style={{ gap: 6, padding: "0 4px 6px" }}>
          <div className="row wrap" style={{ gap: 8 }}>
            <label className="small row" style={{ gap: 4 }}><input type="checkbox" checked={!!maOn} onChange={(e) => setMaOn(e.target.checked)} /> Moving averages (kinds and periods in ⚙ Settings)</label>
            <IndicatorSettingsButton />
            <StudySets kind="studies" value={studies} onLoad={setStudies} />
          </div>
          <StudiesPanel studies={studies} onChange={setStudies} />
        </div>
      )}
      {res.err && !bars.length ? <div className="note warn">{res.err}</div>
        : !bars.length ? <div className="empty" style={{ minHeight: 120 }}>{market === "US" ? "No intraday bars for this one: Yahoo Finance has none. " : "No intraday bars yet. "}They build from the live feed during market hours ({market === "IN" ? "09:15-15:30 IST" : "09:30-16:00 New York"}) and the last three sessions are kept.</div>
          : <>
            <TvChart height={height} title={sec.symbol || sec.name} series={priceSeries} sync={sync} onReady={timeOpts} rangeKey={`${id}:${tf}:${days}`} />
            <TvChart height={80} series={series.vol} sync={sync} onReady={timeOpts} rangeKey={`${id}:${tf}:${days}:v`} />
            {extra.panes.map((pn) => <StudyPane key={pn.key} pane={pn} time={extra.time} last={false} tf="D" from="" height={110} sync={sync} rangeKey={`${id}:${tf}:${days}:${pn.key}`} />)}
          </>}
      <div className="small muted" style={{ padding: "4px 4px 0" }}>{data?.delayed ? "One-minute prices from Yahoo Finance, regular trading hours only." : `Bars are built from the feed's once-a-second prices, so a spike shorter than that can be missed; volume is the change in the exchange's cumulative day volume${market === "IN" ? " (NSE + BSE)" : ""}.`}</div>
    </div>
  );
}
