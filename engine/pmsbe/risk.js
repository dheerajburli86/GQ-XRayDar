// Risk (blueprint section 9.2): wraps the existing engine/pms.js maths and adds the limit-breach event lifecycle.
import { riskSuite, varTable, stressTable, liquidityProfile, checkPmsLimits, DEFAULT_LIMITS } from "../pms.js";
import { POLICY } from "./defaults.js";

export const RISK_VERSION = "1.0.0";
export { riskSuite, varTable, stressTable, liquidityProfile, DEFAULT_LIMITS };

/** One risk run: every figure carries the lookback, confidence and method it was computed with, so it can be reproduced. */
export function riskRun({ returns, benchReturns = null, rf = 0, nav = null, asOf, policy = POLICY }) {
  const cfg = policy.risk;
  return {
    version: RISK_VERSION, as_of: asOf, lookback: cfg.lookbackDays, confidence: cfg.confidence, horizons: cfg.horizons,
    suite: riskSuite(returns, benchReturns, { rf }),
    var: varTable(returns, nav ?? null, { horizons: cfg.horizons }),
    observations: returns.length, warnings: returns.length < 60 ? [{ kind: "SHORT_HISTORY", observations: returns.length }] : [],
  };
}

export const SEVERITY = { WARN: 1, BREACH: 2, CRITICAL: 3 };

/**
 * Limit evaluation. limits = [{id, metric, comparator: '<='|'>=', warn, breach, critical, owner, scope}], values = {metric: number}.
 * Returns the current status per limit plus the events to open / resolve against the open-breach table (de-duplicated by limit + severity).
 */
export function evaluateLimits(limits, values, openBreaches = []) {
  const status = [], open = [], resolve = [];
  const openBy = new Map(openBreaches.filter((b) => !b.resolved_at).map((b) => [b.limit_id, b]));
  for (const l of limits) {
    const v = values[l.metric];
    if (v == null || !Number.isFinite(v)) { status.push({ limit_id: l.id, metric: l.metric, state: "NO_DATA" }); continue; }
    const over = (t) => t != null && (l.comparator === ">=" ? v < t : v > t);
    const sev = over(l.critical) ? "CRITICAL" : over(l.breach) ? "BREACH" : over(l.warn) ? "WARN" : null;
    status.push({ limit_id: l.id, metric: l.metric, value: v, state: sev || "OK", threshold: sev === "CRITICAL" ? l.critical : sev === "BREACH" ? l.breach : l.warn });
    const ex = openBy.get(l.id);
    if (sev && (!ex || SEVERITY[sev] > SEVERITY[ex.severity])) open.push({ limit_id: l.id, severity: sev, value: v, owner: l.owner || null, escalate: sev === "CRITICAL" });
    if (!sev && ex) resolve.push({ id: ex.id, limit_id: l.id, value: v });
  }
  return { status, open, resolve };
}

/** Derivative exposure view: notional is reported as exposure, never as NAV. */
export function derivativeExposure(positions, { nav }) {
  const rows = positions.map((p) => ({ instrument_id: p.instrument_id, kind: p.kind, notional: Math.abs(p.notional ?? 0), delta_notional: p.delta_notional ?? p.notional ?? 0 }));
  const gross = rows.reduce((s, r) => s + r.notional, 0), net = rows.reduce((s, r) => s + r.delta_notional, 0);
  return { rows, gross_notional: gross, net_delta_notional: net, gross_pct_nav: nav ? gross / nav : null, net_pct_nav: nav ? net / nav : null };
}
export { checkPmsLimits };
