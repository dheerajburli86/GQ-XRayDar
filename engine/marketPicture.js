// The market in one picture: a mood reading (how many stocks are doing well today, 0 to 100) and the industry map (strength and profit growth of
// each industry). Counts of stored daily facts: a description of the last close, never a forecast.
export const MARKET_PICTURE_VERSION = "1.1";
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
    return { name, sector: [...sectors].sort((a, b) => b[1] - a[1])[0][0], n: l.length, rs: med(l.map((r) => r.flat.rsRank)), eps: eps.length >= Math.max(2, l.length * 0.3) ? med(eps) : null, epsN: eps.length, ret3M: med(l.map((r) => r.flat.ret3M)), rising: share(l, (r) => r.flat.rscRising_country_W).pct, above: share(l, (r) => r.flat.above200).pct };
  }).sort((a, b) => (b.rs ?? -1) - (a.rs ?? -1));
}
/** Where an industry sits: strong / weak price against growing / shrinking profit. */
export const quadrant = (x) => (x.rs == null || x.eps == null ? null : x.rs >= 50 ? (x.eps > 0 ? "Strong price, profit growing" : "Strong price, profit falling") : x.eps > 0 ? "Weak price, profit growing" : "Weak price, profit falling");

/** Strength score of each industry, 0 to 100: half relative strength (the middle company's RS rank, and the share of companies whose weekly RS line is
 *  rising), half EPS growth (where the industry's middle EPS growth ranks among the industries). An industry with no EPS figure is scored on strength
 *  alone and marked. Weakest first. */
export function scoreIndustries(list) {
  const eps = list.map((x) => x.eps).filter((v) => v != null).sort((a, b) => a - b), n = eps.length;
  const rank = (v) => { if (v == null || n < 2) return null; let lo = 0, eq = 0; for (const e of eps) { if (e < v) lo++; else if (e === v) eq++; } return (100 * (lo + (eq - 1) / 2)) / (n - 1); };
  return list.map((x) => {
    const p = [x.rs, x.rising].filter((v) => v != null), rsPart = p.length ? p.reduce((a, b) => a + b, 0) / p.length : null, epsPart = rank(x.eps);
    const parts = [rsPart, epsPart].filter((v) => v != null);
    return { ...x, rsPart, epsPart, score: rsPart == null ? null : parts.reduce((a, b) => a + b, 0) / parts.length, noEps: epsPart == null };
  }).filter((x) => x.score != null).sort((a, b) => a.score - b.score || (a.name < b.name ? -1 : 1));
}
/** Six colour steps from weak to strong; `at` = the score where the step ends. The strips of the picture, weakest on the left, are these steps. */
export const STRENGTH_STEPS = [{ at: 15, color: "#e8827c", label: "Weakest" }, { at: 32, color: "#f3bab7", label: "Weak" }, { at: 50, color: "#fbe5e3", label: "Below the middle" }, { at: 68, color: "#e0f1ea", label: "Above the middle" }, { at: 85, color: "#a9dcc6", label: "Strong" }, { at: 101, color: "#63bd94", label: "Strongest" }];
export const stepOf = (score) => STRENGTH_STEPS.findIndex((s) => score < s.at);
/** The industries as strips: one per colour step that has any, each as wide as its number of companies. */
export function strengthStrips(scored) {
  const total = scored.reduce((a, x) => a + x.n, 0); if (!total) return [];
  return STRENGTH_STEPS.map((s, i) => { const items = scored.filter((x) => stepOf(x.score) === i), n = items.reduce((a, x) => a + x.n, 0); return { ...s, i, items, n, share: n / total }; }).filter((s) => s.items.length);
}
