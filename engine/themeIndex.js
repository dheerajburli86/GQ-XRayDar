// Equal-weight index of a group of stocks, set back to equal at the first session of each month. The members are today's, so companies that failed
// are missing and the past looks a little better than it was. Pure.
export const THEME_INDEX_VERSION = 1;
/** bars: Map(id -> {time, close}) -> {dates, level, n: members at the last date} (base 100 on the first day `min` members have prices). */
export function equalWeightIndex(bars, { from = "2015-01-01", min = 5 } = {}) {
  const px = new Map(), days = new Set();
  for (const [id, b] of bars) { const m = new Map(); b.time.forEach((t, i) => { if (t >= from && b.close[i] > 0) { m.set(t, b.close[i]); days.add(t); } }); if (m.size > 1) px.set(id, m); }
  const all = [...days].sort(), count = new Map(all.map((d) => [d, 0])); for (const m of px.values()) for (const d of m.keys()) count.set(d, count.get(d) + 1);
  // a day on which only a few of the members traded (a special session, a data slip) is left out
  const seen = new Map([...px].map(([id, m]) => [id, [...m.keys()][0]])), cal = all.filter((d) => count.get(d) >= 0.4 * [...seen.values()].filter((s) => s <= d).length);
  const dates = [], level = []; let L = 100, hold = null, last = new Map(), month = "", base = 100;
  for (const d of cal) {
    const now = new Map(last); for (const [id, m] of px) if (m.has(d)) now.set(id, m.get(d));
    if (hold) { let s = 0; for (const [id, w] of hold) s += w.w * ((now.get(id) ?? w.p) / w.p); L = base * s; }
    if (now.size >= min) { if (!hold || d.slice(0, 7) !== month) { hold = new Map([...now].map(([id, p]) => [id, { w: 1 / now.size, p }])); base = L; month = d.slice(0, 7); } dates.push(d); level.push(Math.round(L * 1e4) / 1e4); }
    last = now;
  }
  return { dates, level, n: hold?.size || 0 };
}
/** Material baskets from the futures series held. */
export const MATERIAL_BASKETS = [
  { key: "METALS", name: "Industrial metals", legs: ["HGUSD", "ALIUSD", "ZNUSD", "HRC=F"] }, { key: "PRECIOUS", name: "Precious metals", legs: ["GCUSD", "SIUSD", "PLUSD", "PAUSD"] },
  { key: "ENERGY", name: "Energy", legs: ["CLUSD", "BZUSD", "NGUSD", "HOUSD", "RBUSD"] }, { key: "GRAINS", name: "Grains and oilseeds", legs: ["ZCUSX", "KEUSX", "ZSUSX", "ZRUSD", "ZOUSX"] }, { key: "SOFTS", name: "Sugar, cotton, coffee and cocoa", legs: ["SBUSD", "CT=F", "KCUSX", "CCUSD"] }];
