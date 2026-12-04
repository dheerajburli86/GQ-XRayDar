// ETF fund performance, read from the heatmap dashboard's `etf_performance` table (refresh_etf_performance(), every
// ETF recomputed about once a day from its stored closes). PRICE returns only: dividends are not in the closes, so
// income funds look weaker than their total return. Figures arrive in percent (fmtPct's unit); beta / correlation /
// return-to-risk are plain ratios. This module only normalises and ranks; it computes no returns itself.

export const PERF_PERIODS = [["ret_1m", "1M"], ["ret_3m", "3M"], ["ret_6m", "6M"], ["ret_ytd", "YTD"], ["ret_1y", "1Y"], ["cagr_3y", "3Y CAGR"], ["cagr_5y", "5Y CAGR"], ["cagr_10y", "10Y CAGR"], ["cagr_inception", "Since inception (CAGR)"]];
export const PERF_RISK = [["vol_1y", "Volatility 1Y"], ["vol_3y", "Volatility 3Y"], ["max_dd_1y", "Max drawdown 1Y"], ["max_dd_3y", "Max drawdown 3Y"], ["max_dd_all", "Max drawdown (all)"]];
export const PERF_NOTE = "Price returns from the stored daily closes (no dividends). Benchmark: Nifty 50 for India ETFs, S&P 500 for US ETFs. Computed by the heatmap dashboard about once a day.";

const num = (x) => (x == null || x === "" || !Number.isFinite(+x) ? null : +x);

/** One stored row -> the shape the pages read (numbers as numbers, calendar years sorted newest first). */
export function normalisePerf(r) {
  if (!r) return null;
  const o = { id: String(r.instrument_id), universe: r.universe, market: r.universe === "india_etfs" ? "India" : r.universe === "us_etfs" ? "US" : r.universe, symbol: r.symbol, asOf: r.as_of, inception: r.inception, lastClose: num(r.last_close), benchmark: r.benchmark || null, computedAt: r.computed_at };
  for (const k of ["ret_1m", "ret_3m", "ret_6m", "ret_ytd", "ret_1y", "cagr_3y", "cagr_5y", "cagr_10y", "cagr_inception", "vol_1y", "vol_3y", "max_dd_1y", "max_dd_3y", "max_dd_all", "return_risk_1y", "beta_1y", "corr_1y", "bench_ret_1y", "bench_cagr_3y", "bench_cagr_5y", "excess_1y", "excess_3y", "excess_5y"]) o[k] = num(r[k]);
  const cal = r.calendar && typeof r.calendar === "object" ? r.calendar : {};
  o.calendar = Object.entries(cal).map(([y, v]) => ({ year: +y, ret: num(v) })).filter((x) => x.year > 1900 && x.ret != null).sort((a, b) => b.year - a.year);
  o.years = o.inception && o.asOf ? (Date.parse(o.asOf) - Date.parse(o.inception)) / (365.25 * 86400000) : null;
  return o;
}

/** Rank within a list on one field (1 = highest; for drawdowns and volatility "highest" is the least negative / lowest risk when lowerIsBetter). */
export function rankBy(rows, key, { lowerIsBetter = false } = {}) {
  const has = rows.filter((r) => r[key] != null).sort((a, b) => (lowerIsBetter ? a[key] - b[key] : b[key] - a[key]));
  const pos = new Map(has.map((r, i) => [r.id, i + 1]));
  return { rank: (r) => pos.get(r.id) ?? null, of: has.length };
}
