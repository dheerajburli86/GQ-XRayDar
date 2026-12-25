// Total-return versions of NSE's price indices, from NSE's own daily file. Nifty 50 uses NSE's published dividend points for the day (NSE's own method:
// (index + dividend points of the day) over yesterday's index). For the others NSE's file gives only the dividend yield of the last twelve months, so a
// day earns yield / 248: an estimate, and labelled one. Pure.
export const INDEX_TR_VERSION = 1;
const SESSIONS = 248;
/** rows: [{ d, close, dy }] oldest first; points: Map(date -> dividend points so far this year) or null. -> { dates, level, exact } starting at the first close */
export function totalReturnLevel(rows, points = null) {
  const dates = [], level = []; let tr = null, prev = null, prevPts = null, dy = null, exact = 0, est = 0;
  for (const r of rows) {
    if (!(r.close > 0)) continue;
    if (r.dy > 0 && r.dy < 15) dy = r.dy;
    const p = points?.get(r.d) ?? null; let div = null;
    // the points add up over the year and start again from zero: a smaller figure than yesterday means a new year began
    if (p != null && prevPts != null) div = p >= prevPts ? p - prevPts : p;
    if (tr == null) tr = r.close;
    else if (div != null && div < prev * 0.02) { tr *= (r.close + div) / prev; exact++; }
    else { tr *= r.close / prev + (dy || 0) / 100 / SESSIONS; est++; }
    dates.push(r.d); level.push(+tr.toFixed(4)); prev = r.close; prevPts = p ?? prevPts;
  }
  return { dates, level, exact, est };
}
/** The indices that get a total-return series: name in NSE's file -> label */
export const TR_INDICES = ["Nifty 50", "Nifty Next 50", "Nifty 100", "Nifty 200", "Nifty 500", "Nifty Midcap 150", "Nifty Smallcap 250", "Nifty Bank", "Nifty Financial Services", "Nifty IT", "Nifty FMCG", "Nifty Pharma", "Nifty Auto", "Nifty Metal", "Nifty Energy", "Nifty Realty"];
