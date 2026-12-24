// One registry of every screenable / displayable field. Screens, tables,
import { commonSubIndustry, COMMON_SUB_INDUSTRIES } from "./subIndustryCommon.js";
import { momentumScore, MOMENTUM_BANDS } from "./pillars.js";
import { ETI_CHARACTERISTICS } from "./eti.js";
import { confluence } from "./confluence.js";
import { RATING_LABELS, ratingOf } from "./technicalRating.js";
import { REGIMES } from "./weinstein.js";
// heatmap colouring, alerts and the natural-language parser all read fields
// through here, so a "3M return" means the same number everywhere.
//
// A ROW is { sec, snap, f, ww, glocom, score } -- security master, technical
// snapshot, fundamental metrics, weight-watcher trend, GLOCOM (when connected)
// and the AI setup score.

import { PATTERN_INFO } from "./patterns.js";
const g = (o, path) => path.split(".").reduce((x, k) => (x == null ? x : x[k]), o);

export const FIELD_GROUPS = ["Identity", "Returns", "Price levels", "Trend & MMA", "Technical rating", "Momentum", "Relative strength", "Weinstein stage", "Volatility", "Volume & liquidity", "Patterns", "Fundamentals", "Weight Watcher", "Scores", "GLOCOM", "IMB / ETI"];

const F = [];
const IDENT = new Set(["wbSector", "wbIndustry", "wbAlso", "wbSource", "symbol", "name", "country", "region", "classification", "sector", "industryGroup", "industry", "subIndustry", "gicsSector", "gicsIndustryGroup", "cap", "capUsd", "capInrCr", "capInrMn", "currency", "assetClass", "etfType"]);
// A row may carry `flat` (decoded screen row) instead of the full snapshot; a
// field then reads its precomputed value. Identity fields always read `sec`.
import { splitScores } from "./scoring.js";
const add = (key, label, group, type, get, extra = {}) =>
  F.push({ key, label, group, type, get: IDENT.has(key) ? get : (r) => (r.flat ? r.flat[key] : get(r)), ...extra });

// identity
add("symbol", "Symbol", "Identity", "text", (r) => r.sec.symbol);
add("name", "Name", "Identity", "text", (r) => r.sec.name);
add("country", "Country", "Identity", "cat", (r) => r.sec.country);
add("region", "Region", "Identity", "cat", (r) => r.sec.region);
add("classification", "Market class", "Identity", "cat", (r) => r.sec.classification);
// sector / industry as on the heatmap dashboard: FinXray-style for India and US, GICS elsewhere
add("sector", "Sector", "Identity", "cat", (r) => r.sec.sector);
add("industryGroup", "Industry", "Identity", "cat", (r) => r.sec.industryGroup);
add("industry", "Raw industry label", "Identity", "cat", (r) => r.sec.industry);
add("subIndustry", "Sub-industry", "Identity", "cat", (r) => r.sec.subIndustry);
// the same list of names in every market (engine/subIndustryCommon.js); worked out from the label above
F.push({ key: "subIndustryCommon", label: "Sub-industry (one list, all markets)", group: "Identity", type: "cat", values: COMMON_SUB_INDUSTRIES, get: (r) => commonSubIndustry(r.sec?.subIndustry) });
add("gicsSector", "GICS sector (all markets)", "Identity", "cat", (r) => r.sec.gicsSector);
add("gicsIndustryGroup", "GICS industry group (all markets)", "Identity", "cat", (r) => r.sec.gicsIndustryGroup);
add("wbSector", "Sector (India workbook)", "Identity", "cat", (r) => r.sec.wbSector ?? null);
add("wbIndustry", "Industry (India workbook)", "Identity", "cat", (r) => r.sec.wbIndustry ?? null);
add("wbAlso", "Also in (India workbook)", "Identity", "text", (r) => r.sec.wbAlso ?? null);
add("wbSource", "India workbook source", "Identity", "cat", (r) => r.sec.wbSource ?? null, { values: ["workbook", "crosswalk", "label_map"] });
add("cap", "Cap segment", "Identity", "cat", (r) => r.sec.capSegment);
add("capUsd", "Market cap (USD, every market)", "Identity", "money", (r) => r.sec.capUsdNow ?? r.sec.capUsd);
add("capInrCr", "Market cap, ₹ crore (India)", "Identity", "num", (r) => (r.sec.country === "India" && r.sec.capLocal != null ? r.sec.capLocal / 1e7 : null));
add("capInrMn", "Market cap, ₹ million (India)", "Identity", "num", (r) => (r.sec.country === "India" && r.sec.capLocal != null ? r.sec.capLocal / 1e6 : null));
add("currency", "Currency", "Identity", "cat", (r) => r.sec.currency);
add("assetClass", "Asset class", "Identity", "cat", (r) => r.sec.assetClass || "Stock", { values: ["Stock", "ETF", "Index", "Commodity", "Crypto", "Currency"] });
// ETF type (Equity / Fixed income / Commodity / Currency / Real estate / Alternative / Multi-asset), carried in the industry-group slot
add("etfType", "ETF type", "Identity", "cat", (r) => (r.sec.assetClass === "ETF" ? r.sec.industryGroup : null), { values: ["Equity", "Fixed income", "Commodity", "Currency", "Real estate", "Alternative", "Multi-asset", "Crypto"] });

// returns
for (const h of ["1D", "1W", "1M", "3M", "6M", "12M", "YTD"]) {
  add(`ret${h}`, `Return ${h} (local)`, "Returns", "pct", (r) => r.snap?.ret?.[h]);
  if (h !== "YTD") add(`retUsd${h}`, `Return ${h} (USD)`, "Returns", "pct", (r) => r.snap?.retUsd?.[h]);
}

// price levels
add("close", "Close", "Price levels", "num", (r) => r.snap?.close);
add("closeUsd", "Close (USD)", "Price levels", "num", (r) => r.snap?.closeUsd);
add("pctFromHigh52", "% from 52W high", "Price levels", "pct", (r) => r.snap?.day?.pctFromHigh52);
add("pctFromLow52", "% above 52W low", "Price levels", "pct", (r) => r.snap?.day?.pctFromLow52);
add("pctFromAth", "% from all-time high", "Price levels", "pct", (r) => r.snap?.day?.pctFromAth);
add("atHigh52", "At 52W high", "Price levels", "bool", (r) => r.snap?.day?.atHigh52);
add("atLow52", "At 52W low", "Price levels", "bool", (r) => r.snap?.day?.atLow52);
add("nearHigh52", "Within 5% of 52W high", "Price levels", "bool", (r) => r.snap?.day?.nearHigh52);
add("athBreak", "All-time high break", "Price levels", "bool", (r) => r.snap?.day?.athBreak);
add("atlBreak", "All-time low break", "Price levels", "bool", (r) => r.snap?.day?.atlBreak);
add("newHigh20", "New 20-day high", "Price levels", "bool", (r) => r.snap?.day?.newHigh20);
add("newHigh63", "New 3-month high", "Price levels", "bool", (r) => r.snap?.day?.newHigh63);
add("newLow20", "New 20-day low", "Price levels", "bool", (r) => r.snap?.day?.newLow20);
add("newLow63", "New 3-month low", "Price levels", "bool", (r) => r.snap?.day?.newLow63);

