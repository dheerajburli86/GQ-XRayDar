// The figures beside a stock in XRDinvesting: returns over a week, month, half year and year, the 52-week range and a one-month line. Returns are fractions.
import { changeOverDated } from "./lookback.js";

/** bars: {time, high, low, close} oldest first; now: {price, date} = the price shown (live or the last close). A span longer than the history stays null. */
export function miniStats(bars, now = null) {
  const time = [...(bars?.time || [])], close = [...(bars?.close || [])], n = time.length; if (!n && now?.price == null) return null;
  if (now?.price != null && now.date) { if (!n || now.date > time[n - 1]) { time.push(now.date); close.push(now.price); } else if (now.date === time[n - 1]) close[n - 1] = now.price; }
  const last = time.length - 1, ret = (b) => { const v = changeOverDated(time, close, b); return v == null ? null : v / 100; }, from = new Date(Date.parse(`${time[last]}T00:00:00Z`) - 365 * 864e5).toISOString().slice(0, 10);
  let hi = -Infinity, lo = Infinity; for (let i = 0; i <= last; i++) if (time[i] >= from) { hi = Math.max(hi, close[i], bars?.high?.[i] ?? -Infinity); lo = Math.min(lo, close[i], bars?.low?.[i] > 0 ? bars.low[i] : Infinity); }
  const whole = time[0] <= new Date(Date.parse(from) + 10 * 864e5).toISOString().slice(0, 10); // less than a year of prices: the range is since the first one
  return { w1: ret(5), m1: ret(21), m6: ret(126), y1: ret(252), hi, lo, whole, spark: close.slice(-23) };
}
/** At most `max` points of a line, first and last always kept. */
export function thin(dates, vals, max = 420) {
  const n = dates.length; if (n <= max) return { dates, vals }; const d = [], v = []; for (let i = 0; i < max; i++) { const k = Math.round((i * (n - 1)) / (max - 1)); d.push(dates[k]); v.push(vals[k]); } return { dates: d, vals: v };
}
