// Turns everything the chart lab can lay on a chart (studies, drawings, custom formulas,
// projections, the seasonal path, anchored VWAP / volume profile) into series specs:
//   { price: [spec], panes: [{ key, title, specs: [spec] }], notes: [string] }
// spec = { type: "line"|"histogram", data, options, priceLines?, markers? }. All maths is in engine/.
import { ichimoku, parabolicSar, supertrend, pivots, vwap, stochastic, adx, atrW, obv, cmf, adLine, volumeOscillator, roc, kst, bollinger, keltner, donchian, cci, williamsR, mfi, aroon, trix, cmo, ultimateOscillator, elderRay, forceIndex, easeOfMovement, chaikinOscillator, ppo, dpo, vortex, massIndex, coppock, stochRsi, momentum, awesomeOscillator, tsi, historicalVolatility, stdDev, linearRegression, envelope, choppiness, ulcerIndex, kama, alligator, chandelierExit, zigzag, fisherTransform, rvi, klinger, pvt, balanceOfPower, atrPercent, squeeze, relativeVolume, linRegChannel, turtle, fractals, darvasBoxes, vcp, wyckoff, hurst, relativeStrength } from "../../engine/studies.js";
import { frama, smiErgodic, cumulativeVolumeDelta, intradayIntensity, vwmacd, relativeVolatilityIndex, gapo, atrTrailingStop, volatilityStop, chandeKroll, percentTrailingStop, priceActionBars, pivotPoints, equalLevels, liquiditySweeps, premiumDiscount, morePatterns } from "../../engine/studiesExtra.js";
import { orderBlocks, supplyDemand, autoTrendlines, elliottImpulses, harmonicPatterns, gannFan, mesaCycle, dominantCycle, volatilityCones, demandIndex, priceVolumeRank, periodRanges } from "../../engine/studiesAuto.js";
import { zlema, smma, mcginley, alma, vwma, t3, accelerator, qstick, connorsRsi, volumeIndex, chaikinVolatility, zScore, starc, stdErrorBands, averageRangePct, volatilityRatio, upDownVolume, volumeZoneOscillator, schaffTrendCycle, stochasticMomentum, marketStructure, fairValueGaps } from "../../engine/studiesMore.js";
import { rsi as rsiCalc, macd as macdCalc } from "../../engine/indicators.js";
import { movingAverage, SOURCE_LABEL } from "../../engine/studies.js";

const GONE_NOTE = "An indicator is built on another one that is no longer on the chart (or would make a circle): it is drawn on the close instead.";
const RSC_NOTE = "RSC input needs a comparison series: pick one with \"Compare with\" (Chart lab) or open the RSC screens.";
import { geometry, measureStats, measureText } from "../../engine/drawings.js";
import { evalFormula, isCondition } from "../../engine/formula.js";
import { computeProjection } from "../../engine/projection.js";
import { volumeProfile, valueArea } from "../../engine/chartTools.js";
import { addSessions } from "../../engine/projection.js";
import { STUDIES } from "../../engine/studies.js";
import { makeResolver, isRef, describeInput, listInstances } from "../../engine/indicatorGraph.js";

// A study's settings as typed by the viewer -> usable numbers. Anything blank, not a number or out of
// range falls back to the study's starting value or is held to a range, so a typo can never freeze the
// page (a period of 1,000,000 once did) or draw nothing without saying why.
const START_PARAMS = Object.fromEntries(STUDIES.map((x) => [x.key, x.params || {}]));
const NOT_PERIOD = /^(hi|lo|level|bulge|trigger|scale|constant|pct|step|max|m|mult|w\d|wShort|wMid|wLong|bbK|kcMult|maxAtr|trendPct|maxLast|offset|sigma|vf|minPct)$/;
export function cleanParams(key, given, bars) {
  const d = START_PARAMS[key] || {}, g = given && typeof given === "object" ? given : {}, out = { ...d };
  const maxN = Math.max(2, Math.min(2000, bars || 2000));
  for (const [k, v] of Object.entries(g)) {
    const dv = d[k];
    if (typeof v === "string" && (typeof dv === "string" || dv == null || k === "source")) { if (v) out[k] = v; continue; }
    if (v === "" || v == null) continue;
    const x = +v;
    if (!Number.isFinite(x)) continue;
    if (typeof dv !== "number") { out[k] = x; continue; }
    const isMult = NOT_PERIOD.test(k) || (["bb", "bbpct", "mcginley", "stderr"].includes(key) && k === "k");
    if (k === "centered") out[k] = x ? 1 : 0;
    else if (/shift$/i.test(k)) out[k] = Math.min(500, Math.max(0, Math.round(x)));
    else if (isMult) out[k] = Math.min(1e12, Math.max(-1e12, x));
    else out[k] = Math.min(maxN, Math.max(1, Math.round(x)));
  }
  return out;
}

const num = (v) => typeof v === "number" && Number.isFinite(v);
const L = (time, vals, n = time.length) => { const out = []; for (let i = 0; i < n; i++) if (num(vals[i])) out.push({ time: time[i], value: vals[i] }); return out; };
const line = (data, color, extra = {}) => ({ type: "line", data, options: { color, lineWidth: 1, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false, ...extra } });

/** Index of the candle at or before a date. */
export function indexAt(time, t) {
  let lo = 0, hi = time.length - 1, k = 0;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (time[m] <= t) { k = m; lo = m + 1; } else hi = m - 1; }
  return k;
}

// The same indicator can be on a chart more than once (two RSIs, five moving averages ...; meeting 2026-12-09): the first
// copy keeps the study's own key (studies.rsi), every further copy is studies["rsi~<id>"] with its own settings. Each copy
// is drawn by the same code as the first, as if it were the only one, and its panes get their own keys.
export const baseKey = (k) => String(k).split("~")[0];
export const isCopyKey = (k) => String(k).includes("~");
export function studyOverlays(b, studies = {}, tf = "D") {
  const out = studyOverlaysOne(b, studies, tf);
  for (const [k, inst] of Object.entries(studies || {})) {
    if (!isCopyKey(k) || !inst?.on) continue;
    const base = baseKey(k);
    if (!STUDIES.some((x) => x.key === base)) continue;
    const o = studyOverlaysOne(b, { [base]: inst }, tf, studies);
    out.price.push(...o.price);
    out.panes.push(...o.panes.map((p) => ({ ...p, key: `${p.key}~${k.split("~")[1]}` })));
    out.levels.push(...o.levels); out.markers.push(...(o.markers || []));
    for (const n of o.notes) if (!out.notes.includes(n)) out.notes.push(n);
    if (o.paneMas?.length) (out.paneMas ||= []).push(...o.paneMas);
  }
  if (out.markers.length > 1) out.markers.sort((x, y) => (x.time < y.time ? -1 : x.time > y.time ? 1 : 0));
  arrangePanes(out, studies);
  return out;
}

// Where each indicator is shown (spec: new panel / add to an existing panel / overlay on the price chart). studies[k].join = the key of
// the pane to share, studies[k].display = "price" draws it over the candles on its own hidden scale (the consumers read pane.overlay),
// studies[k].hidden hides the pane but the series stays available to indicators built on it. A custom average defaults to its
// parent's pane (a moving average of RSI sits on the RSI panel); join: "new" gives it its own.
function arrangePanes(out, studies) {
  const byKey = new Map(out.panes.map((p) => [p.key, p]));
  const joinedAway = new Set();
  const keep = [];
  for (const p of out.panes) {
    const jk = p.join || studies?.[p.key]?.join;
    const tgt = jk && jk !== "new" && jk !== p.key ? byKey.get(jk) : null;
    if (tgt && !(tgt.join || studies?.[tgt.key]?.join) && !joinedAway.has(tgt.key)) { tgt.specs.push(...p.specs.filter((x) => !x.isBase)); joinedAway.add(p.key); continue; }
    if (studies?.[p.key]?.display === "price" || p.display === "price") p.overlay = true;
    // "its own panel": kept out of the shared indicator panel (an average given join "new" asked for the same)
    if (studies?.[p.key]?.display === "own" || jk === "new") p.own = true;
    if (studies?.[p.key]?.hidden) continue;
    keep.push(p);
  }
  out.panes = keep;
}