// trend & MMA per timeframe
for (const tf of ["D", "W", "M", "Q", "N", "Y"]) {
  const T = { D: "Daily", W: "Weekly", M: "Monthly", Q: "Quarterly", N: "9-month", Y: "Yearly" }[tf];
  add(`rsiDivergence${tf}`, `RSI divergence (${T})`, "Momentum", "cat", (r) => r.snap?.tf?.[tf]?.rsiDivergence, { values: ["bullish", "bearish"] });
  if (tf === "D" || tf === "W") {
    add(`candleBull${tf}`, `Bullish candle pattern (${T})`, "Patterns", "bool", (r) => r.snap?.tf?.[tf]?.candleBull);
    add(`candleBear${tf}`, `Bearish candle pattern (${T})`, "Patterns", "bool", (r) => r.snap?.tf?.[tf]?.candleBear);
    add(`candles${tf}`, `Candle patterns (${T})`, "Patterns", "text", (r) => (r.snap?.tf?.[tf]?.candles || []).join(", ") || null);
    add(`chartPattern${tf}`, `Chart patterns (${T})`, "Patterns", "text", (r) => (r.snap?.tf?.[tf]?.chartPatterns || []).map((x) => `${PATTERN_INFO[x.k]?.label || x.k} (${x.s})`).join(", ") || null);
    add(`chartPatternBull${tf}`, `Bullish chart pattern (${T})`, "Patterns", "bool", (r) => (r.snap?.tf?.[tf]?.chartPatterns || []).some((x) => x.d > 0 || (x.d === 0 && x.s === "broke up")));
    add(`chartPatternBear${tf}`, `Bearish chart pattern (${T})`, "Patterns", "bool", (r) => (r.snap?.tf?.[tf]?.chartPatterns || []).some((x) => x.d < 0 || (x.d === 0 && x.s === "broke down")));
    add(`chartPatternConfirmed${tf}`, `Chart pattern confirmed by a break (${T})`, "Patterns", "bool", (r) => (r.snap?.tf?.[tf]?.chartPatterns || []).some((x) => x.s !== "forming"));
    add(`chartPatternBreakUp${tf}`, `Bullish chart pattern broke out (${T})`, "Patterns", "bool", (r) => (r.snap?.tf?.[tf]?.chartPatterns || []).some((x) => (x.d > 0 && x.s === "confirmed") || (x.d === 0 && x.s === "broke up")));
    add(`chartPatternBreakDown${tf}`, `Bearish chart pattern broke down (${T})`, "Patterns", "bool", (r) => (r.snap?.tf?.[tf]?.chartPatterns || []).some((x) => (x.d < 0 && x.s === "confirmed") || (x.d === 0 && x.s === "broke down")));
  }
  add(`mma${tf}`, `MMA state (${T})`, "Trend & MMA", "cat", (r) => r.snap?.tf?.[tf]?.mma, { values: ["bull", "above", "mixed", "below", "bear"] });
  add(`mmaBull${tf}`, `MMA bullish alignment (${T})`, "Trend & MMA", "bool", (r) => r.snap?.tf?.[tf]?.mma === "bull");
  add(`mmaBear${tf}`, `MMA bearish alignment (${T})`, "Trend & MMA", "bool", (r) => r.snap?.tf?.[tf]?.mma === "bear");
  add(`mmaNewBull${tf}`, `MMA just turned bullish (${T})`, "Trend & MMA", "bool", (r) => r.snap?.tf?.[tf]?.mmaNew === "bull");
  add(`compression${tf}`, `MMA compression (${T})`, "Trend & MMA", "bool", (r) => r.snap?.tf?.[tf]?.compression);
  add(`expansion${tf}`, `MMA expansion (${T})`, "Trend & MMA", "bool", (r) => r.snap?.tf?.[tf]?.expansion);
  add(`postConsBreak${tf}`, `Post-consolidation MMA break (${T})`, "Trend & MMA", "bool", (r) => r.snap?.tf?.[tf]?.postConsBreak);
  add(`shortSpread${tf}`, `Short-MMA spread % (${T})`, "Trend & MMA", "num", (r) => r.snap?.tf?.[tf]?.shortSpread);
  add(`rsi${tf}`, `RSI (${T})`, "Momentum", "num", (r) => r.snap?.tf?.[tf]?.rsi);
  add(`rsi2${tf}`, `RSI of RSI (${T})`, "Momentum", "num", (r) => r.snap?.tf?.[tf]?.rsi2);
  add(`macd${tf}`, `MACD above signal (${T})`, "Momentum", "bool", (r) => r.snap?.tf?.[tf]?.macd === "bull");
  add(`macdCross${tf}`, `MACD cross (${T})`, "Momentum", "cat", (r) => r.snap?.tf?.[tf]?.macdCross, { values: ["bull", "bear"] });
  add(`kst${tf}`, `KST (${T})`, "Momentum", "num", (r) => r.snap?.tf?.[tf]?.kst);
  add(`kstSignal${tf}`, `KST signal line (${T})`, "Momentum", "num", (r) => r.snap?.tf?.[tf]?.kstSignal);
  add(`kstAbove${tf}`, `KST above its signal (${T})`, "Momentum", "bool", (r) => r.snap?.tf?.[tf]?.kstAbove);
  add(`kstCross${tf}`, `KST cross of its signal (${T})`, "Momentum", "cat", (r) => r.snap?.tf?.[tf]?.kstCross, { values: ["bull", "bear"] });
  add(`consolidation${tf}`, `Consolidation (${T})`, "Patterns", "bool", (r) => r.snap?.tf?.[tf]?.consolidation);
  add(`breakout${tf}`, `Breakout, last 5 bars (${T})`, "Patterns", "bool", (r) => r.snap?.tf?.[tf]?.breakoutRecent);
  add(`breakdown${tf}`, `Breakdown (${T})`, "Patterns", "bool", (r) => r.snap?.tf?.[tf]?.breakdown);
  add(`reversalUp${tf}`, `Trend reversal up (${T})`, "Patterns", "bool", (r) => r.snap?.tf?.[tf]?.reversalUp);
  add(`reversalDown${tf}`, `Trend reversal down (${T})`, "Patterns", "bool", (r) => r.snap?.tf?.[tf]?.reversalDown);
  add(`trendUp${tf}`, `Uptrend (${T})`, "Trend & MMA", "bool", (r) => r.snap?.tf?.[tf]?.trendUp);
}
// owner's multi-period consolidation -> breakout (engine/consolidation.js), on the price pane
// (as on his RSIMMA screen) and on the RSC pane against the country index (as on RSCMMA)
const BOX_STATES = ["consolidating", "fan_up", "fan_down"];
for (const tf of ["D", "W", "M", "Q", "N"]) {
  const T = { D: "Daily", W: "Weekly", M: "Monthly", Q: "Quarterly", N: "9-month" }[tf];
  const P = (r) => r.snap?.tf?.[tf]?.mmaBox, Q = (r) => r.snap?.tf?.[tf]?.rscBox;
  add(`boxState${tf}`, `Yellow/red averages: state (${T})`, "Trend & MMA", "cat", (r) => P(r)?.st, { values: BOX_STATES });
  add(`boxSince${tf}`, `Yellow/red averages: state since (${T})`, "Trend & MMA", "text", (r) => P(r)?.since);
  add(`boxBreakout${tf}`, `Breakout from consolidation, recent (${T})`, "Trend & MMA", "bool", (r) => P(r)?.rUp);
  add(`boxBreakdown${tf}`, `Breakdown from consolidation, recent (${T})`, "Trend & MMA", "bool", (r) => P(r)?.rDn);
  add(`boxBreakoutDate${tf}`, `Last breakout date (${T})`, "Trend & MMA", "text", (r) => P(r)?.upE);
  add(`boxStartDate${tf}`, `Last consolidation start (${T})`, "Trend & MMA", "text", (r) => P(r)?.upS);
  add(`boxAge${tf}`, `Candles since last breakout (${T})`, "Trend & MMA", "num", (r) => P(r)?.upAge);
  add(`boxTurn${tf}`, `Last breakout turned a downtrend (${T})`, "Trend & MMA", "bool", (r) => P(r)?.upTurn);
  add(`rscBoxState${tf}`, `RSC yellow/red averages: state (${T})`, "Relative strength", "cat", (r) => Q(r)?.st, { values: BOX_STATES });
  add(`rscBoxBreakout${tf}`, `RSC breakout from consolidation, recent (${T})`, "Relative strength", "bool", (r) => Q(r)?.rUp);
  const RI = (r) => r.snap?.tf?.[tf]?.rsiBox, RR = (r) => r.snap?.tf?.[tf]?.rsiRscBox;
  add(`rsiBoxState${tf}`, `RSI yellow/red averages: state (${T})`, "Momentum", "cat", (r) => RI(r)?.st, { values: BOX_STATES });
  add(`rsiBoxBreakout${tf}`, `RSI breakout from consolidation, recent (${T})`, "Momentum", "bool", (r) => RI(r)?.rUp);
  add(`rsiBoxBreakoutDate${tf}`, `RSI last breakout date (${T})`, "Momentum", "text", (r) => RI(r)?.upE);
  add(`rsiRscBoxState${tf}`, `RSI of RSC yellow/red averages: state (${T})`, "Relative strength", "cat", (r) => RR(r)?.st, { values: BOX_STATES });
  add(`rsiRscBoxBreakout${tf}`, `RSI of RSC breakout from consolidation, recent (${T})`, "Relative strength", "bool", (r) => RR(r)?.rUp);
  add(`rsiRscBoxBreakoutDate${tf}`, `RSI of RSC last breakout date (${T})`, "Relative strength", "text", (r) => RR(r)?.upE);
  add(`rscBoxBreakoutDate${tf}`, `RSC last breakout date (${T})`, "Relative strength", "text", (r) => Q(r)?.upE);
}
// how many of the six higher-timeframe screens (price and RSC on weekly, monthly, quarterly) show
// a recent breakout / are consolidating now. The owner: the more higher-timeframe screens confirm,
// the stronger. A count, not a score.
const HIGHER = ["W", "M", "Q"];
add("boxBreakoutScreens", "Breakouts on weekly / monthly / quarterly screens (of 6)", "Trend & MMA", "num",
  (r) => { const t = r.snap?.tf; if (!t) return null; let k = 0; for (const tf of HIGHER) { if (t[tf]?.mmaBox?.rUp) k++; if (t[tf]?.rscBox?.rUp) k++; } return k; });
