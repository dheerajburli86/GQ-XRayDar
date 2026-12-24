// How a results season is going, sector by sector (tracker 1.10-03, 6.1-06): the companies that filed the quarter, added up and compared with the
// SAME companies a year ago. A company without a year-ago filing counts as reported but stays out of the growth sums. Rs crore. Pure.
import { resultCard, change } from "./results.js";
export const SECTOR_RESULTS_VERSION = 1;
const mid = (a) => { const s = [...a].sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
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

/** Price on the first session that could react to each result: the filing day, or the next session when filed after 15:30. moves: Map(id -> fraction). */
export function sectorReactions(rows, qe, sectorOf, moves) {
  const by = new Map();
  const seen = new Set();
  for (const r of rows) {
    if (r.qe !== qe || seen.has(r.id)) continue; seen.add(r.id);
    const m = r.qe === qe ? moves.get(r.id) : null; if (m == null || Math.abs(m) > 0.25) continue; // above any price band: a split or a bad print, not a reaction
    const s = sectorOf(r) || "Not classified", tone = (r.card || resultCard(r)).verdict.tone, g = by.get(s) || by.set(s, { sector: s, all: [], up: [], mixed: [], down: [] }).get(s);
    g.all.push(m); if (g[tone]) g[tone].push(m);
  }
  const cell = (a) => (a.length >= 3 ? { v: mid(a), n: a.length } : { v: null, n: a.length });
  return [...by.values()].map((g) => ({ sector: g.sector, n: g.all.length, all: cell(g.all), better: cell(g.up), mixed: cell(g.mixed), worse: cell(g.down), rose: g.all.length ? g.all.filter((x) => x > 0).length / g.all.length : null })).sort((a, b) => b.n - a.n);
}
