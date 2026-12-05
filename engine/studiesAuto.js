// Rule-based automatic structure tools from the owner's lists (2026-12-05): order blocks, supply / demand
// zones, auto trendlines, Elliott-wave candidates, harmonic patterns, Gann fan, Hilbert / MESA cycle tools,
// time cycles, volatility cones, Demand Index, Price Volume Rank and average weekly / monthly range.
// These DETECT shapes by stated rules; they are descriptive, not forecasts. Arrays align with the bars.
import { emaStrict } from "./indicators.js";
import { wilder, trueRange } from "./studies.js";

const num = (v) => typeof v === "number" && Number.isFinite(v);
const nulls = (n) => new Array(n).fill(null);
const N = (n, min = 1) => Math.max(min, Math.round(Number.isFinite(+n) ? +n : min));

/** ZigZag swing points on closes / highs / lows: a swing is confirmed when price reverses by pct from the extreme. */
export function swings(h, l, pct = 5) {
  const f = Math.max(0.1, pct) / 100, out = []; if (h.length < 3) return out;
  let dir = 0, hiI = 0, loI = 0;
  for (let i = 1; i < h.length; i++) {
    if (h[i] > h[hiI]) hiI = i; if (l[i] < l[loI]) loI = i;
    if (dir >= 0 && l[i] <= h[hiI] * (1 - f) && hiI !== i) { if (dir === 0 && loI < hiI) out.push({ i: loI, type: "low", price: l[loI] }); out.push({ i: hiI, type: "high", price: h[hiI] }); dir = -1; loI = i; hiI = i; }
    else if (dir <= 0 && h[i] >= l[loI] * (1 + f) && loI !== i) { if (dir === 0 && hiI < loI) out.push({ i: hiI, type: "high", price: h[hiI] }); out.push({ i: loI, type: "low", price: l[loI] }); dir = 1; hiI = i; loI = i; }
  }
  return out.filter((s, k, a) => k === 0 || s.type !== a[k - 1].type);
}

const atrOf = (h, l, c, n = 14) => wilder(trueRange(h, l, c), N(n));

/** Order blocks: the last opposite candle before a displacement candle (body of at least mult x ATR). A zone ends when the close goes through it. */
export function orderBlocks(o, h, l, c, mult = 1.5, atrN = 14) {
  const atr = atrOf(h, l, c, atrN), out = [];
  for (let i = 2; i < c.length; i++) {
    if (!num(atr[i - 1])) continue;
    const body = c[i] - o[i];
    if (Math.abs(body) < mult * atr[i - 1]) continue;
    const dir = body > 0 ? 1 : -1;
    for (let j = i - 1; j >= Math.max(0, i - 6); j--) if ((dir > 0 && c[j] < o[j]) || (dir < 0 && c[j] > o[j])) {
      let end = c.length - 1; for (let k = i + 1; k < c.length; k++) if ((dir > 0 && c[k] < l[j]) || (dir < 0 && c[k] > h[j])) { end = k; break; }
      out.push({ i: j, top: h[j], bot: l[j], dir, end, open: end === c.length - 1 }); break;
    }
  }
  return out.filter((z, k, a) => k === 0 || z.i !== a[k - 1].i);
}

/** Supply / demand zones: a tight base (ranges under baseAtr x ATR for 1-3 bars) followed by an impulse of at least mult x ATR within 3 bars. */
export function supplyDemand(o, h, l, c, mult = 2, baseAtr = 0.8, atrN = 14) {
  const atr = atrOf(h, l, c, atrN), out = [];
  for (let i = 1; i < c.length - 3; i++) {
    if (!num(atr[i])) continue;
    const a = atr[i]; let bi = i, top = h[i], bot = l[i];
    if (h[i] - l[i] > baseAtr * a) continue;
    if (i + 1 < c.length && h[i + 1] - l[i + 1] <= baseAtr * a) { top = Math.max(top, h[i + 1]); bot = Math.min(bot, l[i + 1]); bi = i + 1; }
    const move = c[Math.min(c.length - 1, bi + 3)] - c[bi];
    if (Math.abs(move) < mult * a) continue;
    const dir = move > 0 ? 1 : -1; let end = c.length - 1;
    for (let k = bi + 4; k < c.length; k++) if ((dir > 0 && c[k] < bot) || (dir < 0 && c[k] > top)) { end = k; break; }
    if (!out.length || out.at(-1).i < i - 3) out.push({ i, top, bot, dir, end, open: end === c.length - 1 });
  }
  return out;
}