add("boxConsolidatingScreens", "Consolidating on weekly / monthly / quarterly screens (of 6)", "Trend & MMA", "num",
  (r) => { const t = r.snap?.tf; if (!t) return null; let k = 0; for (const tf of HIGHER) { if (t[tf]?.mmaBox?.st === "consolidating") k++; if (t[tf]?.rscBox?.st === "consolidating") k++; } return k; });
// Owner's hierarchy: RSIMMA and RSAACC (RSI of RSC) matter most, RSC confirms later. Counts per tier, still counts not scores.
add("boxPrimaryBreakoutScreens", "Breakouts on RSIMMA / RSAACC, weekly / monthly / quarterly (of 6)", "Trend & MMA", "num",
  (r) => { const t = r.snap?.tf; if (!t) return null; let k = 0; for (const tf of HIGHER) { if (t[tf]?.rsiBox?.rUp) k++; if (t[tf]?.rsiRscBox?.rUp) k++; } return k; });
add("boxPrimaryConsolidatingScreens", "Consolidating on RSIMMA / RSAACC, weekly / monthly / quarterly (of 6)", "Trend & MMA", "num",
  (r) => { const t = r.snap?.tf; if (!t) return null; let k = 0; for (const tf of HIGHER) { if (t[tf]?.rsiBox?.st === "consolidating") k++; if (t[tf]?.rsiRscBox?.st === "consolidating") k++; } return k; });
