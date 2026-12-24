// The market in one picture: a mood reading (how many stocks are doing well today, 0 to 100) and the industry map (strength and profit growth of
// each industry). Counts of stored daily facts: a description of the last close, never a forecast.
export const MARKET_PICTURE_VERSION = "1.0";
export const MOOD_BANDS = [[20, "Very weak"], [40, "Weak"], [60, "Balanced"], [80, "Strong"], [101, "Very strong"]];
const med = (a) => { const s = a.filter((v) => v != null && Number.isFinite(v)).sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
const share = (rows, get) => { let y = 0, n = 0; for (const r of rows) { const v = get(r); if (v == null) continue; n++; if (v) y++; } return { yes: y, n, pct: n ? (100 * y) / n : null }; };
/** Parts of the mood, equal weight. Each is a share of stocks from 0 to 100; "highs against lows" is highs as a share of both. */
export function marketMood(rows, min = 20) {
  const f = (k) => (r) => r.flat[k], up = (k) => (r) => (r.flat[k] == null ? null : r.flat[k] > 0);
  const hi = share(rows, f("nearHigh52")), lo = share(rows, (r) => { const v = r.flat.pctFromLow52; return v == null ? null : v <= 5; });
  const parts = [
    { key: "a200", label: "Above their 200-day average", ...share(rows, f("above200")) },
    { key: "a50", label: "Above their 50-day average", ...share(rows, f("above50")) },
    { key: "m1", label: "Up over 1 month", ...share(rows, up("ret1M")) },
    { key: "m3", label: "Up over 3 months", ...share(rows, up("ret3M")) },
    { key: "hl", label: "Near a 52-week high, against near a low", yes: hi.yes, n: hi.yes + lo.yes, pct: hi.yes + lo.yes >= 5 ? (100 * hi.yes) / (hi.yes + lo.yes) : null, note: `${hi.yes} near highs, ${lo.yes} near lows` },
  ].filter((p) => p.pct != null && (p.key === "hl" || p.n >= min));
  if (parts.length < 3) return { score: null, band: null, parts, stocks: rows.length };
  const score = parts.reduce((a, p) => a + p.pct, 0) / parts.length;
  return { score, band: MOOD_BANDS.find(([m]) => score < m)[1], parts, stocks: rows.length };
}
/** One line per industry with at least `min` stocks: how many, middle RS rank, middle EPS growth, share above the 200-day average. */
export function industryMap(rows, { min = 3, by = "industryGroup" } = {}) {
  const g = new Map();
  for (const r of rows) { const k = r.sec[by]; if (!k || k === "Others") continue; if (!g.has(k)) g.set(k, []); g.get(k).push(r); }
  return [...g].filter(([, l]) => l.length >= min).map(([name, l]) => {
    const eps = l.map((r) => r.flat.epsGrowthYoY).filter((v) => v != null);
    const sectors = new Map(); for (const r of l) sectors.set(r.sec.sector, (sectors.get(r.sec.sector) || 0) + 1);
    return { name, sector: [...sectors].sort((a, b) => b[1] - a[1])[0][0], n: l.length, rs: med(l.map((r) => r.flat.rsRank)), eps: eps.length >= Math.max(2, l.length * 0.3) ? med(eps) : null, epsN: eps.length, ret3M: med(l.map((r) => r.flat.ret3M)), above: share(l, (r) => r.flat.above200).pct };
  }).sort((a, b) => (b.rs ?? -1) - (a.rs ?? -1));
}
/** Where an industry sits: strong / weak price against growing / shrinking profit. */
export const quadrant = (x) => (x.rs == null || x.eps == null ? null : x.rs >= 50 ? (x.eps > 0 ? "Strong price, profit growing" : "Strong price, profit falling") : x.eps > 0 ? "Weak price, profit growing" : "Weak price, profit falling");
