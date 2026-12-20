// Screener forward-return proof (owner's list, 20 Dec 2026): for a screen the person built, show every past date the
// SAME filter turned true for a stock and what happened afterwards (1 week / 1 month / 3 months / 1 year), the win rate
// and the worst drop. Pure functions over daily bars; the page only draws what comes back.
//
// What can be replayed. A screener field is replayable only when it can be computed candle by candle from stored price /
// volume bars with the same definition `engine/signals.js` uses for today's value. Fundamental, score, GLOCOM and other
// nightly-only fields have no stored history, so they are REPORTED as not replayable and left out; nothing is invented.
// An occurrence is the candle where the combination turns true (an edge, not every day it stays true). Entry is the NEXT
// candle's close, so the signal never uses a price it could not have known (same rule as engine/patternLibrary.js).
import { ema, sma, rsi, macd } from "./indicators.js";
import { replayChartPatterns } from "./patternLibrary.js";
import { PATTERN_INFO } from "./patterns.js";

export const FORWARD_PROOF_VERSION = 2;
const num = (v) => typeof v === "number" && Number.isFinite(v);
export const PROOF_HORIZONS = [["1W", 5], ["1M", 21], ["3M", 63], ["1Y", 252]];

const roll = (xs, n, fn, incl = true) => xs.map((_, i) => {
  const a = incl ? i - n + 1 : i - n, b = incl ? i : i - 1;
  if (a < 0) return null;
  let r = null;
  for (let j = a; j <= b; j++) { const v = xs[j]; if (!num(v)) return null; r = r == null ? v : fn(r, v); }
  return r;
});
const pctOf = (a, b) => (num(a) && num(b) && b !== 0 ? (a / b - 1) * 100 : null);
const lag = (c, n) => c.map((v, i) => (i >= n ? pctOf(v, c[i - n]) : null));
const crossSign = (a, b) => a.map((v, i) => (i && num(v) && num(b[i]) && num(a[i - 1]) && num(b[i - 1]) ? (v > b[i] && a[i - 1] <= b[i - 1] ? "bull" : v < b[i] && a[i - 1] >= b[i - 1] ? "bear" : null) : null));
const lastCross = (x, within = 3) => x.map((_, i) => { for (let j = i; j > i - within && j >= 0; j--) if (x[j]) return x[j]; return null; });


// Classical chart patterns (engine/patterns.js) replayed with no look-ahead (engine/patternLibrary.js replayChartPatterns): at each
// candle the detector sees only candles up to it. The field is true on the ONE candle a shape is first seen confirmed / broken out
// (an event, not a state), which is exactly what the screen's occurrence edge needs. Checked every 2nd candle, so the recorded
// candle can be one later than the real break, never earlier. Cached per bars object: both sides come from one replay.
const patCache = new WeakMap();
const PATTERN_MIN = 60;
function patternEvents(b) {
  let r = patCache.get(b);
  if (r) return r;
  const n = b.close.length, up = new Array(n).fill(null), down = new Array(n).fill(null);
  for (let i = PATTERN_MIN - 1; i < n; i++) { up[i] = false; down[i] = false; }
  const full = { time: b.time, open: b.open || b.close, high: b.high || b.close, low: b.low || b.close, close: b.close };
  for (const [k, idx] of replayChartPatterns(full, { step: 2, minBars: PATTERN_MIN })) {
    const [key, status] = k.split("|"), dir = PATTERN_INFO[key]?.dir ?? 0;
    const side = status === "broke up" || (status === "confirmed" && dir > 0) ? up : status === "broke down" || (status === "confirmed" && dir < 0) ? down : null;
    if (side) for (const i of idx) side[i] = true;
  }
  r = { up, down };
  patCache.set(b, r);
  return r;
}

