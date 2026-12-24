// PMS limit-breach alerts (owner's list, 20 Dec 2026). The PMS page already shows a Limit Monitor; this is the part that
// tells you when a limit is crossed. Pure functions: the server tick (server/lib/alerts.mjs) supplies the holdings and the
// last state it saw for each check, and gets back what changed.
//
// What can be checked on the server. Only the limits that need nothing but the holdings and today's prices:
//   largest single holding, top 5 together, largest sector, number of holdings (minimum).
// Cash, drawdown, volatility, tracking error and days-to-sell need the portfolio's history: server/lib/pmsBook.mjs works them out with the
// same engine functions as the page and passes them in as `more`. A figure that cannot be worked out is left out, never guessed.
//
// An alert fires on an EDGE: the check moves INTO "breach" from "ok" or "warn". It does not repeat every day while the
// book stays over the limit, and it fires again only after the check has come back inside and breached anew.
// The first time a rule is seen, the current state is recorded silently (nothing older is announced).
import { checkPmsLimits, DEFAULT_LIMITS } from "./pms.js";

export const PMS_ALERT_VERSION = 2;
export const PMS_ALERT_KEYS = ["maxPosition", "maxTop5", "maxSector", "minHoldings", "maxCash", "maxDrawdown", "maxVol", "maxTrackingError", "maxIlliquidDays"];

/** rows: [{ ref, usd, sector }] (open holdings valued in one currency). -> inputs for checkPmsLimits. */
export function limitInputs(rows) {
  const rs = (rows || []).filter((r) => Number.isFinite(r.usd) && r.usd > 0);
  const total = rs.reduce((s, r) => s + r.usd, 0);
  if (!(total > 0)) return { weights: [], sectorWeights: [], holdings: 0 };
  const bySector = new Map();
  for (const r of rs) bySector.set(r.sector || "Unclassified", (bySector.get(r.sector || "Unclassified") || 0) + r.usd);
  return { weights: rs.map((r) => r.usd / total), sectorWeights: [...bySector.values()].map((v) => v / total), sectorNames: [...bySector.keys()], holdings: rs.length };
}

/** The checks the server can run, in checkPmsLimits' own format ({key,label,value,limit,kind,state}). */
export function evaluateLimits(rows, limits = {}, more = null) {
  const lim = { ...DEFAULT_LIMITS, ...(limits || {}) };
  const inp = limitInputs(rows);
  if (!inp.holdings) return [];
  return checkPmsLimits({ weights: inp.weights, sectorWeights: inp.sectorWeights, holdings: inp.holdings, ...(more || {}) }, lim).filter((r) => PMS_ALERT_KEYS.includes(r.key) && r.state !== "na");
}

const pc = (v) => `${(v * 100).toFixed(1)}%`;
const show = (r, v) => (r.key === "minHoldings" ? String(v) : r.key === "maxIlliquidDays" ? `${v.toFixed(1)} days` : pc(v));

/**
 * What changed since the last state seen. last = { [key]: "ok" | "warn" | "breach" } (missing = never seen).
 * Returns one entry per check whose state changed: { key, label, state, prev, fire, text, barKey }.
 * `fire` is true only for a move into "breach" from something else that was SEEN (a first sight is recorded, never announced).
 */
export function limitTransitions(results, last = {}, asOf = "") {
  const out = [];
  for (const r of results || []) {
    const prev = last[r.key] || null;
    if (prev === r.state) continue;
    const text = r.kind === "drift" ? `${r.label} is ${pc(r.value)} of the portfolio against your target of ${pc(r.target)} (band ${(r.limit * 100).toFixed(1)} points).` : r.kind === "min"
      ? `${r.label}: ${show(r, r.value)}, below your minimum of ${show(r, r.limit)}.`
      : `${r.label}: ${show(r, r.value)}, over your limit of ${show(r, r.limit)}.`;
    out.push({ key: r.key, label: r.label, state: r.state, prev, fire: r.state === "breach" && prev !== null, text, barKey: `${r.state}:${asOf}` });
  }
  return out;
}

/** Weights against the targets set on the Rebalance tab (tracker 4.7-03). band = points of weight, 0.05 = 5. Rows: [{ref, usd, name}]. */
export function evaluateDrift(rows, targets = {}, band = 0.05) {
  const t = Object.fromEntries(Object.entries(targets || {}).map(([k, v]) => [k, Math.max(0, +v || 0)])), sum = Object.values(t).reduce((a, b) => a + b, 0), rs = (rows || []).filter((r) => r.usd > 0), total = rs.reduce((s, r) => s + r.usd, 0);
  if (!(sum > 0) || !(total > 0) || !(band > 0)) return [];
  const by = new Map(rs.map((r) => [r.ref, r]));
  return [...new Set([...by.keys(), ...Object.keys(t).filter((k) => t[k] > 0)])].map((ref) => { const value = (by.get(ref)?.usd || 0) / total, target = (t[ref] || 0) / sum; return { key: `drift:${ref}`, label: by.get(ref)?.name || ref, value, target, limit: band, kind: "drift", state: Math.abs(value - target) > band + 1e-9 ? "breach" : "ok" }; });
}
