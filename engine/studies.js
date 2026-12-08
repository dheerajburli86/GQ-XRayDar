// Standard technical studies (owner's additional feature list, item 1). Every function takes
// candle arrays of ONE timeframe (the caller aggregates first: weekly studies are computed on
// weekly candles, never on resampled daily values) and returns arrays aligned to them, null
// where the study is not yet defined. Conventions follow the original authors (Wilder for
// ATR / ADX / Parabolic SAR, Lane for Stochastics, Hosoda for Ichimoku, Chaikin for CMF / A-D).
// Tests: tests/studies.test.mjs.
import { sma, ema, emaStrict, rsi } from "./indicators.js";

const num = (v) => typeof v === "number" && Number.isFinite(v);
const nulls = (n) => new Array(n).fill(null);

/** True range. */
export function trueRange(h, l, c) {
  return c.map((_, i) => (i === 0 ? h[i] - l[i] : Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1]))));
}

/** Wilder smoothing (RMA): first value = mean of the first n, then (prev*(n-1)+x)/n. */
export function wilder(xs, n) {
  const out = nulls(xs.length);
  let s = 0, k = 0, prev = null;
  for (let i = 0; i < xs.length; i++) {
    const v = xs[i];
    if (!num(v)) continue;
    if (prev == null) { s += v; k++; if (k === n) { prev = s / n; out[i] = prev; } }
    else { prev = (prev * (n - 1) + v) / n; out[i] = prev; }
  }
  return out;
}

/** Average True Range (Wilder). */
export const atrW = (h, l, c, n = 14) => wilder(trueRange(h, l, c), n);

/** Highest high / lowest low over n bars ending at i (null until n bars). */
function hhll(h, l, n) {
  const hh = nulls(h.length), ll = nulls(h.length);
  for (let i = n - 1; i < h.length; i++) {
    let a = -Infinity, b = Infinity;
    for (let j = i - n + 1; j <= i; j++) { if (h[j] > a) a = h[j]; if (l[j] < b) b = l[j]; }
    hh[i] = a; ll[i] = b;
  }
  return { hh, ll };
}

/** Stochastic oscillator. Fast %K raw over k bars; fast %D = SMA(%K, d). Slow %K = fast %D, slow %D = SMA(slow %K, d). */
export function stochastic(h, l, c, k = 14, d = 3, smooth = 3) {
  const { hh, ll } = hhll(h, l, k);
  const fastK = c.map((x, i) => (hh[i] == null ? null : hh[i] === ll[i] ? 50 : ((x - ll[i]) / (hh[i] - ll[i])) * 100));
  const fastD = sma(fastK, d);
  const slowK = sma(fastK, smooth);
  const slowD = sma(slowK, d);
  return { fastK, fastD, slowK, slowD };
}

/** ADX with +DI / -DI (Wilder, n = 14). */
export function adx(h, l, c, n = 14) {
  const len = c.length;
  const pdm = nulls(len), mdm = nulls(len);
  for (let i = 1; i < len; i++) {
    const up = h[i] - h[i - 1], dn = l[i - 1] - l[i];
    pdm[i] = up > dn && up > 0 ? up : 0;
    mdm[i] = dn > up && dn > 0 ? dn : 0;
  }
  const tr = trueRange(h, l, c); tr[0] = null;
  const atrS = wilder(tr, n), p = wilder(pdm, n), m = wilder(mdm, n);
  const plusDI = nulls(len), minusDI = nulls(len), dx = nulls(len);
  for (let i = 0; i < len; i++) {
    if (!num(atrS[i]) || atrS[i] === 0 || !num(p[i]) || !num(m[i])) continue;
    plusDI[i] = (p[i] / atrS[i]) * 100; minusDI[i] = (m[i] / atrS[i]) * 100;
    const s = plusDI[i] + minusDI[i];
    dx[i] = s === 0 ? 0 : (Math.abs(plusDI[i] - minusDI[i]) / s) * 100;
  }
  return { adx: wilder(dx, n), plusDI, minusDI };
}

/** Parabolic SAR (Wilder): step 0.02, max 0.2. Returns sar[] and dir[] (+1 long, -1 short). */
export function parabolicSar(h, l, step = 0.02, max = 0.2) {
  const len = h.length, sar = nulls(len), dir = nulls(len);
  if (len < 2) return { sar, dir };
  let long = h[1] + l[1] >= h[0] + l[0];
  let af = step, ep = long ? Math.max(h[0], h[1]) : Math.min(l[0], l[1]);
  let s = long ? Math.min(l[0], l[1]) : Math.max(h[0], h[1]);
  sar[1] = s; dir[1] = long ? 1 : -1;
  for (let i = 2; i < len; i++) {
    s = s + af * (ep - s);
    if (long) {
      s = Math.min(s, l[i - 1], l[i - 2]);
      if (l[i] < s) { long = false; s = ep; ep = l[i]; af = step; }
      else if (h[i] > ep) { ep = h[i]; af = Math.min(max, af + step); }
    } else {
      s = Math.max(s, h[i - 1], h[i - 2]);
      if (h[i] > s) { long = true; s = ep; ep = h[i]; af = step; }
      else if (l[i] < ep) { ep = l[i]; af = Math.min(max, af + step); }
    }
    sar[i] = s; dir[i] = long ? 1 : -1;
  }
  return { sar, dir };
}

/** Supertrend (ATR period n, multiplier m): line[] and dir[] (+1 up, -1 down). */
export function supertrend(h, l, c, n = 10, m = 3) {
  const a = atrW(h, l, c, n), len = c.length;
  const line = nulls(len), dir = nulls(len);
  let ub = null, lb = null, d = 1;
  for (let i = 0; i < len; i++) {
    if (!num(a[i])) continue;
    const mid = (h[i] + l[i]) / 2, bu = mid + m * a[i], bl = mid - m * a[i];
    const prevC = c[i - 1];
    ub = ub == null || bu < ub || prevC > ub ? bu : ub;
    lb = lb == null || bl > lb || prevC < lb ? bl : lb;
    if (line[i - 1] == null) d = c[i] >= mid ? 1 : -1;
    else if (d === 1 && c[i] < lb) d = -1;
    else if (d === -1 && c[i] > ub) d = 1;
    line[i] = d === 1 ? lb : ub; dir[i] = d;
  }
  return { line, dir };
}

/**
 * Ichimoku Kinko Hyo. Tenkan (9), Kijun (26), Senkou A = (Tenkan+Kijun)/2 and Senkou B (52)
 * plotted `shift` (26) bars ahead, Chikou = close plotted 26 bars back. Arrays here are aligned
 * to the bar they are DRAWN at: spanA/spanB carry `shift` extra future slots (futureBars).
 */
export function ichimoku(h, l, c, { tenkan = 9, kijun = 26, spanB = 52, shift = 26 } = {}) {
  const mid = (n) => { const { hh, ll } = hhll(h, l, n); return hh.map((x, i) => (x == null ? null : (x + ll[i]) / 2)); };
  const t = mid(tenkan), k = mid(kijun), b = mid(spanB);
  const len = c.length;
  const a = nulls(len + shift), bb = nulls(len + shift);
  for (let i = 0; i < len; i++) {
    if (num(t[i]) && num(k[i])) a[i + shift] = (t[i] + k[i]) / 2;
    if (num(b[i])) bb[i + shift] = b[i];
  }
  const chikou = nulls(len);
  for (let i = shift; i < len; i++) chikou[i - shift] = c[i];
  return { tenkan: t, kijun: k, spanA: a, spanB: bb, chikou, shift };
}

/** Pivot points from the PREVIOUS bar (daily pivots from yesterday, weekly from last week, ...). */
export function pivots(h, l, c, o, kind = "standard") {
  const out = [];
  for (let i = 0; i < c.length; i++) {
    if (i === 0) { out.push(null); continue; }
    const H = h[i - 1], L = l[i - 1], C = c[i - 1], O = o ? o[i] : c[i - 1], R = H - L;
    let p;
    switch (kind) {
      case "fibonacci": { const P = (H + L + C) / 3; p = { P, R1: P + 0.382 * R, R2: P + 0.618 * R, R3: P + R, S1: P - 0.382 * R, S2: P - 0.618 * R, S3: P - R }; break; }
      case "camarilla": p = { P: (H + L + C) / 3, ...(L > 0 ? { R5: (H / L) * C, S5: C - ((H / L) * C - C) } : {}), R1: C + (R * 1.1) / 12, R2: C + (R * 1.1) / 6, R3: C + (R * 1.1) / 4, R4: C + (R * 1.1) / 2, S1: C - (R * 1.1) / 12, S2: C - (R * 1.1) / 6, S3: C - (R * 1.1) / 4, S4: C - (R * 1.1) / 2 }; break;
      case "woodie": { const P = (H + L + 2 * O) / 4; const R3 = H + 2 * (P - L), S3 = L - 2 * (H - P); p = { P, R1: 2 * P - L, R2: P + R, R3, R4: R3 + R, S1: 2 * P - H, S2: P - R, S3, S4: S3 - R }; break; }
      case "demark": {
        const X = C < (o ? o[i - 1] : C) ? H + 2 * L + C : C > (o ? o[i - 1] : C) ? 2 * H + L + C : H + L + 2 * C;
        p = { P: X / 4, R1: X / 2 - L, S1: X / 2 - H }; break;
      }
      default: { const P = (H + L + C) / 3; p = { P, R1: 2 * P - L, R2: P + R, R3: H + 2 * (P - L), S1: 2 * P - H, S2: P - R, S3: L - 2 * (H - P) }; }
    }
    out.push(p);
  }
  return out;
}