/** Replayable fields: key -> {label, type, build(bars) -> array}. Definitions mirror engine/signals.js (dayState). */
export const REPLAYABLE = {
  ret1W: { label: "1-week return %", type: "pct", build: (b) => lag(b.close, 5) },
  ret1M: { label: "1-month return %", type: "pct", build: (b) => lag(b.close, 21) },
  ret3M: { label: "3-month return %", type: "pct", build: (b) => lag(b.close, 63) },
  ret6M: { label: "6-month return %", type: "pct", build: (b) => lag(b.close, 126) },
  ret12M: { label: "12-month return %", type: "pct", build: (b) => lag(b.close, 252) },
  pctFromHigh52: { label: "% from 52W high", type: "pct", build: (b) => { const h = roll(b.close, 252, Math.max); return b.close.map((v, i) => pctOf(v, h[i])); } },
  pctFromLow52: { label: "% from 52W low", type: "pct", build: (b) => { const h = roll(b.close, 252, Math.min); return b.close.map((v, i) => pctOf(v, h[i])); } },
  atHigh52: { label: "At 52W high", type: "bool", build: (b) => { const h = roll(b.close, 252, Math.max); return b.close.map((v, i) => (i >= 251 && num(h[i]) ? v >= h[i] : null)); } },
  atLow52: { label: "At 52W low", type: "bool", build: (b) => { const h = roll(b.close, 252, Math.min); return b.close.map((v, i) => (i >= 251 && num(h[i]) ? v <= h[i] : null)); } },
  newHigh20: { label: "New 20-day high", type: "bool", build: (b) => { const h = roll(b.close, 20, Math.max, false); return b.close.map((v, i) => (num(h[i]) ? v > h[i] : null)); } },
  newHigh63: { label: "New 3-month high", type: "bool", build: (b) => { const h = roll(b.close, 63, Math.max, false); return b.close.map((v, i) => (num(h[i]) ? v > h[i] : null)); } },
  newLow20: { label: "New 20-day low", type: "bool", build: (b) => { const h = roll(b.close, 20, Math.min, false); return b.close.map((v, i) => (num(h[i]) ? v < h[i] : null)); } },
  newLow63: { label: "New 3-month low", type: "bool", build: (b) => { const h = roll(b.close, 63, Math.min, false); return b.close.map((v, i) => (num(h[i]) ? v < h[i] : null)); } },
  above20: { label: "Above 20-day EMA", type: "bool", build: (b) => { const e = ema(b.close, 20); return b.close.map((v, i) => (num(e[i]) ? v > e[i] : null)); } },
  above50: { label: "Above 50-day EMA", type: "bool", build: (b) => { const e = ema(b.close, 50); return b.close.map((v, i) => (num(e[i]) ? v > e[i] : null)); } },
  above200: { label: "Above 200-day EMA", type: "bool", build: (b) => { const e = ema(b.close, 200); return b.close.map((v, i) => (i >= 199 && num(e[i]) ? v > e[i] : null)); } },
  goldenCross: { label: "50/200 EMA cross (3 days)", type: "cat", build: (b) => { const e50 = ema(b.close, 50), e200 = ema(b.close, 200); return lastCross(crossSign(e50, e200).map((x, i) => (i >= 200 ? x : null))); } },
  priceCross50: { label: "Price crossed 50-day EMA (3 days)", type: "cat", build: (b) => lastCross(crossSign(b.close, ema(b.close, 50))) },
  priceCross200: { label: "Price crossed 200-day EMA (3 days)", type: "cat", build: (b) => lastCross(crossSign(b.close, ema(b.close, 200)).map((x, i) => (i >= 200 ? x : null))) },
  volRatio: { label: "Volume / 50-day average", type: "num", build: (b) => { if (!b.volume) return b.close.map(() => null); const a = sma(b.volume, 50); return b.volume.map((v, i) => (i > 0 && num(a[i - 1]) && a[i - 1] > 0 && num(v) ? v / a[i - 1] : null)); } },
  chartPatternBreakUpD: { label: "Bullish chart pattern broke out (daily)", type: "bool", build: (b) => patternEvents(b).up },
  chartPatternBreakDownD: { label: "Bearish chart pattern broke down (daily)", type: "bool", build: (b) => patternEvents(b).down },
  rsiD: { label: "RSI (14, daily)", type: "num", build: (b) => rsi(b.close, 14) },
  macdBull: { label: "MACD above its signal line", type: "bool", build: (b) => { const m = macd(b.close); return b.close.map((_, i) => (num(m.line[i]) && num(m.signal[i]) ? m.line[i] > m.signal[i] : null)); } },
};

const EXTRA_KEYS = new Set(["kind"]);
/** Split a screen's conditions into the ones the replay can run and the ones it cannot (with the reason). */
export function splitConditions(conditions) {
  const ok = [], skipped = [];
  for (const c of conditions || []) {
    if (!c) continue;
    if (c.kind || EXTRA_KEYS.has(c.kind)) { skipped.push({ c, why: "Price-level and trend-line conditions use today's drawn level, not a past one." }); continue; }
    if (REPLAYABLE[c.field]) ok.push(c);
    else skipped.push({ c, why: "This field is stored only for today (nightly snapshot), so it has no past values to replay." });
  }
  return { ok, skipped };
}

function opTrue(v, c) {
  switch (c.op) {
    case "is set": return v != null && v !== false && v !== "";
    case "is not set": return v == null || v === false || v === "";
    case "is true": return v === true;
    case "is false": return v === false;
    case "is": return String(v) === String(c.value);
    case "is not": return v != null && String(v) !== String(c.value);
    case "in": return Array.isArray(c.value) ? c.value.map(String).includes(String(v)) : String(v) === String(c.value);
    default: break;
  }
  if (!num(v)) return false;
  const a = Number(c.value), z = Number(c.value2);
  switch (c.op) {
    case ">": return v > a; case ">=": return v >= a; case "<": return v < a; case "<=": return v <= a;
    case "between": return v >= Math.min(a, z) && v <= Math.max(a, z);
    default: return false;
  }
}

