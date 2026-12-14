// Intraday bars built from the heatmap's live feeds (owner, 2026-11-29: "integrate our Kite live thingy for India
// stocks and Massive live thingy for US stocks").
//
// The TA server never opens a Kite or Massive connection of its own (a second Kite login would end the heatmap's
// session). It reads the rows india-live (Zerodha Kite) and us-live (Massive) already write: `prices` (last trade per
// instrument, every second) and `india_live_prices` (cumulative day volume, NSE + BSE). Each changed row is one
// observation; this module turns observations into 1-minute OHLCV bars per instrument and session.
//
// Bars are SAMPLED, not tick-exact: a bar's high and low are the highest and lowest prices the feed published
// during that minute (the feeds flush once a second, the server polls every few seconds), so a spike shorter than
// that can be missed. Volume is the change in the exchange's cumulative day volume. Pages say so.
//
// Times: a bar is stamped with the exchange's LOCAL wall-clock time encoded as UTC seconds (09:15 IST -> 09:15),
// so a chart shows exchange time without a timezone setting; `marketTime` converts back to real UTC when needed.

export const MARKETS = {
  IN: { tz: "Asia/Kolkata", open: 9 * 60 + 15, close: 15 * 60 + 30, label: "NSE / BSE", feed: "Zerodha Kite (india-live)" },
  US: { tz: "America/New_York", open: 9 * 60 + 30, close: 16 * 60, label: "NYSE / Nasdaq", feed: "Massive (us-live)" },
};
export const INTRADAY_TFS = [1, 3, 5, 10, 15, 30, 45, 60, 120, 240]; // Chart Lab spec B4: 1, 3, 5, 10, 15, 30, 45, 60, 120, 240 minutes

/** Which live market a security trades on, or null (no live feed for it). */
export function marketOf(sec) {
  if (!sec) return null;
  if (sec.country === "India") return "IN";
  if (sec.country === "United States") return "US";
  return null;
}

const fmts = new Map();
function fmtFor(tz) {
  if (!fmts.has(tz)) {
    fmts.set(tz, new Intl.DateTimeFormat("en-CA", {
      timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", weekday: "short",
    }));
  }
  return fmts.get(tz);
}
/** Wall-clock parts of a UTC millisecond timestamp in a time zone. */
export function localParts(tz, ms) {
  const p = {};
  for (const x of fmtFor(tz).formatToParts(new Date(ms))) p[x.type] = x.value;
  const hour = Number(p.hour) % 24;
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: hour * 60 + Number(p.minute), seconds: Number(p.second), weekday: p.weekday };
}

/** Session slot of an observation: {date, slot} (slot = minutes since the open), or null outside regular hours.
 *  The closing minute itself (15:30 IST, 16:00 ET: the closing print) falls into the last bar. */
export function sessionSlot(market, ms) {
  const m = MARKETS[market];
  if (!m || !Number.isFinite(ms)) return null;
  const lp = localParts(m.tz, ms);
  const len = m.close - m.open;
  if (lp.minutes < m.open || lp.minutes > m.close) return null;
  const slot = Math.min(lp.minutes - m.open, len - 1);
  return { date: lp.date, slot };
}

/** Is the market inside its regular hours at this moment (clock only; holidays are told by the feed going quiet). */
export function isSessionOpen(market, ms = Date.now()) {
  const m = MARKETS[market];
  if (!m) return false;
  const lp = localParts(m.tz, ms);
  if (lp.weekday === "Sat" || lp.weekday === "Sun") return false;
  return lp.minutes >= m.open && lp.minutes < m.close;
}

/** A bar's time for charts: the exchange's wall-clock start of the bar, as UTC seconds. */
export function barTime(market, date, slot) {
  const m = MARKETS[market];
  const [y, mo, d] = date.split("-").map(Number);
  return Math.floor(Date.UTC(y, mo - 1, d, 0, m.open + slot) / 1000);
}

/** One instrument's bars for the current session: slot -> [open, high, low, close, volume]. */
export function newBook() { return { date: null, bars: new Map(), lastCum: null, lastMs: 0 }; }