// standard studies (owner's feature list, item 1), daily and weekly candles
for (const tf of ["D", "W"]) {
  const T = tf === "D" ? "Daily" : "Weekly";
  const S = (r) => r.snap?.tf?.[tf]?.studies;
  add(`stochK${tf}`, `Stochastic %K slow (${T})`, "Momentum", "num", (r) => S(r)?.stochK);
  add(`stochD${tf}`, `Stochastic %D slow (${T})`, "Momentum", "num", (r) => S(r)?.stochD);
  add(`adx${tf}`, `ADX (${T})`, "Momentum", "num", (r) => S(r)?.adx);
  add(`diBull${tf}`, `+DI above -DI (${T})`, "Momentum", "bool", (r) => S(r)?.diBull);
  add(`supertrendUp${tf}`, `Supertrend up (${T})`, "Trend & MMA", "bool", (r) => (S(r)?.st == null ? null : S(r).st > 0));
  add(`supertrendFlip${tf}`, `Supertrend changed direction on the last candle (${T})`, "Trend & MMA", "bool", (r) => S(r)?.stFlip);
  add(`sarUp${tf}`, `Parabolic SAR below price (${T})`, "Trend & MMA", "bool", (r) => (S(r)?.sar == null ? null : S(r).sar > 0));
  add(`ichimokuCloud${tf}`, `Price vs Ichimoku cloud (${T})`, "Trend & MMA", "cat", (r) => S(r)?.cloud, { values: ["above", "inside", "below"] });
  add(`cmf${tf}`, `Chaikin Money Flow x100 (${T})`, "Volume & liquidity", "num", (r) => S(r)?.cmf);
  // owner's indicator list (2026-12-04): trend
  add(`aroonUp${tf}`, `Aroon up (${T})`, "Trend & MMA", "num", (r) => S(r)?.aroonUp);
  add(`aroonDown${tf}`, `Aroon down (${T})`, "Trend & MMA", "num", (r) => S(r)?.aroonDown);
  add(`aroonOsc${tf}`, `Aroon oscillator (${T})`, "Trend & MMA", "num", (r) => S(r)?.aroonOsc);
  add(`lrSlope${tf}`, `Linear regression slope, % of price per candle, 50 candles (${T})`, "Trend & MMA", "num", (r) => S(r)?.lrSlope);
  add(`lrR2${tf}`, `Linear regression R², 50 candles (${T})`, "Trend & MMA", "num", (r) => S(r)?.lrR2);
  // momentum
  add(`stochRsi${tf}`, `Stochastic RSI %K (${T})`, "Momentum", "num", (r) => S(r)?.stochRsiK);
  add(`roc12${tf}`, `Rate of change, 12 candles % (${T})`, "Momentum", "num", (r) => S(r)?.roc12);
  add(`cci${tf}`, `CCI 20 (${T})`, "Momentum", "num", (r) => S(r)?.cci);
  add(`willr${tf}`, `Williams %R 14 (${T})`, "Momentum", "num", (r) => S(r)?.willr);
  add(`trixAbove${tf}`, `TRIX above its signal (${T})`, "Momentum", "bool", (r) => S(r)?.trixAbove);
  add(`ppo${tf}`, `PPO % (${T})`, "Momentum", "num", (r) => S(r)?.ppo);
  add(`ppoHistUp${tf}`, `PPO histogram rising (${T})`, "Momentum", "bool", (r) => S(r)?.ppoHistUp);
  // volatility
  add(`bbPctB${tf}`, `Bollinger %B (${T})`, "Volatility", "num", (r) => S(r)?.bbPctB);
  add(`bbWidth${tf}`, `Bollinger bandwidth % (${T})`, "Volatility", "num", (r) => S(r)?.bbWidth);
  add(`bbWidthLow${tf}`, `Bollinger bandwidth at a 6-month low (${T})`, "Volatility", "bool", (r) => S(r)?.bbWidthLow);
  add(`squeezeOn${tf}`, `TTM Squeeze on: Bollinger inside Keltner (${T})`, "Volatility", "bool", (r) => S(r)?.squeezeOn);
  add(`squeezeFired${tf}`, `TTM Squeeze fired on the last candle (${T})`, "Volatility", "bool", (r) => S(r)?.squeezeFired);
  add(`squeezeMomUp${tf}`, `TTM Squeeze momentum rising (${T})`, "Volatility", "bool", (r) => S(r)?.squeezeMomUp);
  add(`atrPct${tf}`, `ATR % of price (${T})`, "Volatility", "num", (r) => S(r)?.atrPct);
  add(`hv20${tf}`, `Historical volatility 20, annualised % (${T})`, "Volatility", "num", (r) => S(r)?.hv20);
  add(`chop${tf}`, `Choppiness Index 14 (${T})`, "Volatility", "num", (r) => S(r)?.chop);
  add(`ulcer${tf}`, `Ulcer Index 14 (${T})`, "Volatility", "num", (r) => S(r)?.ulcer);
  add(`donchian20Break${tf}`, `Close above the prior 20-candle high (Donchian / Turtle) (${T})`, "Price levels", "bool", (r) => S(r)?.donchian20Break);
  add(`donchian55Break${tf}`, `Close above the prior 55-candle high (Turtle) (${T})`, "Price levels", "bool", (r) => S(r)?.donchian55Break);
  // volume
  add(`obvRising${tf}`, `OBV above its 20-candle average (${T})`, "Volume & liquidity", "bool", (r) => S(r)?.obvRising);
  add(`pvtRising${tf}`, `Price Volume Trend above its 20-candle average (${T})`, "Volume & liquidity", "bool", (r) => S(r)?.pvtRising);
  add(`adRising${tf}`, `Accumulation / Distribution above its 20-candle average (${T})`, "Volume & liquidity", "bool", (r) => S(r)?.adRising);
  add(`mfi${tf}`, `Money Flow Index 14 (${T})`, "Volume & liquidity", "num", (r) => S(r)?.mfi);
  add(`forceUp${tf}`, `Force Index positive (${T})`, "Volume & liquidity", "bool", (r) => S(r)?.forceUp);
  add(`eomUp${tf}`, `Ease of Movement positive (${T})`, "Volume & liquidity", "bool", (r) => S(r)?.eomUp);
  add(`volOsc${tf}`, `Volume oscillator 5/10 % (${T})`, "Volume & liquidity", "num", (r) => S(r)?.volOsc);
  add(`rvol${tf}`, `Relative volume: last candle / prior 20 average (${T})`, "Volume & liquidity", "num", (r) => S(r)?.rvol);
  add(`rvolBreakout${tf}`, `Relative-volume breakout: 20-candle high on >= 2x volume (${T})`, "Volume & liquidity", "bool", (r) => S(r)?.rvolBreakout);
}
// daily-only readings from the owner's indicator list
const DL = (r) => r.snap?.day?.list;
add("aboveSma50", "Above 50-day SMA", "Trend & MMA", "bool", (r) => r.snap?.day?.aboveSma50);
add("aboveSma200", "Above 200-day SMA", "Trend & MMA", "bool", (r) => r.snap?.day?.aboveSma200);
add("hurst", "Hurst exponent, 100 days (>0.5 trending, <0.5 mean-reverting)", "Volatility", "num", (r) => DL(r)?.hurst);
add("fractalDim", "Fractal dimension (2 − Hurst)", "Volatility", "num", (r) => DL(r)?.fractalDim);
add("vcp", "VCP: volatility contraction pattern (daily)", "Patterns", "bool", (r) => DL(r)?.vcp);
add("vcpBreak", "VCP: price above its pivot (daily)", "Patterns", "bool", (r) => DL(r)?.vcpBreak);
add("vcpContractions", "VCP: number of shrinking pullbacks", "Patterns", "num", (r) => DL(r)?.vcpContractions);
add("darvas", "Darvas box state (daily)", "Patterns", "cat", (r) => DL(r)?.darvas, { values: ["in_box", "broke_up", "broke_down"] });
add("darvasBreakRecent", "Darvas box breakout, last 5 days", "Patterns", "bool", (r) => DL(r)?.darvasBreakRecent);
add("wyckoff", "Wyckoff range, simplified (daily)", "Patterns", "cat", (r) => DL(r)?.wyckoff, { values: ["accumulation", "distribution"] });
add("wyckoffEvent", "Wyckoff last event (daily)", "Patterns", "cat", (r) => DL(r)?.wyckoffEvent, { values: ["spring", "upthrust", "sign_of_strength", "sign_of_weakness"] });
add("pctFromSwingHigh", "% from the last swing high (fractal, daily)", "Price levels", "pct", (r) => DL(r)?.pctFromSwingHigh);
add("pctFromSwingLow", "% from the last swing low (fractal, daily)", "Price levels", "pct", (r) => DL(r)?.pctFromSwingLow);
// confluence: how many signals agree (a count with every vote visible on the chart page), daily and weekly
for (const tf of ["D", "W"]) {
  const T = tf === "D" ? "Daily" : "Weekly";
  const C = (r) => confluence(r.snap?.tf?.[tf]);
  add(`confluenceNet${tf}`, `Signals agreeing: bullish minus bearish (${T})`, "Trend & MMA", "num", (r) => C(r)?.net);
  add(`confluenceLean${tf}`, `Signals lean (${T})`, "Trend & MMA", "cat", (r) => { const c = C(r); return c && c.lean !== "too few signals" ? c.lean : null; }, { values: ["bullish", "mixed", "bearish"] });
}
// technical rating (Alok Sir 2026-12-04): label from indicator votes, no buy / sell wording; counts beside it
for (const tf of ["D", "W", "M"]) {
  const T = { D: "Daily", W: "Weekly", M: "Monthly" }[tf];
  const R = (r) => r.snap?.tf?.[tf]?.rating;
  add(`rating${tf}`, `Technical rating (${T})`, "Technical rating", "cat", (r) => ratingOf(R(r)), { values: RATING_LABELS });
  add(`ratingScore${tf}`, `Technical rating score, -1 to +1 (${T})`, "Technical rating", "num", (r) => R(r)?.s);
  add(`ratingBull${tf}`, `Technical rating: bullish votes (${T})`, "Technical rating", "num", (r) => R(r)?.a?.[0]);
  add(`ratingBear${tf}`, `Technical rating: bearish votes (${T})`, "Technical rating", "num", (r) => R(r)?.a?.[1]);
  add(`ratingMa${tf}`, `Technical rating: moving averages bullish minus bearish (${T})`, "Technical rating", "num", (r) => (R(r)?.ma ? R(r).ma[0] - R(r).ma[1] : null));
  add(`ratingOsc${tf}`, `Technical rating: oscillators bullish minus bearish (${T})`, "Technical rating", "num", (r) => (R(r)?.osc ? R(r).osc[0] - R(r).osc[1] : null));
}
add("above20", "Above 20-day EMA", "Trend & MMA", "bool", (r) => r.snap?.day?.above20);
add("above50", "Above 50-day EMA", "Trend & MMA", "bool", (r) => r.snap?.day?.above50);
add("above200", "Above 200-day EMA", "Trend & MMA", "bool", (r) => r.snap?.day?.above200);
add("goldenCross", "50/200 EMA cross (3 days)", "Trend & MMA", "cat", (r) => r.snap?.day?.goldenCross, { values: ["bull", "bear"] });
add("priceCross50", "Price crossed 50-day EMA (3 days)", "Trend & MMA", "cat", (r) => r.snap?.day?.priceCross50, { values: ["bull", "bear"] });
add("agreement", "Indicator agreement", "Momentum", "cat", (r) => r.snap?.agreement, { values: ["strong_bull", "bull", "conflict", "bear", "strong_bear"] });
add("stage", "Early-stage classification", "Patterns", "cat", (r) => r.snap?.stage?.label);
add("stageId", "Stage number (0-7)", "Patterns", "num", (r) => r.snap?.stage?.id);
add("tfShift", "MMA timeframe shift", "Trend & MMA", "text", (r) => r.snap?.tfShift);

