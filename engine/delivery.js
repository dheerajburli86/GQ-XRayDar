// Delivery view (owner's list, 20 Dec 2026; StockEdge / Trendlyne style): delivered against traded quantity on NSE and BSE
// from the exchanges' own end-of-day files (heatmap table india_delivery_daily, read-only). Delivery % = shares that were
// taken and kept (not squared off the same day) as a share of shares traded. A reading, not a signal.
const num = (v) => v != null && v !== "" && Number.isFinite(+v);
const pct = (d, t) => (num(d) && num(t) && +t > 0 ? (100 * +d) / +t : null);

/** rows: newest first as served ({date, traded_qty, delivery_qty, delivery_pct, bse_traded_qty, bse_delivery_qty}). Returns oldest -> newest. */
export function deliverySeries(rows) {
  return [...(rows || [])].sort((a, b) => (a.date < b.date ? -1 : 1)).map((r) => {
    const nse = num(r.delivery_pct) ? +r.delivery_pct : pct(r.delivery_qty, r.traded_qty);
    const bse = pct(r.bse_delivery_qty, r.bse_traded_qty);
    const tq = (num(r.traded_qty) ? +r.traded_qty : 0) + (num(r.bse_traded_qty) ? +r.bse_traded_qty : 0);
    const dq = (num(r.delivery_qty) ? +r.delivery_qty : 0) + (num(r.bse_delivery_qty) ? +r.bse_delivery_qty : 0);
    return { date: r.date, nseTraded: num(r.traded_qty) ? +r.traded_qty : null, nseDelivered: num(r.delivery_qty) ? +r.delivery_qty : null, nsePct: nse,
      bseTraded: num(r.bse_traded_qty) ? +r.bse_traded_qty : null, bseDelivered: num(r.bse_delivery_qty) ? +r.bse_delivery_qty : null, bsePct: bse,
      traded: tq || null, delivered: tq ? dq : null, totalPct: tq ? (100 * dq) / tq : null };
  });
}

const avg = (a) => { const v = a.filter((x) => x != null); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };

/** Latest session against the average of the sessions held; flags a day with unusually high delivery on above-average volume. */
export function deliverySummary(rows) {
  const s = deliverySeries(rows);
  if (!s.length) return null;
  const last = s[s.length - 1], prior = s.slice(0, -1);
  const avgPct = avg(prior.map((x) => x.totalPct)), avgTraded = avg(prior.map((x) => x.traded));
  const high = last.totalPct != null && avgPct != null && last.totalPct >= avgPct + 10 && last.traded != null && avgTraded != null && last.traded > avgTraded;
  const low = last.totalPct != null && avgPct != null && last.totalPct <= avgPct - 10;
  return {
    sessions: s.length, last, avgPct, avgTraded, series: s,
    note: high ? "Delivery is well above its recent average on higher-than-usual volume: more of the shares traded were kept, not squared off the same day."
      : low ? "Delivery is well below its recent average: more of the trading was same-day."
      : "Delivery is close to its recent average.",
    tone: high ? "high" : low ? "low" : "normal",
  };
}