/** Per-candle state of the combination: true / false, or null while any condition is still warming up. */
export function screenStates(bars, conditions, match = "all") {
  const n = bars.close.length;
  const cols = conditions.map((c) => ({ c, s: REPLAYABLE[c.field].build(bars) }));
  const out = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    const r = cols.map(({ c, s }) => (s[i] == null ? null : opTrue(s[i], c)));
    if (match === "any") { if (r.some((x) => x === true)) out[i] = true; else if (r.every((x) => x === false)) out[i] = false; }
    else if (r.some((x) => x === null)) out[i] = null; else out[i] = r.every(Boolean);
  }
  return out;
}

/** Candle indices where the combination turns true (false -> true). A first reading of true counts once warm-up ends. */
export function screenOccurrences(states) {
  const out = []; let prev = false;
  for (let i = 0; i < states.length; i++) {
    const s = states[i];
    if (s === true && prev !== true) out.push(i);
    if (s !== null) prev = s;
  }
  return out;
}

const pctl = (sorted, p) => { if (!sorted.length) return null; const k = (sorted.length - 1) * p, f = Math.floor(k), c = Math.ceil(k); return sorted[f] + (sorted[c] - sorted[f]) * (k - f); };
const round = (v, d = 2) => (num(v) ? Math.round(v * 10 ** d) / 10 ** d : null);

/**
 * Forward outcomes of every occurrence in one stock. Entry = next close; return at h = close[entry + h] / entry - 1;
 * worst drop = lowest close between entry and entry + h, relative to entry (never above 0). A horizon with not enough
 * bars after the entry is left out of that occurrence (never filled).
 */
export function forwardOutcomes(bars, occurrences, horizons = PROOF_HORIZONS) {
  const c = bars.close, trades = [];
  for (const i of occurrences) {
    const e = i + 1;
    if (e >= c.length || !(c[e] > 0)) continue;
    const t = { date: bars.time[i], entryDate: bars.time[e], entry: c[e], ret: {}, drop: {} };
    for (const [k, h] of horizons) {
      if (e + h >= c.length) continue;
      t.ret[k] = (c[e + h] / c[e] - 1) * 100;
      let low = c[e]; for (let j = e + 1; j <= e + h; j++) if (c[j] < low) low = c[j];
      t.drop[k] = (low / c[e] - 1) * 100;
    }
    trades.push(t);
  }
  return trades;
}

/** Summary over trades (from one or many stocks) per horizon: n, win rate, mean, median, p25, p75, worst drop, worst single return. */
export function summarize(trades, horizons = PROOF_HORIZONS) {
  const out = {};
  for (const [k] of horizons) {
    const r = trades.map((t) => t.ret[k]).filter(num).sort((a, b) => a - b);
    const d = trades.map((t) => t.drop[k]).filter(num);
    out[k] = r.length ? {
      n: r.length, winRate: round((100 * r.filter((x) => x > 0).length) / r.length, 1), mean: round(r.reduce((s, x) => s + x, 0) / r.length),
      median: round(pctl(r, 0.5)), p25: round(pctl(r, 0.25)), p75: round(pctl(r, 0.75)), best: round(r[r.length - 1]), worst: round(r[0]),
      worstDrop: round(Math.min(...d)), avgDrop: round(d.reduce((s, x) => s + x, 0) / d.length),
    } : null;
  }
  return out;
}

/**
 * The whole proof for one screen over one stock or many. barsById: Map(id -> {time, open, high, low, close, volume}).
 * Returns what was replayed, what was not (and why), the pooled summary, one summary per stock, and every trade.
 * Years of history: a stock whose bars are too short for a field's warm-up simply has no occurrences.
 */
export function runForwardProof(barsById, screen, opts = {}) {
  const { ok, skipped } = splitConditions(screen?.conditions);
  const match = screen?.match === "any" ? "any" : "all";
  if (!ok.length) return { version: FORWARD_PROOF_VERSION, replayed: [], skipped, match, stocks: [], pooled: summarize([]), trades: [], error: skipped.length ? "None of these conditions can be replayed on past dates." : "Add at least one condition." };
  const stocks = [], all = [];
  for (const [id, b] of barsById) {
    if (!b?.close?.length) continue;
    const st = screenStates(b, ok, match), occ = screenOccurrences(st);
    const trades = forwardOutcomes(b, occ).map((t) => ({ ...t, id }));
    all.push(...trades);
    stocks.push({ id, occurrences: occ.length, activeNow: st[st.length - 1] === true, firstDate: b.time[0], lastDate: b.time[b.time.length - 1], summary: summarize(trades) });
  }
  const trades = all.sort((a, b) => (a.date < b.date ? 1 : -1));
  return { version: FORWARD_PROOF_VERSION, replayed: ok, skipped, match, stocks, pooled: summarize(trades), trades: opts.maxTrades ? trades.slice(0, opts.maxTrades) : trades,
    note: "Past results of this exact filter on the stored prices. Entry is the next close after the signal. Nothing here is a forecast." };
}
