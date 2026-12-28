// Portfolio Time Machine (owner's list, 20 Dec 2026): "what did my portfolio look like on this date?"
// Same rule as the market Time Machine: every input is cut at the date FIRST. Trades after the date, closes after the date and
// later splits are not seen by the replay. The reveal (`holdThenReveal`) is a separate function that is only called on request.
import { cleanTxs, runLedger, holdings, valueHistory, allocation } from "./portfolio.js";

export const PORTFOLIO_TM_VERSION = "1.0";

const lastLE = (a, d) => { let lo = 0, hi = a.length - 1, k = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (a[m] <= d) { k = m; lo = m + 1; } else hi = m - 1; } return k; };

/** Transactions on or before the date (cleaned, in date order). */
export function cutTxs(list, date) { return cleanTxs(list).txs.filter((t) => t.date <= date); }

/** Each series cut at the date: only bars on or before it. A series with no bar by then is kept empty (the ref was not priceable yet). */
export function cutSeries(series, date) {
  const out = new Map();
  for (const [ref, s] of series || []) {
    const k = s?.time?.length ? lastLE(s.time, date) : -1;
    out.set(ref, { ...s, time: k >= 0 ? s.time.slice(0, k + 1) : [], close: k >= 0 ? s.close.slice(0, k + 1) : [] });
  }
  return out;
}

/**
 * The portfolio as it stood on `date`.
 * list: the portfolio's transactions; series: Map(ref -> {time, close, currency}); opts: {ccyOf, fxAt, cashAccount, labelOf, sectorOf, staleDays}.
 * `fxAt(ccy, d)` is asked only for dates on or before `date`. Returns null when nothing had been bought yet.
 */
export function portfolioAt(list, series, date, { ccyOf = () => null, fxAt = () => 1, cashAccount = null, sectorOf = () => null, staleDays = 10 } = {}) {
  const txs = cutTxs(list, date);
  if (!txs.length) return { version: PORTFOLIO_TM_VERSION, date, empty: true, firstTrade: cleanTxs(list).txs[0]?.date || null };
  const S = cutSeries(series, date);
  const ledger = runLedger(txs, { ccyOf, fxAt: (c, d) => fxAt(c, d <= date ? d : date), cashAccount });
  const hist = valueHistory(txs, S, { fxAt, end: date, cashAccount });
  const quote = (ref) => {
    const s = S.get(ref), k = s?.time?.length ? s.time.length - 1 : -1;
    if (k < 0) return null;
    const m = hist.scale?.get(ref) ?? 1; // a stored close already carries later splits; the shares held that day do not
    return { price: s.close[k] * m, prevClose: k > 0 ? s.close[k - 1] * m : null, currency: s.currency, date: s.time[k] };
  };
  const hold = holdings(ledger, { quote, fxNow: (c) => fxAt(c, date) });
  const open = hold.rows.filter((r) => r.open);
  const day = (a, b) => (Date.parse(a) - Date.parse(b)) / 864e5;
  const stale = open.filter((r) => r.priceDate && day(date, r.priceDate) > staleDays).map((r) => ({ ref: r.ref, priceDate: r.priceDate }));
  const noPrice = open.filter((r) => r.price == null).map((r) => r.ref);
  const n = hist.dates.length, twr = n ? hist.twr[n - 1] - 1 : null;
  const alloc = allocation(open, (r) => sectorOf(r.ref) || "Unclassified");
  return {
    version: PORTFOLIO_TM_VERSION, date, empty: false, firstTrade: txs[0].date, trades: txs.length,
    totals: hold.totals, rows: open.map((r) => ({ ...r, scale: hist.scale?.get(r.ref) ?? 1 })), closed: hold.rows.filter((r) => !r.open), alloc,
    history: { dates: hist.dates, value: hist.value, twr: hist.twr }, twr,
    stale, noPrice, warnings: ledger.warnings || [],
    note: "Built only from trades and closes dated on or before this day. Prices are the stored closes; later splits and later trades are not applied.",
  };
}

/**
 * Reveal step, kept apart: take the positions held on `date` and leave them alone (no new trades), then value them at later
 * dates. Answers "what happened to what I held that day". Returns {afterDays: {7: {value, pct} | null, ...}}.
 */
export function holdThenReveal(rows, series, date, { fxAt = () => 1, days = [7, 30, 91, 365], cashBase = 0 } = {}) {
  const valueOn = (d) => {
    let v = cashBase, ok = true;
    for (const r of rows) {
      const s = series.get(r.ref), k = s?.time?.length ? lastLE(s.time, d) : -1;
      if (k < 0) { ok = false; continue; }
      v += r.qty * (r.scale ?? 1) * s.close[k] * (fxAt(s.currency, d) ?? 1);
    }
    return ok ? v : null;
  };
  const v0 = valueOn(date), out = {};
  let newest = ""; for (const s of series.values()) if (s?.time?.length && s.time[s.time.length - 1] > newest) newest = s.time[s.time.length - 1];
  for (const dd of days) {
    const t = new Date(Date.parse(date) + dd * 864e5).toISOString().slice(0, 10);
    const v = newest >= t ? valueOn(t) : null;
    out[dd] = v != null && v0 > 0 ? { date: t, value: v, pct: (v / v0 - 1) * 100 } : null;
  }
  return { start: v0, afterDays: out, note: "These positions held unchanged. It ignores trades you made after the date." };
}
