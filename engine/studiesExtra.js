// Studies added from the owner's two indicator lists (2026-12-05): FRAMA, SMI Ergodic, net volume / CVD
// (candle-based estimate), intraday intensity, volume-weighted MACD, Relative Volatility Index, GAPO,
// four trailing stops, price-action markers and more candle patterns. Same conventions as studies.js:
// candle arrays in, arrays aligned to them out, null where a value is not defined yet.
import { sma, emaStrict } from "./indicators.js";
import { wilder, trueRange } from "./studies.js";

const num = (v) => typeof v === "number" && Number.isFinite(v);
const nulls = (n) => new Array(n).fill(null);
const N = (n, min = 1) => Math.max(min, Math.round(Number.isFinite(+n) ? +n : min));
const hi = (a, i, n) => { let m = -Infinity; for (let j = i - n + 1; j <= i; j++) m = Math.max(m, a[j]); return m; };
const lo = (a, i, n) => { let m = Infinity; for (let j = i - n + 1; j <= i; j++) m = Math.min(m, a[j]); return m; };

/** FRAMA (Ehlers): the smoothing constant follows the fractal dimension of the last n bars. */
export function frama(h, l, c, n = 16) {
  n = Math.max(4, N(n)); n -= n % 2; const half = n / 2, out = nulls(c.length); let prev = null;
  for (let i = n - 1; i < c.length; i++) {
    const n1 = (hi(h, i, half) - lo(l, i, half)) / half, n2 = (hi(h, i - half, half) - lo(l, i - half, half)) / half, n3 = (hi(h, i, n) - lo(l, i, n)) / n;
    let d = n1 > 0 && n2 > 0 && n3 > 0 ? (Math.log(n1 + n2) - Math.log(n3)) / Math.log(2) : 1;
    d = Math.min(2, Math.max(1, d));
    const a = Math.min(1, Math.max(0.01, Math.exp(-4.6 * (d - 1))));
    prev = prev == null ? c[i] : a * c[i] + (1 - a) * prev; out[i] = prev;
  }
  return out;
}

/** SMI Ergodic: the double-smoothed momentum ratio (TSI form) with its signal line. */
export function smiErgodic(c, r = 5, s = 20, sig = 5) {
  const d = c.map((v, i) => (i && num(v) && num(c[i - 1]) ? v - c[i - 1] : null)), ad = d.map((v) => (num(v) ? Math.abs(v) : null));
  // r is the first smoothing and s the second, as in the usual 5 / 20 / 5 setting
  const num2 = emaStrict(emaStrict(d, N(r)), N(s)), den2 = emaStrict(emaStrict(ad, N(r)), N(s));
  const smi = num2.map((v, i) => (num(v) && num(den2[i]) && den2[i] > 0 ? (100 * v) / den2[i] : null));
  return { smi, signal: emaStrict(smi, N(sig)) };
}

/** Net volume per bar from where the close sits in the range (an ESTIMATE: no tick data), its running sum (CVD) and a signal average. */
export function cumulativeVolumeDelta(h, l, c, v, n = 20) {
  const net = c.map((x, i) => (num(v[i]) && h[i] > l[i] ? v[i] * ((2 * x - h[i] - l[i]) / (h[i] - l[i])) : num(v[i]) ? 0 : null));
  let s = 0; const cvd = net.map((x) => (num(x) ? (s += x) : null));
  return { net, cvd, signal: sma(cvd, N(n)) };
}

/** Intraday Intensity (Bostian): money-flow multiplier x volume, summed over n and shown as % of volume. */
export function intradayIntensity(h, l, c, v, n = 21) {
  const ii = c.map((x, i) => (h[i] > l[i] && num(v[i]) ? ((2 * x - h[i] - l[i]) / (h[i] - l[i])) * v[i] : 0));
  const out = nulls(c.length); n = N(n);
  for (let i = n - 1; i < c.length; i++) { let a = 0, b = 0; for (let j = i - n + 1; j <= i; j++) { a += ii[j]; b += num(v[j]) ? v[j] : 0; } out[i] = b > 0 ? (100 * a) / b : null; }
  return out;
}

/** Volume-weighted MACD: MACD built on volume-weighted moving averages. */
export function vwmacd(c, v, fast = 12, slow = 26, sig = 9) {
  const vw = (n) => { const out = nulls(c.length); for (let i = n - 1; i < c.length; i++) { let a = 0, b = 0; for (let j = i - n + 1; j <= i; j++) { a += c[j] * (v[j] || 0); b += v[j] || 0; } out[i] = b > 0 ? a / b : null; } return out; };
  const f = vw(N(fast)), s = vw(N(slow));
  const macd = f.map((x, i) => (num(x) && num(s[i]) ? x - s[i] : null)), signal = emaStrict(macd, N(sig));
  return { macd, signal, hist: macd.map((x, i) => (num(x) && num(signal[i]) ? x - signal[i] : null)) };
}

