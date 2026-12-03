// Readings for the EW vs CW page (tests/ewcwStats.test.mjs). All arrays are aligned on the ratio's dates.
// Windows are CALENDAR spans, not row counts: the house index series carry every calendar day (365 rows a year), so
// "126 rows" was 4 months, not 6 (found 2026-12-03).
//   avg       average of the ratio over the last 182 calendar days (the "6-month average")
//   spread    EW 3-month return minus CW 3-month return (91 calendar days), in percentage points
//   aboveAvg  is the last ratio above its average
//   pctile5y  where the last ratio sits among the ratios of the last 5 calendar years (0..100)
//   regime    "Broadening" while the ratio is above its average, "Narrowing" below; since = first day of the run
const DAY = 864e5;
const t = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));

/** First index whose date is on or after `iso` minus `days` calendar days. */
export function windowStart(dates, i, days) {
  const lim = t(dates[i]) - days * DAY;
  let lo = 0, hi = i;
  while (lo < hi) { const m = (lo + hi) >> 1; if (t(dates[m]) < lim) lo = m + 1; else hi = m; }
  return lo;
}

export function ewcwStats(dates, ratio, ew, cw, avgDays = 182, spreadDays = 91) {
  const n = ratio.length;
  const avg = new Array(n).fill(null);
  const t0 = n ? t(dates[0]) : 0;
  let sum = 0, lo = 0;
  for (let i = 0; i < n; i++) {
    sum += ratio[i];
    const lim = t(dates[i]) - avgDays * DAY;
    while (t(dates[lo]) <= lim) { sum -= ratio[lo]; lo++; }
    if (t(dates[i]) - t0 >= avgDays * DAY) avg[i] = sum / (i - lo + 1);
  }
  const ewM = new Map(ew.dates.map((x, i) => [x, ew.level[i]]));
  const cwM = new Map(cw.dates.map((x, i) => [x, cw.level[i]]));
  const spread = dates.map((x, i) => {
    if (t(x) - t0 < spreadDays * DAY) return null;
    // the last row on or before x - spreadDays
    const j = windowStart(dates, i, spreadDays);
    const p = t(dates[j]) > t(x) - spreadDays * DAY && j > 0 ? dates[j - 1] : dates[j];
    const e1 = ewM.get(x), e0 = ewM.get(p), c1 = cwM.get(x), c0 = cwM.get(p);
    return e0 && c0 ? Math.round(((e1 / e0 - 1) - (c1 / c0 - 1)) * 10000) / 100 : null;
  });
  const last = n - 1;
  const aboveAvg = n && avg[last] != null ? ratio[last] > avg[last] : null;
  let pctile5y = null;
  if (n >= 60) {
    const w = ratio.slice(windowStart(dates, last, 1826));
    pctile5y = Math.round((100 * w.filter((v) => v < ratio[last]).length) / Math.max(1, w.length - 1));
    if (pctile5y > 100) pctile5y = 100;
  }
  let regime = null, since = null, sessions = 0;
  if (aboveAvg != null) {
    regime = aboveAvg ? "Broadening" : "Narrowing";
    let i = last;
    while (i > 0 && avg[i - 1] != null && (ratio[i - 1] > avg[i - 1]) === aboveAvg) i--;
    since = dates[i]; sessions = last - i + 1;
  }
  return { avg, spread, aboveAvg, pctile5y, regime, since, sessions };
}
