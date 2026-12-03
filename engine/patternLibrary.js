// Pattern library (owner, 2026-12-03): replay a library of patterns, built-in and the viewer's own, over the
// stored daily price history (the heatmap's price_history, split-adjusted, bad prints removed) of a chosen
// universe, and measure what followed each past occurrence.
//
// A pattern is one or more conditions joined by ALL or ANY. Each condition is an alert rule's per-candle state
// (engine/rules.js predicate), optionally negated. The pattern OCCURS on the candle where the combination turns
// true after being false; entry is the close of the NEXT candle (no look-ahead). Local currency, price only.
// It describes the past; it predicts nothing.
import { predicate, normalizeParams, RULES, RULE_DIRECTION, describeRule } from "./rules.js";
import { aggregate } from "./indicators.js";
import { SCORECARD_HORIZONS } from "./scorecard.js";
import { chartPatterns, PATTERN_INFO } from "./patterns.js";

export const LIBRARY_HORIZONS = { D: [[5, "1W"], [21, "1M"], [63, "3M"], [126, "6M"]], W: [[4, "1M"], [13, "3M"], [26, "6M"], [52, "12M"]], M: SCORECARD_HORIZONS.M };

/** Built-in compound patterns; every single rule is added beside them by `builtInLibrary`. */
const COMPOUND = [
  { id: "c_oversold_uptrend", label: "RSI under 30 while above the 200-day average", join: "all", dir: 1, conds: [{ rule: "rsi_cross_below", params: { level: 30 } }, { rule: "price_cross_above_sma", params: { period: 200 } }] },
  { id: "c_golden_momentum", label: "50-day above the 200-day average and RSI above 50", join: "all", dir: 1, conds: [{ rule: "golden_cross" }, { rule: "rsi_cross_above", params: { level: 50 } }] },
  { id: "c_high_macd", label: "At a new 52-candle high with MACD above its signal", join: "all", dir: 1, conds: [{ rule: "new_high_n", params: { bars: 52 } }, { rule: "macd_bull_cross" }] },
  { id: "c_squeeze_trend", label: "Short MMA spread under 1% while above the 50-day average", join: "all", dir: 1, conds: [{ rule: "mma_compression", params: { pct: 1 } }, { rule: "price_cross_above_sma", params: { period: 50 } }] },
  { id: "c_breakdown", label: "Below the 200-day average with MACD below its signal", join: "all", dir: -1, conds: [{ rule: "price_cross_below_sma", params: { period: 200 } }, { rule: "macd_bear_cross" }] },
  { id: "c_bb_low_oversold", label: "Below the lower Bollinger band and RSI under 30", join: "all", dir: 1, conds: [{ rule: "bb_break_lower" }, { rule: "rsi_cross_below", params: { level: 30 } }] },
];

/** Classical chart shapes (engine/patterns.js) as library entries; a two-sided shape is split by breakout side. */
function chartEntries() {
  const out = [];
  for (const [k, v] of Object.entries(PATTERN_INFO)) {
    if (v.dir === 0) {
      out.push({ id: `p_${k}_up`, label: `${v.label}, broke up`, chart: k, side: "broke up", dir: 1 });
      out.push({ id: `p_${k}_down`, label: `${v.label}, broke down`, chart: k, side: "broke down", dir: -1 });
    } else out.push({ id: `p_${k}`, label: `${v.label}, confirmed`, chart: k, side: "confirmed", dir: v.dir });
  }
  return out.map((p) => ({ ...p, join: "all", conds: [], builtIn: true, kind: "chart" }));
}

/**
 * Replay the chart-pattern detector through history with no look-ahead: at every `step`-th candle t it sees only
 * candles up to t (the last `lookback`), and a shape is recorded once, on the first evaluated candle where it shows as
 * confirmed / broken out. With step > 1 the record can be up to step - 1 candles after the actual break (later, never earlier).
 * -> Map(chartKey|side -> [candle index])
 */
export function replayChartPatterns(a, { step = 1, lookback = 200, minBars = 60 } = {}) {
  const n = a.close.length, seen = new Set(), out = new Map();
  for (let t = minBars - 1; t < n; t += step) {
    const lo = Math.max(0, t - lookback + 1), sl = (x) => Array.prototype.slice.call(x, lo, t + 1);
    const w = { time: sl(a.time), open: sl(a.open), high: sl(a.high), low: sl(a.low), close: sl(a.close) };
    for (const r of chartPatterns(w, { lookback, recent: Math.max(step, 5) })) {
      let status = r.status;
      // two-sided shapes (symmetrical triangle, rectangle) carry no level; a close beyond a boundary is their break
      if (status === "forming" && r.dir === 0 && r.upper != null) { const c = w.close[w.close.length - 1]; status = c > r.upper ? "broke up" : c < r.lower ? "broke down" : "forming"; }
      if (status === "forming") continue;
      const id = `${r.key}|${r.start}`;
      if (seen.has(id)) continue;
      seen.add(id);
      const k = `${r.key}|${status}`;
      if (!out.has(k)) out.set(k, []);
      out.get(k).push(t);
    }
  }
  return out;
}

export function builtInLibrary() {
  const single = Object.keys(RULES).filter((k) => !/^price_(above|below)$/.test(k)).map((k) => ({ id: `r_${k}`, label: describeRule(k, {}), join: "all", dir: RULE_DIRECTION[k] ?? 0, conds: [{ rule: k }], builtIn: true }));
  return [...COMPOUND.map((p) => ({ ...p, builtIn: true })), ...chartEntries(), ...single];
}