function studyOverlaysOne(b, studies = {}, tf = "D", all = studies) {
  const out = { price: [], panes: [], notes: [], levels: [], markers: [] };
  if (!b?.time?.length) return out;
  const t = b.time, { high: h, low: l, close: c, open: o } = b, v = b.volume || c.map(() => 0);
  const colored = (vals, dir, k) => { const up = studies[k]?.upColor || "#16a34a", dn = studies[k]?.downColor || "#dc2626"; const d = []; for (let i = 0; i < t.length; i++) if (num(vals[i])) d.push({ time: t[i], value: vals[i], color: dir[i] > 0 ? up : dn }); return d; };
  let histKey = null; // the study being drawn, so its histograms take its up / down colours
  const on = (k) => { const r = studies[k]?.on; if (r) histKey = k; return r; };
  const cleaned = {};
  const P = (k) => (cleaned[k] ??= cleanParams(k, studies[k]?.params, t.length));
  const col = (k, d) => studies[k]?.color || d;
  // every study's Style: line width for all its lines, colour for its main line (first line it draws)
  const style = (k, p0, q0) => {
    const w = +studies[k]?.width, c0 = studies[k]?.color;
    const specs = [...out.price.slice(p0), ...out.panes.slice(q0).flatMap((p) => p.specs)].filter((x) => x.type === "line");
    if (w > 0) for (const x of specs) x.options = { ...x.options, lineWidth: w };
    if (c0 && specs[0] && !["psar", "supertrend", "zigzag"].includes(k)) specs[0].options = { ...specs[0].options, color: c0 };
  };
  // price input ("source") for studies built on one series, as on TradingView
  const SRC = { close: c, open: o || c, high: h, low: l, hl2: h.map((x, i) => (x + l[i]) / 2), hlc3: h.map((x, i) => (x + l[i] + c[i]) / 3), ohlc4: h.map((x, i) => ((o ? o[i] : c[i]) + x + l[i] + c[i]) / 4) };
  // derived inputs (own-panel studies only): RSI(14) of the close, RSI of that RSI, RSC vs the comparison series
  const rsiP = rsiCalc(c, 14);
  Object.assign(SRC, { rsi: rsiP, rsi2: rsiCalc(rsiP, 14), rsc: Array.isArray(b.rsc) ? b.rsc : c.map(() => null) });
  // an input is a price series, one of the legacy derived ones above, or one output of another indicator ("ind:<key>:<output>"), at any depth
  const graph = makeResolver(all, SRC);
  const srcOf = (src) => SRC[src] || graph(src);
  const S = (k) => {
    const src = P(k).source;
    if (src === "rsc" && !Array.isArray(b.rsc)) { if (!out.notes.includes(RSC_NOTE)) out.notes.push(RSC_NOTE); }
    if (isRef(src) && !graph(src) && !out.notes.includes(GONE_NOTE)) out.notes.push(GONE_NOTE);
    return srcOf(src) || c;
  };
  const srcName = (k, dflt) => { const src = P(k).source; if (isRef(src)) return ` of ${describeInput(all, src)}`; return src && src !== dflt && SOURCE_LABEL[src] ? ` of ${SOURCE_LABEL[src]}` : ""; };
  // a moving average of RSI / RSI of RSI / RSC is not a price: it gets its own pane, with the series it averages drawn faintly beside it
  const DERIVED = ["rsi", "rsi2", "rsc"];
  const derivedMa = (key, kind, n, src, color, width, joinPref) => {
    if (isRef(src)) {
      // an average of another indicator's output: on that indicator's panel unless told otherwise; an average of an average is a price-level line
      const base = graph(src) || c, parent = src.split(":").slice(1, -1).join(":"), pk = listInstances(all).find((i) => i.key === parent);
      const title = `${kind} ${n} of ${describeInput(all, src)}`;
      if (pk && pk.group === "ma") { out.price.push(line(L(t, movingAverage(kind, base, n)), color, { title, lineWidth: width })); return; }
      out.panes.push({ key, title, own: joinPref === "new" || undefined, join: joinPref === "new" ? undefined : joinPref || parent, specs: [{ ...line(L(t, base), "#64748b", { title: describeInput(all, src) }), isBase: true }, line(L(t, movingAverage(kind, base, n)), color, { title: `${kind} ${n}`, lineWidth: width })] });
      return;
    }
    // RSI and RSC already have a pane on the chart: the average is drawn ON that pane, as a second line (Chart lab reads out.paneMas)
    if (src === "rsi" || src === "rsc") { (out.paneMas ||= []).push({ src, kind, n, color, width }); return; }
    const base = SRC[src];
    if (src === "rsc" && !Array.isArray(b.rsc) && !out.notes.includes(RSC_NOTE)) out.notes.push(RSC_NOTE);
    out.panes.push({ key, title: `${kind} ${n} of ${SOURCE_LABEL[src] || src}`, specs: [line(L(t, base), "#64748b", { title: SOURCE_LABEL[src] || src }), line(L(t, movingAverage(kind, base, n)), color, { title: `${kind} ${n}`, lineWidth: width })] });
  };
  // custom moving averages: any number, each its own type / period / colour (studies.mas = [{id, on, kind, n, color, width, source}])
  for (const m of Array.isArray(studies.mas) ? studies.mas : []) {
    if (!m || m.on === false) continue;
    const n = Math.min(2000, Math.max(1, Math.round(+m.n) || 20)), kind = String(m.kind || "SMA").toUpperCase();
    if (DERIVED.includes(m.source) || isRef(m.source)) { derivedMa(`cma-${m.id}`, kind, n, m.source, m.color || "#38bdf8", +m.width || 2, m.join); continue; }
    out.price.push(line(L(t, movingAverage(kind, srcOf(m.source) || c, n)), m.color || "#38bdf8", { title: `${kind} ${n}`, lineWidth: +m.width || 2 }));
  }
  if (on("ichimoku")) { const p0 = out.price.length, q0 = out.panes.length; {
    const ic = ichimoku(h, l, c, { tenkan: +P("ichimoku").tenkan || 9, kijun: +P("ichimoku").kijun || 26, spanB: +P("ichimoku").spanB || 52, shift: Math.max(0, Math.round(+P("ichimoku").shift || 26)) });
    const ext = [...t]; for (let k = 1; k <= ic.shift; k++) ext.push(addSessions(t[t.length - 1], k, tf));
    out.price.push(line(L(t, ic.tenkan), "#38bdf8", { title: "Tenkan" }), line(L(t, ic.kijun), "#f43f5e", { title: "Kijun" }),
      line(L(ext, ic.spanA, ext.length), "#22c55e", { title: "Span A" }), line(L(ext, ic.spanB, ext.length), "#ef4444", { title: "Span B" }),
      line(L(t, ic.chikou), "#a3a3a3", { title: "Chikou", lineStyle: 2 }));
    out.notes.push(`Ichimoku: cloud = Span A (green) / Span B (red), drawn ${ic.shift} candles ahead; Chikou = close drawn ${ic.shift} back.`);
  } style("ichimoku", p0, q0); }
  if (on("psar")) { const p0 = out.price.length, q0 = out.panes.length; {
    const p = parabolicSar(h, l, +P("psar").step || 0.02, +P("psar").max || 0.2);
    out.price.push({ type: "line", data: colored(p.sar, p.dir, "psar"), options: { lineWidth: 1, lineVisible: false, pointMarkersVisible: true, pointMarkersRadius: 1.5, lastValueVisible: false, priceLineVisible: false, title: "SAR" } });
  } style("psar", p0, q0); }
  if (on("supertrend")) { const p0 = out.price.length, q0 = out.panes.length; {
    const s = supertrend(h, l, c, +P("supertrend").n || 10, +P("supertrend").m || 3);
    out.price.push({ type: "line", data: colored(s.line, s.dir, "supertrend"), options: { lineWidth: 2, lastValueVisible: false, priceLineVisible: false, title: "Supertrend" } });
  } style("supertrend", p0, q0); }
  if (on("pivots")) { const p0 = out.price.length, q0 = out.panes.length; {
    const pv = pivots(h, l, c, o, P("pivots").kind || "standard").at(-1);
    if (pv) out.levels.push(...Object.entries(pv).map(([k, val]) => ({ price: val, color: k === "P" ? col("pivots", "#e5e7eb") : k.startsWith("R") ? studies.pivots?.downColor || "#f87171" : studies.pivots?.upColor || "#4ade80", title: `${k} ${val.toFixed(2)}` })));
    out.notes.push(`Pivot points (${P("pivots").kind || "standard"}) for the next candle, from the last completed one.`);
  } style("pivots", p0, q0); }
  if (on("vwap")) { const p0 = out.price.length, q0 = out.panes.length; { const w = vwap(t, h, l, c, v, { session: P("vwap").session && P("vwap").session !== "Auto" ? P("vwap").session : tf === "D" ? "M" : "Y" }); out.price.push(line(L(t, w.vwap), col("vwap", "#f59e0b"), { title: "VWAP", lineWidth: 2 })); } style("vwap", p0, q0); }
  // price-pane channels; every number comes from the study's own boxes
  const N = (k, f, d) => { const x = +P(k)[f]; return P(k)[f] !== "" && P(k)[f] != null && Number.isFinite(x) ? x : d; };
  if (on("bb")) { const p0 = out.price.length, q0 = out.panes.length; { const x = bollinger(S("bb"), N("bb", "n", 20), N("bb", "k", 2)); out.price.push(line(L(t, x.upper), col("bb", "#a78bfa"), { title: "BB upper" }), line(L(t, x.mid), col("bb", "#a78bfa"), { title: "BB mid", lineStyle: 2 }), line(L(t, x.lower), col("bb", "#a78bfa"), { title: "BB lower" })); } style("bb", p0, q0); }
  if (on("keltner")) { const p0 = out.price.length, q0 = out.panes.length; { const x = keltner(h, l, c, N("keltner", "n", 20), N("keltner", "atr", 10), N("keltner", "mult", 2)); out.price.push(line(L(t, x.upper), col("keltner", "#f472b6"), { title: "KC upper" }), line(L(t, x.mid), col("keltner", "#f472b6"), { title: "KC mid", lineStyle: 2 }), line(L(t, x.lower), col("keltner", "#f472b6"), { title: "KC lower" })); } style("keltner", p0, q0); }
  if (on("donchian")) { const p0 = out.price.length, q0 = out.panes.length; { const x = donchian(h, l, N("donchian", "n", 20)); out.price.push(line(L(t, x.upper), col("donchian", "#2dd4bf"), { title: "DC upper" }), line(L(t, x.mid), col("donchian", "#2dd4bf"), { title: "DC mid", lineStyle: 2 }), line(L(t, x.lower), col("donchian", "#2dd4bf"), { title: "DC lower" })); } style("donchian", p0, q0); }
  // plain moving averages (any number: further copies are drawn by studyOverlays above), RSI and MACD: the basics, so a chart needs no other settings page
  for (const [k, dc] of [["ma", "#38bdf8"], ["ma2", "#f59e0b"], ["ma3", "#a78bfa"]]) if (on(k)) { const p0 = out.price.length, q0 = out.panes.length; { const kind = P(k).kind || "EMA", n = N(k, "n", 20); if (DERIVED.includes(P(k).source) || isRef(P(k).source)) derivedMa(k, kind, n, P(k).source, col(k, dc), 2, studies[k]?.join); else out.price.push(line(L(t, movingAverage(kind, S(k), n)), col(k, dc), { title: `${kind} ${n}`, lineWidth: 2 })); } style(k, p0, q0); }
  // a colour picked for the study recolours its main line
  const pane = (key, title, specs, sk = key) => {
    const c0 = studies[sk]?.color, s0 = c0 && specs.find((x) => x.type === "line");
    if (s0) s0.options = { ...s0.options, color: c0 };
    out.panes.push({ key, title, specs });
  };
  const UPC = (k) => studies[k]?.upColor || "#16a34a", DNC = (k) => studies[k]?.downColor || "#dc2626";
  const lv = (k, hi, lo) => [{ price: N(k, "hi", hi), color: DNC(k) }, { price: N(k, "lo", lo), color: UPC(k) }];
  const zero = [{ price: 0, color: "#6b7280" }];
  const hist = (vals, title, k = histKey) => ({ type: "histogram", data: L(t, vals).map((x) => ({ ...x, color: x.value >= 0 ? UPC(k) : DNC(k) })), options: { title } });
  const main = (vals, color, title, priceLines) => ({ ...line(L(t, vals), color, { title, lineWidth: 2 }), ...(priceLines ? { priceLines } : {}) });
  if (on("rsi")) { const p0 = out.price.length, q0 = out.panes.length; { const n = N("rsi", "n", 14); pane("rsi", `RSI (${n})${srcName("rsi", "close")}`, [main(rsiCalc(S("rsi"), n), "#a78bfa", "RSI", lv("rsi", 70, 30))]); if (P("rsi").source === "rsi" || P("rsi").source === "rsi2") out.panes[out.panes.length - 1].chain = "rsi"; } style("rsi", p0, q0); }
  if (on("rsi2")) { const p0 = out.price.length, q0 = out.panes.length; { const n = N("rsi2", "n", 14); pane("rsi2", `RSI (${n}) of ${SOURCE_LABEL[P("rsi2").source] || "RSI"}`, [main(rsiCalc(S("rsi2"), n), "#f472b6", "RSI of RSI", lv("rsi2", 70, 30))]); } style("rsi2", p0, q0); }
  if (on("macd")) { const p0 = out.price.length, q0 = out.panes.length; { const m = macdCalc(S("macd"), N("macd", "fast", 12), N("macd", "slow", 26), N("macd", "signal", 9)); pane("macd", `MACD (${N("macd", "fast", 12)}, ${N("macd", "slow", 26)}, ${N("macd", "signal", 9)})`, [hist(m.hist, "Histogram", "macd"), main(m.line, "#38bdf8", "MACD", zero), line(L(t, m.signal), "#f59e0b", { title: "Signal" })]); } style("macd", p0, q0); }
  if (on("bbpct")) { const p0 = out.price.length, q0 = out.panes.length; { const x = bollinger(S("bbpct"), N("bbpct", "n", 20), N("bbpct", "k", 2)); pane("bbpct", "Bollinger %B", [main(x.pctB, "#a78bfa", "%B", [{ price: 1, color: "#dc2626" }, { price: 0, color: "#16a34a" }])]); pane("bbw", "Bollinger bandwidth %", [main(x.width, "#a78bfa", "Width %")]); } style("bbpct", p0, q0); }
  if (on("cci")) { const p0 = out.price.length, q0 = out.panes.length; pane("cci", "CCI", [main(cci(h, l, c, N("cci", "n", 20), N("cci", "constant", 0.015)), "#38bdf8", "CCI", lv("cci", 100, -100))]); style("cci", p0, q0); }
  if (on("willr")) { const p0 = out.price.length, q0 = out.panes.length; pane("willr", "Williams %R", [main(williamsR(h, l, c, N("willr", "n", 14)), "#38bdf8", "%R", lv("willr", -20, -80))]); style("willr", p0, q0); }
  if (on("mfi")) { const p0 = out.price.length, q0 = out.panes.length; pane("mfi", "MFI", [main(mfi(h, l, c, v, N("mfi", "n", 14)), "#f59e0b", "MFI", lv("mfi", 80, 20))]); style("mfi", p0, q0); }
  if (on("aroon")) { const p0 = out.price.length, q0 = out.panes.length; { const x = aroon(h, l, N("aroon", "n", 25)); pane("aroon", "Aroon", [main(x.up, "#16a34a", "Up"), line(L(t, x.down), "#dc2626", { title: "Down", lineWidth: 2 })]); pane("aroonOsc", "Aroon oscillator", [main(x.osc, "#38bdf8", "Osc", zero)]); } style("aroon", p0, q0); }
  if (on("trix")) { const p0 = out.price.length, q0 = out.panes.length; { const x = trix(S("trix"), N("trix", "n", 15), N("trix", "signal", 9)); pane("trix", "TRIX", [main(x.trix, "#38bdf8", "TRIX", zero), line(L(t, x.signal), "#f59e0b", { title: "Signal" })]); } style("trix", p0, q0); }
  if (on("cmo")) { const p0 = out.price.length, q0 = out.panes.length; pane("cmo", "CMO", [main(cmo(S("cmo"), N("cmo", "n", 9)), "#38bdf8", "CMO", lv("cmo", 50, -50))]); style("cmo", p0, q0); }
  // owner's second indicator list (engine/studiesMore.js)
  const maLine = (k, vals, color, title) => { const p0 = out.price.length, q0 = out.panes.length; out.price.push(line(L(t, vals), col(k, color), { title, lineWidth: 2 })); style(k, p0, q0); };
  if (on("zlema")) maLine("zlema", zlema(S("zlema"), N("zlema", "n", 21)), "#22d3ee", "ZLEMA");
  if (on("alma")) maLine("alma", alma(S("alma"), N("alma", "n", 9), N("alma", "offset", 0.85), N("alma", "sigma", 6)), "#a78bfa", "ALMA");
  if (on("mcginley")) maLine("mcginley", mcginley(S("mcginley"), N("mcginley", "n", 14), N("mcginley", "k", 0.6)), "#f59e0b", "McGinley");
  if (on("vwma")) maLine("vwma", vwma(c, v, N("vwma", "n", 20)), "#34d399", "VWMA");
  if (on("smma")) maLine("smma", smma(S("smma"), N("smma", "n", 14)), "#fb7185", "SMMA");
  if (on("t3")) maLine("t3", t3(S("t3"), N("t3", "n", 5), N("t3", "vf", 0.7)), "#60a5fa", "T3");
  if (on("starc")) { const p0 = out.price.length, q0 = out.panes.length; { const x = starc(h, l, c, N("starc", "n", 6), N("starc", "atr", 15), N("starc", "mult", 2)); out.price.push(line(L(t, x.upper), col("starc", "#f472b6"), { title: "STARC upper" }), line(L(t, x.mid), "#9ca3af", { title: "STARC mid", lineStyle: 2 }), line(L(t, x.lower), "#f472b6", { title: "STARC lower" })); } style("starc", p0, q0); }
  if (on("stderr")) { const p0 = out.price.length, q0 = out.panes.length; { const x = stdErrorBands(c, N("stderr", "n", 21), N("stderr", "k", 2)); out.price.push(line(L(t, x.upper), col("stderr", "#2dd4bf"), { title: "SE upper" }), line(L(t, x.mid), "#9ca3af", { title: "Regression", lineStyle: 2 }), line(L(t, x.lower), "#2dd4bf", { title: "SE lower" })); } style("stderr", p0, q0); }
  if (on("structure")) { const x = marketStructure(h, l, c, N("structure", "n", 3)); for (const s of x.swings) out.markers.push({ time: t[s.i], position: s.type === "high" ? "aboveBar" : "belowBar", shape: s.type === "high" ? "arrowDown" : "arrowUp", color: s.label === "HH" || s.label === "HL" ? UPC("structure") : s.label === "H" || s.label === "L" ? "#9ca3af" : DNC("structure"), text: s.label }); for (const e of x.events) out.markers.push({ time: t[e.i], position: e.dir > 0 ? "belowBar" : "aboveBar", shape: "circle", color: e.dir > 0 ? UPC("structure") : DNC("structure"), text: e.kind }); out.notes.push(`Market structure: swings need ${N("structure", "n", 3)} candles on each side. BOS = a close beyond the last swing in the trend's direction; CHOCH = the first such break against it. Rule-based labels, not a forecast.`); }
  if (on("fvg")) { const g = fairValueGaps(h, l, c, N("fvg", "minPct", 0.2)).slice(-N("fvg", "maxShown", 12)); for (const x of g) out.markers.push({ time: t[x.i], position: x.dir > 0 ? "belowBar" : "aboveBar", shape: x.dir > 0 ? "arrowUp" : "arrowDown", color: x.dir > 0 ? UPC("fvg") : DNC("fvg"), text: "FVG" }); out.notes.push(`Fair value gaps: ${g.length} shown (3-candle gaps of at least ${N("fvg", "minPct", 0.2)}% of price).`); }
  // owner's lists of 2026-12-05 (engine/studiesExtra.js)
  if (on("frama")) maLine("frama", frama(h, l, S("frama"), N("frama", "n", 16)), "#f59e0b", "FRAMA");
  if (on("smiErgodic")) { const p0 = out.price.length, q0 = out.panes.length; { const x = smiErgodic(S("smiErgodic"), N("smiErgodic", "r", 5), N("smiErgodic", "s", 20), N("smiErgodic", "sig", 5)); pane("smiErgodic", "SMI Ergodic", [main(x.smi, "#38bdf8", "SMI", zero), line(L(t, x.signal), "#f59e0b", { title: "Signal", lineWidth: 1 })]); } style("smiErgodic", p0, q0); }
  if (on("cvd")) { const p0 = out.price.length, q0 = out.panes.length; { const x = cumulativeVolumeDelta(h, l, c, v, N("cvd", "n", 20)); pane("cvd", "CVD (estimate)", [main(x.cvd, "#a78bfa", "CVD"), line(L(t, x.signal), "#f59e0b", { title: "Signal", lineWidth: 1 })]); pane("netvol", "Net volume (estimate)", [hist(x.net, "Net volume", "cvd")], "cvd"); } style("cvd", p0, q0); }
  if (on("iii")) { const p0 = out.price.length, q0 = out.panes.length; pane("iii", "Intraday Intensity %", [main(intradayIntensity(h, l, c, v, N("iii", "n", 21)), "#34d399", "II%", zero)]); style("iii", p0, q0); }
  if (on("vwmacd")) { const p0 = out.price.length, q0 = out.panes.length; { const x = vwmacd(S("vwmacd"), v, N("vwmacd", "fast", 12), N("vwmacd", "slow", 26), N("vwmacd", "sig", 9)); pane("vwmacd", "Volume-weighted MACD", [hist(x.hist, "Hist", "vwmacd"), main(x.macd, "#38bdf8", "VW-MACD", zero), line(L(t, x.signal), "#f59e0b", { title: "Signal", lineWidth: 1 })]); } style("vwmacd", p0, q0); }
  if (on("rviVol")) { const p0 = out.price.length, q0 = out.panes.length; pane("rviVol", "Relative Volatility Index", [main(relativeVolatilityIndex(S("rviVol"), N("rviVol", "n", 10), N("rviVol", "smooth", 14)), "#fb7185", "RVI", lv("rviVol", 60, 40))]); style("rviVol", p0, q0); }
  if (on("gapo")) { const p0 = out.price.length, q0 = out.panes.length; pane("gapo", "GAPO", [main(gapo(h, l, N("gapo", "n", 5)), "#2dd4bf", "GAPO")]); style("gapo", p0, q0); }
  const stopLine = (k, s, name, c0) => { const up = s.stop.map((x, i) => (s.dir[i] > 0 ? x : null)), dn = s.stop.map((x, i) => (s.dir[i] < 0 ? x : null)); out.price.push(line(L(t, up), studies[k]?.upColor || UPC(k), { title: `${name} (long)`, lineWidth: 2 }), line(L(t, dn), studies[k]?.downColor || DNC(k), { title: `${name} (short)`, lineWidth: 2 })); void c0; };
  if (on("atrStop")) { const p0 = out.price.length, q0 = out.panes.length; stopLine("atrStop", atrTrailingStop(h, l, c, N("atrStop", "n", 14), N("atrStop", "mult", 3)), "ATR stop"); style("atrStop", p0, q0); }
  if (on("volStop")) { const p0 = out.price.length, q0 = out.panes.length; stopLine("volStop", volatilityStop(h, l, c, N("volStop", "n", 20), N("volStop", "mult", 2)), "Vol stop"); style("volStop", p0, q0); }
  if (on("pctStop")) { const p0 = out.price.length, q0 = out.panes.length; stopLine("pctStop", percentTrailingStop(c, N("pctStop", "pct", 5)), "% stop"); style("pctStop", p0, q0); }
  if (on("ckStop")) { const p0 = out.price.length, q0 = out.panes.length; { const x = chandeKroll(h, l, c, N("ckStop", "p", 10), N("ckStop", "x", 1), N("ckStop", "q", 9)); out.price.push(line(L(t, x.stopLong), UPC("ckStop"), { title: "Chande Kroll long stop", lineWidth: 2 }), line(L(t, x.stopShort), DNC("ckStop"), { title: "Chande Kroll short stop", lineWidth: 2 })); } style("ckStop", p0, q0); }
  if (on("barsPA")) { const x = priceActionBars(h, l, N("barsPA", "nr", 7)).slice(-N("barsPA", "maxShown", 20)); for (const m of x) out.markers.push({ time: t[m.i], position: m.kind === "IB" ? "belowBar" : "aboveBar", shape: "circle", color: m.kind === "IB" ? UPC("barsPA") : m.kind === "OB" ? DNC("barsPA") : "#f59e0b", text: m.kind }); out.notes.push(`Inside (IB) / outside (OB) bars and narrow-range NR${N("barsPA", "nr", 7)} bars: last ${x.length} shown.`); }
  if (on("pivotHL")) { const x = pivotPoints(h, l, N("pivotHL", "left", 5), N("pivotHL", "right", 5)).slice(-N("pivotHL", "maxShown", 20)); for (const m of x) out.markers.push({ time: t[m.i], position: m.type === "high" ? "aboveBar" : "belowBar", shape: m.type === "high" ? "arrowDown" : "arrowUp", color: m.type === "high" ? DNC("pivotHL") : UPC("pivotHL"), text: m.type === "high" ? "PH" : "PL" }); out.notes.push(`Pivot highs / lows: last ${x.length} shown; each is confirmed ${N("pivotHL", "right", 5)} bars after it forms.`); }
  if (on("equalHL")) { const x = equalLevels(h, l, N("equalHL", "left", 3), N("equalHL", "tol", 1)).slice(-N("equalHL", "maxShown", 20)); for (const m of x) out.markers.push({ time: t[m.i], position: m.type === "high" ? "aboveBar" : "belowBar", shape: "square", color: m.type === "high" ? DNC("equalHL") : UPC("equalHL"), text: m.type === "high" ? "EQH" : "EQL" }); out.notes.push(`Equal highs / lows (within ${N("equalHL", "tol", 1)}%): last ${x.length} shown.`); }
  if (on("sweeps")) { const x = liquiditySweeps(h, l, c, N("sweeps", "n", 20)).slice(-N("sweeps", "maxShown", 20)); for (const m of x) out.markers.push({ time: t[m.i], position: m.dir > 0 ? "belowBar" : "aboveBar", shape: m.dir > 0 ? "arrowUp" : "arrowDown", color: m.dir > 0 ? UPC("sweeps") : DNC("sweeps"), text: "SWEEP" }); out.notes.push(`Liquidity sweeps (wick beyond the ${N("sweeps", "n", 20)}-bar extreme, close back inside): last ${x.length} shown.`); }
  if (on("premDisc")) { const p0 = out.price.length, q0 = out.panes.length; { const x = premiumDiscount(h, l, N("premDisc", "n", 60)); out.price.push(line(L(t, x.top), DNC("premDisc"), { title: "Range high (premium)" }), line(L(t, x.mid), "#9ca3af", { title: "Equilibrium", lineStyle: 2 }), line(L(t, x.bot), UPC("premDisc"), { title: "Range low (discount)" })); } style("premDisc", p0, q0); }
  if (on("candlesMore")) { const x = morePatterns(o || c, h, l, c, { bodyPct: N("candlesMore", "bodyPct", 90), gapPct: N("candlesMore", "gapPct", 1) }).slice(-N("candlesMore", "maxShown", 20)); for (const m of x) out.markers.push({ time: t[m.i], position: m.dir > 0 ? "belowBar" : "aboveBar", shape: m.dir > 0 ? "arrowUp" : "arrowDown", color: m.dir > 0 ? UPC("candlesMore") : DNC("candlesMore"), text: m.label }); out.notes.push(`Marubozu, harami, tweezers and gaps: last ${x.length} shown.`); }
  // automatic structure, cycle and range tools (engine/studiesAuto.js): rule-based detections, descriptive, never forecasts
  // a detector line never sits on the price axis unless it is labelled, and never stretches the scale past the candles
  const seg = (i0, p0, i1, p1, color, title, extra = {}) => line([{ time: t[i0], value: p0 }, { time: t[i1], value: p1 }].filter((d, k, a) => d.time != null && (k === 0 || d.time > a[0].time)), color, { title, lastValueVisible: !!title, ...extra });
  const pLo = Math.min(...l.filter(num)), pHi = Math.max(...h.filter(num)), pPad = (pHi - pLo) * 0.25;
  const inRange = (sp) => (sp.data || []).every((d) => !Number.isFinite(d.value) || (d.value >= pLo - pPad && d.value <= pHi + pPad && d.value > 0));
  const keepInRange = (p0) => { const kept = out.price.slice(p0).filter(inRange); out.price.length = p0; out.price.push(...kept); };
  if (on("orderBlocks")) { const g0 = out.price.length; const x = orderBlocks(o || c, h, l, c, N("orderBlocks", "mult", 1.5), N("orderBlocks", "atr", 14)).filter((z) => z.open || !N("orderBlocks", "openOnly", 1)).slice(-N("orderBlocks", "maxShown", 6)); x.forEach((z, j) => { const col = z.dir > 0 ? UPC("orderBlocks") : DNC("orderBlocks"); out.price.push(seg(z.i, z.top, z.end, z.top, col, j >= x.length - 2 ? (z.dir > 0 ? "Bullish OB" : "Bearish OB") : ""), seg(z.i, z.bot, z.end, z.bot, col, "", { lineStyle: 2 })); }); keepInRange(g0); out.notes.push(`Order blocks (last opposite candle before a ${N("orderBlocks", "mult", 1.5)} x ATR move): ${x.length} shown${N("orderBlocks", "openOnly", 1) ? ", untouched ones only" : ""}.`); }
  if (on("supplyDemand")) { const g0 = out.price.length; const x = supplyDemand(o || c, h, l, c, N("supplyDemand", "mult", 2), N("supplyDemand", "base", 0.8), 14).slice(-N("supplyDemand", "maxShown", 6)); x.forEach((z, j) => { const col = z.dir > 0 ? UPC("supplyDemand") : DNC("supplyDemand"); out.price.push(seg(z.i, z.top, z.end, z.top, col, j >= x.length - 2 ? (z.dir > 0 ? "Demand zone" : "Supply zone") : ""), seg(z.i, z.bot, z.end, z.bot, col, "", { lineStyle: 2 })); }); keepInRange(g0); out.notes.push(`Supply / demand zones (tight base then a ${N("supplyDemand", "mult", 2)} x ATR move): ${x.length} shown.`); }
  if (on("autoTrend")) { const g0 = out.price.length; const x = autoTrendlines(h, l, N("autoTrend", "pct", 5)); for (const z of x) out.price.push(seg(z.i0, z.p0, z.i1, z.p1, z.kind === "support" ? UPC("autoTrend") : DNC("autoTrend"), z.kind === "support" ? "Support trendline" : "Resistance trendline", { lineWidth: 2 })); keepInRange(g0); out.notes.push(`Trendlines through the last two swing lows and highs (swings = ${N("autoTrend", "pct", 5)}% reversals).`); }
  if (on("elliott")) { const g0 = out.price.length; const x = elliottImpulses(h, l, N("elliott", "pct", 5), N("elliott", "maxShown", 3)); for (const z of x) { z.points.forEach((p, k) => { if (k) out.price.push(seg(z.points[k - 1].i, z.points[k - 1].price, p.i, p.price, col("elliott", "#f59e0b"), k === 5 ? (z.up ? "Impulse (up)" : "Impulse (down)") : "")); out.markers.push({ time: t[p.i], position: p.type === "high" ? "aboveBar" : "belowBar", shape: "circle", color: col("elliott", "#f59e0b"), text: String(k) }); }); } keepInRange(g0); out.notes.push(`Elliott impulse candidates from swings (wave 2 holds the start, wave 3 not the shortest, wave 4 clear of wave 1): ${x.length} found. A candidate, not a forecast.`); }
  if (on("harmonic")) { const g0 = out.price.length; const x = harmonicPatterns(h, l, N("harmonic", "pct", 4), N("harmonic", "tol", 0.05), N("harmonic", "maxShown", 4)); for (const z of x) { const cc = z.bull ? UPC("harmonic") : DNC("harmonic"); z.points.forEach((p, k) => { if (k) out.price.push(seg(z.points[k - 1].i, z.points[k - 1].price, p.i, p.price, cc, k === 4 ? `${z.name} (${z.bull ? "bullish" : "bearish"})` : "")); }); const d = z.points[4]; out.markers.push({ time: t[d.i], position: z.bull ? "belowBar" : "aboveBar", shape: z.bull ? "arrowUp" : "arrowDown", color: cc, text: z.name }); } keepInRange(g0); out.notes.push(`Harmonic XABCD (Gartley, Bat, Butterfly, Crab) by retracement ratios within ${N("harmonic", "tol", 0.05)}: ${x.length} found.`); }
  if (on("gannFan")) { const g0 = out.price.length; const x = gannFan(h, l, c, N("gannFan", "pct", 5), N("gannFan", "unit", 0)); x.map((g) => { const lim = g.p1 < g.p0 ? Math.max(pLo * 0.98, 1e-9) : pHi + pPad; const over = g.p1 < g.p0 ? g.p1 < lim : g.p1 > lim; if (!over || g.i1 === g.i0) return g; const f = (lim - g.p0) / (g.p1 - g.p0); const i1 = Math.max(g.i0 + 1, Math.floor(g.i0 + f * (g.i1 - g.i0))); return { ...g, i1, p1: g.p0 + ((g.p1 - g.p0) * (i1 - g.i0)) / (g.i1 - g.i0) }; }).forEach((g) => out.price.push(seg(g.i0, g.p0, g.i1, g.p1, g.label === "1x1" ? col("gannFan", "#f59e0b") : "#9ca3af", `Gann ${g.label}`, g.label === "1x1" ? { lineWidth: 2 } : { lineStyle: 2 }))); keepInRange(g0); out.notes.push(`Gann fan from the last swing; 1x1 = ${N("gannFan", "unit", 0) > 0 ? N("gannFan", "unit", 0) : "latest ATR"} per bar.`); }
  if (on("mesa")) { const p0 = out.price.length, q0 = out.panes.length; { const x = mesaCycle(c, N("mesa", "fast", 0.5), N("mesa", "slow", 0.05)); out.price.push(line(L(t, x.mama), col("mesa", "#f59e0b"), { title: "MAMA", lineWidth: 2 }), line(L(t, x.fama), "#38bdf8", { title: "FAMA" })); } style("mesa", p0, q0); }
  if (on("cycleSine")) { const p0 = out.price.length, q0 = out.panes.length; { const x = mesaCycle(c); pane("cycleSine", "Sine wave (Hilbert cycle)", [main(x.sine, "#38bdf8", "Sine"), line(L(t, x.lead), "#f59e0b", { title: "Lead sine" }), line(L(t, x.period.map((v) => (v == null ? null : (v / 50) * 2 - 1))), "#6b7280", { title: "Period (scaled)", lineStyle: 2 })]); } style("cycleSine", p0, q0); }
  if (on("timeCycles")) { const dc = N("timeCycles", "period", 0) > 0 ? { p: N("timeCycles", "period", 0) } : dominantCycle(c, N("timeCycles", "win", 250), N("timeCycles", "min", 8), N("timeCycles", "max", 120)); if (dc) { let lo = c.length - 1; for (let i = Math.max(0, c.length - dc.p); i < c.length; i++) if (l[i] < l[lo] || lo === c.length - 1) lo = i; for (let k = lo; k >= 0 && out.markers.length < 400; k -= dc.p) out.markers.push({ time: t[k], position: "belowBar", shape: "square", color: col("timeCycles", "#a78bfa"), text: "C" }); out.notes.push(`Time cycle: ${dc.p} bars${dc.r != null ? ` (autocorrelation ${dc.r.toFixed(2)})` : ""}; marks every ${dc.p} bars back from the latest low.`); } else out.notes.push("Time cycles: no repeating cycle found in the window."); }
  if (on("volCones")) { const x = volatilityCones(c, [5, 10, 21, 63, 126, 252], N("volCones", "low", 10), N("volCones", "high", 90)); for (const z of x) out.notes.push(`Vol cone ${z.horizon}d: now ${z.now.toFixed(1)}% (min ${z.min.toFixed(1)}, ${N("volCones", "low", 10)}th ${z.low.toFixed(1)}, median ${z.median.toFixed(1)}, ${N("volCones", "high", 90)}th ${z.high.toFixed(1)}, max ${z.max.toFixed(1)})`); if (!x.length) out.notes.push("Volatility cones need more history."); }
  if (on("demandIdx")) { const p0 = out.price.length, q0 = out.panes.length; pane("demandIdx", "Demand Index (simplified)", [main(demandIndex(c, v, N("demandIdx", "n", 10)), "#34d399", "DI", zero)]); style("demandIdx", p0, q0); }
  if (on("pvr")) { const p0 = out.price.length, q0 = out.panes.length; { const x = priceVolumeRank(c, v, N("pvr", "n", 10)); pane("pvr", "Price Volume Rank (1 best, 4 worst)", [main(x.avg, "#f59e0b", "PVR avg", [{ price: 2.5, color: "#6b7280" }]), line(L(t, x.rank), "#9ca3af", { title: "PVR", lineStyle: 2 })]); } style("pvr", p0, q0); }
  if (on("awr")) { const p0 = out.price.length, q0 = out.panes.length; { const x = periodRanges(t, h, l, c, N("awr", "weeks", 10), N("awr", "months", 6)); pane("awr", "Average weekly / monthly range %", [main(x.awr, "#38bdf8", "AWR %"), line(L(t, x.amr), "#f59e0b", { title: "AMR %" })]); } style("awr", p0, q0); }
  if (on("accel")) { const p0 = out.price.length, q0 = out.panes.length; pane("accel", "Accelerator Oscillator", [hist(accelerator(h, l, N("accel", "fast", 5), N("accel", "slow", 34), N("accel", "n", 5)), "AC")]); style("accel", p0, q0); }
  if (on("qstick")) { const p0 = out.price.length, q0 = out.panes.length; pane("qstick", "Qstick", [main(qstick(o || c, c, N("qstick", "n", 8)), "#38bdf8", "Qstick", zero)]); style("qstick", p0, q0); }
  if (on("connors")) { const p0 = out.price.length, q0 = out.panes.length; pane("connors", "Connors RSI", [main(connorsRsi(c, N("connors", "rsi", 3), N("connors", "streak", 2), N("connors", "rank", 100)), "#a78bfa", "CRSI", lv("connors", 90, 10))]); style("connors", p0, q0); }
  if (on("stc")) { const p0 = out.price.length, q0 = out.panes.length; pane("stc", "Schaff Trend Cycle", [main(schaffTrendCycle(c, N("stc", "fast", 23), N("stc", "slow", 50), N("stc", "cycle", 10)), "#f59e0b", "STC", lv("stc", 75, 25))]); style("stc", p0, q0); }
  if (on("smi")) { const p0 = out.price.length, q0 = out.panes.length; pane("smi", "Stochastic Momentum Index", [main(stochasticMomentum(h, l, c, N("smi", "n", 10), N("smi", "s1", 3), N("smi", "s2", 3)), "#38bdf8", "SMI", lv("smi", 40, -40))]); style("smi", p0, q0); }
  if (on("nvipvi")) { const p0 = out.price.length, q0 = out.panes.length; { const x = volumeIndex(c, v, N("nvipvi", "signal", 255)); pane("nvipvi", "Negative / Positive Volume Index", [main(x.nvi, "#38bdf8", "NVI"), line(L(t, x.nviSignal), "#38bdf8", { title: "NVI signal", lineStyle: 2 }), line(L(t, x.pvi), "#f59e0b", { title: "PVI", lineWidth: 2 }), line(L(t, x.pviSignal), "#f59e0b", { title: "PVI signal", lineStyle: 2 })]); } style("nvipvi", p0, q0); }
  if (on("vzo")) { const p0 = out.price.length, q0 = out.panes.length; pane("vzo", "Volume Zone Oscillator", [main(volumeZoneOscillator(c, v, N("vzo", "n", 14)), "#34d399", "VZO", lv("vzo", 40, -40))]); style("vzo", p0, q0); }
  if (on("udvol")) { const p0 = out.price.length, q0 = out.panes.length; pane("udvol", "Up / down volume ratio", [main(upDownVolume(c, v, N("udvol", "n", 20)), "#22d3ee", "Up/Down", [{ price: 1, color: "#6b7280" }])]); style("udvol", p0, q0); }
  if (on("chaikinVol")) { const p0 = out.price.length, q0 = out.panes.length; pane("chaikinVol", "Chaikin Volatility", [main(chaikinVolatility(h, l, N("chaikinVol", "n", 10), N("chaikinVol", "roc", 10)), "#fb7185", "ChV", zero)]); style("chaikinVol", p0, q0); }
  if (on("zscore")) { const p0 = out.price.length, q0 = out.panes.length; pane("zscore", "Z-score", [main(zScore(S("zscore"), N("zscore", "n", 20)), "#a78bfa", "Z", lv("zscore", 2, -2))]); style("zscore", p0, q0); }
  if (on("adr")) { const p0 = out.price.length, q0 = out.panes.length; pane("adr", "Average daily range %", [main(averageRangePct(h, l, N("adr", "n", 20)), "#f59e0b", "ADR%")]); style("adr", p0, q0); }
  if (on("volratio")) { const p0 = out.price.length, q0 = out.panes.length; pane("volratio", "Volatility ratio", [main(volatilityRatio(h, l, c, N("volratio", "n", 14)), "#38bdf8", "VR", [{ price: 1, color: "#6b7280" }])]); style("volratio", p0, q0); }
  if (on("uo")) { const p0 = out.price.length, q0 = out.panes.length; pane("uo", "Ultimate Oscillator", [main(ultimateOscillator(h, l, c, N("uo", "short", 7), N("uo", "mid", 14), N("uo", "long", 28), N("uo", "wShort", 4), N("uo", "wMid", 2), N("uo", "wLong", 1)), "#38bdf8", "UO", lv("uo", 70, 30))]); style("uo", p0, q0); }
  if (on("elder")) { const p0 = out.price.length, q0 = out.panes.length; { const x = elderRay(h, l, c, N("elder", "n", 13)); pane("elderBull", "Elder Ray bull power", [hist(x.bull, "Bull")]); pane("elderBear", "Elder Ray bear power", [hist(x.bear, "Bear")]); } style("elder", p0, q0); }
  if (on("force")) { const p0 = out.price.length, q0 = out.panes.length; pane("force", "Force Index", [hist(forceIndex(c, v, N("force", "n", 13)), "Force")]); style("force", p0, q0); }
  if (on("eom")) { const p0 = out.price.length, q0 = out.panes.length; pane("eom", "Ease of Movement", [main(easeOfMovement(h, l, v, N("eom", "n", 14), N("eom", "scale", 1e8)), "#38bdf8", "EOM", zero)]); style("eom", p0, q0); }
  if (on("chaikinOsc")) { const p0 = out.price.length, q0 = out.panes.length; pane("chaikinOsc", "Chaikin Oscillator", [hist(chaikinOscillator(h, l, c, v, N("chaikinOsc", "fast", 3), N("chaikinOsc", "slow", 10)), "Chaikin")]); style("chaikinOsc", p0, q0); }
  if (on("ppo")) { const p0 = out.price.length, q0 = out.panes.length; { const x = ppo(S("ppo"), N("ppo", "fast", 12), N("ppo", "slow", 26), N("ppo", "signal", 9)); pane("ppo", "PPO", [hist(x.hist, "Hist"), main(x.ppo, "#14a44d", "PPO"), line(L(t, x.signal), "#d97706", { title: "Signal" })]); } style("ppo", p0, q0); }
  if (on("dpo")) { const p0 = out.price.length, q0 = out.panes.length; pane("dpo", "DPO", [main(dpo(S("dpo"), N("dpo", "n", 20), !!N("dpo", "centered", 0)), "#38bdf8", "DPO", zero)]); style("dpo", p0, q0); }
  if (on("vortex")) { const p0 = out.price.length, q0 = out.panes.length; { const x = vortex(h, l, c, N("vortex", "n", 14)); pane("vortex", "Vortex", [main(x.plus, "#16a34a", "VI+"), line(L(t, x.minus), "#dc2626", { title: "VI-", lineWidth: 2 })]); } style("vortex", p0, q0); }
  if (on("mass")) { const p0 = out.price.length, q0 = out.panes.length; pane("mass", "Mass Index", [main(massIndex(h, l, N("mass", "n", 9), N("mass", "sum", 25)), "#38bdf8", "Mass", [{ price: N("mass", "bulge", 27), color: "#dc2626" }, { price: N("mass", "trigger", 26.5), color: "#f59e0b" }])]); style("mass", p0, q0); }
  if (on("coppock")) { const p0 = out.price.length, q0 = out.panes.length; pane("coppock", "Coppock Curve", [hist(coppock(S("coppock"), N("coppock", "roc1", 14), N("coppock", "roc2", 11), N("coppock", "wma", 10)), "Coppock")]); style("coppock", p0, q0); }
  if (on("stoch")) { const p0 = out.price.length, q0 = out.panes.length; {
    const s = stochastic(h, l, c, N("stoch", "k", 14), N("stoch", "d", 3), N("stoch", "smooth", 3));
    pane("stoch", "Stochastic slow", [main(s.slowK, "#38bdf8", "%K", lv("stoch", 80, 20)), line(L(t, s.slowD), "#f59e0b", { title: "%D" })]);
  } style("stoch", p0, q0); }
  if (on("stochFast")) { const p0 = out.price.length, q0 = out.panes.length; {
    const s = stochastic(h, l, c, N("stochFast", "k", 14), N("stochFast", "d", 3), 1);
    pane("stochFast", "Stochastic fast", [main(s.fastK, "#38bdf8", "%K", lv("stochFast", 80, 20)), line(L(t, s.fastD), "#f59e0b", { title: "%D" })]);
  } style("stochFast", p0, q0); }
  if (on("adx")) { const p0 = out.price.length, q0 = out.panes.length; { const a = adx(h, l, c, N("adx", "n", 14)); pane("adx", "ADX", [main(a.adx, "#e5e7eb", "ADX", [{ price: N("adx", "level", 25), color: "#6b7280" }]), line(L(t, a.plusDI), "#16a34a", { title: "+DI" }), line(L(t, a.minusDI), "#dc2626", { title: "-DI" })]); } style("adx", p0, q0); }
  if (on("atr")) { const p0 = out.price.length, q0 = out.panes.length; pane("atr", "ATR", [line(L(t, atrW(h, l, c, +P("atr").n || 14)), "#a78bfa", { title: "ATR", lineWidth: 2 })]); style("atr", p0, q0); }
  if (on("roc")) { const p0 = out.price.length, q0 = out.panes.length; pane("roc", "ROC", [{ ...line(L(t, roc(S("roc"), +P("roc").n || 12)), "#22d3ee", { title: "ROC %", lineWidth: 2 }), priceLines: [{ price: 0, color: "#6b7280" }] }]); style("roc", p0, q0); }
  if (on("kst")) { const p0 = out.price.length, q0 = out.panes.length; { const k = kst(S("kst"), P("kst")); pane("kst", "KST", [{ ...line(L(t, k.kst), "#22d3ee", { title: "KST", lineWidth: 2 }), priceLines: [{ price: 0, color: "#6b7280" }] }, line(L(t, k.signal), "#f59e0b", { title: "Signal" })]); } style("kst", p0, q0); }
  if (on("obv")) { const p0 = out.price.length, q0 = out.panes.length; pane("obv", "OBV", [line(L(t, obv(c, v)), "#38bdf8", { title: "OBV", lineWidth: 2, priceFormat: { type: "volume" } })]); style("obv", p0, q0); }
  if (on("cmf")) { const p0 = out.price.length, q0 = out.panes.length; pane("cmf", "CMF", [{ type: "histogram", data: L(t, cmf(h, l, c, v, +P("cmf").n || 20)).map((x) => ({ ...x, color: x.value >= 0 ? UPC("cmf") : DNC("cmf") })), options: { title: "CMF" } }]); style("cmf", p0, q0); }
  if (on("ad")) { const p0 = out.price.length, q0 = out.panes.length; pane("ad", "A/D line", [line(L(t, adLine(h, l, c, v)), "#f59e0b", { title: "A/D", lineWidth: 2, priceFormat: { type: "volume" } })]); style("ad", p0, q0); }
  if (on("volosc")) { const p0 = out.price.length, q0 = out.panes.length; pane("volosc", "Volume oscillator", [{ type: "histogram", data: L(t, volumeOscillator(v, +P("volosc").fast || 5, +P("volosc").slow || 10)).map((x) => ({ ...x, color: x.value >= 0 ? UPC("volosc") : DNC("volosc") })), options: { title: "Vol osc %" } }]); style("volosc", p0, q0); }
  if (on("envelope")) { const p0 = out.price.length, q0 = out.panes.length; { const x = envelope(S("envelope"), N("envelope", "n", 20), N("envelope", "pct", 2.5), P("envelope").kind || "SMA"); out.price.push(line(L(t, x.upper), col("envelope", "#fb923c"), { title: "Env upper" }), line(L(t, x.mid), col("envelope", "#fb923c"), { title: "Env mid", lineStyle: 2 }), line(L(t, x.lower), col("envelope", "#fb923c"), { title: "Env lower" })); } style("envelope", p0, q0); }
  if (on("linreg")) { const p0 = out.price.length, q0 = out.panes.length; { const x = linearRegression(S("linreg"), N("linreg", "n", 50)); out.price.push(line(L(t, x.value), col("linreg", "#e879f9"), { title: "Lin reg", lineWidth: 2 })); } style("linreg", p0, q0); }
  if (on("stochRsi")) { const p0 = out.price.length, q0 = out.panes.length; { const x = stochRsi(S("stochRsi"), N("stochRsi", "rsi", 14), N("stochRsi", "n", 14), N("stochRsi", "k", 3), N("stochRsi", "d", 3)); pane("stochRsi", "Stochastic RSI", [main(x.k, "#38bdf8", "%K", lv("stochRsi", 80, 20)), line(L(t, x.d), "#f59e0b", { title: "%D" })]); } style("stochRsi", p0, q0); }
  if (on("momentum")) { const p0 = out.price.length, q0 = out.panes.length; pane("momentum", "Momentum", [main(momentum(S("momentum"), N("momentum", "n", 10)), "#22d3ee", "Mom", zero)]); style("momentum", p0, q0); }
  if (on("ao")) { const p0 = out.price.length, q0 = out.panes.length; pane("ao", "Awesome Oscillator", [hist(awesomeOscillator(h, l, N("ao", "fast", 5), N("ao", "slow", 34)), "AO")]); style("ao", p0, q0); }
  if (on("tsi")) { const p0 = out.price.length, q0 = out.panes.length; { const x = tsi(S("tsi"), N("tsi", "long", 25), N("tsi", "short", 13), N("tsi", "signal", 13)); pane("tsi", "TSI", [main(x.tsi, "#38bdf8", "TSI", [...lv("tsi", 25, -25), ...zero]), line(L(t, x.signal), "#f59e0b", { title: "Signal" })]); } style("tsi", p0, q0); }
  if (on("hv")) { const p0 = out.price.length, q0 = out.panes.length; pane("hv", "Historical volatility %", [main(historicalVolatility(S("hv"), N("hv", "n", 20), { D: 252, W: 52, M: 12, Q: 4, Y: 1 }[tf] || 252), "#a78bfa", "HV %")]); style("hv", p0, q0); }
  if (on("stddev")) { const p0 = out.price.length, q0 = out.panes.length; pane("stddev", "Standard deviation", [main(stdDev(S("stddev"), N("stddev", "n", 20)), "#a78bfa", "StdDev")]); style("stddev", p0, q0); }
  if (on("lrslope")) { const p0 = out.price.length, q0 = out.panes.length; { const x = linearRegression(S("lrslope"), N("lrslope", "n", 50)); pane("lrslope", "Linear regression slope", [main(x.slope, "#e879f9", "Slope", zero)]); pane("lrr2", "Linear regression R²", [main(x.r2, "#94a3b8", "R²")], "lrslope"); } style("lrslope", p0, q0); }
  if (on("chop")) { const p0 = out.price.length, q0 = out.panes.length; pane("chop", "Choppiness Index", [main(choppiness(h, l, c, N("chop", "n", 14)), "#38bdf8", "CHOP", lv("chop", 61.8, 38.2))]); style("chop", p0, q0); }
  if (on("ulcer")) { const p0 = out.price.length, q0 = out.panes.length; pane("ulcer", "Ulcer Index", [main(ulcerIndex(S("ulcer"), N("ulcer", "n", 14)), "#f87171", "Ulcer")]); style("ulcer", p0, q0); }
  if (on("kama")) { const p0 = out.price.length, q0 = out.panes.length; out.price.push(line(L(t, kama(S("kama"), N("kama", "n", 10), N("kama", "fast", 2), N("kama", "slow", 30))), "#fbbf24", { title: "KAMA", lineWidth: 2 })); style("kama", p0, q0); }
  if (on("alligator")) {
    const p0 = out.price.length, q0 = out.panes.length;
    const a = alligator(h, l, { jaw: N("alligator", "jaw", 13), jawShift: N("alligator", "jawShift", 8), teeth: N("alligator", "teeth", 8), teethShift: N("alligator", "teethShift", 5), lips: N("alligator", "lips", 5), lipsShift: N("alligator", "lipsShift", 3) });
    const fwd = (vals, k) => { const ext = [...t]; for (let j = 1; j <= k; j++) ext.push(addSessions(t[t.length - 1], j, tf)); const sh = new Array(k).fill(null).concat(vals); return L(ext, sh, ext.length); };
    out.price.push(line(fwd(a.jaw, a.shifts.jaw), "#3b82f6", { title: "Jaw", lineWidth: 2 }), line(fwd(a.teeth, a.shifts.teeth), "#ef4444", { title: "Teeth", lineWidth: 2 }), line(fwd(a.lips, a.shifts.lips), "#22c55e", { title: "Lips", lineWidth: 2 }));
    style("alligator", p0, q0);
  }
  if (on("chandelier")) { const p0 = out.price.length, q0 = out.panes.length; const x = chandelierExit(h, l, c, N("chandelier", "n", 22), N("chandelier", "mult", 3)); out.price.push(line(L(t, x.long), "#16a34a", { title: "CE long stop" }), line(L(t, x.short), "#dc2626", { title: "CE short stop" })); style("chandelier", p0, q0); }
  if (on("zigzag")) {
    const p0 = out.price.length, q0 = out.panes.length;
    const pts = zigzag(h, l, N("zigzag", "pct", 5));
    out.price.push(line(pts.map((x) => ({ time: t[x.i], value: x.price })), col("zigzag", "#e5e7eb"), { title: "ZigZag", lineWidth: 2 }));
    out.notes.push("ZigZag: the last leg is provisional and moves until price reverses by the set percent.");
    style("zigzag", p0, q0);
  }
  if (on("fisher")) { const p0 = out.price.length, q0 = out.panes.length; const x = fisherTransform(h, l, N("fisher", "n", 9)); pane("fisher", "Fisher Transform", [main(x.fisher, "#38bdf8", "Fisher", [...lv("fisher", 1.5, -1.5), ...zero]), line(L(t, x.trigger), "#f59e0b", { title: "Trigger" })]); style("fisher", p0, q0); }
  if (on("rvi")) { const p0 = out.price.length, q0 = out.panes.length; const x = rvi(o || c, h, l, c, N("rvi", "n", 10)); pane("rvi", "RVI", [main(x.rvi, "#22c55e", "RVI", zero), line(L(t, x.signal), "#ef4444", { title: "Signal" })]); style("rvi", p0, q0); }
  if (on("klinger")) { const p0 = out.price.length, q0 = out.panes.length; const x = klinger(h, l, c, v, N("klinger", "fast", 34), N("klinger", "slow", 55), N("klinger", "signal", 13)); pane("klinger", "Klinger Oscillator", [main(x.kvo, "#38bdf8", "KVO", zero), line(L(t, x.signal), "#f59e0b", { title: "Signal" })]); style("klinger", p0, q0); }
  if (on("pvt")) { const p0 = out.price.length, q0 = out.panes.length; pane("pvt", "Price Volume Trend", [line(L(t, pvt(c, v)), "#a78bfa", { title: "PVT", lineWidth: 2, priceFormat: { type: "volume" } })]); style("pvt", p0, q0); }
  if (on("bop")) { const p0 = out.price.length, q0 = out.panes.length; pane("bop", "Balance of Power", [hist(balanceOfPower(o || c, h, l, c, N("bop", "n", 14)), "BOP")]); style("bop", p0, q0); }
  // ── owner's indicator list (2026-12-04) ──
  if (on("atrPct")) { const p0 = out.price.length, q0 = out.panes.length; pane("atrPct", "ATR % of price", [main(atrPercent(h, l, c, N("atrPct", "n", 14)), "#a78bfa", "ATR %")]); style("atrPct", p0, q0); }
  if (on("squeeze")) { const p0 = out.price.length, q0 = out.panes.length; {
    const x = squeeze(h, l, c, N("squeeze", "n", 20), N("squeeze", "bbK", 2), N("squeeze", "kcMult", 1.5));
    const dots = []; for (let i = 0; i < t.length; i++) if (x.on[i] != null) dots.push({ time: t[i], value: 0, color: x.on[i] ? "#dc2626" : "#16a34a" });
    pane("squeeze", "TTM Squeeze", [hist(x.mom, "Momentum"), { type: "line", data: dots, options: { lineVisible: false, pointMarkersVisible: true, pointMarkersRadius: 2, lastValueVisible: false, priceLineVisible: false, title: "Squeeze" } }]);
    const k = t.length - 1;
    out.notes.push(`TTM Squeeze: red dots = Bollinger Bands inside Keltner Channels (squeeze on), green = off.${x.on[k] ? " Squeeze is ON now." : x.fired[k] ? " The squeeze FIRED on the last candle." : ""}`);
  } style("squeeze", p0, q0); }
  if (on("rvol")) { const p0 = out.price.length, q0 = out.panes.length; {
    const n = N("rvol", "n", 20), x = relativeVolume(v, n);
    pane("rvolAvg", `Volume and ${n}-bar average`, [{ type: "histogram", data: t.map((tt, i) => (num(v[i]) ? { time: tt, value: v[i], color: i > 0 && c[i] < c[i - 1] ? DNC("rvol") : UPC("rvol") } : null)).filter(Boolean), options: { title: "Volume", priceFormat: { type: "volume" } } }, line(L(t, x.avg), "#f59e0b", { title: "Avg", lineWidth: 2, priceFormat: { type: "volume" } })], "rvol");
    pane("rvol", "Relative volume (RVOL)", [main(x.rvol, "#38bdf8", "RVOL", [{ price: 1, color: "#6b7280" }, { price: N("rvol", "hi", 2), color: DNC("rvol") }])]);
  } style("rvol", p0, q0); }
  if (on("lrchannel")) { const p0 = out.price.length, q0 = out.panes.length; {
    const x = linRegChannel(c, N("lrchannel", "n", 100), N("lrchannel", "k", 2));
    if (x) {
      const a = t[x.from], z = t[x.to], cc = col("lrchannel", "#e879f9");
      out.price.push(line([{ time: a, value: x.start }, { time: z, value: x.end }], cc, { title: "LR", lineWidth: 2 }),
        line([{ time: a, value: x.start + x.k * x.dev }, { time: z, value: x.end + x.k * x.dev }], cc, { title: `+${x.k}σ`, lineStyle: 2 }),
        line([{ time: a, value: x.start - x.k * x.dev }, { time: z, value: x.end - x.k * x.dev }], cc, { title: `-${x.k}σ`, lineStyle: 2 }));
      out.notes.push(`Linear regression channel over the last ${x.to - x.from + 1} candles: slope ${x.slope >= 0 ? "+" : ""}${(100 * x.slope / (Math.abs(x.start) || 1)).toFixed(2)}% of the start price per candle, bands ±${x.k} standard deviations.`);
    }
  } style("lrchannel", p0, q0); }
  if (on("turtle")) { const p0 = out.price.length, q0 = out.panes.length; {
    const e1 = N("turtle", "entry", 20), e2 = N("turtle", "entry2", 55), ex = N("turtle", "exit", 10);
    const a = turtle(h, l, c, e1, ex), b2 = turtle(h, l, c, e2, ex);
    out.price.push(line(L(t, a.entryHigh), col("turtle", "#22c55e"), { title: `${e1}-bar high` }), line(L(t, b2.entryHigh), "#15803d", { title: `${e2}-bar high`, lineStyle: 2 }), line(L(t, a.exitLow), "#ef4444", { title: `${ex}-bar low (exit)`, lineStyle: 1 }));
    for (let i = 1; i < t.length; i++) {
      if (b2.breakUp[i] && !b2.breakUp[i - 1]) out.markers.push({ time: t[i], position: "belowBar", shape: "arrowUp", color: "#15803d", text: `${e2}H` });
      else if (a.breakUp[i] && !a.breakUp[i - 1]) out.markers.push({ time: t[i], position: "belowBar", shape: "arrowUp", color: "#22c55e", text: `${e1}H` });
    }
  } style("turtle", p0, q0); }
  if (on("fractals")) { const x = fractals(h, l, N("fractals", "n", 2)); for (const p of x.highs) out.markers.push({ time: t[p.i], position: "aboveBar", shape: "arrowDown", color: DNC("fractals"), text: "" }); for (const p of x.lows) out.markers.push({ time: t[p.i], position: "belowBar", shape: "arrowUp", color: UPC("fractals"), text: "" }); out.notes.push(`Fractals: a swing high / low is a candle whose high (low) beats the ${N("fractals", "n", 2)} candles on each side.`); }
  if (on("darvas")) { const p0 = out.price.length, q0 = out.panes.length; {
    const boxes = darvasBoxes(h, l, c, N("darvas", "confirm", 3), N("darvas", "lookback", 52)).slice(-12);
    for (const bx of boxes) {
      const a = t[bx.from], z = t[bx.to], cc = bx.broke === "up" ? UPC("darvas") : bx.broke === "down" ? DNC("darvas") : col("darvas", "#f59e0b");
      out.price.push(line([{ time: a, value: bx.top }, { time: z, value: bx.top }], cc, { lineWidth: 2 }), line([{ time: a, value: bx.bottom }, { time: z, value: bx.bottom }], cc, { lineWidth: 2 }));
    }
    const last = boxes.at(-1);
    if (last) out.notes.push(`Darvas: last box ${last.bottom.toFixed(2)} – ${last.top.toFixed(2)} from ${t[last.from]}${last.broke ? `, broke ${last.broke} on ${t[last.to]}` : ", still standing"}.`);
  } style("darvas", p0, q0); }
  if (on("vcp")) { const p0 = out.price.length, q0 = out.panes.length; {
    const P0 = P("vcp"), x = vcp(h, l, c, v, { lookback: N("vcp", "lookback", 150), pct: +P0.pct || 4, minContractions: N("vcp", "contractions", 2), maxLast: +P0.maxLast || 12 });
    if (x) { out.levels.push({ price: x.pivot, color: col("vcp", "#22c55e"), title: `VCP pivot ${x.pivot.toFixed(2)}` }); out.notes.push(`VCP: pullbacks ${x.contractions.map((d) => d + "%").join(" → ")}${x.volumeDryUp ? ", volume drying up" : ""}; pivot ${x.pivot.toFixed(2)}${x.brokeOut ? " — price is above the pivot" : ""}.`); }
    else out.notes.push("VCP: no volatility contraction pattern on these candles (rule: at least two shrinking pullbacks, the last one shallow, price within 25% of the 52-bar high, volume drying up).");
  } style("vcp", p0, q0); }
  if (on("wyckoff")) { const p0 = out.price.length, q0 = out.panes.length; {
    const x = wyckoff(h, l, c, v, { rangeBars: N("wyckoff", "range", 40), maxAtr: +P("wyckoff").maxAtr || 6, trendBars: N("wyckoff", "trend", 60), trendPct: +P("wyckoff").trendPct || 15 });
    if (x) {
      const a = t[Math.max(0, t.length - N("wyckoff", "range", 40))], z = t[t.length - 1], cc = x.phase === "accumulation" ? UPC("wyckoff") : DNC("wyckoff");
      out.price.push(line([{ time: a, value: x.rangeHigh }, { time: z, value: x.rangeHigh }], cc, { lineStyle: 2, title: "range high" }), line([{ time: a, value: x.rangeLow }, { time: z, value: x.rangeLow }], cc, { lineStyle: 2, title: "range low" }));
      if (x.eventIndex != null) out.markers.push({ time: t[x.eventIndex], position: x.event === "spring" || x.event === "sign_of_weakness" ? "belowBar" : "aboveBar", shape: "circle", color: cc, text: x.event.replace(/_/g, " ") });
      out.notes.push(`Wyckoff (simplified): a trading range after a ${x.priorMovePct}% move reads as ${x.phase}${x.event ? `; last event: ${x.event.replace(/_/g, " ")}` : ""}. A reading of the rule, not a full Wyckoff schematic.`);
    } else out.notes.push("Wyckoff: no trading range after a clear prior move on these candles.");
  } style("wyckoff", p0, q0); }
  if (on("hurst")) { const p0 = out.price.length, q0 = out.panes.length; { const x = hurst(c, N("hurst", "n", 100)); pane("hurst", "Hurst exponent", [main(x, "#38bdf8", "Hurst", [{ price: 0.5, color: "#6b7280" }])]); pane("fdim", "Fractal dimension (2 − Hurst)", [main(x.map((y) => (y == null ? null : 2 - y)), "#94a3b8", "FD", [{ price: 1.5, color: "#6b7280" }])], "hurst"); } style("hurst", p0, q0); }
  // relative-strength family: needs the "Compare with" series (b.rsc = stock / comparison on these candles)
  const rsKeys = ["rsRatio", "rsiRs", "mansfield", "rrg", "beta"].filter((k) => studies[k]?.on);
  if (rsKeys.length) {
    if (!b.rsc || !b.rsc.some(num)) out.notes.push(`${rsKeys.map((k) => STUDIES.find((x) => x.key === k)?.label.replace(" (needs Compare)", "")).join(", ")}: pick an index or stock in "Compare with" to draw ${rsKeys.length > 1 ? "these" : "this"}.`);
    else {
      const bench = c.map((x, i) => (num(b.rsc[i]) && b.rsc[i] > 0 ? x / b.rsc[i] : null));
      if (on("rsRatio")) { const p0 = out.price.length, q0 = out.panes.length; const x = relativeStrength(c, bench, { rocN: N("rsRatio", "roc", 63) }); pane("rsRatio", "RS ratio (stock / comparison)", [main(b.rsc, "#22d3ee", "RS")]); pane("rsRoc", `RS rate of change (${N("rsRatio", "roc", 63)} candles) %`, [hist(x.rsRoc, "RS ROC", "rsRatio")], "rsRatio"); style("rsRatio", p0, q0); }
      if (on("rsiRs")) { const p0 = out.price.length, q0 = out.panes.length; const n = N("rsiRs", "n", 14), r1 = rsiCalc(b.rsc, n); pane("rsiRs", "RSI of RS", [main(r1, "#22d3ee", "RSI of RS", lv("rsiRs", 70, 30))]); style("rsiRs", p0, q0); }
      if (on("mansfield")) { const p0 = out.price.length, q0 = out.panes.length; const x = relativeStrength(c, bench, { mansfieldN: N("mansfield", "n", 200) }); pane("mansfield", `Mansfield RS (vs its ${N("mansfield", "n", 200)}-candle average) %`, [hist(x.mansfield, "Mansfield")]); style("mansfield", p0, q0); }
      if (on("rrg")) { const p0 = out.price.length, q0 = out.panes.length; const x = relativeStrength(c, bench, { ratioN: N("rrg", "ratio", 26), momN: N("rrg", "mom", 4) }); const k = t.length - 1; pane("rrg", "RRG: RS-Ratio and RS-Momentum", [main(x.rrgRatio, "#22d3ee", "RS-Ratio", [{ price: 100, color: "#6b7280" }]), line(L(t, x.rrgMom), "#f59e0b", { title: "RS-Mom", lineWidth: 2 })]); if (num(x.rrgRatio[k]) && num(x.rrgMom[k])) out.notes.push(`RRG quadrant now: ${x.rrgRatio[k] >= 100 ? (x.rrgMom[k] >= 100 ? "Leading" : "Weakening") : (x.rrgMom[k] >= 100 ? "Improving" : "Lagging")} (RS-Ratio ${x.rrgRatio[k].toFixed(1)}, RS-Momentum ${x.rrgMom[k].toFixed(1)}; the same transparent formula as the Rotation page).`); style("rrg", p0, q0); }
      if (on("beta")) { const p0 = out.price.length, q0 = out.panes.length; const x = relativeStrength(c, bench, { betaN: N("beta", "n", 252) }); pane("beta", `Beta vs comparison (${N("beta", "n", 252)} candles)`, [main(x.beta, "#38bdf8", "Beta", [{ price: 1, color: "#6b7280" }])]); pane("corr", "Correlation vs comparison", [main(x.corr, "#94a3b8", "Corr", zero)], "beta"); style("beta", p0, q0); }
    }
  }
  return out;
}

