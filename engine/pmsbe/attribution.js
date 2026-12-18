// Sector attribution against an index (Brinson-Fachler), by the sector of each holding. The benchmark's weights are CAP weights of
// the constituents (an estimate: the official index is free-float weighted), and the portfolio is read as buy-and-hold from the
// start date. Both limits are stated in the result.
import { brinson } from "../pms.js";

export const ATTRIBUTION_VERSION = "1.0.0";
const num = (x) => Number(x);

/** rows: [{sector, cap, ret}] -> {sector: {w, r}} cap-weighted */
export function benchmarkGroups(rows) {
  const tot = rows.reduce((a, r) => a + (r.cap > 0 && Number.isFinite(r.ret) ? r.cap : 0), 0), g = {};
  if (!tot) return g;
  for (const r of rows) { if (!(r.cap > 0) || !Number.isFinite(r.ret)) continue; const k = r.sector || "Other"; const c = (g[k] ||= { cap: 0, capRet: 0 }); c.cap += r.cap; c.capRet += r.cap * r.ret; }
  return Object.fromEntries(Object.entries(g).map(([k, c]) => [k, { w: c.cap / tot, r: c.capRet / c.cap }]));
}
/** rows: [{sector, mv0, mv1}] (value at start and end of the same holdings) */
export function portfolioGroups(rows) {
  const tot = rows.reduce((a, r) => a + (r.mv0 > 0 ? r.mv0 : 0), 0), g = {};
  if (!tot) return g;
  for (const r of rows) { if (!(r.mv0 > 0)) continue; const k = r.sector || "Other"; const c = (g[k] ||= { mv0: 0, mv1: 0 }); c.mv0 += r.mv0; c.mv1 += num(r.mv1); }
  return Object.fromEntries(Object.entries(g).map(([k, c]) => [k, { w: c.mv0 / tot, r: c.mv1 / c.mv0 - 1 }]));
}
export function sectorAttribution(p, b) {
  const keys = [...new Set([...Object.keys(p), ...Object.keys(b)])];
  const groups = keys.map((key) => ({ key, wp: p[key]?.w || 0, rp: p[key]?.r || 0, wb: b[key]?.w || 0, rb: b[key]?.r || 0 }));
  const res = brinson(groups);
  return { ...res, version: ATTRIBUTION_VERSION, notes: ["benchmark weights are cap weights of the constituents, not the official free-float weights", "portfolio is the holdings at the start date held to the end date; trades inside the period are not in the attribution"] };
}