/** Relative Volatility Index (Dorsey): RSI form on the n-bar standard deviation, split by the direction of the close. */
export function relativeVolatilityIndex(c, n = 10, smooth = 14) {
  n = N(n); const sd = nulls(c.length);
  for (let i = n - 1; i < c.length; i++) { let m = 0; for (let j = i - n + 1; j <= i; j++) m += c[j]; m /= n; let q = 0; for (let j = i - n + 1; j <= i; j++) q += (c[j] - m) ** 2; sd[i] = Math.sqrt(q / n); }
  const up = sd.map((x, i) => (num(x) && i && c[i] > c[i - 1] ? x : num(x) ? 0 : null)), dn = sd.map((x, i) => (num(x) && i && c[i] < c[i - 1] ? x : num(x) ? 0 : null));
  const u = wilder(up, N(smooth)), d = wilder(dn, N(smooth));
  return u.map((x, i) => (num(x) && num(d[i]) && x + d[i] > 0 ? (100 * x) / (x + d[i]) : null));
}

/** Gopalakrishnan Range Index: ln(highest high - lowest low) / ln(n). */
export function gapo(h, l, n = 5) {
  n = Math.max(2, N(n)); const out = nulls(h.length);
  for (let i = n - 1; i < h.length; i++) { const r = hi(h, i, n) - lo(l, i, n); out[i] = r > 0 ? Math.log(r) / Math.log(n) : null; }
  return out;
}

/** ATR trailing stop: close -/+ mult x ATR, only ever moves with the trend, flips when the close crosses it. */
export function atrTrailingStop(h, l, c, n = 14, mult = 3) {
  const atr = wilder(trueRange(h, l, c), N(n)), stop = nulls(c.length), dir = nulls(c.length); let s = null, d = 1;
  for (let i = 0; i < c.length; i++) {
    if (!num(atr[i])) continue;
    const longS = c[i] - mult * atr[i], shortS = c[i] + mult * atr[i];
    if (s == null) { s = longS; d = 1; }
    else if (d > 0) { s = Math.max(s, longS); if (c[i] < s) { d = -1; s = shortS; } }
    else { s = Math.min(s, shortS); if (c[i] > s) { d = 1; s = longS; } }
    stop[i] = s; dir[i] = d;
  }
  return { stop, dir };
}

/** Volatility stop (Wilder's volatility system): the extreme close since the trend began, less / plus mult x ATR. */
export function volatilityStop(h, l, c, n = 20, mult = 2) {
  const atr = wilder(trueRange(h, l, c), N(n)), stop = nulls(c.length), dir = nulls(c.length); let d = 1, ext = null;
  for (let i = 0; i < c.length; i++) {
    if (!num(atr[i])) continue;
    if (ext == null) ext = c[i];
    ext = d > 0 ? Math.max(ext, c[i]) : Math.min(ext, c[i]);
    const s = d > 0 ? ext - mult * atr[i] : ext + mult * atr[i];
    if ((d > 0 && c[i] < s) || (d < 0 && c[i] > s)) { d = -d; ext = c[i]; stop[i] = d > 0 ? ext - mult * atr[i] : ext + mult * atr[i]; } else stop[i] = s;
    dir[i] = d;
  }
  return { stop, dir };
}

/** Chande Kroll stop: a first stop from the highest high / lowest low less / plus x ATR over p bars, then the extreme of those over q bars. */
export function chandeKroll(h, l, c, p = 10, x = 1, q = 9) {
  const atr = wilder(trueRange(h, l, c), N(p)), hs = nulls(c.length), ls = nulls(c.length); p = N(p); q = N(q);
  for (let i = p - 1; i < c.length; i++) if (num(atr[i])) { hs[i] = hi(h, i, p) - x * atr[i]; ls[i] = lo(l, i, p) + x * atr[i]; }
  const stopLong = nulls(c.length), stopShort = nulls(c.length);
  for (let i = 0; i < c.length; i++) {
    const a = [], b = [];
    for (let j = Math.max(0, i - q + 1); j <= i; j++) { if (num(hs[j])) a.push(hs[j]); if (num(ls[j])) b.push(ls[j]); }
    if (a.length === q) stopLong[i] = Math.max(...a);
    if (b.length === q) stopShort[i] = Math.min(...b);
  }
  return { stopLong, stopShort };
}

/** Percentage trailing stop: pct below the highest close since the trend began (above the lowest while short); flips on a cross. */
export function percentTrailingStop(c, pct = 5) {
  const f = Math.max(0.001, pct) / 100, stop = nulls(c.length), dir = nulls(c.length); let d = 1, ext = null;
  for (let i = 0; i < c.length; i++) {
    if (!num(c[i])) continue;
    if (ext == null) ext = c[i];
    ext = d > 0 ? Math.max(ext, c[i]) : Math.min(ext, c[i]);
    let s = d > 0 ? ext * (1 - f) : ext * (1 + f);
    if ((d > 0 && c[i] < s) || (d < 0 && c[i] > s)) { d = -d; ext = c[i]; s = d > 0 ? ext * (1 - f) : ext * (1 + f); }
    stop[i] = s; dir[i] = d;
  }
  return { stop, dir };
}

