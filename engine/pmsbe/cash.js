// Cash and settlement engine (blueprint section 5). One cash ledger per portfolio + account + currency; never a single
// portfolio-level cash number. Pure functions over cash entries and settlement obligations.
import { D, ZERO, sum, money } from "./dec.js";
import { POLICY } from "./defaults.js";
import { daysBetween, addDays } from "./calendar.js";

// cash entry: { id, cash_account_id, source_transaction_id, leg, value_date, posting_date, amount (signed), currency, movement_type, settlement_status, restriction_type }
// obligation: { id, cash_account_id, source_transaction_id, expected_amount (signed), currency, value_date, status: EXPECTED|SETTLED|FAILED|REVERSED, actual_amount, actual_date }

export const MOVEMENT_TYPES = ["TRADE_SETTLEMENT", "DEPOSIT", "WITHDRAWAL", "DIVIDEND", "FEE", "TAX", "FX", "MARGIN", "TRANSFER", "INTEREST", "JOURNAL"];
export const RESTRICTIONS = ["PLEDGED", "BLOCKED", "MARGIN"];

/** Signed cash effect of a posted transaction on one cash account (purchase: negative; sale: positive). */
export const signedAmount = (side, amount) => (side === "OUT" ? D(amount).neg() : D(amount));

/**
 * All the component balances of one cash account as of a date, plus the explained available / withdrawable figures.
 * Never returns a number without its components and the rule version (blueprint 5.2).
 */
/** `holds` = [{type: BLOCKED|PLEDGED|MARGIN, amount (positive), as_of_from, released}]: restrictions on cash that stays in the ledger. */
export function balances({ entries = [], obligations = [], holds = [], asOf, rule = POLICY.availableCash, pendingWithdrawals = "0" }) {
  const posted = entries.filter((e) => e.posting_date <= asOf);
  const ledger = sum(posted.map((e) => e.amount));
  const settled = sum(posted.filter((e) => e.settlement_status === "settled" || e.settlement_status == null).map((e) => e.amount));
  const live = holds.filter((h) => !h.released && (!h.from || h.from <= asOf));
  const blocked = sum(live.filter((h) => h.type === "BLOCKED" || h.type === "PLEDGED").map((h) => h.amount));
  const margin = sum(live.filter((h) => h.type === "MARGIN").map((h) => h.amount));
  const open = obligations.filter((o) => o.status === "EXPECTED");
  const unsettledReceivable = sum(open.filter((o) => D(o.expected_amount).sign() > 0).map((o) => o.expected_amount));
  const unsettledPayable = sum(open.filter((o) => D(o.expected_amount).sign() < 0).map((o) => o.expected_amount)).abs();
  let available = settled;
  if (rule.includeUnsettledReceivables) available = available.add(unsettledReceivable);
  if (rule.deductUnsettledPayables) available = available.sub(unsettledPayable);
  if (rule.deductBlocked) available = available.sub(blocked);
  if (rule.deductMargin) available = available.sub(margin);
  available = available.sub(rule.reserve || 0);
  const withdrawable = settled.sub(blocked).sub(margin).sub(pendingWithdrawals).sub(rule.deductUnsettledPayables ? unsettledPayable : ZERO);
  const f = (x) => x.toString(2);
  return {
    as_of: asOf, rule_id: rule.ruleId, rule_version: rule.version,
    ledger: f(ledger), settled: f(settled), unsettled_receivable: f(unsettledReceivable), unsettled_payable: f(unsettledPayable),
    blocked: f(blocked), margin: f(margin), reserve: f(D(rule.reserve || 0)), pending_withdrawals: f(D(pendingWithdrawals)),
    available_to_trade: f(available), withdrawable: f(withdrawable.max(0)),
    explanation: `available = settled ${f(settled)}${rule.includeUnsettledReceivables ? ` + receivables ${f(unsettledReceivable)}` : ""} - payables ${f(unsettledPayable)} - blocked ${f(blocked)} - margin ${f(margin)} - reserve ${f(D(rule.reserve || 0))}`,
    negative: ledger.sign() < 0,
  };
}