// relative strength
const BENCH = { country: "country", countrySector: "sector (in country)", region: "region", global: "global" };
for (const [bk, bl] of Object.entries(BENCH)) {
  for (const tf of ["D", "W"]) {
    const T = tf === "D" ? "daily" : "weekly";
    add(`rscRising_${bk}_${tf}`, `RSC vs ${bl} rising (${T})`, "Relative strength", "bool", (r) => r.snap?.rsc?.[bk]?.[tf]?.rising);
    add(`rscTurnUp_${bk}_${tf}`, `RSC vs ${bl} upward inflection (${T})`, "Relative strength", "bool", (r) => r.snap?.rsc?.[bk]?.[tf]?.turnUp);
    add(`rscHigh_${bk}_${tf}`, `RSC vs ${bl} at 52-bar high (${T})`, "Relative strength", "bool", (r) => r.snap?.rsc?.[bk]?.[tf]?.atHigh);
    add(`rscLow_${bk}_${tf}`, `RSC vs ${bl} at 52-bar low (${T})`, "Relative strength", "bool", (r) => r.snap?.rsc?.[bk]?.[tf]?.atLow);
  }
  for (const h of ["1M", "3M", "6M", "12M"]) add(`rscChg_${bk}_${h}`, `RSC vs ${bl} change ${h} %`, "Relative strength", "pct", (r) => r.snap?.rsc?.[bk]?.D?.chg?.[h]);
}
add("rscDivergence", "Price-RSC divergence (weekly, vs country)", "Relative strength", "cat", (r) => r.snap?.rsc?.country?.W?.divergence, { values: ["bullish", "bearish"] });
add("rsRank", "RS rank vs country (percentile)", "Relative strength", "num", (r) => r.rsRank);
add("rsRankSector", "RS rank within its sector in the country (percentile)", "Relative strength", "num", (r) => r.rsRankSector ?? null);
add("rsRankIndustry", "RS rank within its industry group in the country (percentile)", "Relative strength", "num", (r) => r.rsRankIndustry ?? null);
// owner's indicator list (2026-12-04): Mansfield RS, RRG quadrant, RSI of RSC, beta and correlation, vs the country index
for (const tf of ["D", "W"]) {
  const T = tf === "D" ? "daily" : "weekly", X = (r) => r.snap?.rsc?.country?.[tf]?.x;
  add(`mansfield${tf}`, `Mansfield RS vs country % (${T}, ${tf === "D" ? "200-day" : "52-week"} average)`, "Relative strength", "num", (r) => X(r)?.mansfield);
  add(`mansfieldUp${tf}`, `Mansfield RS above zero (${T})`, "Relative strength", "bool", (r) => (X(r)?.mansfield == null ? null : X(r).mansfield > 0));
  add(`rrg${tf}`, `RRG quadrant vs country (${T})`, "Relative strength", "cat", (r) => X(r)?.rrg, { values: ["Leading", "Weakening", "Lagging", "Improving"] });
  add(`rrgRatio${tf}`, `RRG RS-Ratio vs country (${T})`, "Relative strength", "num", (r) => X(r)?.rrgRatio);
  add(`rrgMom${tf}`, `RRG RS-Momentum vs country (${T})`, "Relative strength", "num", (r) => X(r)?.rrgMom);
  add(`rsiRsc${tf}`, `RSI of RSC vs country (${T})`, "Relative strength", "num", (r) => X(r)?.rsiRsc);
  add(`rsi2Rsc${tf}`, `RSI of RSI of RSC vs country (${T})`, "Relative strength", "num", (r) => X(r)?.rsi2Rsc);
  add(`beta${tf}`, `Beta vs country index (${T}, ${tf === "D" ? "1 year" : "2 years"})`, "Relative strength", "num", (r) => X(r)?.beta);
  add(`corr${tf}`, `Correlation with country index (${T}, ${tf === "D" ? "1 year" : "2 years"})`, "Relative strength", "num", (r) => X(r)?.corr);
}

