// How a results season is going, sector by sector (tracker 1.10-03, 6.1-06): the companies that filed the quarter, added up and compared with the
// SAME companies a year ago. A company without a year-ago filing counts as reported but stays out of the growth sums. Rs crore. Pure.
import { resultCard, change } from "./results.js";
export const SECTOR_RESULTS_VERSION = 1;
const r1 = (v) => (v == null ? null : Math.round(v * 10) / 10);

export function quartersOf(rows) { const m = new Map(); for (const r of rows) m.set(r.qe, (m.get(r.qe) || 0) + 1); return [...m].sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([qe, n]) => ({ qe, n })); }
export function sectorResults(rows, qe, sectorOf) {
  const by = new Map();
  for (const r of rows) {
    if (r.qe !== qe) continue;
    const s = sectorOf(r) || "Not classified", c = r.card || resultCard(r);
    const g = by.get(s) || by.set(s, { sector: s, filed: 0, compared: 0, rev: 0, revY: 0, pat: 0, patY: 0, up: 0, down: 0, best: null, worst: null }).get(s);
    g.filed++;
    if (c.pat != null && c.patY != null) {
      g.compared++; g.pat += c.pat; g.patY += c.patY; if (c.pat > c.patY) g.up++; else if (c.pat < c.patY) g.down++;
      const d = c.pat - c.patY; if (!g.best || d > g.best.d) g.best = { r, d }; if (!g.worst || d < g.worst.d) g.worst = { r, d };
    }
    if (c.revenue != null && c.revY != null) { g.rev += c.revenue; g.revY += c.revY; }
  }
  return [...by.values()].map((g) => ({ ...g, revYoY: g.revY ? r1(change(g.rev, g.revY)) : null, patYoY: g.compared && g.patY ? r1(change(g.pat, g.patY)) : null, upPct: g.compared ? Math.round((100 * g.up) / g.compared) : null })).sort((a, b) => b.filed - a.filed);
}
