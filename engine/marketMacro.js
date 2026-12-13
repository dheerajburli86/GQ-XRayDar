// Market Macro Analytics: an index level against market breadth, month by month.
// Breadth = share of stocks whose close on the last trading day of the month is above their own 200-day (or 50-day)
// simple average. Rows are stored by the database (tas_macro_breadth, tas_macro_index; built by pg_cron tas_mm_tick).
// Pure functions only, shared by the page and the tests.

export const MM_MARKETS = {
  India: {
    ccy: "INR", indices: [["NIFTY 50", "Nifty 50"], ["NIFTY 500", "Nifty 500"]],
    thresholds: [[0, "All stocks"], [500e7, "₹500 Cr +"], [1000e7, "₹1,000 Cr +"], [5000e7, "₹5,000 Cr +"], [20000e7, "₹20,000 Cr +"], [100000e7, "₹1 lakh Cr +"]],
    defaultThreshold: 1000e7,
  },
  US: {
    ccy: "USD", indices: [["^GSPC", "S&P 500"]],
    thresholds: [[0, "All stocks"], [300e6, "$300M +"], [1e9, "$1B +"], [2e9, "$2B +"], [10e9, "$10B +"], [50e9, "$50B +"]],
    defaultThreshold: 1e9,
  },
  Global: {
    ccy: "USD", indices: [["ACWI", "MSCI ACWI (iShares ETF)"], ["URTH", "MSCI World (iShares ETF)"]],
    thresholds: [[0, "All stocks"], [300e6, "$300M +"], [1e9, "$1B +"], [2e9, "$2B +"], [10e9, "$10B +"], [50e9, "$50B +"]],
    defaultThreshold: 1e9,
  },
};

/**
 * One row per month: { month, asOf, close, pct, n, above } for the chosen index, cap threshold and average (200 | 50).
 * Months without an index close or without any stock counted are left out. `minStocks` drops months with too few stocks.
 */
export function buildSeries(breadthRows, indexRows, { symbol, threshold, ma = 200, minStocks = 20 } = {}) {
  const idx = new Map((indexRows || []).filter((r) => r.symbol === symbol).map((r) => [String(r.month).slice(0, 7), r]));
  const out = [];
  for (const r of breadthRows || []) {
    if (Number(r.threshold) !== Number(threshold)) continue;
    const key = String(r.month).slice(0, 7), ix = idx.get(key);
    const n = ma === 50 ? r.n50 : r.n200, above = ma === 50 ? r.a50 : r.a200;
    if (!ix || !(n >= minStocks)) continue;
    out.push({ month: key, asOf: String(r.as_of).slice(0, 10), close: Number(ix.close), idxAsOf: String(ix.as_of).slice(0, 10), pct: above / n, n, above });
  }
  return out.sort((a, b) => (a.month < b.month ? -1 : 1));
}

/** Keep the last `months` months (null = all). */
export const sliceMonths = (rows, months) => (months ? rows.slice(Math.max(0, rows.length - months)) : rows);

/**
 * The month to compare today with. Default: the month of the highest index close in the window, leaving out the
 * last `skip` months (so "today" is not compared with itself). Returns an index into rows, or -1.
 */
export function peakMonth(rows, skip = 2) {
  let best = -1;
  for (let i = 0; i < rows.length - skip; i++) if (best < 0 || rows[i].close > rows[best].close) best = i;
  return best;
}

/** The comparison of two months, in plain numbers (fractions). */
export function compare(a, b) {
  if (!a || !b) return null;
  return {
    from: a, to: b,
    indexChg: b.close / a.close - 1,
    breadthChgPts: b.pct - a.pct,        // percentage points as a fraction (0.46 - 0.82 = -0.36)
    breadthRatio: a.pct > 0 ? b.pct / a.pct : null,
  };
}

/**
 * The exhibit's headline in plain words, e.g. "Same Nifty 50, about half the breadth".
 * Index "about the same" = within 5% of the comparison month.
 */
export function headline(cmp, indexName) {
  if (!cmp) return "";
  const { indexChg, breadthRatio } = cmp;
  const idx = Math.abs(indexChg) <= 0.05 ? `Same ${indexName}` : indexChg > 0 ? `${indexName} higher` : `${indexName} lower`;
  if (breadthRatio == null) return idx;
  let br;
  if (breadthRatio <= 0.35) br = "a third of the breadth or less";
  else if (breadthRatio <= 0.62) br = "about half the breadth";
  else if (breadthRatio <= 0.85) br = "less breadth";
  else if (breadthRatio < 1.15) br = "similar breadth";
  else if (breadthRatio < 1.6) br = "more breadth";
  else br = "much wider breadth";
  return `${idx}, ${br}`;
}

/** Divergence flag for the latest month: index near its window high while breadth is in the lower part of its range. */
export function divergence(rows) {
  if (rows.length < 12) return null;
  const last = rows[rows.length - 1];
  const hi = Math.max(...rows.map((r) => r.close));
  const pcts = rows.map((r) => r.pct).sort((a, b) => a - b);
  const rank = pcts.filter((p) => p <= last.pct).length / pcts.length; // percentile of today's breadth in the window
  const nearHigh = last.close >= hi * 0.97;
  const reading = !nearHigh ? "off-high" : rank <= 0.4 ? "narrow" : rank < 0.6 ? "mixed" : "broad";
  return { nearHigh, breadthPctile: rank, narrow: reading === "narrow", reading };
}
