// Opening range (ORB) and market sessions (Alok Sir's item 39).
//
// Opening range = the high and low of the first N minutes after the open. Traders watch whether price later closes
// outside it: a close above the high is an "up breakout", below the low a "down breakout". Everything here is a
// FACT read off the bars (what the range was, when it was first left, how far price went), never a forecast.
//
// Bars come from the intraday feed (engine/intraday.js): chart bars {time, open, high, low, close, volume} stamped with
// the exchange's own wall-clock time encoded as UTC seconds, so the date and the minute since the open are read from
// `time` directly. Bars are sampled from a once-a-second feed (see intraday.js), so a range high / low can miss a
// spike shorter than that; pages say so.
import { MARKETS, localParts } from "./intraday.js";

export const OR_MINUTES = [5, 10, 15, 30, 45, 60];

const iso = (t) => new Date(t * 1000).toISOString();

/** Chart bars -> sessions [{date, rows: [slot, o, h, l, c, v]}], oldest first; slot = minutes since the market's open. */
export function sessionsFromBars(market, bars) {
  const m = MARKETS[market];
  if (!m) return [];
  const by = new Map();
  for (const b of bars || []) {
    if (!b || !Number.isFinite(b.time)) continue;
    const s = iso(b.time);
    const date = s.slice(0, 10);
    const minutes = Number(s.slice(11, 13)) * 60 + Number(s.slice(14, 16));
    const slot = minutes - m.open;
    if (slot < 0 || slot >= m.close - m.open) continue;
    if (![b.open, b.high, b.low, b.close].every(Number.isFinite)) continue;
    if (!by.has(date)) by.set(date, []);
    by.get(date).push([slot, b.open, b.high, b.low, b.close, b.volume || 0]);
  }
  return [...by.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([date, rows]) => ({ date, rows: rows.sort((a, b) => a[0] - b[0]) }));
}

/**
 * The opening range of one session: bars whose slot is below `n` (minutes). `complete` is true once a bar at or after
 * minute n exists (the range is closed), so a range still forming is never reported as final.
 * Returns null when no bar falls inside the window.
 */
export function openingRange(rows, n) {
  const inside = rows.filter((r) => r[0] < n);
  if (!inside.length) return null;
  let high = -Infinity, low = Infinity;
  for (const r of inside) { if (r[2] > high) high = r[2]; if (r[3] < low) low = r[3]; }
  const range = high - low;
  const complete = rows.some((r) => r[0] >= n);
  // the bars may be n-minute bars: a window cut that falls inside a bar still includes that whole bar, so say how far the window really reaches
  const reach = Math.max(...inside.map((r) => r[0]));
  return { n, open: inside[0][1], high, low, mid: (high + low) / 2, range, rangePct: low > 0 ? range / low : null, complete, firstSlot: inside[0][0], lastSlot: reach, bars: inside.length };
}

/**
 * What price did after the range closed. A breakout = the first bar AFTER the range whose CLOSE is beyond the high
 * (up) or the low (down); an intrabar poke through with a close back inside is not counted.
 * Extensions are measured in multiples of the range from the broken edge.
 */
export function orbSession(rows, n, { targets = [1, 2] } = {}) {
  const or = openingRange(rows, n);
  if (!or) return null;
  const after = rows.filter((r) => r[0] >= n);
  const last = rows[rows.length - 1];
  const out = {
    ...or, date: null, dayOpen: rows[0][1], dayHigh: Math.max(...rows.map((r) => r[2])), dayLow: Math.min(...rows.map((r) => r[3])), last: last[4], lastSlot: last[0],
    status: "inside", breakout: null, breakoutSlot: null, breakoutPrice: null, brokeBoth: false, failed: false, retest: false,
    maxExt: 0, targetsHit: {}, closeVsRange: null,
  };
  if (!or.complete || !after.length) { out.status = "forming"; return out; }
  let dir = null, at = null;
  let upAt = null, dnAt = null;
  for (const r of after) {
    if (upAt == null && r[4] > or.high) upAt = r;
    if (dnAt == null && r[4] < or.low) dnAt = r;
    if (upAt && dnAt) break;
  }
  if (upAt && dnAt) { dir = upAt[0] <= dnAt[0] ? "up" : "down"; at = dir === "up" ? upAt : dnAt; out.brokeBoth = true; }
  else if (upAt) { dir = "up"; at = upAt; }
  else if (dnAt) { dir = "down"; at = dnAt; }
  out.breakout = dir;
  if (dir) {
    out.breakoutSlot = at[0];
    out.breakoutPrice = at[4];
    const edge = dir === "up" ? or.high : or.low;
    const later = after.filter((r) => r[0] >= at[0]);
    // furthest favourable move after the break, in multiples of the range (0 when the range is flat)
    const best = dir === "up" ? Math.max(...later.map((r) => r[2])) - edge : edge - Math.min(...later.map((r) => r[3]));
    out.maxExt = or.range > 0 ? Math.max(0, best) / or.range : 0;
    for (const t of targets) out.targetsHit[t] = or.range > 0 && best >= t * or.range;
    // a retest = after the break, price came back to the broken edge (or through it) before the day ended
    out.retest = later.slice(1).some((r) => (dir === "up" ? r[3] <= edge : r[2] >= edge));
    // failed = the day closed back inside the range or on the other side
    out.failed = dir === "up" ? last[4] <= or.high : last[4] >= or.low;
  }
  out.status = last[4] > or.high ? "above" : last[4] < or.low ? "below" : "inside";
  out.closeVsRange = or.range > 0 ? (last[4] - or.mid) / or.range : null;
  return out;
}

