// Which price a holding is valued at (audit 16 Dec 2026). A live tick is used only while that market is trading. Once it has closed the price is the
// stored OFFICIAL close, and the previous close is the stored bar before it, never a live feed's last-trade change. Pure.
/** bars: the last stored closes, oldest first [{date, close}]; live: {price, prevClose, currency} or null; liveDate: the tick's date in its own market */
export function pickQuote({ bars, currency, live = null, liveDate = null, marketLive = false, today }) {
  const late = !!live?.delayed; // a free source that runs up to 20 minutes behind: used the same way, never called live
  const n = bars?.length || 0, bar = n ? bars[n - 1] : null, before = n > 1 ? bars[n - 2].close : null;
  if (live?.price != null && (marketLive || !bar || (liveDate && liveDate > bar.date))) {
    const prev = bar && liveDate ? (bar.date < liveDate ? bar.close : before) : live.prevClose;
    return { price: live.price, prevClose: prev, currency: currency || live.currency, date: liveDate || today, live: marketLive && !late, ...(late && marketLive ? { delayed: true } : {}), provisional: !marketLive, note: marketLive ? (late ? `${live.source}, delayed` : "live") : "last trade, close not stored yet" };
  }
  return bar ? { price: bar.close, prevClose: before, currency, date: bar.date, live: false, note: "official close" } : null;
}
/** What pickQuote needs to know about one quote: a delayed one carries its own exchange's clock and state, a live one takes its market's. dateIn(ms, tz) = YYYY-MM-DD */
export function quoteMoment(q, market, markets, tzOf, dateIn) {
  if (!q?.asOf) return { live: q || null, liveDate: null, marketLive: false };
  return q.delayed ? { live: q, liveDate: dateIn(q.asOf, q.tz), marketLive: !!q.open } : { live: q, liveDate: market ? dateIn(q.asOf, tzOf(market)) : null, marketLive: !!(market && markets?.[market]?.live) };
}
