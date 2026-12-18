// Unit accounting (blueprint: subscriptions and redemptions). Units are issued and redeemed at the APPROVED NAV per unit of the
// transaction date; the register is derived from approved unit transactions only. All numbers are Dec.
import { D, ZERO, sum } from "./dec.js";

export const INITIAL_NAV_PER_UNIT = "10";
export class UnitError extends Error { constructor(code, message) { super(message); this.code = code; this.name = "UnitError"; } }

export const unitsOutstanding = (register) => sum(register.filter((u) => u.state === "APPROVED").map((u) => (u.kind === "SUBSCRIPTION" ? D(u.units) : D(u.units).neg())));
export const unitsOf = (register, investorId) => sum(register.filter((u) => u.state === "APPROVED" && u.investor_id === investorId).map((u) => (u.kind === "SUBSCRIPTION" ? D(u.units) : D(u.units).neg())));

/** NAV per unit = NAV / units outstanding BEFORE this transaction. The first subscription is struck at the initial price. */
export function navPerUnit(nav, outstanding, initial = INITIAL_NAV_PER_UNIT) {
  const u = D(outstanding);
  if (u.isZero()) return D(initial);
  if (D(nav).sign() <= 0) throw new UnitError("NAV_NOT_POSITIVE", "cannot strike units on a zero or negative NAV");
  return D(nav).div(u);
}
/** Price a subscription or redemption. Redemptions cannot exceed the investor's units. */
export function strike({ kind, amount, nav, outstanding, investorUnits = ZERO, initial }) {
  if (!["SUBSCRIPTION", "REDEMPTION"].includes(kind)) throw new UnitError("BAD_KIND", `unknown unit transaction ${kind}`);
  const a = D(amount); if (a.sign() <= 0) throw new UnitError("AMOUNT_NOT_POSITIVE", "amount must be positive");
  const nu = navPerUnit(nav, outstanding, initial), units = a.div(nu);
  if (kind === "REDEMPTION") {
    if (D(outstanding).isZero()) throw new UnitError("NO_UNITS", "no units are outstanding");
    if (units.gt(D(investorUnits))) throw new UnitError("INSUFFICIENT_UNITS", `redemption needs ${units.toString(6)} units but the investor holds ${D(investorUnits).toString(6)}`);
  }
  return { nav_per_unit: nu.toString(), units: units.toString() };
}
/** Register view: units and value per investor at one NAV per unit. */
export function registerView(register, navPerUnitNow) {
  const ids = [...new Set(register.map((u) => u.investor_id))];
  return ids.map((id) => { const units = unitsOf(register, id); return { investor_id: id, units: units.toString(), value: units.mul(navPerUnitNow).toString(2) }; });
}