/** Inside bars, outside bars and the narrowest range of the last nr bars (NR4 / NR7 for nr = 4 / 7). */
export function priceActionBars(h, l, nr = 7) {
  nr = Math.max(2, N(nr)); const out = [];
  for (let i = 1; i < h.length; i++) {
    if (h[i] < h[i - 1] && l[i] > l[i - 1]) out.push({ i, kind: "IB" });
    else if (h[i] > h[i - 1] && l[i] < l[i - 1]) out.push({ i, kind: "OB" });
    if (i >= nr - 1) { const r = h[i] - l[i]; let narrowest = r > 0; for (let j = i - nr + 1; j < i; j++) if (h[j] - l[j] <= r) { narrowest = false; break; } if (narrowest) out.push({ i, kind: `NR${nr}` }); }
  }
  return out;
}

/** Pivot highs / lows: a bar higher (lower) than `left` bars before and `right` bars after. Confirmed only `right` bars later. */
export function pivotPoints(h, l, left = 5, right = 5) {
  left = N(left); right = N(right); const out = [];
  for (let i = left; i < h.length - right; i++) {
    let ph = true, pl = true;
    for (let j = i - left; j <= i + right; j++) { if (j === i) continue; if (h[j] >= h[i]) ph = false; if (l[j] <= l[i]) pl = false; if (!ph && !pl) break; }
    if (ph) out.push({ i, type: "high", price: h[i] });
    if (pl) out.push({ i, type: "low", price: l[i] });
  }
  return out;
}

/** Equal highs / lows: two pivots of the same kind within tolPct of each other (clustered swing levels). */
export function equalLevels(h, l, left = 3, tolPct = 0.3) {
  const piv = pivotPoints(h, l, left, left), out = [];
  for (const type of ["high", "low"]) {
    const p = piv.filter((x) => x.type === type);
    for (let k = 1; k < p.length; k++) if (Math.abs(p[k].price - p[k - 1].price) / p[k - 1].price * 100 <= tolPct) out.push({ i: p[k].i, type, price: p[k].price });
  }
  return out.sort((a, b) => a.i - b.i);
}

/** Liquidity sweeps: a wick beyond the highest high (lowest low) of the previous n bars, with the close back inside it. */
export function liquiditySweeps(h, l, c, n = 20) {
  n = N(n); const out = [];
  for (let i = n; i < c.length; i++) {
    const ph = hi(h, i - 1, n), pl = lo(l, i - 1, n);
    if (h[i] > ph && c[i] < ph) out.push({ i, dir: -1 });
    else if (l[i] < pl && c[i] > pl) out.push({ i, dir: 1 });
  }
  return out;
}

/** Premium / discount: the range of the last n bars split at its midpoint (equilibrium). Above the midpoint is premium, below is discount. */
export function premiumDiscount(h, l, n = 60) {
  n = N(n); const top = nulls(h.length), mid = nulls(h.length), bot = nulls(h.length);
  for (let i = n - 1; i < h.length; i++) { top[i] = hi(h, i, n); bot[i] = lo(l, i, n); mid[i] = (top[i] + bot[i]) / 2; }
  return { top, mid, bot };
}

/** Candle patterns that the main set does not hold: marubozu, harami, tweezer top / bottom and gaps. */
export function morePatterns(o, h, l, c, { bodyPct = 90, gapPct = 1 } = {}) {
  const out = [];
  for (let i = 1; i < c.length; i++) {
    const rg = h[i] - l[i], bd = Math.abs(c[i] - o[i]);
    if (rg > 0 && bd / rg >= bodyPct / 100) out.push({ i, label: c[i] > o[i] ? "Marubozu ▲" : "Marubozu ▼", dir: c[i] > o[i] ? 1 : -1 });
    const pb = Math.abs(c[i - 1] - o[i - 1]), pTop = Math.max(o[i - 1], c[i - 1]), pBot = Math.min(o[i - 1], c[i - 1]);
    if (pb > 0 && bd < pb && Math.max(o[i], c[i]) <= pTop && Math.min(o[i], c[i]) >= pBot && (c[i - 1] > o[i - 1]) !== (c[i] > o[i])) out.push({ i, label: "Harami", dir: c[i - 1] > o[i - 1] ? -1 : 1 });
    if (Math.abs(h[i] - h[i - 1]) / h[i - 1] <= 0.001 && c[i - 1] > o[i - 1] && c[i] < o[i]) out.push({ i, label: "Tweezer top", dir: -1 });
    if (Math.abs(l[i] - l[i - 1]) / l[i - 1] <= 0.001 && c[i - 1] < o[i - 1] && c[i] > o[i]) out.push({ i, label: "Tweezer bottom", dir: 1 });
    const gp = ((o[i] - c[i - 1]) / c[i - 1]) * 100;
    if (gp >= gapPct ) out.push({ i, label: "Gap up", dir: 1 });
    else if (gp <= -gapPct ) out.push({ i, label: "Gap down", dir: -1 });
  }
  return out;
}
