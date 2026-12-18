// Double-entry ledger: posting matrix, balance checks, reversal, period locks (blueprint section 4).
// Pure functions. The service persists what these return; nothing here touches a database.
// A journal line is { account_code, side: "D"|"C", amount, currency, fx_rate, fx_source, base_amount, cash_account_id?, instrument_id?, memo? }
// where amount is the positive native amount and base_amount the positive functional-currency amount.
import { D, ZERO, sum, money, currencyDp } from "./dec.js";
import { ACCOUNT, CHARGE_ACCOUNT, POLICY } from "./defaults.js";
import { TRADE_TYPES, chargesTotal } from "./txn.js";

export class LedgerError extends Error { constructor(code, message) { super(message); this.code = code; } }

/**
 * Build one line. `base` (a Dec / string) overrides native x fx - used where the carrying amount is known (cost relieved).
 * Negative amounts are not allowed: flip the side instead.
 */
export function line(code, side, amount, currency, { fx, base = null, cash = null, instrument = null, memo = null, baseCurrency = POLICY.baseCurrency } = {}) {
  if (!ACCOUNT[code]) throw new LedgerError("UNKNOWN_ACCOUNT", `account ${code} is not in the chart of accounts`);
  if (side !== "D" && side !== "C") throw new LedgerError("BAD_SIDE", `side must be D or C, got ${side}`);
  const a = money(amount, currency); // posting boundary: native amounts are rounded to the currency's minor unit here and only here
  if (a.sign() < 0) throw new LedgerError("NEGATIVE_AMOUNT", "a journal line amount cannot be negative");
  const rate = currency === baseCurrency ? D(1) : D(fx?.rate ?? fx ?? (() => { throw new LedgerError("FX_MISSING", `no FX rate for ${currency}`); })());
  const baseAmt = base != null ? D(base) : money(a.mul(rate), baseCurrency);
  const dim = ACCOUNT[code].dim;
  if (dim === "cash_account_id" && !cash) throw new LedgerError("DIMENSION_MISSING", `account ${code} needs a cash_account_id`);
  if (dim === "instrument_id" && !instrument) throw new LedgerError("DIMENSION_MISSING", `account ${code} needs an instrument_id`);
  return {
    account_code: code, side, amount: a.toString(currencyDp(currency)), currency,
    fx_rate: rate.toString(), fx_source: currency === baseCurrency ? "BASE" : (fx?.source || "UNKNOWN"),
    base_amount: baseAmt.toString(currencyDp(baseCurrency)), cash_account_id: cash, instrument_id: instrument, memo,
  };
}

export function totals(lines) {
  let d = ZERO, c = ZERO;
  for (const l of lines) (l.side === "D" ? (d = d.add(l.base_amount)) : (c = c.add(l.base_amount)));
  return { debit: d, credit: c, diff: d.sub(c) };
}

/**
 * Enforce "every journal balances" under the functional currency. A difference of at most `toleranceMinor` base minor units
 * (FX rounding) is booked to 5900 Rounding Difference; anything bigger is an error and nothing posts.
 */
export function balanceJournal(lines, { baseCurrency = POLICY.baseCurrency, toleranceMinor = POLICY.accounting.roundingToleranceMinorUnits } = {}) {
  if (!lines.length) throw new LedgerError("EMPTY_JOURNAL", "a journal needs at least one line");
  const { diff } = totals(lines);
  if (diff.isZero()) return lines;
  const dp = currencyDp(baseCurrency), tol = D(toleranceMinor).div(10 ** dp);
  if (diff.abs().gt(tol)) throw new LedgerError("UNBALANCED", `journal is out of balance by ${diff.toString(dp)}`);
  // diff > 0: debits exceed credits, so credit the rounding account (and vice versa)
  const fix = line("5900", diff.sign() > 0 ? "C" : "D", diff.abs(), baseCurrency, { memo: "rounding", baseCurrency });
  return [...lines, fix];
}

