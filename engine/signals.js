// Per-security technical analysis: the latest-state SNAPSHOT that screens,
// heatmaps, scores and alerts read, plus the historical EVENTS that the
// inflection database and the backtester read.
//
// Bias control: every state at bar i uses data up to and including bar i only.
// An event detected at the close of bar i is ENTERED at the close of the next
// daily session, so a forward return never includes the bar that produced the
// signal.

import { chartPatterns } from "./patterns.js";
import { METHODOLOGY } from "./methodology.js";
import {
  aggregate, ema, emaStrict, rsi, macd, atr, rollingMax, rollingMin, mmaState, rsc, slopeSign, sma, isFiniteNum,
} from "./indicators.js";
import { HORIZONS, lowerBound } from "./calendar.js";
import { candleSummary } from "./candles.js";
import { mmaBreakoutSummary } from "./consolidation.js";
import { technicalRating, packRating } from "./technicalRating.js";
import { weinstein, weeklyOf, packWeinstein } from "./weinstein.js";
import { stochastic, adx as adxStudy, supertrend, parabolicSar, ichimoku, cmf, kst,
  aroon, linearRegression, stochRsi, roc, cci, williamsR, trix, ppo, bollinger, squeeze, atrPercent, historicalVolatility,
  choppiness, obv, mfi, pvt, adLine, forceIndex, easeOfMovement, volumeOscillator, relativeVolume, ulcerIndex, turtle,
  hurst, vcp, darvasBoxes, wyckoff, fractals, relativeStrength } from "./studies.js";

const num = isFiniteNum;
const r4 = (v) => (num(v) ? Math.round(v * 1e4) / 1e4 : null);
const r2 = (v) => (num(v) ? Math.round(v * 100) / 100 : null);
const pct = (a, b) => (num(a) && num(b) && b !== 0 ? (a / b - 1) * 100 : null);

const N52 = { D: 252, W: 52, M: 12, Q: 8, N: 6, Y: 5 };
const TREND_EMA = { D: 50, W: 10, M: 6, Q: 4, N: 3, Y: 3 };

/** Bars-per-timeframe analysis. Returns the per-bar arrays the snapshot and events need. */
export function analyzeTimeframe(daily, tf, m = METHODOLOGY) {
  const b = aggregate(daily, tf);
  const c = b.close, n = c.length;
  const ind = m.indicators;
  const r1 = rsi(c, ind.rsiPeriod, ind.rsiMethod);
  const r2_ = rsi(r1, ind.nestedRsiPeriod, ind.rsiMethod);
  const r3 = rsi(r2_, ind.nestedRsiPeriod, ind.rsiMethod);
  const shortL = ind.mmaShort.map((p) => emaStrict(c, p));
  const longL = ind.mmaLong.map((p) => emaStrict(c, p));
  const states = new Array(n);
  for (let i = 0; i < n; i++) states[i] = mmaState(shortL, longL, i);
  const md = macd(c);
  const ks = kst(c, ind.kst);
  const at = atr(b.high, b.low, c, 14);
  const cb = m.signals.consolidationBars;
  const hh = rollingMax(b.high, cb), ll = rollingMin(b.low, cb);
  const consol = new Array(n).fill(false);
  for (let i = 0; i < n; i++) {
    if (!num(hh[i]) || !num(at[i]) || i < cb) continue;
    consol[i] = (hh[i] - ll[i]) <= m.signals.consolidationAtrMult * at[i];
  }
  const breakout = new Array(n).fill(false), breakdown = new Array(n).fill(false);
  for (let i = 1; i < n; i++) {
    const recentConsol = consol.slice(Math.max(0, i - 5), i).some(Boolean);
    if (recentConsol && num(hh[i - 1]) && c[i] > hh[i - 1]) breakout[i] = true;
    if (recentConsol && num(ll[i - 1]) && c[i] < ll[i - 1]) breakdown[i] = true;
  }
  const vol = b.volume || new Array(n).fill(0);
  const vAvg50 = sma(vol, 50);
  const volRatio = vol.map((v, i) => (i > 0 && num(vAvg50[i - 1]) && vAvg50[i - 1] > 0 ? v / vAvg50[i - 1] : null));
  const trendE = ema(c, TREND_EMA[tf] || 50);
  const N = N52[tf] || 52;
  const hiN = rollingMax(c, N), loN = rollingMin(c, N);
  return { tf, b, c, n, r1, r2: r2_, r3, ks, shortL, longL, states, md, at, hh, ll, consol, breakout, breakdown, vol, volRatio, trendE, hiN, loN };
}

function compressionAt(A, i, m) {
  const st = A.states[i];
  return !!(st && num(st.shortSpread) && st.shortSpread < (m.indicators.mmaCompressionPct[A.tf] ?? 2));
}

function bullRun(A, i) {
  let k = 0;
  while (i - k >= 0 && A.states[i - k] && A.states[i - k].bull) k++;
  return k;
}

