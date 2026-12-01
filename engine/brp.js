// Basket Relative Performance (BRP): many securities rebased to 0% on one start date, so their
// paths from that date can be read on one chart (Shankar Sir, 2026-11-29).
//
// Rules (pinned in tests/brp.test.mjs):
//  - Each line's base is its last close ON or BEFORE the start date. A line with no bar on or
//    before the start starts at its first bar after it, at 0, and is flagged `startsLater`.
//  - The chart begins on the anchor: the latest date on or before the start on which any line has
//    a bar (so a weekend or holiday start still begins at 0 for everyone).
//  - A day a market was closed carries the previous close (no move). After a line's LAST bar it is
//    empty, never drawn flat to the end (a delisted stock is not a stock that stopped moving).
//  - Values are fractions: 0.12 = +12% since the start.
//    pct  = close / base - 1
//    rel  = (1 + r) / (1 + r_bench) - 1   (the line divided by the benchmark, rebased to 0)
//    diff = r - r_bench                    (percentage points ahead of / behind the benchmark)
//  - Basket = equal money in every line that has a base on or before the start, then held. A line
//    that ends early is held at its last value (the money stays where it was). Lines that start
//    later cannot have been bought on the start date and are left out of the basket.
import { periodKey, toUTC } from "./calendar.js";

const DAY = 86400000;
const finite = (v) => v != null && Number.isFinite(+v);

function clean(line) {
  const pts = [];
  const n = Math.min(line.time?.length || 0, line.close?.length || 0);
  for (let i = 0; i < n; i++) if (line.time[i] && finite(line.close[i]) && +line.close[i] > 0) pts.push([String(line.time[i]).slice(0, 10), +line.close[i]]);
  pts.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const t = [], c = [];
  for (const [d, v] of pts) { if (t.length && t[t.length - 1] === d) c[c.length - 1] = v; else { t.push(d); c.push(v); } }
  return { t, c };
}
/** index of the last date <= d, or -1 */
function lastOnOrBefore(t, d) {
  let lo = 0, hi = t.length - 1, r = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (t[m] <= d) { r = m; lo = m + 1; } else hi = m - 1; }
  return r;
}

/** Keep the anchor, the last date of each week / month, and the final date. */
export function sampleDates(dates, freq) {
  if (freq !== "W" && freq !== "M") return dates.slice();
  const out = [];
  for (let i = 0; i < dates.length; i++) {
    const last = i === dates.length - 1 || periodKey(dates[i + 1], freq) !== periodKey(dates[i], freq);
    if (i === 0 || last) out.push(dates[i]);
  }
  return out;
}

/** Path statistics of one line of fractions (nulls skipped). */
export function pathStats(dates, values) {
  let hi = -Infinity, lo = Infinity, hiD = null, loD = null, peak = -Infinity, mdd = 0, first = null, last = null, lastD = null;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v == null) continue;
    if (first == null) first = dates[i];
    if (v > hi) { hi = v; hiD = dates[i]; }
    if (v < lo) { lo = v; loD = dates[i]; }
    const lv = 1 + v;
    if (lv > peak) peak = lv;
    if (peak > 0) mdd = Math.min(mdd, lv / peak - 1);
    last = v; lastD = dates[i];
  }
  if (first == null) return null;
  return { last, lastDate: lastD, high: hi, highDate: hiD, low: lo, lowDate: loD, maxDrawdown: mdd };
}

/** Annualised volatility of a line's own daily closes between two dates (null with < 10 returns). */
export function annualVol(t, c, from, to) {
  const r = [];
  for (let i = 1; i < t.length; i++) if (t[i - 1] >= from && t[i] <= to) r.push(Math.log(c[i] / c[i - 1]));
  if (r.length < 10) return null;
  const m = r.reduce((a, b) => a + b, 0) / r.length;
  const v = r.reduce((a, b) => a + (b - m) ** 2, 0) / (r.length - 1);
  // bars per year from the spacing actually seen (daily ~252, weekly ~52)
  const span = (toUTC(t[t.length - 1]) - toUTC(t[0])) / DAY;
  const perYear = span > 0 ? Math.min(260, Math.max(1, ((t.length - 1) / span) * 365.25)) : 252;
  return Math.sqrt(v * perYear);
}

/**
 * lines: [{key, label, time: [YYYY-MM-DD], close: [number]}]
 * opts:  {start, end?, mode: 'pct'|'rel'|'diff', bench?: key, freq: 'D'|'W'|'M', basket?: bool}
 * Returns {anchor, dates, lines, basket, bench, excluded, notes}; every series is aligned to `dates`.
 */