/** Describe a pattern in words. */
export function describePattern(p) {
  if (p.chart) return `${PATTERN_INFO[p.chart]?.label || p.chart}: ${p.side} (classical chart pattern from swing pivots)`;
  return (p.conds || []).map((c) => `${c.not ? "NOT " : ""}${describeRule(c.rule, c.params)}`).join(p.join === "any" ? " OR " : " AND ");
}

/** Check a pattern; returns an error text or null. */
export function patternError(p) {
  if (p?.chart) return PATTERN_INFO[p.chart] ? null : `Unknown chart pattern ${p.chart}.`;
  if (!p?.conds?.length) return "Add at least one condition.";
  if (p.conds.length > 6) return "At most 6 conditions.";
  for (const c of p.conds) {
    if (!RULES[c.rule]) return `Unknown condition ${c.rule}.`;
    const n = normalizeParams(c.rule, c.params);
    if (n.error) return n.error;
  }
  return null;
}

/** Combined state per candle: true / false / null (any condition still warming up). */
export function comboPred(p, close) {
  const preds = p.conds.map((c) => {
    const { pred } = predicate(c.rule, normalizeParams(c.rule, c.params).params, close);
    return c.not ? pred.map((v) => (v == null ? null : !v)) : pred;
  });
  const any = p.join === "any";
  return close.map((_, i) => {
    let acc = !any;
    for (const pr of preds) { const v = pr[i]; if (v == null) return null; acc = any ? acc || v : acc && v; }
    return acc;
  });
}

/** Indices of candles where the pattern turned true. */
export function patternOccurrences(p, close) {
  const s = comboPred(p, close), out = [];
  for (let i = 1; i < s.length; i++) if (s[i] === true && s[i - 1] === false) out.push(i);
  return out;
}

const r2 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 100) / 100);
function stats(a, dir) {
  if (!a.length) return { n: 0, mean: null, median: null, hitRate: null, p25: null, p75: null };
  const s = [...a].sort((x, y) => x - y);
  return { n: a.length, mean: r2(a.reduce((x, y) => x + y, 0) / a.length), median: r2(s[Math.floor(s.length / 2)]),
    hitRate: dir === 0 ? null : r2((a.filter((v) => (dir > 0 ? v > 0 : v < 0)).length / a.length) * 100),
    p25: r2(s[Math.floor(s.length * 0.25)]), p75: r2(s[Math.floor(s.length * 0.75)]) };
}

/**
 * Replay every pattern over every instrument.
 * barsById: Map(id -> daily column bars). -> [{pattern, label, dir, instrumentsTested, instrumentsFired, occurrences,
 *   summary: [{horizon, n, mean, median, hitRate, p25, p75}], activeNow: [{id, date}], trades: [{id, date, entryDate, entry, ret}]}]
 * activeNow = instruments where the pattern occurred on one of the last `recentBars` candles.
 */
export function runPatternLibrary(barsById, patterns, { tf = "D", recentBars = 5, maxTrades = 500, chartStep = null } = {}) {
  const hz = LIBRARY_HORIZONS[tf];
  if (!hz) throw new Error("tf must be D, W or M");
  const agg = [];
  for (const [id, b] of barsById) { if (b?.close?.length) { const a = aggregate(b, tf); agg.push([id, a, Array.from(a.close)]); } }
  const wantChart = patterns.some((p) => p.chart);
  const step = chartStep ?? (tf === "D" ? 5 : 1);
  const charts = new Map();
  if (wantChart) for (const [id, a] of agg) charts.set(id, replayChartPatterns(a, { step }));
  return patterns.filter((p) => !patternError(p)).map((p) => {
    const dir = p.dir ?? 0, per = hz.map(() => []), trades = [], activeNow = [];
    let fired = 0, occ = 0;
    for (const [id, a, c] of agg) {
      const ix = p.chart ? charts.get(id)?.get(`${p.chart}|${p.side}`) || [] : patternOccurrences(p, c);
      if (!ix.length) continue;
      fired++; occ += ix.length;
      for (const i of ix) {
        if (i >= c.length - recentBars) activeNow.push({ id, date: a.time[i] });
        const e = i + 1;
        if (e >= c.length) { trades.push({ id, date: a.time[i], entryDate: null, entry: null, ret: {} }); continue; }
        const ret = {};
        hz.forEach(([h, label], k) => { if (e + h < c.length) { const v = (c[e + h] / c[e] - 1) * 100; per[k].push(v); ret[label] = r2(v); } });
        trades.push({ id, date: a.time[i], entryDate: a.time[e], entry: c[e], ret });
      }
    }
    trades.sort((x, y) => (x.date < y.date ? 1 : x.date > y.date ? -1 : 0));
    activeNow.sort((x, y) => (x.date < y.date ? 1 : -1));
    return { pattern: p.id, label: p.label || describePattern(p), rule: describePattern(p), dir, instrumentsTested: agg.length, instrumentsFired: fired, occurrences: occ,
      summary: hz.map(([, label], k) => ({ horizon: label, ...stats(per[k], dir) })), activeNow, trades: trades.slice(0, maxTrades) };
  });
}
