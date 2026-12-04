// More studies from the owner's second indicator list (moving averages, momentum, volume, volatility,
// market structure). Same conventions as studies.js: candle arrays in, arrays aligned to them out,
// null where a value is not defined yet. Tests: tests/studiesMore.test.mjs and studyOverlays.test.mjs.
import { sma, emaStrict, rsi } from "./indicators.js";
import { wilder, awesomeOscillator, trueRange } from "./studies.js";

const num = (v) => typeof v === "number" && Number.isFinite(v);
const nulls = (n) => new Array(n).fill(null);
const N = (n, min = 1) => Math.max(min, Math.round(Number.isFinite(+n) ? +n : min));
const E = (x, n) => emaStrict(x, N(n));

/** Zero-lag EMA (Ehlers / Way): EMA of x + (x - x[lag]), lag = (n-1)/2. */
export function zlema(x, n = 21) {
  n = N(n); const lag = Math.round((n - 1) / 2);
  return E(x.map((v, i) => (num(v) && num(x[i - lag]) ? v + (v - x[i - lag]) : i < lag ? null : null)), n);
}

/** Smoothed MA (SMMA / Wilder RMA). */
export const smma = (x, n = 14) => wilder(x, N(n));

/** McGinley Dynamic: md = md[-1] + (x - md[-1]) / (k n (x / md[-1])^4). */
export function mcginley(x, n = 14, k = 0.6) {
  n = N(n); const out = nulls(x.length); let prev = null;
  for (let i = 0; i < x.length; i++) {
    const v = x[i]; if (!num(v)) continue;
    prev = prev == null || prev <= 0 ? v : prev + (v - prev) / (Math.max(0.01, k) * n * Math.pow(v / prev, 4));
    out[i] = prev;
  }
  return out;
}

/** Arnaud Legoux MA: Gaussian-weighted window, offset 0..1 moves the weight to the recent end, sigma sets its width. */
export function alma(x, n = 9, offset = 0.85, sigma = 6) {
  n = N(n); const m = offset * (n - 1), s = n / Math.max(0.1, sigma);
  const w = Array.from({ length: n }, (_, i) => Math.exp(-((i - m) ** 2) / (2 * s * s))), sw = w.reduce((a, b) => a + b, 0);
  const out = nulls(x.length);
  for (let i = n - 1; i < x.length; i++) { let a = 0, ok = true; for (let j = 0; j < n; j++) { const v = x[i - n + 1 + j]; if (!num(v)) { ok = false; break; } a += v * w[j]; } if (ok) out[i] = a / sw; }
  return out;
}

/** Volume-weighted MA. */
export function vwma(x, v, n = 20) {
  n = N(n); const out = nulls(x.length);
  for (let i = n - 1; i < x.length; i++) { let a = 0, b = 0; for (let j = i - n + 1; j <= i; j++) { a += x[j] * (v[j] || 0); b += v[j] || 0; } if (b > 0) out[i] = a / b; }
  return out;
}

/** Tillson T3: six cascaded EMAs combined with volume factor vf. */
export function t3(x, n = 5, vf = 0.7) {
  const e1 = E(x, n), e2 = E(e1, n), e3 = E(e2, n), e4 = E(e3, n), e5 = E(e4, n), e6 = E(e5, n);
  const c1 = -(vf ** 3), c2 = 3 * vf ** 2 + 3 * vf ** 3, c3 = -6 * vf ** 2 - 3 * vf - 3 * vf ** 3, c4 = 1 + 3 * vf + vf ** 3 + 3 * vf ** 2;
  return e6.map((_, i) => (num(e3[i]) && num(e4[i]) && num(e5[i]) && num(e6[i]) ? c1 * e6[i] + c2 * e5[i] + c3 * e4[i] + c4 * e3[i] : null));
}

/** Accelerator Oscillator (Williams): AO minus its SMA. */
export function accelerator(h, l, fast = 5, slow = 34, n = 5) {
  const ao = awesomeOscillator(h, l, fast, slow), s = sma(ao, N(n));
  return ao.map((v, i) => (num(v) && num(s[i]) ? v - s[i] : null));
}

/** Qstick (Chande): SMA of close - open. */
export function qstick(o, c, n = 8) { return sma(c.map((v, i) => v - o[i]), N(n)); }

/** Connors RSI: mean of RSI(close), RSI(up/down streak) and the percent rank of the 1-bar change. */
export function connorsRsi(c, rsiN = 3, streakN = 2, rankN = 100) {
  rankN = N(rankN, 2);
  const streak = nulls(c.length); let s = 0;
  for (let i = 1; i < c.length; i++) { s = c[i] > c[i - 1] ? (s > 0 ? s + 1 : 1) : c[i] < c[i - 1] ? (s < 0 ? s - 1 : -1) : 0; streak[i] = s; }
  const r1 = rsi(c, N(rsiN)), r2 = rsi(streak.map((v) => v ?? 0), N(streakN));
  const ch = c.map((v, i) => (i ? (v - c[i - 1]) / c[i - 1] : null));
  return c.map((_, i) => {
    if (i < rankN || !num(r1[i]) || !num(r2[i])) return null;
    let below = 0; for (let j = i - rankN; j < i; j++) if (ch[j] < ch[i]) below++;
    return (r1[i] + r2[i] + (100 * below) / rankN) / 3;
  });
}

