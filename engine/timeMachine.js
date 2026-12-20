// Market Time Machine (owner's list, 20 Dec 2026): pick a past date and see the market as it stood THEN, using only data
// dated on or before that day. Pure functions; every input is cut at the chosen date FIRST, so nothing later can leak in
// (tests/timeMachine.test.mjs changes every later value and checks the answer does not move).
//
// What is held point in time: house index levels (country / sector / industry), market breadth, stock prices. What is NOT:
// market-wide valuations and fundamentals as first published (restated numbers have no "as first reported" copy). The page
// says so; India's P/E for a single stock is an ESTIMATE (engine/fundCharts.js peSeries) and is labelled that way.
import { changeOverDated } from "./lookback.js";

export const TIME_MACHINE_VERSION = 1;
const num = (v) => typeof v === "number" && Number.isFinite(v);

/** Index of the last entry dated on or before `date` (-1 if none). `dates` ascending ISO strings. */
export function indexAtOrBefore(dates, date) {
  let lo = 0, hi = dates.length - 1, r = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (dates[m] <= date) { r = m; lo = m + 1; } else hi = m - 1; }
  return r;
}

/** Cut every array of a series that is aligned with `dates` to the entries on or before `date`. */
export function cutAt(series, date) {
  if (!series?.dates) return null;
  const k = indexAtOrBefore(series.dates, date);
  if (k < 0) return null;
  const out = {};
  for (const [key, v] of Object.entries(series)) out[key] = Array.isArray(v) && v.length === series.dates.length ? v.slice(0, k + 1) : v;
  return out;
}

/** Calendar look-backs of a level series as of `date` (index series carry every calendar day). */
export function levelReadings(series, date) {
  const s = cutAt(series, date);
  if (!s || !s.level?.length) return null;
  const n = s.level.length - 1, lv = s.level;
  const w = (bars) => changeOverDated(s.dates, lv, bars);
  const yStart = s.dates.findIndex((d) => d >= `${s.dates[n].slice(0, 4)}-01-01`);
  const hi52 = Math.max(...lv.slice(Math.max(0, n - 364), n + 1).filter(num)), lo52 = Math.min(...lv.slice(Math.max(0, n - 364), n + 1).filter(num));
  return {
    asOf: s.dates[n], level: lv[n], stale: s.dates[n] < date ? s.dates[n] : null,
    ret1D: w(1), ret1W: w(5), ret1M: w(21), ret3M: w(63), ret6M: w(126), ret1Y: w(252),
    retYtd: yStart > 0 && lv[yStart - 1] ? (lv[n] / lv[yStart - 1] - 1) * 100 : null,
    fromHigh52: hi52 > 0 ? (lv[n] / hi52 - 1) * 100 : null, fromLow52: lo52 > 0 ? (lv[n] / lo52 - 1) * 100 : null,
  };
}

/** Breadth as of `date`: the stored percentages and counts on the last session on or before it. */
export function breadthReadings(b, date) {
  const s = cutAt(b, date);
  if (!s) return null;
  const n = s.dates.length - 1, pick = (a) => (Array.isArray(a) && num(a[n]) ? a[n] : null);
  const trend = (a, k = 20) => (Array.isArray(a) && num(a[n]) && num(a[n - k]) ? a[n] - a[n - k] : null);
  return {
    asOf: s.dates[n], pct20: pick(s.pct20), pct50: pick(s.pct50), pct200: pick(s.pct200), newHigh: pick(s.newHigh), newLow: pick(s.newLow),
    pctBullMma: pick(s.pctBullMma), adLine: pick(s.adLine), pct50Change20: trend(s.pct50), pct200Change20: trend(s.pct200),
  };
}

/** Rank groups (sectors / industry groups) by their return over `bars`, as of `date`; only groups with data on that date. */
export function leadersAt(groups, date, bars = 63, top = 5) {
  const rows = [];
  for (const g of groups || []) {
    const s = cutAt(g.series || g, date);
    if (!s || !s.level?.length) continue;
    const lagDays = (Date.parse(date) - Date.parse(s.dates[s.dates.length - 1])) / 864e5;
    if (lagDays > 10) continue;                                    // a series that had stopped by then is not a leader that day
    const r = changeOverDated(s.dates, s.level, bars);
    if (num(r)) rows.push({ name: g.name || g.key, ret: r, ret1M: changeOverDated(s.dates, s.level, 21) });
  }
  rows.sort((a, b) => b.ret - a.ret);
  return { bars, n: rows.length, leaders: rows.slice(0, top), laggards: rows.slice(-top).reverse() };
}

/** One stock as of `date`, from its own bars cut at the date. */
export function stockAt(bars, date) {
  if (!bars?.time?.length) return null;
  const k = indexAtOrBefore(bars.time, date);
  if (k < 0) return null;
  const c = bars.close, back = (n) => (k - n >= 0 && c[k - n] > 0 ? (c[k] / c[k - n] - 1) * 100 : null);
  const win = c.slice(Math.max(0, k - 251), k + 1);
  const hi = Math.max(...win), lo = Math.min(...win);
  return {
    asOf: bars.time[k], close: c[k], ret1W: back(5), ret1M: back(21), ret3M: back(63), ret12M: back(252),
    fromHigh52: hi > 0 && win.length >= 120 ? (c[k] / hi - 1) * 100 : null, fromLow52: lo > 0 && win.length >= 120 ? (c[k] / lo - 1) * 100 : null,
    volume: bars.volume ? bars.volume[k] : null, sessions: k + 1,
  };
}

/** P/E as of `date` from a precomputed P/E series ({time, pe, estimated}); never reads a later point. */
export function peAt(pe, date) {
  if (!pe?.time?.length) return null;
  const k = indexAtOrBefore(pe.time, date);
  return k < 0 ? null : { asOf: pe.time[k], pe: pe.pe[k], estimated: !!pe.estimated };
}

/** The whole dashboard for one date. `inputs` = {index, ew, breadth, sectors, industries} (full series; everything is cut here). */
export function marketAt(inputs, date) {
  return {
    version: TIME_MACHINE_VERSION, date,
    index: levelReadings(inputs.index, date), ew: levelReadings(inputs.ew, date),
    breadth: breadthReadings(inputs.breadth, date),
    sectors: leadersAt(inputs.sectors, date, 63), sectors1M: leadersAt(inputs.sectors, date, 21),
    industries: inputs.industries?.length ? leadersAt(inputs.industries, date, 63) : null,
  };
}

/** What happened after the date, for the "reveal" step only: kept apart so the replay itself can never see it. */
export function afterwards(series, date, days = [7, 30, 91, 365]) {
  if (!series?.dates) return null;
  const k = indexAtOrBefore(series.dates, date);
  if (k < 0 || !(series.level[k] > 0)) return null;
  const out = {};
  for (const d of days) {
    const t = new Date(Date.parse(date) + d * 864e5).toISOString().slice(0, 10);
    const j = indexAtOrBefore(series.dates, t);
    out[d] = j > k && series.dates[series.dates.length - 1] >= t ? (series.level[j] / series.level[k] - 1) * 100 : null;
  }
  return out;
}
