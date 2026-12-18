// Positions, lots, cost basis and corporate actions (blueprint section 7). Pure functions over plain lot rows.
// A lot: { id, portfolio_id, instrument_id, open_date, quantity, unit_cost, unit_cost_base, currency, source_movement, closed }.
//   unit_cost       = cost per unit in the trade currency, transaction costs included
//   unit_cost_base  = the same in the portfolio base currency at the booking-day rate
import { D, ZERO, sum, money } from "./dec.js";
import { POLICY } from "./defaults.js";

export class PositionError extends Error { constructor(code, message) { super(message); this.code = code; } }

export const quantityOf = (lots, instrumentId) => sum(lots.filter((l) => l.instrument_id === instrumentId && !l.closed).map((l) => l.quantity));

/** Open lots for one instrument, oldest first (FIFO order). */
const shortLots = (lots, instrumentId) => lots.filter((l) => l.instrument_id === instrumentId && !l.closed && D(l.quantity).sign() < 0).sort((a, b) => (a.open_date === b.open_date ? String(a.id).localeCompare(String(b.id)) : a.open_date < b.open_date ? -1 : 1));
const openLots = (lots, instrumentId) => lots.filter((l) => l.instrument_id === instrumentId && !l.closed && D(l.quantity).sign() > 0).sort((a, b) => (a.open_date === b.open_date ? String(a.id).localeCompare(String(b.id)) : a.open_date < b.open_date ? -1 : 1));

/**
 * A purchase. `grossNative` + `chargesNative` is the full cost when costs are capitalised (the default policy), else gross only.
 * Returns the new lot. The caller persists it.
 */
export function buyLot({ id, portfolio_id, instrument_id, date, quantity, grossNative, chargesNative = "0", currency, fxToBase = 1, capitalise = POLICY.accounting.capitaliseBuyCosts, movement }) {
  const qty = D(quantity);
  if (qty.sign() <= 0) throw new PositionError("BAD_QUANTITY", "a purchase needs a positive quantity");
  const cost = D(grossNative).add(capitalise ? D(chargesNative) : ZERO);
  const unit = cost.div(qty), fx = D(fxToBase);
  return { id, portfolio_id, instrument_id, open_date: date, quantity: qty.toString(), unit_cost: unit.toString(), unit_cost_base: unit.mul(fx).toString(), currency, source_movement: movement, closed: false };
}

/**
 * A purchase that closes short positions first (oldest short first). A short lot holds a NEGATIVE quantity and, per share, the net
 * proceeds of the sale that opened it. Returns the quantity covered, the proceeds carried by the covered part (liability relieved)
 * and the lot updates. The rest of the purchase (quantity - covered) is an ordinary long lot.
 */
export function coverShorts(lots, { instrument_id, quantity }) {
  const qty = D(quantity), shorts = shortLots(lots, instrument_id);
  let left = qty, liabNative = ZERO, liabBase = ZERO;
  const covered = [], lotUpdates = [];
  for (const l of shorts) {
    if (left.isZero()) break;
    const have = D(l.quantity).abs(), take = left.min(have), rest = have.sub(take);
    liabNative = liabNative.add(D(l.unit_cost).mul(take)); liabBase = liabBase.add(D(l.unit_cost_base).mul(take));
    covered.push({ lot_id: l.id, quantity: take.toString(), native: D(l.unit_cost).mul(take).toString(), base: D(l.unit_cost_base).mul(take).toString() });
    lotUpdates.push({ id: l.id, quantity: rest.neg().toString(), closed: rest.isZero() });
    left = left.sub(take);
  }
  return { covered, lotUpdates, coveredQuantity: qty.sub(left), liabNative, liabBase };
}
/** The short lot a sale beyond holdings opens. netProceedsNative is for the short quantity only. */
export function openShortLot({ id, portfolio_id, instrument_id, date, quantity, netProceedsNative, currency, fxToBase = 1, movement }) {
  const qty = D(quantity); if (qty.sign() <= 0) throw new PositionError("BAD_QUANTITY", "a short sale needs a positive quantity");
  const unit = D(netProceedsNative).div(qty);
  return { id, portfolio_id, instrument_id, open_date: date, quantity: qty.neg().toString(), unit_cost: unit.toString(), unit_cost_base: unit.mul(D(fxToBase)).toString(), currency, source_movement: movement, closed: false };
}

/**
 * A sale. Relieves lots by FIFO or weighted average and returns { relieved: [{lot_id, quantity, native, base}], costNative, costBase,
 * lotUpdates: [{id, quantity, closed}] }. Throws INSUFFICIENT_POSITION rather than creating a short position unless the policy allows it.
 */
