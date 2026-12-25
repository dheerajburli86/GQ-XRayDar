// The mood of a market as one number a day: the average of two shares, stocks above their 200-day average and stocks whose yellow averages (weekly
// EMAs 3-15) all stand above the red ones (30-60), each group in order, the nightly run's own rule. Used by the one-picture view and the MCP tool. A description of closes, never a forecast.
import { ema, aggregate, mmaState } from "./indicators.js";
import { METHODOLOGY } from "./methodology.js";
const { mmaShort, mmaLong } = METHODOLOGY.indicators;
const mean = (a) => { const v = a.filter((x) => x != null && Number.isFinite(x)); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };
export const moodOf = (above, yellow) => (above == null || yellow == null ? null : mean([above, yellow]));
/** From the stored breadth of a market ({dates, pct200, pctBullMma}, in percent) -> the last `days` calendar days. */
export function moodFromBreadth(b, days = 183) {
  if (!b?.dates?.length) return null;
  const last = b.dates.at(-1), from = new Date(Date.parse(last) - days * 86400e3).toISOString().slice(0, 10), out = [];
  for (let i = 0; i < b.dates.length; i++) { if (b.dates[i] < from) continue; const wd = new Date(b.dates[i]).getUTCDay(); if (wd === 0 || wd === 6) continue; const a = b.pct200[i], y = b.pctBullMma[i], m = moodOf(a, y); if (m != null) out.push({ d: b.dates[i], above: a, yellow: y, mood: m }); }
  return out.length ? out : null;
}
/** From closes: list of {time, close}. A stock counts on a day only when it has 200 closes (60 weekly candles for the averages). */
export function moodFromCloses(list, { days = 183 } = {}) {
  const cal = new Map(); // date -> counts
  let last = ""; for (const b of list) if (b.time.length && b.time.at(-1) > last) last = b.time.at(-1);
  if (!last) return null;
  const from = new Date(Date.parse(last) - days * 86400e3).toISOString().slice(0, 10), at = (d) => { if (!cal.has(d)) cal.set(d, { a: 0, an: 0, y: 0, yn: 0 }); return cal.get(d); };
  for (const b of list) {
    const n = b.time.length; if (n < 200) continue;
    const e200 = ema(b.close, 200), w = aggregate({ time: b.time, open: b.close, high: b.close, low: b.close, close: b.close, volume: b.close.map(() => 0) }, "W");
    const S = mmaShort.map((p) => ema(w.close, p)), L = mmaLong.map((p) => ema(w.close, p));
    let k = -1;
    for (let i = 0; i < n; i++) {
      while (k + 1 < w.time.length && w.time[k + 1] < b.time[i]) k++; // the last finished week, as the nightly run reads it
      if (b.time[i] < from || i < 199) continue;
      const c = at(b.time[i]); c.an++; if (b.close[i] > e200[i]) c.a++;
      const st = k >= 59 ? mmaState(S, L, k) : null; if (st) { c.yn++; if (st.bull) c.y++; }
    }
  }
  const most = Math.max(0, ...[...cal.values()].map((c) => c.an));
  const out = [...cal].sort((x, y) => (x[0] < y[0] ? -1 : 1)).filter(([, c]) => c.an >= most * 0.6 && c.yn).map(([d, c]) => ({ d, above: (100 * c.a) / c.an, yellow: (100 * c.y) / c.yn, mood: moodOf((100 * c.a) / c.an, (100 * c.y) / c.yn), nAbove: c.a, nBelow: c.an - c.a }));
  return out.length ? out : null;
}