/** RSC analysis of a series against a benchmark on one timeframe. */
export function analyzeRsc(times, closes, bench, tf, m = METHODOLOGY) {
  if (!bench || !bench.time || !bench.time.length) return null;
  const s = rsc(times, closes, bench.time, bench.close, tf, m.indicators.rscRebase);
  const n = s.value.length;
  if (n < 12) return null;
  const v = s.value, e = ema(v, m.indicators.rscEma);
  const i = n - 1;
  const N = N52[tf] || 52;
  const hi = rollingMax(v, N), lo = rollingMin(v, N);
  const slopes = e.map((_, k) => slopeSign(e, k, 1));
  const prevNeg = slopes.slice(Math.max(0, i - 8), i).filter((x) => x < 0).length;
  const prevPos = slopes.slice(Math.max(0, i - 8), i).filter((x) => x > 0).length;
  const rising = slopeSign(e, i, 3) > 0;
  const back = (k) => (i - k >= 0 ? pct(v[i], v[i - k]) : null);
  const per = tf === "D" ? HORIZONS : tf === "W" ? { "1M": 4, "3M": 13, "6M": 26, "12M": 52 } : { "3M": 3, "6M": 6, "12M": 12 };
  // owner's indicator list (2026-12-04): Mansfield RS, RRG quadrant, RSI of RSC (and of its RSI), beta and correlation
  let ext = null;
  if (tf === "D" || tf === "W") {
    const own = new Map(times.map((t, k) => [t, closes[k]]));
    const sc = s.time.map((t) => own.get(t) ?? null);
    const bc = sc.map((x, k) => (num(x) && v[k] > 0 ? x / v[k] : null));
    const rsx = relativeStrength(sc, bc, { mansfieldN: tf === "D" ? 200 : 52, ratioN: tf === "D" ? 130 : 26, momN: tf === "D" ? 20 : 4, betaN: tf === "D" ? 252 : 104, rocN: tf === "D" ? 63 : 13 });
    const ri = rsi(v, m.indicators.rsiPeriod, m.indicators.rsiMethod), ri2 = rsi(ri, m.indicators.rsiPeriod, m.indicators.rsiMethod);
    const ra = rsx.rrgRatio[i], rm = rsx.rrgMom[i];
    ext = {
      mansfield: r2(rsx.mansfield[i]), rsiRsc: r2(ri[i]), rsi2Rsc: r2(ri2[i]),
      rrgRatio: r2(ra), rrgMom: r2(rm), rrg: num(ra) && num(rm) ? (ra >= 100 ? (rm >= 100 ? "Leading" : "Weakening") : (rm >= 100 ? "Improving" : "Lagging")) : null,
      beta: r2(rsx.beta[i]), corr: r2(rsx.corr[i]),
    };
  }
  return {
    time: s.time, value: v, ema: e, ext,
    last: r4(v[i]),
    rising, falling: slopeSign(e, i, 3) < 0,
    atHigh: num(hi[i]) && v[i] >= hi[i], atLow: num(lo[i]) && v[i] <= lo[i],
    turnUp: slopes[i] > 0 && prevNeg >= 6,
    turnDown: slopes[i] < 0 && prevPos >= 6,
    chg: Object.fromEntries(Object.entries(per).map(([k, b]) => [k, r2(back(b))])),
  };
}

/** Compact form of a consolidation summary for the stored snapshot. */
function packBox(b) {
  if (!b) return null;
  return {
    st: b.state, since: b.since,
    upE: b.up?.end ?? null, upS: b.up?.start ?? null, upAge: b.up?.age ?? null, upTurn: b.up?.turn ?? null,
    dnE: b.down?.end ?? null, dnS: b.down?.start ?? null, dnAge: b.down?.age ?? null,
    rUp: b.recentUp, rDn: b.recentDown,
  };
}

/** Standard studies on the last candle of one timeframe (screens / alerts), daily and weekly only. */
function studiesAt(b, tf = "D") {
  const n = b.close.length, k = n - 1;
  if (n < 60) return null;
  const { high: h, low: l, close: c } = b, v = b.volume || c.map(() => 0);
  const st = stochastic(h, l, c), ax = adxStudy(h, l, c), su = supertrend(h, l, c), ps = parabolicSar(h, l), ic = ichimoku(h, l, c), cm = cmf(h, l, c, v);
  const top = Math.max(ic.spanA[k] ?? -Infinity, ic.spanB[k] ?? -Infinity), bot = Math.min(ic.spanA[k] ?? Infinity, ic.spanB[k] ?? Infinity);
  return {
    stochK: r2(st.slowK[k]), stochD: r2(st.slowD[k]), adx: r2(ax.adx[k]), diBull: ax.plusDI[k] != null ? ax.plusDI[k] > ax.minusDI[k] : null,
    st: su.dir[k], stFlip: su.dir[k] != null && su.dir[k - 1] != null && su.dir[k] !== su.dir[k - 1],
    sar: ps.dir[k], cloud: Number.isFinite(top) && Number.isFinite(bot) ? (c[k] > top ? "above" : c[k] < bot ? "below" : "inside") : null,
    cmf: r2(cm[k] != null ? cm[k] * 100 : null),
    ...listStudies(b, k, tf),
  };
}

/**
 * The owner's indicator list (2026-12-04), last-candle readings for screens: one value or state
 * per indicator, on daily and weekly candles. Definitions are the studies' own (engine/studies.js).
 */
