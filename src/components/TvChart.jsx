// lightweight-charts wrapper. One <TvChart> = one chart instance; charts that
// belong to a ChartSync share horizontal scroll / zoom (by TIME, so a weekly
// and a daily window stay on the same dates) and the crosshair.
import { syncLiveLines } from "../lib/liveLines.js";
import { SendChartButton } from "./SendToChat.jsx";
import { OhlcvLegend } from "./DataWindow.jsx";
import { reportHover } from "../lib/dataWindow.js";
import { newHoverRegistry, hoverSeries, hoverLine, hoverPick, fmtHover } from "../lib/chartHover.js";
import { useEffect, useRef, useState } from "react";
import { createChart, CandlestickSeries, BarSeries, LineSeries, HistogramSeries, AreaSeries, createSeriesMarkers, LineStyle } from "lightweight-charts";
import { localToday } from "../lib/today.js";
import { Ic } from "./Ic.jsx";

const TYPES = { candles: CandlestickSeries, bar: BarSeries, line: LineSeries, histogram: HistogramSeries, area: AreaSeries };

export function themeOptions() {
  const cs = getComputedStyle(document.documentElement);
  const v = (n) => cs.getPropertyValue(n).trim() || undefined;
  return {
    layout: { background: { color: "transparent" }, textColor: v("--chart-text"), fontFamily: v("--font"), fontSize: Math.round(11 * (parseFloat(v("--fs")) || 1)), attributionLogo: false },
    // figures sit on quiet dotted levels; no vertical bars and no frame, so the line itself is what you see
    grid: { vertLines: { visible: false }, horzLines: { color: v("--chart-grid"), style: LineStyle.Solid } },
    rightPriceScale: { borderVisible: false },
    // rightBarStaysOnScroll: zooming with the wheel keeps the latest bar where it is; only a
    // click-and-drag moves the end point (owner, improvements 1)
    timeScale: { borderColor: v("--chart-grid"), rightOffset: 4, minBarSpacing: 0.05, rightBarStaysOnScroll: true, lockVisibleTimeRangeOnResize: true },
    crosshair: { mode: 0, vertLine: { color: v("--muted"), width: 1, style: LineStyle.Dotted, labelBackgroundColor: v("--ink") }, horzLine: { color: v("--muted"), width: 1, style: LineStyle.Dotted, labelBackgroundColor: v("--ink") } },
  };
}