/** Auto trendlines: the line through the last two swing lows (support) and the last two swing highs (resistance), extended to the last bar. */
export function autoTrendlines(h, l, pct = 5) {
  const sw = swings(h, l, pct), lows = sw.filter((s) => s.type === "low").slice(-2), highs = sw.filter((s) => s.type === "high").slice(-2), n = h.length, out = [];
  for (const [pts, kind] of [[lows, "support"], [highs, "resistance"]]) if (pts.length === 2 && pts[1].i > pts[0].i) {
    const slope = (pts[1].price - pts[0].price) / (pts[1].i - pts[0].i);
    out.push({ kind, i0: pts[0].i, p0: pts[0].price, i1: n - 1, p1: pts[0].price + slope * (n - 1 - pts[0].i), slope });
  }
  return out;
}

const within = (x, t, tol) => Math.abs(x - t) <= tol;
/** Elliott-wave impulse CANDIDATES from swing points: wave 2 stays above the start, wave 3 is not the shortest, wave 4 does not overlap wave 1. */
export function elliottImpulses(h, l, pct = 5, maxShown = 3) {
  const sw = swings(h, l, pct), out = [];
  for (let k = 0; k + 5 < sw.length; k++) {
    const p = sw.slice(k, k + 6), up = p[0].type === "low", s = up ? 1 : -1, v = p.map((x) => x.price * s);
    if (!(v[1] > v[0] && v[2] < v[1] && v[2] > v[0] && v[3] > v[1] && v[4] < v[3] && v[4] > v[1] && v[5] > v[3])) continue;
    const w1 = v[1] - v[0], w3 = v[3] - v[2], w5 = v[5] - v[4];
    if (w3 < w1 && w3 < w5) continue;
    out.push({ up, points: p, w: [w1, v[2] - v[1], w3, v[4] - v[3], w5].map((x) => Math.abs(x)) });
  }
  return out.slice(-maxShown);
}

const HARMONICS = [
  ["Gartley", { B: [0.618, 0.618], D: [0.786, 0.786] }], ["Bat", { B: [0.382, 0.5], D: [0.886, 0.886] }],
  ["Butterfly", { B: [0.786, 0.786], D: [1.272, 1.272] }], ["Crab", { B: [0.382, 0.618], D: [1.618, 1.618] }],
];
/** Harmonic XABCD patterns on swing points, by the usual retracement ratios (B of XA, D of XA) within tol. */
export function harmonicPatterns(h, l, pct = 4, tol = 0.05, maxShown = 4) {
  const sw = swings(h, l, pct), out = [];
  for (let k = 0; k + 4 < sw.length; k++) {
    const [X, A, B, C, D] = sw.slice(k, k + 5), xa = Math.abs(A.price - X.price); if (!xa) continue;
    const b = Math.abs(A.price - B.price) / xa, d = Math.abs(A.price - D.price) / xa, bc = Math.abs(C.price - B.price) / Math.abs(A.price - B.price || 1);
    if (!(bc >= 0.382 - tol && bc <= 0.886 + tol)) continue;
    for (const [name, r] of HARMONICS) if (b >= r.B[0] - tol && b <= r.B[1] + tol && within(d, r.D[0], tol * 1.5)) { out.push({ name, bull: D.type === "low", points: [X, A, B, C, D] }); break; }
  }
  return out.slice(-maxShown);
}

/** Gann fan from the last swing: lines at 1x8 ... 8x1 (time x price) with 1x1 = `unit` price per bar (0 = the latest ATR). */
export function gannFan(h, l, c, pct = 5, unit = 0) {
  const sw = swings(h, l, pct), s = sw.at(-1); if (!s) return [];
  const u = unit > 0 ? unit : atrOf(h, l, c, 14).filter(num).at(-1) || 0, n = h.length, sign = s.type === "low" ? 1 : -1, out = [];
  if (!(u > 0)) return out;
  for (const [t, p] of [[8, 1], [4, 1], [3, 1], [2, 1], [1, 1], [1, 2], [1, 3], [1, 4], [1, 8]]) {
    const slope = (u * p) / t * sign; out.push({ label: `${t}x${p}`.replace("8x1", "1x8").replace("4x1", "1x4").replace("3x1", "1x3").replace("2x1", "1x2").replace("1x2", out.length < 4 ? "1x2" : "2x1"), i0: s.i, p0: s.price, i1: n - 1, p1: s.price + slope * (n - 1 - s.i) });
  }
  return out;
}