export function buildBrp(lines, opts = {}) {
  const mode = opts.mode === "rel" || opts.mode === "diff" ? opts.mode : "pct";
  const freq = opts.freq || "D";
  const start = String(opts.start || "").slice(0, 10);
  const end = opts.end ? String(opts.end).slice(0, 10) : "9999-12-31";
  const notes = [], excluded = [];
  if (!start) return { anchor: null, dates: [], lines: [], basket: null, bench: null, excluded, notes: ["Pick a start date."] };
  if (end < start) return { anchor: null, dates: [], lines: [], basket: null, bench: null, excluded, notes: ["The end date is before the start date."] };

  const prepared = [];
  for (const l of lines || []) {
    const { t, c } = clean(l);
    if (!t.length) { excluded.push({ key: l.key, label: l.label, reason: "no prices" }); continue; }
    if (t[t.length - 1] < start) { excluded.push({ key: l.key, label: l.label, reason: `prices end ${t[t.length - 1]}, before the start` }); continue; }
    const b = lastOnOrBefore(t, start);
    const baseIdx = b >= 0 ? b : 0;
    if (t[baseIdx] > end) { excluded.push({ key: l.key, label: l.label, reason: `first price ${t[baseIdx]}, after the end` }); continue; }
    prepared.push({ key: l.key, label: l.label || l.key, currency: l.currency, t, c, baseIdx, startsLater: b < 0, isBench: opts.bench != null && l.key === opts.bench });
  }
  if (!prepared.length) return { anchor: null, dates: [], lines: [], basket: null, bench: null, excluded, notes: ["None of the chosen instruments has prices in this window."] };

  // anchor: the latest bar date on or before the start among lines that have one; else the earliest first bar
  const before = prepared.filter((p) => !p.startsLater).map((p) => p.t[p.baseIdx]);
  const anchor = before.length ? before.reduce((a, b) => (b > a ? b : a)) : prepared.map((p) => p.t[p.baseIdx]).reduce((a, b) => (b < a ? b : a));
  const set = new Set([anchor]);
  for (const p of prepared) for (let i = p.baseIdx; i < p.t.length; i++) { const d = p.t[i]; if (d > anchor && d <= end) set.add(d); }
  const allDates = [...set].sort();
  const dates = sampleDates(allDates, freq);

  // raw return since base on every date (null before the line's first counted bar and after its last bar)
  const raw = (p) => {
    const base = p.c[p.baseIdx], first = p.t[p.baseIdx], lastBar = p.t[p.t.length - 1];
    return dates.map((d) => {
      if (p.startsLater ? d < first : false) return null;
      if (d > lastBar) return null;
      const j = lastOnOrBefore(p.t, d);
      if (j < p.baseIdx) return p.startsLater ? null : 0;
      return p.c[j] / base - 1;
    });
  };
  for (const p of prepared) p.raw = raw(p);

  const benchP = opts.bench != null ? prepared.find((p) => p.isBench) : null;
  if (opts.bench != null && !benchP && mode !== "pct") notes.push("The benchmark has no prices in this window, so lines are shown as plain returns.");
  const effMode = benchP ? mode : "pct";
  const rel = (v, i) => {
    if (v == null) return null;
    if (effMode === "pct") return v;
    const b = benchP.raw[i];
    if (b == null) return null;
    return effMode === "rel" ? (1 + v) / (1 + b) - 1 : v - b;
  };

  // basket: equal money at the start in every line based on or before the start (benchmark excluded), held
  let basket = null;
  if (opts.basket) {
    const members = prepared.filter((p) => !p.startsLater && !p.isBench);
    if (members.length >= 2) {
      const lastVal = members.map(() => 0);
      const val = dates.map((d, i) => {
        let s = 0;
        members.forEach((p, k) => { const v = p.raw[i]; if (v != null) lastVal[k] = v; s += 1 + lastVal[k]; });
        return s / members.length - 1;
      });
      basket = { key: "__basket", label: `Basket (${members.length}, equal money at start)`, members: members.map((p) => p.key), raw: val };
      const later = prepared.filter((p) => p.startsLater && !p.isBench);
      if (later.length) notes.push(`${later.map((p) => p.label).join(", ")} started after the start date and ${later.length > 1 ? "are" : "is"} not in the basket.`);
    } else notes.push("A basket needs at least two lines that have a price on or before the start date.");
  }

  const out = prepared.map((p) => {
    const values = p.raw.map(rel);
    const st = pathStats(dates, values);
    const own = pathStats(dates, p.raw);
    const lastBar = p.t[p.t.length - 1];
    let li = p.t.length - 1; while (li > 0 && p.t[li] > dates[dates.length - 1]) li--;
    return {
      key: p.key, label: p.label, currency: p.currency, isBench: p.isBench, startsLater: p.startsLater,
      base: { date: p.t[p.baseIdx], close: p.c[p.baseIdx] },
      latest: { date: p.t[li], close: p.c[li] },
      endedEarly: lastBar < dates[dates.length - 1] ? lastBar : null,
      values, raw: p.raw,
      stats: st && { ...st, ret: own?.last ?? null, vol: annualVol(p.t, p.c, p.t[p.baseIdx], end), cagr: cagr(p.t[p.baseIdx], own?.lastDate, own?.last) },
    };
  });
  if (basket) {
    basket.values = basket.raw.map(rel);
    const st = pathStats(dates, basket.values), own = pathStats(dates, basket.raw);
    basket.stats = st && { ...st, ret: own?.last ?? null, vol: null, cagr: cagr(anchor, own?.lastDate, own?.last) };
  }
  // rank by the plotted value at the end (1 = best); the benchmark is not ranked
  const ranked = out.filter((l) => !l.isBench && l.stats?.last != null).sort((a, b) => b.stats.last - a.stats.last);
  ranked.forEach((l, i) => { l.stats.rank = i + 1; });
  if (benchP) for (const l of out) if (!l.isBench && l.stats) {
    const b = lastValid(benchP.raw);
    l.stats.vsBench = l.stats.ret != null && b != null ? (1 + l.stats.ret) / (1 + b) - 1 : null;
  }
  if (out.some((l) => l.startsLater)) notes.push("Lines marked “starts later” had no price on or before the start date; they begin at 0 on their first price.");
  return { anchor, dates, mode: effMode, freq, lines: out, basket, bench: benchP ? { key: benchP.key, label: benchP.label } : null, excluded, notes };
}

const lastValid = (a) => { for (let i = a.length - 1; i >= 0; i--) if (a[i] != null) return a[i]; return null; };
function cagr(from, to, r) {
  if (!from || !to || r == null) return null;
  const days = (toUTC(to) - toUTC(from)) / DAY;
  if (days < 365) return null;
  return (1 + r) ** (365.25 / days) - 1;
}