/** On-Balance Volume. */
export function obv(c, v) {
  const out = nulls(c.length);
  let s = 0;
  for (let i = 0; i < c.length; i++) { if (i > 0) s += c[i] > c[i - 1] ? v[i] || 0 : c[i] < c[i - 1] ? -(v[i] || 0) : 0; out[i] = s; }
  return out;
}

const mfm = (h, l, c, i) => (h[i] === l[i] ? 0 : ((c[i] - l[i]) - (h[i] - c[i])) / (h[i] - l[i]));
/** Accumulation / Distribution line (Chaikin). */
export function adLine(h, l, c, v) {
  const out = nulls(c.length);
  let s = 0;
  for (let i = 0; i < c.length; i++) { s += mfm(h, l, c, i) * (v[i] || 0); out[i] = s; }
  return out;
}
/** Chaikin Money Flow over n bars. */
export function cmf(h, l, c, v, n = 20) {
  const out = nulls(c.length);
  for (let i = n - 1; i < c.length; i++) {
    let a = 0, b = 0;
    for (let j = i - n + 1; j <= i; j++) { a += mfm(h, l, c, j) * (v[j] || 0); b += v[j] || 0; }
    out[i] = b > 0 ? a / b : null;
  }
  return out;
}
/** Volume oscillator: (EMA fast - EMA slow) / EMA slow x 100 of volume. */
export function volumeOscillator(v, fast = 5, slow = 10) {
  const f = ema(v.map((x) => x || 0), fast), s = ema(v.map((x) => x || 0), slow);
  return f.map((x, i) => (num(x) && num(s[i]) && s[i] > 0 ? ((x - s[i]) / s[i]) * 100 : null));
}

/**
 * VWAP. With an anchor index: cumulative typical-price x volume from the anchor bar (anchored
 * VWAP) with optional standard-deviation bands. Without one on daily candles the "session" is
 * each calendar month (end-of-day data has no intraday sessions), and so on for other periods.
 */
