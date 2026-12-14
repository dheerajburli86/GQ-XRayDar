// Trailing stop loss (owner's "Trailing Stop Loss / PMS" note, Dec 2026). A stop that follows the price UP and never
// moves down for a long position: the stop in force is always max(previous stop, newly calculated level).
// Methods: percentage, fixed amount, ATR, moving average (EMA / SMA), Supertrend and the last confirmed swing low.
// Daily bars only (closing-price basis by default, or "intraday": highest high and a low that touches the stop).
// A triggered stop is a fact read off the bars, never an order: execution can be worse than the stop on a gap.
import { atr, ema, sma } from "./indicators.js";

export const TSL_VERSION = "1.0.0";
export const TSL_METHODS = {
  pct: "Percentage below the highest price",
  amount: "Fixed amount below the highest price",
  atr: "ATR × multiplier below the highest price",
  ma: "Moving average (EMA / SMA)",
  supertrend: "Supertrend support line",
  swing: "Last confirmed swing low",
};
export const TSL_DEFAULT = { method: "pct", pct: 10, amount: 10, atrN: 14, atrMult: 3, maKind: "ema", maN: 20, stN: 10, stMult: 3, swingN: 5, basis: "close", from: "purchase", activation: null };

const num = (x, d) => (Number.isFinite(+x) && x !== "" && x != null ? +x : d);
/** Cleaned settings: blanks and nonsense fall back to the defaults, periods are whole numbers of at least 1. */
export function tslConfig(c = {}) {
  const o = { ...TSL_DEFAULT, ...(c || {}) };
  return {
    method: TSL_METHODS[o.method] ? o.method : "pct",
    pct: Math.min(95, Math.max(0.1, num(o.pct, 10))), amount: Math.max(0, num(o.amount, 10)),
    atrN: Math.max(1, Math.round(num(o.atrN, 14))), atrMult: Math.max(0.1, num(o.atrMult, 3)),
    maKind: o.maKind === "sma" ? "sma" : "ema", maN: Math.max(1, Math.round(num(o.maN, 20))),
    stN: Math.max(1, Math.round(num(o.stN, 10))), stMult: Math.max(0.1, num(o.stMult, 3)),
    swingN: Math.max(1, Math.round(num(o.swingN, 5))),
    basis: o.basis === "intraday" ? "intraday" : "close",
    from: o.from === "activation" && o.activation ? "activation" : "purchase", activation: o.activation || null,
  };
}
export function describeTsl(c) {
  const x = tslConfig(c);
  const m = x.method === "pct" ? `${x.pct}% below the highest price`
    : x.method === "amount" ? `${x.amount} below the highest price`
    : x.method === "atr" ? `${x.atrMult} × ATR(${x.atrN}) below the highest price`
    : x.method === "ma" ? `${x.maKind.toUpperCase()} ${x.maN}`
    : x.method === "supertrend" ? `Supertrend (${x.stN}, ${x.stMult})`
    : `last confirmed swing low (${x.swingN} bars each side)`;
  return `${m}; ${x.basis === "close" ? "daily close basis" : "intraday basis (daily high / low)"}; highest since ${x.from === "activation" ? `activation (${x.activation})` : "purchase"}`;
}

/** Start of the CURRENT holding period of ref: the first buy after the position was last flat. */
export function holdingStart(txs, ref) {
  let qty = 0, start = null;
  const list = (txs || []).filter((t) => t.ref === ref && (t.type === "buy" || t.type === "sell" || t.type === "split")).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  for (const t of list) {
    if (t.type === "buy") { if (qty <= 1e-9) start = t.date; qty += +t.qty || 0; }
    else if (t.type === "sell") { qty -= +t.qty || 0; if (qty <= 1e-9) { qty = 0; start = null; } }
    else if (t.type === "split" && +t.ratio > 0) qty *= +t.ratio;
  }
  return qty > 1e-9 ? start : null;
}

/**
 * The trailing stop over daily bars {time, high, low, close}. start: first date the stop exists (purchase or activation).
 * entry: the purchase price (average cost) counted in "highest price". manual: [{date, price, note}] sets the stop on that
 * date (a manual override may move it down); from the next day it trails up again from there.
 * Returns { series: [{date, close, highest, level, stop}], stop, highest, status: active | triggered | none,
 *           trigger: {date, price, stop} | null, distance (close / stop - 1) }.
 */