export function validateLines(lines) {
  const problems = [];
  for (const [i, l] of lines.entries()) {
    const a = ACCOUNT[l.account_code];
    if (!a) { problems.push(`line ${i + 1}: unknown account ${l.account_code}`); continue; }
    if (l.side !== "D" && l.side !== "C") problems.push(`line ${i + 1}: side must be D or C`);
    try { if (D(l.amount).sign() < 0 || D(l.base_amount).sign() < 0) problems.push(`line ${i + 1}: negative amount`); } catch { problems.push(`line ${i + 1}: amount is not a number`); }
    if (a.dim === "cash_account_id" && !l.cash_account_id) problems.push(`line ${i + 1}: ${l.account_code} needs a cash account`);
    if (a.dim === "instrument_id" && !l.instrument_id) problems.push(`line ${i + 1}: ${l.account_code} needs an instrument`);
  }
  return problems;
}

/** Linked reversal: same amounts, opposite sides. The original is never touched. */
export function reverseLines(lines, memo = "reversal") {
  return lines.map((l) => ({ ...l, side: l.side === "D" ? "C" : "D", memo: `${memo}${l.memo ? ": " + l.memo : ""}` }));
}

// ------------------------------------------------------------------ periods (section 4.1 and 14.1)
export const PERIOD_STATES = ["OPEN", "CLOSED", "LOCKED"];
export function periodFor(date, periods = []) { return periods.find((p) => date >= p.start_date && date <= p.end_date) || null; }
/** Throws PERIOD_LOCKED when the business date falls in a closed or locked period. A reopened period is OPEN again. */
export function assertPostable(date, periods = []) {
  const p = periodFor(date, periods);
  if (p && p.status !== "OPEN") throw new LedgerError("PERIOD_LOCKED", `accounting period ${p.start_date} to ${p.end_date} is ${p.status}; use a controlled reopen or post in the next open period`);
  return p;
}

// ------------------------------------------------------------------ the posting matrix

/**
 * Transaction -> journals. ctx = {
 *   baseCurrency, fx: (ccy) => ({rate, source}),            // reference rate to base on the relevant date
 *   cashAccountId, toCashAccountId, instrumentId,
 *   costRelieved: { native, base, fxCostBase } for a SELL,    // from the lots engine
 *   valuationAdjRelease: signed base amount of 1290 to release for the lots sold,
 *   policy }
 * Returns [{ event_type, business_date, portfolio_id, lines }]. A buy / sell returns two journals: TRADE and SETTLEMENT.
 */