/** An obligation for the cash leg of a trade: expected on the value date, not yet posted to the cash ledger. */
export function newObligation({ id, cash_account_id, source_transaction_id, amount, currency, value_date, key }) {
  return { id, cash_account_id, source_transaction_id, expected_amount: D(amount).toString(), currency, value_date, status: "EXPECTED", settlement_key: key || `${source_transaction_id}:SETTLE`, actual_amount: null, actual_date: null };
}

/**
 * Match one broker / bank statement line to an obligation: same account and currency, reference match first, else
 * amount + value date within tolerance. Returns { obligation, how } or null.
 */
export function matchSettlement(obligations, rec, { amountTolerance = "0.01", dateWindowDays = 0 } = {}) {
  const open = obligations.filter((o) => o.status === "EXPECTED" && o.cash_account_id === rec.cash_account_id && o.currency === rec.currency);
  if (rec.reference) { const r = open.find((o) => o.source_transaction_id === rec.reference || o.settlement_key === rec.reference); if (r) return { obligation: r, how: "REFERENCE" }; }
  const tol = D(amountTolerance);
  const c = open.filter((o) => D(o.expected_amount).sub(rec.amount).abs().lte(tol) && Math.abs(daysBetween(o.value_date, rec.value_date)) <= dateWindowDays);
  if (c.length === 1) return { obligation: c[0], how: "AMOUNT_DATE" };
  return c.length > 1 ? { obligation: null, how: "AMBIGUOUS", candidates: c.map((x) => x.id) } : null;
}

/**
 * Confirm a settlement exactly once. Returns { obligationUpdate, cashEntry, exception } - the cash entry carries the unique
 * (source_transaction_id, leg) key, so posting it twice is rejected by the database as well as by the caller.
 */
export function confirmSettlement(obligation, rec, { tolerance = "0.01", newId }) {
  if (obligation.status === "SETTLED") return { obligationUpdate: null, cashEntry: null, exception: null, duplicate: true };
  const diff = D(rec.amount).sub(obligation.expected_amount).abs();
  const entry = { id: newId, cash_account_id: obligation.cash_account_id, source_transaction_id: obligation.source_transaction_id, leg: "SETTLEMENT", value_date: rec.value_date, posting_date: rec.value_date, amount: D(rec.amount).toString(), currency: obligation.currency, movement_type: "TRADE_SETTLEMENT", settlement_status: "settled", restriction_type: null };
  const dateOff = rec.value_date !== obligation.value_date;
  const exception = diff.gt(tolerance) || dateOff ? { kind: diff.gt(tolerance) ? "AMOUNT_MISMATCH" : "DATE_MISMATCH", expected_amount: obligation.expected_amount, actual_amount: D(rec.amount).toString(), expected_date: obligation.value_date, actual_date: rec.value_date } : null;
  return { obligationUpdate: { id: obligation.id, status: "SETTLED", actual_amount: D(rec.amount).toString(), actual_date: rec.value_date }, cashEntry: entry, exception };
}

/**
 * Cash ladder by account and currency: T+0, T+1, T+2, each of the next five business days and the next 30 days (blueprint 5.4).
 * Currencies are never netted. `flows` = other expected flows [{cash_account_id, currency, value_date, amount (signed), kind}] (dividends, fees, calls ...).
 */
