// Weinstein Stage Analysis and Mansfield Relative Strength (owner's guide, Dec 2026:
// "Weinstein Stage & Mansfield Relative Strength Guide").
//
// Everything is computed on WEEKLY candles (the daily bars aggregated by calendar
// week, each candle stamped with its last session, which is the Friday close in a
// normal week). Nothing at week i uses a later week:
//   - base resistance / support are the highest high / lowest low of the PREVIOUS
//     `baseWeeks` weeks (the current week never sets its own breakout level);
//   - the volume average a breakout is compared with ends the week before.
// Asset and benchmark are joined on the calendar week before any ratio is taken.
//
// Stage (30-week SMA, slope over `slopeWeeks` weeks, flat band +/- flatBand):
//   2 Advancing  close above a rising SMA
//   4 Declining  close below a falling SMA
//   1 Basing     SMA flat AND the close 30 weeks ago was below the SMA then (a prior decline)
//   3 Topping    everything else (flat after an advance, or price and SMA disagreeing)
// Mansfield RS: RP = asset / benchmark x 100, MRS = (RP / SMA52(RP) - 1) x 100.
// Stage 2A breakout: Stage 2, close crosses above base resistance this week, MRS > 0 and
// rising, volume >= 1.5x the previous 10-week average.
// Stage 2B pullback: Stage 2 for the 3 previous weeks and now, SMA rising, the week's low
// within 3% of the SMA with the close above it, the previous (pullback) week on volume
// below its 10-week average, a bullish weekly close (close > open and > last week), MRS > 0.
// These are rules read off stored prices: descriptions of the chart, never a forecast.

import { aggregate, sma } from "./indicators.js";

const num = (v) => typeof v === "number" && Number.isFinite(v);
const r2 = (v) => (num(v) ? Math.round(v * 100) / 100 : null);
const r4 = (v) => (num(v) ? Math.round(v * 1e4) / 1e4 : null);

export const WEINSTEIN_DEFAULTS = {
  smaWeeks: 30, rsWeeks: 52, baseWeeks: 12, slopeWeeks: 4,
  flatBand: 0.005, pullbackBand: 0.03, breakoutVolume: 1.5, volWeeks: 10,
  marketGate: "s12", // "s12" = broad market in Stage 1 or 2 (ranking protocol); "not4" = market not in Stage 4
};

export const STAGE_INFO = {
  1: { label: "Stage 1", name: "Basing (accumulation)", action: "Watchlist only; wait for the breakout.", kind: "a" },
  2: { label: "Stage 2", name: "Advancing (markup)", action: "Buy the breakout or a Stage 2B pullback.", kind: "g" },
  3: { label: "Stage 3", name: "Topping (distribution)", action: "Tighten stops; take partial profits.", kind: "a" },
  4: { label: "Stage 4", name: "Declining (markdown)", action: "Exit longs; rallies into a falling average fail.", kind: "r" },
};

export const REGIMES = {
  leader: { label: "Stage 2 Leader", kind: "g", text: "Core long candidate: confirmed institutional leadership; breakouts and Stage 2B pullbacks." },
  lagging: { label: "Stage 2 Lagging", kind: "a", text: "Divergence warning: rising mostly with the market (beta); vulnerable to an early rollover." },
  s1div: { label: "Stage 1 RS Divergence", kind: "g", text: "Early accumulation: holding up while the market weakens; top of the watchlist for a Stage 2 breakout." },
  s1: { label: "Stage 1 Base", kind: "a", text: "Basing; relative strength not yet improving. Watchlist only." },
  s3dist: { label: "Stage 3 Distribution", kind: "r", text: "Profit protection: trail stops beneath swing lows; no new long entries." },
  s3: { label: "Stage 3 Topping", kind: "a", text: "Topping; relative strength not yet rolling over. Tighten stops." },
  s4lag: { label: "Stage 4 Laggard", kind: "r", text: "Structural underperformer in markdown: avoid longs (short candidate in the guide's terms)." },
  s4: { label: "Stage 4 Decline", kind: "r", text: "Declining below a falling average. Avoid longs." },
};