export function postingMatrix(t, ctx) {
  const pol = ctx.policy || POLICY, base = ctx.baseCurrency || pol.baseCurrency;
  const fxOf = (ccy) => (ccy === base ? { rate: 1, source: "BASE" } : ctx.fx(ccy));
  const L = (code, side, amt, ccy, o = {}) => line(code, side, amt, ccy, { fx: fxOf(ccy), baseCurrency: base, ...o });
  const type = t.transaction_type;
  const tradeDate = t.trade_date, settle = t.settlement_date || t.trade_date;

  if (TRADE_TYPES.includes(type)) {
    const ccy = t.price_currency, inst = ctx.instrumentId, cash = ctx.cashAccountId;
    const gross = D(t.gross_amount), charges = (t.charges || []).map((c) => ({ ...c, amount: D(c.amount) })), chargeSum = chargesTotal(t.charges);
    if (type === "BUY") {
      const cap = pol.accounting.capitaliseBuyCosts, q = D(t.quantity), cov = ctx.cover; // cover = {quantity, liabNative, liabBase}: shorts closed by this purchase
      const covQ = cov ? D(cov.quantity) : ZERO, longQ = q.sub(covQ);
      const part = (x, portion) => (q.isZero() ? ZERO : x.mul(portion).div(q));
      const lines = [], pay = gross.add(chargeSum);
      const longGross = part(gross, longQ), longCharges = part(chargeSum, longQ), covGross = gross.sub(longGross), covCharges = chargeSum.sub(longCharges);
      if (longQ.sign() > 0) lines.push(L("1200", "D", cap ? longGross.add(longCharges) : longGross, ccy, { instrument: inst, memo: "purchase at cost" }));
      if (!cap) for (const c of charges) if (c.amount.sign() > 0) lines.push(L(CHARGE_ACCOUNT[c.type] || "5100", "D", c.amount, ccy, { memo: c.type }));
      if (covQ.sign() > 0) {
        const fxNow = D(fxOf(ccy).rate), coverCostNative = cap ? covGross.add(covCharges) : covGross, coverCostBase = money(coverCostNative.mul(fxNow), base), liabBase = D(cov.liabBase), liabNative = D(cov.liabNative);
        const secPnl = money(liabNative.sub(coverCostNative).mul(fxNow), base), fxPnl = liabBase.sub(coverCostBase).sub(secPnl);
        lines.push(L("2600", "D", liabNative, ccy, { instrument: inst, base: liabBase, memo: "short position closed" }));
        if (!secPnl.isZero()) lines.push(L("6100", secPnl.sign() > 0 ? "C" : "D", secPnl.abs(), base, { instrument: inst, memo: "realised P&L on closing a short" }));
        if (!fxPnl.isZero()) lines.push(L("6200", fxPnl.sign() > 0 ? "C" : "D", fxPnl.abs(), base, { memo: "realised FX on closing a short" }));
      }
      lines.push(L("2100", "C", pay, ccy, { instrument: inst, memo: "payable to broker" }));
      const trade = { event_type: "TRADE", business_date: tradeDate, portfolio_id: t.portfolio_id, lines: balanceJournal(lines, { baseCurrency: base }) };
      // settlement: the payable is cleared at the carrying (trade-date) base amount; the cash leaves at the settlement-date rate, the difference is realised FX
      const payBase = trade.lines.filter((l) => l.account_code === "2100").reduce((a, l) => a.add(l.base_amount), ZERO);
      const cashLine = L("1100", "C", pay, ccy, { cash, memo: "settlement" });
      const sl = [L("2100", "D", pay, ccy, { instrument: inst, base: payBase, memo: "clear payable" }), cashLine];
      const fxd = payBase.sub(D(cashLine.base_amount));
      if (!fxd.isZero()) sl.push(L("6200", fxd.sign() > 0 ? "C" : "D", fxd.abs(), base, { memo: "FX between trade and settlement date" }));
      return [trade, { event_type: "SETTLEMENT", business_date: settle, portfolio_id: t.portfolio_id, lines: balanceJournal(sl, { baseCurrency: base }) }];
    }
    // SELL: costs reduce proceeds; realised P&L = net proceeds - cost relieved, split into security and FX parts
    const net = gross.sub(chargeSum), cr = ctx.costRelieved;
    if (!cr) throw new LedgerError("COST_MISSING", "a sale needs the cost relieved from the lots engine");
    // a sale beyond holdings opens a short: its share of the net proceeds is a liability until the short is bought back
    const sq = ctx.shortQuantity ? D(ctx.shortQuantity) : ZERO, qAll = D(t.quantity), netShort = sq.sign() > 0 && !qAll.isZero() ? net.mul(sq).div(qAll) : ZERO, netLong = net.sub(netShort);
    const fxNow = D(fxOf(ccy).rate), netBase = money(netLong.mul(fxNow), base), costBase = D(cr.base), costNative = D(cr.native);
    const secPnl = money(netLong.sub(costNative).mul(fxNow), base), totalPnl = netBase.sub(costBase), fxPnl = totalPnl.sub(secPnl);
    const lines = [L("1400", "D", net, ccy, { instrument: inst, memo: "sale proceeds receivable" })];
    if (costNative.sign() > 0 || netLong.sign() > 0) lines.push(L("1200", "C", costNative, ccy, { instrument: inst, base: costBase, memo: "cost relieved" }));
    if (netShort.sign() > 0) lines.push(L("2600", "C", netShort, ccy, { instrument: inst, memo: "short sale: proceeds held as a liability" }));
    if (!secPnl.isZero()) lines.push(L("6100", secPnl.sign() > 0 ? "C" : "D", secPnl.abs(), base, { instrument: inst, memo: "realised security P&L" }));
    if (!fxPnl.isZero()) lines.push(L("6200", fxPnl.sign() > 0 ? "C" : "D", fxPnl.abs(), base, { memo: "realised FX on disposal" }));
    const rel = ctx.valuationAdjRelease ? D(ctx.valuationAdjRelease) : ZERO; // unrealised that becomes realised
    if (!rel.isZero()) { lines.push(L("1290", rel.sign() > 0 ? "C" : "D", rel.abs(), base, { instrument: inst, memo: "release valuation adjustment" })); lines.push(L("6300", rel.sign() > 0 ? "D" : "C", rel.abs(), base, { instrument: inst, memo: "reverse unrealised on sale" })); }
    const trade = { event_type: "TRADE", business_date: tradeDate, portfolio_id: t.portfolio_id, lines: balanceJournal(lines, { baseCurrency: base }) };
    const recvBase = trade.lines.find((l) => l.account_code === "1400").base_amount;
    const cashLine = L("1100", "D", net, ccy, { cash, memo: "settlement" });
    const sl = [cashLine, L("1400", "C", net, ccy, { instrument: inst, base: recvBase, memo: "clear receivable" })];
    const fxd = D(cashLine.base_amount).sub(D(recvBase));
    if (!fxd.isZero()) sl.push(L("6200", fxd.sign() > 0 ? "C" : "D", fxd.abs(), base, { memo: "FX between trade and settlement date" }));
    return [trade, { event_type: "SETTLEMENT", business_date: settle, portfolio_id: t.portfolio_id, lines: balanceJournal(sl, { baseCurrency: base }) }];
  }

  const ccy = t.currency, cash = ctx.cashAccountId, one = (lines, date = tradeDate, event = "CASH") => [{ event_type: event, business_date: date, portfolio_id: t.portfolio_id, lines: balanceJournal(lines, { baseCurrency: base }) }];
  const amt = t.amount != null ? D(t.amount) : null;
  switch (type) {
    case "DEPOSIT": return one([L("1100", "D", amt, ccy, { cash, memo: "subscription / deposit" }), L("3100", "C", amt, ccy, { memo: "capital contributed" })]);
    case "WITHDRAWAL": return one([L("3200", "D", amt, ccy, { memo: "redemption / withdrawal" }), L("1100", "C", amt, ccy, { cash })]);
    case "DIVIDEND": {
      const tax = t.tax_withheld ? D(t.tax_withheld) : ZERO;
      const lines = [L("1100", "D", amt.sub(tax), ccy, { cash, memo: "dividend received" }), L("4100", "C", amt, ccy, { memo: t.instrument_id ? "dividend" : "dividend income" })];
      if (tax.sign() > 0) lines.push(L("5500", "D", tax, ccy, { memo: "withholding tax" }));
      return one(lines);
    }
    case "INTEREST": return one([L("1100", "D", amt, ccy, { cash }), L("4200", "C", amt, ccy, { memo: "interest income" })]);
    case "FEE": return one([L(t.fee_type === "CUSTODY" ? "5300" : "5400", "D", amt, ccy, { memo: t.fee_type || "management fee" }), L("1100", "C", amt, ccy, { cash })]);
    case "TAX": return one([L("5200", "D", amt, ccy, { memo: "tax" }), L("1100", "C", amt, ccy, { cash })]);
    case "TRANSFER_INTERNAL": return one([L("1100", "D", amt, ccy, { cash: ctx.toCashAccountId, memo: "transfer in" }), L("1100", "C", amt, ccy, { cash, memo: "transfer out" })], tradeDate, "TRANSFER");
    case "TRANSFER_PORTFOLIO": return [
      { event_type: "TRANSFER_OUT", business_date: tradeDate, portfolio_id: t.portfolio_id, lines: balanceJournal([L("3200", "D", amt, ccy, { memo: "transfer to portfolio" }), L("1100", "C", amt, ccy, { cash })], { baseCurrency: base }) },
      { event_type: "TRANSFER_IN", business_date: tradeDate, portfolio_id: t.to_portfolio_id, lines: balanceJournal([L("1100", "D", amt, ccy, { cash: ctx.toCashAccountId }), L("3100", "C", amt, ccy, { memo: "transfer from portfolio" })], { baseCurrency: base }) },
    ];
    case "FX_CONVERSION": {
      const sell = D(t.sell_amount), buy = D(t.buy_amount);
      const sellLine = L("1100", "C", sell, t.sell_currency, { cash, memo: `FX ${t.fx_conversion_id || ""}` });
      const buyLine = L("1100", "D", buy, t.buy_currency, { cash: ctx.toCashAccountId, memo: `FX ${t.fx_conversion_id || ""}` });
      const lines = [buyLine, sellLine], diff = D(buyLine.base_amount).sub(D(sellLine.base_amount));
      // the sold currency leaves at the reference rate; what the conversion earned or cost against it is realised FX (spread shown separately via fees)
      if (!diff.isZero()) lines.push(L("6200", diff.sign() > 0 ? "D" : "C", diff.abs(), base, { memo: "realised FX on conversion" }));
      return [{ event_type: "FX_CONVERSION", business_date: tradeDate, portfolio_id: t.portfolio_id, lines: balanceJournal(lines, { baseCurrency: base }) }];
    }
    case "CORPORATE_ACTION":
      if (!ctx.caLines) return []; // quantity-only events (split, bonus) have no journal
      return one(ctx.caLines, tradeDate, "CORPORATE_ACTION");
    case "JOURNAL": {
      const lines = t.lines.map((l) => line(l.account_code, l.side, l.amount, l.currency || base, { fx: fxOf(l.currency || base), baseCurrency: base, cash: l.cash_account_id, instrument: l.instrument_id, memo: l.memo }));
      const problems = validateLines(lines);
      if (problems.length) throw new LedgerError("BAD_LINES", problems.join("; "));
      return one(lines, tradeDate, "MANUAL");
    }
    default: throw new LedgerError("BAD_TYPE", `no posting rule for ${type}`);
  }
}