// Weinstein stage and Mansfield RS (owner's guide, Dec 2026): weekly, vs the country index and the country-sector index
{
  const W = (r) => r.snap?.wein;
  const G = "Weinstein stage";
  add("weinStage", "Weinstein stage (1 basing, 2 advancing, 3 topping, 4 declining)", G, "num", (r) => W(r)?.st ?? null);
  add("weinRegime", "Weinstein stage + RS regime", G, "cat", (r) => (W(r)?.reg ? REGIMES[W(r).reg]?.label ?? null : null), { values: Object.values(REGIMES).map((x) => x.label) });
  add("weinSince", "Weinstein stage began (week)", G, "text", (r) => W(r)?.since ?? null);
  add("weinMrsMarket", "Mansfield RS vs market % (weekly, 52-week base)", G, "num", (r) => W(r)?.mrsM ?? null);
  add("weinMrsMarketRising", "Mansfield RS vs market rising (4 weeks)", G, "bool", (r) => (W(r)?.dM == null ? null : W(r).dM > 0));
  add("weinMrsSector", "Mansfield RS vs sector % (weekly)", G, "num", (r) => W(r)?.mrsS ?? null);
  add("weinMrsCrossUp", "Mansfield RS crossed above zero this week", G, "bool", (r) => W(r)?.xUp ?? null);
  add("weinSmaSlope", "30-week SMA slope % (4 weeks)", G, "pct", (r) => W(r)?.slp ?? null);
  add("weinPctFromSma", "% from 30-week SMA", G, "pct", (r) => W(r)?.fromSma ?? null);
  add("weinMarketStage", "Market (country index) Weinstein stage", G, "num", (r) => W(r)?.mkt ?? null);
  add("weinSectorStage", "Sector index Weinstein stage", G, "num", (r) => W(r)?.sec ?? null);
  add("weinSectorMrs", "Sector Mansfield RS vs market %", G, "num", (r) => W(r)?.secM ?? null);
  add("weinSectorMrsRising", "Sector Mansfield RS vs market rising (4 weeks)", G, "bool", (r) => (W(r)?.secD == null ? null : W(r).secD > 0));
  add("weinAligned", "Top-down aligned (market, sector and stock)", G, "bool", (r) => W(r)?.ok ?? null);
  add("weinBreakout2A", "Stage 2A breakout this week", G, "bool", (r) => W(r)?.s2a ?? null);
  add("weinPullback2B", "Stage 2B pullback this week", G, "bool", (r) => W(r)?.s2b ?? null);
  add("weinWeeksSince2A", "Weeks since the last Stage 2A breakout (within 52)", G, "num", (r) => W(r)?.w2a ?? null);
  add("weinWeeksSince2B", "Weeks since the last Stage 2B pullback (within 52)", G, "num", (r) => W(r)?.w2b ?? null);
  add("weinScore", "Weinstein leadership score (0.6 stock + 0.4 sector MRS)", G, "num", (r) => W(r)?.score ?? null);
}

// volume & liquidity
add("volRatio", "Volume / 50-day average", "Volume & liquidity", "num", (r) => r.snap?.day?.volRatio);
add("unusualVolume", "Unusual volume (>= 2x)", "Volume & liquidity", "bool", (r) => r.snap?.day?.unusualVolume);
add("breakoutVolume", "Volume-supported breakout", "Volume & liquidity", "bool", (r) => r.snap?.day?.breakoutVolume);
add("accumulation", "Accumulation (up/down volume)", "Volume & liquidity", "bool", (r) => r.snap?.day?.accumulation);
add("distribution", "Distribution (up/down volume)", "Volume & liquidity", "bool", (r) => r.snap?.day?.distribution);
add("pvDivergence", "Price-volume divergence", "Volume & liquidity", "cat", (r) => r.snap?.day?.pvDivergence, { values: ["rally_on_falling_volume", "decline_on_falling_volume"] });
add("tradedValueUsd", "Avg traded value 20d (USD)", "Volume & liquidity", "money", (r) => r.snap?.day?.tradedValue20Usd);

