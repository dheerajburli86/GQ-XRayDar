// Ready-made trading rules with a fixed entry and exit, replayed on stored prices (tracker 19.SE-13). Signals are read at a close and filled at the next
// close, one position at a time, costs taken on both sides. A record of what a rule did, not a suggestion to use it. Pure.
import { sma, rsi } from "./indicators.js";
export const STRATEGIES_VERSION = 1;
const hh = (a, n) => a.map((_, i) => (i < n ? null : Math.max(...a.slice(i - n, i)))), ll = (a, n) => a.map((_, i) => (i < n ? null : Math.min(...a.slice(i - n, i))));
export const STRATEGIES = [
  { id: "ma50200", name: "50 And 200-Day Averages", kind: "Trend", enter: "The 50-day average rises above the 200-day average", exit: "The 50-day average falls below the 200-day average", why: "Stays in long rises and out of long falls. Late at both ends.", prep: (b) => ({ a: sma(b.close, 50), z: sma(b.close, 200) }), on: (p, i) => p.a[i] > p.z[i], need: (p, i) => p.z[i] != null },
  { id: "turtle", name: "20-Day Breakout", kind: "Breakout", enter: "The close is above the highest close of the last 20 days", exit: "The close is below the lowest close of the last 10 days", why: "The old Turtle rule. Many small losses, a few large gains.", prep: (b) => ({ h: hh(b.close, 20), l: ll(b.close, 10), c: b.close }), in: (p, i) => p.c[i] > p.h[i], out: (p, i) => p.c[i] < p.l[i], need: (p, i) => p.h[i] != null },
  { id: "high52", name: "New One-Year High", kind: "Breakout", enter: "The close is a new one-year high", exit: "The close falls below the 50-day average", why: "Strong shares often keep their strength for a while; it fails in choppy markets.", prep: (b) => ({ h: hh(b.close, 250), m: sma(b.close, 50), c: b.close }), in: (p, i) => p.c[i] > p.h[i], out: (p, i) => p.c[i] < p.m[i], need: (p, i) => p.h[i] != null },
  { id: "dip", name: "Dip In A Rising Share", kind: "Pullback", enter: "The price is above its 200-day average and RSI is below 35", exit: "RSI is above 60, or the price falls below the 200-day average", why: "Waits for a pause in a long rise. A real fall also starts this way.", prep: (b) => ({ r: rsi(b.close, 14), z: sma(b.close, 200), c: b.close }), in: (p, i) => p.c[i] > p.z[i] && p.r[i] < 35, out: (p, i) => p.r[i] > 60 || p.c[i] < p.z[i], need: (p, i) => p.z[i] != null && p.r[i] != null },
  { id: "rsi2", name: "Two-Day Dip", kind: "Pullback", enter: "The price is above its 200-day average and the 2-day RSI is below 10", exit: "The close is above the 5-day average", why: "Very short trades, so costs matter a lot.", prep: (b) => ({ r: rsi(b.close, 2), z: sma(b.close, 200), m: sma(b.close, 5), c: b.close }), in: (p, i) => p.c[i] > p.z[i] && p.r[i] < 10, out: (p, i) => p.c[i] > p.m[i], need: (p, i) => p.z[i] != null && p.r[i] != null },
  { id: "stage2", name: "Weinstein Stage 2", kind: "Trend", enter: "The price is above a rising 150-day (30-week) average", exit: "The price falls below the 150-day average", why: "Stan Weinstein's idea: own a share only in its rising stage.", prep: (b) => { const m = sma(b.close, 150); return { m, c: b.close }; }, in: (p, i) => p.c[i] > p.m[i] && p.m[i] > p.m[i - 20], out: (p, i) => p.c[i] < p.m[i], need: (p, i) => p.m[i] != null && p.m[i - 20] != null },
  { id: "momentum6", name: "Six-Month Strength", kind: "Momentum", enter: "The price is 20% or more above six months ago", exit: "The price is no longer above six months ago", why: "Buys what has already risen.", prep: (b) => ({ c: b.close }), in: (p, i) => p.c[i] >= p.c[i - 126] * 1.2, out: (p, i) => p.c[i] <= p.c[i - 126], need: (p, i) => i >= 126 && p.c[i - 126] > 0 },
  { id: "bands", name: "Lower Band Bounce", kind: "Mean reversion", enter: "The close is below the lower Bollinger band (20 days, 2)", exit: "The close is back at the 20-day average", why: "Expects a stretched price to come back. Dangerous in a crash.", prep: (b) => { const m = sma(b.close, 20), lo = b.close.map((_, i) => { if (m[i] == null) return null; const w = b.close.slice(i - 19, i + 1); return m[i] - 2 * Math.sqrt(w.reduce((s, x) => s + (x - m[i]) ** 2, 0) / 20); }); return { m, lo, c: b.close }; }, in: (p, i) => p.c[i] < p.lo[i], out: (p, i) => p.c[i] >= p.m[i], need: (p, i) => p.lo[i] != null },
];
/** Trades of one strategy on one instrument's daily bars. cost = fraction per side. The first candle never opens a trade that was already on. */
export function runStrategy(st, bars, { cost = 0.001 } = {}) {
  const c = bars.close, n = c.length, p = st.prep(bars), isIn = st.in || st.on, isOut = st.out || ((q, i) => !st.on(q, i)), trades = []; let pos = null, ready = false, held = 0;
  for (let i = 1; i < n; i++) {
    if (!st.need(p, i)) continue;
    if (!ready) { ready = true; if (isIn(p, i)) { pos = "skip"; } }
    if (pos === "skip") { if (isOut(p, i)) pos = null; continue; }
    if (!pos && i + 1 < n && isIn(p, i) && c[i + 1] > 0) { pos = { i: i + 1, px: c[i + 1] }; i++; continue; }
    if (pos && i + 1 < n && isOut(p, i)) { trades.push({ from: bars.time[pos.i], to: bars.time[i + 1], days: i + 1 - pos.i, ret: (c[i + 1] / pos.px) * ((1 - cost) / (1 + cost)) - 1 }); held += i + 1 - pos.i; pos = null; }
  }
  return { trades, open: pos && pos !== "skip" ? { from: bars.time[pos.i], ret: c[n - 1] / pos.px - 1 } : null, held };
}
const mid = (a) => { const s = [...a].sort((x, y) => x - y), k = s.length; return k ? (k % 2 ? s[(k - 1) / 2] : (s[k / 2 - 1] + s[k / 2]) / 2) : null; };
/** Every strategy over many stocks. */
export function strategyTable(barsById, opts) {
  return STRATEGIES.map((st) => {
    const all = [], open = []; let stocks = 0;
    for (const [id, b] of barsById) { if (!(b?.close?.length > 260)) continue; const r = runStrategy(st, b, opts); stocks++; all.push(...r.trades); if (r.open) open.push({ id, ...r.open }); }
    all.sort((a, b) => (a.from < b.from ? -1 : 1)); const x = all.map((t) => t.ret), win = x.filter((v) => v > 0), loss = x.filter((v) => v <= 0), avg = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null), h = Math.floor(all.length / 2), wr = (l) => (l.length ? l.filter((t) => t.ret > 0).length / l.length : null);
    return { id: st.id, name: st.name, kind: st.kind, stocks, trades: x.length, win: x.length ? win.length / x.length : null, winEarly: wr(all.slice(0, h)), winLate: wr(all.slice(h)), avg: avg(x), middle: mid(x), avgWin: avg(win), avgLoss: avg(loss), worst: x.length ? Math.min(...x) : null, days: mid(all.map((t) => t.days)), open };
  });
}
