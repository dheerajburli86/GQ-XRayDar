// Readings for the EW vs CW page (tests/ewcwStats.test.mjs). All arrays are aligned on the ratio's dates.
//   avg       126-session simple average of the ratio (the "6-month average")
//   spread    EW 63-session return minus CW 63-session return, in percentage points
//   aboveAvg  is the last ratio above its average
//   pctile5y  where the last ratio sits among the last 1,260 sessions (0..100)
//   regime    "Broadening" while the ratio is above its average, "Narrowing" below; since = first day of the run
export function ewcwStats(dates, ratio, ew, cw, avgLen = 126, spreadLen = 63) {
  const n = ratio.length;
  const avg = new Array(n).fill(null);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += ratio[i];
    if (i >= avgLen) sum -= ratio[i - avgLen];
    if (i >= avgLen - 1) avg[i] = sum / avgLen;
  }
  const ewM = new Map(ew.dates.map((x, i) => [x, ew.level[i]]));
  const cwM = new Map(cw.dates.map((x, i) => [x, cw.level[i]]));
  const spread = dates.map((x, i) => {
    if (i < spreadLen) return null;
    const p = dates[i - spreadLen];
    const e1 = ewM.get(x), e0 = ewM.get(p), c1 = cwM.get(x), c0 = cwM.get(p);
    return e0 && c0 ? Math.round(((e1 / e0 - 1) - (c1 / c0 - 1)) * 10000) / 100 : null;
  });
  const last = n - 1;
  const aboveAvg = n && avg[last] != null ? ratio[last] > avg[last] : null;
  let pctile5y = null;
  if (n >= 60) {
    const w = ratio.slice(Math.max(0, n - 1260));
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
