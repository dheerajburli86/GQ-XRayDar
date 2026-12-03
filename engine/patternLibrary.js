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

export function builtInLibrary() {
  const single = Object.keys(RULES).filter((k) => !/^price_(above|below)$/.test(k)).map((k) => ({ id: `r_${k}`, label: describeRule(k, {}), join: "all", dir: RULE_DIRECTION[k] ?? 0, conds: [{ rule: k }], builtIn: true }));
  return [...COMPOUND.map((p) => ({ ...p, builtIn: true })), ...single];
}

/** Describe a pattern in words. */
export function describePattern(p) {
  return (p.conds || []).map((c) => `${c.not ? "NOT " : ""}${describeRule(c.rule, c.params)}`).join(p.join === "any" ? " OR " : " AND ");
}

/** Check a pattern; returns an error text or null. */
export function patternError(p) {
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
export function runPatternLibrary(barsById, patterns, { tf = "D", recentBars = 5, maxTrades = 500 } = {}) {
  const hz = LIBRARY_HORIZONS[tf];
  if (!hz) throw new Error("tf must be D, W or M");
  const agg = [];
  for (const [id, b] of barsById) { if (b?.close?.length) { const a = aggregate(b, tf); agg.push([id, a, Array.from(a.close)]); } }
  return patterns.filter((p) => !patternError(p)).map((p) => {
    const dir = p.dir ?? 0, per = hz.map(() => []), trades = [], activeNow = [];
    let fired = 0, occ = 0;
    for (const [id, a, c] of agg) {
      const ix = patternOccurrences(p, c);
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
