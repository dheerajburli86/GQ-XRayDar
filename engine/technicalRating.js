// Technical rating (confirmed by Alok Sir, 2026-12-04): Strongly Bullish / Bullish / Neutral / Bearish /
// Strongly Bearish. NO buy / sell wording. Each indicator votes bullish (+1), bearish (-1) or neutral (0) on
// the last candle of one timeframe; the label comes from how many agree:
//   score = (bullish votes - bearish votes) / votes counted, in -1 .. +1
//   >= +0.5 Strongly Bullish, >= +0.1 Bullish, <= -0.5 Strongly Bearish, <= -0.1 Bearish, else Neutral.
// Every vote is returned with its reading and the rule that produced it, so the page shows what is behind the
// label. A count of agreeing signals: not a forecast, not a quality score. An indicator that cannot be read
// (too few candles, no volume) is left out of the count, never voted neutral.
import { ema, sma, rsi, macd } from "./indicators.js";
import { stochastic, adx, parabolicSar, supertrend, ichimoku, cci, williamsR, mfi, aroon, ultimateOscillator, stochRsi, momentum, awesomeOscillator, kst, obv, cmf, adLine } from "./studies.js";

export const RATING_VERSION = "1";
export const RATING_LABELS = ["Strongly Bearish", "Bearish", "Neutral", "Bullish", "Strongly Bullish"];
export const RATING_GROUPS = { ma: "Moving averages", osc: "Oscillators", trend: "Trend", vol: "Volume" };
export const RATING_THRESHOLDS = { strong: 0.5, lean: 0.1 };

const num = (x) => typeof x === "number" && Number.isFinite(x);
const r2 = (x) => (num(x) ? Math.round(x * 100) / 100 : null);

export function ratingLabel(score) {
  if (!num(score)) return null;
  if (score >= RATING_THRESHOLDS.strong) return "Strongly Bullish";
  if (score >= RATING_THRESHOLDS.lean) return "Bullish";
  if (score <= -RATING_THRESHOLDS.strong) return "Strongly Bearish";
  if (score <= -RATING_THRESHOLDS.lean) return "Bearish";
  return "Neutral";
}

/**
 * bars = { high, low, close, volume? } (arrays, oldest first). Returns null with fewer than 30 candles.
 * { label, score, bull, bear, neutral, counted, groups: {ma|osc|trend|vol: {label, score, bull, bear, neutral, counted}}, votes: [{group, key, name, vote, value, rule}] }
 */