/** A colour a chart can draw: "var(--ink)" (black on paper, white on film) becomes the colour of the theme on screen. */
const cssColor = (c) => { const m = /^var\((--[\w-]+)\)$/.exec(c || ""); return m ? getComputedStyle(document.documentElement).getPropertyValue(m[1]).trim() || "#888888" : c; };
const COLOR_KEYS = ["color", "lineColor", "topColor", "bottomColor", "upColor", "downColor"];
const drawable = (o = {}) => { const out = { ...o }; for (const k of COLOR_KEYS) if (typeof out[k] === "string") out[k] = cssColor(out[k]); return out; };
const fade = (c, a) => (/^#[0-9a-f]{6}$/i.test(c) ? `${c}${Math.round(a * 255).toString(16).padStart(2, "0")}` : "transparent");
/** The one main line of a small chart gets a soft fill under it. Not on log charts, comparisons of many lines, dashes or candles. */
const wantsFill = (spec, list, pane) => (spec.type || "line") === "line" && !spec.options?.lineStyle && !spec.options?.lineType && !spec.options?.priceScaleId && (spec.options?.lineWidth ?? 2) >= 2 && spec.fill !== false
  && list.filter((x) => x && (x.pane || 0) === pane && x.data?.length).length <= 2 && list.find((x) => x && (x.pane || 0) === pane && x.data?.length) === spec;

/** Shared scroll/zoom/crosshair across charts. */
// chart containers -> chart, so a key press can zoom the chart under the mouse (owner: Z zooms out the window)
const CHART_BY_EL = new WeakMap();
/** Zoom out the chart under (x, y): widens the visible range to the left, the latest bar stays put. */
export function zoomOutAt(x, y, factor = 1.5) {
  if (typeof document === "undefined") return false;
  for (const node of document.elementsFromPoint(x, y)) {
    let n = node;
    while (n && n !== document.body) {
      const chart = CHART_BY_EL.get(n);
      if (chart) {
        try {
          const ts = chart.timeScale(), r = ts.getVisibleLogicalRange();
          if (!r) return false;
          ts.setVisibleLogicalRange({ from: r.to - (r.to - r.from) * factor, to: r.to });
          return true;
        } catch { return false; }
      }
      n = n.parentElement;
    }
  }
  return false;
}

export class ChartSync {
  /** logical: every member draws the SAME timeline (see `timeline` on TvChart), so panes follow each other by bar
   *  position. Time-range sync is wrong there: a pane whose line starts later (RSI warm-up) reports a clipped range
   *  and drags the others with it. */
  /** hover: only the chart group (tile / card) under the pointer leads. A chart that loads, is resized or has a shorter history then never
   *  pushes its own clipped dates onto the others (one recently listed stock used to cut every tile to its own few years). */
  constructor({ logical = false, hover = false } = {}) { this.members = new Set(); this.busy = false; this.logical = logical; this.hover = hover; this.last = null; this.zoom = true; this.crosshair = true; }
  /** forget the shared window (a new period, a new list): charts go back to their default view. */
  reset() { this.last = null; }
  /** zoom / crosshair can be switched off on their own (the Tiles screen has a switch for each). */
  configure({ zoom = true, crosshair = true } = {}) { this.zoom = zoom; this.crosshair = crosshair; }
  add(m) { this.members.add(m); return () => this.members.delete(m); }
  range(src, r) {
    if (this.busy || !r || !this.zoom) return;
    if (this.hover) {
      if (!src.leads?.()) return;
      this.last = r;
    }
    this.busy = true;
    for (const m of this.members) if (m !== src) { try { const ts = m.chart.timeScale(); if (this.logical) ts.setVisibleLogicalRange(r); else ts.setVisibleRange(r); } catch { /* chart without data */ } }
    this.busy = false;
  }
  cross(src, time) {
    if (!this.crosshair) return;
    for (const m of this.members) {
      if (m === src) continue;
      if (time == null) { m.chart.clearCrosshairPosition(); continue; }
      const p = m.valueAt?.(time);
      if (p) { try { m.chart.setCrosshairPosition(p.value, p.time, p.series); } catch { /* ignore */ } }
    }
  }
}

/**
 * series: [{ id, type, data: [{time, value} | {time, open, high, low, close}], options, priceLines?: [...], markers?: [...] }]
 * The first series is the "anchor" used for crosshair sync.
 */
/** Merge a fixed look (e.g. the black Analyst screens) over the app theme, one level deep. */
function withTheme(base, theme) {
  if (!theme) return base;
  const out = { ...base };
  for (const [k, v] of Object.entries(theme)) out[k] = v && typeof v === "object" && !Array.isArray(v) ? { ...(base[k] || {}), ...v } : v;
  return out;
}

/**
 * lightweight-charts throws (and takes the page down) on rows out of time order, duplicate
 * times or non-numeric prices. Bad rows are dropped here so one odd bar never blanks a chart.
 */
const num = (v) => typeof v === "number" && Number.isFinite(v);
/** A whitespace point ({time} only) keeps a bar slot on the time axis without drawing anything. */
const isWhite = (d) => d && d.time != null && !("value" in d) && !("open" in d);
const okPoint = (d) => d && d.time != null && (isWhite(d) || ("value" in d ? num(d.value) : num(d.open) && num(d.high) && num(d.low) && num(d.close)));

/** Give a series exactly the bar slots of `timeline` (sorted, a superset of the series' times): whitespace before its
 *  first and after its last point; inside, a missing slot repeats the previous value of a line (a day the other market
 *  was closed) and stays whitespace for candles. */
export function padToTimeline(data, timeline) {
  if (!data.length || !Array.isArray(timeline) || !timeline.length) return data;
  if (timeline.length === data.length && timeline[0] === data[0].time && timeline[timeline.length - 1] === data[data.length - 1].time) return data;
  const out = [];
  let j = 0, prev = null;
  for (const t of timeline) {
    while (j < data.length && data[j].time < t) j++;
    if (j < data.length && data[j].time === t) { prev = data[j]; out.push(data[j]); }
    else if (prev && j < data.length && "value" in prev) out.push({ time: t, value: prev.value });
    else out.push({ time: t });
  }
  // a series with a time outside the timeline cannot be aligned: leave it as it was
  return out.filter((d) => !isWhite(d)).length < data.length ? data : out;
}

export function cleanSeriesData(data) {
  if (!Array.isArray(data) || !data.length) return [];
  let ok = true, prev = null;
  for (const d of data) {
    if (!okPoint(d) || (prev != null && !(d.time > prev))) { ok = false; break; }
    prev = d.time;
  }
  if (ok) return data;
  const rows = data.filter(okPoint);
  rows.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
  const out = [];
  for (const d of rows) { if (out.length && out[out.length - 1].time === d.time) out[out.length - 1] = d; else out.push(d); }
  return out;
}

/**
 * Line names and level labels are not printed on the price axis on any chart (owner 2026-12-08): the first series of
 * each pane keeps its last-value label, every other line and every price level shows its name and value next to the
 * pointer when the cursor is on it. axisLabels = true restores the old axis labels for a chart that needs them.
 */
export function TvChart({ series, height = 300, sync, onReady, logScale = false, scaleMargins, visibleRange, fit = true, rangeKey, theme, hoverNames = true, axisLabels = false, downloadName, ohlcv = null, legend = false, timeline = null, title = null, live = null, outer = null }) {
  const el = useRef(null), chartRef = useRef(null), seriesRef = useRef([]), memberRef = useRef(null), regRef = useRef(newHoverRegistry());
  const [hover, setHover] = useState(null);
  // bumped whenever the chart instance is (re)created, e.g. when `sync` changes, so the series
  // are drawn again on the new instance (it starts empty)
  const [gen, setGen] = useState(0);
  const ohlcvRef = useRef(ohlcv);
  useEffect(() => { ohlcvRef.current = ohlcv; });
  const viewKey = useRef(undefined); // the view is set once per rangeKey, so toggling a line never resets the zoom

  useEffect(() => {
    let chart;
    try { chart = createChart(el.current, { ...withTheme(themeOptions(), theme), autoSize: true, height }); }
    catch (e) { console.warn(`[chart] could not start: ${e.message}`); return undefined; }
    chartRef.current = chart;
    CHART_BY_EL.set(el.current, chart);
    if (typeof window !== "undefined" && window.__GQ_TEST_CHARTS) window.__GQ_TEST_CHARTS.push(chart); // headless tests only
    seriesRef.current = [];
    viewKey.current = undefined;
    setGen((g) => g + 1);
    const member = { chart, valueAt: null, quietUntil: 0 };
    const host = el.current.closest(".tile, .ws-panel, .card") || el.current;
    member.leads = () => performance.now() > member.quietUntil && host.matches(":hover");
    memberRef.current = member;
    let unsub = null;
    if (sync) {
      unsub = sync.add(member);
      if (sync.logical) chart.timeScale().subscribeVisibleLogicalRangeChange((r) => sync.range(member, r));
      else chart.timeScale().subscribeVisibleTimeRangeChange((r) => sync.range(member, r));
      chart.subscribeCrosshairMove((p) => sync.cross(member, p?.time ?? null));
    }
    // `outer`: a second, time-based group (the other tiles); `sync` keeps the panes of this one chart together
    let unsubOuter = null;
    if (outer) {
      unsubOuter = outer.add(member);
      chart.timeScale().subscribeVisibleTimeRangeChange((r) => outer.range(member, r));
      chart.subscribeCrosshairMove((p) => { if (member.leads()) outer.cross(member, p?.time ?? null); });
    }
    onReady?.(chart, () => seriesRef.current[0] || null);
    // report the candle under the cursor to the legend and the Data window (Ctrl+D)
    chart.subscribeCrosshairMove((p) => { if (ohlcvRef.current) reportHover(ohlcvRef.current, p?.time ?? null); });
    if (hoverNames) {
      chart.subscribeCrosshairMove((p) => setHover(hoverPick(chart, p, regRef.current, el.current, 9)));
    }
    const node = el.current;
    let themeNow = document.documentElement.dataset.theme;
    const mo = new MutationObserver(() => { if (document.documentElement.dataset.theme !== themeNow) { themeNow = document.documentElement.dataset.theme; setGen((g) => g + 1); } try { chart.applyOptions(withTheme(themeOptions(), theme)); } catch { /* removed */ } });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "style"] });
    return () => { mo.disconnect(); unsub?.(); unsubOuter?.(); try { CHART_BY_EL.delete(node); } catch { /* gone */ } try { chart.remove(); } catch { /* already removed */ } chartRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sync, outer]);

  useEffect(() => { chartRef.current?.applyOptions({ height }); }, [height]);
  // a theme changed after the chart was made (e.g. Settings -> Colours on the black screens)
  const liveRef = useRef({});
  useEffect(() => { syncLiveLines(liveRef.current, seriesRef.current[0] || null, live); }); // every render: cheap, and picks up a rebuilt chart
  const themeKey = theme ? JSON.stringify(theme, (k, v) => (typeof v === "function" ? undefined : v)) : "";
  useEffect(() => { if (theme) try { chartRef.current?.applyOptions(withTheme(themeOptions(), theme)); } catch { /* removed */ } }, [themeKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    for (const s of seriesRef.current) { try { chart.removeSeries(s); } catch { /* already gone */ } }
    seriesRef.current = [];
    const reg = newHoverRegistry();
    regRef.current = reg;
    const panesSeen = new Set();
    let anchor = null, anchorData = null;
    for (const spec of series || []) {
      if (!spec) continue;
      const clean = cleanSeriesData(spec.data).filter((d) => !isWhite(d));
      if (!clean.length) continue;
      const data = padToTimeline(clean, timeline);
      let s = null;
      try {
        const pane = spec.pane || 0, firstInPane = !panesSeen.has(pane);
        panesSeen.add(pane);
        const name = spec.name || spec.options?.title || "";
        const quiet = axisLabels ? {} : firstInPane ? { title: "" } : { title: "", lastValueVisible: false };
        const opt = drawable(spec.options), area = !logScale && !theme && wantsFill(spec, series, pane);
        s = area
          ? chart.addSeries(AreaSeries, { priceLineVisible: false, lastValueVisible: true, ...opt, ...quiet, lineColor: opt.color || cssColor("var(--ink)"), topColor: fade(opt.color || cssColor("var(--ink)"), 0.16), bottomColor: fade(opt.color || cssColor("var(--ink)"), 0) }, pane)
          : chart.addSeries(TYPES[spec.type || "line"] || LineSeries, { priceLineVisible: false, lastValueVisible: true, ...opt, ...quiet }, pane);
        s.setData(data);
        if (spec.scale) { try { s.priceScale().applyOptions(spec.scale); } catch { /* scale not ready */ } }
        if (!firstInPane || name) hoverSeries(reg, s, name || spec.id, opt.color, pane);
        for (const pl of spec.priceLines || []) if (num(pl?.price)) {
          s.createPriceLine({ lineStyle: LineStyle.Dashed, lineWidth: 1, axisLabelVisible: true, ...pl, ...(axisLabels ? {} : { axisLabelVisible: false, title: "" }) });
          hoverLine(reg, s, pl.price, pl.title || `level ${fmtHover(pl.price)}`, pl.color, pane);
        }
        if (spec.markers?.length) {
          const t0 = clean[0].time, t1 = clean[clean.length - 1].time;
          const mk = spec.markers.filter((m) => m && m.time >= t0 && m.time <= t1).sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
          if (mk.length) createSeriesMarkers(s, mk);
        }
      } catch (e) {
        console.warn(`[chart] series ${spec.id || ""} skipped: ${e.message}`);
        if (s) { try { chart.removeSeries(s); } catch { /* not added */ } }
        continue;
      }
      seriesRef.current.push(s);
      if (!anchor) { anchor = s; anchorData = clean; }
    }
    try { chart.priceScale("right").applyOptions({ mode: logScale ? 1 : 0, ...(scaleMargins ? { scaleMargins } : {}) }); } catch { /* no price scale yet */ }
    if (memberRef.current && anchor) {
      const times = anchorData.map((d) => d.time);
      memberRef.current.valueAt = (t) => {
        let lo = 0, hi = times.length - 1, k = -1;
        while (lo <= hi) { const mid = (lo + hi) >> 1; if (times[mid] <= t) { k = mid; lo = mid + 1; } else hi = mid - 1; }
        if (k < 0) return null;
        const d = anchorData[k];
        return { time: d.time, value: d.value ?? d.close, series: anchor };
      };
    }
    const vk = rangeKey != null ? `k:${rangeKey}` : anchorData ? `d:${anchorData[0].time}|${anchorData.at(-1).time}|${anchorData.length}` : "";
    if (seriesRef.current.length && viewKey.current !== vk) {
      viewKey.current = vk;
      const apply = () => {
        if (chartRef.current !== chart) return;
        if (memberRef.current) memberRef.current.quietUntil = performance.now() + 400;
        // the other tiles are zoomed to a window: a tile that has just loaded joins it
        if (outer?.last && outer.zoom) { try { chart.timeScale().setVisibleRange(outer.last); return; } catch { /* no data there */ } }
        if (visibleRange) { try { chart.timeScale().setVisibleRange(visibleRange); } catch { /* no data */ } }
        else if (fit) { try { chart.timeScale().fitContent(); } catch { /* removed */ } }
      };
      apply();
      // autoSize measures the container after layout; re-apply once it has its real width
      setTimeout(apply, 60);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [series, logScale, rangeKey, gen]);

  // every chart carries a small download button (shown on hover; never part of a picture)
  const dl = () => {
    const c = chartRef.current?.takeScreenshot?.();
    if (c) c.toBlob((b) => { if (!b) return; const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = `${downloadName || "chart"}_${localToday()}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); });
  };
  const sendBlob = () => new Promise((res) => { const c = chartRef.current?.takeScreenshot?.(); if (!c) return res(null); c.toBlob(res, "image/png"); });
  return (
    <div className="tvwrap" style={{ position: "relative" }}>
      <div ref={el} className="chartbox" style={{ height }} />
      {legend && ohlcv ? <OhlcvLegend src={ohlcv} /> : title ? <div className="chart-title">{title}</div> : null}
      <button className="chart-dl" title="Download this chart (PNG)" onClick={dl} data-html2canvas-ignore><Ic n="down" /></button>
      <SendChartButton className="chart-dl chart-send" label={<Ic n="chat" />} tip="Send this chart to a chat" title={downloadName || ohlcv?.name || "Chart"} getBlob={sendBlob} link={() => window.location.hash || "#/home"} />
      {hover && (
        <div className="chart-hover" style={{ left: hover.x + 12, top: Math.max(0, hover.y - 22), borderColor: hover.color }}>
          <span style={{ color: hover.color }}>●</span> {hover.name} <b>{fmtHover(hover.v)}</b>
        </div>
      )}
    </div>
  );
}

/** Convert parallel arrays to line data, dropping nulls. */
export function lineData(times, values) {
  const out = [];
  for (let i = 0; i < times.length; i++) { const v = values[i]; if (v != null && Number.isFinite(v)) out.push({ time: times[i], value: v }); }
  return out;
}
export function candleData(b) {
  const out = [];
  for (let i = 0; i < b.time.length; i++) out.push({ time: b.time[i], open: b.open[i], high: b.high[i], low: b.low[i], close: b.close[i] });
  return out;
}
// Line colours, in this order everywhere. The first is ink: the thing you are looking at. The next seven were checked for
// colour-blind separation and contrast on both the black and the white background; the rest only appear past eight lines.
export const PALETTE = ["var(--ink)", "#2f86e8", "#ea6a28", "#00a888", "#cf8d00", "#e3588f", "#8069ea", "#ea5253", "#0a9a1f", "#64748b", "#0891b2", "#a16207", "#c026d3", "#4f46e5"];