/** Drawings (stored with dates) -> series specs; the anchored VWAP / profile tools too. */
export function drawingOverlays(b, drawings = []) {
  const out = { price: [], markers: [], levels: [], notes: [] };
  const t = b.time, last = t.length - 1;
  const at = (p) => (p ? { i: indexAt(t, p.time), price: p.price } : null);
  const tAt = (i) => (i <= last ? t[Math.max(0, Math.round(i))] : null);
  for (const dw of drawings) {
    if (dw.hidden) continue;
    if (dw.type === "avwap") {
      const k = indexAt(t, dw.a.time);
      const w = vwap(t, b.high, b.low, b.close, b.volume || t.map(() => 0), { anchor: k, bands: [1, 2] });
      out.price.push(line(L(t, w.vwap), "#f59e0b", { lineWidth: 2, title: "AVWAP" }));
      w.upper.forEach((u, j) => { out.price.push(line(L(t, u), "#f59e0b", { lineStyle: 2, title: `+${w.bands[j]}σ` })); out.price.push(line(L(t, w.lower[j]), "#f59e0b", { lineStyle: 2, title: `-${w.bands[j]}σ` })); });
      out.markers.push({ time: t[k], position: "belowBar", shape: "arrowUp", color: "#f59e0b", text: "AVWAP" });
      continue;
    }
    if (dw.type === "avp") {
      const k = indexAt(t, dw.a.time);
      const vp = volumeProfile(b, { bins: 30, from: k }), va = valueArea(vp);
      if (va) out.levels.push({ price: va.poc, color: "#f59e0b", title: "POC" }, { price: va.vah, color: "#38bdf8", title: "VAH" }, { price: va.val, color: "#38bdf8", title: "VAL" });
      out.markers.push({ time: t[k], position: "belowBar", shape: "arrowUp", color: "#38bdf8", text: "profile from here" });
      if (va) out.notes.push(`Anchored volume profile from ${t[k]}: POC ${va.poc.toFixed(2)}, value area ${va.val.toFixed(2)} – ${va.vah.toFixed(2)}`);
      continue;
    }
    if (["trend", "hline", "channel", "note", "callout", "rect", "ellipse", "arrow", "timeband"].includes(dw.type)) continue; // drawn by the chart lab itself
    const g = geometry({ ...dw, a: at(dw.a), b: at(dw.b), c: at(dw.c) }, last);
    if (dw.type === "measure") { // return and CAGR between the two points, from the real closes (list 43)
      const m = measureStats(b, dw);
      if (m) { g.marks = [{ i: m.endIndex, text: `${m.totalReturn >= 0 ? "+" : ""}${(m.totalReturn * 100).toFixed(1)}% · CAGR ${m.cagr == null ? "—" : `${(m.cagr * 100).toFixed(1)}%`}` }]; g.info = measureText(m); }
    }
    for (const ln of g.lines) {
      const data = [];
      for (const [i, p] of ln.pts) { const tm = tAt(i); if (tm && (!data.length || tm > data[data.length - 1].time)) data.push({ time: tm, value: p }); }
      if (data.length >= 2) out.price.push(line(data, ln.color, { lineStyle: ln.dash ? 2 : 0, title: ln.title || "" }));
    }
    for (const m of g.marks) { const tm = tAt(m.i); if (tm) out.markers.push({ time: tm, position: "aboveBar", shape: "square", color: "#facc15", text: m.text }); }
    if (g.info) out.notes.push(g.info);
  }
  return out;
}