function listStudies(b0, k0, tf = "D") {
  // the last 600 candles are plenty for every look-back below (the longest is 200) and keep the
  // nightly run fast on 30-year daily histories
  const cut = Math.max(0, b0.close.length - 600), sl = (a) => (a ? a.slice(cut) : a);
  const b = { high: sl(b0.high), low: sl(b0.low), close: sl(b0.close), volume: sl(b0.volume) }, k = k0 - cut;
  const { high: h, low: l, close: c } = b, v = b.volume || c.map(() => 0);
  const hasVol = v.some((x) => x > 0);
  const ar = aroon(h, l, 25), lr = linearRegression(c, 50), sr = stochRsi(c), bb = bollinger(c, 20, 2), sq = squeeze(h, l, c);
  const pp = ppo(c), tx = trix(c);
  const rising = (arr, n = 20) => { const ma = sma(arr, n); return num(arr[k]) && num(ma[k]) ? arr[k] > ma[k] : null; };
  const out = {
    aroonUp: r2(ar.up[k]), aroonDown: r2(ar.down[k]), aroonOsc: r2(ar.osc[k]),
    lrSlope: num(lr.slope[k]) && c[k] > 0 ? r2((100 * lr.slope[k]) / c[k]) : null, lrR2: r2(lr.r2[k]),
    stochRsiK: r2(sr.k[k]), roc12: r2(roc(c, 12)[k]), cci: r2(cci(h, l, c)[k]), willr: r2(williamsR(h, l, c)[k]),
    trix: r4(tx.trix[k]), trixAbove: num(tx.trix[k]) && num(tx.signal[k]) ? tx.trix[k] > tx.signal[k] : null,
    ppo: r2(pp.ppo[k]), ppoHistUp: num(pp.hist[k]) && num(pp.hist[k - 1]) ? pp.hist[k] > pp.hist[k - 1] : null,
    bbPctB: r2(bb.pctB[k]), bbWidth: r2(bb.width[k]),
    bbWidthLow: (() => { const w = bb.width, s0 = Math.max(0, k - 125); let mn = Infinity; for (let j = s0; j <= k; j++) if (num(w[j]) && w[j] < mn) mn = w[j]; return num(w[k]) && k - s0 >= 60 ? w[k] <= mn * 1.05 : null; })(),
    squeezeOn: sq.on[k], squeezeFired: sq.fired[k], squeezeMomUp: num(sq.mom[k]) && num(sq.mom[k - 1]) ? sq.mom[k] > sq.mom[k - 1] : null,
    atrPct: r2(atrPercent(h, l, c)[k]), hv20: r2(historicalVolatility(c, 20, tf === "W" ? 52 : 252)[k]), chop: r2(choppiness(h, l, c)[k]), ulcer: r2(ulcerIndex(c)[k]),
    donchian20Break: turtle(h, l, c, 20, 10).breakUp[k], donchian55Break: turtle(h, l, c, 55, 20).breakUp[k],
  };
  if (hasVol) {
    const rv = relativeVolume(v, 20), vo = volumeOscillator(v), fi = forceIndex(c, v), em = easeOfMovement(h, l, v);
    Object.assign(out, {
      obvRising: rising(obv(c, v)), pvtRising: rising(pvt(c, v)), adRising: rising(adLine(h, l, c, v)),
      mfi: r2(mfi(h, l, c, v)[k]), forceUp: num(fi[k]) ? fi[k] > 0 : null, eomUp: num(em[k]) ? em[k] > 0 : null,
      volOsc: r2(vo[k]), rvol: r2(rv.rvol[k]), rvolBreakout: num(rv.rvol[k]) && rv.rvol[k] >= 2 && turtle(h, l, c, 20, 10).breakUp[k],
    });
  }
  return out;
}

/** Daily-only readings from the indicator list: Hurst, VCP, Darvas, Wyckoff, swing points. */
function dailyListReadings(daily) {
  const cut = Math.max(0, daily.close.length - 500), sl = (a) => (a ? a.slice(cut) : a);
  const h = sl(daily.high), l = sl(daily.low), c = sl(daily.close), v = daily.volume ? sl(daily.volume) : null, n = c.length, k = n - 1;
  if (n < 120) return null;
  const hu = hurst(c.slice(-300), 100).at(-1);
  const vc = vcp(h, l, c, v);
  const boxes = darvasBoxes(h, l, c);
  const box = boxes.at(-1), off = 0;
  const wy = wyckoff(h, l, c, v);
  const fr = fractals(h.slice(-200), l.slice(-200), 2);
  const sh = fr.highs.at(-1), swl = fr.lows.at(-1);
  return {
    hurst: r2(hu), fractalDim: num(hu) ? r2(2 - hu) : null,
    vcp: !!vc, vcpPivot: vc ? r4(vc.pivot) : null, vcpContractions: vc ? vc.contractions.length : null, vcpBreak: vc ? vc.brokeOut : null,
    darvas: box ? (box.broke ? (box.broke === "up" ? "broke_up" : "broke_down") : "in_box") : null,
    darvasBreakRecent: box && box.broke === "up" && box.to + off >= k - 4,
    darvasTop: box ? r4(box.top) : null, darvasBottom: box ? r4(box.bottom) : null,
    wyckoff: wy ? wy.phase : null, wyckoffEvent: wy?.event || null,
    swingHigh: sh ? r4(sh.price) : null, swingLow: swl ? r4(swl.price) : null,
    pctFromSwingHigh: sh ? r2(pct(c[k], sh.price)) : null, pctFromSwingLow: swl ? r2(pct(c[k], swl.price)) : null,
  };
}

/** The same summary on the RSC line (stock / benchmark) for one timeframe; null without a benchmark. */
function rscBoxFor(daily, own, bser, tf) {
  if (!bser || !bser.time?.length || !own) return null;
  const s = rsc(daily.time, own, bser.time, bser.close, tf, 100);
  return s.value.length >= 20 ? packBox(mmaBreakoutSummary(s.time, s.value, tf)) : null;
}