/**
 * Adds one observation. price must be > 0; cumVol is the exchange's cumulative day volume (optional).
 * Observations older than the last one are ignored (the feed is replayed in time order).
 * Returns true when it landed in a bar.
 */
export function addTick(book, market, { ms, price, cumVol }) {
  if (!(price > 0) || !Number.isFinite(price)) return false;
  if (ms < book.lastMs) return false;
  const s = sessionSlot(market, ms);
  if (!s) return false;
  if (book.date !== s.date) { book.date = s.date; book.bars = new Map(); book.lastCum = null; }
  book.lastMs = ms;
  let b = book.bars.get(s.slot);
  if (!b) { b = [price, price, price, price, 0]; book.bars.set(s.slot, b); }
  else {
    if (price > b[1]) b[1] = price;
    if (price < b[2]) b[2] = price;
    b[3] = price;
  }
  if (cumVol != null && Number.isFinite(cumVol)) {
    // the first reading of the day is only a baseline: the volume before it was not seen minute by minute
    if (book.lastCum != null && cumVol >= book.lastCum) b[4] += cumVol - book.lastCum;
    if (book.lastCum == null || cumVol >= book.lastCum) book.lastCum = cumVol;
  }
  return true;
}

/** Bars of a book as rows [slot, o, h, l, c, v], in slot order. */
export function bookRows(book) {
  return [...book.bars.entries()].sort((a, b) => a[0] - b[0]).map(([slot, b]) => [slot, ...b]);
}

/** Merge rows from storage with rows from memory (memory wins for the same slot). */
export function mergeRows(stored, live) {
  const m = new Map();
  for (const r of stored || []) m.set(r[0], r);
  for (const r of live || []) m.set(r[0], r);
  return [...m.values()].sort((a, b) => a[0] - b[0]);
}

/** 1-minute rows -> n-minute rows (slots grouped from the open: 09:15, 09:20 ... for n = 5). */
export function resample(rows, n) {
  if (!n || n <= 1) return rows.slice();
  const out = [];
  let cur = null;
  for (const [slot, o, h, l, c, v] of rows) {
    const k = Math.floor(slot / n) * n;
    if (!cur || cur[0] !== k) { cur = [k, o, h, l, c, v]; out.push(cur); }
    else { if (h > cur[2]) cur[2] = h; if (l < cur[3]) cur[3] = l; cur[4] = c; cur[5] += v; }
  }
  return out;
}

/** Chart bars across sessions: sessions = [{date, rows}] oldest first -> [{time, open, high, low, close, volume}]. */
export function chartBars(market, sessions, n = 1) {
  const out = [];
  for (const s of sessions) {
    for (const [slot, o, h, l, c, v] of resample(s.rows, n)) out.push({ time: barTime(market, s.date, slot), open: o, high: h, low: l, close: c, volume: v });
  }
  return out;
}

/** Group completed 1-minute rows into storage chunks of `size` minutes: chunk index -> rows. */
export function chunkRows(rows, size = 5) {
  const out = new Map();
  for (const r of rows) {
    const k = Math.floor(r[0] / size);
    if (!out.has(k)) out.set(k, []);
    out.get(k).push(r);
  }
  return out;
}

/** Live quote from a feed row: last price, day change and the previous close it implies. */
export function quoteFrom({ price, changeFrac, ms, volume, currency, priceUsd }) {
  const prev = price > 0 && changeFrac != null && Number.isFinite(changeFrac) && changeFrac > -1 ? price / (1 + changeFrac) : null;
  return {
    price, prevClose: prev, change: prev != null ? price - prev : null, changePct: changeFrac != null && Number.isFinite(changeFrac) ? changeFrac * 100 : null,
    volume: volume ?? null, asOf: ms, currency: currency || null, priceUsd: priceUsd ?? null,
  };
}

/** A market's state from the clock and the freshness of its feed. */
export function marketState(market, lastMs, now = Date.now()) {
  const open = isSessionOpen(market, now);
  const fresh = lastMs > 0 && now - lastMs < 3 * 60_000;
  return { market, open, live: open && fresh, lastUpdate: lastMs || null, label: MARKETS[market].label, feed: MARKETS[market].feed };
}