export function technicalRating(bars) {
  const n0 = bars?.close?.length || 0;
  if (n0 < 30) return null;
  const cut = Math.max(0, n0 - 600), sl = (a) => (a ? a.slice(cut) : null);
  const h = sl(bars.high), l = sl(bars.low), c = sl(bars.close), v = sl(bars.volume);
  const k = c.length - 1, px = c[k];
  const hasVol = !!v && v.slice(-30).some((x) => x > 0);
  const votes = [];
  const add = (group, key, name, vote, value, rule) => { if (vote !== null && vote !== undefined) votes.push({ group, key, name, vote, value: num(value) ? r2(value) : value, rule }); };
  const up = (a) => num(a[k]) && num(a[k - 1]) && a[k] > a[k - 1];
  const dn = (a) => num(a[k]) && num(a[k - 1]) && a[k] < a[k - 1];

  // --- moving averages: price above the average = +1, below = -1
  for (const p of [10, 20, 30, 50, 100, 200]) {
    for (const [kind, f] of [["EMA", ema], ["SMA", sma]]) {
      const m = f(c, p)[k];
      if (num(m)) add("ma", `${kind.toLowerCase()}${p}`, `${kind} ${p}`, px > m ? 1 : px < m ? -1 : 0, m, "price above the average = bullish, below = bearish");
    }
  }

  // --- oscillators
  const R = rsi(c, 14);
  if (num(R[k])) add("osc", "rsi", "RSI (14)", R[k] < 30 && up(R) ? 1 : R[k] > 70 && dn(R) ? -1 : R[k] > 50 && up(R) ? 1 : R[k] < 50 && dn(R) ? -1 : 0, R[k], "rising and above 50 (or rising from below 30) = bullish; falling and below 50 (or falling from above 70) = bearish");
  const st = stochastic(h, l, c);
  if (num(st.slowK[k]) && num(st.slowD[k])) add("osc", "stoch", "Stochastic (14, 3, 3)", st.slowK[k] > st.slowD[k] ? 1 : st.slowK[k] < st.slowD[k] ? -1 : 0, st.slowK[k], "%K above %D = bullish, below = bearish");
  const cc = cci(h, l, c, 20);
  if (num(cc[k])) add("osc", "cci", "CCI (20)", cc[k] > 0 && up(cc) ? 1 : cc[k] < 0 && dn(cc) ? -1 : cc[k] < -100 && up(cc) ? 1 : cc[k] > 100 && dn(cc) ? -1 : 0, cc[k], "rising above 0 (or turning up below -100) = bullish; falling below 0 (or turning down above +100) = bearish");
  const md = macd(c);
  if (num(md.line[k]) && num(md.signal[k])) add("osc", "macd", "MACD (12, 26, 9)", md.line[k] > md.signal[k] ? 1 : md.line[k] < md.signal[k] ? -1 : 0, md.line[k] - md.signal[k], "line above signal = bullish, below = bearish");
  const ks = kst(c);
  if (num(ks.kst[k]) && num(ks.signal[k])) add("osc", "kst", "KST (Pring)", ks.kst[k] > ks.signal[k] ? 1 : ks.kst[k] < ks.signal[k] ? -1 : 0, ks.kst[k], "KST above its signal = bullish, below = bearish");
  const wr = williamsR(h, l, c, 14);
  if (num(wr[k])) add("osc", "willr", "Williams %R (14)", wr[k] > -50 && up(wr) ? 1 : wr[k] < -50 && dn(wr) ? -1 : 0, wr[k], "rising above -50 = bullish, falling below -50 = bearish");
  const mo = momentum(c, 10);
  if (num(mo[k])) add("osc", "mom", "Momentum (10)", mo[k] > 0 && up(mo) ? 1 : mo[k] < 0 && dn(mo) ? -1 : 0, mo[k], "positive and rising = bullish, negative and falling = bearish");
  const ao = awesomeOscillator(h, l);
  if (num(ao[k])) add("osc", "ao", "Awesome Oscillator", ao[k] > 0 && up(ao) ? 1 : ao[k] < 0 && dn(ao) ? -1 : 0, ao[k], "above 0 and rising = bullish, below 0 and falling = bearish");
  const sr = stochRsi(c);
  if (num(sr.k[k]) && num(sr.d[k])) add("osc", "stochrsi", "Stochastic RSI", sr.k[k] > sr.d[k] ? 1 : sr.k[k] < sr.d[k] ? -1 : 0, sr.k[k], "%K above %D = bullish, below = bearish");
  const uo = ultimateOscillator(h, l, c);
  if (num(uo[k])) add("osc", "uo", "Ultimate Oscillator", uo[k] > 50 && up(uo) ? 1 : uo[k] < 50 && dn(uo) ? -1 : 0, uo[k], "rising above 50 = bullish, falling below 50 = bearish");

  // --- trend
  const ax = adx(h, l, c, 14);
  if (num(ax.adx[k]) && num(ax.plusDI[k]) && num(ax.minusDI[k])) add("trend", "adx", "ADX / DI (14)", ax.adx[k] >= 20 ? (ax.plusDI[k] > ax.minusDI[k] ? 1 : -1) : 0, ax.adx[k], "ADX 20 or more with +DI above -DI = bullish, -DI above +DI = bearish; ADX below 20 = no trend (neutral)");
  const su = supertrend(h, l, c);
  if (su.dir[k] != null) add("trend", "supertrend", "Supertrend (10, 3)", su.dir[k] > 0 ? 1 : -1, su.line?.[k], "trend up = bullish, down = bearish");
  const ps = parabolicSar(h, l);
  if (ps.dir[k] != null) add("trend", "psar", "Parabolic SAR", ps.dir[k] > 0 ? 1 : -1, ps.sar[k], "SAR below price = bullish, above = bearish");
  const ic = ichimoku(h, l, c);
  const top = Math.max(ic.spanA[k] ?? -Infinity, ic.spanB[k] ?? -Infinity), bot = Math.min(ic.spanA[k] ?? Infinity, ic.spanB[k] ?? Infinity);
  if (Number.isFinite(top) && Number.isFinite(bot) && num(ic.tenkan[k]) && num(ic.kijun[k])) add("trend", "ichimoku", "Ichimoku", px > top && ic.tenkan[k] > ic.kijun[k] ? 1 : px < bot && ic.tenkan[k] < ic.kijun[k] ? -1 : 0, null, "price above the cloud with conversion above base = bullish; below the cloud with conversion below base = bearish");
  const ar = aroon(h, l, 25);
  if (num(ar.up[k]) && num(ar.down[k])) add("trend", "aroon", "Aroon (25)", ar.up[k] > ar.down[k] && ar.up[k] >= 70 ? 1 : ar.down[k] > ar.up[k] && ar.down[k] >= 70 ? -1 : 0, ar.up[k] - ar.down[k], "Aroon up above down and at least 70 = bullish; down above up and at least 70 = bearish");

  // --- volume (only where volume is published)
  if (hasVol) {
    const ob = obv(c, v), obm = sma(ob, 20);
    if (num(ob[k]) && num(obm[k])) add("vol", "obv", "On-balance volume", ob[k] > obm[k] ? 1 : ob[k] < obm[k] ? -1 : 0, null, "OBV above its 20-candle average = bullish, below = bearish");
    const cm = cmf(h, l, c, v, 20);
    if (num(cm[k])) add("vol", "cmf", "Chaikin money flow (20)", cm[k] > 0.05 ? 1 : cm[k] < -0.05 ? -1 : 0, cm[k], "above +0.05 = bullish, below -0.05 = bearish");
    const mf = mfi(h, l, c, v, 14);
    if (num(mf[k])) add("vol", "mfi", "Money flow index (14)", mf[k] > 50 && up(mf) ? 1 : mf[k] < 50 && dn(mf) ? -1 : 0, mf[k], "rising above 50 = bullish, falling below 50 = bearish");
    const ad = adLine(h, l, c, v), adm = sma(ad, 20);
    if (num(ad[k]) && num(adm[k])) add("vol", "ad", "Accumulation / distribution", ad[k] > adm[k] ? 1 : ad[k] < adm[k] ? -1 : 0, null, "A/D line above its 20-candle average = bullish, below = bearish");
  }

  const tally = (vs) => {
    const bull = vs.filter((x) => x.vote > 0).length, bear = vs.filter((x) => x.vote < 0).length, counted = vs.length;
    const score = counted ? (bull - bear) / counted : null;
    return { bull, bear, neutral: counted - bull - bear, counted, score: r2(score), label: counted ? ratingLabel(score) : null };
  };
  const groups = Object.fromEntries(Object.keys(RATING_GROUPS).map((g) => [g, tally(votes.filter((x) => x.group === g))]));
  return { ...tally(votes), groups, votes, version: RATING_VERSION, note: "A count of indicators that agree on the last candle; not a forecast, a quality score or a recommendation." };
}

/** Compact form for the stored snapshot: label index, score, and bull / bear / counted per group. */
export function packRating(r) {
  if (!r) return null;
  const g = (x) => [x.bull, x.bear, x.counted];
  return { l: RATING_LABELS.indexOf(r.label), s: r.score, a: g(r), ma: g(r.groups.ma), osc: g(r.groups.osc), tr: g(r.groups.trend), vol: g(r.groups.vol) };
}
export const ratingOf = (p) => (p && p.l >= 0 ? RATING_LABELS[p.l] : null);
