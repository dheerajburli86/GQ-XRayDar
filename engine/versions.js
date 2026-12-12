// Versions of every calculation and model, so any stored or displayed output
// can be reproduced. Bump the number when a change alters results; the server
// writes these into the audit log with each AI / model output.

export const MODEL_VERSIONS = {
  ivSolver: "1.1 Black-76 Newton with bisection fallback",
  greeks: "1.1 analytic generalised Black-Scholes, checked against finite differences",
  pricingModels: "1.0 BSM, Black-76, CRR, trinomial, Barone-Adesi-Whaley, Bachelier",
  surface: "1.0 raw SVI per expiry with a Durrleman butterfly check",
  quoteHygiene: "1.0 end-of-day flags; IV suppressed on dead and below-intrinsic contracts",
  buildup: "1.0 price / OI quadrants with volume and z-score confidence",
  writingBuying: "1.0 end-of-day premium / OI / IV inference, confidence capped at 0.8",
  gex: "1.0 dealers long calls and short puts (stated assumption)",
  strategyMetrics: "1.0 lognormal at ATM IV of the first expiry",
  margin: "1.0 stress estimate (not SPAN)",
  recommender: "1.1 rule-based ranking with evidence, counter-evidence and invalidation triggers",
  monteCarlo: "1.0 Merton jumps + Heston-type variance, seeded",
  risk: "1.0 beta-weighting, Taylor attribution, parametric / historical / MC VaR",
  derivAlerts: "1.0 edge-triggered on end-of-day summaries",
  coach: "1.0 rule-based journal analysis",
  validation: "1.0 walk-forward, parameter grid, Brier and calibration",
  glocom: "1.4 sector / industry / country group returns are market-cap weighted (USD cap; equal weight only when no stock in the group has a cap); 1.3 groups of < methodology.glocom.minGroupStocks stocks shown unranked; Global industries on the GICS industry group for every market (US workbook groups stay inside the US); 1.2 countries rated globally (G|country); heatmap rule sheet (LTW 40 = 6M >= 0.4, as scraper_common.classify) (1W / 6M / 1Y percentiles); LOCOM within industry group; group rank history",
  chartPatterns: "1.0 pivot-based classical patterns",
  analystScreens: "1.0 two-column RSI/RSC stacks, MMA 3-15/30-60, ACC 4/14/26/39, n-month / n-week candles",
  assistant: "1.0 deterministic parser + stored calculations (built-in)",
  foCollector: "3 (FO_VERSION)",
  studies: "1.1 Wilder ATR / ADX / SAR, Lane stochastics, Hosoda Ichimoku, Chaikin CMF / A-D, supertrend, pivots (5 kinds), OBV, VWAP / anchored VWAP; 1.1 adds ROC and Pring KST (all periods and weights editable); 1.2 owner's indicator list: ATR %, TTM Squeeze, RVOL, RSI of RSI, linear regression channel, Turtle / Donchian breakouts, fractals, Darvas boxes, VCP and Wyckoff (stated rules), Hurst / fractal dimension, Mansfield RS, RRG quadrant, RSI of RSC, beta and correlation, RS rank within sector and industry group",
  drawings: "1.0 Fibonacci retracement / extension / fan / arcs / time zones, pitchforks, Gann fan / grid, R/R, measure",
  valuation: "1.0 TTM (4 quarters) else latest annual; price ratios only when statements and price share a currency",
  technicalRating: "1 indicator votes (12 averages, 10 oscillators, 5 trend, 4 volume) -> Strongly Bullish .. Strongly Bearish at +/-0.5 and +/-0.1 of (bull - bear) / counted; no buy / sell wording",
  ewcw: "1.1 ratio changes and the 6-month average on calendar windows (30 / 91 / 182 / 365 days); 1.0 counted rows",
  glocomOutcomes: "1.0 three portfolios x weekly / monthly on one window, category-weight sweep in 10% steps, answers to 18.11 (a)-(f) with a first / second half Sharpe check",
  formula: "1.0 safe expression language (no eval)",
  projection: "1.0 target / measured / ATR / percent / analogue / slope",
  seasonality: "1.0 close-to-close by weekday and month, average yearly path",
  tpo: "1.0 market profile from candles (one letter per candle), 70% value area",
  weinsteinAlerts: "1.0 stage change / 2A / 2B / MRS cross above zero / became top-down aligned, keyed by calendar week, first sight silent",
  weinstein: "1.0 weekly 30-week SMA stage (slope over 4 weeks, flat band 0.5%), Mansfield RS on a 52-week base vs country and country-sector index (joined on the calendar week), Stage 2A breakout (prior 12-week high, 1.5x 10-week volume, MRS > 0 rising), Stage 2B pullback (low within 3% of a rising SMA, bullish close, pullback week on below-average volume), top-down gate, score 0.6 / 0.4",
  consolidationBreakout: "1.1 yellow/red fan on log price, on RSC, on RSI (RSIMMA) and on RSI of RSC (RSAACC); first fan after a gap, >= 15 candles of history (calibrated on the owner's dated examples, 43 of 53)",
};

export const ENGINE_VERSION = "2026.11.23";
