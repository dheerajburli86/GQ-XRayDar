// Valuation and NAV (blueprint section 8). Pure: takes an input set (already frozen by the caller) and returns the NAV, its
// component bridge and every exception. Derivative notional is never an input; only fair value / settlement-based value is.
import { D, ZERO, sum, money } from "./dec.js";
import { POLICY } from "./defaults.js";
import { daysBetween } from "./calendar.js";

export const NAV_VERSION = "1.0.0";
export class NavError extends Error { constructor(code, message) { super(message); this.code = code; } }

/**
 * Compute NAV. input = {
 *   asOf, baseCurrency,
 *   cashAccounts: [{cash_account_id, currency, ledger, margin}],      // margin = the restricted part, classified separately so it is counted once
 *   positions:   [{instrument_id, kind, quantity, currency, multiplier}],  // securities only; derivatives come in `derivatives`
 *   prices:      { instrument_id: {price, currency, price_type, observed_at, quality} },
 *   derivatives: [{instrument_id, fair_value, currency, source, observed_at}],
 *   fx:          (ccy) => {rate, source, stale, observation_id} | null,
 *   receivables, accrued_income, other_assets, payables, accrued_expenses, other_liabilities: [{amount, currency, memo}] }
 */
export function computeNav(input, policy = POLICY) {
  const base = input.baseCurrency || policy.baseCurrency, asOf = input.asOf;
  const blocking = [], warnings = [], lines = [], fxUsed = {};
  const rateOf = (ccy, ref) => {
    if (ccy === base) return D(1);
    if (fxUsed[ccy]) return fxUsed[ccy].rate;
    const f = input.fx ? input.fx(ccy) : null;
    if (!f) { blocking.push({ kind: "FX_MISSING", currency: ccy, ref }); fxUsed[ccy] = { rate: ZERO }; return ZERO; }
    if (f.stale) blocking.push({ kind: "FX_STALE", currency: ccy, age_days: f.age_days, ref });
    fxUsed[ccy] = { rate: D(f.rate), source: f.source, observation_id: f.observation_id, observed_at: f.observed_at };
    return fxUsed[ccy].rate;
  };
  const toBase = (amount, ccy, ref) => money(D(amount).mul(rateOf(ccy, ref)), base);
  const add = (component, ref, amount, ccy, extra = {}) => { const b = toBase(amount, ccy, ref); lines.push({ component, ref, native: D(amount).toString(2), currency: ccy, base: b.toString(2), ...extra }); return b; };

  const C = { cash: ZERO, margin_collateral: ZERO, securities: ZERO, derivative_fair_value: ZERO, receivables: ZERO, accrued_income: ZERO, other_assets: ZERO, payables: ZERO, accrued_expenses: ZERO, other_liabilities: ZERO };
  for (const a of input.cashAccounts || []) {
    const margin = D(a.margin || 0), free = D(a.ledger).sub(margin);
    C.cash = C.cash.add(add("cash", a.cash_account_id, free, a.currency));
    if (!margin.isZero()) C.margin_collateral = C.margin_collateral.add(add("margin_collateral", a.cash_account_id, margin, a.currency));
  }
  for (const p of input.positions || []) {
    if (D(p.quantity).isZero()) continue;
    const pr = input.prices?.[p.instrument_id];
    if (!pr) { blocking.push({ kind: "PRICE_MISSING", instrument_id: p.instrument_id }); continue; }
    if (D(pr.price).sign() <= 0) { blocking.push({ kind: "PRICE_ZERO", instrument_id: p.instrument_id }); continue; }
    const age = daysBetween(pr.observed_at, asOf);
    if (age > policy.prices.maxAgeDays) (policy.prices.staleIsBlocking ? blocking : warnings).push({ kind: "PRICE_STALE", instrument_id: p.instrument_id, age_days: age });
    if (pr.quality && pr.quality !== "OK") warnings.push({ kind: "PRICE_QUALITY", instrument_id: p.instrument_id, quality: pr.quality });
    if (pr.price_type && !["OFFICIAL_CLOSE", "EVALUATED", "NAV"].includes(pr.price_type)) warnings.push({ kind: "PRICE_NOT_OFFICIAL", instrument_id: p.instrument_id, price_type: pr.price_type });
    const mv = D(p.quantity).mul(pr.price).mul(p.multiplier ?? 1);
    C.securities = C.securities.add(add("securities", p.instrument_id, mv, pr.currency || p.currency, { quantity: D(p.quantity).toString(), price: D(pr.price).toString(), price_type: pr.price_type || null, price_date: pr.observed_at }));
  }
  for (const d of input.derivatives || []) {
    if (d.fair_value == null) { blocking.push({ kind: "DERIVATIVE_MARK_MISSING", instrument_id: d.instrument_id }); continue; }
    const age = d.observed_at ? daysBetween(d.observed_at, asOf) : 0;
    if (age > policy.prices.maxAgeDays) blocking.push({ kind: "DERIVATIVE_MARK_STALE", instrument_id: d.instrument_id, age_days: age });
    if (d.source === "MODEL" && !policy.derivatives.theoreticalAsOfficial) warnings.push({ kind: "DERIVATIVE_MODEL_MARK", instrument_id: d.instrument_id });
    C.derivative_fair_value = C.derivative_fair_value.add(add("derivative_fair_value", d.instrument_id, d.fair_value, d.currency, { source: d.source || null }));
  }
  for (const k of ["receivables", "accrued_income", "other_assets", "payables", "accrued_expenses", "other_liabilities"])
    for (const x of input[k] || []) C[k] = C[k].add(add(k, x.memo || k, x.amount, x.currency));

  const assets = C.cash.add(C.margin_collateral).add(C.securities).add(C.derivative_fair_value).add(C.receivables).add(C.accrued_income).add(C.other_assets);
  const liabilities = C.payables.add(C.accrued_expenses).add(C.other_liabilities);
  const nav = assets.sub(liabilities);
  const units = input.units != null ? D(input.units) : null;
  return {
    version: NAV_VERSION, as_of: asOf, base_currency: base, nav: nav.toString(2), assets: assets.toString(2), liabilities: liabilities.toString(2),
    nav_per_unit: units && !units.isZero() ? nav.div(units).round(4).toString(4) : null, units: units ? units.toString() : null,
    components: Object.fromEntries(Object.entries(C).map(([k, v]) => [k, v.toString(2)])), lines,
    fx_used: Object.fromEntries(Object.entries(fxUsed).map(([k, v]) => [k, { rate: v.rate.toString(), source: v.source, observation_id: v.observation_id, observed_at: v.observed_at }])),
    blocking, warnings, status: blocking.length ? "BLOCKED" : "CALCULATED",
  };
}