// fundamentals
add("revenueGrowthYoY", "Revenue growth YoY %", "Fundamentals", "pct", (r) => r.f?.revenueGrowthYoY);
add("revenueGrowthAccel", "Revenue growth acceleration (pts)", "Fundamentals", "num", (r) => r.f?.revenueGrowthAccel);
add("epsGrowthYoY", "EPS growth YoY %", "Fundamentals", "pct", (r) => r.f?.epsGrowthYoY);
add("grossMargin", "Gross margin %", "Fundamentals", "pct", (r) => r.f?.grossMargin);
add("operatingMargin", "Operating margin %", "Fundamentals", "pct", (r) => r.f?.operatingMargin);
add("operatingMarginChange", "Operating margin change (pts, YoY)", "Fundamentals", "num", (r) => r.f?.operatingMarginChange);
add("netMargin", "Net margin %", "Fundamentals", "pct", (r) => r.f?.netMargin);
add("roe", "ROE %", "Fundamentals", "pct", (r) => r.f?.roe);
add("debtToEquity", "Debt / equity", "Fundamentals", "num", (r) => r.f?.debtToEquity);
add("fcfMargin", "FCF margin %", "Fundamentals", "pct", (r) => r.f?.fcfMargin);
add("pe", "P/E (TTM)", "Fundamentals", "num", (r) => r.f?.pe);
add("revenueTTM", "Revenue, TTM (reported currency)", "Fundamentals", "money", (r) => r.f?.revenueTTM);
add("netIncomeTTM", "Net income, TTM (reported currency)", "Fundamentals", "money", (r) => r.f?.netIncomeTTM);
add("operatingIncomeTTM", "Operating income, TTM (reported currency)", "Fundamentals", "money", (r) => r.f?.operatingIncomeTTM);
add("fcfTTM", "Free cash flow, TTM (reported currency)", "Fundamentals", "money", (r) => r.f?.fcfTTM);
add("epsTTM", "EPS, TTM (reported currency)", "Fundamentals", "num", (r) => r.f?.epsTTM);
add("totalDebt", "Total debt (reported currency)", "Fundamentals", "money", (r) => r.f?.totalDebt);
add("equityBook", "Shareholders' equity (reported currency)", "Fundamentals", "money", (r) => r.f?.equity);
add("cashHeld", "Cash and equivalents (reported currency)", "Fundamentals", "money", (r) => r.f?.cash);
add("currentRatio", "Current ratio", "Fundamentals", "num", (r) => r.f?.currentRatio);
add("roa", "ROA %", "Fundamentals", "pct", (r) => r.f?.roa);
add("fundAsOf", "Latest results period", "Fundamentals", "text", (r) => r.f?.asOf);
add("fundImproving", "Fundamentals improving", "Fundamentals", "bool", (r) => r.f?.improving);
// statement scores (engine/healthScores.js); lenders are not scored
add("piotroski", "Piotroski score (0-9)", "Fundamentals", "num", (r) => r.f?.piotroski);
add("altmanZ", "Altman Z-score (below 1.81 = distress zone)", "Fundamentals", "num", (r) => r.f?.altmanZ);
add("beneishM", "Beneish M-score (above -1.78 = look at the accounts)", "Fundamentals", "num", (r) => r.f?.beneishM);
// India, joined after the nightly run (engine/rowExtras.js): the engine itself stores nothing here
const X = () => null;
add("delivPct", "Delivery % (latest session, NSE + BSE, India)", "Volume & liquidity", "num", X);
add("delivAvg", "Delivery %, average of the 20 sessions before (India)", "Volume & liquidity", "num", X);
add("delivX", "Shares delivered / their 20-session average (India)", "Volume & liquidity", "num", X);
add("delivHigh", "High-delivery day: 10+ points above its average on 1.5x the delivered shares (India)", "Volume & liquidity", "bool", X);
add("promoterPct", "Promoter holding % (India)", "Fundamentals", "num", X);
add("promoterChgQ", "Promoter holding, change on the quarter (points, India)", "Fundamentals", "num", X);
add("promoterChgY", "Promoter holding, change on the year (points, India)", "Fundamentals", "num", X);
add("pledgePct", "Promoter shares pledged % (India)", "Fundamentals", "num", X);
add("pledgeChg", "Promoter pledge, change since the last update (points, India)", "Fundamentals", "num", X);
add("resQuarter", "Latest quarter filed (India)", "Fundamentals", "text", X);
add("resDate", "Date of the latest result (India)", "Fundamentals", "text", X);
add("resDays", "Days since the latest result (India)", "Fundamentals", "num", X);
add("resSalesYoY", "Latest quarter: sales growth on the year % (India)", "Fundamentals", "num", X);
add("resProfitYoY", "Latest quarter: profit growth on the year % (India)", "Fundamentals", "num", X);
add("usRevPct", "Sales made in the United States % (US companies that report it)", "Fundamentals", "num", X);
add("chinaRevPct", "Sales made in China % (US companies that report it)", "Fundamentals", "num", X);
add("europeRevPct", "Sales made in Europe % (US companies that report it)", "Fundamentals", "num", X);
add("topProductPct", "Largest product line, % of sales (US companies)", "Fundamentals", "num", X);

// weight watcher
add("wwTrend", "WW trend (weight in its sector)", "Weight Watcher", "cat", (r) => r.ww?.trend, { values: ["rising", "falling", "sideways", "turn_up_from_low", "turn_down_from_high"] });
add("wwWeight", "WW weight in sector %", "Weight Watcher", "num", (r) => r.ww?.last);
add("wwChange4", "WW weight change over 4 quarters %", "Weight Watcher", "pct", (r) => (r.ww?.change4 != null ? Math.round(r.ww.change4 * 10000) / 100 : null));

// scores
add("score", "AI setup score", "Scores", "num", (r) => r.score?.total);
for (const k of ["technical", "relative", "participation", "fundamentals", "timeframe"]) add(`score_${k}`, `Score: ${k}`, "Scores", "num", (r) => r.score?.components?.[k]?.score);
// three headline scores (owner 2026-12-03); engine/scoring.js splitScores, filled on the client from the score_* fields
add("scoreTech", "Technical score", "Scores", "num", (r) => splitScores(r.score).technical);
add("scoreFund", "Fundamental score", "Scores", "num", (r) => splitScores(r.score).fundamental);
add("scoreCombined", "Combined score (60% technical + 40% fundamental)", "Scores", "num", (r) => splitScores(r.score).combined);