export function trailingStop(bars, { start, entry = null, config = {}, manual = [] } = {}) {
  const c = tslConfig(config);
  const T = bars?.time || [], n = T.length;
  const H = bars?.high || bars?.close || [], L = bars?.low || bars?.close || [], C = bars?.close || [];
  let s = 0; while (s < n && T[s] < start) s++;
  if (!start || s >= n) return { series: [], stop: null, highest: null, status: "none", trigger: null, distance: null, config: c };
  // indicator levels are computed on the whole history (warm-up before the purchase), then read from the start
  let level;
  if (c.method === "atr" || c.method === "supertrend") {
    const N = c.method === "atr" ? c.atrN : c.stN;
    const a = atr(H.map((v, i) => v ?? C[i]), L.map((v, i) => v ?? C[i]), C, N);
    if (c.method === "atr") level = (i, hi) => (a[i] == null ? null : hi - a[i] * c.atrMult);
    else {
      // Supertrend's lower (support) band: hl2 - mult x ATR, ratcheted while the close stays above it
      const lower = new Array(n).fill(null);
      for (let i = 0; i < n; i++) {
        if (a[i] == null) continue;
        const basic = ((H[i] ?? C[i]) + (L[i] ?? C[i])) / 2 - c.stMult * a[i];
        const prev = lower[i - 1];
        lower[i] = prev != null && C[i - 1] > prev ? Math.max(basic, prev) : basic;
      }
      level = (i) => lower[i];
    }
  } else if (c.method === "ma") {
    const m = (c.maKind === "sma" ? sma : ema)(C, c.maN);
    level = (i) => m[i];
  } else if (c.method === "swing") {
    // a swing low at j is confirmed only at j + k (k bars later): no future data
    const k = c.swingN, conf = new Array(n).fill(null);
    let last = null;
    for (let i = 0; i < n; i++) {
      const j = i - k;
      if (j >= k) {
        let isLow = true;
        for (let t = j - k; t <= j + k && isLow; t++) if (t !== j && (L[t] ?? C[t]) <= (L[j] ?? C[j])) isLow = false;
        if (isLow) last = L[j] ?? C[j];
      }
      conf[i] = last;
    }
    level = (i) => conf[i];
  } else if (c.method === "amount") level = (_i, hi) => hi - c.amount;
  else level = (_i, hi) => hi * (1 - c.pct / 100);

  const man = new Map((manual || []).filter((m) => m?.date && Number.isFinite(+m.price)).map((m) => [m.date, +m.price]));
  const series = [];
  let hi = Number.isFinite(+entry) && +entry > 0 ? +entry : null, stop = null, trigger = null;
  for (let i = s; i < n; i++) {
    const px = c.basis === "intraday" ? H[i] ?? C[i] : C[i];
    // 1) the stop in force today was set yesterday: a close (or low) at or below it triggers
    const probe = c.basis === "intraday" ? L[i] ?? C[i] : C[i];
    if (!trigger && stop != null && probe <= stop) trigger = { date: T[i], price: c.basis === "intraday" ? Math.min(stop, H[i] ?? stop) : C[i], stop };
    if (trigger) { series.push({ date: T[i], close: C[i], highest: hi, level: null, stop }); continue; }
    // 2) then today's bar moves the highest price and the stop (never down, unless a manual override says so)
    hi = hi == null ? px : Math.max(hi, px);
    const lv = level(i, hi);
    if (man.has(T[i])) stop = man.get(T[i]);
    else if (lv != null && Number.isFinite(lv)) stop = stop == null ? lv : Math.max(stop, lv);
    series.push({ date: T[i], close: C[i], highest: hi, level: lv ?? null, stop });
  }
  const last = series[series.length - 1];
  return {
    series, stop: last?.stop ?? null, highest: last?.highest ?? hi, config: c,
    status: trigger ? "triggered" : stop != null ? "active" : "none", trigger,
    distance: last && last.stop ? last.close / last.stop - 1 : null,
  };
}

/** Per-holding settings: the holding's own rule if it has one, else the portfolio rule. null = no stop for this holding. */
export function effectiveTsl(tsl, ref) {
  const h = tsl?.holdings?.[ref];
  if (h?.enabled === false) return null;
  if (h?.enabled && h.config) return { config: tslConfig(h.config), own: true, manual: h.manual || [] };
  if (tsl?.enabled) return { config: tslConfig(tsl.default), own: false, manual: h?.manual || [] };
  if (h?.enabled) return { config: tslConfig(h.config), own: true, manual: h.manual || [] };
  return null;
}
