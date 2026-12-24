// PMS backend service (Institutional PMS Backend Blueprint v1.0). Ledger is the source of truth; everything else is derived or workflow.
// Pure maths lives in engine/pmsbe/*; this file is orchestration, access control, idempotency and persistence.
import { istDate } from "../../engine/deriv/kiteLive.js";
import { HttpError } from "./http.mjs";
import { D, ZERO, sum, money } from "../../engine/pmsbe/dec.js";
import { POLICY, POLICY_VERSION, DECISIONS, CHART } from "../../engine/pmsbe/defaults.js";
import { makeCalendar, settlementDate } from "../../engine/pmsbe/calendar.js";
import { TXN_TYPES, TRADE_TYPES, CASH_TYPES, canTransition, fingerprint, idempotencyKeyOf, validateTransaction, chargesTotal } from "../../engine/pmsbe/txn.js";
import { postingMatrix, reverseLines, assertPostable, LedgerError, trialBalance } from "../../engine/pmsbe/ledger.js";
import { buyLot, sellFromLots, coverShorts, openShortLot, snapshot, applyCorporateActionToLots, validateCorporateAction } from "../../engine/pmsbe/positions.js";
import { balances, confirmSettlement, forecast, matchSettlement } from "../../engine/pmsbe/cash.js";
import { selectRate, checkRates } from "../../engine/pmsbe/fx.js";
import { computeNav, movementCheck, newNavRun, submitForApproval, approveRun, planRestatement, markProvisional, NavError } from "../../engine/pmsbe/nav.js";
import { dailyReturns, twrrSummary, xirr, PerfError } from "../../engine/pmsbe/performance.js";
import { riskRun, evaluateLimits } from "../../engine/pmsbe/risk.js";
import { runRecon, resolveException } from "../../engine/pmsbe/recon.js";
import { afterFailure, claimable, RETRY, nextEvents } from "../../engine/pmsbe/jobs.js";
import { uid } from "./pmsStore.mjs";
import { strike, unitsOutstanding, unitsOf, registerView, navPerUnit, UnitError } from "../../engine/pmsbe/units.js";
import { validateSchedule, managementAccrual, grossAndNet, performanceFee, netOfFees, FeeError } from "../../engine/pmsbe/fees.js";
import { benchmarkGroups, portfolioGroups, sectorAttribution } from "../../engine/pmsbe/attribution.js";

const LEVEL = { READ: 1, WRITE: 2, APPROVE: 3, ADMIN: 4 };
const NEEDS_APPROVAL = ["WITHDRAWAL", "JOURNAL", "TRANSFER_PORTFOLIO", "CORPORATE_ACTION"];
const domainErr = (e) => (e instanceof UnitError || e instanceof FeeError || e instanceof LedgerError || e instanceof NavError || e instanceof PerfError || e?.name === "PositionError" || e?.name === "FxError" || e?.name === "DerivError" || (e?.code && typeof e.code === "string" && /^[A-Z_]+$/.test(e.code)));
const asHttp = (e) => {
  if (e instanceof HttpError) return e;
  if (e?.code === "23505") return new HttpError(409, "duplicate", { code: "DUPLICATE", detail: e.message });
  if (e?.code === "55000") return new HttpError(409, "immutable", { code: "IMMUTABLE", detail: e.message });
  if (domainErr(e)) return new HttpError(422, e.message, { code: e.code });
  return e;
};