// momentum 0-100 (engine/pillars.js), worked out from the fields above, so it needs no engine run
const viaFields = (r) => (k) => F.find((f) => f.key === k)?.get(r);
F.push({ key: "momentum", label: "Momentum score (0-100)", group: "Scores", type: "num", get: (r) => momentumScore(r.flat ? (k) => r.flat[k] : viaFields(r)).score });
F.push({ key: "momentumBand", label: "Momentum band", group: "Scores", type: "cat", values: MOMENTUM_BANDS, get: (r) => momentumScore(r.flat ? (k) => r.flat[k] : viaFields(r)).band });

// GLOCOM / LOCOM (engine/glocom.js; a stock's GLOCOM is the heatmap's own where it has one)
// codes: 1 dark green (US/LTS 80), 2 light green (US/LTS 60), 3 neutral, 4 light red (UW/LTW 40), 5 dark red (UW/LTW 30)
add("glocom", "GLOCOM label", "GLOCOM", "cat", (r) => r.glocom?.label);
add("glocomCode", "GLOCOM code", "GLOCOM", "num", (r) => r.glocom?.code);
add("locom", "GLOCOM within industry (vs industry peers)", "GLOCOM", "cat", (r) => r.glocom?.locom?.label);
add("locomCode", "GLOCOM within industry, code", "GLOCOM", "num", (r) => r.glocom?.locom?.code);
add("industryGlocom", "Industry GLOCOM label", "GLOCOM", "cat", (r) => r.glocom?.industry?.label);
add("industryGlocomCode", "Industry GLOCOM code", "GLOCOM", "num", (r) => r.glocom?.industry?.code);
add("industryGlocomRank", "Industry GLOCOM rank (1 = best)", "GLOCOM", "num", (r) => r.glocom?.industry?.rank);
add("industryRankJump1D", "Industry rank change, 1 session (+ = up)", "GLOCOM", "num", (r) => r.glocom?.industry?.jump1D);
add("industryRankJump1W", "Industry rank change, 1 week (+ = up)", "GLOCOM", "num", (r) => r.glocom?.industry?.jump1W);
add("sectorGlocom", "Sector GLOCOM label", "GLOCOM", "cat", (r) => r.glocom?.sector?.label);
add("sectorGlocomCode", "Sector GLOCOM code", "GLOCOM", "num", (r) => r.glocom?.sector?.code);

// IMB / ETI characteristics (ETI project; yes / no / unknown, never scored)
for (const c of ETI_CHARACTERISTICS) add(`eti_${c.key}`, `${c.framework.toUpperCase()}: ${c.label}`, "IMB / ETI", "cat", (r) => (r.eti ? r.eti[c.key] || "unknown" : null));

export const FIELDS = F;
export const FIELD = Object.fromEntries(F.map((f) => [f.key, f]));
export const fieldValue = (key, row) => { const f = FIELD[key]; return f ? f.get(row) : g(row, key); };

export const OPS = {
  num: [">", ">=", "<", "<=", "between", "is set", "is not set"],
  pct: [">", ">=", "<", "<=", "between", "is set", "is not set"],
  money: [">", ">=", "<", "<=", "between", "is set", "is not set"],
  bool: ["is true", "is false"],
  cat: ["is", "is not", "in", "is set", "is not set"],
  text: ["contains", "is set", "is not set"],
};

/** Evaluate one condition {field, op, value, value2}. Missing data never passes. */
/** Value of a drawn straight line on a date: linear in calendar days through a and b (extended). */
export function lineValueAt(a, b, date) {
  const d = (x) => Date.parse(`${x}T00:00:00Z`) / 86400000;
  const ta = d(a.time), tb = d(b.time), t = d(date);
  if (!Number.isFinite(ta) || !Number.isFinite(tb) || ta === tb || !Number.isFinite(t)) return null;
  return a.price + ((b.price - a.price) * (t - ta)) / (tb - ta);
}

/**
 * One condition. Besides field conditions ({field, op, value}) a rule can hold
 *   {kind: "level", price, side: "above"|"below"}            close vs a fixed price (a horizontal
 *                                                             line or a Fibonacci level)
 *   {kind: "line", a: {time, price}, b: {time, price}, side}  close vs a drawn trend line / channel
 *                                                             edge, extended to the latest date
 * Alerts fire on the change (the server records each match once), so "above" fires on the cross.
 * Only rules for one instrument (rule.universe.ids) should carry level / line conditions.
 */
export function testCondition(row, c, ctx = {}) {
  if (c.kind === "level" || c.kind === "line") {
    const close = row.flat ? row.flat.close : row.snap?.close;
    if (close == null) return false;
    const lvl = c.kind === "level" ? +c.price : lineValueAt(c.a, c.b, row.flat?.asOf || row.snap?.asOf || ctx.asOf);
    if (lvl == null || !Number.isFinite(lvl)) return false;
    return c.side === "below" ? close < lvl : close > lvl;
  }
  const f = FIELD[c.field];
  if (!f) return false;
  const v = f.get(row);
  switch (c.op) {
    case "is set": return v != null && v !== false && v !== "";
    case "is not set": return v == null || v === ""; // the one op where missing data passes (e.g. stocks with no market cap)
    case "is true": return v === true;
    case "is false": return v === false;
    case ">": return v != null && v > +c.value;
    case ">=": return v != null && v >= +c.value;
    case "<": return v != null && v < +c.value;
    case "<=": return v != null && v <= +c.value;
    case "between": return v != null && v >= +c.value && v <= +c.value2;
    case "is": return v != null && String(v) === String(c.value);
    case "is not": return v != null && String(v) !== String(c.value);
    case "in": return v != null && String(c.value).split(",").map((s) => s.trim()).includes(String(v));
    case "contains": return v != null && String(v).toLowerCase().includes(String(c.value).toLowerCase());
    default: return false;
  }
}

/** Screen: {conditions:[...], match:"all"|"any", scope:{country,region,sector,cap,...}} */
export function runScreen(rows, screen) {
  const conds = screen.conditions || [];
  const sc = screen.scope || {};
  return rows.filter((r) => {
    for (const [k, v] of Object.entries(sc)) if (v && fieldValue(k, r) !== v) return false;
    if (!conds.length) return true;
    return screen.match === "any" ? conds.some((c) => testCondition(r, c)) : conds.every((c) => testCondition(r, c));
  });
}
