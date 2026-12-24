// A company's key figures against the middle (median) company of its sector in the same country, and the plain reasons a stock passed a screen. Pure.
const num = (v) => typeof v === "number" && Number.isFinite(v);
export const medianOf = (xs) => { const a = xs.filter(num).sort((p, q) => p - q), m = a.length >> 1; return !a.length ? null : a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
// better: which side is usually the stronger one; null = no better side
export const TAG_FIELDS = [["pe", "P/E", "×", "low"], ["roe", "Return on equity", "%", "high"], ["netMargin", "Net margin", "%", "high"], ["revenueGrowthYoY", "Sales growth", "%", "high"], ["debtToEquity", "Debt / equity", "×", "low"], ["ret3M", "Price, 3 months", "%", "high"]];
/** peers: rows of {flat} without the company itself. A tag needs 5 peers with the figure. */
export function industryTags(flat, peers) {
  return TAG_FIELDS.map(([key, label, unit, better]) => {
    const v = flat?.[key], have = peers.map((p) => p.flat?.[key]).filter((x) => num(x) && (key !== "pe" || x > 0));
    if (!num(v) || (key === "pe" && v <= 0) || have.length < 5) return { key, label, unit, value: num(v) ? v : null, median: null, n: have.length, tag: null, tone: "" };
    const med = medianOf(have), gap = Math.abs(v - med) / (Math.abs(med) || 1), above = v > med;
    const near = gap < 0.1; // within a tenth of the middle company
    return { key, label, unit, value: v, median: med, n: have.length, beat: Math.round((have.filter((x) => (better === "low" ? v < x : v > x)).length / have.length) * 100), tag: near ? "In line" : above ? "Above industry" : "Below industry", tone: near ? "" : (above === (better === "high")) ? "g" : "r" };
  });
}
/** Why one row passed: each condition with the row's own value. fields: FIELD map, test: testCondition. */
export function whyMatched(row, conds, fields, test) {
  return conds.map((c) => { const f = fields[c.field]; if (!f) return null; const v = f.get(row); return { label: f.label, op: c.op, want: c.value ?? null, value: v ?? null, ok: test(row, c) }; }).filter(Boolean);
}
/** What the whole list has in common: most common sectors and the middle value of each condition's field. */
export function listSummary(rows, conds, fields) {
  const by = {}; for (const r of rows) { const s = r.sec?.sector || "Not classified"; by[s] = (by[s] || 0) + 1; }
  const sectors = Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([s, n]) => ({ sector: s, n, pct: Math.round((n / rows.length) * 100) }));
  const mids = [...new Set(conds.map((c) => c.field))].map((k) => ({ label: fields[k]?.label || k, mid: medianOf(rows.map((r) => fields[k]?.get(r))) })).filter((x) => x.mid != null);
  return { n: rows.length, sectors, mids };
}
