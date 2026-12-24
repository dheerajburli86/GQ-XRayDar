// Fee accrual. Management fee accrues daily on the approved NAV; the performance fee is over a high-water mark (and an optional
// hurdle) per unit, so a loss is made good before any fee is charged. Accruals are records; charging them is a FEE transaction.
import { D, ZERO } from "./dec.js";

export class FeeError extends Error { constructor(code, message) { super(message); this.code = code; this.name = "FeeError"; } }
export const FEE_VERSION = "1.0.0";

export function validateSchedule(s) {
  const errs = [];
  for (const k of ["mgmt_pct", "perf_pct", "hurdle_pct"]) if (s[k] != null && (D(s[k]).sign() < 0 || D(s[k]).gt(1))) errs.push(`${k} must be between 0 and 1 (a fraction, 0.02 = 2%)`);
  if (s.crystallise && !["MONTHLY", "QUARTERLY", "YEARLY"].includes(s.crystallise)) errs.push("crystallise must be MONTHLY, QUARTERLY or YEARLY");
  return errs;
}
/** One day (or n days) of management fee on a NAV. */
export function managementAccrual({ nav, mgmtPct, days = 1, dayCount = 365 }) {
  if (D(nav).sign() <= 0) return ZERO;
  return D(nav).mul(mgmtPct || 0).mul(days).div(dayCount);
}
/** Performance fee for a period, per unit above the high-water mark (and above the hurdle growth, if any). */
export function performanceFee({ navPerUnit, hwm, units, perfPct, hurdlePct = 0, periodYears = 1 }) {
  const npu = D(navPerUnit), h = D(hwm), u = D(units);
  const threshold = h.mul(D(1).add(D(hurdlePct).mul(periodYears)));
  const excess = npu.sub(threshold);
  if (excess.sign() <= 0 || u.sign() <= 0) return { fee: ZERO.toString(), new_hwm: (npu.gt(h) ? npu : h).toString(), excess_per_unit: ZERO.toString() };
  const fee = excess.mul(u).mul(perfPct || 0);
  const newHwm = npu.sub(fee.div(u));
  return { fee: fee.toString(), new_hwm: newHwm.toString(), excess_per_unit: excess.toString() };
}
/** Gross vs net: net NAV is the approved NAV less fees accrued and not yet charged. */
export function netOfFees({ nav, accrued }) { return D(nav).sub(D(accrued || 0)); }

/** Returns before and after the management fee, linked over the approved NAVs. A fee already paid (a FEE entry) is added back for "before"; the accrued fee
 *  of each day is taken off for "after". Performance fees are left out: they are only charged when crystallised. */
export function grossAndNet({ navs, flows = [], paid = [], accruals = [], daily }) {
  const out = paid.map((p) => ({ date: p.date, amount: D(p.amount).neg().toString() })), acc = new Map(); for (const a of accruals) acc.set(a.date, (acc.get(a.date) || 0) + Number(a.amount));
  const { returns } = daily(navs, [...flows, ...out]), nav = new Map(navs.map((n) => [n.date, Number(n.nav)])), dates = navs.map((n) => n.date).sort(); let g = 1, n = 1; const rows = [];
  for (const r of returns) { const prev = nav.get(dates[dates.indexOf(r.date) - 1]), fee = prev > 0 ? (acc.get(r.date) || 0) / prev : 0; g *= 1 + r.r; n *= 1 + r.r - fee; rows.push({ date: r.date, gross: g - 1, net: n - 1 }); }
  return { rows, gross: rows.length ? g - 1 : null, net: rows.length ? n - 1 : null, cost: rows.length ? g - n : null };
}