/** NAV bridge: opening NAV + external flows + investment result = closing NAV, with the result split and any unexplained remainder shown. */
export function navBridge({ opening, closing, subscriptions = "0", redemptions = "0", realised = "0", unrealised = "0", income = "0", expenses = "0", fx = "0", other = "0" }) {
  const flows = D(subscriptions).sub(redemptions), result = D(closing).sub(opening).sub(flows);
  const parts = { realised: D(realised), unrealised: D(unrealised), income: D(income), expenses: D(expenses).neg().abs().neg(), fx: D(fx), other: D(other) };
  const explained = sum(Object.values(parts)), unexplained = result.sub(explained);
  return { opening: D(opening).toString(2), subscriptions: D(subscriptions).toString(2), redemptions: D(redemptions).toString(2), net_flows: flows.toString(2), investment_result: result.toString(2),
    components: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, v.toString(2)])), unexplained: unexplained.toString(2), closing: D(closing).toString(2) };
}

/** Compare with the prior approved NAV net of flows; warn above the movement threshold. */
export function movementCheck(prevNav, nav, netFlows = "0", policy = POLICY) {
  if (!prevNav || D(prevNav).isZero()) return null;
  const pct = D(nav).sub(prevNav).sub(netFlows).div(prevNav).mul(100);
  return pct.abs().gt(policy.nav.movementWarnPct) ? { kind: "NAV_MOVEMENT", move_pct: pct.toString(2), threshold_pct: String(policy.nav.movementWarnPct) } : null;
}

// ------------------------------------------------------------------ run lifecycle
export const NAV_STATES = ["CALCULATED", "BLOCKED", "PENDING_APPROVAL", "APPROVED", "REJECTED", "SUPERSEDED"];
export function newNavRun({ id, portfolio_id, as_of, requested_by, watermark, result, restates_run_id = null, restatement_reason = null }) {
  return { id, portfolio_id, as_of, requested_by, watermark, restates_run_id, restatement_reason, status: result.status, nav: result.nav, calc_version: NAV_VERSION, policy_version: POLICY.version, provisional: false, result };
}
/** Material reconciliation breaks leave the NAV provisional rather than blocking it (blueprint 8.2 step 47). */
export function markProvisional(run, breaks, policy = POLICY) {
  return { ...run, provisional: breaks >= policy.nav.materialReconBreaks };
}
export function submitForApproval(run) {
  if (run.status !== "CALCULATED") throw new NavError("NOT_SUBMITTABLE", `a ${run.status} NAV run cannot be submitted`);
  return { ...run, status: "PENDING_APPROVAL" };
}
/** Maker-checker: the approver must differ from the requester. Approval freezes the run; it is never edited again. */
export function approveRun(run, approverId, policy = POLICY) {
  if (run.status !== "PENDING_APPROVAL") throw new NavError("NOT_PENDING", `a ${run.status} NAV run cannot be approved`);
  if (policy.approval.makerChecker && !policy.approval.selfApproval && approverId === run.requested_by) throw new NavError("SELF_APPROVAL", "the person who requested a NAV run cannot approve it");
  return { ...run, status: "APPROVED", approved_by: approverId };
}
/** A restatement is a NEW run linked to the old one. The old approved run stays exactly as it was (marked superseded only in a separate link row). */
export function planRestatement(oldRun, { reason, requestedBy }) {
  if (oldRun.status !== "APPROVED") throw new NavError("NOT_APPROVED", "only an approved NAV can be restated");
  if (!reason) throw new NavError("REASON_REQUIRED", "a restatement needs a reason");
  return { restates_run_id: oldRun.id, restatement_reason: reason, requested_by: requestedBy, portfolio_id: oldRun.portfolio_id, as_of: oldRun.as_of, affected: ["performance", "risk", "reports"] };
}