/** Owner's RSAACC pane: the RSI of the RSC line (RSI period from the methodology), same yellow / red summary. */
function rsiRscBoxFor(daily, own, bser, tf, period) {
  if (!bser || !bser.time?.length || !own) return null;
  const s = rsc(daily.time, own, bser.time, bser.close, tf, 100);
  if (s.value.length < 40) return null;
  return packBox(mmaBreakoutSummary(s.time, rsi(s.value, period), tf));
}

/**
 * Full analysis of one security.
 *   daily: own trading bars {time[],open[],high[],low[],close[],volume[]} in trading currency
 *   usdClose / ccClose: close converted to USD / to the country currency, aligned to daily.time
 *   bench: { country, countrySector } in country currency; { region, global } in USD
 *          each {time:[], close:[]}
 *   ctx: { divisor } price unit divisor (100 for minor-unit quotes) for traded value
 */
export function analyzeSecurity(daily, usdClose, ccClose, bench, ctx = {}, m = METHODOLOGY) {
  const n = daily.time.length;
  if (n < 30) return null;
  const tfs = { D: analyzeTimeframe(daily, "D", m), W: analyzeTimeframe(daily, "W", m), M: analyzeTimeframe(daily, "M", m), Q: analyzeTimeframe(daily, "Q", m), N: analyzeTimeframe(daily, "N", m), Y: analyzeTimeframe(daily, "Y", m) };
  const D = tfs.D, i = n - 1, c = daily.close;

  // --- returns (local and USD) ---
  const ret = {}, retUsd = {};
  for (const [k, h] of Object.entries(HORIZONS)) {
    ret[k] = i - h >= 0 ? r2(pct(c[i], c[i - h])) : null;
    retUsd[k] = i - h >= 0 ? r2(pct(usdClose[i], usdClose[i - h])) : null;
  }
  ret.YTD = r2(pct(c[i], c[lastIndexBeforeYear(daily.time, daily.time[i].slice(0, 4))] ?? null));
  ret["1D"] = i >= 1 ? r2(pct(c[i], c[i - 1])) : null;
  retUsd["1D"] = i >= 1 ? r2(pct(usdClose[i], usdClose[i - 1])) : null;

  // --- per-timeframe states ---
  const tfState = {};
  for (const [tf, A] of Object.entries(tfs)) {
    const k = A.n - 1;
    if (k < 1) continue;
    const st = A.states[k], stPrev = A.states[k - 1];
    const comp = compressionAt(A, k, m);
    const wasComp = Array.from({ length: Math.min(10, k) }, (_, j) => compressionAt(A, k - 1 - j, m)).some(Boolean);
    const spreadBack = A.states[Math.max(0, k - 5)]?.shortSpread;
    const expansion = !!(st && num(st.shortSpread) && num(spreadBack) && st.shortSpread > spreadBack * 1.5 && (st.shortAboveLong || st.shortBelowLong));
    const allEmaMax = st ? Math.max(...A.shortL.map((l) => l[k]), ...A.longL.map((l) => l[k])) : null;
    const postConsBreak = !!(wasComp && !comp && st && st.shortAboveLong && A.c[k] > allEmaMax);
    const macdCross = A.md.line[k] > A.md.signal[k] && A.md.line[k - 1] <= A.md.signal[k - 1] ? "bull"
      : A.md.line[k] < A.md.signal[k] && A.md.line[k - 1] >= A.md.signal[k - 1] ? "bear" : null;
    const trendSlope = slopeSign(A.trendE, k, 5);
    const slopes20 = Array.from({ length: Math.min(20, k - 5) }, (_, j) => slopeSign(A.trendE, k - 1 - j, 5));
    const reversalUp = trendSlope > 0 && slopes20.filter((x) => x < 0).length >= 15 && A.c[k] > A.trendE[k];
    const reversalDown = trendSlope < 0 && slopes20.filter((x) => x > 0).length >= 15 && A.c[k] < A.trendE[k];
    // RSI divergence: price at a 60-candle closing high while RSI is below its reading at the prior high (bearish), or the mirror (bullish)
    let rsiDiv = null;
    if (k >= 40) {
      const w0 = Math.max(0, k - 60);
      let jH = -1, jL = -1;
      for (let j = w0; j <= k - 5; j++) { if (jH < 0 || A.c[j] > A.c[jH]) jH = j; if (jL < 0 || A.c[j] < A.c[jL]) jL = j; }
      if (jH >= 0 && A.c[k] >= A.c[jH] && num(A.r1[k]) && num(A.r1[jH]) && A.r1[k] < A.r1[jH] - 3) rsiDiv = "bearish";
      else if (jL >= 0 && A.c[k] <= A.c[jL] && num(A.r1[k]) && num(A.r1[jL]) && A.r1[k] > A.r1[jL] + 3) rsiDiv = "bullish";
    }
    const cs = tf === "D" || tf === "W" ? candleSummary(A.b) : null;
    const cp = tf === "D" || tf === "W" ? chartPatterns(A.b).map((x) => ({ k: x.key, s: x.status, d: x.dir })) : [];
    tfState[tf] = {
      t: A.b.time[k],
      rsiDivergence: rsiDiv,
      candles: cs ? cs.patterns : [], candleBull: cs ? cs.bullish : false, candleBear: cs ? cs.bearish : false,
      chartPatterns: cp,
      close: r4(A.c[k]),
      rsi: r2(A.r1[k]), rsi2: r2(A.r2[k]), rsi3: r2(A.r3[k]),
      rsiPrev: r2(A.r1[k - 1]),
      mma: st ? (st.bull ? "bull" : st.bear ? "bear" : st.shortAboveLong ? "above" : st.shortBelowLong ? "below" : "mixed") : null,
      mmaNew: st && stPrev && st.bull && !stPrev.bull ? "bull" : st && stPrev && st.bear && !stPrev.bear ? "bear" : null,
      bullBars: bullRun(A, k),
      shortSpread: r2(st?.shortSpread), longSpread: r2(st?.longSpread), gap: r2(st?.gapPct),
      compression: comp, expansion, postConsBreak,
      macd: A.md.line[k] > A.md.signal[k] ? "bull" : "bear", macdCross,
      kst: r2(A.ks.kst[k]), kstSignal: r2(A.ks.signal[k]),
      kstAbove: num(A.ks.kst[k]) && num(A.ks.signal[k]) ? A.ks.kst[k] > A.ks.signal[k] : null,
      kstCross: num(A.ks.kst[k]) && num(A.ks.signal[k]) && num(A.ks.kst[k - 1]) && num(A.ks.signal[k - 1])
        ? (A.ks.kst[k] > A.ks.signal[k] && A.ks.kst[k - 1] <= A.ks.signal[k - 1] ? "bull" : A.ks.kst[k] < A.ks.signal[k] && A.ks.kst[k - 1] >= A.ks.signal[k - 1] ? "bear" : null) : null,
      consolidation: A.consol[k], breakout: A.breakout[k], breakdown: A.breakdown[k],
      breakoutRecent: A.breakout.slice(Math.max(0, k - 4), k + 1).some(Boolean),
      reversalUp, reversalDown,
      trendUp: A.c[k] > A.trendE[k] && trendSlope > 0, trendDown: A.c[k] < A.trendE[k] && trendSlope < 0,
      atHighN: num(A.hiN[k]) && A.c[k] >= A.hiN[k], atLowN: num(A.loN[k]) && A.c[k] <= A.loN[k],
      volRatio: r2(A.volRatio[k]),
      // owner's multi-period consolidation -> breakout on the price pane (RSIMMA) and on the RSC
      // pane against the country index (RSCMMA); see engine/consolidation.js
      ...(tf === "Y" ? {} : {
        mmaBox: packBox(mmaBreakoutSummary(A.b.time, A.c, tf)), rscBox: rscBoxFor(daily, ccClose, bench?.country, tf),
        // RSIMMA pane (RSI of price) and RSAACC pane (RSI of the RSC line): the owner ranks these above RSC
        rsiBox: packBox(mmaBreakoutSummary(A.b.time, A.r1, tf)), rsiRscBox: rsiRscBoxFor(daily, ccClose, bench?.country, tf, m.indicators.rsiPeriod),
      }),
      ...(tf === "D" || tf === "W" ? { studies: studiesAt(A.b, tf) } : {}),
      // technical rating (Alok Sir 2026-12-04): Strongly Bullish .. Strongly Bearish from indicator votes, D / W / M
      ...(tf === "D" || tf === "W" || tf === "M" ? { rating: packRating(technicalRating(A.b)) } : {}),
    };
  }

  // --- daily-only measures ---
  const e20 = ema(c, 20), e50 = ema(c, 50), e200 = ema(c, 200);
  const hi52 = rollingMax(c, 252), lo52 = rollingMin(c, 252);
  let ath = -Infinity, atl = Infinity;
  for (let k = 0; k < i; k++) { if (c[k] > ath) ath = c[k]; if (c[k] < atl) atl = c[k]; }
  const cross = (a, b) => {
    for (let k = i; k > Math.max(0, i - 3); k--) {
      if (a[k] > b[k] && a[k - 1] <= b[k - 1]) return "bull";
      if (a[k] < b[k] && a[k - 1] >= b[k - 1]) return "bear";
    }
    return null;
  };
  const v = daily.volume || [];
  let upV = 0, dnV = 0;
  for (let k = Math.max(1, i - 49); k <= i; k++) { if (c[k] > c[k - 1]) upV += v[k] || 0; else if (c[k] < c[k - 1]) dnV += v[k] || 0; }
  const udRatio = dnV > 0 ? upV / dnV : null;
  const avgV = (a, b) => { let s = 0, q = 0; for (let k = Math.max(0, i - b + 1); k <= i - a; k++) { s += v[k] || 0; q++; } return q ? s / q : null; };
  const v20 = avgV(0, 20), v50 = avgV(0, 50);
  const chg20 = i >= 20 ? pct(c[i], c[i - 20]) : null;
  const pvDiv = num(chg20) && num(v20) && num(v50) && v50 > 0
    ? (chg20 > 5 && v20 < 0.8 * v50 ? "rally_on_falling_volume" : chg20 < -5 && v20 < 0.8 * v50 ? "decline_on_falling_volume" : null) : null;
  const div = ctx.divisor || 1;
  let tv = 0, tvUsd = 0, tq = 0;
  for (let k = Math.max(0, i - 19); k <= i; k++) {
    const val = (c[k] / div) * (v[k] || 0);
    tv += val; tvUsd += c[k] > 0 ? val * (usdClose[k] / c[k]) * div : 0; tq++;
  }
  const s50 = sma(c, 50), s200 = sma(c, 200);
  const dayState = {
    aboveSma50: num(s50[i]) ? c[i] > s50[i] : null, aboveSma200: num(s200[i]) ? c[i] > s200[i] : null,
    list: dailyListReadings(daily),
    above20: c[i] > e20[i], above50: c[i] > e50[i], above200: i >= 199 && c[i] > e200[i],
    ema20: r4(e20[i]), ema50: r4(e50[i]), ema200: i >= 199 ? r4(e200[i]) : null,
    priceCross50: cross(c, e50), priceCross200: i >= 200 ? cross(c, e200) : null,
    goldenCross: i >= 200 ? cross(e50, e200) : null,
    high52: r4(hi52[i]), low52: r4(lo52[i]),
    pctFromHigh52: r2(pct(c[i], hi52[i])), pctFromLow52: r2(pct(c[i], lo52[i])),
    atHigh52: i >= 251 && c[i] >= hi52[i], atLow52: i >= 251 && c[i] <= lo52[i],
    nearHigh52: num(hi52[i]) && c[i] >= hi52[i] * 0.95,
    newHigh20: i >= 20 && c[i] > Math.max(...c.slice(i - 20, i)), newLow20: i >= 20 && c[i] < Math.min(...c.slice(i - 20, i)),
    newHigh63: i >= 63 && c[i] > Math.max(...c.slice(i - 63, i)), newLow63: i >= 63 && c[i] < Math.min(...c.slice(i - 63, i)),
    ath: num(ath) && ath > -Infinity ? r4(Math.max(ath, c[i])) : null, atl: atl < Infinity ? r4(Math.min(atl, c[i])) : null,
    athBreak: ath > -Infinity && c[i] > ath, atlBreak: atl < Infinity && c[i] < atl,
    pctFromAth: ath > -Infinity ? r2(pct(c[i], Math.max(ath, c[i]))) : null,
    volRatio: tfs.D.volRatio[i] != null ? r2(tfs.D.volRatio[i]) : null,
    unusualVolume: (tfs.D.volRatio[i] || 0) >= m.signals.unusualVolume,
    breakoutVolume: tfs.D.breakout[i] && (tfs.D.volRatio[i] || 0) >= m.signals.breakoutVolume,
    udRatio: r2(udRatio),
    accumulation: udRatio != null && udRatio >= m.signals.accumulationRatio,
    distribution: udRatio != null && udRatio <= m.signals.distributionRatio,
    pvDivergence: pvDiv,
    tradedValue20: tq ? Math.round(tv / tq) : null, tradedValue20Usd: tq ? Math.round(tvUsd / tq) : null,
  };

  // --- RSC against every benchmark, daily + weekly + monthly ---
  const rscOut = {};
  for (const [bk, bser] of Object.entries(bench || {})) {
    if (!bser) continue;
    const own = bk === "region" || bk === "global" ? usdClose : ccClose;
    const per = {};
    for (const tf of ["D", "W", "M"]) {
      const a = analyzeRsc(daily.time, own, bser, tf, m);
      if (!a) continue;
      per[tf] = { last: a.last, rising: a.rising, falling: a.falling, atHigh: a.atHigh, atLow: a.atLow, turnUp: a.turnUp, turnDown: a.turnDown, chg: a.chg, ...(a.ext ? { x: a.ext } : {}) };
      if (tf === "W") {
        // price vs RSC divergence on the weekly
        const W = tfs.W, k = W.n - 1;
        const vv = a.value, j = vv.length - 1;
        const rHi = Math.max(...vv.slice(Math.max(0, j - 51), j + 1)), rLo = Math.min(...vv.slice(Math.max(0, j - 51), j + 1));
        per.W.divergence = W.c[k] >= W.hiN[k] && vv[j] < rHi * 0.97 ? "bearish" : W.c[k] <= W.loN[k] && vv[j] > rLo * 1.03 ? "bullish" : null;
      }
    }
    rscOut[bk] = per;
  }

  // --- multi-indicator agreement (daily) ---
  const DS = tfState.D || {};
  const bullList = [], bearList = [];
  const vote = (cond, name, bear) => { if (cond === true) bullList.push(name); else if (bear === true) bearList.push(name); };
  vote(dayState.above50, "Price above 50-day EMA", !dayState.above50);
  vote(c[i] > e200[i] && i >= 199, "Price above 200-day EMA", i >= 199 && c[i] < e200[i]);
  vote(e50[i] > e200[i] && i >= 199, "50-day EMA above 200-day", i >= 199 && e50[i] < e200[i]);
  vote(DS.macd === "bull", "MACD above signal", DS.macd === "bear");
  vote(DS.rsi > 50, "RSI above 50", DS.rsi < 50);
  vote(DS.mma === "bull" || DS.mma === "above", "Short MMA above long MMA", DS.mma === "bear" || DS.mma === "below");
  const rc = rscOut.country?.D;
  if (rc) vote(rc.rising, "RSC vs country rising", rc.falling);
  const agreement = bullList.length >= 6 ? "strong_bull" : bearList.length >= 6 ? "strong_bear"
    : bullList.length >= 2 && bearList.length >= 2 ? "conflict" : bullList.length > bearList.length ? "bull" : "bear";

  // --- early-stage classification (weekly) ---
  const stage = classifyStage(tfs, tfState, rscOut, m);

  // --- timeframe shift ---
  const mm = (s) => (s === "bull" || s === "above" ? "bull" : s === "bear" || s === "below" ? "bear" : "mixed");
  const tfm = { D: mm(tfState.D?.mma), W: mm(tfState.W?.mma), M: mm(tfState.M?.mma) };
  let tfShift = null;
  if (tfm.D === "bull" && tfm.W !== "bull") tfShift = "Daily bullish ahead of weekly";
  else if (tfm.D === "bear" && tfm.W === "bull") tfShift = "Daily turned bearish inside a weekly uptrend";
  else if (tfm.W === "bull" && tfm.M !== "bull") tfShift = "Weekly bullish ahead of monthly";
  else if (tfm.W === "bear" && tfm.M === "bull") tfShift = "Weekly turned bearish inside a monthly uptrend";

  // --- Weinstein stage and Mansfield RS (weekly) against the country index and the country-sector index ---
  let wein = null;
  try {
    wein = packWeinstein(weinstein(daily, bench?.country, bench?.countrySector, {
      weekly: tfs.W.b, marketWeekly: benchWeekly(bench?.country), sectorWeekly: benchWeekly(bench?.countrySector),
    }));
  } catch { wein = null; }

  const snapshot = {
    asOf: daily.time[i], bars: n, close: r4(c[i]), closeUsd: r4(usdClose[i]),
    ret, retUsd, tf: tfState, day: dayState, rsc: rscOut,
    agreement, bullSignals: bullList, bearSignals: bearList,
    stage, mmaTf: tfm, tfShift, wein,
  };
  return { snapshot, tfs, dayEma: { e20, e50, e200, hi52, lo52 } };
}

