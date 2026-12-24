// More ready-made scans (tracker 17.3-03) and screens as links (3.2-04). Every condition is an ordinary screen field, so each scan can be opened,
// changed and saved like one you built. Names say what is true today, not what will happen.
import { FIELD, OPS } from "./fields.js";
const T = (field) => ({ field, op: "is true" }), is = (field, value) => ({ field, op: "is", value });
const ge = (field, value) => ({ field, op: ">=", value }), le = (field, value) => ({ field, op: "<=", value });
const S = (name, ...conditions) => ({ name, conditions });

export const MORE_SCANS = [
  // price
  S("Up 5% or more today", ge("ret1D", 5)), S("Down 5% or more today", le("ret1D", -5)), S("Up 10% or more this week", ge("ret1W", 10)), S("Down 10% or more this week", le("ret1W", -10)),
  S("Up 25% or more in a month", ge("ret1M", 25)), S("Doubled in a year", ge("ret12M", 100)), S("Halved in a year", le("ret12M", -50)), S("Up in every period from 1 week to 1 year", ge("ret1W", 0.01), ge("ret1M", 0.01), ge("ret3M", 0.01), ge("ret6M", 0.01), ge("ret12M", 0.01)),
  S("Down in every period from 1 week to 1 year", le("ret1W", -0.01), le("ret1M", -0.01), le("ret3M", -0.01), le("ret6M", -0.01), le("ret12M", -0.01)), S("Within 5% of the 52-week high", ge("pctFromHigh52", -5)), S("Within 5% of the 52-week low", le("pctFromLow52", 5)),
  S("50% or more below the all-time high", le("pctFromAth", -50)), S("New 20-day high", T("newHigh20")), S("New 63-day high", T("newHigh63")), S("New 20-day low", T("newLow20")), S("New 63-day low", T("newLow63")), S("All-time low break", T("atlBreak")),
  S("Pullback in a strong year", ge("ret12M", 30), le("ret1M", -5)), S("Weak year, strong month", le("ret12M", -20), ge("ret1M", 10)),
  // momentum
  S("RSI above 70 (daily)", ge("rsiD", 70)), S("RSI below 30 (daily)", le("rsiD", 30)), S("RSI above 60 on daily, weekly and monthly", ge("rsiD", 60), ge("rsiW", 60), ge("rsiM", 60)), S("RSI below 40 on daily, weekly and monthly", le("rsiD", 40), le("rsiW", 40), le("rsiM", 40)),
  S("Bullish RSI divergence (daily)", is("rsiDivergenceD", "bullish")), S("Bearish RSI divergence (daily)", is("rsiDivergenceD", "bearish")), S("Bullish RSI divergence (weekly)", is("rsiDivergenceW", "bullish")), S("Bearish RSI divergence (weekly)", is("rsiDivergenceW", "bearish")),
  S("MACD crossed up (daily)", is("macdCrossD", "bull")), S("MACD crossed down (daily)", is("macdCrossD", "bear")), S("MACD crossed up (weekly)", is("macdCrossW", "bull")), S("MACD crossed down (weekly)", is("macdCrossW", "bear")), S("KST crossed up (weekly)", is("kstCrossW", "bull")), S("KST crossed up (monthly)", is("kstCrossM", "bull")),
  // trend
  S("Bullish averages on daily, weekly and monthly", T("mmaBullD"), T("mmaBullW"), T("mmaBullM")), S("Bearish averages on daily, weekly and monthly", T("mmaBearD"), T("mmaBearW"), T("mmaBearM")), S("Averages just turned bullish (weekly)", T("mmaNewBullW")), S("Averages just turned bullish (monthly)", T("mmaNewBullM")),
  S("Averages squeezed together (monthly)", T("compressionM")), S("Breakout from a base (monthly)", T("breakoutM")), S("Breakdown (weekly)", T("breakdownW")), S("Death cross (last 3 days)", is("goldenCross", "bear")), S("Weinstein Stage 2 leader", is("weinRegime", "Stage 2 Leader")), S("Weinstein Stage 2 breakout (2A)", T("weinBreakout2A")), S("Weinstein pullback in Stage 2 (2B)", T("weinPullback2B")),
  // volume, patterns
  S("Unusual volume today", T("unusualVolume")), S("Unusual volume on a falling price", T("unusualVolume"), le("ret1D", -2)), S("Distribution on volume", T("distribution")), S("Volume 3x the usual, price up", ge("volRatio", 3), ge("ret1D", 1)),
  S("Bullish candle pattern (daily)", T("candleBullD")), S("Bearish candle pattern (daily)", T("candleBearD")), S("Bullish candle pattern (weekly)", T("candleBullW")), S("Chart pattern broke upwards (daily)", T("chartPatternBreakUpD")), S("Chart pattern broke downwards (daily)", T("chartPatternBreakDownD")), S("Chart pattern broke upwards (weekly)", T("chartPatternBreakUpW")), S("Trend reversal down (weekly)", T("reversalDownW")),
  // relative strength
  S("Relative strength at a high vs the market (weekly)", T("rscHigh_country_W")), S("Relative strength at a low vs the market (weekly)", T("rscLow_country_W")), S("Relative strength just turned up (weekly)", T("rscTurnUp_country_W")), S("Beat the market by 10% in 3 months", ge("rscChg_country_3M", 10)), S("Lagged the market by 10% in 3 months", le("rscChg_country_3M", -10)),
  // fundamentals
  S("ROE above 20%, little debt", ge("roe", 20), le("debtToEquity", 0.5)), S("Sales and EPS both growing 20%", ge("revenueGrowthYoY", 20), ge("epsGrowthYoY", 20)), S("P/E below 15 with ROE above 15%", ge("pe", 0.01), le("pe", 15), ge("roe", 15)), S("Net margin above 20%", ge("netMargin", 20)), S("Free cash flow margin above 15%", ge("fcfMargin", 15)), S("Sales growth speeding up", ge("revenueGrowthAccel", 5), ge("revenueGrowthYoY", 10)), S("Loss making, debt above equity", le("netMargin", -0.01), ge("debtToEquity", 1)),
  S("Piotroski 7 or more, near a 52-week high", ge("piotroski", 7), ge("pctFromHigh52", -10)), S("Altman safe zone (3 or more)", ge("altmanZ", 3)), S("Promoter stake fell 2 points in the year (India)", le("promoterChgY", -2)), S("Pledge went up last quarter (India)", ge("pledgeChg", 1)), S("Result in the last 7 days (India)", le("resDays", 7)), S("Weak latest result (India)", le("resProfitYoY", -25), le("resDays", 100)),
  // where sales come from (US companies)
  S("More than half of sales in the US", ge("usRevPct", 50)), S("Under a quarter of sales in the US", le("usRevPct", 25)), S("A fifth or more of sales in China", ge("chinaRevPct", 20)), S("One product line is 80% of sales", ge("topProductPct", 80)),
  // scores
  S("Momentum score 70 or more", ge("momentum", 70)), S("Momentum score 30 or less", le("momentum", 30)), S("Fundamental score 80 or more", ge("scoreFund", 80)), S("Combined score 75 or more", ge("scoreCombined", 75)), S("Good business with rising momentum", ge("scoreFund", 65), ge("momentum", 65)), S("Good business, momentum still low", ge("scoreFund", 70), le("momentum", 35)),
  S("Technical and fundamental scores both 70 or more", ge("scoreTech", 70), ge("scoreFund", 70)), S("Good business, weak chart", ge("scoreFund", 70), le("scoreTech", 35)), S("Strong chart, weak business", ge("scoreTech", 70), le("scoreFund", 35)),
];