/** Ehlers Hilbert-transform cycle tools: dominant cycle period, phase, sine / lead sine, and MAMA / FAMA. */
export function mesaCycle(x, fast = 0.5, slow = 0.05) {
  const n = x.length, z = () => new Array(n).fill(0);
  const sm = z(), dt = z(), q1 = z(), i1 = z(), jI = z(), jQ = z(), i2 = z(), q2 = z(), re = z(), im = z(), per = z(), sp = z(), ph = z(), mama = z(), fama = z();
  const dtf = (a, i) => (0.0962 * a[i] + 0.5769 * (a[i - 2] || 0) - 0.5769 * (a[i - 4] || 0) - 0.0962 * (a[i - 6] || 0));
  for (let i = 6; i < n; i++) {
    sm[i] = (4 * x[i] + 3 * x[i - 1] + 2 * x[i - 2] + x[i - 3]) / 10;
    const adj = 0.075 * per[i - 1] + 0.54;
    dt[i] = dtf(sm, i) * adj; q1[i] = dtf(dt, i) * adj; i1[i] = dt[i - 3];
    jI[i] = dtf(i1, i) * adj; jQ[i] = dtf(q1, i) * adj;
    i2[i] = i1[i] - jQ[i]; q2[i] = q1[i] + jI[i];
    i2[i] = 0.2 * i2[i] + 0.8 * i2[i - 1]; q2[i] = 0.2 * q2[i] + 0.8 * q2[i - 1];
    re[i] = i2[i] * i2[i - 1] + q2[i] * q2[i - 1]; im[i] = i2[i] * q2[i - 1] - q2[i] * i2[i - 1];
    re[i] = 0.2 * re[i] + 0.8 * re[i - 1]; im[i] = 0.2 * im[i] + 0.8 * im[i - 1];
    let p = per[i - 1]; if (im[i] !== 0 && re[i] !== 0) p = 360 / ((Math.atan(im[i] / re[i]) * 180) / Math.PI);
    if (p > 1.5 * per[i - 1] && per[i - 1] > 0) p = 1.5 * per[i - 1]; if (p < 0.67 * per[i - 1]) p = 0.67 * per[i - 1];
    per[i] = Math.min(50, Math.max(6, p)); per[i] = 0.2 * per[i] + 0.8 * per[i - 1] || per[i];
    sp[i] = 0.33 * per[i] + 0.67 * sp[i - 1];
    ph[i] = i1[i] !== 0 ? (Math.atan(q1[i] / i1[i]) * 180) / Math.PI : ph[i - 1];
    const dP = Math.max(1, (ph[i - 1] || 0) - ph[i]), alpha = Math.max(slow, fast / dP);
    mama[i] = alpha * x[i] + (1 - alpha) * (mama[i - 1] || x[i]); fama[i] = 0.5 * alpha * mama[i] + (1 - 0.5 * alpha) * (fama[i - 1] || mama[i]);
  }
  const cut = (a) => a.map((v, i) => (i < 40 ? null : v));
  // sine wave from the dominant-cycle phase: phase advances 360 / period per bar
  let acc = 0; const sine = nulls(n), lead = nulls(n);
  for (let i = 40; i < n; i++) { acc += 360 / Math.max(6, sp[i] || 20); const r = (acc * Math.PI) / 180; sine[i] = Math.sin(r); lead[i] = Math.sin(r + Math.PI / 4); }
  return { period: cut(sp), mama: cut(mama), fama: cut(fama), sine, lead };
}