/** Regime from the matrix in the guide (section 3): stage + Mansfield RS level and slope. */
export function regimeOf(stage, mrs, mrsSlope) {
  if (!stage) return null;
  if (stage === 2) return num(mrs) && mrs > 0 && num(mrsSlope) && mrsSlope > 0 ? "leader" : "lagging";
  if (stage === 1) return num(mrsSlope) && mrsSlope > 0 ? "s1div" : "s1";
  if (stage === 3) return num(mrsSlope) && mrsSlope < 0 ? "s3dist" : "s3";
  return num(mrs) && mrs < 0 && num(mrsSlope) && mrsSlope < 0 ? "s4lag" : "s4";
}

/** Weekly candles from daily bars ({time, open?, high?, low?, close, volume?}). Close-only series get high = low = close. */
export function weeklyOf(daily) {
  if (!daily?.time?.length) return { time: [], open: [], high: [], low: [], close: [], volume: [], key: [] };
  const c = daily.close;
  const b = { time: daily.time, open: daily.open || c, high: daily.high || c, low: daily.low || c, close: c, volume: daily.volume || null };
  const w = aggregate(b, "W");
  if (!daily.volume) w.volume = w.volume.map(() => null);
  return w;
}

/** Per-week stage arrays for one instrument. */
export function stageSeries(w, o = WEINSTEIN_DEFAULTS) {
  const n = w.close.length, c = w.close;
  const ma = sma(c, o.smaWeeks);
  const slope = new Array(n).fill(null), stage = new Array(n).fill(null);
  const res = new Array(n).fill(null), sup = new Array(n).fill(null), relVol = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    // base boundaries: previous baseWeeks weeks only (at least 4 of them)
    if (i >= 4) {
      let hi = -Infinity, lo = Infinity;
      for (let k = Math.max(0, i - o.baseWeeks); k < i; k++) { if (w.high[k] > hi) hi = w.high[k]; if (w.low[k] < lo) lo = w.low[k]; }
      res[i] = hi; sup[i] = lo;
    }
    if (i >= o.volWeeks) {
      let s = 0, q = 0;
      for (let k = i - o.volWeeks; k < i; k++) if (num(w.volume[k])) { s += w.volume[k]; q++; }
      const avg = q === o.volWeeks ? s / q : null;
      relVol[i] = num(avg) && avg > 0 && num(w.volume[i]) ? w.volume[i] / avg : null;
    }
    const j = i - o.slopeWeeks;
    if (!num(ma[i]) || j < 0 || !num(ma[j]) || ma[j] === 0) continue;
    slope[i] = (ma[i] - ma[j]) / ma[j];
    const above = c[i] > ma[i], below = c[i] < ma[i];
    const rising = slope[i] > o.flatBand, falling = slope[i] < -o.flatBand, flat = !rising && !falling;
    const p = i - o.smaWeeks;
    if (above && rising) stage[i] = 2;
    else if (below && falling) stage[i] = 4;
    else if (flat && p >= 0 && num(ma[p]) && c[p] < ma[p]) stage[i] = 1;
    else stage[i] = 3;
  }
  return { sma: ma, slope, stage, res, sup, relVol };
}

/**
 * Mansfield RS of weekly candles `w` against benchmark weekly candles `bw`, joined on the calendar week.
 * Returns {mrs, rp} aligned to w's weeks (null where the benchmark has no week).
 */
export function mansfieldSeries(w, bw, o = WEINSTEIN_DEFAULTS) {
  const n = w.close.length, mrs = new Array(n).fill(null), rp = new Array(n).fill(null);
  if (!bw?.key?.length) return { mrs, rp };
  const bmap = new Map(bw.key.map((k, i) => [k, bw.close[i]]));
  const idx = [], vals = [];
  for (let i = 0; i < n; i++) {
    const b = bmap.get(w.key[i]);
    if (num(b) && b > 0 && num(w.close[i])) { idx.push(i); vals.push((w.close[i] / b) * 100); }
  }
  const base = sma(vals, o.rsWeeks);
  for (let k = 0; k < idx.length; k++) {
    rp[idx[k]] = vals[k];
    if (num(base[k]) && base[k] > 0) mrs[idx[k]] = (vals[k] / base[k] - 1) * 100;
  }
  return { mrs, rp };
}

/** Change of a series over `n` weeks (x[i] - x[i-n]); null when either end is missing. */
export function slopeOver(xs, n) {
  return xs.map((v, i) => (i >= n && num(v) && num(xs[i - n]) ? v - xs[i - n] : null));
}

