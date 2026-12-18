// Canonical transactions: lifecycle, validation catalogue, duplicate keys (blueprint sections 3.1 - 3.3).
// Server-side only (uses node:crypto). All amounts are decimal STRINGS; arithmetic goes through Dec.
import crypto from "node:crypto";
import { D, ZERO, sum, currencyDp } from "./dec.js";
import { isIso, daysBetween } from "./calendar.js";
import { CHARGE_TYPES, POLICY } from "./defaults.js";

export const TXN_TYPES = ["BUY", "SELL", "DEPOSIT", "WITHDRAWAL", "DIVIDEND", "INTEREST", "FEE", "TAX", "FX_CONVERSION", "TRANSFER_INTERNAL", "TRANSFER_PORTFOLIO", "CORPORATE_ACTION", "JOURNAL"];
export const TRADE_TYPES = ["BUY", "SELL"];
export const CASH_TYPES = ["DEPOSIT", "WITHDRAWAL", "DIVIDEND", "INTEREST", "FEE", "TAX"];

// ---------------------------------------------------------------- state machine (section 3 table)
export const TXN_STATES = ["RECEIVED", "NORMALIZED", "VALIDATED", "PENDING_APPROVAL", "APPROVED", "POSTING", "POSTED", "POSTING_FAILED", "REJECTED", "CANCELLED", "REVERSED"];
export const TRANSITIONS = {
  RECEIVED: ["NORMALIZED", "REJECTED"],
  NORMALIZED: ["VALIDATED", "REJECTED"],
  VALIDATED: ["PENDING_APPROVAL", "REJECTED"],
  PENDING_APPROVAL: ["APPROVED", "REJECTED"],
  APPROVED: ["POSTING", "CANCELLED"],
  POSTING: ["POSTED", "POSTING_FAILED"],
  POSTED: ["REVERSED"], // only through a linked reversal
  POSTING_FAILED: ["POSTING", "REJECTED"],
  REJECTED: [], CANCELLED: [], REVERSED: [],
};
export const canTransition = (from, to) => (TRANSITIONS[from] || []).includes(to);
export function assertTransition(from, to) {
  if (!canTransition(from, to)) { const e = new Error(`transaction cannot move from ${from} to ${to}`); e.code = "BAD_TRANSITION"; throw e; }
}

// ---------------------------------------------------------------- idempotency and duplicates (section 3.2)
const canon = (x) => { try { return D(x).toString(); } catch { return String(x ?? ""); } };
export function fingerprint(t) {
  const parts = [t.portfolio_id, t.account_id, t.trade_date, t.instrument_id || "", t.transaction_type, canon(t.quantity ?? ""), canon(t.price ?? ""), canon(t.gross_amount ?? t.amount ?? ""), t.price_currency || t.currency || "", t.source_row ?? ""];
  return crypto.createHash("sha256").update(parts.join("|")).digest("hex");
}
/** Preferred key: source system + broker account + broker transaction id. With no stable source id, the fingerprint. */
export function idempotencyKeyOf(t) {
  if (t.idempotency_key) return String(t.idempotency_key);
  if (t.source_transaction_id) return `${t.source_system || "MANUAL"}:${t.account_id}:${t.source_transaction_id}`;
  return `FP:${fingerprint(t)}`;
}

// ---------------------------------------------------------------- validation catalogue (section 3.3)
const err = (code, field, message) => ({ code, field, message });
const DEC_MAX_DP = { quantity: 8, price: 8, gross_amount: 4, amount: 4 };

function decimalField(t, f, out, { positive = true, required = true } = {}) {
  const v = t[f];
  if (v == null || v === "") { if (required) out.errors.push(err("MISSING_FIELD", f, `${f} is required`)); return null; }
  if (typeof v !== "string" && typeof v !== "number") { out.errors.push(err("BAD_DECIMAL", f, `${f} must be a decimal string`)); return null; }
  let d;
  try { d = D(v); } catch { out.errors.push(err("BAD_DECIMAL", f, `${f} is not a number`)); return null; }
  const text = String(v).replace(/^[+-]/, ""), dp = (text.split(".")[1] || "").replace(/0+$/, "").length;
  if (DEC_MAX_DP[f] != null && dp > DEC_MAX_DP[f]) out.errors.push(err("PRECISION", f, `${f} has more than ${DEC_MAX_DP[f]} decimals`));
  if (positive && d.sign() <= 0) out.errors.push(err("NOT_POSITIVE", f, `${f} must be greater than zero`));
  return d;
}

export function chargesTotal(charges) {
  return sum((charges || []).map((c) => D(c.amount)));
}

/**
 * Validate one canonical transaction. ctx: { portfolio, account, toAccount, instrument, instrumentMatches, calendar,
 * currencies:Set, tolerance, settlementRule, policy }. Returns { errors, warnings, exception } where `exception` names a
 * route to the exception queue (ambiguous instrument) instead of a plain rejection.
 */