/** Custom formula indicators: a value formula draws a line (on the price or its own pane); a condition marks the candles where it holds. */
export function formulaOverlays(b, list = []) {
  const out = { price: [], panes: [], markers: [], errors: [] };
  for (const f of list) {
    if (!f.on) continue;
    let vals;
    try { vals = evalFormula(f.formula, b); } catch (e) { out.errors.push(`${f.name}: ${e.message}`); continue; }
    if (isCondition(f.formula)) {
      for (let i = 1; i < vals.length; i++) if (vals[i] === 1 && vals[i - 1] !== 1) out.markers.push({ time: b.time[i], position: "belowBar", shape: "arrowUp", color: f.color || "#22d3ee", text: f.name });
    } else if (f.pane === "price") out.price.push(line(L(b.time, vals), f.color || "#22d3ee", { lineWidth: 2, title: f.name }));
    else out.panes.push({ key: `f:${f.id}`, title: f.name, specs: [line(L(b.time, vals), f.color || "#22d3ee", { lineWidth: 2, title: f.name })] });
  }
  return out;
}

const STATUS_COLOR = { pending: "#9ca3af", active: "#3b82f6", reached: "#16a34a", invalidated: "#dc2626", error: "#9ca3af" };
/** Projections -> a solid line over elapsed candles and a dashed one into the future. */
export function projectionOverlays(b, list = [], tf = "D") {
  const out = { price: [], levels: [], results: [] };
  for (const p of list) {
    if (p.hidden) continue;
    const r = computeProjection(b, p, tf);
    out.results.push({ id: p.id, ...r });
    if (!r.path) continue;
    if (r.status === "invalidated" && p.onInvalid === "remove") continue;
    const color = p.color || STATUS_COLOR[r.status];
    const past = r.path.filter((x) => !x.future).map(({ time, value }) => ({ time, value }));
    const fut = r.path.filter((x, i, all) => x.future || (i + 1 < all.length && all[i + 1].future)).map(({ time, value }) => ({ time, value }));
    if (past.length >= 2) out.price.push(line(past, color, { lineWidth: 2, title: "" }));
    if (fut.length >= 2) out.price.push(line(fut, color, { lineWidth: 2, lineStyle: 2, title: `${p.name || "projection"} ${r.target.toFixed(2)}` }));
    if (r.invalidation != null && r.status !== "reached") out.levels.push({ price: r.invalidation, color: STATUS_COLOR.invalidated, title: `invalidation ${p.name || ""}` });
  }
  return out;
}