/** Stage 2A breakouts and Stage 2B pullbacks, week by week. */
export function signalSeries(w, st, mrs, mrsSlope, o = WEINSTEIN_DEFAULTS) {
  const n = w.close.length, s2a = new Array(n).fill(false), s2b = new Array(n).fill(false);
  for (let i = 1; i < n; i++) {
    const c = w.close[i], rsOk = num(mrs[i]) && mrs[i] > 0;
    if (st.stage[i] === 2 && num(st.res[i]) && num(st.res[i - 1]) && c > st.res[i] && w.close[i - 1] <= st.res[i - 1]
      && rsOk && num(mrsSlope[i]) && mrsSlope[i] > 0 && num(st.relVol[i]) && st.relVol[i] >= o.breakoutVolume) s2a[i] = true;
    if (i >= 3 && st.stage[i] === 2 && st.stage[i - 1] === 2 && st.stage[i - 2] === 2 && st.stage[i - 3] === 2 && num(st.sma[i]) && st.sma[i] > 0
      && st.slope[i] > o.flatBand && (w.low[i] - st.sma[i]) / st.sma[i] <= o.pullbackBand && c > st.sma[i]
      && c > w.open[i] && c > w.close[i - 1] && num(st.relVol[i - 1]) && st.relVol[i - 1] < 1 && rsOk) s2b[i] = true;
  }
  return { s2a, s2b };
}

/** Index where the current stage began (the first week of the latest unbroken run). */
function stageStart(stage, i) {
  let k = i;
  while (k > 0 && stage[k - 1] === stage[i]) k--;
  return k;
}

/**
 * Full analysis of one instrument against its broad market and its sector index.
 * daily: {time, open, high, low, close, volume}; market / sector: {time, close} (daily) or null.
 * opts.weekly / marketWeekly / sectorWeekly: pre-aggregated weekly candles (saves work in the nightly run).
 */
export function weinstein(daily, market, sector, opts = {}) {
  const o = { ...WEINSTEIN_DEFAULTS, ...(opts.params || {}) };
  const w = opts.weekly || weeklyOf(daily);
  const n = w.close.length;
  if (n < o.smaWeeks + o.slopeWeeks) return { w, n, enough: false, params: o };
  const st = stageSeries(w, o);
  const mw = market ? (opts.marketWeekly || weeklyOf(market)) : null;
  const sw = sector ? (opts.sectorWeekly || weeklyOf(sector)) : null;
  // Mansfield RS may need the asset in another currency than its stage (a benchmark quoted in USD): rsWeeklyM / rsWeeklyS
  const vsM = mansfieldSeries(opts.rsWeeklyM || w, opts.rsMarketWeekly || mw, o), vsS = mansfieldSeries(opts.rsWeeklyS || w, opts.rsSectorWeekly || sw, o);
  const dM = slopeOver(vsM.mrs, o.slopeWeeks), dS = slopeOver(vsS.mrs, o.slopeWeeks);
  const sig = signalSeries(w, st, vsM.mrs, dM, o);
  const regime = st.stage.map((s, i) => regimeOf(s, vsM.mrs[i], dM[i]));
  // the market and the sector index: their own stage, and the sector's Mansfield RS against the market
  const mSt = mw && mw.close.length >= o.smaWeeks + o.slopeWeeks ? stageSeries(mw, o) : null;
  const sSt = sw && sw.close.length >= o.smaWeeks + o.slopeWeeks ? stageSeries(sw, o) : null;
  const sVsM = sw && mw ? mansfieldSeries(sw, mw, o) : null;
  const sDM = sVsM ? slopeOver(sVsM.mrs, o.slopeWeeks) : null;
  const atKey = (ww, arr, k) => { if (!ww || !arr) return null; const j = ww.key.lastIndexOf(k); return j >= 0 ? arr[j] : null; };
  const i = n - 1, k = w.key[i];
  const mktStage = atKey(mw, mSt?.stage, k) ?? (mSt ? mSt.stage[mSt.stage.length - 1] : null);
  const secStage = atKey(sw, sSt?.stage, k) ?? (sSt ? sSt.stage[sSt.stage.length - 1] : null);
  const secMrs = atKey(sw, sVsM?.mrs, k), secMrsSlope = atKey(sw, sDM, k);
  const top = topDown({ mktStage, secStage, secMrs, secMrsSlope, stage: st.stage[i], mrsM: vsM.mrs[i], mrsMSlope: dM[i], mrsS: vsS.mrs[i], mrsSSlope: dS[i], hasSector: !!sw }, o);
  const lastOf = (arr) => { for (let j = n - 1; j >= Math.max(0, n - 52); j--) if (arr[j]) return j; return -1; };
  const j2a = lastOf(sig.s2a), j2b = lastOf(sig.s2b);
  const events = [];
  for (let j = 0; j < n; j++) { if (sig.s2a[j]) events.push({ time: w.time[j], type: "2A" }); if (sig.s2b[j]) events.push({ time: w.time[j], type: "2B" }); }
  const since = st.stage[i] ? w.time[stageStart(st.stage, i)] : null;
  const last = {
    asOf: w.time[i], close: w.close[i], stage: st.stage[i], since, regime: regime[i],
    sma: st.sma[i], smaSlopePct: num(st.slope[i]) ? st.slope[i] * 100 : null,
    pctFromSma: num(st.sma[i]) && st.sma[i] > 0 ? (w.close[i] / st.sma[i] - 1) * 100 : null,
    resistance: st.res[i], support: st.sup[i], relVol: st.relVol[i],
    mrsM: vsM.mrs[i], mrsMSlope: dM[i], mrsS: vsS.mrs[i], mrsSSlope: dS[i],
    mktStage, secStage, secMrs, secMrsSlope,
    s2a: sig.s2a[i], s2b: sig.s2b[i],
    weeksSince2A: j2a >= 0 ? i - j2a : null, weeksSince2B: j2b >= 0 ? i - j2b : null,
    crossUp: num(vsM.mrs[i]) && num(vsM.mrs[i - 1]) && vsM.mrs[i] > 0 && vsM.mrs[i - 1] <= 0,
    ...top,
  };
  return { w, n, enough: true, params: o, st, mrsM: vsM.mrs, mrsS: vsS.mrs, rpM: vsM.rp, dM, dS, sig, regime, events, mw, sw, mSt, sSt, secMrsSeries: sVsM?.mrs || null, last };
}

