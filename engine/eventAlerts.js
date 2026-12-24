// Three more kinds of alert: intraday readings from 5-minute bars, raw-material moves that touch watchlist companies, and theme filings. Pure.
import { rsi } from "./indicators.js";
export const INTRADAY_EVENTS = { rsiHigh: "RSI (5-minute) went above 70", rsiLow: "RSI (5-minute) went below 30", vwapUp: "Price crossed above the day's average price (VWAP)", vwapDown: "Price crossed below the day's average price (VWAP)", orbUp: "Price broke above the first 15 minutes' high", orbDown: "Price broke below the first 15 minutes' low" };
/** bars: today's 5-minute bars [{time, open, high, low, close, volume}] -> events true on the newest bar. */
export function intradayEvents(bars, want = {}) {
  const n = bars?.length || 0, out = [];
  if (n < 4) return out;
  const c = bars.map((b) => b.close), last = c[n - 1], prev = c[n - 2], add = (e, value) => want[e] && out.push({ event: e, value: Math.round(value * 100) / 100 });
  if (n > 15) { const r = rsi(c, 14), a = r[n - 2], b = r[n - 1]; if (a != null && b != null) { if (a <= 70 && b > 70) add("rsiHigh", b); if (a >= 30 && b < 30) add("rsiLow", b); } }
  let pv = 0, v = 0; const vwap = bars.map((b) => { pv += ((b.high + b.low + b.close) / 3) * (b.volume || 0); v += b.volume || 0; return v > 0 ? pv / v : null; });
  if (vwap[n - 2] != null) { if (prev <= vwap[n - 2] && last > vwap[n - 1]) add("vwapUp", last); if (prev >= vwap[n - 2] && last < vwap[n - 1]) add("vwapDown", last); }
  const open = bars.slice(0, 3), hi = Math.max(...open.map((b) => b.high)), lo = Math.min(...open.map((b) => b.low));
  if (prev <= hi && last > hi) add("orbUp", last); if (prev >= lo && last < lo) add("orbDown", last);
  return out;
}
/** series {dates, close} -> the change over the last `days` readings, in %, or null when stale or short. */
export function weekMove(series, today, days = 5) {
  const n = series?.close?.length || 0;
  if (n <= days || (Date.parse(today) - Date.parse(series.dates[n - 1])) / 864e5 > 6) return null;
  const a = series.close[n - 1 - days], b = series.close[n - 1];
  return a > 0 && b > 0 ? { pct: (b / a - 1) * 100, date: series.dates[n - 1] } : null;
}
/** Which of these companies buy or sell the material. items: [{symbol, buys, sells}] */
export function touched(items, key) {
  return { costs: items.filter((x) => x.buys?.includes(key)).map((x) => x.symbol), sells: items.filter((x) => x.sells?.includes(key)).map((x) => x.symbol) };
}
export function materialText(name, move, t) {
  const up = move.pct > 0, list = (a) => `${a.slice(0, 8).join(", ")}${a.length > 8 ? ` and ${a.length - 8} more` : ""}`;
  return `${name} ${up ? "rose" : "fell"} ${Math.abs(move.pct).toFixed(1)}% in a week.${t.costs.length ? ` It is a cost for ${list(t.costs)}.` : ""}${t.sells.length ? ` It is a product of ${list(t.sells)}.` : ""}`;
}