/** A screen as text for a link; only fields and operators the app knows survive reading it back. */
export const packScreen = (s) => JSON.stringify({ n: s.name || "", m: s.match === "any" ? "any" : "all", s: s.scope || {}, c: (s.conditions || []).filter((c) => c.field).map((c) => [c.field, c.op, c.value ?? null, c.value2 ?? null]) });
export function unpackScreen(text) {
  try {
    const j = JSON.parse(text), scope = {};
    for (const [k, v] of Object.entries(j.s || {})) if (/^[a-zA-Z]{1,24}$/.test(k) && (typeof v === "string" || (Array.isArray(v) && v.every((x) => typeof x === "string")))) scope[k] = v;
    const conditions = (Array.isArray(j.c) ? j.c : []).slice(0, 40).filter((c) => Array.isArray(c) && Object.hasOwn(FIELD, c[0]) && OPS[FIELD[c[0]].type]?.includes(c[1])).map(([field, op, value, value2]) => ({ field, op, ...(value != null ? { value } : {}), ...(value2 != null ? { value2 } : {}) }));
    return conditions.length ? { name: String(j.n || "").slice(0, 80), match: j.m === "any" ? "any" : "all", scope, conditions } : null;
  } catch { return null; }
}

/** The scans on the scores, by name (tracker 3.1-06): shown on the Pre-Built Screener's first tab and as a home widget. */
export const SCORE_SCANS = [
  { name: "Strong Momentum", why: "Momentum score 70 or more.", conditions: [{ field: "momentum", op: ">=", value: 70 }] },
  { name: "Weak Momentum", why: "Momentum score 30 or less.", conditions: [{ field: "momentum", op: "<=", value: 30 }] },
  { name: "Strong Business", why: "Fundamental score 75 or more.", conditions: [{ field: "scoreFund", op: ">=", value: 75 }] },
  { name: "Strong Chart", why: "Technical score 75 or more.", conditions: [{ field: "scoreTech", op: ">=", value: 75 }] },
  { name: "Strong On Both", why: "Combined score 75 or more, with fundamentals known.", conditions: [{ field: "scoreCombined", op: ">=", value: 75 }, { field: "scoreFund", op: ">=", value: 65 }] },
  { name: "Quality, Value And Momentum", why: "Good business, P/E of 25 or less, price rising.", conditions: [{ field: "scoreFund", op: ">=", value: 65 }, { field: "pe", op: "between", value: 0, value2: 25 }, { field: "momentum", op: ">=", value: 65 }] },
  { name: "Good Business, Price Weak", why: "Fundamental score 70 or more while momentum is 35 or less.", conditions: [{ field: "scoreFund", op: ">=", value: 70 }, { field: "momentum", op: "<=", value: 35 }] },
  { name: "Rising On Weak Numbers", why: "Momentum 70 or more with a fundamental score of 35 or less.", conditions: [{ field: "momentum", op: ">=", value: 70 }, { field: "scoreFund", op: "<=", value: 35 }] },
];
