// Look-backs on dated series by CALENDAR time, not by row. The house index series carry a row for every calendar
// day (weekends / holidays carried flat), so "5 rows back" was 5 days, not a week, and "1 row back" on a Monday was
// the flat Sunday (a 0% day). Found 2026-12-03; tests/lookback.test.mjs.
const t = (iso) => Date.parse(`${iso}T00:00:00Z`);
const BAR_DAYS = { 5: 7, 21: 30, 22: 30, 63: 91, 126: 182, 252: 365 };

/** Index of the row to compare the last row against, `bars` trading bars back (1 = previous weekday row). */
export function lookbackIndex(dates, bars) {
  const n = dates.length - 1;
  if (n < 1) return -1;
  let k = n - 1;
  if (bars === 1) {
    while (k >= 0 && [0, 6].includes(new Date(t(dates[k])).getUTCDay())) k--;
    return k;
  }
  const days = BAR_DAYS[bars] ?? Math.round((bars * 365) / 252);
  const lim = t(dates[n]) - days * 864e5;
  if (t(dates[0]) > lim) return -1;
  while (k > 0 && t(dates[k]) > lim) k--;
  return k;
}

/** % change of the last value over `bars` trading bars, by calendar. */
export function changeOverDated(dates, level, bars) {
  const k = lookbackIndex(dates, bars), n = level.length - 1;
  return k >= 0 && level[k] ? (level[n] / level[k] - 1) * 100 : null;
}