// ------------------------------------------------------------------ balances from lines
/** Net balance (debit positive) in base currency for a set of ledger lines, optionally one account and dimension. */
export function balanceOf(lines, code = null, dim = {}) {
  let s = ZERO;
  for (const l of lines) {
    if (code && l.account_code !== code) continue;
    if (dim.cash_account_id && l.cash_account_id !== dim.cash_account_id) continue;
    if (dim.instrument_id && l.instrument_id !== dim.instrument_id) continue;
    s = l.side === "D" ? s.add(l.base_amount) : s.sub(l.base_amount);
  }
  return s;
}
/** Trial balance: every account with debits, credits and the signed net, in base currency. */
export function trialBalance(lines) {
  const m = {};
  for (const l of lines) { const r = (m[l.account_code] ||= { code: l.account_code, name: ACCOUNT[l.account_code]?.name, debit: ZERO, credit: ZERO }); if (l.side === "D") r.debit = r.debit.add(l.base_amount); else r.credit = r.credit.add(l.base_amount); }
  const rows = Object.values(m).map((r) => ({ ...r, net: r.debit.sub(r.credit) })).sort((a, b) => a.code.localeCompare(b.code));
  const td = sum(rows.map((r) => r.debit)), tc = sum(rows.map((r) => r.credit));
  return { rows, debit: td, credit: tc, balanced: td.eq(tc) };
}