export function sellFromLots(lots, { instrument_id, quantity, method = POLICY.costBasis.method, allowShort = POLICY.costBasis.allowShort }) {
  const qty = D(quantity);
  if (qty.sign() <= 0) throw new PositionError("BAD_QUANTITY", "a sale needs a positive quantity");
  const open = openLots(lots, instrument_id), held = sum(open.map((l) => l.quantity));
  if (held.lt(qty) && !allowShort) throw new PositionError("INSUFFICIENT_POSITION", `selling ${qty.toString()} but only ${held.toString()} held`);
  const relieved = [], lotUpdates = [];
  let left = qty, costNative = ZERO, costBase = ZERO;
  if (method === "WAVG") {
    const tq = held, tn = sum(open.map((l) => D(l.quantity).mul(l.unit_cost))), tb = sum(open.map((l) => D(l.quantity).mul(l.unit_cost_base)));
    const take = left.min(tq), fracNative = tq.isZero() ? ZERO : tn.mul(take).div(tq), fracBase = tq.isZero() ? ZERO : tb.mul(take).div(tq);
    costNative = fracNative; costBase = fracBase;
    // reduce every lot in proportion so the average is preserved
    for (const l of open) {
      const share = tq.isZero() ? ZERO : D(l.quantity).mul(take).div(tq), rest = D(l.quantity).sub(share);
      relieved.push({ lot_id: l.id, quantity: share.toString(), native: D(l.unit_cost).mul(share).toString(), base: D(l.unit_cost_base).mul(share).toString() });
      lotUpdates.push({ id: l.id, quantity: rest.round(12).toString(), closed: rest.round(12).isZero() });
    }
  } else {
    for (const l of open) {
      if (left.isZero()) break;
      const take = left.min(l.quantity), rest = D(l.quantity).sub(take);
      const n = D(l.unit_cost).mul(take), b = D(l.unit_cost_base).mul(take);
      costNative = costNative.add(n); costBase = costBase.add(b);
      relieved.push({ lot_id: l.id, quantity: take.toString(), native: n.toString(), base: b.toString() });
      lotUpdates.push({ id: l.id, quantity: rest.toString(), closed: rest.isZero() });
      left = left.sub(take);
    }
  }
  return { relieved, lotUpdates, costNative, costBase, shortQuantity: qty.sub(held).max(0) };
}

// ------------------------------------------------------------------ corporate actions
export const CA_TYPES = ["SPLIT", "BONUS", "CASH_DIVIDEND", "MERGER", "SPIN_OFF", "RIGHTS", "BUYBACK"];

export function validateCorporateAction(ev) {
  const errors = [];
  if (!ev.instrument_id) errors.push("instrument_id is required");
  if (!CA_TYPES.includes(ev.type)) errors.push(`unknown event type ${ev.type}`);
  for (const f of ["ex_date", "record_date"]) if (!/^\d{4}-\d{2}-\d{2}$/.test(ev[f] || "")) errors.push(`${f} must be an ISO date`);
  if (ev.pay_date && !/^\d{4}-\d{2}-\d{2}$/.test(ev.pay_date)) errors.push("pay_date must be an ISO date");
  try {
    if (["SPLIT", "BONUS", "MERGER", "SPIN_OFF"].includes(ev.type) && D(ev.ratio).sign() <= 0) errors.push("ratio must be positive");
    if (ev.type === "CASH_DIVIDEND" && D(ev.cash_per_share).sign() <= 0) errors.push("cash_per_share must be positive");
  } catch { errors.push("ratio / cash_per_share is not a number"); }
  if (ev.type === "MERGER" && !ev.new_instrument_id) errors.push("a merger needs new_instrument_id");
  if (ev.type === "SPIN_OFF" && (!ev.new_instrument_id || ev.cost_share == null)) errors.push("a spin-off needs new_instrument_id and cost_share");
  return errors;
}

/** Holdings on the record date from a dated list of movements: [{instrument_id, account_id, date, quantity (signed)}]. */
export function holdingsOnRecordDate(movements, instrument_id, recordDate) {
  const m = {};
  for (const x of movements) if (x.instrument_id === instrument_id && x.date <= recordDate) m[x.account_id] = (m[x.account_id] || ZERO).add(x.quantity);
  return Object.entries(m).filter(([, q]) => q.sign() > 0).map(([account_id, q]) => ({ account_id, quantity: q }));
}

/**
 * Expected entitlement for one holding. SPLIT: ratio = new shares per old (1:5 -> 5). BONUS: ratio = bonus shares per held share
 * (1:1 -> 1). MERGER: ratio = new-company shares per old share. SPIN_OFF: ratio = new shares per old, cost_share = fraction of cost moved.
 */
