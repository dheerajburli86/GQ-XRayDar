// The owner's "List of Indicator for technical analysis software" (received 2026-12-04), as data:
// every indicator it names, what it measures and its priority, exactly as the document gives them,
// and where XRayDar carries it: a Chart lab study (key in engine/studies.js STUDIES), a built-in
// chart toggle, screen fields (keys in engine/fields.js) and pages.
//
// The document's own advice is kept as the design rule: not every indicator becomes a scoring
// factor. Readings are shown and screenable; nothing here feeds the AI setup score.
// tests/indicatorCatalog.test.mjs checks every study key and field key below exists.

export const CATALOG_INTRO = [
  "Five areas: trend, momentum, relative strength, volatility and price structure, volume and participation.",
  "Not every indicator is a scoring factor: a focused set that works together to find high-quality stocks, early breakouts, trend reversals and long-term opportunities.",
];

// builtin: drawn by the Chart lab's own switches (EMA, MMA, RSI, MACD, RSC, volume, levels, Fibonacci, volume profile)
export const AREAS = [
  {
    key: "trend", title: "A. Trend indicators", about: "Direction and strength of the prevailing trend.",
    items: [
      { name: "SMA (Simple Moving Average)", measures: "Average price over a period", priority: "High", builtin: "Moving averages (choose SMA in ⚙ Settings)", fields: ["aboveSma50", "aboveSma200"] },
      { name: "EMA (Exponential Moving Average)", measures: "Weighted recent price trend", priority: "Essential", builtin: "EMA 20 / 50 / 200", fields: ["above20", "above50", "above200", "goldenCross", "priceCross50"] },
      { name: "MMA (Multiple Moving Averages)", measures: "Alignment of multiple EMAs", priority: "Essential", builtin: "MMA groups 3-15 / 30-60", fields: ["mmaD", "mmaW", "mmaBullW", "compressionW", "postConsBreakW"], pages: ["screens/RSIMMA"] },
      { name: "MACD", measures: "Trend direction and momentum", priority: "Essential", builtin: "MACD", fields: ["macdD", "macdCrossD", "macdW"] },
      { name: "ADX", measures: "Strength of the prevailing trend", priority: "High", study: "adx", fields: ["adxD", "adxW"] },
      { name: "DMI (+DI / -DI)", measures: "Positive vs negative directional movement", priority: "High", study: "adx", fields: ["diBullD", "diBullW"] },
      { name: "Supertrend", measures: "Trend direction and trailing support / resistance", priority: "Medium", study: "supertrend", fields: ["supertrendUpD", "supertrendFlipD"] },
      { name: "Ichimoku Cloud", measures: "Trend, momentum and support / resistance", priority: "Medium", study: "ichimoku", fields: ["ichimokuCloudD", "ichimokuCloudW"] },
      { name: "Parabolic SAR", measures: "Trend reversal and trailing stop", priority: "Medium", study: "psar", fields: ["sarUpD", "sarUpW"] },
      { name: "Aroon", measures: "Trend emergence and direction", priority: "Medium", study: "aroon", fields: ["aroonUpD", "aroonDownD", "aroonOscD"] },
      { name: "Linear Regression Slope", measures: "Direction and rate of price trend", priority: "High", study: "lrslope", fields: ["lrSlopeD", "lrR2D", "lrSlopeW"] },
      { name: "Moving Average Ribbon", measures: "Trend alignment across multiple EMAs", priority: "High", builtin: "MMA groups (a 12-EMA ribbon)", fields: ["mmaW", "shortSpreadW", "expansionW"] },
    ],
  },
  {
    key: "momentum", title: "B. Momentum indicators", about: "Whether a stock is gaining or losing momentum.",
    items: [
      { name: "RSI (Relative Strength Index)", measures: "Momentum and overbought / oversold conditions", priority: "Essential", builtin: "RSI pane", fields: ["rsiD", "rsiW", "rsiDivergenceD"], pages: ["screens/RSIACC"] },
      { name: "Stochastic RSI", measures: "Momentum of RSI itself", priority: "High", study: "stochRsi", fields: ["stochRsiD", "stochRsiW"] },
      { name: "Stochastic Oscillator", measures: "Position of closing price within price range", priority: "Medium", study: "stoch", fields: ["stochKD", "stochDD"] },
      { name: "Rate of Change (ROC)", measures: "Percentage price change", priority: "High", study: "roc", fields: ["roc12D", "roc12W"] },
      { name: "Momentum", measures: "Absolute price momentum", priority: "Medium", study: "momentum", fields: [] },
      { name: "CCI", measures: "Deviation from average price", priority: "Medium", study: "cci", fields: ["cciD", "cciW"] },
      { name: "Williams %R", measures: "Price position within recent range", priority: "Medium", study: "willr", fields: ["willrD", "willrW"] },
      { name: "TRIX", measures: "Smoothed momentum and trend changes", priority: "Medium", study: "trix", fields: ["trixAboveD", "trixAboveW"] },
      { name: "PPO", measures: "Percentage-based moving average convergence", priority: "Medium", study: "ppo", fields: ["ppoD", "ppoHistUpD"] },
      { name: "RSI of RSI", measures: "Second-order momentum", priority: "High", fields: ["rsi2D", "rsi2W"], pages: ["screens/RSIMMA"] },
    ],
  },
  {
    key: "rs", title: "C. Relative strength indicators", about: "Whether a stock is outperforming its market.",
    items: [
      { name: "RSC (Relative Strength Comparative)", measures: "Stock performance vs benchmark", priority: "Essential", builtin: "RSC pane (pick Compare with)", fields: ["rscRising_country_W", "rscHigh_country_W"], pages: ["screens/RSCMMA", "rs"] },
      { name: "RSC EMA / MMA", measures: "Trend in relative strength", priority: "Essential", builtin: "MMA on the RSC pane", fields: ["rscBoxStateW", "rscBoxBreakoutW"], pages: ["screens/RSCMMA"] },
      { name: "RSI of RSC", measures: "Momentum of relative strength", priority: "Essential", study: "rsiRs", fields: ["rsiRscD", "rsiRscW", "rsiRscBoxBreakoutW"], pages: ["screens/RSCACC"] },
      { name: "RSI of RSI of RSC", measures: "Higher-order relative strength momentum", priority: "High", study: "rsiRs", fields: ["rsi2RscD", "rsi2RscW"], pages: ["screens/RSCACC"] },
      { name: "Relative Strength Ratio", measures: "Stock / index price ratio", priority: "Essential", study: "rsRatio", fields: ["rscRising_country_D"] },
      { name: "Relative Strength ROC", measures: "Change in relative performance", priority: "High", study: "rsRatio", fields: ["rscChg_country_1M", "rscChg_country_3M", "rscChg_country_6M", "rscChg_country_12M"] },
      { name: "Mansfield Relative Strength", measures: "Relative performance vs benchmark average", priority: "High", study: "mansfield", fields: ["mansfieldD", "mansfieldW", "mansfieldUpW"] },
      { name: "Relative Strength Ranking", measures: "Ranking against universe of stocks", priority: "Essential", fields: ["rsRank"], pages: ["rs"] },
      { name: "Sector Relative Strength", measures: "Stock vs sector performance", priority: "High", fields: ["rsRankSector", "rscRising_countrySector_W", "rscChg_countrySector_3M"] },
      { name: "Industry Relative Strength", measures: "Stock vs industry performance", priority: "High", fields: ["rsRankIndustry"], pages: ["glocom"] },
    ],
  },
  {
    key: "volatility", title: "D. Volatility indicators", about: "Consolidation, volatility contraction and potential breakouts.",
    items: [
      { name: "Bollinger Bands", measures: "Price dispersion around moving average", priority: "Essential", study: "bb", fields: ["bbPctBD", "bbPctBW"] },
      { name: "Bollinger Band Width", measures: "Expansion / contraction in volatility", priority: "Essential", study: "bbpct", fields: ["bbWidthD", "bbWidthLowD", "bbWidthLowW"] },
      { name: "ATR", measures: "Average True Range", priority: "Essential", study: "atr", fields: [] },
      { name: "ATR %", measures: "Volatility relative to price", priority: "High", study: "atrPct", fields: ["atrPctD", "atrPctW"] },
      { name: "Keltner Channels", measures: "Volatility-based price channels", priority: "High", study: "keltner", fields: [] },
      { name: "Donchian Channels", measures: "Highest high and lowest low", priority: "High", study: "donchian", fields: ["donchian20BreakD"] },
      { name: "Historical Volatility", measures: "Statistical price volatility", priority: "High", study: "hv", fields: ["hv20D", "hv20W"] },
      { name: "Standard Deviation", measures: "Price dispersion", priority: "Medium", study: "stddev", fields: [] },
      { name: "Choppiness Index", measures: "Trending vs sideways market", priority: "High", study: "chop", fields: ["chopD", "chopW"] },
      { name: "Squeeze Indicator", measures: "Bollinger / Keltner volatility compression", priority: "High", study: "squeeze", fields: ["squeezeOnD", "squeezeFiredD", "squeezeOnW"] },
    ],
  },
  {
    key: "volume", title: "E. Volume indicators", about: "Whether price moves have meaningful volume participation.",
    items: [
      { name: "Volume SMA", measures: "Average trading volume", priority: "Essential", study: "rvol", builtin: "Volume bars", fields: ["volRatio"] },
      { name: "Relative Volume (RVOL)", measures: "Current volume vs normal volume", priority: "Essential", study: "rvol", fields: ["rvolD", "rvolW", "unusualVolume"] },
      { name: "OBV", measures: "On Balance Volume", priority: "Essential", study: "obv", fields: ["obvRisingD", "obvRisingW"] },
      { name: "Volume Price Trend (VPT)", measures: "Price-adjusted volume flow", priority: "High", study: "pvt", fields: ["pvtRisingD"] },
      { name: "Accumulation / Distribution", measures: "Buying vs selling pressure", priority: "High", study: "ad", fields: ["adRisingD", "accumulation", "distribution"] },
      { name: "Chaikin Money Flow (CMF)", measures: "Money flow pressure", priority: "High", study: "cmf", fields: ["cmfD", "cmfW"] },
      { name: "Money Flow Index (MFI)", measures: "Volume-weighted momentum", priority: "High", study: "mfi", fields: ["mfiD", "mfiW"] },
      { name: "VWAP", measures: "Volume-weighted average price", priority: "High", study: "vwap", fields: [] },
      { name: "Force Index", measures: "Price movement supported by volume", priority: "Medium", study: "force", fields: ["forceUpD"] },
      { name: "Ease of Movement", measures: "Price movement relative to volume", priority: "Medium", study: "eom", fields: ["eomUpD"] },
      { name: "Volume Oscillator", measures: "Short-term vs long-term volume", priority: "High", study: "volosc", fields: ["volOscD"] },
    ],
  },
  {
    key: "structure", title: "F. Support, resistance and price structure", about: "Entry points and breakouts.",
    items: [
      { name: "Pivot Points", measures: "Potential support and resistance", priority: "Medium", study: "pivots", fields: [] },
      { name: "Fibonacci Retracement", measures: "Retracement levels", priority: "High", builtin: "Fib switch and the Fibonacci drawing tool", fields: [] },
      { name: "Fibonacci Extension", measures: "Potential price targets", priority: "Medium", builtin: "Fibonacci extension drawing tool", fields: [] },
      { name: "Horizontal Support / Resistance", measures: "Important price levels", priority: "Essential", builtin: "S/R switch and horizontal-line tool", fields: [] },
      { name: "Trendlines", measures: "Directional price structure", priority: "Essential", builtin: "Trendline and channel drawing tools", fields: [] },
      { name: "Price Channels", measures: "Upper and lower trading boundaries", priority: "High", study: "donchian", fields: [] },
      { name: "Donchian Breakout", measures: "Breakout above previous highs", priority: "High", study: "turtle", fields: ["donchian20BreakD", "donchian20BreakW", "newHigh20"] },
      { name: "52-week High / Low", measures: "Position relative to yearly extremes", priority: "High", fields: ["atHigh52", "atLow52", "pctFromLow52"] },
      { name: "52-week High Proximity", measures: "Distance from yearly high", priority: "Essential", fields: ["pctFromHigh52", "nearHigh52"] },
      { name: "Fractals / Swing High-Low", measures: "Identification of price pivots", priority: "High", study: "fractals", fields: ["pctFromSwingHigh", "pctFromSwingLow"] },
      { name: "Volume Profile", measures: "Volume concentration at price levels", priority: "High", builtin: "VP switch and anchored-profile tool", fields: [] },
      { name: "Anchored VWAP", measures: "Volume-weighted price from a selected event", priority: "High", builtin: "Anchored VWAP drawing tool (click a candle)", fields: [] },
    ],
  },
  {
    key: "advanced", title: "2. Additional advanced indicators", about: "For a professional stock research platform.",
    items: [
      { name: "Relative Rotation Graph (RRG)", measures: "Leading, weakening, lagging and improving stocks / sectors", priority: "Essential", study: "rrg", fields: ["rrgW", "rrgRatioW", "rrgMomW"], pages: ["rotation"] },
      { name: "Mansfield RS", measures: "Long-term market outperformance", priority: "High", study: "mansfield", fields: ["mansfieldW", "mansfieldUpW"] },
      { name: "TTM Squeeze", measures: "Volatility compression before potential expansion", priority: "High", study: "squeeze", fields: ["squeezeOnD", "squeezeFiredD", "squeezeMomUpD"] },
      { name: "VCP (Volatility Contraction Pattern)", measures: "Progressively tightening price ranges", priority: "Essential", study: "vcp", fields: ["vcp", "vcpContractions", "vcpBreak"] },
      { name: "Darvas Box", measures: "Consolidation and breakout levels", priority: "High", study: "darvas", fields: ["darvas", "darvasBreakRecent"] },
      { name: "Turtle Trading Breakout", measures: "Breakout above 20 / 55-day highs", priority: "High", study: "turtle", fields: ["donchian20BreakD", "donchian55BreakD"] },
      { name: "Wyckoff Accumulation / Distribution", measures: "Accumulation and distribution structures", priority: "High", study: "wyckoff", fields: ["wyckoff", "wyckoffEvent"] },
      { name: "Price Volume Trend", measures: "Divergence between price and volume", priority: "High", study: "pvt", fields: ["pvtRisingD", "pvDivergence"] },
      { name: "Relative Volume Breakout", measures: "Unusual participation during breakouts", priority: "Essential", study: "rvol", fields: ["rvolBreakoutD", "breakoutVolume"] },
      { name: "Linear Regression Channel", measures: "Trend direction and deviation", priority: "High", study: "lrchannel", fields: ["lrSlopeD", "lrR2D"] },
      { name: "Ulcer Index", measures: "Downside volatility and drawdown risk", priority: "Medium", study: "ulcer", fields: ["ulcerD", "ulcerW"] },
      { name: "Beta", measures: "Sensitivity relative to benchmark", priority: "High", study: "beta", fields: ["betaD", "betaW"] },
      { name: "Correlation", measures: "Relationship with benchmark or other stocks", priority: "High", study: "beta", fields: ["corrD", "corrW"] },
      { name: "Hurst Exponent", measures: "Trend persistence vs mean reversion", priority: "Medium", study: "hurst", fields: ["hurst"] },
      { name: "Fractal Dimension", measures: "Price-series complexity", priority: "Low", study: "hurst", fields: ["fractalDim"] },
    ],
  },
];

