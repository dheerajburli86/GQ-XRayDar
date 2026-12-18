// Futures and options (blueprint section 10). Notional is exposure, never NAV. Marks follow the policy mark source; model prices are labelled.
import { D, ZERO } from "./dec.js";
import { POLICY } from "./defaults.js";

export class DerivError extends Error { constructor(code, message) { super(message); this.code = code; } }

export function validateContract(c, _calendar = null) {
  const e = [];
  if (!["FUT", "CALL", "PUT"].includes(c.kind)) e.push("kind must be FUT, CALL or PUT");
  if (!c.underlying_id) e.push("underlying_id is required");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(c.expiry || "")) e.push("expiry must be an ISO date");
  try { if (D(c.lot_size).sign() <= 0) e.push("lot_size must be positive"); if (D(c.multiplier ?? 1).sign() <= 0) e.push("multiplier must be positive"); } catch { e.push("lot_size / multiplier not numeric"); }
  if (c.kind !== "FUT") { try { if (D(c.strike).sign() <= 0) e.push("an option needs a positive strike"); } catch { e.push("strike not numeric"); } if (!["CASH", "PHYSICAL"].includes(c.settlement)) e.push("settlement must be CASH or PHYSICAL"); }
  return e;
}
export const notional = (qty, price, c) => D(qty).abs().mul(price).mul(c.multiplier ?? 1);

/** Futures daily variation margin = (settle_t - settle_{t-1}) x signed quantity x multiplier. Opening trade day uses the trade price as the prior mark. */
export function variationMargin({ quantity, prevMark, mark, multiplier = 1 }) { return D(mark).sub(prevMark).mul(quantity).mul(multiplier); }

/** Realised P&L when closing `closeQty` of a position opened at `avgPrice`. quantity sign gives direction. */
export function futuresRealised({ positionQty, closeQty, avgPrice, closePrice, multiplier = 1 }) {
  const dir = D(positionQty).sign() >= 0 ? 1 : -1;
  return D(closePrice).sub(avgPrice).mul(closeQty).mul(multiplier).mul(dir);
}

// --- Black-Scholes / Black-76 (fair value is a MODEL mark, labelled; the official mark wins under the default policy)
const N = (x) => { const b = [0.319381530, -0.356563782, 1.781477937, -1.821255978, 1.330274429], t = 1 / (1 + 0.2316419 * Math.abs(x)); const poly = t * (b[0] + t * (b[1] + t * (b[2] + t * (b[3] + t * b[4])))); const v = 1 - (Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI)) * poly; return x >= 0 ? v : 1 - v; };
const n = (x) => Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI);
export function bs({ type, S, K, T, r = 0, q = 0, sigma }) {
  const call = type === "CALL";
  if (T <= 0 || sigma <= 0) { const iv = call ? Math.max(S - K, 0) : Math.max(K - S, 0); return { price: iv, delta: iv > 0 ? (call ? 1 : -1) : 0, gamma: 0, vega: 0, theta: 0, rho: 0, model: "INTRINSIC" }; }
  const sq = sigma * Math.sqrt(T), d1 = (Math.log(S / K) + (r - q + (sigma * sigma) / 2) * T) / sq, d2 = d1 - sq, df = Math.exp(-r * T), dq = Math.exp(-q * T);
  const price = call ? S * dq * N(d1) - K * df * N(d2) : K * df * N(-d2) - S * dq * N(-d1);
  return { price, delta: call ? dq * N(d1) : dq * (N(d1) - 1), gamma: (dq * n(d1)) / (S * sq), vega: S * dq * n(d1) * Math.sqrt(T) / 100,
    theta: ((-(S * dq * n(d1) * sigma) / (2 * Math.sqrt(T))) - (call ? 1 : -1) * r * K * df * N(call ? d2 : -d2) + (call ? 1 : -1) * q * S * dq * N(call ? d1 : -d1)) / 365,
    rho: (call ? 1 : -1) * K * T * df * N(call ? d2 : -d2) / 100, model: "BLACK_SCHOLES" };
}
/** Implied volatility by bisection; null when the price is outside no-arbitrage bounds. */
export function impliedVol({ type, S, K, T, r = 0, q = 0, price }) {
  let lo = 1e-4, hi = 5; const f = (s) => bs({ type, S, K, T, r, q, sigma: s }).price - price;
  if (f(lo) > 0 || f(hi) < 0) return null;
  for (let i = 0; i < 100; i++) { const m = (lo + hi) / 2; if (f(m) > 0) hi = m; else lo = m; }
  return (lo + hi) / 2;
}

/** The mark used for valuation: official settlement first (policy), model only when allowed and clearly labelled. */
export function chooseMark({ official, model }, policy = POLICY) {
  if (official != null) return { price: D(official).toString(), source: "OFFICIAL_SETTLEMENT" };
  if (model != null && policy.derivatives.theoreticalAsOfficial) return { price: D(model).toString(), source: "MODEL" };
  return { price: null, source: "MISSING", reason: model != null ? "model price is not official under the policy" : "no mark" };
}

/** Expiry outcome. Options: intrinsic at the settlement price; cash settled pays/receives intrinsic x qty x multiplier, physical creates an underlying trade. */
export function expiryOutcome(c, { quantity, settlePrice }) {
  const q = D(quantity), mult = c.multiplier ?? 1;
  if (c.kind === "FUT") return { action: "CLOSE_AT_SETTLEMENT", price: D(settlePrice).toString() };
  const intrinsic = c.kind === "CALL" ? D(settlePrice).sub(c.strike).max(0) : D(c.strike).sub(settlePrice).max(0);
  if (intrinsic.isZero()) return { action: "EXPIRE_WORTHLESS", cash: "0" };
  if (c.settlement === "CASH") return { action: "CASH_SETTLE", cash: intrinsic.mul(q).mul(mult).toString() };
  const longSide = q.sign() >= 0, dir = (c.kind === "CALL") === longSide ? "BUY" : "SELL";
  return { action: "PHYSICAL_ASSIGNMENT", underlying_trade: { side: dir, quantity: q.abs().mul(c.lot_size ?? 1).toString(), price: D(c.strike).toString() } };
}

/** Option payoff at expiry per position (for the P&L chart). */
export function payoff(c, quantity, premium, spots) {
  return spots.map((s) => { const iv = c.kind === "CALL" ? Math.max(s - Number(c.strike), 0) : Math.max(Number(c.strike) - s, 0); return { spot: s, pnl: (iv - Number(premium)) * Number(quantity) * Number(c.multiplier ?? 1) }; });
}

/** Margin: broker-reported figure when we have it; the estimate (not SPAN) only as a labelled fallback. */
export function marginView({ brokerMargin, estimate, collateral }) {
  const used = brokerMargin != null ? { amount: D(brokerMargin), source: "BROKER_STATEMENT" } : estimate != null ? { amount: D(estimate), source: "ESTIMATE_NOT_SPAN" } : { amount: null, source: "MISSING" };
  const col = D(collateral || 0);
  return { required: used.amount ? used.amount.toString(2) : null, source: used.source, collateral: col.toString(2), shortfall: used.amount && used.amount.gt(col) ? used.amount.sub(col).toString(2) : "0.00", alert: !!(used.amount && used.amount.gt(col)) };
}