/** Price levels to draw: range edges, midpoint and extensions of `mult` times the range above the high and below the low. */
export function orbLevels(or, mult = [1, 2]) {
  if (!or || !(or.range > 0)) return [];
  const out = [{ key: "orh", price: or.high, label: "OR high" }, { key: "orl", price: or.low, label: "OR low" }, { key: "orm", price: or.mid, label: "OR mid" }];
  for (const m of mult) { out.push({ key: `up${m}`, price: or.high + m * or.range, label: `+${m}× range` }); out.push({ key: `dn${m}`, price: or.low - m * or.range, label: `−${m}× range` }); }
  return out;
}

/** Statistics over the sessions that have a finished range. Counts only; small samples are labelled by the page. */
export function orbStats(results) {
  const done = results.filter((r) => r && r.status !== "forming");
  const up = done.filter((r) => r.breakout === "up"), down = done.filter((r) => r.breakout === "down");
  const broke = done.filter((r) => r.breakout);
  const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
  return {
    sessions: done.length, up: up.length, down: down.length, none: done.length - broke.length, brokeBoth: done.filter((r) => r.brokeBoth).length,
    failed: broke.filter((r) => r.failed).length, held: broke.filter((r) => !r.failed).length, retest: broke.filter((r) => r.retest).length,
    avgRangePct: avg(done.map((r) => r.rangePct).filter((x) => x != null)), avgMaxExt: avg(broke.map((r) => r.maxExt)),
    hit1: broke.filter((r) => r.targetsHit[1]).length, hit2: broke.filter((r) => r.targetsHit[2]).length,
  };
}