// weekly candles of a benchmark, built once per benchmark series (the nightly run reads one index for thousands of
// stocks; the pipeline wraps the same close array in a new object per stock, so the array is the cache key)
const WEEKLY = new WeakMap();
function benchWeekly(bser) {
  if (!bser?.time?.length || !bser.close || typeof bser.close !== "object") return null;
  let w = WEEKLY.get(bser.close);
  if (!w || w.src !== bser.time) { w = weeklyOf(bser); w.src = bser.time; WEEKLY.set(bser.close, w); }
  return w;
}

function lastIndexBeforeYear(times, year) {
  const k = lowerBound(times, `${year}-01-01`) - 1;
  return k >= 0 ? k : null;
}

export const STAGES = [
  { id: 0, key: "downtrend", label: "Downtrend" },
  { id: 1, key: "slowing", label: "Slowing decline" },
  { id: 2, key: "consolidation", label: "Consolidation" },
  { id: 3, key: "compression", label: "MMA compression" },
  { id: 4, key: "rsc_turn", label: "RSC turn" },
  { id: 5, key: "breakout", label: "Breakout" },
  { id: 6, key: "volume_confirmed", label: "Volume-confirmed breakout" },
  { id: 7, key: "uptrend", label: "Established uptrend" },
];

function classifyStage(tfs, st, rscOut, m) {
  const W = tfs.W, k = W.n - 1, ws = st.W || {}, ds = st.D || {};
  const ev = [];
  if (k < 20) return { id: null, key: "insufficient", label: "Not enough history", evidence: [] };
  const roc = (j) => (j - 13 >= 0 ? pct(W.c[j], W.c[j - 13]) : null);
  const downtrend = ws.mma === "bear" || (W.c[k] < W.trendE[k] && slopeSign(W.trendE, k, 4) < 0);
  const slowing = downtrend && num(roc(k)) && num(roc(k - 4)) && roc(k) > roc(k - 4) && W.r1[k] > W.r1[k - 4];
  const consolidation = !!ws.consolidation;
  const compression = !!ws.compression;
  const rw = rscOut.country?.W;
  const rscTurn = !!(rw && (rw.turnUp || (rw.rising && rscOut.country?.M?.falling)));
  const breakout = !!(ws.breakoutRecent || ds.breakoutRecent || ws.postConsBreak);
  const volConfirm = breakout && ((tfs.D.volRatio.slice(-5).some((x) => (x || 0) >= m.signals.breakoutVolume)) || (ws.volRatio || 0) >= m.signals.breakoutVolume);
  const established = (ws.bullBars || 0) >= 8;
  let id;
  if (established) { id = 7; ev.push(`Weekly MMA bullish for ${ws.bullBars} weeks`); }
  else if (volConfirm) { id = 6; ev.push("Breakout within the last 5 sessions on volume >= 1.5x its 50-bar average"); }
  else if (breakout) { id = 5; ev.push("Close above the prior consolidation range"); }
  else if (rscTurn && (compression || consolidation)) { id = 4; ev.push("Weekly RSC vs country turned up while price is basing"); }
  else if (compression) { id = 3; ev.push(`Weekly short-MMA spread ${ws.shortSpread}%`); }
  else if (consolidation) { id = 2; ev.push("20-week range within 4 ATRs"); }
  else if (slowing) { id = 1; ev.push("13-week rate of change improving with RSI rising"); }
  else if (downtrend) { id = 0; ev.push("Weekly MMA bearish or price below a falling trend EMA"); }
  else if (W.c[k] > W.trendE[k]) return { id: null, key: "uptrend_unaligned", label: "Rising, MMA not yet aligned", evidence: ["Price above its weekly trend EMA without a full bullish MMA fan"], flags: { downtrend, slowing, consolidation, compression, rscTurn, breakout, volConfirm, established } };
  else return { id: null, key: "none", label: "No stage (trend not defined)", evidence: [], flags: { downtrend, slowing, consolidation, compression, rscTurn, breakout, volConfirm, established } };
  const s = STAGES[id];
  return { id, key: s.key, label: s.label, evidence: ev, flags: { downtrend, slowing, consolidation, compression, rscTurn, breakout, volConfirm, established } };
}