/** Negative / Positive Volume Index (Dysart): start 1000; NVI moves on lower-volume days, PVI on higher-volume days; signal = EMA. */
export function volumeIndex(c, v, signal = 255) {
  const nvi = nulls(c.length), pvi = nulls(c.length); let a = 1000, b = 1000;
  for (let i = 0; i < c.length; i++) {
    if (i > 0 && c[i - 1] > 0) { const r = c[i] / c[i - 1]; if ((v[i] || 0) < (v[i - 1] || 0)) a *= r; else if ((v[i] || 0) > (v[i - 1] || 0)) b *= r; }
    nvi[i] = a; pvi[i] = b;
  }
  return { nvi, pvi, nviSignal: E(nvi, signal), pviSignal: E(pvi, signal) };
}

/** Chaikin Volatility: % rate of change over rocN of the EMA(n) of high - low. */
export function chaikinVolatility(h, l, n = 10, rocN = 10) {
  n = N(n); rocN = N(rocN); const e = E(h.map((x, i) => x - l[i]), n);
  return e.map((v, i) => (i >= rocN && num(v) && num(e[i - rocN]) && e[i - rocN] !== 0 ? ((v - e[i - rocN]) / e[i - rocN]) * 100 : null));
}

/** Z-score of the close against its n-candle mean and standard deviation. */
export function zScore(c, n = 20) {
  n = N(n, 2); const out = nulls(c.length);
  for (let i = n - 1; i < c.length; i++) {
    let m = 0; for (let j = i - n + 1; j <= i; j++) m += c[j]; m /= n;
    let s = 0; for (let j = i - n + 1; j <= i; j++) s += (c[j] - m) ** 2; s = Math.sqrt(s / n);
    out[i] = s > 0 ? (c[i] - m) / s : 0;
  }
  return out;
}

/** STARC bands (Stoller): SMA(close, n) +/- mult x ATR(atrN). */
export function starc(h, l, c, n = 6, atrN = 15, mult = 2) {
  const mid = sma(c, N(n)), a = wilder(trueRange(h, l, c), N(atrN));
  return { mid, upper: mid.map((v, i) => (num(v) && num(a[i]) ? v + mult * a[i] : null)), lower: mid.map((v, i) => (num(v) && num(a[i]) ? v - mult * a[i] : null)) };
}

/** Standard error bands (Jon Andersen): linear-regression value +/- k x standard error of the fit over n. */
export function stdErrorBands(c, n = 21, k = 2) {
  n = N(n, 3); const mid = nulls(c.length), upper = nulls(c.length), lower = nulls(c.length);
  const sx = (n * (n - 1)) / 2, sxx = ((n - 1) * n * (2 * n - 1)) / 6;
  for (let i = n - 1; i < c.length; i++) {
    let sy = 0, sxy = 0; for (let j = 0; j < n; j++) { const y = c[i - n + 1 + j]; sy += y; sxy += j * y; }
    const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx), icpt = (sy - slope * sx) / n;
    let se = 0; for (let j = 0; j < n; j++) { const y = c[i - n + 1 + j]; se += (y - (icpt + slope * j)) ** 2; }
    se = Math.sqrt(se / (n - 2)); const fit = icpt + slope * (n - 1);
    mid[i] = fit; upper[i] = fit + k * se; lower[i] = fit - k * se;
  }
  return { mid, upper, lower };
}

/** Average daily range in percent: 100 x (SMA(high / low) - 1). */
export function averageRangePct(h, l, n = 20) { return sma(h.map((x, i) => (l[i] > 0 ? x / l[i] : null)), N(n)).map((v) => (num(v) ? (v - 1) * 100 : null)); }

/** Volatility ratio (Schwager): today's true range over the ATR of the previous n candles. */
export function volatilityRatio(h, l, c, n = 14) {
  const tr = trueRange(h, l, c), a = wilder(tr, N(n));
  return tr.map((v, i) => (i > 0 && num(a[i - 1]) && a[i - 1] > 0 ? v / a[i - 1] : null));
}

/** Up / down volume ratio over n: volume on up closes / volume on down closes. */
export function upDownVolume(c, v, n = 20) {
  n = N(n); const out = nulls(c.length);
  for (let i = n; i < c.length; i++) { let u = 0, d = 0; for (let j = i - n + 1; j <= i; j++) { if (c[j] > c[j - 1]) u += v[j] || 0; else if (c[j] < c[j - 1]) d += v[j] || 0; } out[i] = d > 0 ? u / d : null; }
  return out;
}

