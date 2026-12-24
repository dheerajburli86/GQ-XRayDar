// Options backtester on the stored end-of-day option chains (NSE): real closing prices of real contracts, never model prices. One position at a
// time: it opens at the close of an entry session and is marked every session until a rule closes it. Pure.
import { decodeDay } from "./codec.js";
import { legCost } from "./futures.js";
export const OPTION_BACKTEST_VERSION = 1;
/** off = distance from the at-the-money strike in % of spot, on the out-of-the-money side for cp (+1 call, -1 put). */
export const STRATEGIES = {
  shortStraddle: { label: "Sell a straddle (call and put, same strike)", legs: [[1, -1, 0], [-1, -1, 0]] }, longStraddle: { label: "Buy a straddle", legs: [[1, 1, 0], [-1, 1, 0]] },
  shortStrangle: { label: "Sell a strangle (call and put, further out)", legs: [[1, -1, 1], [-1, -1, 1]] }, longStrangle: { label: "Buy a strangle", legs: [[1, 1, 1], [-1, 1, 1]] },
  ironCondor: { label: "Iron condor (sold strangle with wings bought)", legs: [[1, -1, 1], [-1, -1, 1], [1, 1, 2], [-1, 1, 2]] },
  bullPut: { label: "Bull put spread", legs: [[-1, -1, 1], [-1, 1, 2]] }, bearCall: { label: "Bear call spread", legs: [[1, -1, 1], [1, 1, 2]] },
  longCall: { label: "Buy a call", legs: [[1, 1, 0]] }, longPut: { label: "Buy a put", legs: [[-1, 1, 0]] }, shortPut: { label: "Sell a put", legs: [[-1, -1, 1]] }, shortCall: { label: "Sell a call", legs: [[1, -1, 1]] },
};
const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
/** A price that could be had: the contract traded that day and closed above nothing. */
const traded = (o) => (o && o.vol > 0 && o.close > 0 ? o.close : null);
const mark = (o) => (o ? (o.vol > 0 && o.close > 0 ? o.close : o.settle > 0 ? o.settle : o.close > 0 ? o.close : null) : null);
export function runOptionBacktest(rows, { strategy = "shortStrangle", offset = 2, minDte = 5, maxDte = 35, target = 50, stop = 100, exitDte = 0, slippage = 0.5, costs = true } = {}) {
  const def = STRATEGIES[strategy]; if (!def) throw new Error("unknown strategy");
  const dayList = rows.map(decodeDay).filter((d) => d.spot > 0 && d.options.length).sort((a, b) => (a.date < b.date ? -1 : 1)), trades = [], curve = [];
  let pos = null, banked = 0, skipped = 0;
  const slip = (px, side) => px * (1 + (side * slippage) / 100);
  for (let i = 0; i < dayList.length; i++) {
    const d = dayList[i], idx = new Map(d.options.map((o) => [`${o.expiry}|${o.strike}|${o.cp}`, o]));
    if (pos) {
      const expired = d.date >= pos.expiry; let value = 0, ok = true;
      for (const l of pos.legs) { const px = expired ? Math.max(0, l.cp * (d.spot - l.strike)) : mark(idx.get(`${pos.expiry}|${l.strike}|${l.cp}`)); if (px == null) { ok = false; break; } l.now = px; value += l.side * px; }
      if (ok) {
        const open = value - pos.entry, base = Math.abs(pos.entry) || 1, why = expired ? "Expiry" : target > 0 && open >= (base * target) / 100 ? "Profit target" : stop > 0 && open <= (-base * stop) / 100 ? "Stop" : exitDte > 0 && days(d.date, pos.expiry) <= exitDte ? "Days left" : i === dayList.length - 1 ? "Still open" : null;
        if (why) {
          let pnl = 0, cost = pos.cost;
          for (const l of pos.legs) { const out = expired ? l.now : slip(l.now, -l.side); pnl += l.side * (out - l.px); if (costs && !expired) cost += legCost("OPT", -l.side, out * pos.lot).total; }
          const net = pnl * pos.lot - cost; banked += net;
          trades.push({ in: pos.date, out: d.date, expiry: pos.expiry, spotIn: pos.spot, spotOut: d.spot, legs: pos.legs.map((l) => ({ cp: l.cp, side: l.side, strike: l.strike, px: l.px, out: l.now })), credit: -pos.entry, gross: pnl * pos.lot, cost, net, why }); pos = null;
          curve.push({ d: d.date, v: banked }); continue;
        }
        curve.push({ d: d.date, v: banked + open * pos.lot - pos.cost }); continue;
      }
      curve.push({ d: d.date, v: curve.at(-1)?.v ?? banked }); continue;
    }
    const exp = [...new Set(d.options.map((o) => o.expiry))].filter((e) => { const n = days(d.date, e); return n >= minDte && n <= maxDte; }).sort()[0];
    if (exp && i < dayList.length - 1) {
      const strikes = [...new Set(d.options.filter((o) => o.expiry === exp).map((o) => o.strike))].sort((a, b) => a - b), near = (x) => strikes.reduce((m, k) => (Math.abs(k - x) < Math.abs(m - x) ? k : m), strikes[0]);
      const legs = def.legs.map(([cp, side, mult]) => { const strike = near(d.spot * (1 + (cp * mult * offset) / 100)), px = traded(idx.get(`${exp}|${strike}|${cp}`)); return { cp, side, strike, px: px == null ? null : slip(px, side) }; });
      const same = new Set(legs.map((l) => `${l.cp}|${l.strike}`)).size < legs.length;
      if (legs.every((l) => l.px != null) && !same) pos = { date: d.date, expiry: exp, spot: d.spot, lot: d.lot || 1, legs, entry: legs.reduce((s, l) => s + l.side * l.px, 0), cost: costs ? legs.reduce((s, l) => s + legCost("OPT", l.side, l.px * (d.lot || 1)).total, 0) : 0 };
      else skipped++;
    }
    curve.push({ d: d.date, v: banked - (pos?.cost || 0) });
  }
  const closed = trades.filter((t) => t.why !== "Still open"), wins = closed.filter((t) => t.net > 0), sum = (a) => a.reduce((s, t) => s + t.net, 0);
  let peak = 0, dd = 0; for (const c of curve) { peak = Math.max(peak, c.v); dd = Math.min(dd, c.v - peak); }
  return { from: dayList[0]?.date || null, to: dayList.at(-1)?.date || null, sessions: dayList.length, skipped, trades, curve, stats: { n: closed.length, winRate: closed.length ? wins.length / closed.length : null, total: sum(trades), avg: closed.length ? sum(closed) / closed.length : null, best: closed.length ? Math.max(...closed.map((t) => t.net)) : null, worst: closed.length ? Math.min(...closed.map((t) => t.net)) : null, maxDrawdown: dd, costs: trades.reduce((s, t) => s + t.cost, 0) } };
}