// ---------------------------------------------------------------------------------------------- market sessions
// Regular trading hours of the main exchanges, in each exchange's own time zone. Holidays and special / half-day
// sessions are NOT applied (no calendar is held for most of them): a market can show "open" on a holiday. Pre-open /
// after-hours trading is shown only where the exchange has a fixed published auction (India's 09:00-09:15 pre-open).
// Hours as published by the exchanges at the time of writing; exchanges change them, so the page says "regular hours".
export const EXCHANGES = [
  { key: "NSE", name: "NSE / BSE (India)", tz: "Asia/Kolkata", days: [1, 2, 3, 4, 5], sessions: [[9 * 60 + 15, 15 * 60 + 30]], pre: [9 * 60, 9 * 60 + 15], live: "IN" },
  { key: "TSE", name: "Tokyo (TSE)", tz: "Asia/Tokyo", days: [1, 2, 3, 4, 5], sessions: [[9 * 60, 11 * 60 + 30], [12 * 60 + 30, 15 * 60 + 30]] },
  { key: "SSE", name: "Shanghai (SSE)", tz: "Asia/Shanghai", days: [1, 2, 3, 4, 5], sessions: [[9 * 60 + 30, 11 * 60 + 30], [13 * 60, 15 * 60]] },
  { key: "HKEX", name: "Hong Kong (HKEX)", tz: "Asia/Hong_Kong", days: [1, 2, 3, 4, 5], sessions: [[9 * 60 + 30, 12 * 60], [13 * 60, 16 * 60]] },
  { key: "SGX", name: "Singapore (SGX)", tz: "Asia/Singapore", days: [1, 2, 3, 4, 5], sessions: [[9 * 60, 17 * 60]] },
  { key: "ASX", name: "Sydney (ASX)", tz: "Australia/Sydney", days: [1, 2, 3, 4, 5], sessions: [[10 * 60, 16 * 60]] },
  { key: "TADAWUL", name: "Saudi (Tadawul)", tz: "Asia/Riyadh", days: [0, 1, 2, 3, 4], sessions: [[10 * 60, 15 * 60]] },
  { key: "DFM", name: "Dubai (DFM)", tz: "Asia/Dubai", days: [1, 2, 3, 4, 5], sessions: [[10 * 60, 14 * 60]] },
  { key: "LSE", name: "London (LSE)", tz: "Europe/London", days: [1, 2, 3, 4, 5], sessions: [[8 * 60, 16 * 60 + 30]] },
  { key: "XETRA", name: "Frankfurt (Xetra)", tz: "Europe/Berlin", days: [1, 2, 3, 4, 5], sessions: [[9 * 60, 17 * 60 + 30]] },
  { key: "EURONEXT", name: "Paris (Euronext)", tz: "Europe/Paris", days: [1, 2, 3, 4, 5], sessions: [[9 * 60, 17 * 60 + 30]] },
  { key: "TSX", name: "Toronto (TSX)", tz: "America/Toronto", days: [1, 2, 3, 4, 5], sessions: [[9 * 60 + 30, 16 * 60]] },
  { key: "NYSE", name: "New York (NYSE / Nasdaq)", tz: "America/New_York", days: [1, 2, 3, 4, 5], sessions: [[9 * 60 + 30, 16 * 60]], live: "US" },
  { key: "B3", name: "São Paulo (B3)", tz: "America/Sao_Paulo", days: [1, 2, 3, 4, 5], sessions: [[10 * 60, 17 * 60 + 55]] },
];
const WD = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const hhmm = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/**
 * State of one exchange at a moment (ms): {state: open | pre | break | closed, label, minutesToChange, local}.
 * `minutesToChange` = minutes until the next open (when not open) or until the next close / break (when open).
 */
export function exchangeState(ex, ms = Date.now()) {
  const lp = localParts(ex.tz, ms);
  const wd = WD[lp.weekday];
  const local = `${lp.date} ${hhmm(lp.minutes)}`;
  const tradingDay = ex.days.includes(wd);
  if (tradingDay) {
    for (let i = 0; i < ex.sessions.length; i++) {
      const [a, b] = ex.sessions[i];
      if (lp.minutes >= a && lp.minutes < b) return { state: "open", label: "Open", minutesToChange: b - lp.minutes - (lp.seconds ? 1 : 0), next: i === ex.sessions.length - 1 ? "closes" : "lunch break", local, until: hhmm(b) };
    }
    if (ex.pre && lp.minutes >= ex.pre[0] && lp.minutes < ex.pre[1]) return { state: "pre", label: "Pre-open", minutesToChange: ex.pre[1] - lp.minutes, next: "opens", local, until: hhmm(ex.pre[1]) };
    const upcoming = ex.sessions.find(([a]) => a > lp.minutes);
    const started = ex.sessions[0][0] <= lp.minutes;
    if (upcoming) return { state: started ? "break" : "closed", label: started ? "Lunch break" : "Closed", minutesToChange: upcoming[0] - lp.minutes, next: "opens", local, until: hhmm(upcoming[0]) };
  }
  // after the last session or on a non-trading day: minutes to the next trading day's first open
  let add = 0;
  for (let k = 1; k <= 7; k++) {
    const dow = (wd + k) % 7;
    if (ex.days.includes(dow)) { add = k; break; }
  }
  const first = ex.sessions[0][0];
  const mins = add * 1440 - lp.minutes + first;
  return { state: "closed", label: "Closed", minutesToChange: mins, next: "opens", local, until: hhmm(first) };
}

/** All exchanges at a moment, open ones first (then by soonest change). */
export function marketSessions(ms = Date.now()) {
  return EXCHANGES.map((ex) => ({ ...ex, ...exchangeState(ex, ms) }))
    .sort((a, b) => (a.state === "open" ? 0 : 1) - (b.state === "open" ? 0 : 1) || a.minutesToChange - b.minutesToChange);
}

/** "2h 05m" / "45m" for a number of minutes. */
export function fmtMinutes(m) {
  if (!Number.isFinite(m) || m < 0) return "";
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
  return d ? `${d}d ${h}h` : h ? `${h}h ${String(mm).padStart(2, "0")}m` : `${mm}m`;
}

/** The orb version, bumped when the maths above changes. */
export const ORB_VERSION = 1;
