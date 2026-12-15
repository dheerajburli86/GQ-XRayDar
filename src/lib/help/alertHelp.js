// Plain-English meaning of every alert and condition on the Alerts page (shown on hover and under the picker).
// Written for someone who knows no finance. Keys are the rule keys of engine/rules.js, engine/alerts.js templates
// and engine/deriv/alerts.js; tests/alertHelp.test.mjs fails if a rule has no sentence here.

export const RULE_HELP = {
  rsi_cross_above: "RSI measures how strongly a price has been rising (0 to 100). Fires on the candle where it climbs above your level; above 70 is usually called 'overbought', meaning the rise has been unusually fast.",
  rsi_cross_below: "RSI measures how strongly a price has been rising (0 to 100). Fires on the candle where it drops below your level; below 30 is usually called 'oversold', meaning the fall has been unusually fast.",
  macd_bull_cross: "MACD compares a fast and a slow average of the price. Fires when its line moves above its signal line: short-term momentum turning up.",
  macd_bear_cross: "MACD compares a fast and a slow average of the price. Fires when its line moves below its signal line: short-term momentum turning down.",
  price_cross_above_sma: "Fires on the candle where the closing price moves from below to above its plain average of the last N candles: often read as the trend turning up.",
  price_cross_below_sma: "Fires on the candle where the closing price moves from above to below its plain average of the last N candles: often read as the trend turning down.",
  price_cross_above_ema: "Like the average cross, but with an exponential average that weights recent prices more, so it reacts faster.",
  price_cross_below_ema: "Like the average cross, but with an exponential average that weights recent prices more, so it reacts faster.",
  price_above: "Fires the first time the closing price ends above the price you type.",
  price_below: "Fires the first time the closing price ends below the price you type.",
  golden_cross: "The 50-candle average rises above the 200-candle average: a slow, widely watched sign that a long uptrend may be starting.",
  death_cross: "The 50-candle average falls below the 200-candle average: a slow, widely watched sign that a long downtrend may be starting.",
  bb_break_upper: "Bollinger bands are a channel around the 20-candle average, two standard deviations wide. Closing above the top band means an unusually big move up.",
  bb_break_lower: "Bollinger bands are a channel around the 20-candle average, two standard deviations wide. Closing below the bottom band means an unusually big move down.",
  new_high_n: "Fires when the close is the highest of the last N candles (52 weekly candles = a 52-week high).",
  new_low_n: "Fires when the close is the lowest of the last N candles (52 weekly candles = a 52-week low).",
  mma_compression: "The short-term moving averages (3 to 15 candles) bunch up within the spread you set. Tight bunching often comes just before a big move, in either direction.",
};

export const TEMPLATE_HELP = {
  rsc_mma: "Two things at once: the stock is beating its own market over recent weeks (relative strength rising) AND its weekly moving averages are stacked in rising order (a clean uptrend).",
  ww_rsc: "The stock's share of its sector is growing (Weight Watcher) AND it is beating its market: money is moving towards it.",
  high52_volume: "A new 52-week high on at least 1.5 times the usual trading volume: a breakout with many buyers behind it.",
  fund_breakout: "The company's results are improving AND the price has just broken out of a range: business and chart agree.",
  sector_rsc_ewcw: "A whole sector is beating its market AND its average stock is doing better than its biggest ones: the move is broad, not just a few giants.",
  custom: "Your own conditions. With ALL, every condition must be true together; with ANY, one is enough.",
};

export const DERIV_HELP = {
  fut_price_above: "The futures contract's price closes above your level.",
  fut_price_below: "The futures contract's price closes below your level.",
  oi_spike: "Open interest (contracts still open) jumped in one session: many new positions were opened.",
  oi_drop: "Open interest fell sharply in one session: many traders closed their positions.",
  oi_flip: "The day's reading of who is adding positions switched between buyers (long build-up) and sellers (short build-up).",
  pcr_high: "Put-call ratio: open puts divided by open calls. A high value means many traders hold downside protection.",
  pcr_low: "Put-call ratio: open puts divided by open calls. A low value means few traders are protecting against a fall.",
  pcr_extreme_z: "The put-call ratio is unusually far from its normal level of the last 60 sessions.",
  mwpl_near_ban: "The stock's total F&O positions are close to the exchange's limit; past it, no new positions are allowed.",
  mwpl_ban: "The exchange has put the stock in the F&O ban: only closing existing positions is allowed.",
  mwpl_exit_ban: "The stock has left the F&O ban list; new positions are allowed again.",
  basis_anomaly: "The gap between the futures price and the share price is unusually wide.",
  iv_rank_above: "Implied volatility (how big a move options are pricing in) is high compared with its own past year.",
  iv_rank_below: "Implied volatility is low compared with its own past year: options are cheap.",
  iv_pct_above: "Implied volatility was lower than today on most days of the past year.",
  iv_crush: "Option prices' expected move fell sharply in one session, often right after results or an event.",
  iv_expansion: "Option prices' expected move rose sharply in one session: traders expect bigger swings.",
  skew_shift: "The price gap between downside and upside options changed a lot in one session.",
  term_inversion: "Near-month options price in bigger moves than next month's: traders expect something soon.",
  gamma_flip_cross: "The price crossed the level where option dealers' hedging is estimated to switch from calming moves to amplifying them (a model estimate).",
  unusual_options: "Options trading volume is far above its normal level.",
  wall_breach_call: "The price closed above the strike with the most open calls, often watched as a ceiling.",
  wall_breach_put: "The price closed below the strike with the most open puts, often watched as a floor.",
  wall_shift: "The strike with the most open calls or puts moved: the level traders watch has changed.",
  price_oi_divergence: "Price and open interest moved in opposite directions by more than your limits.",
  pnl_target: "Your saved practice position's profit reached the amount you set.",
  stop_loss: "Your saved practice position's loss reached the amount you set.",
  breakeven_near: "The price is close to a level where your position stops making or losing money.",
  pop_drop: "The estimated chance that your position ends in profit fell below your level.",
  margin_spike: "The estimated margin (money blocked by the broker) for your position is above your amount.",
  physical_delivery: "A stock futures or options contract is close to expiry; stock contracts settle by delivering the shares.",
};

export const ALERT_TAB_HELP = {
  indicator: "Alerts on one chart signal (RSI, MACD, averages, highs ...) for a stock or a whole watchlist. Fires once, on the candle where the condition becomes true.",
  combo: "Alerts that need several conditions together, across the whole market or a watchlist, country or sector. Weinstein alerts (stage change, Stage 2A / 2B, Mansfield RS crossing zero, becoming top-down aligned) are here too, at most once a week per stock.",
  watchlist: "One switch per watchlist: a message when any stock on it moves more than the % you choose in a day, reaches the target or hits the stop you set on the list, or makes a new 52-week high or low. Uses the live price while Indian and US markets are open.",
  deriv: "Alerts on futures and options: open interest, put-call ratio, volatility, the F&O ban list and your practice positions.",
  inbox: "Every alert that has fired, newest first, and where it was delivered.",
  telegram: "Link Telegram to get alerts as messages, and choose daily or weekly summaries.",
  card: "Replays an alert over past prices to show how often it fired and what happened next. History, not a forecast.",
};

export const ruleHelp = (rule) => RULE_HELP[rule] || "";
