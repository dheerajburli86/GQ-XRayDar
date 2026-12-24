// Bonus issues, splits and consolidations a portfolio has not booked: the exchange's ex-date falls while the stock was held and no split entry sits near it. Pure.
import { runLedger } from "./portfolio.js";
/** actions: Map(ref -> [{d, ratio, note, text}]). -> [{ref, date, ratio, note, before, after}]. */
export function missingSplits(txs, actions, today) {
  const out = [];
  for (const [ref, list] of actions) {
    const mine = (txs || []).filter((t) => t.ref === ref);
    for (const a of [...list].sort((x, y) => (x.d < y.d ? -1 : 1))) {
      if (!(a.ratio > 0) || a.ratio === 1 || a.d > today) continue;
      if (mine.some((t) => t.type === "split" && Math.abs(Date.parse(t.date) - Date.parse(a.d)) <= 15 * 864e5)) continue;
      const held = runLedger(mine.filter((t) => t.date < a.d && ["buy", "sell", "split"].includes(t.type))).positions.get(ref)?.qty || 0;
      if (held > 0) out.push({ ref, date: a.d, ratio: a.ratio, note: a.note || a.text, before: held, after: held * a.ratio });
    }
  }
  return out;
}