/** Monday of the date's week, as a session key (dates are ISO strings; UTC arithmetic only). */
function weekKey(t) {
  const d = new Date(`${t.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

export function vwap(time, h, l, c, v, { anchor = null, bands = [1, 2], session = "M" } = {}) {
  const len = c.length, out = nulls(len), up = bands.map(() => nulls(len)), dn = bands.map(() => nulls(len));
  let pv = 0, vv = 0, pv2 = 0, key = null;
  for (let i = 0; i < len; i++) {
    if (anchor != null && i < anchor) continue;
    if (anchor == null) {
      const t = time[i];
      const k = session === "Y" ? t.slice(0, 4) : session === "Q" ? `${t.slice(0, 4)}Q${Math.floor((+t.slice(5, 7) - 1) / 3)}` : session === "W" ? weekKey(t) : session === "D" ? t : t.slice(0, 7);
      if (k !== key) { key = k; pv = 0; vv = 0; pv2 = 0; }
    }
    const tp = (h[i] + l[i] + c[i]) / 3, vol = v[i] || 0;
    pv += tp * vol; vv += vol; pv2 += tp * tp * vol;
    if (vv <= 0) continue;
    const m = pv / vv, sd = Math.sqrt(Math.max(0, pv2 / vv - m * m));
    out[i] = m;
    bands.forEach((k, j) => { up[j][i] = m + k * sd; dn[j][i] = m - k * sd; });
  }
  return { vwap: out, upper: up, lower: dn, bands };
}

/** Rate of change: % change of the close over n bars (null until n bars exist or when the base is 0). */
export function roc(c, n = 12) {
  n = Math.max(1, Math.round(+n) || 12);
  return c.map((v, i) => { const p = c[i - n]; return num(v) && num(p) && p !== 0 ? (v / p - 1) * 100 : null; });
}

/**
 * KST, Know Sure Thing (Martin Pring): a weighted sum of four smoothed rates of change,
 *   KST = w1 SMA(ROC(r1), s1) + w2 SMA(ROC(r2), s2) + w3 SMA(ROC(r3), s3) + w4 SMA(ROC(r4), s4)
 * and a signal line = SMA(KST, sig). Pring's daily settings are ROC 10/15/20/30, SMA 10/10/10/15,
 * weights 1/2/3/4, signal 9; every one of them is a parameter. Null until all four legs exist.
 */
export const KST_PARAMS = { roc1: 10, roc2: 15, roc3: 20, roc4: 30, sma1: 10, sma2: 10, sma3: 10, sma4: 15, w1: 1, w2: 2, w3: 3, w4: 4, signal: 9 };
export function kst(c, p = {}) {
  const P = { ...KST_PARAMS };
  for (const [k, v] of Object.entries(p || {})) if (v !== "" && v != null && Number.isFinite(+v)) P[k] = +v;
  const per = (x) => Math.max(1, Math.round(x));
  const legs = [1, 2, 3, 4].map((j) => sma(roc(c, per(P[`roc${j}`])), per(P[`sma${j}`])));
  const line = c.map((_, i) => (legs.every((l) => num(l[i])) ? legs.reduce((a, l, j) => a + P[`w${j + 1}`] * l[i], 0) : null));
  return { kst: line, signal: sma(line, per(P.signal)), params: P };
}

// ── More studies (Shankar Sir, 23 Nov: "all major indicators ... everything changeable"). Every parameter is
// an argument; the values written here are only the authors' published settings a new chart starts from.

/** Weighted moving average (linear weights 1..n, newest heaviest); null until n values. */
export function wma(x, n) {
  n = Math.max(1, Math.round(n));
  const out = nulls(x.length), d = (n * (n + 1)) / 2;
  for (let i = n - 1; i < x.length; i++) {
    let s = 0, ok = true;
    for (let j = 0; j < n; j++) { const v = x[i - n + 1 + j]; if (!num(v)) { ok = false; break; } s += v * (j + 1); }
    if (ok) out[i] = s / d;
  }
  return out;
}
const emaS = (x, n) => emaStrict(x, Math.max(1, Math.round(n)));
/** Hull moving average: WMA(2 WMA(n/2) - WMA(n), sqrt n). */
export function hma(x, n) {
  n = Math.max(2, Math.round(n));
  const a = wma(x, Math.round(n / 2)), b = wma(x, n);
  return wma(a.map((v, i) => (num(v) && num(b[i]) ? 2 * v - b[i] : null)), Math.round(Math.sqrt(n)));
}
/** Double EMA (Mulloy): 2 E1 - E2. */
export function dema(x, n) { const e1 = emaS(x, n), e2 = emaS(e1, n); return e1.map((v, i) => (num(v) && num(e2[i]) ? 2 * v - e2[i] : null)); }
/** Triple EMA (Mulloy): 3 E1 - 3 E2 + E3. */
export function tema(x, n) { const e1 = emaS(x, n), e2 = emaS(e1, n), e3 = emaS(e2, n); return e1.map((v, i) => (num(v) && num(e2[i]) && num(e3[i]) ? 3 * v - 3 * e2[i] + e3[i] : null)); }
/** Any moving average by name: SMA, EMA, WMA, HMA, DEMA, TEMA, ZLEMA, SMMA, MCGINLEY. */
export function movingAverage(kind, x, n) {
  n = Math.max(1, Math.round(n));
  switch (String(kind).toUpperCase()) {
    case "SMA": return sma(x, n);
    case "WMA": return wma(x, n);
    case "HMA": return hma(x, n);
    case "DEMA": return dema(x, n);
    case "TEMA": return tema(x, n);
    case "ZLEMA": { const lag = Math.round((n - 1) / 2); return emaS(x.map((v, i) => (num(v) && num(x[i - lag]) ? v + (v - x[i - lag]) : null)), n); }
    case "SMMA": return wilder(x, n);
    case "MCGINLEY": { const out = nulls(x.length); let p = null; for (let i = 0; i < x.length; i++) { const v = x[i]; if (!num(v)) continue; p = p == null || p <= 0 ? v : p + (v - p) / (0.6 * n * Math.pow(v / p, 4)); out[i] = p; } return out; }
    default: return emaS(x, n);
  }
}
export const MA_KINDS = ["EMA", "SMA", "WMA", "HMA", "DEMA", "TEMA", "ZLEMA", "SMMA", "MCGINLEY"];

/** Rolling population standard deviation over n (null until n values). */
function rstd(x, n) {
  const out = nulls(x.length);
  for (let i = n - 1; i < x.length; i++) {
    let s = 0, q = 0, ok = true;
    for (let j = i - n + 1; j <= i; j++) { if (!num(x[j])) { ok = false; break; } s += x[j]; q += x[j] * x[j]; }
    if (ok) out[i] = Math.sqrt(Math.max(0, q / n - (s / n) ** 2));
  }
  return out;
}
const rsum = (x, n) => { const out = nulls(x.length); for (let i = n - 1; i < x.length; i++) { let s = 0, ok = true; for (let j = i - n + 1; j <= i; j++) { if (!num(x[j])) { ok = false; break; } s += x[j]; } if (ok) out[i] = s; } return out; };

/** Bollinger Bands: SMA(n) +/- k standard deviations (population), %B and bandwidth %. */
export function bollinger(c, n = 20, k = 2) {
  n = Math.max(2, Math.round(n));
  const mid = sma(c, n), sd = rstd(c, n);
  const upper = mid.map((m, i) => (num(m) && num(sd[i]) ? m + k * sd[i] : null)), lower = mid.map((m, i) => (num(m) && num(sd[i]) ? m - k * sd[i] : null));
  return { mid, upper, lower,
    pctB: c.map((v, i) => (num(upper[i]) && upper[i] !== lower[i] ? (v - lower[i]) / (upper[i] - lower[i]) : null)),
    width: mid.map((m, i) => (num(m) && m !== 0 && num(upper[i]) ? ((upper[i] - lower[i]) / m) * 100 : null)) };
}

/** Commodity Channel Index (Lambert): (TP - SMA(TP)) / (c x mean deviation), c = 0.015. */
export function cci(h, l, c, n = 20, constant = 0.015) {
  n = Math.max(2, Math.round(n));
  const tp = c.map((v, i) => (h[i] + l[i] + v) / 3), m = sma(tp, n), out = nulls(c.length);
  for (let i = n - 1; i < c.length; i++) {
    if (!num(m[i])) continue;
    let md = 0; for (let j = i - n + 1; j <= i; j++) md += Math.abs(tp[j] - m[i]);
    md /= n;
    out[i] = md > 0 ? (tp[i] - m[i]) / (constant * md) : 0;
  }
  return out;
}

/** Williams %R: (highest high - close) / (highest high - lowest low) x -100. */
export function williamsR(h, l, c, n = 14) {
  n = Math.max(1, Math.round(n));
  const { hh, ll } = hhll(h, l, n);
  return c.map((v, i) => (num(hh[i]) && hh[i] !== ll[i] ? ((hh[i] - v) / (hh[i] - ll[i])) * -100 : null));
}

/** Money Flow Index (volume-weighted RSI on the typical price). */
export function mfi(h, l, c, v, n = 14) {
  n = Math.max(1, Math.round(n));
  const tp = c.map((x, i) => (h[i] + l[i] + x) / 3), out = nulls(c.length);
  for (let i = n; i < c.length; i++) {
    let p = 0, q = 0;
    for (let j = i - n + 1; j <= i; j++) { const f = tp[j] * (v[j] || 0); if (tp[j] > tp[j - 1]) p += f; else if (tp[j] < tp[j - 1]) q += f; }
    out[i] = q === 0 ? (p === 0 ? 50 : 100) : 100 - 100 / (1 + p / q);
  }
  return out;
}

/** Keltner Channels: EMA(n) +/- m x ATR(atrN) (Wilder ATR). */
export function keltner(h, l, c, n = 20, atrN = 10, m = 2) {
  const mid = emaS(c, n), a = atrW(h, l, c, Math.max(1, Math.round(atrN)));
  return { mid, upper: mid.map((x, i) => (num(x) && num(a[i]) ? x + m * a[i] : null)), lower: mid.map((x, i) => (num(x) && num(a[i]) ? x - m * a[i] : null)) };
}

/** Donchian Channels: highest high / lowest low over n and their midpoint. */
export function donchian(h, l, n = 20) {
  const { hh, ll } = hhll(h, l, Math.max(1, Math.round(n)));
  return { upper: hh, lower: ll, mid: hh.map((x, i) => (num(x) ? (x + ll[i]) / 2 : null)) };
}

/** Aroon (Chande): % of n since the n-bar high / low (window n + 1 bars), and up - down. */
export function aroon(h, l, n = 25) {
  n = Math.max(1, Math.round(n));
  const up = nulls(h.length), down = nulls(h.length);
  for (let i = n; i < h.length; i++) {
    let hi = i - n, lo = i - n;
    for (let j = i - n; j <= i; j++) { if (h[j] >= h[hi]) hi = j; if (l[j] <= l[lo]) lo = j; }
    up[i] = (100 * (n - (i - hi))) / n; down[i] = (100 * (n - (i - lo))) / n;
  }
  return { up, down, osc: up.map((x, i) => (num(x) ? x - down[i] : null)) };
}

/** TRIX (Hutson): 1-bar % change of a triple EMA, and its signal EMA. */
export function trix(c, n = 15, sig = 9) {
  const e3 = emaS(emaS(emaS(c, n), n), n);
  const line = e3.map((v, i) => (i > 0 && num(v) && num(e3[i - 1]) && e3[i - 1] !== 0 ? (v / e3[i - 1] - 1) * 100 : null));
  return { trix: line, signal: emaS(line, sig) };
}

/** Chande Momentum Oscillator: (sum of up moves - sum of down moves) / their total x 100 over n. */
export function cmo(c, n = 9) {
  n = Math.max(1, Math.round(n));
  const out = nulls(c.length);
  for (let i = n; i < c.length; i++) {
    let u = 0, d = 0;
    for (let j = i - n + 1; j <= i; j++) { const x = c[j] - c[j - 1]; if (x > 0) u += x; else d -= x; }
    out[i] = u + d > 0 ? ((u - d) / (u + d)) * 100 : 0;
  }
  return out;
}

/** Ultimate Oscillator (Williams): weighted average of buying pressure / true range over three windows. */
export function ultimateOscillator(h, l, c, s = 7, m = 14, lg = 28, ws = 4, wm = 2, wl = 1) {
  const bp = c.map((v, i) => (i ? v - Math.min(l[i], c[i - 1]) : null)), tr = c.map((v, i) => (i ? Math.max(h[i], c[i - 1]) - Math.min(l[i], c[i - 1]) : null));
  const avg = (n) => { n = Math.max(1, Math.round(n)); const a = rsum(bp, n), b = rsum(tr, n); return a.map((x, i) => (num(x) && b[i] > 0 ? x / b[i] : null)); };
  const A = avg(s), B = avg(m), C = avg(lg), W = ws + wm + wl;
  return c.map((_, i) => (num(A[i]) && num(B[i]) && num(C[i]) && W ? (100 * (ws * A[i] + wm * B[i] + wl * C[i])) / W : null));
}

/** Elder Ray: bull power = high - EMA(n), bear power = low - EMA(n). */
export function elderRay(h, l, c, n = 13) {
  const e = emaS(c, n);
  return { bull: h.map((x, i) => (num(e[i]) ? x - e[i] : null)), bear: l.map((x, i) => (num(e[i]) ? x - e[i] : null)) };
}

/** Force Index (Elder): EMA(n) of (close - previous close) x volume. */
export function forceIndex(c, v, n = 13) {
  return emaS(c.map((x, i) => (i ? (x - c[i - 1]) * (v[i] || 0) : null)), n);
}

/** Ease of Movement (Arms): SMA(n) of midpoint move / (volume / scale / range). */
export function easeOfMovement(h, l, v, n = 14, scale = 1e8) {
  const raw = h.map((x, i) => {
    if (!i || x === l[i] || !(v[i] > 0)) return null;
    const dm = (x + l[i]) / 2 - (h[i - 1] + l[i - 1]) / 2;
    return dm / ((v[i] / scale) / (x - l[i]));
  });
  return sma(raw, Math.max(1, Math.round(n)));
}

/** Chaikin Oscillator: EMA(fast) - EMA(slow) of the A/D line. */
export function chaikinOscillator(h, l, c, v, fast = 3, slow = 10) {
  const ad = adLine(h, l, c, v), f = emaS(ad, fast), s = emaS(ad, slow);
  return f.map((x, i) => (num(x) && num(s[i]) ? x - s[i] : null));
}

/** Percentage Price Oscillator: (EMA fast - EMA slow) / EMA slow x 100, signal EMA, histogram. */
export function ppo(c, fast = 12, slow = 26, sig = 9) {
  const f = emaS(c, fast), s = emaS(c, slow);
  const line = f.map((x, i) => (num(x) && num(s[i]) && s[i] !== 0 ? ((x - s[i]) / s[i]) * 100 : null));
  const signal = emaS(line, sig);
  return { ppo: line, signal, hist: line.map((x, i) => (num(x) && num(signal[i]) ? x - signal[i] : null)) };
}

/** Detrended Price Oscillator: close (n/2 + 1) bars ago minus the n-bar SMA (not centred, so it ends today). */
export function dpo(c, n = 20, centered = false) {
  n = Math.max(2, Math.round(n));
  const m = sma(c, n), k = Math.floor(n / 2) + 1;
  // TradingView default: close - SMA(n) from k bars ago. Centred: close k bars ago - SMA now (a picture of past cycles).
  return centered
    ? c.map((_, i) => (i - k >= 0 && num(m[i]) ? c[i - k] - m[i] : null))
    : c.map((v, i) => (i - k >= 0 && num(m[i - k]) ? v - m[i - k] : null));
}

/** Vortex (Botes / Siepman): VI+ and VI- over n. */
export function vortex(h, l, c, n = 14) {
  n = Math.max(1, Math.round(n));
  const vp = h.map((x, i) => (i ? Math.abs(x - l[i - 1]) : null)), vm = l.map((x, i) => (i ? Math.abs(x - h[i - 1]) : null));
  const tr = trueRange(h, l, c).map((x, i) => (i ? x : null));
  const P = rsum(vp, n), M = rsum(vm, n), T = rsum(tr, n);
  return { plus: P.map((x, i) => (num(x) && T[i] > 0 ? x / T[i] : null)), minus: M.map((x, i) => (num(x) && T[i] > 0 ? x / T[i] : null)) };
}

/** Mass Index (Dorsey): sum over sumN of EMA(range, n) / EMA(EMA(range, n), n). */
export function massIndex(h, l, n = 9, sumN = 25) {
  const e1 = emaS(h.map((x, i) => x - l[i]), n), e2 = emaS(e1, n);
  return rsum(e1.map((x, i) => (num(x) && num(e2[i]) && e2[i] !== 0 ? x / e2[i] : null)), Math.max(1, Math.round(sumN)));
}

/** Coppock Curve: WMA(w) of ROC(r1) + ROC(r2) (Coppock used monthly candles: 14, 11, 10). */
export function coppock(c, r1 = 14, r2 = 11, w = 10) {
  const a = roc(c, r1), b = roc(c, r2);
  return wma(a.map((x, i) => (num(x) && num(b[i]) ? x + b[i] : null)), w);
}

/** Stochastic RSI (Chande & Kroll): the stochastic of RSI over n, %K smoothed by k, %D = SMA(%K, d). 0-100. */
export function stochRsi(c, rsiN = 14, n = 14, k = 3, d = 3) {
  const r = rsi(c, Math.max(2, Math.round(rsiN)));
  n = Math.max(1, Math.round(n));
  const raw = nulls(c.length);
  for (let i = 0; i < c.length; i++) {
    if (i < n - 1) continue;
    let lo = Infinity, hi = -Infinity, ok = true;
    for (let j = i - n + 1; j <= i; j++) { if (!num(r[j])) { ok = false; break; } lo = Math.min(lo, r[j]); hi = Math.max(hi, r[j]); }
    if (ok) raw[i] = hi > lo ? ((r[i] - lo) / (hi - lo)) * 100 : 50;
  }
  const K = sma(raw, Math.max(1, Math.round(k)));
  return { k: K, d: sma(K, Math.max(1, Math.round(d))) };
}

/** Momentum: close minus the close n candles earlier (in price units). */
export function momentum(c, n = 10) {
  n = Math.max(1, Math.round(n));
  return c.map((v, i) => (i >= n && num(v) && num(c[i - n]) ? v - c[i - n] : null));
}

/** Awesome Oscillator (Williams): SMA(median price, fast) - SMA(median price, slow). */
export function awesomeOscillator(h, l, fast = 5, slow = 34) {
  const m = h.map((x, i) => (num(x) && num(l[i]) ? (x + l[i]) / 2 : null));
  const a = sma(m, Math.max(1, Math.round(fast))), b = sma(m, Math.max(1, Math.round(slow)));
  return a.map((x, i) => (num(x) && num(b[i]) ? x - b[i] : null));
}

/** True Strength Index (Blau): 100 x EMA(EMA(change, long), short) / EMA(EMA(|change|, long), short); signal = EMA(TSI, signal). */
export function tsi(c, long = 25, short = 13, signal = 13) {
  const ch = c.map((v, i) => (i && num(v) && num(c[i - 1]) ? v - c[i - 1] : null));
  const ab = ch.map((x) => (num(x) ? Math.abs(x) : null));
  const L = Math.max(1, Math.round(long)), S = Math.max(1, Math.round(short));
  const n1 = emaStrict(emaStrict(ch, L), S), d1 = emaStrict(emaStrict(ab, L), S);
  const t = n1.map((x, i) => (num(x) && num(d1[i]) && d1[i] !== 0 ? (100 * x) / d1[i] : null));
  return { tsi: t, signal: emaStrict(t, Math.max(1, Math.round(signal))) };
}

/** Historical volatility: annualised standard deviation of log returns over n, in percent. periodsPerYear 252 daily, 52 weekly, 12 monthly. */
export function historicalVolatility(c, n = 20, periodsPerYear = 252) {
  const r = c.map((v, i) => (i && num(v) && num(c[i - 1]) && v > 0 && c[i - 1] > 0 ? Math.log(v / c[i - 1]) : null));
  n = Math.max(2, Math.round(n));
  const out = nulls(c.length);
  for (let i = n; i < c.length; i++) {
    const w = r.slice(i - n + 1, i + 1);
    if (!w.every(num)) continue;
    const m = w.reduce((a, b) => a + b, 0) / n;
    const v = w.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1);
    out[i] = Math.sqrt(v) * Math.sqrt(periodsPerYear) * 100;
  }
  return out;
}

/** Rolling standard deviation of the close over n (population, as Bollinger uses). */
export function stdDev(c, n = 20) { return rstd(c, Math.max(2, Math.round(n))); }

/** Linear regression over the last n closes, for every candle: the fitted value at that candle, the slope per candle and R squared. */
export function linearRegression(c, n = 20) {
  n = Math.max(2, Math.round(n));
  const value = nulls(c.length), slope = nulls(c.length), r2 = nulls(c.length);
  const sx = (n * (n - 1)) / 2, sxx = ((n - 1) * n * (2 * n - 1)) / 6;
  for (let i = n - 1; i < c.length; i++) {
    let sy = 0, sxy = 0, syy = 0, ok = true;
    for (let j = 0; j < n; j++) { const y = c[i - n + 1 + j]; if (!num(y)) { ok = false; break; } sy += y; sxy += j * y; syy += y * y; }
    if (!ok) continue;
    const den = n * sxx - sx * sx;
    const b = (n * sxy - sx * sy) / den, a = (sy - b * sx) / n;
    value[i] = a + b * (n - 1); slope[i] = b;
    const vy = n * syy - sy * sy;
    r2[i] = vy > 0 ? ((n * sxy - sx * sy) ** 2) / (den * vy) : null;
  }
  return { value, slope, r2 };
}

/** Moving-average envelope: an n-candle average (EMA or SMA) with bands pct percent above and below. */
export function envelope(c, n = 20, pct = 2.5, kind = "SMA") {
  const mid = movingAverage(kind, c, Math.max(1, Math.round(n)));
  return { mid, upper: mid.map((m) => (num(m) ? m * (1 + pct / 100) : null)), lower: mid.map((m) => (num(m) ? m * (1 - pct / 100) : null)) };
}

/** Choppiness Index (Dreiss): 100 x log10(sum of TR over n / (highest high - lowest low)) / log10(n). High = choppy, low = trending. */
export function choppiness(h, l, c, n = 14) {
  n = Math.max(2, Math.round(n));
  const tr = c.map((v, i) => (i ? Math.max(h[i], c[i - 1]) - Math.min(l[i], c[i - 1]) : h[i] - l[i]));
  const out = nulls(c.length);
  for (let i = n; i < c.length; i++) {
    let sum = 0, hi = -Infinity, lo = Infinity, ok = true;
    for (let j = i - n + 1; j <= i; j++) { if (!num(tr[j]) || !num(h[j]) || !num(l[j])) { ok = false; break; } sum += tr[j]; hi = Math.max(hi, h[j]); lo = Math.min(lo, l[j]); }
    if (ok && hi > lo) out[i] = (100 * Math.log10(sum / (hi - lo))) / Math.log10(n);
  }
  return out;
}

/** Ulcer Index (Martin): root mean square of the percentage drawdown from the n-candle high. */
export function ulcerIndex(c, n = 14) {
  n = Math.max(2, Math.round(n));
  const dd = nulls(c.length);
  for (let i = n - 1; i < c.length; i++) {
    let hi = -Infinity; for (let j = i - n + 1; j <= i; j++) if (num(c[j])) hi = Math.max(hi, c[j]);
    if (num(c[i]) && hi > 0) dd[i] = ((c[i] - hi) / hi) * 100;
  }
  const out = nulls(c.length);
  for (let i = 2 * n - 2; i < c.length; i++) {
    const w = dd.slice(i - n + 1, i + 1);
    if (w.every(num)) out[i] = Math.sqrt(w.reduce((a, b) => a + b * b, 0) / n);
  }
  return out;
}

/** Kaufman Adaptive Moving Average: efficiency ratio over n scales the smoothing between the fast and slow EMA constants. */
export function kama(c, n = 10, fast = 2, slow = 30) {
  n = Math.max(1, Math.round(n));
  const fs = 2 / (fast + 1), ss = 2 / (slow + 1), out = nulls(c.length);
  let k = null;
  for (let i = n; i < c.length; i++) {
    let vol = 0; for (let j = i - n + 1; j <= i; j++) vol += Math.abs(c[j] - c[j - 1]);
    const er = vol > 0 ? Math.abs(c[i] - c[i - n]) / vol : 0, sc = (er * (fs - ss) + ss) ** 2;
    k = k == null ? c[i - 1] + sc * (c[i] - c[i - 1]) : k + sc * (c[i] - k);
    out[i] = k;
  }
  return out;
}

/** Ehlers Fisher Transform over n bars of the median price (TradingView's formula); trigger = previous value. */
export function fisherTransform(h, l, n = 9) {
  n = Math.max(2, Math.round(n));
  const m = h.map((x, i) => (x + l[i]) / 2), fish = nulls(m.length), trig = nulls(m.length);
  let val = 0, f = 0;
  for (let i = n - 1; i < m.length; i++) {
    let hi = -Infinity, lo = Infinity; for (let j = i - n + 1; j <= i; j++) { hi = Math.max(hi, m[j]); lo = Math.min(lo, m[j]); }
    val = 0.66 * ((hi > lo ? (m[i] - lo) / (hi - lo) : 0.5) - 0.5) + 0.67 * val;
    val = Math.max(-0.999, Math.min(0.999, val));
    const prev = f;
    f = 0.5 * Math.log((1 + val) / (1 - val)) + 0.5 * f;
    fish[i] = f; trig[i] = i > n - 1 ? prev : null;
  }
  return { fisher: fish, trigger: trig };
}

const swma = (x) => x.map((_, i) => (i >= 3 && [0, 1, 2, 3].every((k) => num(x[i - k])) ? (x[i - 3] + 2 * x[i - 2] + 2 * x[i - 1] + x[i]) / 6 : null));
/** Relative Vigor Index (Dorsey): symmetric-weighted (close - open) over (high - low), summed over n; signal = symmetric average. */
export function rvi(o, h, l, c, n = 10) {
  n = Math.max(1, Math.round(n));
  const a = rsum(swma(c.map((x, i) => x - o[i])), n), b = rsum(swma(h.map((x, i) => x - l[i])), n);
  const r = a.map((x, i) => (num(x) && num(b[i]) && b[i] !== 0 ? x / b[i] : null));
  return { rvi: r, signal: swma(r) };
}

/** Klinger volume oscillator (TradingView form): EMA(fast) - EMA(slow) of volume signed by the change in typical price; signal = EMA. */
export function klinger(h, l, c, v, fast = 34, slow = 55, signal = 13) {
  const tp = c.map((x, i) => (h[i] + l[i] + x) / 3);
  const sv = tp.map((x, i) => (i === 0 ? null : (x - tp[i - 1] >= 0 ? 1 : -1) * (v[i] || 0)));
  const a = emaStrict(sv, Math.max(1, Math.round(fast))), b = emaStrict(sv, Math.max(1, Math.round(slow)));
  const k = a.map((x, i) => (num(x) && num(b[i]) ? x - b[i] : null));
  return { kvo: k, signal: emaStrict(k, Math.max(1, Math.round(signal))) };
}

/** Price Volume Trend: running sum of volume x % change of the close. */
export function pvt(c, v) {
  const out = nulls(c.length);
  let s = 0;
  for (let i = 0; i < c.length; i++) { if (i > 0 && c[i - 1]) s += ((c[i] - c[i - 1]) / c[i - 1]) * (v[i] || 0); out[i] = s; }
  return out;
}

/** Balance of Power: (close - open) / (high - low), optionally smoothed by an n-bar SMA (n = 1: none). */
export function balanceOfPower(o, h, l, c, n = 1) {
  const raw = c.map((x, i) => (h[i] > l[i] ? (x - o[i]) / (h[i] - l[i]) : 0));
  return Math.round(n) > 1 ? sma(raw, Math.round(n)) : raw;
}

/** Chandelier Exit (Le Beau): highest high - mult x ATR (long stop), lowest low + mult x ATR (short stop), over n. */
export function chandelierExit(h, l, c, n = 22, mult = 3) {
  n = Math.max(1, Math.round(n));
  const a = atrW(h, l, c, n), { hh, ll } = hhll(h, l, n);
  return { long: hh.map((x, i) => (num(x) && num(a[i]) ? x - mult * a[i] : null)), short: ll.map((x, i) => (num(x) && num(a[i]) ? x + mult * a[i] : null)) };
}

/** Smoothed moving average (= Wilder's RMA), as Bill Williams uses it. */
export const smma = (x, n) => wilder(x, Math.max(1, Math.round(n)));

/** Williams Alligator: SMMA of the median price for jaw / teeth / lips, each drawn `shift` bars ahead. */
export function alligator(h, l, { jaw = 13, jawShift = 8, teeth = 8, teethShift = 5, lips = 5, lipsShift = 3 } = {}) {
  const m = h.map((x, i) => (x + l[i]) / 2);
  return { jaw: smma(m, jaw), teeth: smma(m, teeth), lips: smma(m, lips), shifts: { jaw: Math.round(jawShift), teeth: Math.round(teethShift), lips: Math.round(lipsShift) } };
}

/** ZigZag: swing points where price reversed by at least pct percent from the last extreme (the last leg is provisional). */
export function zigzag(h, l, pct = 5) {
  const pts = [], th = Math.max(0.01, pct) / 100;
  if (h.length < 2) return pts;
  let dir = 0, ext = 0, extP = h[0];
  let lo = 0, hi = 0;
  for (let i = 1; i < h.length; i++) {
    if (dir === 0) {
      if (h[i] > h[hi]) hi = i;
      if (l[i] < l[lo]) lo = i;
      if (h[hi] >= l[lo] * (1 + th) && hi > lo) { pts.push({ i: lo, price: l[lo] }); dir = 1; ext = hi; extP = h[hi]; }
      else if (l[lo] <= h[hi] * (1 - th) && lo > hi) { pts.push({ i: hi, price: h[hi] }); dir = -1; ext = lo; extP = l[lo]; }
      continue;
    }
    if (dir === 1) {
      if (h[i] >= extP) { ext = i; extP = h[i]; }
      else if (l[i] <= extP * (1 - th)) { pts.push({ i: ext, price: extP }); dir = -1; ext = i; extP = l[i]; }
    } else {
      if (l[i] <= extP) { ext = i; extP = l[i]; }
      else if (h[i] >= extP * (1 + th)) { pts.push({ i: ext, price: extP }); dir = 1; ext = i; extP = h[i]; }
    }
  }
  if (dir !== 0) pts.push({ i: ext, price: extP, provisional: true });
  return pts;
}

/** Studies built on one price series: the UI offers a "source" (close, open, high, low, hl2, hlc3, ohlc4). */
// ── Indicator list (owner's "List of Indicator for technical analysis software", 2026-12-04) ──
// Studies the list names that were not yet here. Each follows its common public definition;
// where the original is proprietary (RRG) or loosely defined (Wyckoff, VCP) the rule used is
// written out next to it, and the result is labelled a reading, never a signal or a score.

/** ATR as a percent of the close: volatility relative to price. */
export function atrPercent(h, l, c, n = 14) {
  const a = atrW(h, l, c, Math.max(1, Math.round(n)));
  return a.map((x, i) => (num(x) && c[i] > 0 ? (100 * x) / c[i] : null));
}

/**
 * TTM Squeeze (John Carter, as published by LazyBear): the squeeze is ON while the Bollinger
 * Bands (n, bbK) sit inside the Keltner Channels (n, kcMult x ATR(n), SMA mid); it FIRES on the
 * first bar the bands leave the channels. Momentum = linear-regression value over n of
 * close - average(average(n-bar high, n-bar low), SMA(close, n)).
 */
export function squeeze(h, l, c, n = 20, bbK = 2, kcMult = 1.5) {
  n = Math.max(2, Math.round(n));
  const mid = sma(c, n), sd = rstd(c, n), a = sma(trueRange(h, l, c), n);
  const { hh, ll } = hhll(h, l, n);
  const on = nulls(c.length), fired = nulls(c.length), base = nulls(c.length);
  for (let i = 0; i < c.length; i++) {
    if (!num(mid[i]) || !num(sd[i]) || !num(a[i])) continue;
    const bu = mid[i] + bbK * sd[i], bl = mid[i] - bbK * sd[i], ku = mid[i] + kcMult * a[i], kl = mid[i] - kcMult * a[i];
    on[i] = bu < ku && bl > kl;
    fired[i] = i > 0 && on[i - 1] === true && !on[i];
    if (num(hh[i])) base[i] = c[i] - ((hh[i] + ll[i]) / 2 + mid[i]) / 2;
  }
  return { on, fired, mom: linearRegression(base, n).value };
}

/** Volume moving average and relative volume (today's volume / average of the PRIOR n bars). */
export function relativeVolume(v, n = 20) {
  n = Math.max(1, Math.round(n));
  const avg = sma(v, n);
  return { avg, rvol: v.map((x, i) => (i >= n && num(avg[i - 1]) && avg[i - 1] > 0 && num(x) ? x / avg[i - 1] : null)) };
}

/**
 * Linear regression channel over the last n bars (as drawn by TradingView): the least-squares
 * line through the closes plus / minus k standard deviations of the closes around that line.
 * Returns the line's two end points and the width, or null.
 */
export function linRegChannel(c, n = 100, k = 2) {
  n = Math.max(3, Math.min(Math.round(n), c.length));
  const from = c.length - n;
  if (from < 0) return null;
  let sy = 0, sxy = 0;
  const sx = (n * (n - 1)) / 2, sxx = ((n - 1) * n * (2 * n - 1)) / 6;
  for (let j = 0; j < n; j++) { const y = c[from + j]; if (!num(y)) return null; sy += y; sxy += j * y; }
  const b = (n * sxy - sx * sy) / (n * sxx - sx * sx), a = (sy - b * sx) / n;
  let ss = 0;
  for (let j = 0; j < n; j++) ss += (c[from + j] - (a + b * j)) ** 2;
  const dev = Math.sqrt(ss / n);
  return { from, to: c.length - 1, start: a, end: a + b * (n - 1), slope: b, dev, k };
}

/** Williams fractals: a swing high is a high above the n highs on each side (swing low likewise). */
export function fractals(h, l, n = 2) {
  n = Math.max(1, Math.round(n));
  const highs = [], lows = [];
  for (let i = n; i < h.length - n; i++) {
    let up = true, dn = true;
    for (let j = 1; j <= n; j++) {
      if (!(h[i] > h[i - j] && h[i] > h[i + j])) up = false;
      if (!(l[i] < l[i - j] && l[i] < l[i + j])) dn = false;
    }
    if (up) highs.push({ i, price: h[i] });
    if (dn) lows.push({ i, price: l[i] });
  }
  return { highs, lows };
}

/**
 * Hurst exponent by rescaled range (R/S) over the last n log returns, every bar: the slope of
 * log(R/S) on log(window) for windows 8, 16, 32 ... up to n/2. H > 0.5 = trending (persistent),
 * H < 0.5 = mean-reverting, ~0.5 = random walk. Fractal dimension = 2 - H.
 */
export function hurst(c, n = 100) {
  n = Math.max(32, Math.round(n));
  const r = c.map((x, i) => (i > 0 && x > 0 && c[i - 1] > 0 ? Math.log(x / c[i - 1]) : null));
  const out = nulls(c.length);
  const sizes = []; for (let s = 8; s <= n / 2; s *= 2) sizes.push(s);
  if (sizes.length < 2) return out;
  for (let i = n; i < c.length; i++) {
    const xs = [], ys = [];
    let ok = true;
    for (const s of sizes) {
      let sum = 0, cnt = 0;
      for (let st = i - n + 1; st + s - 1 <= i; st += s) {
        let mean = 0; for (let j = st; j < st + s; j++) { if (!num(r[j])) { ok = false; break; } mean += r[j]; }
        if (!ok) break;
        mean /= s;
        let cum = 0, mx = -Infinity, mn = Infinity, v = 0;
        for (let j = st; j < st + s; j++) { const d = r[j] - mean; cum += d; if (cum > mx) mx = cum; if (cum < mn) mn = cum; v += d * d; }
        const sd = Math.sqrt(v / s);
        if (sd > 0) { sum += (mx - mn) / sd; cnt++; }
      }
      if (!ok) break;
      if (cnt) { xs.push(Math.log(s)); ys.push(Math.log(sum / cnt)); }
    }
    if (!ok || xs.length < 2) continue;
    const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
    let nu = 0, de = 0; for (let k = 0; k < xs.length; k++) { nu += (xs[k] - mx) * (ys[k] - my); de += (xs[k] - mx) ** 2; }
    out[i] = de > 0 ? nu / de : null;
  }
  return out;
}

/** Turtle breakout (Dennis / Eckhardt): entry channel = prior n-bar high / low, exit channel = prior m-bar low / high. */
export function turtle(h, l, c, entry = 20, exit = 10) {
  const prev = (x) => [null, ...x.slice(0, -1)];
  const e = hhll(h, l, Math.max(1, Math.round(entry))), x = hhll(h, l, Math.max(1, Math.round(exit)));
  const eh = prev(e.hh), el = prev(e.ll), xh = prev(x.hh), xl = prev(x.ll);
  return { entryHigh: eh, entryLow: el, exitLow: xl, exitHigh: xh, breakUp: c.map((v, i) => num(eh[i]) && v > eh[i]), breakDown: c.map((v, i) => num(el[i]) && v < el[i]) };
}

/**
 * Darvas boxes (Nicolas Darvas): a new high not exceeded for `confirm` bars sets the box top; the
 * lowest low after it not undercut for `confirm` bars sets the bottom. The box stands until a close
 * above the top (breakout) or below the bottom (breakdown).
 */
export function darvasBoxes(h, l, c, confirm = 3, lookback = 52) {
  const boxes = [];
  let i = Math.max(lookback, 0);
  while (i < h.length) {
    // a new lookback-bar high
    let hi = -Infinity; for (let j = Math.max(0, i - lookback); j < i; j++) if (h[j] > hi) hi = h[j];
    if (!(h[i] > hi)) { i++; continue; }
    let top = i;
    let j = i + 1;
    while (j < h.length && j - top <= confirm) { if (h[j] > h[top]) top = j; j++; }
    if (j - top <= confirm) break; // not confirmed yet
    let bot = top + 1;
    for (let k = top + 1; k < Math.min(h.length, top + 1 + confirm); k++) if (l[k] < l[bot]) bot = k;
    j = bot + 1;
    while (j < l.length && j - bot <= confirm) { if (l[j] < l[bot]) bot = j; if (c[j] > h[top]) break; j++; }
    if (j - bot <= confirm && !(j < c.length && c[j] > h[top])) break;
    const box = { from: top, top: h[top], bottom: l[bot], to: null, broke: null };
    let k = Math.max(j, bot + 1);
    for (; k < c.length; k++) { if (c[k] > box.top) { box.broke = "up"; break; } if (c[k] < box.bottom) { box.broke = "down"; break; } }
    box.to = Math.min(k, c.length - 1);
    boxes.push(box);
    i = k + 1;
  }
  return boxes;
}

/**
 * Volatility Contraction Pattern (Minervini), as a rule: over the last `lookback` bars the swing
 * pullbacks (ZigZag at `pct`%) from each swing high to the next swing low get smaller, at least
 * `minContractions` of them in a row, the newest one shallower than `maxLast`%, price within 25%
 * of the 52-bar high, and the last 10-bar average volume below the 50-bar average (drying up).
 * Pivot = the last swing high. Returns null when there is no pattern.
 */
export function vcp(h, l, c, v = null, { lookback = 150, pct = 4, minContractions = 2, maxLast = 12 } = {}) {
  const n = c.length;
  if (n < 60) return null;
  const from = Math.max(0, n - lookback);
  const z = zigzag(h.slice(from), l.slice(from), pct);
  const sw = z.map((p, k) => ({ ...p, i: p.i + from, type: (z[k + 1] ? p.price > z[k + 1].price : p.price > z[k - 1]?.price) ? "high" : "low" }));
  const depths = [];
  for (let k = 0; k + 1 < sw.length; k++) if (sw[k].type === "high" && sw[k + 1].type === "low") depths.push({ hi: sw[k], lo: sw[k + 1], d: (1 - sw[k + 1].price / sw[k].price) * 100 });
  // the longest run of shrinking pullbacks that ends with the newest one
  let run = depths.length ? 1 : 0;
  for (let k = depths.length - 1; k > 0 && depths[k].d < depths[k - 1].d; k--) run++;
  const used = depths.slice(depths.length - run);
  if (used.length < minContractions) return null;
  const last = used[used.length - 1];
  let hi52 = -Infinity; for (let k = Math.max(0, n - 252); k < n; k++) if (h[k] > hi52) hi52 = h[k];
  const nearHigh = c[n - 1] >= hi52 * 0.75;
  let dry = null;
  if (v && v.length === n) { const a = (p, q) => { let s = 0; for (let k = n - q; k < n - p; k++) s += v[k] || 0; return s / (q - p); }; const v10 = a(0, 10), v50 = a(0, 50); dry = v50 > 0 ? v10 < v50 : null; }
  const pivot = last.hi.price;
  const ok = last.d <= maxLast && nearHigh && dry !== false && last.lo.i >= n - 60;
  return ok ? { contractions: used.map((x) => Math.round(x.d * 10) / 10), pivot, pivotIndex: last.hi.i, brokeOut: c[n - 1] > pivot, volumeDryUp: dry } : null;
}

/**
 * Wyckoff accumulation / distribution, a simplified rule (not a full schematic):
 * a trading range = the last `rangeBars` bars whose high-low spread is within `maxAtr` ATRs;
 * accumulation when the `trendBars` before it fell at least `trendPct`%, distribution when they rose.
 * Events in the range's last 10 bars, against the range before them: spring (a low below the range low that closes back inside within 3 bars),
 * upthrust (the mirror above the high), sign of strength (close above the range high on volume
 * >= 1.5x its 50-bar average), sign of weakness (the mirror below the low).
 */
export function wyckoff(h, l, c, v = null, { rangeBars = 40, maxAtr = 6, trendBars = 60, trendPct = 15 } = {}) {
  const n = c.length;
  if (n < rangeBars + trendBars + 2) return null;
  const a = atrW(h, l, c, 14)[n - 1];
  const s = n - rangeBars;
  // support / resistance are set on the range before its last 10 bars; events are read in those 10
  let rh = -Infinity, rl = Infinity;
  for (let k = s; k < n - 10; k++) { if (h[k] > rh) rh = h[k]; if (l[k] < rl) rl = l[k]; }
  if (!num(a) || a <= 0 || (rh - rl) / a > maxAtr) return null;
  const before = c[s - trendBars], atStart = c[s];
  const chg = before > 0 ? (atStart / before - 1) * 100 : 0;
  const phase = chg <= -trendPct ? "accumulation" : chg >= trendPct ? "distribution" : null;
  if (!phase) return null;
  const avgV = (k) => { if (!v) return null; let t = 0, q = 0; for (let j = Math.max(0, k - 50); j < k; j++) { t += v[j] || 0; q++; } return q ? t / q : null; };
  let event = null, at = null;
  for (let k = n - 10; k < n; k++) {
    const back = () => c.slice(k, Math.min(n, k + 4)).some((x) => x > rl && x < rh);
    if (l[k] < rl && back()) { event = "spring"; at = k; }
    if (h[k] > rh && c.slice(k, Math.min(n, k + 4)).some((x) => x < rh && x > rl)) { event = "upthrust"; at = k; }
    const av = avgV(k);
    if (c[k] > rh && v && av && v[k] >= 1.5 * av) { event = "sign_of_strength"; at = k; }
    if (c[k] < rl && v && av && v[k] >= 1.5 * av) { event = "sign_of_weakness"; at = k; }
  }
  return { phase, rangeHigh: rh, rangeLow: rl, priorMovePct: Math.round(chg * 10) / 10, event, eventIndex: at };
}

/**
 * Relative-strength family against a benchmark close aligned to the same candles (null where the
 * benchmark has no value): RS ratio (stock / benchmark x 100), its n-bar % change (RS ROC),
 * Mansfield RS = (RS / SMA(RS, mansfieldN) - 1) x 100, RRG-style RS-Ratio = 100 x RS / SMA(RS, ratioN)
 * and RS-Momentum = 100 x RS-Ratio / RS-Ratio k bars earlier (the same transparent GQ formula as the
 * Rotation page; the JdK formula is proprietary), rolling beta and correlation of returns over betaN.
 */
export function relativeStrength(c, bench, { rocN = 63, mansfieldN = 200, ratioN = 26, momN = 4, betaN = 252 } = {}) {
  const rs = c.map((x, i) => (num(x) && num(bench[i]) && bench[i] > 0 ? (100 * x) / bench[i] : null));
  const rsRoc = rs.map((x, i) => (i >= rocN && num(x) && num(rs[i - rocN]) && rs[i - rocN] > 0 ? (x / rs[i - rocN] - 1) * 100 : null));
  const ma = sma(rs, Math.max(2, Math.round(mansfieldN)));
  const mansfield = rs.map((x, i) => (num(x) && num(ma[i]) && ma[i] > 0 ? (x / ma[i] - 1) * 100 : null));
  const ma2 = sma(rs, Math.max(2, Math.round(ratioN)));
  const rrgRatio = rs.map((x, i) => (num(x) && num(ma2[i]) && ma2[i] > 0 ? (100 * x) / ma2[i] : null));
  const rrgMom = rrgRatio.map((x, i) => (i >= momN && num(x) && num(rrgRatio[i - momN]) && rrgRatio[i - momN] > 0 ? (100 * x) / rrgRatio[i - momN] : null));
  const ra = c.map((x, i) => (i > 0 && num(x) && num(c[i - 1]) && c[i - 1] > 0 ? x / c[i - 1] - 1 : null));
  const rb = bench.map((x, i) => (i > 0 && num(x) && num(bench[i - 1]) && bench[i - 1] > 0 ? x / bench[i - 1] - 1 : null));
  const beta = nulls(c.length), corr = nulls(c.length);
  const N = Math.max(10, Math.round(betaN));
  let sa = 0, sb = 0, sab = 0, saa = 0, sbb = 0, q = 0;
  const ok = (i) => num(ra[i]) && num(rb[i]);
  for (let i = 0; i < c.length; i++) {
    if (ok(i)) { sa += ra[i]; sb += rb[i]; sab += ra[i] * rb[i]; saa += ra[i] ** 2; sbb += rb[i] ** 2; q++; }
    const o = i - N;
    if (o >= 0 && ok(o)) { sa -= ra[o]; sb -= rb[o]; sab -= ra[o] * rb[o]; saa -= ra[o] ** 2; sbb -= rb[o] ** 2; q--; }
    if (q >= Math.max(10, N * 0.8)) {
      const cov = sab / q - (sa / q) * (sb / q), va = saa / q - (sa / q) ** 2, vb = sbb / q - (sb / q) ** 2;
      beta[i] = vb > 0 ? cov / vb : null;
      corr[i] = va > 0 && vb > 0 ? cov / Math.sqrt(va * vb) : null;
    }
  }
  return { rs, rsRoc, mansfield, rrgRatio, rrgMom, beta, corr };
}

export const SOURCE_STUDIES = new Set(["ma", "ma2", "ma3", "rsi", "rsi2", "macd", "bb", "bbpct", "trix", "cmo", "ppo", "dpo", "coppock", "stochRsi", "momentum", "tsi", "hv", "stddev", "linreg", "lrslope", "envelope", "ulcer", "roc", "kst", "kama", "zlema", "alma", "mcginley", "smma", "t3", "zscore"]);
export const SOURCES = ["close", "open", "high", "low", "hl2", "hlc3", "ohlc4"];
/** Inputs other than price an own-panel indicator can be computed on (owner, 2026-12-08): RSI(14) of the close, RSI of that
 *  RSI, and RSC (close / the comparison series). Price-panel studies take price inputs only (an RSI is not on the price scale). */
export const DERIVED_SOURCES = [["rsi", "RSI"], ["rsi2", "RSI of RSI"], ["rsc", "RSC (vs benchmark)"]];
export const SOURCE_LABEL = { close: "Price (close)", open: "open", high: "high", low: "low", hl2: "hl2", hlc3: "hlc3", ohlc4: "ohlc4", rsi: "RSI", rsi2: "RSI of RSI", rsc: "RSC (vs benchmark)" };
/** Kinds offered when adding a custom moving average; Simple and Exponential first. */
export const CUSTOM_MA_KINDS = [["SMA", "Simple (SMA)"], ["EMA", "Exponential (EMA)"], ["WMA", "Weighted (WMA)"], ["HMA", "Hull (HMA)"], ["DEMA", "Double exp. (DEMA)"], ["TEMA", "Triple exp. (TEMA)"], ["SMMA", "Smoothed (SMMA)"]];

/** Catalogue for the UI: key, label, where it is drawn, default parameters. */
export const STUDIES = [
  { key: "ma", label: "Moving average (1)", pane: "price", params: { kind: "EMA", n: 20 } },
  { key: "ma2", label: "Moving average (2)", pane: "price", params: { kind: "EMA", n: 50 } },
  { key: "ma3", label: "Moving average (3)", pane: "price", params: { kind: "SMA", n: 200 } },
  { key: "rsi", label: "RSI (Relative Strength Index)", pane: "own", params: { n: 14, hi: 70, lo: 30, source: "close" } },
  { key: "rsi2", label: "RSI of RSI", pane: "own", params: { n: 14, hi: 70, lo: 30, source: "rsi" } },
  { key: "macd", label: "MACD", pane: "own", params: { fast: 12, slow: 26, signal: 9 } },
  { key: "ichimoku", label: "Ichimoku cloud", pane: "price", params: { tenkan: 9, kijun: 26, spanB: 52, shift: 26 } },
  { key: "psar", label: "Parabolic SAR", pane: "price", params: { step: 0.02, max: 0.2 } },
  { key: "supertrend", label: "Supertrend", pane: "price", params: { n: 10, m: 3 } },
  { key: "pivots", label: "Pivot points", pane: "price", params: { kind: "standard" } },
  { key: "vwap", label: "VWAP", pane: "price", params: { session: "Auto" } },
  { key: "avwap", label: "Anchored VWAP ± bands", pane: "price", params: { anchor: null } },
  { key: "stoch", label: "Stochastic (slow)", pane: "own", params: { k: 14, d: 3, smooth: 3, hi: 80, lo: 20 } },
  { key: "stochFast", label: "Stochastic (fast)", pane: "own", params: { k: 14, d: 3, hi: 80, lo: 20 } },
  { key: "adx", label: "ADX + DI", pane: "own", params: { n: 14, level: 25 } },
  { key: "atr", label: "ATR", pane: "own", params: { n: 14 } },
  { key: "obv", label: "On-Balance Volume", pane: "own", params: {} },
  { key: "cmf", label: "Chaikin Money Flow", pane: "own", params: { n: 20 } },
  { key: "ad", label: "Accumulation / Distribution", pane: "own", params: {} },
  { key: "roc", label: "ROC (rate of change %)", pane: "own", params: { n: 12 } },
  { key: "kst", label: "KST (Know Sure Thing)", pane: "own", params: { roc1: 10, roc2: 15, roc3: 20, roc4: 30, sma1: 10, sma2: 10, sma3: 10, sma4: 15, w1: 1, w2: 2, w3: 3, w4: 4, signal: 9 } },
  { key: "bb", label: "Bollinger Bands", pane: "price", params: { n: 20, k: 2 } },
  { key: "keltner", label: "Keltner Channels", pane: "price", params: { n: 20, atr: 10, mult: 2 } },
  { key: "donchian", label: "Donchian Channels", pane: "price", params: { n: 20 } },
  { key: "bbpct", label: "Bollinger %B and bandwidth", pane: "own", params: { n: 20, k: 2 } },
  { key: "cci", label: "CCI (Commodity Channel Index)", pane: "own", params: { n: 20, constant: 0.015, hi: 100, lo: -100 } },
  { key: "willr", label: "Williams %R", pane: "own", params: { n: 14, hi: -20, lo: -80 } },
  { key: "mfi", label: "MFI (Money Flow Index)", pane: "own", params: { n: 14, hi: 80, lo: 20 } },
  { key: "aroon", label: "Aroon", pane: "own", params: { n: 25 } },
  { key: "trix", label: "TRIX", pane: "own", params: { n: 15, signal: 9 } },
  { key: "cmo", label: "CMO (Chande Momentum)", pane: "own", params: { n: 9, hi: 50, lo: -50 } },
  { key: "uo", label: "Ultimate Oscillator", pane: "own", params: { short: 7, mid: 14, long: 28, wShort: 4, wMid: 2, wLong: 1, hi: 70, lo: 30 } },
  { key: "elder", label: "Elder Ray (bull / bear power)", pane: "own", params: { n: 13 } },
  { key: "force", label: "Force Index", pane: "own", params: { n: 13 } },
  { key: "eom", label: "Ease of Movement", pane: "own", params: { n: 14, scale: 100000000 } },
  { key: "chaikinOsc", label: "Chaikin Oscillator", pane: "own", params: { fast: 3, slow: 10 } },
  { key: "ppo", label: "PPO (Percentage Price Oscillator)", pane: "own", params: { fast: 12, slow: 26, signal: 9 } },
  { key: "dpo", label: "DPO (Detrended Price Oscillator)", pane: "own", params: { n: 20, centered: 0 } },
  { key: "vortex", label: "Vortex", pane: "own", params: { n: 14 } },
  { key: "mass", label: "Mass Index", pane: "own", params: { n: 9, sum: 25, bulge: 27, trigger: 26.5 } },
  { key: "coppock", label: "Coppock Curve", pane: "own", params: { roc1: 14, roc2: 11, wma: 10 } },
  { key: "volosc", label: "Volume oscillator", pane: "own", params: { fast: 5, slow: 10 } },
  { key: "envelope", label: "Moving-average envelope", pane: "price", params: { n: 20, pct: 2.5, kind: "SMA" } },
  { key: "linreg", label: "Linear regression line", pane: "price", params: { n: 50 } },
  { key: "stochRsi", label: "Stochastic RSI", pane: "own", params: { rsi: 14, n: 14, k: 3, d: 3, hi: 80, lo: 20 } },
  { key: "momentum", label: "Momentum", pane: "own", params: { n: 10 } },
  { key: "ao", label: "Awesome Oscillator", pane: "own", params: { fast: 5, slow: 34 } },
  { key: "tsi", label: "TSI (True Strength Index)", pane: "own", params: { long: 25, short: 13, signal: 13, hi: 25, lo: -25 } },
  { key: "hv", label: "Historical volatility %", pane: "own", params: { n: 20 } },
  { key: "stddev", label: "Standard deviation", pane: "own", params: { n: 20 } },
  { key: "lrslope", label: "Linear regression slope and R²", pane: "own", params: { n: 50 } },
  { key: "chop", label: "Choppiness Index", pane: "own", params: { n: 14, hi: 61.8, lo: 38.2 } },
  { key: "ulcer", label: "Ulcer Index", pane: "own", params: { n: 14 } },
  { key: "kama", label: "KAMA (Kaufman adaptive MA)", pane: "price", params: { n: 10, fast: 2, slow: 30 } },
  { key: "alligator", label: "Williams Alligator", pane: "price", params: { jaw: 13, jawShift: 8, teeth: 8, teethShift: 5, lips: 5, lipsShift: 3 } },
  { key: "chandelier", label: "Chandelier Exit", pane: "price", params: { n: 22, mult: 3 } },
  { key: "zigzag", label: "ZigZag", pane: "price", params: { pct: 5 } },
  { key: "fisher", label: "Fisher Transform", pane: "own", params: { n: 9, hi: 1.5, lo: -1.5 } },
  { key: "rvi", label: "RVI (Relative Vigor Index)", pane: "own", params: { n: 10 } },
  { key: "klinger", label: "Klinger Oscillator", pane: "own", params: { fast: 34, slow: 55, signal: 13 } },
  { key: "pvt", label: "Price Volume Trend", pane: "own", params: {} },
  { key: "bop", label: "Balance of Power", pane: "own", params: { n: 14 } },
  // owner's indicator list, 2026-12-04
  { key: "atrPct", label: "ATR % of price", pane: "own", params: { n: 14 } },
  { key: "squeeze", label: "TTM Squeeze (Bollinger inside Keltner)", pane: "own", params: { n: 20, bbK: 2, kcMult: 1.5 } },
  { key: "rvol", label: "Volume average + relative volume (RVOL)", pane: "own", params: { n: 20, hi: 2 } },
  { key: "lrchannel", label: "Linear regression channel", pane: "price", params: { n: 100, k: 2 } },
  { key: "turtle", label: "Turtle breakout (20 / 55 entry, 10 exit)", pane: "price", params: { entry: 20, entry2: 55, exit: 10 } },
  { key: "fractals", label: "Fractals (swing highs / lows)", pane: "price", params: { n: 2 } },
  { key: "darvas", label: "Darvas boxes", pane: "price", params: { confirm: 3, lookback: 52 } },
  { key: "zlema", label: "Zero-lag EMA", pane: "price", params: { n: 21 } },
  { key: "alma", label: "Arnaud Legoux MA (ALMA)", pane: "price", params: { n: 9, offset: 0.85, sigma: 6 } },
  { key: "mcginley", label: "McGinley Dynamic", pane: "price", params: { n: 14, k: 0.6 } },
  { key: "vwma", label: "Volume-weighted MA (VWMA)", pane: "price", params: { n: 20 } },
  { key: "smma", label: "Smoothed MA (SMMA / Wilder)", pane: "price", params: { n: 14 } },
  { key: "t3", label: "Tillson T3", pane: "price", params: { n: 5, vf: 0.7 } },
  { key: "starc", label: "STARC bands", pane: "price", params: { n: 6, atr: 15, mult: 2 } },
  { key: "stderr", label: "Standard error bands", pane: "price", params: { n: 21, k: 2 } },
  { key: "structure", label: "Market structure (HH / HL / LH / LL, BOS, CHOCH)", pane: "price", params: { n: 3 } },
  { key: "fvg", label: "Fair value gaps", pane: "price", params: { minPct: 0.2, maxShown: 12 } },
  { key: "accel", label: "Accelerator Oscillator", pane: "own", params: { fast: 5, slow: 34, n: 5 } },
  { key: "qstick", label: "Qstick", pane: "own", params: { n: 8 } },
  { key: "connors", label: "Connors RSI", pane: "own", params: { rsi: 3, streak: 2, rank: 100, hi: 90, lo: 10 } },
  { key: "stc", label: "Schaff Trend Cycle", pane: "own", params: { fast: 23, slow: 50, cycle: 10, hi: 75, lo: 25 } },
  { key: "smi", label: "Stochastic Momentum Index", pane: "own", params: { n: 10, s1: 3, s2: 3, hi: 40, lo: -40 } },
  { key: "nvipvi", label: "Negative / Positive Volume Index", pane: "own", params: { signal: 255 } },
  { key: "vzo", label: "Volume Zone Oscillator", pane: "own", params: { n: 14, hi: 40, lo: -40 } },
  { key: "udvol", label: "Up / down volume ratio", pane: "own", params: { n: 20 } },
  { key: "chaikinVol", label: "Chaikin Volatility", pane: "own", params: { n: 10, roc: 10 } },
  { key: "zscore", label: "Z-score of the close", pane: "own", params: { n: 20, hi: 2, lo: -2 } },
  { key: "adr", label: "Average daily range %", pane: "own", params: { n: 20 } },
  { key: "volratio", label: "Volatility ratio", pane: "own", params: { n: 14 } },
  { key: "vcp", label: "VCP (volatility contraction pattern)", pane: "price", params: { lookback: 150, pct: 4, contractions: 2, maxLast: 12 } },
  { key: "wyckoff", label: "Wyckoff range (simplified)", pane: "price", params: { range: 40, maxAtr: 6, trend: 60, trendPct: 15 } },
  { key: "hurst", label: "Hurst exponent and fractal dimension", pane: "own", params: { n: 100 } },
  { key: "rsRatio", label: "Relative strength ratio and RS ROC (needs Compare)", pane: "own", params: { roc: 63 } },
  { key: "rsiRs", label: "RSI of RS (needs Compare)", pane: "own", params: { n: 14, hi: 70, lo: 30 } },
  { key: "mansfield", label: "Mansfield relative strength (needs Compare)", pane: "own", params: { n: 200 } },
  { key: "rrg", label: "RRG RS-Ratio / RS-Momentum (needs Compare)", pane: "own", params: { ratio: 26, mom: 4 } },
  { key: "beta", label: "Beta and correlation (needs Compare)", pane: "own", params: { n: 252 } },
  { key: "frama", label: "FRAMA (fractal adaptive MA)", pane: "price", params: { n: 16 } },
  { key: "smiErgodic", label: "SMI Ergodic", pane: "own", params: { r: 5, s: 20, sig: 5 } },
  { key: "cvd", label: "Net volume and CVD (candle-based estimate)", pane: "own", params: { n: 20 } },
  { key: "iii", label: "Intraday Intensity", pane: "own", params: { n: 21 } },
  { key: "vwmacd", label: "Volume-weighted MACD", pane: "own", params: { fast: 12, slow: 26, sig: 9 } },
  { key: "rviVol", label: "Relative Volatility Index", pane: "own", params: { n: 10, smooth: 14, hi: 60, lo: 40 } },
  { key: "gapo", label: "GAPO (Gopalakrishnan Range Index)", pane: "own", params: { n: 5 } },
  { key: "atrStop", label: "ATR trailing stop", pane: "price", params: { n: 14, mult: 3 } },
  { key: "volStop", label: "Volatility stop", pane: "price", params: { n: 20, mult: 2 } },
  { key: "ckStop", label: "Chande Kroll stop", pane: "price", params: { p: 10, x: 1, q: 9 } },
  { key: "pctStop", label: "Percentage trailing stop", pane: "price", params: { pct: 5 } },
  { key: "barsPA", label: "Inside / outside bars and NR4 / NR7", pane: "price", params: { nr: 7, maxShown: 20 } },
  { key: "pivotHL", label: "Pivot highs / lows", pane: "price", params: { left: 5, right: 5, maxShown: 20 } },
  { key: "equalHL", label: "Equal highs / equal lows", pane: "price", params: { left: 3, tol: 1, maxShown: 20 } },
  { key: "sweeps", label: "Liquidity sweeps", pane: "price", params: { n: 20, maxShown: 20 } },
  { key: "premDisc", label: "Premium / discount zones", pane: "price", params: { n: 60 } },
  { key: "candlesMore", label: "Marubozu, harami, tweezers and gaps", pane: "price", params: { bodyPct: 90, gapPct: 1, maxShown: 20 } },
  { key: "orderBlocks", label: "Order blocks", pane: "price", params: { mult: 1.5, atr: 14, openOnly: 1, maxShown: 6 } },
  { key: "supplyDemand", label: "Supply / demand zones", pane: "price", params: { mult: 2, base: 0.8, maxShown: 6 } },
  { key: "autoTrend", label: "Automatic trendlines", pane: "price", params: { pct: 5 } },
  { key: "elliott", label: "Elliott wave candidates", pane: "price", params: { pct: 5, maxShown: 3 } },
  { key: "harmonic", label: "Harmonic patterns (Gartley, Bat, Butterfly, Crab)", pane: "price", params: { pct: 4, tol: 0.05, maxShown: 4 } },
  { key: "gannFan", label: "Gann fan", pane: "price", params: { pct: 5, unit: 0 } },
  { key: "mesa", label: "MESA adaptive MA (MAMA / FAMA)", pane: "price", params: { fast: 0.5, slow: 0.05 } },
  { key: "cycleSine", label: "Sine wave (Hilbert cycle)", pane: "own", params: {} },
  { key: "timeCycles", label: "Time cycles", pane: "price", params: { period: 0, win: 250, min: 8, max: 120 } },
  { key: "volCones", label: "Volatility cones", pane: "price", params: { low: 10, high: 90 } },
  { key: "demandIdx", label: "Demand Index (simplified)", pane: "own", params: { n: 10 } },
  { key: "pvr", label: "Price Volume Rank", pane: "own", params: { n: 10 } },
  { key: "awr", label: "Average weekly / monthly range", pane: "own", params: { weeks: 10, months: 6 } },
];