/**
 * Historical events for the inflection database / backtester.
 * Returns [{type, tf, date, entryDate, fwd:{1M,3M,6M,12M}, excess:{...}, mfe, mae}]
 * bench: {time, close} in the same currency as daily.close (country index, local)
 */
export function detectEvents(analysis, daily, benchCountry, ccClose, m = METHODOLOGY) {
  const { tfs } = analysis;
  const out = [];
  const D = tfs.D, W = tfs.W, c = daily.close;
  // Each type has a cooldown (in its own bars) so one choppy stretch does not
  // produce a cluster of near-identical events that would dominate a backtest.
  const COOLDOWN = { D: 20, W: 8 };
  const lastAt = new Map();
  const push = (type, tf, date, bar) => {
    const k = lastAt.get(type);
    if (k != null && bar - k < COOLDOWN[tf]) return;
    lastAt.set(type, bar);
    out.push({ type, tf, date });
  };
  // daily events
  const hi = rollingMax(c, 252);
  const e50 = ema(c, 50), e200 = ema(c, 200);
  for (let i = 252; i < D.n; i++) {
    if (c[i] > hi[i - 1]) push("high52_break", "D", daily.time[i], i);
    if (D.breakout[i]) push((D.volRatio[i] || 0) >= m.signals.breakoutVolume ? "breakout_volume" : "breakout_consolidation", "D", daily.time[i], i);
    if (D.r1[i] > 30 && D.r1[i - 1] <= 30) push("rsi_oversold_exit", "D", daily.time[i], i);
    if (e50[i] > e200[i] && e50[i - 1] <= e200[i - 1]) push("golden_cross", "D", daily.time[i], i);
  }
  // weekly events
  for (let k = 60; k < W.n; k++) {
    const st = W.states[k], p = W.states[k - 1];
    if (st && p && st.bull && !p.bull) push("mma_bull_align", "W", W.b.time[k], k);
    if (st && p && st.bear && !p.bear) push("mma_bear_align", "W", W.b.time[k], k);
    if (compressionAt(W, k, m) && !compressionAt(W, k - 1, m)) push("mma_compression", "W", W.b.time[k], k);
  }
  if (benchCountry && benchCountry.time?.length) {
    const r = analyzeRsc(daily.time, ccClose, benchCountry, "W", m);
    if (r) {
      const e = r.ema;
      for (let k = 10; k < e.length; k++) {
        const s0 = slopeSign(e, k, 1);
        const prev = Array.from({ length: 8 }, (_, j) => slopeSign(e, k - 1 - j, 1));
        if (s0 > 0 && prev.filter((x) => x < 0).length >= 7) push("rsc_turn_up", "W", r.time[k], k);
        if (s0 < 0 && prev.filter((x) => x > 0).length >= 7) push("rsc_turn_down", "W", r.time[k], k);
      }
    }
  }
  return withForwardReturns(out, daily, benchCountry, ccClose, m);
}

