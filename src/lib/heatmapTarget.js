// Which part of the heatmap dashboard a XRayDar link means. Older links (?cat=us&sector=IT, from the heatmap page this
// app used to have) keep working: they open the same market and sector there.
const TAB = { india: "india", us: "us", global: "global", etfs: "global_etfs", indices: "global_indices", crypto: "cryptocurrency", currency: "currency_etf", commodities: "commodities" };
export function heatmapTarget(q = {}) {
  const tab = TAB[q.cat] || (q.country === "India" ? "india" : q.country === "United States" ? "us" : q.country || q.region || q.level ? "global" : null);
  if (!tab) return null;
  const out = { tab };
  if (q.sector && (tab === "india" || tab === "us")) out.sector = q.sector;
  return out;
}