export function createPms({ store, now = () => new Date(), policy = POLICY, market = null } = {}) {
  const today = () => istDate(now().getTime()); // India's date: UTC is still yesterday until 05:30
  const stamp = () => now().toISOString();
  const calendarFor = (p) => makeCalendar({ id: p?.calendar_id || "DEFAULT", holidays: p?.meta?.holidays || [] });

  // ------------------------------------------------------------ audit + access
  async function audit(s, user, action, subject_kind, subject_id, portfolio_id, detail = {}, request_id = null) {
    await s.insert("audit_event", { actor: user?.id || "system", action, subject_kind, subject_id, portfolio_id: portfolio_id || null, detail, request_id });
  }
  async function level(user, portfolioId, s = store) {
    if (!user) return 0;
    if (user.role === "admin") return LEVEL.ADMIN;
    const row = (await s.find("access", { portfolio_id: portfolioId, user_id: user.id }))[0];
    return row ? LEVEL[row.level] || 0 : 0;
  }
  async function need(user, portfolioId, min, s = store) {
    if (!user) throw new HttpError(401, "sign in required", { code: "UNAUTHENTICATED" });
    const p = await s.get("portfolio", portfolioId);
    if (!p || (await level(user, portfolioId, s)) < LEVEL[min]) throw new HttpError(p || user.role !== "admin" ? 403 : 404, "no access to this portfolio", { code: "FORBIDDEN" });
    return p;
  }
  async function listPortfolios(user) {
    const all = (await store.find("portfolio")).filter((p) => p.status !== "ARCHIVED");
    const out = []; for (const p of all) if ((await level(user, p.id)) >= LEVEL.READ) out.push(p); return out;
  }

  // ------------------------------------------------------------ setup
  async function createPortfolio(user, b) {
    if (!b.name) throw new HttpError(400, "name is required", { code: "BAD_REQUEST" });
    return store.tx(async (s) => {
      const p = await s.insert("portfolio", { name: b.name, base_currency: b.base_currency || policy.baseCurrency, status: "ACTIVE", benchmark_id: b.benchmark_id || null, calendar_id: b.calendar_id || "DEFAULT", inception_date: b.inception_date || null, owner_user_id: user.id, policy_version: POLICY_VERSION, meta: b.meta || {} });
      await s.insert("access", { portfolio_id: p.id, user_id: user.id, level: "ADMIN" });
      await audit(s, user, "portfolio.create", "portfolio", p.id, p.id, { name: p.name });
      return p;
    });
  }
  async function grant(user, portfolioId, b) {
    await need(user, portfolioId, "ADMIN");
    if (!LEVEL[b.level]) throw new HttpError(400, "level must be READ, WRITE, APPROVE or ADMIN", { code: "BAD_REQUEST" });
    return store.tx(async (s) => {
      const ex = (await s.find("access", { portfolio_id: portfolioId, user_id: b.user_id }))[0];
      const r = ex ? await s.update("access", ex.id, { level: b.level }) : await s.insert("access", { portfolio_id: portfolioId, user_id: b.user_id, level: b.level });
      await audit(s, user, "access.grant", "access", r.id, portfolioId, { user_id: b.user_id, level: b.level }); return r;
    });
  }
  async function addAccount(user, portfolioId, b) {
    await need(user, portfolioId, "WRITE");
    return store.tx(async (s) => {
      const a = await s.insert("account", { portfolio_id: portfolioId, name: b.name, kind: b.kind || "BROKER", broker: b.broker || null, external_ref: b.external_ref || null, currency: b.currency || null, status: "ACTIVE" });
      for (const c of b.cash_currencies || []) await s.insert("cash_account", { portfolio_id: portfolioId, account_id: a.id, currency: c, status: "ACTIVE" });
      await audit(s, user, "account.create", "account", a.id, portfolioId, { name: a.name }); return a;
    });
  }
  async function listAccounts(user, portfolioId) { await need(user, portfolioId, "READ"); return (await store.find("account", { portfolio_id: portfolioId })).filter((a) => a.status === "ACTIVE"); }
  async function addCashAccount(user, portfolioId, accountId, currency) {
    await need(user, portfolioId, "WRITE");
    return store.tx(async (s) => { const c = await s.insert("cash_account", { portfolio_id: portfolioId, account_id: accountId, currency, status: "ACTIVE" }); await audit(s, user, "cash_account.create", "cash_account", c.id, portfolioId, { currency }); return c; });
  }
  async function upsertInstrument(user, b) {
    if (!user || (user.role !== "admin" && !(await anyLevel(user, LEVEL.WRITE)))) throw new HttpError(403, "needs write access on a portfolio", { code: "FORBIDDEN" });
    const ex = (await store.find("instrument", { symbol: b.symbol, exchange: b.exchange || null }))[0];
    return store.tx(async (s) => (ex ? s.update("instrument", ex.id, b) : s.insert("instrument", { status: "ACTIVE", kind: "EQUITY", multiplier: "1", ...b })));
  }
  async function anyLevel(user, min) { for (const a of await store.find("access", { user_id: user.id })) if ((LEVEL[a.level] || 0) >= min) return true; return false; }

  // ------------------------------------------------------------ market data
  async function loadFx(user, rows) {
    if (!user || user.role !== "admin" && !(await anyLevel(user, LEVEL.WRITE))) throw new HttpError(403, "needs write access", { code: "FORBIDDEN" });
    const issues = checkRates(rows.map((r) => ({ id: r.id || "new", from: r.from_ccy, to: r.to_ccy, rate: r.rate, observed_at: r.observed_at })));
    const out = [];
    await store.tx(async (s) => {
      for (const r of rows) {
        const prev = (await s.find("fx_rate", { from_ccy: r.from_ccy, to_ccy: r.to_ccy, observed_at: r.observed_at, source: r.source || "PROVIDER_CLOSE", rate_type: r.rate_type || "CLOSE" })).sort((a, b) => b.version - a.version)[0];
        out.push(await s.insert("fx_rate", { from_ccy: r.from_ccy, to_ccy: r.to_ccy, observed_at: r.observed_at, rate: D(r.rate).toString(), rate_type: r.rate_type || "CLOSE", source: r.source || "PROVIDER_CLOSE", version: (prev?.version || 0) + 1 }));
      }
      await audit(s, user, "fx.load", "fx_rate", null, null, { rows: rows.length, issues: issues.length });
    });
    return { loaded: out.length, issues };
  }
  async function loadPrices(user, rows) {
    if (!user || user.role !== "admin" && !(await anyLevel(user, LEVEL.WRITE))) throw new HttpError(403, "needs write access", { code: "FORBIDDEN" });
    const out = [];
    await store.tx(async (s) => {
      for (const r of rows) {
        if (D(r.price).sign() <= 0) throw new HttpError(422, `price for ${r.instrument_id} must be positive`, { code: "BAD_PRICE" });
        const prev = (await s.find("price", { instrument_id: r.instrument_id, observed_at: r.observed_at, source: r.source || "OFFICIAL" })).sort((a, b) => b.version - a.version)[0];
        out.push(await s.insert("price", { instrument_id: r.instrument_id, observed_at: r.observed_at, price: D(r.price).toString(), currency: r.currency, price_type: r.price_type || "OFFICIAL_CLOSE", source: r.source || "OFFICIAL", quality: r.quality || "OK", version: (prev?.version || 0) + 1 }));
      }
      await audit(s, user, "price.load", "price", null, null, { rows: rows.length });
      await s.insert("outbox", { type: "price.loaded", aggregate_id: "prices", payload: { n: rows.length }, status: "PENDING", attempts: 0, dedupe_key: `price.loaded:${uid()}` });
    });
    return { loaded: out.length };
  }
  const latestVersion = (rows, keyFn) => { const m = new Map(); for (const r of rows) { const k = keyFn(r); const c = m.get(k); if (!c || r.version > c.version) m.set(k, r); } return [...m.values()]; };
  async function fxFor(s, ccy, base, date, hintRate = null) {
    if (ccy === base) return { rate: "1", source: "BASE" };
    if (hintRate) return { rate: D(hintRate).toString(), source: "TRANSACTION" };
    const obs = latestVersion(await s.find("fx_rate"), (r) => `${r.from_ccy}|${r.to_ccy}|${r.observed_at}|${r.source}|${r.rate_type}`).map((r) => ({ id: r.id, from: r.from_ccy, to: r.to_ccy, rate: r.rate, observed_at: r.observed_at, rate_type: r.rate_type, source: r.source }));
    const sel = selectRate(obs, { from: ccy, to: base, date });
    return sel;
  }

  // ------------------------------------------------------------ transactions
  async function ctxFor(s, t) {
    const portfolio = await s.get("portfolio", t.portfolio_id), account = t.account_id ? await s.get("account", t.account_id) : null;
    const toAccount = t.to_account_id ? await s.get("account", t.to_account_id) : null;
    const instrument = t.instrument_id ? await s.get("instrument", t.instrument_id) : null;
    const calendar = calendarFor(portfolio);
    const rule = instrument ? { days: policy.settlement.rules[instrument.kind] ?? policy.settlement.defaultDays } : null;
    return { portfolio, account, toAccount, instrument, calendar, settlementRule: rule, policy };
  }
  const canonical = (b) => ({ ...b, transaction_type: b.transaction_type || b.type });
  async function event(s, txn, to, actor, reason = null, detail = {}) {
    if (txn.state !== to && !canTransition(txn.state, to)) throw new HttpError(409, `cannot go from ${txn.state} to ${to}`, { code: "BAD_TRANSITION" });
    await s.insert("txn_event", { txn_id: txn.id, from_state: txn.state, to_state: to, actor: actor || "system", reason, detail });
    return s.update("txn", txn.id, { state: to });
  }

  async function submitTransaction(user, body, { idempotencyKey = null, requestId = null } = {}) {
    const t = canonical(body);
    if (!TXN_TYPES.includes(t.transaction_type)) throw new HttpError(422, `unknown transaction type ${t.transaction_type}`, { code: "BAD_TYPE" });
    await need(user, t.portfolio_id, "WRITE");
    if (idempotencyKey) t.idempotency_key = idempotencyKey;
    const key = idempotencyKeyOf(t), fp = fingerprint(t);
    return store.tx(async (s) => {
      const ex = (await s.find("txn", { idempotency_key: key }))[0];
      if (ex) {
        if (ex.fingerprint !== fp) throw new HttpError(409, "the same idempotency key was used with different content", { code: "IDEMPOTENCY_CONFLICT" });
        return { transaction: ex, replayed: true };
      }
      const ctx = await ctxFor(s, t);
      const v = validateTransaction(t, ctx);
      const dup = (await s.find("txn", { fingerprint: fp })).find((x) => !["REJECTED", "CANCELLED", "REVERSED"].includes(x.state));
      let exception = v.exception || (dup ? "POSSIBLE_DUPLICATE" : null);
      const base = { portfolio_id: t.portfolio_id, account_id: t.account_id || null, type: t.transaction_type, idempotency_key: key, source_system: t.source_system || "MANUAL", source_txn_id: t.source_transaction_id || null, fingerprint: fp, trade_date: t.trade_date || null, settle_date: t.settlement_date || null, instrument_id: t.instrument_id || null, side: t.side || (t.transaction_type === "SELL" ? "SELL" : t.transaction_type === "BUY" ? "BUY" : null), quantity: t.quantity ?? null, price: t.price ?? null, gross_amount: t.gross_amount ?? t.amount ?? null, net_amount: t.net_amount ?? null, currency: t.price_currency || t.currency || null, fx_rate: t.fx_rate ?? null, charges: t.charges || [], tax_withheld: t.tax_withheld ?? null, payload: t, errors: v.errors, warnings: v.warnings, exception: exception ? { kind: exception } : null, requested_by: user.id, version: 1 };
      let txn = await s.insert("txn", { ...base, state: "RECEIVED" });
      await s.insert("txn_event", { txn_id: txn.id, from_state: null, to_state: "RECEIVED", actor: user.id, detail: { request_id: requestId } });
      txn = await event(s, txn, "NORMALIZED", user.id);
      if (v.errors.length) { txn = await event(s, txn, "REJECTED", user.id, "validation failed", { errors: v.errors }); await audit(s, user, "transaction.rejected", "txn", txn.id, t.portfolio_id, { errors: v.errors.map((e) => e.code) }, requestId); return { transaction: txn, errors: v.errors, rejected: true }; }
      txn = await event(s, txn, "VALIDATED", user.id);
      const manual = (t.source_system || "MANUAL") === "MANUAL" && policy.approval.makerChecker;
      if (manual || exception || NEEDS_APPROVAL.includes(t.transaction_type) || t.hold_for_approval) {
        txn = await event(s, txn, "PENDING_APPROVAL", user.id);
        await audit(s, user, "transaction.submit", "txn", txn.id, t.portfolio_id, { state: txn.state, exception }, requestId);
        return { transaction: txn, warnings: v.warnings };
      }
      txn = await event(s, txn, "PENDING_APPROVAL", user.id, "auto-route");
      txn = await event(s, txn, "APPROVED", "system", "auto-approved: trusted source system");
      txn = await postInTx(s, txn, user);
      await audit(s, user, "transaction.post", "txn", txn.id, t.portfolio_id, {}, requestId);
      return { transaction: txn, warnings: v.warnings };
    }).catch((e) => { throw asHttp(e); });
  }

  async function approveTransaction(user, id, { reason = null } = {}) {
    const t0 = await store.get("txn", id); if (!t0) throw new HttpError(404, "transaction not found", { code: "NOT_FOUND" });
    await need(user, t0.portfolio_id, "APPROVE");
    return store.tx(async (s) => {
      let txn = await s.get("txn", id);
      if (txn.state !== "PENDING_APPROVAL") throw new HttpError(409, `transaction is ${txn.state}`, { code: "BAD_TRANSITION" });
      if (policy.approval.makerChecker && !policy.approval.selfApproval && txn.requested_by === user.id) throw new HttpError(403, "the person who entered a transaction cannot approve it", { code: "SELF_APPROVAL" });
      await s.insert("approval", { subject_kind: "txn", subject_id: id, requested_by: txn.requested_by, decided_by: user.id, decision: "APPROVED", reason, decided_at: stamp() });
      txn = await s.update("txn", id, { approved_by: user.id });
      txn = await event(s, txn, "APPROVED", user.id, reason);
      txn = await postInTx(s, txn, user);
      await audit(s, user, "transaction.approve", "txn", id, txn.portfolio_id, { reason });
      return { transaction: txn };
    }).catch((e) => { throw asHttp(e); });
  }
  async function rejectTransaction(user, id, { reason }) {
    const t0 = await store.get("txn", id); if (!t0) throw new HttpError(404, "transaction not found", { code: "NOT_FOUND" });
    await need(user, t0.portfolio_id, "APPROVE");
    if (!reason) throw new HttpError(400, "a reason is required", { code: "REASON_REQUIRED" });
    return store.tx(async (s) => {
      let txn = await s.get("txn", id);
      if (txn.state !== "PENDING_APPROVAL") throw new HttpError(409, `transaction is ${txn.state}`, { code: "BAD_TRANSITION" });
      await s.insert("approval", { subject_kind: "txn", subject_id: id, requested_by: txn.requested_by, decided_by: user.id, decision: "REJECTED", reason, decided_at: stamp() });
      txn = await event(s, txn, "REJECTED", user.id, reason); await audit(s, user, "transaction.reject", "txn", id, txn.portfolio_id, { reason }); return { transaction: txn };
    });
  }

  async function cashAccountFor(s, t, currency, accountId = t.account_id) {
    const ca = (await s.find("cash_account", { portfolio_id: t.portfolio_id, account_id: accountId, currency }))[0];
    if (!ca) throw new LedgerError("NO_CASH_ACCOUNT", `no ${currency} cash account on account ${accountId}`);
    return ca;
  }
  async function periodsOf(s, portfolioId) { return (await s.find("period", { portfolio_id: portfolioId })).map((p) => ({ start_date: p.period_start, end_date: p.period_end, status: p.state === "CLOSE_REQUESTED" ? "OPEN" : p.state })); }

  /** Posts an APPROVED transaction inside the caller's DB transaction. Every write below is part of ONE atomic unit with a unique key behind it. */
  async function postInTx(s, txn, user) {
    txn = await event(s, txn, "POSTING", user?.id || "system");
    const t = { ...txn.payload, ...Object.fromEntries(Object.entries({ transaction_type: txn.type, settlement_date: txn.settle_date, trade_date: txn.trade_date }).filter(([, v]) => v)) };
    const p = await s.get("portfolio", txn.portfolio_id), base = p.base_currency, ctxRef = await ctxFor(s, t);
    const periods = await periodsOf(s, p.id);
    if (TRADE_TYPES.includes(t.transaction_type) && !t.settlement_date) t.settlement_date = settlementDate(t.trade_date, ctxRef.settlementRule || { days: policy.settlement.defaultDays }, ctxRef.calendar);
    const ccy = t.price_currency || t.currency || t.sell_currency;
    const ctx = { baseCurrency: base, policy, instrumentId: t.instrument_id || null };
    const fxCache = {};
    const fxHint = t.fx_rate;
    // pre-resolve every currency the matrix may ask for
    for (const c of new Set([ccy, t.buy_currency, t.currency, t.price_currency].filter(Boolean))) fxCache[c] = await fxFor(s, c, base, t.trade_date, c === ccy ? fxHint : null);
    ctx.fx = (c) => fxCache[c] || (() => { throw new LedgerError("FX_MISSING", `no FX rate for ${c}`); })();
    const cashCcy = ccy;
    if (TRADE_TYPES.includes(t.transaction_type) || CASH_TYPES.includes(t.transaction_type) || t.transaction_type === "TRANSFER_PORTFOLIO") ctx.cashAccountId = (await cashAccountFor(s, txn, cashCcy)).id;
    if (t.transaction_type === "TRANSFER_INTERNAL") { ctx.cashAccountId = (await cashAccountFor(s, txn, cashCcy)).id; ctx.toCashAccountId = (await cashAccountFor(s, txn, cashCcy, t.to_account_id)).id; }
    if (t.transaction_type === "TRANSFER_PORTFOLIO") { const to = await s.get("account", t.to_account_id); ctx.toCashAccountId = (await cashAccountFor(s, { portfolio_id: t.to_portfolio_id }, cashCcy, to.id)).id; }
    if (t.transaction_type === "FX_CONVERSION") { ctx.cashAccountId = (await cashAccountFor(s, txn, t.sell_currency)).id; ctx.toCashAccountId = (await cashAccountFor(s, txn, t.buy_currency)).id; }
    // lots
    if (t.transaction_type === "BUY") {
      const fx = D(ctx.fx(ccy).rate), q = D(t.quantity), gross = D(t.gross_amount), ch = chargesTotal(t.charges);
      // a purchase closes short positions first (oldest first); only the rest becomes a long lot
      const allLots = (await s.find("lot", { portfolio_id: p.id, instrument_id: t.instrument_id })).filter((l) => !l.closed);
      const cv = coverShorts(allLots, { instrument_id: t.instrument_id, quantity: q });
      if (cv.coveredQuantity.sign() > 0) {
        for (const u of cv.lotUpdates) await s.update("lot", u.id, { quantity: u.quantity, closed: u.closed });
        for (const x of cv.covered) await s.insert("lot_movement", { lot_id: x.lot_id, txn_id: txn.id, kind: "COVER", quantity: x.quantity, native_amount: x.native, base_amount: x.base, movement_key: `${txn.id}:COVER:${x.lot_id}` });
        ctx.cover = { quantity: cv.coveredQuantity.toString(), liabNative: cv.liabNative.toString(), liabBase: cv.liabBase.toString() };
      }
      const longQ = q.sub(cv.coveredQuantity);
      if (longQ.sign() > 0) {
        const share = (x) => x.mul(longQ).div(q);
        const lot = buyLot({ id: uid(), portfolio_id: p.id, instrument_id: t.instrument_id, date: t.trade_date, quantity: longQ, grossNative: share(gross), chargesNative: share(ch), currency: ccy, fxToBase: fx, movement: `${txn.id}:BUY` });
        await s.insert("lot", { id: lot.id, portfolio_id: p.id, account_id: txn.account_id, instrument_id: lot.instrument_id, open_date: lot.open_date, quantity: lot.quantity, unit_cost: lot.unit_cost, unit_cost_base: lot.unit_cost_base, currency: ccy, source_txn_id: txn.id, source_movement: lot.source_movement, closed: false });
        await s.insert("lot_movement", { lot_id: lot.id, txn_id: txn.id, kind: "BUY", quantity: lot.quantity, native_amount: share(gross).add(share(ch)).toString(), base_amount: D(lot.unit_cost_base).mul(lot.quantity).toString(), movement_key: `${txn.id}:BUY:${lot.id}` });
      }
    }
    if (t.transaction_type === "SELL") {
      const lots = (await s.find("lot", { portfolio_id: p.id, instrument_id: t.instrument_id })).filter((l) => !l.closed);
      const r = sellFromLots(lots, { instrument_id: t.instrument_id, quantity: t.quantity, method: policy.costBasis.method, allowShort: policy.costBasis.allowShort });
      for (const u of r.lotUpdates) await s.update("lot", u.id, { quantity: u.quantity, closed: u.closed });
      for (const x of r.relieved) await s.insert("lot_movement", { lot_id: x.lot_id, txn_id: txn.id, kind: "SELL", quantity: x.quantity, native_amount: x.native, base_amount: x.base, movement_key: `${txn.id}:SELL:${x.lot_id}` });
      ctx.costRelieved = { native: r.costNative, base: money(r.costBase, base) };
      if (r.shortQuantity.sign() > 0) {
        // the part of the sale beyond holdings opens a short lot that carries its share of the net proceeds
        const q = D(t.quantity), net = D(t.gross_amount).sub(chargesTotal(t.charges)), netShort = net.mul(r.shortQuantity).div(q);
        const lot = openShortLot({ id: uid(), portfolio_id: p.id, instrument_id: t.instrument_id, date: t.trade_date, quantity: r.shortQuantity, netProceedsNative: netShort, currency: ccy, fxToBase: D(ctx.fx(ccy).rate), movement: `${txn.id}:SHORT` });
        await s.insert("lot", { id: lot.id, portfolio_id: p.id, account_id: txn.account_id, instrument_id: lot.instrument_id, open_date: lot.open_date, quantity: lot.quantity, unit_cost: lot.unit_cost, unit_cost_base: lot.unit_cost_base, currency: ccy, source_txn_id: txn.id, source_movement: lot.source_movement, closed: false });
        await s.insert("lot_movement", { lot_id: lot.id, txn_id: txn.id, kind: "SHORT_OPEN", quantity: r.shortQuantity.toString(), native_amount: netShort.toString(), base_amount: netShort.mul(ctx.fx(ccy).rate).toString(), movement_key: `${txn.id}:SHORT:${lot.id}` });
        ctx.shortQuantity = r.shortQuantity.toString();
      }
    }
    // journals: every business date must be in an open period
    const journals = postingMatrix(t, ctx);
    for (const j of journals) assertPostable(j.business_date, periods);
    for (const j of journals) {
      const h = await s.insert("journal", { portfolio_id: j.portfolio_id, source_txn_id: txn.id, event_type: j.event_type, business_date: j.business_date, posting_ts: stamp(), currency_base: base, status: "POSTED", policy_version: POLICY_VERSION, memo: null });
      let n = 0; for (const l of j.lines) await s.insert("journal_line", { journal_id: h.id, line_no: ++n, account_code: l.account_code, side: l.side, amount: l.amount, currency: l.currency, fx_rate: l.fx_rate, base_amount: l.base_amount, cash_account_id: l.cash_account_id, instrument_id: l.instrument_id, memo: l.memo });
    }
    // cash: cash-type transactions move cash on their date; trades create a settlement obligation
    const entry = async (ca, leg, date, amount, ccyE, type) => s.insert("cash_entry", { cash_account_id: ca, source_txn_id: txn.id, leg, value_date: date, posting_date: date, amount: D(amount).toString(), currency: ccyE, movement_type: type, settlement_status: "settled", restriction_type: null });
    const T = t.transaction_type, amt = t.amount != null ? D(t.amount) : null;
    if (T === "BUY" || T === "SELL") {
      const ch = chargesTotal(t.charges), pay = T === "BUY" ? D(t.gross_amount).add(ch).neg() : D(t.gross_amount).sub(ch);
      await s.insert("settlement", { cash_account_id: ctx.cashAccountId, source_txn_id: txn.id, settlement_key: `${txn.id}:SETTLE`, expected_amount: pay.toString(), currency: ccy, value_date: t.settlement_date, status: "EXPECTED" });
    } else if (T === "DEPOSIT") await entry(ctx.cashAccountId, "MAIN", t.trade_date, amt, ccy, "DEPOSIT");
    else if (T === "WITHDRAWAL") await entry(ctx.cashAccountId, "MAIN", t.trade_date, amt.neg(), ccy, "WITHDRAWAL");
    else if (T === "DIVIDEND") await entry(ctx.cashAccountId, "MAIN", t.settlement_date || t.trade_date, amt.sub(t.tax_withheld || 0), ccy, "DIVIDEND");
    else if (T === "INTEREST") await entry(ctx.cashAccountId, "MAIN", t.trade_date, amt, ccy, "INTEREST");
    else if (T === "FEE" || T === "TAX") await entry(ctx.cashAccountId, "MAIN", t.trade_date, amt.neg(), ccy, T);
    else if (T === "TRANSFER_INTERNAL") { await entry(ctx.cashAccountId, "OUT", t.trade_date, amt.neg(), ccy, "TRANSFER"); await entry(ctx.toCashAccountId, "IN", t.trade_date, amt, ccy, "TRANSFER"); }
    else if (T === "TRANSFER_PORTFOLIO") { await entry(ctx.cashAccountId, "OUT", t.trade_date, amt.neg(), ccy, "TRANSFER"); await entry(ctx.toCashAccountId, "IN", t.trade_date, amt, ccy, "TRANSFER"); }
    else if (T === "FX_CONVERSION") { await entry(ctx.cashAccountId, "SELL", t.trade_date, D(t.sell_amount).neg(), t.sell_currency, "FX"); await entry(ctx.toCashAccountId, "BUY", t.trade_date, t.buy_amount, t.buy_currency, "FX"); }
    // outbox: downstream refresh is asynchronous and idempotent
    for (const type of ["transaction.posted"]) await s.insert("outbox", { type, aggregate_id: txn.id, payload: { txn_id: txn.id, portfolio_id: p.id, business_date: txn.trade_date }, status: "PENDING", attempts: 0, dedupe_key: `${type}:${txn.id}` });
    txn = await s.update("txn", txn.id, { posted_at: stamp() });
    return event(s, txn, "POSTED", user?.id || "system");
  }

  async function reverseTransaction(user, id, { reason, date = null }) {
    const t0 = await store.get("txn", id); if (!t0) throw new HttpError(404, "transaction not found", { code: "NOT_FOUND" });
    await need(user, t0.portfolio_id, "APPROVE");
    if (!reason) throw new HttpError(400, "a reason is required", { code: "REASON_REQUIRED" });
    return store.tx(async (s) => {
      let txn = await s.get("txn", id);
      if (txn.state !== "POSTED") throw new HttpError(409, `only a POSTED transaction can be reversed (this one is ${txn.state})`, { code: "BAD_TRANSITION" });
      const periods = await periodsOf(s, txn.portfolio_id), on = date || today();
      assertPostable(on, periods);
      const journals = await s.find("journal", { source_txn_id: id });
      for (const j of journals) {
        const lines = await s.find("journal_line", { journal_id: j.id }, { order: "line_no asc" });
        const h = await s.insert("journal", { portfolio_id: j.portfolio_id, source_txn_id: id, event_type: `REV:${j.event_type}`, business_date: on, posting_ts: stamp(), currency_base: j.currency_base, status: "POSTED", reverses_id: j.id, policy_version: POLICY_VERSION, memo: reason });
        let n = 0; for (const l of reverseLines(lines, "reversal")) await s.insert("journal_line", { journal_id: h.id, line_no: ++n, account_code: l.account_code, side: l.side, amount: l.amount, currency: l.currency, fx_rate: l.fx_rate, base_amount: l.base_amount, cash_account_id: l.cash_account_id, instrument_id: l.instrument_id, memo: l.memo });
      }
      for (const m of await s.find("lot_movement", { txn_id: id })) {
        const lot = await s.get("lot", m.lot_id);
        if (m.kind === "BUY" || m.kind === "SHORT_OPEN") await s.update("lot", lot.id, { quantity: "0", closed: true });
        else if (m.kind === "SELL") await s.update("lot", lot.id, { quantity: D(lot.quantity).add(m.quantity).toString(), closed: false });
        else if (m.kind === "COVER") await s.update("lot", lot.id, { quantity: D(lot.quantity).sub(m.quantity).toString(), closed: false });
        await s.insert("lot_movement", { lot_id: lot.id, txn_id: id, kind: `REV:${m.kind}`, quantity: m.quantity, native_amount: m.native_amount, base_amount: m.base_amount, movement_key: `${id}:REV:${m.movement_key}` });
      }
      for (const e of await s.find("cash_entry", { source_txn_id: id })) if (!e.leg.startsWith("REV:")) await s.insert("cash_entry", { cash_account_id: e.cash_account_id, source_txn_id: id, leg: `REV:${e.leg}`, value_date: on, posting_date: on, amount: D(e.amount).neg().toString(), currency: e.currency, movement_type: e.movement_type, settlement_status: "settled" });
      for (const st of await s.find("settlement", { source_txn_id: id })) if (st.status === "EXPECTED") await s.update("settlement", st.id, { status: "REVERSED" });
      else if (st.status === "SETTLED") await s.insert("cash_entry", { cash_account_id: st.cash_account_id, source_txn_id: id, leg: "REV:SETTLEMENT", value_date: on, posting_date: on, amount: D(st.actual_amount).neg().toString(), currency: st.currency, movement_type: "TRADE_SETTLEMENT", settlement_status: "settled" });
      await s.insert("outbox", { type: "transaction.reversed", aggregate_id: id, payload: { txn_id: id, portfolio_id: txn.portfolio_id }, status: "PENDING", attempts: 0, dedupe_key: `transaction.reversed:${id}` });
      txn = await event(s, txn, "REVERSED", user.id, reason);
      await audit(s, user, "transaction.reverse", "txn", id, txn.portfolio_id, { reason });
      return { transaction: txn };
    }).catch((e) => { throw asHttp(e); });
  }

  async function getTransaction(user, id) { const t = await store.get("txn", id); if (!t) throw new HttpError(404, "transaction not found", { code: "NOT_FOUND" }); await need(user, t.portfolio_id, "READ"); return { transaction: t, events: await store.find("txn_event", { txn_id: id }, { order: "created_at asc" }), journals: await journalsOf(id) }; }
  async function journalsOf(txnId) { const out = []; for (const j of await store.find("journal", { source_txn_id: txnId })) out.push({ ...j, lines: await store.find("journal_line", { journal_id: j.id }, { order: "line_no asc" }) }); return out; }
  async function listTransactions(user, portfolioId, { state = null, limit = 200 } = {}) { await need(user, portfolioId, "READ"); const w = { portfolio_id: portfolioId }; if (state) w.state = state; return store.find("txn", w, { order: "created_at desc", limit: Math.min(1000, limit) }); }

  // ------------------------------------------------------------ imports (batch maker-checker)
  async function importBatch(user, portfolioId, { source, file_hash, rows }) {
    await need(user, portfolioId, "WRITE");
    if (!file_hash || !Array.isArray(rows)) throw new HttpError(400, "file_hash and rows are required", { code: "BAD_REQUEST" });
    return store.tx(async (s) => {
      const dup = (await s.find("import_batch", { portfolio_id: portfolioId, file_hash }))[0];
      if (dup) return { batch: dup, replayed: true };
      let b = await s.insert("import_batch", { portfolio_id: portfolioId, source: source || "FILE", file_hash, status: "RECEIVED", rows_total: rows.length, rows_ok: 0, rows_failed: 0, created_by: user.id, summary: {} });
      let ok = 0, bad = 0;
      for (const [i, raw] of rows.entries()) {
        const t = canonical({ ...raw, portfolio_id: portfolioId, source_system: source || "IMPORT", hold_for_approval: true });
        const ctx = await ctxFor(s, t), v = validateTransaction(t, ctx);
        await s.insert("import_row", { batch_id: b.id, row_no: i + 1, status: v.errors.length ? "REJECTED" : "VALID", raw, errors: v.errors, transaction_id: null });
        if (v.errors.length) bad++; else ok++;
      }
      b = await s.update("import_batch", b.id, { status: ok ? "PENDING_APPROVAL" : "REJECTED", rows_ok: ok, rows_failed: bad, summary: { ok, failed: bad } });
      await audit(s, user, "import.receive", "import_batch", b.id, portfolioId, { ok, failed: bad });
      return { batch: b };
    });
  }
  async function approveImport(user, batchId) {
    const b0 = await store.get("import_batch", batchId); if (!b0) throw new HttpError(404, "batch not found", { code: "NOT_FOUND" });
    await need(user, b0.portfolio_id, "APPROVE");
    if (policy.approval.makerChecker && !policy.approval.selfApproval && b0.created_by === user.id) throw new HttpError(403, "the person who uploaded a batch cannot approve it", { code: "SELF_APPROVAL" });
    if (b0.status !== "PENDING_APPROVAL") throw new HttpError(409, `batch is ${b0.status}`, { code: "BAD_TRANSITION" });
    const rows = (await store.find("import_row", { batch_id: batchId })).filter((r) => r.status === "VALID");
    const results = [];
    for (const r of rows) {
      try {
        const res = await submitTransactionAs(b0, user, { ...r.raw, source_system: b0.source || "IMPORT", hold_for_approval: false });
        await store.update("import_row", r.id, { status: res.transaction.state === "POSTED" ? "POSTED" : res.transaction.state, transaction_id: res.transaction.id }); results.push({ row_no: r.row_no, state: res.transaction.state });
      } catch (e) { await store.update("import_row", r.id, { status: "FAILED", errors: [{ code: e.body?.code || "ERROR", message: e.message }] }); results.push({ row_no: r.row_no, state: "FAILED", error: e.message }); }
    }
    await store.tx(async (s) => { await s.update("import_batch", batchId, { status: "APPROVED" }); await s.insert("approval", { subject_kind: "import_batch", subject_id: batchId, requested_by: b0.created_by, decided_by: user.id, decision: "APPROVED", decided_at: stamp() }); await audit(s, user, "import.approve", "import_batch", batchId, b0.portfolio_id, { rows: results.length }); });
    return { batch_id: batchId, results };
  }
  const submitTransactionAs = (b, user, raw) => submitTransaction(user, { ...raw, portfolio_id: b.portfolio_id, idempotency_key: raw.idempotency_key || `${b.source}:${b.file_hash}:${raw.source_transaction_id || raw.row_no || fingerprint({ ...raw, portfolio_id: b.portfolio_id })}` });

  // ------------------------------------------------------------ cash + settlement
  async function cashView(user, portfolioId, asOf = today()) {
    await need(user, portfolioId, "READ");
    const out = [];
    for (const ca of await store.find("cash_account", { portfolio_id: portfolioId })) {
      const entries = await store.find("cash_entry", { cash_account_id: ca.id }), obligations = await store.find("settlement", { cash_account_id: ca.id }), holds = (await store.find("cash_hold", { cash_account_id: ca.id })).map((h) => ({ type: h.type, amount: h.amount, from: h.from_date, released: h.released }));
      const b = balances({ entries: entries.map((e) => ({ ...e, amount: D(e.amount) })), obligations, holds, asOf, rule: policy.availableCash });
      out.push({ cash_account_id: ca.id, currency: ca.currency, account_id: ca.account_id, ...b });
    }
    return { as_of: asOf, accounts: out };
  }
  async function cashForecast(user, portfolioId, asOf = today()) {
    const p = await need(user, portfolioId, "READ"), cal = calendarFor(p);
    const cas = await store.find("cash_account", { portfolio_id: portfolioId }), entries = [], obligations = [];
    for (const ca of cas) { entries.push(...(await store.find("cash_entry", { cash_account_id: ca.id })).map((e) => ({ ...e, amount: D(e.amount) }))); obligations.push(...await store.find("settlement", { cash_account_id: ca.id })); }
    return forecast({ entries, obligations, today: asOf, calendar: cal });
  }
  async function addHold(user, portfolioId, b) {
    await need(user, portfolioId, "APPROVE");
    return store.tx(async (s) => { const h = await s.insert("cash_hold", { cash_account_id: b.cash_account_id, type: b.type, amount: D(b.amount).toString(), from_date: b.from_date || today(), released: false, reason: b.reason || null }); await audit(s, user, "cash.hold", "cash_hold", h.id, portfolioId, b); return h; });
  }
  async function settle(user, portfolioId, b) {
    await need(user, portfolioId, "WRITE");
    return store.tx(async (s) => {
      const cas = (await s.find("cash_account", { portfolio_id: portfolioId })).map((c) => c.id);
      const obs = []; for (const id of cas) obs.push(...await s.find("settlement", { cash_account_id: id }));
      let ob = b.settlement_id ? obs.find((o) => o.id === b.settlement_id) : null, how = "ID";
      if (!ob) { const m = matchSettlement(obs, { cash_account_id: b.cash_account_id, currency: b.currency, reference: b.reference, amount: b.amount, value_date: b.value_date }); if (!m?.obligation) throw new HttpError(m?.how === "AMBIGUOUS" ? 409 : 404, m?.how === "AMBIGUOUS" ? "more than one settlement matches" : "no matching settlement obligation", { code: m?.how === "AMBIGUOUS" ? "AMBIGUOUS" : "NOT_FOUND" }); ob = m.obligation; how = m.how; }
      if (ob.status === "SETTLED") return { settlement: ob, duplicate: true };
      const r = confirmSettlement(ob, { amount: b.amount ?? ob.expected_amount, value_date: b.value_date || ob.value_date }, { newId: uid() });
      await s.insert("cash_entry", { cash_account_id: r.cashEntry.cash_account_id, source_txn_id: r.cashEntry.source_transaction_id || ob.source_txn_id, leg: "SETTLEMENT", value_date: r.cashEntry.value_date, posting_date: r.cashEntry.posting_date, amount: r.cashEntry.amount, currency: r.cashEntry.currency, movement_type: "TRADE_SETTLEMENT", settlement_status: "settled" });
      const upd = await s.update("settlement", ob.id, { status: "SETTLED", actual_amount: r.obligationUpdate.actual_amount, actual_date: r.obligationUpdate.actual_date, exception: r.exception });
      await s.insert("outbox", { type: "cash.updated", aggregate_id: ob.cash_account_id, payload: { cash_account_id: ob.cash_account_id, portfolio_id: portfolioId }, status: "PENDING", attempts: 0, dedupe_key: `cash.updated:${ob.id}` });
      await audit(s, user, "settlement.confirm", "settlement", ob.id, portfolioId, { how, exception: r.exception });
      return { settlement: upd, exception: r.exception, matched_by: how };
    });
  }

  // ------------------------------------------------------------ positions + corporate actions
  async function positions(user, portfolioId, asOf = today()) {
    await need(user, portfolioId, "READ");
    const lots = (await store.find("lot", { portfolio_id: portfolioId })).filter((l) => l.open_date <= asOf);
    const prices = await priceMap(store, asOf);
    const p = await store.get("portfolio", portfolioId);
    const rows = snapshot(lots.map((l) => ({ ...l })), prices, (c) => (c === p.base_currency ? 1 : D(1)), p.base_currency);
    return { as_of: asOf, base_currency: p.base_currency, positions: rows, lots: lots.filter((l) => !l.closed) };
  }
  async function priceMap(s, asOf) {
    const rows = latestVersion(await s.find("price"), (r) => `${r.instrument_id}|${r.observed_at}|${r.source}`).filter((r) => r.observed_at <= asOf);
    const m = {}; for (const r of rows.sort((a, b) => (a.observed_at < b.observed_at ? -1 : 1))) m[r.instrument_id] = { price: r.price, currency: r.currency, price_type: r.price_type, observed_at: r.observed_at, quality: r.quality };
    return m;
  }
  async function addCorporateAction(user, b) {
    if (!user || user.role !== "admin" && !(await anyLevel(user, LEVEL.APPROVE))) throw new HttpError(403, "needs approve access", { code: "FORBIDDEN" });
    const errs = validateCorporateAction(b); if (errs.length) throw new HttpError(422, errs.join("; "), { code: "BAD_EVENT" });
    return store.tx(async (s) => { const ca = await s.insert("corporate_action", { instrument_id: b.instrument_id, type: b.type, ex_date: b.ex_date, record_date: b.record_date, pay_date: b.pay_date || null, ratio: b.ratio ?? null, cash_per_share: b.cash_per_share ?? null, new_instrument_id: b.new_instrument_id || null, cost_share: b.cost_share ?? null, status: "ANNOUNCED" }); await audit(s, user, "corporate_action.add", "corporate_action", ca.id, null, b); return ca; });
  }
  /** Apply an announced quantity event to every portfolio holding the instrument on the record date. Idempotent through the lot movement keys. */
  async function applyCorporateAction(user, id) {
    const ca = await store.get("corporate_action", id); if (!ca) throw new HttpError(404, "event not found", { code: "NOT_FOUND" });
    if (!user || user.role !== "admin" && !(await anyLevel(user, LEVEL.APPROVE))) throw new HttpError(403, "needs approve access", { code: "FORBIDDEN" });
    if (ca.status === "APPLIED") return { corporate_action: ca, already_applied: true };
    return store.tx(async (s) => {
      const lots = (await s.find("lot")).filter((l) => l.instrument_id === ca.instrument_id && !l.closed && l.open_date <= ca.record_date);
      const byPortfolio = {}; for (const l of lots) (byPortfolio[l.portfolio_id] ||= []).push(l);
      const out = [];
      for (const [pid, pl] of Object.entries(byPortfolio)) {
        const key = `CA:${ca.id}:${pid}`;
        if ((await s.find("lot", { source_movement: `${key}:0` })).length) continue;
        if (ca.type === "CASH_DIVIDEND") {
          const q = sum(pl.map((l) => l.quantity)), cash = q.mul(ca.cash_per_share);
          const acct = pl[0].account_id; const inst = await s.get("instrument", ca.instrument_id);
          await s.insert("lot_movement", { lot_id: pl[0].id, txn_id: null, kind: "CA_DIVIDEND", quantity: q.toString(), native_amount: cash.toString(), base_amount: cash.toString(), movement_key: `${key}:DIV` });
          out.push({ portfolio_id: pid, dividend_cash: cash.toString(), currency: inst.currency, account_id: acct }); continue;
        }
        const r = applyCorporateActionToLots(pl.map((l) => ({ ...l })), { ...ca, id: key }, { newLotId: () => uid() });
        for (const id2 of r.touched) { const l = r.lots.find((x) => x.id === id2); await s.update("lot", id2, { quantity: l.quantity, unit_cost: l.unit_cost, unit_cost_base: l.unit_cost_base, closed: l.closed }); }
        let i = 0; for (const c of r.created) await s.insert("lot", { id: c.id, portfolio_id: c.portfolio_id, account_id: c.account_id, instrument_id: c.instrument_id, open_date: c.open_date, quantity: c.quantity, unit_cost: c.unit_cost, unit_cost_base: c.unit_cost_base, currency: c.currency, source_txn_id: null, source_movement: `${key}:${i++}`, closed: false });
        if (!r.created.length && r.touched.length) await s.insert("lot_movement", { lot_id: r.touched[0], txn_id: null, kind: `CA_${ca.type}`, quantity: "0", native_amount: "0", base_amount: "0", movement_key: `${key}:QTY` });
        out.push({ portfolio_id: pid, lots: r.touched.length });
      }
      const upd = await s.update("corporate_action", id, { status: "APPLIED", applied_at: stamp() });
      await audit(s, user, "corporate_action.apply", "corporate_action", id, null, { portfolios: out.length });
      return { corporate_action: upd, applied: out };
    });
  }

  // ------------------------------------------------------------ periods
  /** Closing is manual (Sir, 18 Dec 2026: no monthly rule for now). Provision: when policy.approval.periodCloseSecondApprover is true,
   *  the first person only REQUESTS the close and a different person completes it. */
  async function closePeriod(user, portfolioId, { start, end, lock = false }) {
    await need(user, portfolioId, "APPROVE");
    return store.tx(async (s) => {
      const ex = (await s.find("period", { portfolio_id: portfolioId, period_start: start }))[0], second = policy.approval.periodCloseSecondApprover;
      let state = lock ? "LOCKED" : "CLOSED";
      if (second) {
        if (ex?.state === "CLOSE_REQUESTED") { if (ex.closed_by === user.id) throw new HttpError(403, "a different person must complete the close", { code: "SELF_APPROVAL" }); }
        else state = "CLOSE_REQUESTED";
      }
      const row = { portfolio_id: portfolioId, period_start: start, period_end: end, state, closed_by: ex?.state === "CLOSE_REQUESTED" ? ex.closed_by : user.id, closed_at: stamp() };
      const pr = ex ? await s.update("period", ex.id, row) : await s.insert("period", row);
      await audit(s, user, state === "CLOSE_REQUESTED" ? "period.close_requested" : lock ? "period.lock" : "period.close", "period", pr.id, portfolioId, { start, end }); return pr;
    });
  }
  async function reopenPeriod(user, portfolioId, { start, reason }) {
    await need(user, portfolioId, "ADMIN"); if (!reason) throw new HttpError(400, "a reason is required", { code: "REASON_REQUIRED" });
    return store.tx(async (s) => { const ex = (await s.find("period", { portfolio_id: portfolioId, period_start: start }))[0]; if (!ex) throw new HttpError(404, "period not found", { code: "NOT_FOUND" }); const pr = await s.update("period", ex.id, { state: "OPEN" }); await audit(s, user, "period.reopen", "period", ex.id, portfolioId, { reason }); return pr; });
  }

  // ------------------------------------------------------------ ledger reports
  async function trial(user, portfolioId, asOf = today()) {
    await need(user, portfolioId, "READ");
    const lines = [];
    for (const j of (await store.find("journal", { portfolio_id: portfolioId })).filter((j) => j.business_date <= asOf)) for (const l of await store.find("journal_line", { journal_id: j.id })) lines.push({ ...l, base_amount: D(l.base_amount) });
    const tb = trialBalance(lines);
    return { as_of: asOf, balanced: tb.balanced, debit: tb.debit.toString(2), credit: tb.credit.toString(2), rows: tb.rows.map((r) => ({ code: r.code, name: r.name, debit: r.debit.toString(2), credit: r.credit.toString(2), net: r.net.toString(2) })) };
  }

  // ------------------------------------------------------------ NAV
  async function buildNavInput(s, p, asOf) {
    const base = p.base_currency, lots = (await s.find("lot", { portfolio_id: p.id })).filter((l) => !l.closed && l.open_date <= asOf);
    const prices = await priceMap(s, asOf);
    const qty = {}; for (const l of lots) { const r = (qty[l.instrument_id] ||= { instrument_id: l.instrument_id, quantity: ZERO, currency: l.currency }); r.quantity = r.quantity.add(l.quantity); }
    const instruments = {}; for (const id of Object.keys(qty)) instruments[id] = await s.get("instrument", id);
    const positions = Object.values(qty).map((r) => ({ instrument_id: r.instrument_id, quantity: r.quantity.toString(), currency: r.currency, multiplier: instruments[r.instrument_id]?.multiplier || 1, kind: instruments[r.instrument_id]?.kind }));
    const cashAccounts = [], receivables = [], payables = [];
    for (const ca of await s.find("cash_account", { portfolio_id: p.id })) {
      const entries = (await s.find("cash_entry", { cash_account_id: ca.id })).filter((e) => e.posting_date <= asOf);
      const holds = (await s.find("cash_hold", { cash_account_id: ca.id })).filter((h) => !h.released && h.type === "MARGIN" && h.from_date <= asOf);
      cashAccounts.push({ cash_account_id: ca.id, currency: ca.currency, ledger: sum(entries.map((e) => e.amount)).toString(), margin: sum(holds.map((h) => h.amount)).toString() });
      for (const o of await s.find("settlement", { cash_account_id: ca.id })) {
        const tx = await s.get("txn", o.source_txn_id); if (!tx || tx.trade_date > asOf || tx.state === "REVERSED") continue;
        if (o.status === "EXPECTED" || (o.status === "SETTLED" && o.actual_date > asOf)) (D(o.expected_amount).sign() > 0 ? receivables : payables).push({ memo: `settlement ${o.source_txn_id}`, amount: D(o.expected_amount).abs().toString(), currency: o.currency });
      }
    }
    const fxCache = {}; const ccys = new Set([...cashAccounts.map((c) => c.currency), ...positions.map((x) => x.currency), ...Object.values(prices).map((x) => x.currency), ...receivables.map((x) => x.currency), ...payables.map((x) => x.currency)]);
    for (const c of ccys) if (c !== base) { try { fxCache[c] = await fxFor(s, c, base, asOf); } catch { fxCache[c] = null; } }
    return { asOf, baseCurrency: base, cashAccounts, positions, prices, derivatives: [], fx: (c) => fxCache[c] || null, receivables, payables };
  }
  async function runNav(user, portfolioId, asOf = today(), { restates = null } = {}) {
    const p = await need(user, portfolioId, "WRITE");
    return store.tx(async (s) => {
      const input = await buildNavInput(s, p, asOf), result = computeNav(input, policy);
      const prevRun = (await s.find("nav_run", { portfolio_id: portfolioId, status: "APPROVED" })).filter((r) => r.as_of < asOf).sort((a, b) => (a.as_of < b.as_of ? 1 : -1))[0];
      const mv = prevRun ? movementCheck(prevRun.nav, result.nav, await netFlows(s, portfolioId, prevRun.as_of, asOf), policy) : null; if (mv) result.warnings.push(mv);
      const openBreaks = (await s.find("recon_exception")).filter((e) => !["RESOLVED", "WAIVED"].includes(e.state)).length;
      let run = newNavRun({ id: uid(), portfolio_id: portfolioId, as_of: asOf, requested_by: user.id, watermark: { lots: input.positions.length, cash_accounts: input.cashAccounts.length, price_count: Object.keys(input.prices).length }, result, restates_run_id: restates?.restates_run_id || null, restatement_reason: restates?.restatement_reason || null });
      run = markProvisional(run, openBreaks, policy);
      const row = await s.insert("nav_run", { id: run.id, portfolio_id: portfolioId, as_of: asOf, status: run.status, nav: run.nav, provisional: run.provisional, requested_by: user.id, restates_run_id: run.restates_run_id, restatement_reason: run.restatement_reason, calc_version: run.calc_version, policy_version: run.policy_version, watermark: run.watermark, result });
      await audit(s, user, "nav.run", "nav_run", row.id, portfolioId, { status: row.status, nav: row.nav });
      return { run: row };
    }).catch((e) => { throw asHttp(e); });
  }
  async function netFlows(s, portfolioId, from, to) {
    let sumF = ZERO;
    for (const t of await s.find("txn", { portfolio_id: portfolioId, state: "POSTED" })) if (["DEPOSIT", "WITHDRAWAL"].includes(t.type) && t.trade_date > from && t.trade_date <= to) sumF = sumF.add(D(t.gross_amount).mul(t.type === "DEPOSIT" ? 1 : -1));
    return sumF.toString();
  }
  async function submitNav(user, runId) { const r = await store.get("nav_run", runId); if (!r) throw new HttpError(404, "NAV run not found", { code: "NOT_FOUND" }); await need(user, r.portfolio_id, "WRITE"); return store.tx(async (s) => { const n = submitForApproval({ ...r }); const row = await s.update("nav_run", runId, { status: n.status }); await audit(s, user, "nav.submit", "nav_run", runId, r.portfolio_id, {}); return { run: row }; }).catch((e) => { throw asHttp(e); }); }
  async function approveNav(user, runId) {
    const r = await store.get("nav_run", runId); if (!r) throw new HttpError(404, "NAV run not found", { code: "NOT_FOUND" });
    await need(user, r.portfolio_id, "APPROVE");
    return store.tx(async (s) => {
      const n = approveRun({ ...r }, user.id, policy);
      const row = await s.update("nav_run", runId, { status: n.status, approved_by: user.id });
      await s.insert("nav_snapshot", { run_id: runId, portfolio_id: r.portfolio_id, as_of: r.as_of, nav: r.nav, components: r.result.components });
      if (r.restates_run_id) await s.update("nav_run", r.restates_run_id, { status: "SUPERSEDED" });
      await s.insert("approval", { subject_kind: "nav_run", subject_id: runId, requested_by: r.requested_by, decided_by: user.id, decision: "APPROVED", decided_at: stamp() });
      await s.insert("outbox", { type: "nav.approved", aggregate_id: runId, payload: { run_id: runId, portfolio_id: r.portfolio_id, as_of: r.as_of }, status: "PENDING", attempts: 0, dedupe_key: `nav.approved:${runId}` });
      await audit(s, user, "nav.approve", "nav_run", runId, r.portfolio_id, { nav: r.nav });
      return { run: row };
    }).catch((e) => { throw asHttp(e); });
  }
  async function restateNav(user, runId, { reason }) {
    const r = await store.get("nav_run", runId); if (!r) throw new HttpError(404, "NAV run not found", { code: "NOT_FOUND" });
    await need(user, r.portfolio_id, "WRITE");
    const plan = planRestatement(r, { reason, requestedBy: user.id });
    const out = await runNav(user, r.portfolio_id, r.as_of, { restates: plan });
    return { ...out, affected: plan.affected };
  }
  async function getNav(user, runId) { const r = await store.get("nav_run", runId); if (!r) throw new HttpError(404, "NAV run not found", { code: "NOT_FOUND" }); await need(user, r.portfolio_id, "READ"); return { run: r }; }
  async function listNav(user, portfolioId) { await need(user, portfolioId, "READ"); return store.find("nav_run", { portfolio_id: portfolioId }, { order: "as_of desc" }); }

  // ------------------------------------------------------------ performance + risk (only from APPROVED NAV snapshots)
  async function navSeries(s, portfolioId) { return (await s.find("nav_snapshot", { portfolio_id: portfolioId })).map((x) => ({ date: x.as_of, nav: x.nav })).sort((a, b) => (a.date < b.date ? -1 : 1)); }
  async function externalFlows(s, portfolioId) {
    const out = [];
    for (const t of await s.find("txn", { portfolio_id: portfolioId })) {
      if (!["DEPOSIT", "WITHDRAWAL", "TRANSFER_PORTFOLIO"].includes(t.type) || !["POSTED", "REVERSED"].includes(t.state)) continue;
      if (t.state === "REVERSED") continue;
      const j = (await s.find("journal", { source_txn_id: t.id }))[0]; const lines = j ? await s.find("journal_line", { journal_id: j.id }) : [];
      const cap = lines.find((l) => l.account_code === "3100" || l.account_code === "3200"); const baseAmt = cap ? D(cap.base_amount) : D(t.gross_amount);
      out.push({ date: t.trade_date, amount: t.type === "DEPOSIT" ? baseAmt : baseAmt.neg() });
    }
    return out;
  }
  async function runPerformance(user, portfolioId, asOf = today()) {
    await need(user, portfolioId, "WRITE");
    return store.tx(async (s) => {
      const navs = (await navSeries(s, portfolioId)).filter((n) => n.date <= asOf);
      if (navs.length < 2) throw new HttpError(422, "need at least two approved NAV snapshots", { code: "NO_NAV_HISTORY" });
      const flows = (await externalFlows(s, portfolioId)).map((f) => ({ date: f.date, amount: f.amount.toString() }));
      const daily = dailyReturns(navs, flows, policy.performance), tw = twrrSummary(daily.returns, asOf, policy.performance);
      const inv = [...flows.map((f) => ({ date: f.date, amount: D(f.amount).neg().toString() }))], last = navs[navs.length - 1];
      const first = navs[0]; if (!inv.some((f) => f.date <= first.date)) inv.unshift({ date: first.date, amount: D(first.nav).neg().toString() });
      const x = xirr(inv, { date: last.date, value: last.nav });
      const lastRun = (await s.find("nav_run", { portfolio_id: portfolioId, status: "APPROVED" })).find((r) => r.as_of === last.date);
      const result = { twrr: tw, xirr: x, undefined_days: daily.undefinedDays, observations: daily.returns.length, flow_timing: policy.performance.flowTiming };
      const ex = (await s.find("performance_run", { portfolio_id: portfolioId, as_of: asOf, nav_run_id: lastRun?.id || null }))[0];
      const row = ex ? await s.update("performance_run", ex.id, { result, calc_version: "1.0.0" }) : await s.insert("performance_run", { portfolio_id: portfolioId, as_of: asOf, nav_run_id: lastRun?.id || null, calc_version: "1.0.0", result });
      await audit(s, user, "performance.run", "performance_run", row.id, portfolioId, {}); return { run: row };
    }).catch((e) => { throw asHttp(e); });
  }
  async function runRisk(user, portfolioId, asOf = today()) {
    await need(user, portfolioId, "WRITE");
    return store.tx(async (s) => {
      const navs = (await navSeries(s, portfolioId)).filter((n) => n.date <= asOf);
      if (navs.length < 3) throw new HttpError(422, "need at least three approved NAV snapshots", { code: "NO_NAV_HISTORY" });
      const flows = (await externalFlows(s, portfolioId)).map((f) => ({ date: f.date, amount: f.amount.toString() })), daily = dailyReturns(navs, flows, policy.performance);
      const result = riskRun({ returns: daily.returns.map((r) => r.r), nav: Number(navs[navs.length - 1].nav), asOf, policy });
      const lastRun = (await s.find("nav_run", { portfolio_id: portfolioId, status: "APPROVED" })).find((r) => r.as_of === navs[navs.length - 1].date);
      const row = await s.insert("risk_run", { portfolio_id: portfolioId, as_of: asOf, nav_run_id: lastRun?.id || uid(), calc_version: "1.0.0", result }).catch(async (e) => { if (e.code === "23505") return (await s.find("risk_run", { portfolio_id: portfolioId, as_of: asOf, nav_run_id: lastRun?.id }))[0]; throw e; });
      // limits
      const defs = (await s.find("limit_def", { portfolio_id: portfolioId })).filter((l) => l.active), open = await s.find("limit_breach", { portfolio_id: portfolioId });
      const values = { volatility: result.suite?.vol ?? result.suite?.volatility ?? null, max_drawdown: result.suite?.maxDrawdown != null ? Math.abs(result.suite.maxDrawdown) : null };
      const ev = evaluateLimits(defs.map((l) => ({ id: l.id, metric: l.metric, comparator: l.comparator, warn: l.warn == null ? null : Number(l.warn), breach: l.breach == null ? null : Number(l.breach), critical: l.critical == null ? null : Number(l.critical), owner: l.owner })), values, open);
      for (const o of ev.open) await s.insert("limit_breach", { limit_id: o.limit_id, portfolio_id: portfolioId, severity: o.severity, value: String(o.value), opened_at: stamp(), owner: o.owner });
      for (const r of ev.resolve) await s.update("limit_breach", r.id, { resolved_at: stamp() });
      await audit(s, user, "risk.run", "risk_run", row.id, portfolioId, { breaches: ev.open.length });
      return { run: row, limits: ev.status, opened: ev.open };
    }).catch((e) => { throw asHttp(e); });
  }
  async function setLimit(user, portfolioId, b) {
    await need(user, portfolioId, "APPROVE");
    return store.tx(async (s) => { const ex = (await s.find("limit_def", { portfolio_id: portfolioId, metric: b.metric }))[0]; const row = { portfolio_id: portfolioId, metric: b.metric, comparator: b.comparator || "<=", warn: b.warn ?? null, breach: b.breach ?? null, critical: b.critical ?? null, owner: b.owner || null, active: b.active !== false }; const r = ex ? await s.update("limit_def", ex.id, row) : await s.insert("limit_def", row); await audit(s, user, "limit.set", "limit_def", r.id, portfolioId, b); return r; });
  }

  // ------------------------------------------------------------ reconciliation
  async function reconcile(user, portfolioId, { kind, as_of = today(), external = [], internal = null }) {
    await need(user, portfolioId, "WRITE");
    const int = internal || (await internalFor(portfolioId, kind, as_of));
    const res = runRecon(kind, int, external);
    return store.tx(async (s) => {
      const run = await s.insert("recon_run", { portfolio_id: portfolioId, kind, as_of, status: res.summary.status, summary: res.summary, created_by: user.id });
      for (const e of res.exceptions) await s.insert("recon_exception", { run_id: run.id, kind: e.kind, key: e.key, state: "OPEN", detail: e });
      await audit(s, user, "recon.run", "recon_run", run.id, portfolioId, res.summary);
      return { run, summary: res.summary, exceptions: res.exceptions };
    });
  }
  async function internalFor(portfolioId, kind, asOf) {
    if (kind === "POSITIONS") { const pos = await positions({ role: "admin", id: "system" }, portfolioId, asOf); return pos.positions.map((x) => ({ account: "ALL", instrument_id: x.instrument_id, quantity: x.quantity, market_value: x.market_value_base || "0" })); }
    if (kind === "CASH") { const out = []; for (const ca of await store.find("cash_account", { portfolio_id: portfolioId })) for (const e of await store.find("cash_entry", { cash_account_id: ca.id })) out.push({ cash_account_id: ca.id, value_date: e.value_date, currency: e.currency, amount: e.amount }); return out; }
    if (kind === "TRADES") return (await store.find("txn", { portfolio_id: portfolioId })).filter((t) => TRADE_TYPES.includes(t.type) && t.state === "POSTED").map((t) => ({ account: t.account_id, broker_txn_id: t.source_txn_id, fingerprint: t.fingerprint, quantity: t.quantity, price: t.price, gross_amount: t.gross_amount, net_amount: t.net_amount || t.gross_amount }));
    if (kind === "NAV") return (await store.find("nav_run", { portfolio_id: portfolioId, status: "APPROVED" })).map((r) => ({ portfolio_id: portfolioId, as_of: r.as_of, nav: r.nav }));
    return [];
  }
  async function resolveRecon(user, exceptionId, { state, reason }) {
    const ex = await store.get("recon_exception", exceptionId); if (!ex) throw new HttpError(404, "exception not found", { code: "NOT_FOUND" });
    const run = await store.get("recon_run", ex.run_id); await need(user, run.portfolio_id, "APPROVE");
    try { const r = resolveException(ex, { state, reason, by: user.id, openedBy: run.created_by }); return await store.tx(async (s) => { const u = await s.update("recon_exception", exceptionId, { state: r.state, resolution_reason: r.resolution_reason, resolved_by: r.resolved_by }); await audit(s, user, "recon.resolve", "recon_exception", exceptionId, run.portfolio_id, { state, reason }); return u; }); }
    catch (e) { throw e.code === "SELF_REVIEW" ? new HttpError(403, e.message, { code: e.code }) : e.code === "REASON_REQUIRED" ? new HttpError(400, e.message, { code: e.code }) : e; }
  }

  // ------------------------------------------------------------ investors, units, subscriptions and redemptions
  async function addInvestor(user, portfolioId, b) {
    await need(user, portfolioId, "WRITE");
    if (!b.name) throw new HttpError(400, "name is required", { code: "BAD_REQUEST" });
    return store.tx(async (s) => { const r = await s.insert("investor", { portfolio_id: portfolioId, name: b.name, ref: b.ref || b.name, status: "ACTIVE" }); await audit(s, user, "investor.add", "investor", r.id, portfolioId, { name: b.name }); return r; });
  }
  async function approvedNavOn(s, portfolioId, date) {
    const snaps = (await s.find("nav_snapshot", { portfolio_id: portfolioId })).filter((x) => x.as_of === date);
    if (!snaps.length) throw new HttpError(422, `there is no approved NAV for ${date}; run and approve one first`, { code: "NO_APPROVED_NAV" });
    return snaps[0];
  }
  /** Units are struck at the approved NAV of the trade date, over the units outstanding BEFORE this transaction. */
  async function requestUnitTxn(user, portfolioId, b, { idempotencyKey = null } = {}) {
    await need(user, portfolioId, "WRITE");
    const key = idempotencyKey || b.idempotency_key || `UNIT:${portfolioId}:${b.investor_id}:${b.kind}:${b.trade_date}:${D(b.amount).toString()}`;
    return store.tx(async (s) => {
      const ex = (await s.find("unit_txn", { idempotency_key: key }))[0]; if (ex) return { unit_txn: ex, replayed: true };
      const inv = await s.get("investor", b.investor_id); if (!inv || inv.portfolio_id !== portfolioId) throw new HttpError(404, "investor not found", { code: "NOT_FOUND" });
      const snap = await approvedNavOn(s, portfolioId, b.trade_date), reg = await s.find("unit_txn", { portfolio_id: portfolioId });
      const approvedBefore = reg.filter((u) => u.state === "APPROVED");
      const priced = strike({ kind: b.kind, amount: b.amount, nav: snap.nav, outstanding: unitsOutstanding(approvedBefore), investorUnits: unitsOf(approvedBefore, b.investor_id) });
      const row = await s.insert("unit_txn", { portfolio_id: portfolioId, investor_id: b.investor_id, kind: b.kind, trade_date: b.trade_date, amount: D(b.amount).toString(), nav_run_id: snap.run_id, nav_per_unit: priced.nav_per_unit, units: priced.units, state: "PENDING_APPROVAL", idempotency_key: key, requested_by: user.id, reason: b.reason || null });
      await audit(s, user, "unit.request", "unit_txn", row.id, portfolioId, { kind: b.kind, amount: row.amount }); return { unit_txn: row };
    }).catch((e) => { throw asHttp(e); });
  }
  async function decideUnitTxn(user, id, approve, { reason = null } = {}) {
    const u0 = await store.get("unit_txn", id); if (!u0) throw new HttpError(404, "unit transaction not found", { code: "NOT_FOUND" });
    await need(user, u0.portfolio_id, "APPROVE");
    return store.tx(async (s) => {
      const u = await s.get("unit_txn", id); if (u.state !== "PENDING_APPROVAL") throw new HttpError(409, `unit transaction is ${u.state}`, { code: "BAD_TRANSITION" });
      if (policy.approval.makerChecker && !policy.approval.selfApproval && u.requested_by === user.id) throw new HttpError(403, "the person who requested a unit transaction cannot approve it", { code: "SELF_APPROVAL" });
      let row = u;
      if (approve) {
        // the units were struck at request time; re-check against the register as it stands now so two requests cannot over-redeem
        const approved = (await s.find("unit_txn", { portfolio_id: u.portfolio_id })).filter((x) => x.state === "APPROVED");
        if (u.kind === "REDEMPTION" && D(u.units).gt(unitsOf(approved, u.investor_id))) throw new HttpError(422, "the investor no longer holds enough units", { code: "INSUFFICIENT_UNITS" });
      }
      row = await s.update("unit_txn", id, { state: approve ? "APPROVED" : "REJECTED", approved_by: user.id, reason: reason || u.reason });
      await s.insert("approval", { subject_kind: "unit_txn", subject_id: id, requested_by: u.requested_by, decided_by: user.id, decision: approve ? "APPROVED" : "REJECTED", reason, decided_at: stamp() });
      await audit(s, user, approve ? "unit.approve" : "unit.reject", "unit_txn", id, u.portfolio_id, { reason }); return { unit_txn: row };
    }).catch((e) => { throw asHttp(e); });
  }
  async function unitRegister(user, portfolioId, asOf = today()) {
    await need(user, portfolioId, "READ");
    const reg = (await store.find("unit_txn", { portfolio_id: portfolioId })).filter((u) => u.trade_date <= asOf), ok = reg.filter((u) => u.state === "APPROVED");
    const snaps = (await store.find("nav_snapshot", { portfolio_id: portfolioId })).filter((x) => x.as_of <= asOf).sort((a, b) => (a.as_of < b.as_of ? 1 : -1)), last = snaps[0];
    const out = unitsOutstanding(ok), npu = last && !out.isZero() ? navPerUnit(last.nav, out) : null;
    const investors = await store.find("investor", { portfolio_id: portfolioId });
    return { as_of: asOf, units_outstanding: out.toString(), nav_date: last?.as_of || null, nav: last?.nav || null, nav_per_unit: npu ? npu.toString() : null, investors: npu ? registerView(ok, npu).map((r) => ({ ...r, name: investors.find((i) => i.id === r.investor_id)?.name })) : [], transactions: reg };
  }

  // ------------------------------------------------------------ fees
  async function setFeeSchedule(user, portfolioId, b) {
    await need(user, portfolioId, "APPROVE");
    const errs = validateSchedule(b); if (errs.length) throw new HttpError(422, errs.join("; "), { code: "BAD_SCHEDULE" });
    return store.tx(async (s) => {
      const ex = (await s.find("fee_schedule", { portfolio_id: portfolioId }))[0];
      const row = { portfolio_id: portfolioId, mgmt_pct: D(b.mgmt_pct || 0).toString(), perf_pct: D(b.perf_pct || 0).toString(), hurdle_pct: D(b.hurdle_pct || 0).toString(), hwm: b.hwm != null ? D(b.hwm).toString() : ex?.hwm ?? null, crystallise: b.crystallise || ex?.crystallise || "YEARLY", effective_from: b.effective_from || ex?.effective_from || today(), updated_by: user.id };
      const r = ex ? await s.update("fee_schedule", ex.id, row) : await s.insert("fee_schedule", row);
      await audit(s, user, "fee.schedule", "fee_schedule", r.id, portfolioId, b); return { schedule: r };
    }).catch((e) => { throw asHttp(e); });
  }
  /** Accrues the management fee for every APPROVED NAV day not yet accrued. Idempotent: one row per day (unique key). */
  async function accrueFees(user, portfolioId, upTo = today()) {
    await need(user, portfolioId, "WRITE");
    return store.tx(async (s) => {
      const sch = (await s.find("fee_schedule", { portfolio_id: portfolioId }))[0]; if (!sch) return { accrued_days: 0, note: "no fee schedule set: fees are 0 by default" };
      const snaps = (await s.find("nav_snapshot", { portfolio_id: portfolioId })).filter((x) => x.as_of >= sch.effective_from && x.as_of <= upTo).sort((a, b) => (a.as_of < b.as_of ? -1 : 1));
      const have = new Set((await s.find("fee_accrual", { portfolio_id: portfolioId, kind: "MGMT" })).map((a) => a.accrual_date)); let made = 0, prev = null;
      for (const sn of snaps) {
        if (prev && !have.has(sn.as_of)) {
          const days = Math.max(1, Math.round((Date.parse(sn.as_of) - Date.parse(prev.as_of)) / 86400000));
          const amt = managementAccrual({ nav: prev.nav, mgmtPct: sch.mgmt_pct, days });
          await s.insert("fee_accrual", { portfolio_id: portfolioId, accrual_date: sn.as_of, kind: "MGMT", amount: amt.toString(), basis: prev.nav, nav_run_id: sn.run_id, version: "1.0.0" }); made++;
        }
        prev = sn;
      }
      await audit(s, user, "fee.accrue", "fee_accrual", null, portfolioId, { made, upTo }); return { accrued_days: made };
    }).catch((e) => { throw asHttp(e); });
  }
  async function feeView(user, portfolioId, asOf = today()) {
    await need(user, portfolioId, "READ");
    const sch = (await store.find("fee_schedule", { portfolio_id: portfolioId }))[0] || null;
    const acc = (await store.find("fee_accrual", { portfolio_id: portfolioId })).filter((a) => a.accrual_date <= asOf), mgmt = sum(acc.filter((a) => a.kind === "MGMT").map((a) => a.amount));
    const reg = await unitRegister(user, portfolioId, asOf); let perf = null;
    if (sch && reg.nav_per_unit && sch.perf_pct) { const hwm = sch.hwm ?? navPerUnit(reg.nav, reg.units_outstanding).toString(); perf = performanceFee({ navPerUnit: reg.nav_per_unit, hwm, units: reg.units_outstanding, perfPct: sch.perf_pct, hurdlePct: sch.hurdle_pct }); }
    return { as_of: asOf, schedule: sch, management_accrued: mgmt.toString(2), performance_fee_if_crystallised: perf, nav: reg.nav, net_nav: reg.nav ? netOfFees({ nav: reg.nav, accrued: mgmt }).toString(2) : null, note: "accruals are records; a FEE transaction charges them to the portfolio" };
  }

  /** Return before and after the management fee, from approved NAVs only (tracker 4.2-05). */
  async function grossNet(user, portfolioId, asOf = today()) {
    await need(user, portfolioId, "READ");
    const navs = (await navSeries(store, portfolioId)).filter((n) => n.date <= asOf), flows = (await externalFlows(store, portfolioId)).map((f) => ({ date: f.date, amount: f.amount.toString() })), paid = [];
    for (const t of await store.find("txn", { portfolio_id: portfolioId })) { if (t.type !== "FEE" || t.state !== "POSTED") continue; const j = (await store.find("journal", { source_txn_id: t.id }))[0], l = j ? (await store.find("journal_line", { journal_id: j.id })).find((x) => x.account_code === "5400") : null; if (l) paid.push({ date: t.trade_date, amount: l.base_amount }); }
    const acc = (await store.find("fee_accrual", { portfolio_id: portfolioId })).filter((a) => a.kind === "MGMT" && a.accrual_date <= asOf).map((a) => ({ date: a.accrual_date, amount: a.amount }));
    const daily = (n, f) => dailyReturns(n, f, policy.performance), r = grossAndNet({ navs, flows, paid, accruals: acc, daily });
    return { as_of: asOf, navs: navs.length, accrual_days: acc.length, ...r };
  }
  async function reconView(user, portfolioId) {
    await need(user, portfolioId, "READ"); const runs = (await store.find("recon_run", { portfolio_id: portfolioId }, { order: "created_at desc" })).slice(0, 20), exceptions = [];
    for (const r of runs.slice(0, 5)) for (const e of await store.find("recon_exception", { run_id: r.id })) exceptions.push({ ...e, run_kind: r.kind, as_of: r.as_of });
    return { runs, exceptions };
  }
  /** Everything in every portfolio I may see that waits for a second person (tracker 4.5-05). */
  async function waiting(user) {
    const out = [];
    for (const p of await listPortfolios(user)) {
      for (const t of await store.find("txn", { portfolio_id: p.id, state: "PENDING_APPROVAL" })) out.push({ what: "Transaction", id: t.id, portfolio: p.name, date: t.trade_date, detail: t.type, amount: t.gross_amount, path: "transactions" });
      for (const r of await store.find("nav_run", { portfolio_id: p.id, status: "PENDING_APPROVAL" })) out.push({ what: "NAV", id: r.id, portfolio: p.name, date: r.as_of, detail: "Daily NAV", amount: r.nav, path: "nav-runs" });
      for (const x of await store.find("unit_txn", { portfolio_id: p.id, state: "PENDING_APPROVAL" })) out.push({ what: "Units", id: x.id, portfolio: p.name, date: x.trade_date, detail: x.kind, amount: x.amount, path: "unit-transactions" });
      for (const r of await store.find("recon_run", { portfolio_id: p.id })) for (const e of await store.find("recon_exception", { run_id: r.id })) if (["OPEN", "INVESTIGATING"].includes(e.state)) out.push({ what: "Difference", id: e.id, portfolio: p.name, date: r.as_of, detail: `${r.kind}: ${e.kind}`, amount: null, path: "reconciliation-exceptions" });
    }
    return out.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  }

  // ------------------------------------------------------------ sector attribution against an index
  async function attribution(user, portfolioId, { from, to, benchmark = "NIFTY500" }) {
    await need(user, portfolioId, "READ");
    if (!market?.benchmarkRows) throw new HttpError(503, "market data is not connected to this server", { code: "NO_MARKET" });
    const bm = await market.benchmarkRows({ benchmark, from, to }); if (!bm.rows.length) throw new HttpError(422, "no benchmark data for these dates", { code: "NO_BENCHMARK" });
    const sectorBy = new Map(bm.rows.filter((r) => r.isin).map((r) => [r.isin, r.sector]));
    const prices = async (date) => priceMap(store, date);
    const [p0, p1] = [await prices(from), await prices(to)];
    const lots = (await store.find("lot", { portfolio_id: portfolioId })).filter((l) => l.open_date <= from && !l.closed);
    const qty = {}; for (const l of lots) qty[l.instrument_id] = (qty[l.instrument_id] || ZERO).add(l.quantity);
    const rows = [], missing = [];
    for (const [id, q] of Object.entries(qty)) {
      const ins = await store.get("instrument", id), a = p0[id], b = p1[id];
      if (!a || !b) { missing.push({ instrument_id: id, symbol: ins?.symbol, reason: "no price on one of the dates" }); continue; }
      rows.push({ sector: sectorBy.get(ins?.isin) || ins?.meta?.sector || "Not in index", mv0: Number(q.mul(a.price)), mv1: Number(q.mul(b.price)) });
    }
    if (!rows.length) throw new HttpError(422, "no holdings with prices on both dates at the start date", { code: "NO_HOLDINGS" });
    const res = sectorAttribution(portfolioGroups(rows), benchmarkGroups(bm.rows.map((r) => ({ sector: r.sector, cap: r.cap, ret: r.ret }))));
    return { from, to, benchmark: bm.name || benchmark, benchmark_source: bm.source, ...res, missing };
  }

  // ------------------------------------------------------------ delete: the ledger is never edited, so "delete" archives or reverses
  /** Archive = the portfolio disappears from lists and takes no new entries; every record stays for audit. Needs ADMIN on the portfolio. */
  async function archivePortfolio(user, portfolioId, { reason }) {
    await need(user, portfolioId, "ADMIN"); if (!reason) throw new HttpError(400, "a reason is required", { code: "REASON_REQUIRED" });
    return store.tx(async (s) => { const r = await s.update("portfolio", portfolioId, { status: "ARCHIVED" }); await audit(s, user, "portfolio.archive", "portfolio", portfolioId, portfolioId, { reason }); return { portfolio: r }; });
  }
  /** Reverse every posted transaction and reject every pending one, in one go. Each reversal is its own audited mirror entry. */
  async function reverseAll(user, portfolioId, { reason }) {
    await need(user, portfolioId, "ADMIN"); if (!reason) throw new HttpError(400, "a reason is required", { code: "REASON_REQUIRED" });
    const all = await store.find("txn", { portfolio_id: portfolioId }, { order: "created_at desc" }); let reversed = 0, rejected = 0; const failed = [];
    for (const t of all) {
      try {
        if (t.state === "POSTED") { await reverseTransaction(user, t.id, { reason }); reversed++; }
        else if (t.state === "PENDING_APPROVAL") { await rejectTransaction(user, t.id, { reason }); rejected++; }
      } catch (e) { failed.push({ id: t.id, error: e.message }); }
    }
    await store.tx(async (s) => audit(s, user, "portfolio.reverse_all", "portfolio", portfolioId, portfolioId, { reason, reversed, rejected, failed: failed.length }));
    return { reversed, rejected, failed };
  }

  // ------------------------------------------------------------ all portfolios together, in INR or USD (or any currency with a rate)
  /** Latest APPROVED NAV of every portfolio the person can read, each converted at the reference rate of the date. A portfolio with no
   *  approved NAV or no usable FX rate is listed but left out of the total, never guessed. */
  async function consolidated(user, { currency = "INR", asOf = today() } = {}) {
    const rows = []; let total = ZERO, counted = 0;
    for (const p of await listPortfolios(user)) {
      const snaps = (await store.find("nav_snapshot", { portfolio_id: p.id })).filter((x) => x.as_of <= asOf).sort((a, b) => (a.as_of < b.as_of ? 1 : -1)), last = snaps[0];
      if (!last) { rows.push({ portfolio_id: p.id, name: p.name, base_currency: p.base_currency, included: false, reason: "no approved NAV yet" }); continue; }
      let rate; try { rate = p.base_currency === currency ? { rate: "1", source: "SAME" } : await fxFor(store, p.base_currency, currency, last.as_of); } catch (e) { rows.push({ portfolio_id: p.id, name: p.name, base_currency: p.base_currency, nav: last.nav, nav_date: last.as_of, included: false, reason: `no ${p.base_currency}/${currency} rate: ${e.message}` }); continue; }
      const conv = D(last.nav).mul(rate.rate); total = total.add(conv); counted++;
      rows.push({ portfolio_id: p.id, name: p.name, base_currency: p.base_currency, nav: last.nav, nav_date: last.as_of, fx_rate: D(rate.rate).toString(), fx_source: rate.source, fx_stale: !!rate.stale, value: conv.toString(2), included: true });
    }
    return { currency, as_of: asOf, total: total.toString(2), portfolios_counted: counted, portfolios: rows, note: "each NAV is the latest approved one on or before the date, converted at the reference rate of that NAV date" };
  }

  // ------------------------------------------------------------ outbox worker (asynchronous, idempotent, retried, dead-lettered)
  async function processOutbox({ handlers = {}, max = 50, nowMs = Date.now() } = {}) {
    const jobs = (await store.find("outbox")).filter((j) => claimable(j, nowMs)).slice(0, max), done = [];
    for (const j of jobs) {
      try {
        await store.update("outbox", j.id, { status: "RUNNING", lease_until: new Date(nowMs + RETRY.leaseMs).toISOString() });
        const h = handlers[j.type] || defaultHandler; await h(j);
        for (const n of nextEvents(j.type)) { try { await store.insert("outbox", { type: n, aggregate_id: j.aggregate_id, payload: j.payload, status: "PENDING", attempts: 0, dedupe_key: `${n}:${j.dedupe_key}` }); } catch (e) { if (e.code !== "23505") throw e; } }
        await store.update("outbox", j.id, { status: "DONE", lease_until: null, last_error: null }); done.push({ id: j.id, type: j.type, ok: true });
      } catch (e) {
        const f = afterFailure(j, nowMs);
        await store.update("outbox", j.id, { status: f.status, attempts: f.attempts, next_run_at: f.next_run_at, lease_until: null, last_error: String(e.message).slice(0, 500) });
        if (f.status === "DEAD") await store.insert("dead_letter", { outbox_id: j.id, type: j.type, payload: j.payload, error: String(e.message).slice(0, 500), attempts: f.attempts });
        done.push({ id: j.id, type: j.type, ok: false, status: f.status });
      }
    }
    return done;
  }
  async function defaultHandler(j) {
    if (j.type === "cash.updated" && j.payload?.portfolio_id) {
      for (const ca of await store.find("cash_account", { portfolio_id: j.payload.portfolio_id })) {
        const entries = (await store.find("cash_entry", { cash_account_id: ca.id })).map((e) => ({ ...e, amount: D(e.amount) })), obs = await store.find("settlement", { cash_account_id: ca.id });
        const data = balances({ entries, obligations: obs, asOf: today(), rule: policy.availableCash }), ex = (await store.find("cash_snapshot", { cash_account_id: ca.id, as_of: today() }))[0];
        if (ex) await store.update("cash_snapshot", ex.id, { data, rule_version: policy.availableCash.version, watermark: { entries: entries.length } }); else await store.insert("cash_snapshot", { cash_account_id: ca.id, as_of: today(), rule_version: policy.availableCash.version, data, watermark: { entries: entries.length } });
      }
    }
  }
  async function outboxStatus(user) { if (user?.role !== "admin") throw new HttpError(403, "admin only", { code: "FORBIDDEN" }); const all = await store.find("outbox"); const c = {}; for (const j of all) c[j.status] = (c[j.status] || 0) + 1; return { counts: c, dead: (await store.find("dead_letter")).length }; }
  async function auditLog(user, portfolioId, { limit = 200 } = {}) { await need(user, portfolioId, "APPROVE"); return store.find("audit_event", { portfolio_id: portfolioId }, { order: "created_at desc", limit }); }

  return {
    policy, decisions: DECISIONS, chart: CHART, store,
    listPortfolios, createPortfolio, grant, addAccount, listAccounts, addCashAccount, upsertInstrument, need, level,
    loadFx, loadPrices, submitTransaction, approveTransaction, rejectTransaction, reverseTransaction, getTransaction, listTransactions, journalsOf,
    importBatch, approveImport, cashView, cashForecast, addHold, settle, positions, addCorporateAction, applyCorporateAction, closePeriod, reopenPeriod, trial,
    grossNet, reconView, waiting, runNav, submitNav, approveNav, restateNav, getNav, listNav, consolidated, archivePortfolio, reverseAll, addInvestor, requestUnitTxn, decideUnitTxn, unitRegister, setFeeSchedule, accrueFees, feeView, attribution, runPerformance, runRisk, setLimit, reconcile, resolveRecon, processOutbox, outboxStatus, auditLog, asHttp,
  };
}