export function entitlement(ev, quantity) {
  const q = D(quantity), r = D(ev.ratio ?? 0);
  switch (ev.type) {
    case "SPLIT": return { newQuantity: q.mul(r), cash: ZERO, note: "units multiply, total cost unchanged" };
    case "BONUS": return { newQuantity: q.add(q.mul(r)), cash: ZERO, note: "bonus units added at zero cost" };
    case "CASH_DIVIDEND": return { newQuantity: q, cash: q.mul(ev.cash_per_share), note: "cash dividend on record-date holding" };
    case "MERGER": return { newQuantity: q.mul(r), cash: ZERO, replacement: ev.new_instrument_id, note: "units replaced by the new instrument" };
    case "SPIN_OFF": return { newQuantity: q, spinQuantity: q.mul(r), spinInstrument: ev.new_instrument_id, cash: ZERO, note: "extra units of the new instrument; cost split" };
    default: return { newQuantity: q, cash: ZERO, note: "needs manual handling" };
  }
}

/** Apply a quantity-changing event to the lots of the instrument. Returns the new set of lots (the old ones are never edited in place by the caller). */
export function applyCorporateActionToLots(lots, ev, { newLotId = (i) => `${ev.id}-${i}` } = {}) {
  const out = lots.map((l) => ({ ...l })), touched = [], created = [];
  const mine = out.filter((l) => l.instrument_id === ev.instrument_id && !l.closed);
  const r = D(ev.ratio ?? 1);
  mine.forEach((l, i) => {
    if (ev.type === "SPLIT") { l.quantity = D(l.quantity).mul(r).toString(); l.unit_cost = D(l.unit_cost).div(r).toString(); l.unit_cost_base = D(l.unit_cost_base).div(r).toString(); touched.push(l.id); }
    else if (ev.type === "BONUS") { const q = D(l.quantity), nq = q.add(q.mul(r)); l.unit_cost = D(l.unit_cost).mul(q).div(nq).toString(); l.unit_cost_base = D(l.unit_cost_base).mul(q).div(nq).toString(); l.quantity = nq.toString(); touched.push(l.id); }
    else if (ev.type === "MERGER") {
      const nq = D(l.quantity).mul(r);
      l.closed = true; touched.push(l.id);
      created.push({ ...l, id: newLotId(i), instrument_id: ev.new_instrument_id, quantity: nq.toString(), unit_cost: D(l.unit_cost).mul(l.quantity).div(nq).toString(), unit_cost_base: D(l.unit_cost_base).mul(l.quantity).div(nq).toString(), closed: false, source_movement: `CA:${ev.id}` });
    } else if (ev.type === "SPIN_OFF") {
      const share = D(ev.cost_share), q = D(l.quantity), nq = q.mul(r);
      const oldCostN = D(l.unit_cost).mul(q), oldCostB = D(l.unit_cost_base).mul(q);
      l.unit_cost = oldCostN.mul(D(1).sub(share)).div(q).toString(); l.unit_cost_base = oldCostB.mul(D(1).sub(share)).div(q).toString(); touched.push(l.id);
      created.push({ ...l, id: newLotId(i), instrument_id: ev.new_instrument_id, quantity: nq.toString(), unit_cost: oldCostN.mul(share).div(nq).toString(), unit_cost_base: oldCostB.mul(share).div(nq).toString(), closed: false, source_movement: `CA:${ev.id}` });
    }
  });
  return { lots: [...out, ...created], touched, created };
}

// ------------------------------------------------------------------ snapshots
/**
 * Per-instrument snapshot: quantity, book cost, average cost, price, market value, unrealised P&L. `prices[instrument_id]` = { price, currency };
 * `fxToBase(ccy)` converts a market value to base. A missing price leaves market value null (the NAV run turns that into an exception).
 */
export function snapshot(lots, prices = {}, fxToBase = () => 1, baseCurrency = POLICY.baseCurrency) {
  const by = {};
  for (const l of lots) {
    if (l.closed || D(l.quantity).isZero()) continue;
    const r = (by[l.instrument_id] ||= { instrument_id: l.instrument_id, currency: l.currency, quantity: ZERO, costNative: ZERO, costBase: ZERO, lots: 0 });
    r.quantity = r.quantity.add(l.quantity); r.costNative = r.costNative.add(D(l.quantity).mul(l.unit_cost)); r.costBase = r.costBase.add(D(l.quantity).mul(l.unit_cost_base)); r.lots++;
  }
  return Object.values(by).map((r) => {
    const p = prices[r.instrument_id], mvNative = p ? r.quantity.mul(p.price).mul(p.multiplier ?? 1) : null;
    const fx = p ? D(fxToBase(p.currency || r.currency)) : null, mvBase = mvNative ? money(mvNative.mul(fx), baseCurrency) : null;
    return { instrument_id: r.instrument_id, currency: r.currency, quantity: r.quantity.toString(), book_cost: money(r.costNative, r.currency).toString(), book_cost_base: money(r.costBase, baseCurrency).toString(), average_cost: r.quantity.isZero() ? null : r.costNative.div(r.quantity).toString(), price: p ? D(p.price).toString() : null, market_value: mvNative ? mvNative.round(2).toString() : null, market_value_base: mvBase ? mvBase.toString() : null, unrealised_base: mvBase ? mvBase.sub(money(r.costBase, baseCurrency)).toString() : null, lots: r.lots };
  });
}
