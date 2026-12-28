// Which price a holding is valued at (audit 16 Dec 2026). A live tick is used only while that market is trading. Once it has closed the price is the
// stored OFFICIAL close, and the previous close is the stored bar before it, never a live feed's last-trade change. Pure.
/** bars: the last stored closes, oldest first [{date, close}]; live: {price, prevClose, currency} or null; liveDate: the tick's date in its own market */
export function pickQuote({ bars, currency, live = null, liveDate = null, marketLive = false, today }) {
  const n = bars?.length || 0, bar = n ? bars[n - 1] : null, before = n > 1 ? bars[n - 2].close : null;
  if (live?.price != null && (marketLive || !bar || (liveDate && liveDate > bar.date))) {
    const prev = bar && liveDate ? (bar.date < liveDate ? bar.close : before) : live.prevClose;
    return { price: live.price, prevClose: prev, currency: currency || live.currency, date: liveDate || today, live: marketLive, provisional: !marketLive, note: marketLive ? "live" : "last trade, close not stored yet" };
  }
  return bar ? { price: bar.close, prevClose: before, currency, date: bar.date, live: false, note: "official close" } : null;
}