export function forecast({ entries = [], obligations = [], flows = [], today, calendar, horizonDays = 30 }) {
  const accts = new Map();
  const key = (a, c) => `${a}|${c}`;
  const add = (a, c) => { const k = key(a, c); if (!accts.has(k)) accts.set(k, { cash_account_id: a, currency: c }); return accts.get(k); };
  for (const e of entries) add(e.cash_account_id, e.currency);
  for (const o of obligations) add(o.cash_account_id, o.currency);
  for (const f of flows) add(f.cash_account_id, f.currency);
  const t0 = calendar.isBusinessDay(today) ? today : calendar.nextBusinessDay(today);
  const buckets = [["T+0", 0], ["T+1", 1], ["T+2", 2]].map(([label, n]) => ({ label, date: calendar.addBusinessDays(t0, n) }));
  const next5 = [1, 2, 3, 4, 5].map((n) => ({ label: `BD+${n}`, date: calendar.addBusinessDays(t0, n) }));
  const end = addDays(today, horizonDays);
  const out = [];
  for (const a of accts.values()) {
    const opening = sum(entries.filter((e) => e.cash_account_id === a.cash_account_id && e.currency === a.currency && e.posting_date <= today).map((e) => e.amount));
    const exp = [
      ...obligations.filter((o) => o.status === "EXPECTED" && o.cash_account_id === a.cash_account_id && o.currency === a.currency).map((o) => ({ date: o.value_date < today ? today : o.value_date, amount: D(o.expected_amount), kind: o.value_date < today ? "OVERDUE_SETTLEMENT" : "TRADE_SETTLEMENT" })),
      ...flows.filter((f) => f.cash_account_id === a.cash_account_id && f.currency === a.currency).map((f) => ({ date: f.value_date < today ? today : f.value_date, amount: D(f.amount), kind: f.kind || "FLOW" })),
    ].filter((x) => x.date <= end);
    const cumulativeTo = (date) => opening.add(sum(exp.filter((x) => x.date <= date).map((x) => x.amount)));
    const ladder = [...buckets, ...next5].map((b) => ({ ...b, net_flow: sum(exp.filter((x) => x.date === b.date).map((x) => x.amount)).toString(2), projected_balance: cumulativeTo(b.date).toString(2) }));
    const horizon = { label: `next ${horizonDays}d`, date: end, net_flow: sum(exp.map((x) => x.amount)).toString(2), projected_balance: cumulativeTo(end).toString(2) };
    const alerts = [];
    for (const b of [...ladder, horizon]) if (D(b.projected_balance).sign() < 0) alerts.push({ kind: "PROJECTED_SHORTFALL", date: b.date, amount: b.projected_balance });
    if (opening.sign() < 0) alerts.push({ kind: "NEGATIVE_CASH", date: today, amount: opening.toString(2) });
    for (const x of exp.filter((x) => x.kind === "OVERDUE_SETTLEMENT")) alerts.push({ kind: "OVERDUE_SETTLEMENT", date: x.date, amount: x.amount.toString(2) });
    out.push({ ...a, opening: opening.toString(2), ladder, horizon, alerts });
  }
  return { as_of: today, watermark: { entries: entries.length, obligations: obligations.length, flows: flows.length }, rule_version: POLICY.availableCash.version, accounts: out };
}

/** Reconcile a cash statement to the ledger: exact reference first, then amount + value date. Unmatched rows are exceptions; nothing is auto-posted. */
export function reconcileCash(entries, statement, { tolerance = "0.01" } = {}) {
  const used = new Set(), matched = [], exceptions = [];
  for (const s of statement) {
    let m = s.reference ? entries.find((e) => !used.has(e.id) && (e.source_transaction_id === s.reference) && e.currency === s.currency) : null;
    if (!m) m = entries.find((e) => !used.has(e.id) && e.currency === s.currency && e.cash_account_id === s.cash_account_id && D(e.amount).sub(s.amount).abs().lte(tolerance) && e.value_date === s.value_date);
    if (m) { used.add(m.id); const diff = D(m.amount).sub(s.amount).abs(); if (diff.gt(tolerance)) exceptions.push({ kind: "AMOUNT_MISMATCH", statement: s, entry_id: m.id }); else matched.push({ statement: s, entry_id: m.id }); }
    else exceptions.push({ kind: "UNMATCHED_STATEMENT", statement: s });
  }
  for (const e of entries) if (!used.has(e.id)) exceptions.push({ kind: "MISSING_FROM_STATEMENT", entry_id: e.id, amount: e.amount, currency: e.currency });
  return { matched, exceptions };
}
export const MONEY = money;