/** Dominant cycle length by autocorrelation of the detrended close over the last `win` bars, searched between minP and maxP bars. */
export function dominantCycle(c, win = 250, minP = 8, maxP = 120) {
  const s = c.slice(-win), n = s.length; if (n < maxP * 2) return null;
  const m = s.reduce((a, b) => a + b, 0) / n, d = s.map((v, i) => v - (m + ((i - n / 2) * (s[n - 1] - s[0])) / n));
  let best = null;
  for (let p = N(minP, 2); p <= Math.min(maxP, n >> 1); p++) { let a = 0, b = 0; for (let i = p; i < n; i++) { a += d[i] * d[i - p]; b += d[i] * d[i]; } const r = b > 0 ? a / b : 0; if (!best || r > best.r) best = { p, r }; }
  return best && best.r > 0.1 ? best : null;
}

/** Volatility cones: for each horizon, the min / percentile / median / max of annualised historical volatility across history, and today's reading. */
export function volatilityCones(c, horizons = [5, 10, 21, 63, 126, 252], lowPct = 10, highPct = 90, ann = 252) {
  const r = c.map((v, i) => (i && c[i - 1] > 0 && v > 0 ? Math.log(v / c[i - 1]) : null)), out = [];
  for (const hz of horizons) {
    const vals = [];
    for (let i = hz; i < r.length; i++) { let s = 0, s2 = 0, k = 0; for (let j = i - hz + 1; j <= i; j++) if (num(r[j])) { s += r[j]; s2 += r[j] * r[j]; k++; } if (k > 2) vals.push(Math.sqrt(Math.max(0, (s2 - (s * s) / k) / (k - 1))) * Math.sqrt(ann) * 100); }
    if (vals.length < 5) continue;
    const q = (p) => { const a = [...vals].sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor((p / 100) * a.length))]; };
    out.push({ horizon: hz, min: Math.min(...vals), low: q(lowPct), median: q(50), high: q(highPct), max: Math.max(...vals), now: vals.at(-1) });
  }
  return out;
}

/** Demand Index (simplified Sibbet): buying pressure minus selling pressure from volume and the day's price change, smoothed. */
export function demandIndex(c, v, n = 10) {
  const raw = c.map((x, i) => {
    if (!i || !num(v[i]) || !(c[i - 1] > 0)) return null;
    const z = 1 + (Math.abs(x - c[i - 1]) / c[i - 1]) * 100, bp = x >= c[i - 1] ? v[i] : v[i] / z, sp = x >= c[i - 1] ? v[i] / z : v[i], m = Math.max(bp, sp);
    return m > 0 ? (bp - sp) / m : 0;
  });
  return emaStrict(raw, N(n));
}

/** Price Volume Rank: 1 = price up, volume up; 2 = price up, volume down; 3 = price down, volume up; 4 = price down, volume down. Also its n-bar average. */
export function priceVolumeRank(c, v, n = 10) {
  const rank = c.map((x, i) => (i && num(v[i]) && num(v[i - 1]) ? (x >= c[i - 1] ? (v[i] >= v[i - 1] ? 1 : 2) : v[i] >= v[i - 1] ? 3 : 4) : null));
  const avg = rank.map((_, i) => { if (i < n) return null; let s = 0, k = 0; for (let j = i - n + 1; j <= i; j++) if (num(rank[j])) { s += rank[j]; k++; } return k ? s / k : null; });
  return { rank, avg };
}

/** Average weekly (AWR) and monthly (AMR) range as % of the close: the mean of the last n / m completed periods, carried across the bars of the next one. */
export function periodRanges(t, h, l, c, n = 10, m = 6) {
  const wk = (d) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7)); return x.toISOString().slice(0, 10); };
  const calc = (keyOf, k) => {
    const periods = []; let cur = null;
    t.forEach((d, i) => { const key = keyOf(d); if (!cur || cur.key !== key) { cur = { key, hi: h[i], lo: l[i], close: c[i], first: i }; periods.push(cur); } else { cur.hi = Math.max(cur.hi, h[i]); cur.lo = Math.min(cur.lo, l[i]); cur.close = c[i]; } });
    const out = nulls(t.length);
    periods.forEach((p, pi) => { if (pi < k) return; let s = 0; for (let j = pi - k; j < pi; j++) s += ((periods[j].hi - periods[j].lo) / periods[j].close) * 100; const end = pi + 1 < periods.length ? periods[pi + 1].first : t.length; for (let i = p.first; i < end; i++) out[i] = s / k; });
    return out;
  };
  return { awr: calc((d) => wk(d), N(n)), amr: calc((d) => d.slice(0, 7), N(m)) };
}