/** Volume Zone Oscillator (Walid Khalil): 100 x EMA(signed volume) / EMA(volume). */
export function volumeZoneOscillator(c, v, n = 14) {
  const sv = c.map((x, i) => (i ? (x > c[i - 1] ? 1 : x < c[i - 1] ? -1 : 0) * (v[i] || 0) : 0));
  const a = E(sv, n), b = E(v.map((x) => x || 0), n);
  return a.map((x, i) => (num(x) && num(b[i]) && b[i] > 0 ? (100 * x) / b[i] : null));
}

/** Schaff Trend Cycle: MACD put through a twice-smoothed stochastic over `cycle` candles, 0..100. */
export function schaffTrendCycle(c, fast = 23, slow = 50, cycle = 10) {
  const m = E(c, fast).map((v, i) => { const s = E(c, slow)[i]; return num(v) && num(s) ? v - s : null; });
  cycle = N(cycle, 2);
  const stoch = (x) => x.map((v, i) => { if (i < cycle - 1 || !num(v)) return null; const w = x.slice(i - cycle + 1, i + 1); if (!w.every(num)) return null; const lo = Math.min(...w), hi = Math.max(...w); return hi > lo ? ((v - lo) / (hi - lo)) * 100 : null; });
  const smooth = (x) => { const out = nulls(x.length); let p = null; for (let i = 0; i < x.length; i++) { if (!num(x[i])) continue; p = p == null ? x[i] : p + 0.5 * (x[i] - p); out[i] = p; } return out; };
  return smooth(stoch(smooth(stoch(m))));
}

/** Stochastic Momentum Index (Blau): double-smoothed distance of the close from the middle of the n-candle range. */
export function stochasticMomentum(h, l, c, n = 10, s1 = 3, s2 = 3) {
  n = N(n, 2);
  const d = nulls(c.length), r = nulls(c.length);
  for (let i = n - 1; i < c.length; i++) { const hh = Math.max(...h.slice(i - n + 1, i + 1)), ll = Math.min(...l.slice(i - n + 1, i + 1)); d[i] = c[i] - (hh + ll) / 2; r[i] = hh - ll; }
  const a = E(E(d, s1), s2), b = E(E(r, s1), s2);
  return a.map((v, i) => (num(v) && num(b[i]) && b[i] > 0 ? (200 * v) / b[i] : null));
}

/** Market structure: confirmed swing highs / lows (n candles each side), their HH / HL / LH / LL label and
 *  break-of-structure (close beyond the last swing) / change-of-character (the break against the prevailing trend). */
export function marketStructure(h, l, c, n = 3) {
  n = N(n);
  const swings = [], events = []; let lastH = null, lastL = null, prevH = null, prevL = null, trend = 0;
  for (let i = n; i < c.length; i++) {
    const k = i - n; // candle k is confirmed once n candles after it have printed
    if (k >= n) {
      let isH = true, isL = true;
      for (let j = k - n; j <= k + n; j++) { if (j === k) continue; if (h[j] >= h[k]) isH = false; if (l[j] <= l[k]) isL = false; }
      if (isH) { swings.push({ i: k, type: "high", label: prevH == null ? "H" : h[k] > prevH ? "HH" : "LH", v: h[k] }); prevH = h[k]; lastH = { i: k, v: h[k] }; }
      if (isL) { swings.push({ i: k, type: "low", label: prevL == null ? "L" : l[k] > prevL ? "HL" : "LL", v: l[k] }); prevL = l[k]; lastL = { i: k, v: l[k] }; }
    }
    if (lastH && c[i] > lastH.v && lastH.i < i) { events.push({ i, kind: trend < 0 ? "CHOCH" : "BOS", dir: 1, level: lastH.v }); trend = 1; lastH = null; }
    else if (lastL && c[i] < lastL.v && lastL.i < i) { events.push({ i, kind: trend > 0 ? "CHOCH" : "BOS", dir: -1, level: lastL.v }); trend = -1; lastL = null; }
  }
  return { swings, events };
}

/** Fair value gaps: a three-candle gap where candle 3's low is above candle 1's high (bullish) or its high below candle 1's low (bearish), at least minPct of price. */
export function fairValueGaps(h, l, c, minPct = 0.2) {
  const out = [];
  for (let i = 2; i < c.length; i++) {
    if (l[i] > h[i - 2] && ((l[i] - h[i - 2]) / c[i]) * 100 >= minPct) out.push({ i, dir: 1, lo: h[i - 2], hi: l[i] });
    else if (h[i] < l[i - 2] && ((l[i - 2] - h[i]) / c[i]) * 100 >= minPct) out.push({ i, dir: -1, lo: h[i], hi: l[i - 2] });
  }
  return out;
}
