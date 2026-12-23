// Median fundamentals of a sector or industry over its stocks' stored screen fields.
export const SECTOR_FIELDS = [
  { key: "pe", label: "P/E", title: "Price divided by the last four quarters' profit per share; loss-making companies left out" }, { key: "roe", label: "ROE %", title: "Profit as a share of shareholders' money" },
  { key: "revenueGrowthYoY", label: "Sales growth %", title: "Latest quarter against the same quarter a year ago" }, { key: "epsGrowthYoY", label: "EPS growth %", title: "Latest quarter against the same quarter a year ago" },
  { key: "operatingMargin", label: "Operating margin %" }, { key: "netMargin", label: "Net margin %" }, { key: "debtToEquity", label: "Debt / equity", title: "Borrowings for every 1 of shareholders' money" },
];
export const MIN_REPORTING = 5;
export function median(a) { const v = a.filter((x) => typeof x === "number" && Number.isFinite(x)).sort((x, y) => x - y), k = v.length >> 1; return !v.length ? null : v.length % 2 ? v[k] : (v[k - 1] + v[k]) / 2; }
export function sectorMedians(rows, keyOf) {
  const g = new Map();
  for (const r of rows) { const k = keyOf(r); if (!k || k === "Others" || k === "Unclassified") continue; if (!g.has(k)) g.set(k, []); g.get(k).push(r.flat || {}); }
  return [...g].map(([name, fs]) => {
    const out = { name, n: fs.length };
    for (const { key } of SECTOR_FIELDS) { const v = fs.map((f) => f[key]).filter((x) => typeof x === "number" && Number.isFinite(x) && (key !== "pe" || x > 0)); out[key] = v.length >= MIN_REPORTING ? median(v) : null; }
    const ni = fs.map((f) => f.netIncomeTTM).filter((x) => typeof x === "number"); out.loss = ni.length >= MIN_REPORTING ? (100 * ni.filter((x) => x < 0).length) / ni.length : null;
    return out;
  });
}
