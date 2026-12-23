// The daily GLOCOM / LOCOM workbook (tracker 21.1-08, the file Alok Sir receives): which sheets it has and the rows of each, from the stored band
// history (tas_glocom_group). Pure; the server draws the Excel file (server/lib/glocomDaily.mjs).
export const DAILY_SHEETS = [
  { name: "Global Sectors", scope: "G|sector", noun: "Sector", band: "GLOCOM", title: "Global (all markets, USD) · Sectors" },
  { name: "Global Industries", scope: "G|industry", noun: "Industry", band: "GLOCOM", title: "Global (all markets, USD) · Industries" },
  { name: "Global Countries", scope: "G|country", noun: "Country", band: "GLOCOM", title: "Global (all markets, USD) · Countries (country-level GLOCOM)" },
  { name: "US Sectors", scope: "C:United States|sector", noun: "Sector", band: "GLOCOM", title: "United States · Sectors" },
  { name: "India Sectors", scope: "C:India GQ|sector", noun: "Sector", band: "LOCOM", title: "India · Sectors (LOCOM), Sir's classification" },
  { name: "India Industries", scope: "C:India GQ|industry", noun: "Industry", band: "LOCOM", title: "India · Industries (LOCOM), Sir's classification" },
];
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
/** history = {dates, groups}; date = the session wanted (default the latest). Compared with the stored session before it. */
export function dailyRows(history, date = null) {
  if (!history?.dates?.length) return null;
  const t = date ? history.dates.findLastIndex((d) => d <= date) : history.dates.length - 1;
  if (t < 0) return null;
  const p = t - 1, at = (g, k, i) => (i >= 0 ? g[k]?.[i] ?? null : null);
  const rows = Object.entries(history.groups).filter(([, g]) => at(g, "n", t)).map(([name, g]) => {
    const rank = num(at(g, "rank", t)), rankP = num(at(g, "rank", p)), code = num(at(g, "code", t)), codeP = num(at(g, "code", p)), label = at(g, "label", t), labelP = at(g, "label", p);
    return { name, rank, move: rank != null && rankP != null ? rankP - rank : null, label: label ?? "Not ranked", code, change: label == null || labelP == null ? "" : label === labelP ? "same" : `${labelP} → ${label}`, steps: code != null && codeP != null ? codeP - code : null,
      w: num(at(g, "w", t)), m6: num(at(g, "m6", t)), y: num(at(g, "y", t)), score: num(at(g, "score", t)), pW: num(at(g, "pW", t)), p6m: num(at(g, "p6m", t)), p1y: num(at(g, "p1y", t)), n: num(at(g, "n", t)) };
  }).sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9) || a.name.localeCompare(b.name));
  return { asOf: history.dates[t], previous: p >= 0 ? history.dates[p] : null, rows };
}
/** A short text for the message that carries the file: which groups changed band. */
export function dailyChanges(sheets) {
  const out = [];
  for (const s of sheets) { const c = (s.data?.rows || []).filter((r) => r.steps); if (c.length) out.push(`${s.name}: ${c.slice(0, 6).map((r) => `${r.name} ${r.change}`).join("; ")}${c.length > 6 ? ` and ${c.length - 6} more` : ""}`); }
  return out;
}