/** Trend lines, channels, levels and notes for a chart that draws from series specs (the Stock page). Dates are put on the candle that
 *  holds them, so a line drawn on daily candles also shows on weekly or monthly ones. */
export function lineDrawings(b, drawings = [], color = "#f59e0b") {
  const out = { price: [], markers: [], levels: [] }, t = b?.time || [];
  if (!t.length) return out;
  for (const d of drawings) {
    if (d.hidden || !d.a) continue;
    if (d.type === "hline") out.levels.push({ price: d.a.price, color, lineStyle: 0, title: `Line ${d.a.price}` });
    else if (d.type === "note") out.markers.push({ time: t[indexAt(t, d.a.time)], position: "aboveBar", shape: "square", color, text: d.text });
    else if ((d.type === "trend" || d.type === "channel") && d.b) {
      const [a, c] = [d.a, d.b].sort((x, y) => (x.time < y.time ? -1 : 1)), i = indexAt(t, a.time), j = indexAt(t, c.time);
      if (j <= i) continue;
      const at = (k) => a.price + ((c.price - a.price) * (k - i)) / (j - i);
      const seg = (off) => out.price.push(line([{ time: t[i], value: a.price + off }, { time: t[j], value: c.price + off }], color, { lineWidth: 2 }));
      seg(0);
      if (d.type === "channel" && d.c) seg(d.c.price - at(indexAt(t, d.c.time)));
    }
  }
  return out;
}