/** Ready screens built from the list (Screener presets), so a reading can be found across the market. */
export const LIST_PRESETS = [
  { name: "Technical rating Strongly Bullish on daily and weekly", conditions: [{ field: "ratingD", op: "is", value: "Strongly Bullish" }, { field: "ratingW", op: "is", value: "Strongly Bullish" }] },
  { name: "Technical rating Strongly Bearish on daily and weekly", conditions: [{ field: "ratingD", op: "is", value: "Strongly Bearish" }, { field: "ratingW", op: "is", value: "Strongly Bearish" }] },
  { name: "Technical rating Bullish or better on the monthly", conditions: [{ field: "ratingScoreM", op: ">=", value: 0.1 }] },
  { name: "TTM squeeze fired, momentum rising (daily)", conditions: [{ field: "squeezeFiredD", op: "is true" }, { field: "squeezeMomUpD", op: "is true" }] },
  { name: "In a squeeze on the weekly", conditions: [{ field: "squeezeOnW", op: "is true" }] },
  { name: "VCP setups (daily)", conditions: [{ field: "vcp", op: "is true" }] },
  { name: "Darvas box breakout (last 5 days)", conditions: [{ field: "darvasBreakRecent", op: "is true" }] },
  { name: "Turtle 55-day breakout", conditions: [{ field: "donchian55BreakD", op: "is true" }] },
  { name: "Relative-volume breakout (20-day high on >= 2x volume)", conditions: [{ field: "rvolBreakoutD", op: "is true" }] },
  { name: "RRG Leading vs country (weekly)", conditions: [{ field: "rrgW", op: "is", value: "Leading" }] },
  { name: "RRG Improving vs country (weekly)", conditions: [{ field: "rrgW", op: "is", value: "Improving" }] },
  { name: "Mansfield RS above zero, RSC rising (weekly)", conditions: [{ field: "mansfieldUpW", op: "is true" }, { field: "rscRising_country_W", op: "is true" }] },
  { name: "Top decile RS in its sector", conditions: [{ field: "rsRankSector", op: ">=", value: 90 }] },
  { name: "Bollinger bandwidth at a 6-month low (daily)", conditions: [{ field: "bbWidthLowD", op: "is true" }] },
  { name: "Wyckoff accumulation with a spring", conditions: [{ field: "wyckoff", op: "is", value: "accumulation" }, { field: "wyckoffEvent", op: "is", value: "spring" }] },
  { name: "Strong trend: ADX > 25 with +DI above -DI (daily)", conditions: [{ field: "adxD", op: ">", value: 25 }, { field: "diBullD", op: "is true" }] },
  { name: "Persistent trend (Hurst > 0.6)", conditions: [{ field: "hurst", op: ">", value: 0.6 }, { field: "trendUpD", op: "is true" }] },
];