export function validateTransaction(t, ctx = {}) {
  const out = { errors: [], warnings: [], exception: null };
  const pol = ctx.policy || POLICY, tol = ctx.tolerance || pol.tolerance;
  const type = t.transaction_type;
  if (!TXN_TYPES.includes(type)) { out.errors.push(err("BAD_TYPE", "transaction_type", `unknown transaction type ${type}`)); return out; }

  // scope: portfolio and account
  if (!t.portfolio_id) out.errors.push(err("MISSING_FIELD", "portfolio_id", "portfolio_id is required"));
  else if (!ctx.portfolio) out.errors.push(err("PORTFOLIO_UNKNOWN", "portfolio_id", "portfolio not found"));
  else if (ctx.portfolio.status !== "ACTIVE") out.errors.push(err("PORTFOLIO_INACTIVE", "portfolio_id", "portfolio is not active"));
  if (!t.account_id) out.errors.push(err("MISSING_FIELD", "account_id", "account_id is required"));
  else if (!ctx.account) out.errors.push(err("ACCOUNT_UNKNOWN", "account_id", "account not found"));
  else {
    if (ctx.account.status !== "ACTIVE") out.errors.push(err("ACCOUNT_INACTIVE", "account_id", "account is not active"));
    if (t.portfolio_id && ctx.account.portfolio_id !== t.portfolio_id) out.errors.push(err("ACCOUNT_NOT_LINKED", "account_id", "account does not belong to this portfolio"));
  }

  // currency
  const ccy = t.price_currency || t.currency;
  const checkCcy = (c, f) => {
    if (!c) { out.errors.push(err("MISSING_FIELD", f, `${f} is required`)); return; }
    if (!/^[A-Z]{3}$/.test(c) || (ctx.currencies && !ctx.currencies.has(c))) out.errors.push(err("CURRENCY_UNKNOWN", f, `unknown currency ${c}`));
  };

  // dates
  if (!isIso(t.trade_date)) out.errors.push(err("BAD_DATE", "trade_date", "trade_date must be an ISO date (YYYY-MM-DD)"));
  if (t.settlement_date != null) {
    if (!isIso(t.settlement_date)) out.errors.push(err("BAD_DATE", "settlement_date", "settlement_date must be an ISO date"));
    else if (isIso(t.trade_date)) {
      if (daysBetween(t.trade_date, t.settlement_date) < 0) out.errors.push(err("SETTLE_BEFORE_TRADE", "settlement_date", "settlement date is before the trade date"));
      if (ctx.calendar && !ctx.calendar.isBusinessDay(t.settlement_date)) out.warnings.push(err("SETTLE_NOT_BUSINESS_DAY", "settlement_date", "settlement date is a weekend or market holiday"));
      else if (ctx.settlementRule && ctx.calendar) {
        const n = ctx.calendar.addBusinessDays(t.trade_date, ctx.settlementRule.days ?? 2);
        if (n !== t.settlement_date) out.warnings.push(err("SETTLE_UNUSUAL", "settlement_date", `settlement date differs from the market convention (${n})`));
      }
    }
  }

  if (TRADE_TYPES.includes(type)) {
    if (!t.instrument_id) out.errors.push(err("MISSING_FIELD", "instrument_id", "instrument_id is required"));
    else if ((ctx.instrumentMatches || []).length > 1) { out.errors.push(err("INSTRUMENT_AMBIGUOUS", "instrument_id", "more than one instrument matches")); out.exception = "INSTRUMENT_AMBIGUOUS"; }
    else if (!ctx.instrument) out.errors.push(err("INSTRUMENT_UNKNOWN", "instrument_id", "instrument not found"));
    else if (ctx.instrument.status && ctx.instrument.status !== "ACTIVE") out.errors.push(err("INSTRUMENT_INACTIVE", "instrument_id", "instrument is not active"));
    checkCcy(ccy, "price_currency");
    const qty = decimalField(t, "quantity", out), price = decimalField(t, "price", out), gross = decimalField(t, "gross_amount", out);
    for (const [i, c] of (t.charges || []).entries()) {
      if (!CHARGE_TYPES.includes(c.type)) out.errors.push(err("BAD_CHARGE", `charges[${i}].type`, `unknown charge type ${c.type}`));
      try { if (D(c.amount).sign() < 0) out.errors.push(err("BAD_CHARGE", `charges[${i}].amount`, "a charge cannot be negative")); } catch { out.errors.push(err("BAD_DECIMAL", `charges[${i}].amount`, "charge amount is not a number")); }
      if (c.currency && ccy && c.currency !== ccy) out.errors.push(err("CHARGE_CURRENCY", `charges[${i}].currency`, "charge currency differs from the trade currency; convert it first"));
    }
    if (ctx.instrument && qty && ctx.instrument.lot_size && ctx.instrument.kind && ["FUT", "OPT"].includes(ctx.instrument.kind)) {
      if (!qty.div(ctx.instrument.lot_size).eq(qty.div(ctx.instrument.lot_size).round(0))) out.errors.push(err("LOT_SIZE", "quantity", `quantity must be a multiple of the lot size ${ctx.instrument.lot_size}`));
    }
    if (qty && price && gross) {
      const mult = D(ctx.instrument?.multiplier ?? 1);
      const expected = qty.mul(price).mul(mult);
      const diff = expected.sub(gross).abs();
      const allowed = D(tol.grossAbs).max(gross.abs().mul(D(tol.grossRelBps)).div(10000));
      if (diff.gt(allowed)) out.errors.push(err("ARITH_GROSS", "gross_amount", `quantity x price x multiplier is ${expected.toString(2)} but gross_amount is ${gross.toString(2)}`));
      if (t.net_amount != null && t.net_amount !== "") {
        let net; try { net = D(t.net_amount); } catch { net = null; }
        if (!net) out.errors.push(err("BAD_DECIMAL", "net_amount", "net_amount is not a number"));
        else {
          const ch = chargesTotal(t.charges), exp = type === "BUY" ? gross.add(ch) : gross.sub(ch);
          if (exp.sub(net).abs().gt(allowed)) out.errors.push(err("ARITH_NET", "net_amount", `gross and charges give ${exp.toString(2)} but net_amount is ${net.toString(2)}`));
        }
      }
    }
  } else if (CASH_TYPES.includes(type)) {
    decimalField(t, "amount", out); checkCcy(t.currency, "currency");
  } else if (type === "FX_CONVERSION") {
    const sell = decimalField(t, "sell_amount", out), buy = decimalField(t, "buy_amount", out), rate = decimalField(t, "rate", out);
    checkCcy(t.sell_currency, "sell_currency"); checkCcy(t.buy_currency, "buy_currency");
    if (t.sell_currency && t.sell_currency === t.buy_currency) out.errors.push(err("FX_SAME_CURRENCY", "buy_currency", "an FX conversion needs two different currencies"));
    if (sell && buy && rate && t.sell_currency && t.buy_currency) {
      // rate = units of the buy currency per ONE unit of the sell currency (e.g. sell USD 10,000 at 86.00 -> INR 860,000)
      const exp = sell.mul(rate).round(currencyDp(t.buy_currency));
      const allowed = D(tol.grossAbs).max(buy.abs().mul(D(tol.grossRelBps)).div(10000));
      if (exp.sub(buy).abs().gt(allowed)) out.errors.push(err("ARITH_FX", "buy_amount", `sell amount x rate is ${exp.toString(2)} but buy_amount is ${buy.toString(2)}`));
    }
  } else if (type === "TRANSFER_INTERNAL") {
    decimalField(t, "amount", out); checkCcy(t.currency, "currency");
    if (!t.to_account_id) out.errors.push(err("MISSING_FIELD", "to_account_id", "to_account_id is required"));
    else if (t.to_account_id === t.account_id) out.errors.push(err("TRANSFER_SAME_ACCOUNT", "to_account_id", "source and destination account are the same"));
    else if (!ctx.toAccount) out.errors.push(err("ACCOUNT_UNKNOWN", "to_account_id", "destination account not found"));
    else if (ctx.toAccount.portfolio_id !== t.portfolio_id) out.errors.push(err("ACCOUNT_NOT_LINKED", "to_account_id", "an internal transfer must stay inside one portfolio"));
  } else if (type === "TRANSFER_PORTFOLIO") {
    decimalField(t, "amount", out); checkCcy(t.currency, "currency");
    if (!t.to_portfolio_id || !t.to_account_id) out.errors.push(err("MISSING_FIELD", "to_portfolio_id", "to_portfolio_id and to_account_id are required"));
    else if (t.to_portfolio_id === t.portfolio_id) out.errors.push(err("TRANSFER_SAME_PORTFOLIO", "to_portfolio_id", "use an internal transfer inside one portfolio"));
    else if (!ctx.toAccount || ctx.toAccount.portfolio_id !== t.to_portfolio_id) out.errors.push(err("ACCOUNT_NOT_LINKED", "to_account_id", "destination account does not belong to the destination portfolio"));
  } else if (type === "CORPORATE_ACTION") {
    if (!t.corporate_action_id) out.errors.push(err("MISSING_FIELD", "corporate_action_id", "corporate_action_id is required"));
  } else if (type === "JOURNAL") {
    if (!Array.isArray(t.lines) || t.lines.length < 2) out.errors.push(err("MISSING_FIELD", "lines", "a manual journal needs at least two lines"));
    if (!t.reason) out.errors.push(err("MISSING_FIELD", "reason", "a manual journal needs a reason"));
  }
  return out;
}

/** Raw source values are kept; this only maps a broker row onto the canonical field names. `mapping` = { canonicalField: sourceColumn | fn(row) }. */
export function normalizeRow(row, mapping, signRule = null) {
  const t = {};
  for (const [k, src] of Object.entries(mapping || {})) t[k] = typeof src === "function" ? src(row) : row[src];
  t.raw = row;
  if (signRule) signRule(t, row);
  return t;
}
export const EMPTY = ZERO;