/**
 * Top-down 3-tier hierarchy (guide, tweak 1 and section 8):
 *  market gate  broad market in Stage 1 or 2 ("s12", the ranking protocol) or simply not in Stage 4 ("not4");
 *  sector       Stage 2 with Mansfield RS against the market above zero and rising;
 *  stock        Stage 2, Mansfield RS against the market above zero and rising, and above zero against its sector.
 * Leadership score = 0.6 x stock-vs-market MRS + 0.4 x sector-vs-market MRS.
 */
export function topDown(x, o = WEINSTEIN_DEFAULTS) {
  const marketOk = x.mktStage == null ? null : o.marketGate === "not4" ? x.mktStage !== 4 : x.mktStage === 1 || x.mktStage === 2;
  const sectorOk = !x.hasSector ? null : x.secStage === 2 && num(x.secMrs) && x.secMrs > 0 && num(x.secMrsSlope) && x.secMrsSlope > 0;
  const stockOk = x.stage === 2 && num(x.mrsM) && x.mrsM > 0 && num(x.mrsMSlope) && x.mrsMSlope > 0 && (!x.hasSector || (num(x.mrsS) && x.mrsS > 0));
  const score = num(x.mrsM) ? 0.6 * x.mrsM + 0.4 * (num(x.secMrs) ? x.secMrs : 0) : null;
  return { marketOk, sectorOk, stockOk, aligned: marketOk === true && sectorOk === true && stockOk, score };
}

/** Compact form stored in the nightly snapshot (snap.wein). */
export function packWeinstein(res) {
  if (!res?.enough) return null;
  const L = res.last;
  return {
    asOf: L.asOf, st: L.stage, since: L.since, reg: L.regime,
    sma: r4(L.sma), slp: r2(L.smaSlopePct), fromSma: r2(L.pctFromSma), res: r4(L.resistance), rv: r2(L.relVol),
    mrsM: r2(L.mrsM), dM: r2(L.mrsMSlope), mrsS: r2(L.mrsS), dS: r2(L.mrsSSlope),
    mkt: L.mktStage, sec: L.secStage, secM: r2(L.secMrs), secD: r2(L.secMrsSlope),
    s2a: L.s2a, s2b: L.s2b, w2a: L.weeksSince2A, w2b: L.weeksSince2B, xUp: L.crossUp,
    mOk: L.marketOk, sOk: L.sectorOk, kOk: L.stockOk, ok: L.aligned, score: r2(L.score),
  };
}
