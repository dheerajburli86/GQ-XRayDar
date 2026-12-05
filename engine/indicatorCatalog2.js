// The owner's SECOND indicator list (received 2026-12-04): the extra indicators, tools and features it names, with
// the level it files them under (Basic / Advanced / Professional), where XRayDar carries each, and the default
// settings table. Same rule as the first list: readings to look at and screen on, never a score or a call to buy / sell.
// tests/indicatorCatalog2.test.mjs checks every study key exists.
export const TIERS = ["Basic", "Advanced", "Professional"];

export const EXTRA = [
  { area: "Moving averages", items: [
    { name: "Zero-lag EMA (ZLEMA)", measures: "EMA with the lag taken out", tier: "Advanced", study: "zlema" },
    { name: "Arnaud Legoux MA (ALMA)", measures: "Gaussian-weighted, low lag and smooth", tier: "Advanced", study: "alma" },
    { name: "McGinley Dynamic", measures: "Self-adjusting moving average", tier: "Professional", study: "mcginley" },
    { name: "Volume-weighted MA (VWMA)", measures: "Average price weighted by volume", tier: "Advanced", study: "vwma" },
    { name: "Smoothed MA (SMMA / Wilder)", measures: "Slow, smooth average used inside RSI and ATR", tier: "Advanced", study: "smma" },
    { name: "Tillson T3", measures: "Very smooth average with little lag", tier: "Professional", study: "t3" },
    { name: "Hull / DEMA / TEMA / WMA / KAMA", measures: "Faster and adaptive averages", tier: "Advanced", builtin: "Moving-average kind in ⚙ Settings; KAMA is a study" },
  ] },
  { area: "Momentum", items: [
    { name: "Accelerator Oscillator", measures: "Change in the Awesome Oscillator's momentum", tier: "Advanced", study: "accel" },
    { name: "Qstick", measures: "Average candle body (close - open)", tier: "Advanced", study: "qstick" },
    { name: "Schaff Trend Cycle", measures: "Faster, bounded MACD-style cycle", tier: "Professional", study: "stc" },
    { name: "Stochastic Momentum Index", measures: "Close against the middle of the range", tier: "Professional", study: "smi" },
    { name: "Connors RSI", measures: "Short-term momentum: RSI, streak and rank", tier: "Professional", study: "connors" },
  ] },
  { area: "Volume", items: [
    { name: "Negative / Positive Volume Index", measures: "What price does on quiet and on busy days", tier: "Professional", study: "nvipvi" },
    { name: "Volume Zone Oscillator", measures: "Volume behind up and down closes", tier: "Advanced", study: "vzo" },
    { name: "Up / down volume ratio", measures: "Volume on up closes against down closes", tier: "Advanced", study: "udvol" },
  ] },
  { area: "Volatility", items: [
    { name: "Chaikin Volatility", measures: "Rate of change of the high-low range", tier: "Advanced", study: "chaikinVol" },
    { name: "Z-score", measures: "Distance from the mean in standard deviations", tier: "Advanced", study: "zscore" },
    { name: "STARC bands", measures: "Average +/- ATR channel", tier: "Professional", study: "starc" },
    { name: "Standard error bands", measures: "Regression channel on the fit's error", tier: "Professional", study: "stderr" },
    { name: "Average daily range %", measures: "Typical daily high-low range", tier: "Basic", study: "adr" },
    { name: "Volatility ratio", measures: "Today's range against the recent ATR", tier: "Advanced", study: "volratio" },
  ] },
  { area: "Market structure and price action", items: [
    { name: "Higher highs / lows, BOS, CHOCH", measures: "Swing structure and breaks of it", tier: "Professional", study: "structure" },
    { name: "Fair value gaps", measures: "Three-candle price gaps", tier: "Professional", study: "fvg" },
    { name: "Fractals / ZigZag / Darvas / VCP / Wyckoff", measures: "Swings, boxes and base patterns", tier: "Advanced", study: "fractals" },
    { name: "Chart patterns (automatic)", measures: "Classical patterns found on the bars", tier: "Advanced", pages: ["chart", "backtest"], builtin: "Chart lab pattern layer; screen fields chartPattern*" },
    { name: "Order blocks, liquidity pools, imbalance", measures: "Smart-money style zones", tier: "Professional", note: "Not built: no agreed rule definition yet." },
  ] },
  { area: "Added from the 5 Dec 2026 lists", items: [
    { name: "FRAMA", measures: "Moving average that adapts to the fractal dimension of price", tier: "Professional", study: "frama" },
    { name: "SMI Ergodic", measures: "Double-smoothed momentum with signal line", tier: "Advanced", study: "smiErgodic" },
    { name: "Net volume and CVD (estimate)", measures: "Buying minus selling volume estimated from candles, accumulated", tier: "Advanced", study: "cvd" },
    { name: "Intraday Intensity", measures: "Where closes sit in the range, weighted by volume", tier: "Advanced", study: "iii" },
    { name: "Volume-weighted MACD", measures: "MACD built on volume-weighted averages", tier: "Professional", study: "vwmacd" },
    { name: "Relative Volatility Index", measures: "Direction of volatility, RSI form", tier: "Advanced", study: "rviVol" },
    { name: "GAPO", measures: "Range expansion over n bars", tier: "Professional", study: "gapo" },
    { name: "ATR trailing stop", measures: "ATR stop that only moves with the trend", tier: "Basic", study: "atrStop" },
    { name: "Volatility stop", measures: "Extreme close since the trend began, less / plus ATR", tier: "Advanced", study: "volStop" },
    { name: "Chande Kroll stop", measures: "Two-step ATR stop on highs and lows", tier: "Advanced", study: "ckStop" },
    { name: "Percentage trailing stop", measures: "Fixed % below the highest close", tier: "Basic", study: "pctStop" },
    { name: "Inside / outside bars, NR4 / NR7", measures: "Range compression and expansion", tier: "Basic", study: "barsPA" },
    { name: "Pivot highs / lows", measures: "Confirmed swing turning points", tier: "Basic", study: "pivotHL" },
    { name: "Equal highs / lows", measures: "Clustered swing levels", tier: "Advanced", study: "equalHL" },
    { name: "Liquidity sweeps", measures: "Wick beyond a recent extreme, close back inside", tier: "Professional", study: "sweeps" },
    { name: "Premium / discount zones", measures: "Position inside the recent range, split at the midpoint", tier: "Advanced", study: "premDisc" },
    { name: "Marubozu, harami, tweezers, gaps", measures: "Extra candle patterns", tier: "Basic", study: "candlesMore" },
    { name: "Order blocks", measures: "Last opposite candle before a displacement", tier: "Professional", study: "orderBlocks" },
    { name: "Supply / demand zones", measures: "Tight base followed by an impulse", tier: "Professional", study: "supplyDemand" },
    { name: "Automatic trendlines", measures: "Lines through the last two swing lows / highs", tier: "Basic", study: "autoTrend" },
    { name: "Elliott wave candidates", measures: "Five-wave swing shapes that meet the three rules", tier: "Professional", study: "elliott" },
    { name: "Harmonic patterns", measures: "Gartley, Bat, Butterfly, Crab by ratios", tier: "Professional", study: "harmonic" },
    { name: "Gann fan", measures: "Angle lines from the last swing", tier: "Advanced", study: "gannFan" },
    { name: "MESA adaptive MA (MAMA / FAMA)", measures: "Adaptive average from the Hilbert phase", tier: "Professional", study: "mesa" },
    { name: "Sine wave (Hilbert cycle)", measures: "Dominant-cycle phase and lead", tier: "Professional", study: "cycleSine" },
    { name: "Time cycles", measures: "Dominant repeating length in bars", tier: "Advanced", study: "timeCycles" },
    { name: "Volatility cones", measures: "Today's volatility against its history by horizon", tier: "Advanced", study: "volCones" },
    { name: "Demand Index (simplified)", measures: "Buying vs selling pressure from volume and change", tier: "Advanced", study: "demandIdx" },
    { name: "Price Volume Rank", measures: "Price and volume direction ranked 1 to 4", tier: "Advanced", study: "pvr" },
    { name: "Average weekly / monthly range", measures: "Typical range as % of close", tier: "Basic", study: "awr" },
  ] },
  { area: "Breadth, features and tools", items: [
    { name: "Market breadth (advance / decline, % above averages)", measures: "How many stocks take part", tier: "Basic", pages: ["breadth"] },
    { name: "Indicator screener", measures: "Find stocks by any reading", tier: "Basic", pages: ["screener", "scanners"] },
    { name: "Multi-timeframe dashboard", measures: "One instrument on several periods", tier: "Advanced", pages: ["workspace", "tiles"] },
    { name: "Technical alerts", measures: "Signal events on a watchlist", tier: "Basic", pages: ["alerts"] },
    { name: "Technical rating", measures: "Strongly Bullish to Strongly Bearish from 31 indicator votes (averages, oscillators, trend, volume); no buy / sell wording (Alok Sir, 2026-12-04)", tier: "Basic", builtin: "Stock page and Chart lab Technical rating panel; fields ratingD / ratingW / ratingM" },
    { name: "Signal agreement count", measures: "How many signals agree; a count, never buy / sell / hold", tier: "Advanced", builtin: "Chart lab Confluence tab; fields confluenceNet*" },
    { name: "Risk tools", measures: "Position size, reward : risk, ATR stop, Kelly, expectancy", tier: "Basic", builtin: "Calculators on this page" },
    { name: "Seasonality and cycles", measures: "Calendar tendencies", tier: "Advanced", builtin: "Chart lab Seasonality tab" },
  ] },
];

/** The document's default settings table. */
export const DEFAULTS = [
  ["SMA", "20 / 50 / 100 / 200"], ["EMA", "9 / 12 / 20 / 26 / 50 / 100 / 200"], ["RSI", "14"], ["MACD", "12 / 26 / 9"],
  ["Stochastic", "14 / 3 / 3"], ["Stochastic RSI", "14 / 14 / 3 / 3"], ["ADX", "14"], ["ATR", "14"], ["Bollinger Bands", "20 / 2"],
  ["CCI", "20"], ["Williams %R", "14"], ["ROC", "12"], ["MFI", "14"], ["OBV", "no setting"], ["CMF", "20"], ["Supertrend", "10 / 3"],
  ["Ichimoku", "9 / 26 / 52"], ["Donchian", "20"], ["Keltner", "20 / 2"], ["VWAP", "session"], ["Parabolic SAR", "0.02 / 0.02 / 0.20"],
  ["Aroon", "25"], ["HMA", "9 / 21 / 55"], ["KAMA", "10 / 2 / 30"],
];