/** Attach forward performance. Entry = close of the session AFTER the event date. */
export function withForwardReturns(events, daily, bench, ccClose, m = METHODOLOGY) {
  const t = daily.time, c = daily.close, n = t.length;
  const bt = bench?.time || [], bc = bench?.close || [];
  const benchAt = (d) => { const j = lowerBound(bt, d); const k = j < bt.length && bt[j] === d ? j : j - 1; return k >= 0 ? bc[k] : null; };
  const ex = m.events.excursionBars;
  for (const e of events) {
    const di = lowerBound(t, e.date);
    const j = (di < n && t[di] === e.date ? di : di - 1) + 1;
    e.fwd = {}; e.excess = {};
    if (j <= 0 || j >= n) { e.entryDate = null; continue; }
    e.entryDate = t[j];
    for (const [h, bars] of Object.entries(m.events.horizons)) {
      if (j + bars >= n) { e.fwd[h] = null; e.excess[h] = null; continue; }
      const r = (c[j + bars] / c[j] - 1) * 100;
      e.fwd[h] = r2(r);
      const b0 = benchAt(t[j]), b1 = benchAt(t[j + bars]);
      // stock in country currency vs the country index, same dates
      const rcc = ccClose ? (ccClose[j + bars] / ccClose[j] - 1) * 100 : r;
      e.excess[h] = num(b0) && num(b1) && b0 > 0 ? r2(rcc - (b1 / b0 - 1) * 100) : null;
    }
    if (j + 1 < n) {
      let mx = -Infinity, mn = Infinity;
      for (let k = j + 1; k <= Math.min(n - 1, j + ex); k++) { const hh = daily.high[k], lw = daily.low[k]; if (hh > mx) mx = hh; if (lw < mn) mn = lw; }
      e.mfe = r2((mx / c[j] - 1) * 100); e.mae = r2((mn / c[j] - 1) * 100);
      e.complete = j + ex < n;
    }
  }
  return events;
}

export const EVENT_LABEL = {
  high52_break: "New 52-week high", breakout_consolidation: "Breakout from consolidation", breakout_volume: "Breakout on volume",
  rsi_oversold_exit: "RSI back above 30", golden_cross: "Golden cross (50/200 EMA)", mma_bull_align: "Weekly MMA turns bullish",
  mma_bear_align: "Weekly MMA turns bearish", mma_compression: "Weekly MMA compression", rsc_turn_up: "Weekly RSC turns up",
  rsc_turn_down: "Weekly RSC turns down", ww_turn_up: "WW weight turns up from a low", ww_turn_down: "WW weight turns down from a high",
};
