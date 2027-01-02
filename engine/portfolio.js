// Portfolio manager maths (Shankar Sir, 2026-11-29: a best-in-class portfolio feature). Pure functions only;
// tests in tests/portfolio.test.mjs. Nothing here guesses a price: every value comes from the closes passed in.
//
// portfolio = {id, name, base: "INR" | "USD" | ..., benchmark?: ref, targets?: {ref: weight}, txs: [tx]}
// tx = {id, date: YYYY-MM-DD, type, ref?, qty?, price?, fees?, amount?, ratio?, note?}
//   buy / sell  qty shares at price, in the instrument's quote currency; fees in the same currency
//   div         amount received for the holding `ref` (instrument currency)
//   split       ratio = shares after / shares before (a 2-for-1 split or a 1:1 bonus = 2; a 1:10 consolidation = 0.1)
//   fee         amount paid in the base currency, not tied to a holding (DP charges, a subscription)
//   cash_in / cash_out   money added to / taken out of the portfolio (base currency). Optional: when a portfolio
//               has any, a cash balance is kept and only these count as money in / out; without them every buy is
//               money put in and every sell, dividend and fee refund money taken out ("holdings only").
//
// Returns: time-weighted (TWR, daily chain-linking, flows at the close) and money-weighted (XIRR).

import { optionRef, unlistedRef, parseOcc } from "./offRef.js";
export const TX_TYPES = ["buy", "sell", "div", "split", "fee", "cash_in", "cash_out"];
export const TX_LABEL = { buy: "Buy", sell: "Sell", div: "Dividend", split: "Split / bonus", fee: "Fee", cash_in: "Cash in", cash_out: "Cash out" };
const DAY = 86400000;
const toUTC = (d) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const n = (v) => (v == null || v === "" || !Number.isFinite(+v) ? null : +v);
const isDate = (d) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);

/** True when `later` is more than `months` calendar months after `earlier` (India: listed equity held > 12 months is long term). */
export function moreThanMonths(earlier, later, months = 12) {
  const y = +earlier.slice(0, 4), m = +earlier.slice(5, 7) - 1 + months, d = +earlier.slice(8, 10);
  const yy = y + Math.floor(m / 12), mm = m % 12;
  const last = new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate();
  const edge = `${yy}-${String(mm + 1).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
  return later > edge;
}
/** India financial year (April to March) of a date: "FY2025-26". */
export const indianFy = (d) => { const y = +d.slice(0, 4), m = +d.slice(5, 7); const s = m >= 4 ? y : y - 1; return `FY${s}-${String((s + 1) % 100).padStart(2, "0")}`; };

/** Checks and orders transactions; returns {txs, errors}. Same-day order: cash in, buys, splits, sells, dividends, fees, cash out. */
export function cleanTxs(list) {
  const rank = { cash_in: 0, buy: 1, split: 2, sell: 3, div: 4, fee: 5, cash_out: 6 };
  const txs = [], errors = [];
  (list || []).forEach((t0, i) => {
    const t = { ...t0, type: String(t0?.type || "").toLowerCase() };
    const bad = (why) => errors.push({ index: i, id: t.id, why });
    if (!TX_TYPES.includes(t.type)) return bad(`unknown type “${t0?.type}”`);
    if (!isDate(t.date)) return bad("date must be YYYY-MM-DD");
    if (["buy", "sell", "div", "split"].includes(t.type) && !t.ref) return bad("no instrument");
    if (t.type === "buy" || t.type === "sell") {
      t.qty = n(t.qty); t.price = n(t.price); t.fees = n(t.fees) || 0;
      if (!(t.qty > 0)) return bad("quantity must be above 0");
      if (!(t.price >= 0)) return bad("price must be 0 or more");
    } else if (t.type === "split") {
      t.ratio = n(t.ratio);
      if (!(t.ratio > 0)) return bad("ratio must be above 0");
    } else {
      t.amount = n(t.amount);
      if (!(t.amount > 0)) return bad("amount must be above 0");
    }
    txs.push({ ...t, _i: i });
  });
  txs.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : rank[a.type] - rank[b.type] || a._i - b._i));
  return { txs, errors };
}

/**
 * FIFO lots. fxAt(ccy, date) = base units per one unit of ccy; ccyOf(ref) = the instrument's quote currency.
 * Returns {positions: Map(ref -> {qty, costLocal, costBase, lots, realisedLocal, realisedBase, divLocal, divBase, buysBase, sellsBase, feesBase}),
 *          realised: [{ref, buyDate, sellDate, qty, costBase, proceedsBase, gainBase, gainLocal, longTerm}], warnings, cashMode}
 */
export function runLedger(list, { ccyOf = () => null, fxAt = () => 1, cashAccount = null } = {}) {
  const { txs, errors } = cleanTxs(list);
  const pos = new Map(), realised = [], warnings = errors.map((e) => `Transaction ${e.index + 1}: ${e.why}`);
  // cashAccount true = a Cash position always exists (buys take cash out, sales put it back, the balance may go negative = overdraft);
  // null / undefined = the old rule (a cash balance only once a deposit or withdrawal exists)
  const cashMode = cashAccount === true || txs.some((t) => t.type === "cash_in" || t.type === "cash_out");
  let feesBase = 0, cashIn = 0, cashOut = 0;
  const P = (ref) => { if (!pos.has(ref)) pos.set(ref, { ref, qty: 0, costLocal: 0, costBase: 0, lots: [], realisedLocal: 0, realisedBase: 0, divLocal: 0, divBase: 0, buysBase: 0, sellsBase: 0, feesLocal: 0, firstBuy: null }); return pos.get(ref); };
  for (const t of txs) {
    if (t.type === "fee") { feesBase += t.amount; continue; }
    if (t.type === "cash_in") { cashIn += t.amount; continue; }
    if (t.type === "cash_out") { cashOut += t.amount; continue; }
    const p = P(t.ref), fx = fxAt(ccyOf(t.ref), t.date) ?? 1;
    if (t.type === "buy") {
      const costLocal = t.qty * t.price + t.fees;
      p.lots.push({ date: t.date, qty: t.qty, price: t.price, costLocal, costBase: costLocal * fx });
      p.qty += t.qty; p.costLocal += costLocal; p.costBase += costLocal * fx; p.buysBase += costLocal * fx; p.feesLocal += t.fees;
      if (!p.firstBuy) p.firstBuy = t.date;
    } else if (t.type === "sell") {
      let left = t.qty;
      if (left > p.qty + 1e-9) { warnings.push(`${t.date}: sold ${t.qty} of ${t.ref} but only ${+p.qty.toFixed(6)} were held; the extra was ignored`); left = p.qty; }
      const sellQty = left;
      if (sellQty <= 0) continue;
      const proceedsLocal = sellQty * t.price - t.fees * (sellQty / t.qty);
      p.sellsBase += proceedsLocal * fx; p.feesLocal += t.fees * (sellQty / t.qty);
      while (left > 1e-12 && p.lots.length) {
        const lot = p.lots[0], take = Math.min(left, lot.qty), share = take / lot.qty;
        const cL = lot.costLocal * share, cB = lot.costBase * share;
        const prL = proceedsLocal * (take / sellQty), prB = prL * fx;
        realised.push({ ref: t.ref, buyDate: lot.date, sellDate: t.date, buyPrice: lot.price ?? null, sellPrice: t.price, qty: take, costLocal: cL, costBase: cB, proceedsLocal: prL, proceedsBase: prB, gainLocal: prL - cL, gainBase: prB - cB, longTerm: moreThanMonths(lot.date, t.date, 12) });
        p.realisedLocal += prL - cL; p.realisedBase += prB - cB;
        lot.qty -= take; lot.costLocal -= cL; lot.costBase -= cB; left -= take;
        p.qty -= take; p.costLocal -= cL; p.costBase -= cB;
        if (lot.qty <= 1e-12) p.lots.shift();
      }
      if (p.qty < 1e-9) { p.qty = 0; p.costLocal = 0; p.costBase = 0; }
    } else if (t.type === "split") {
      for (const lot of p.lots) { lot.qty *= t.ratio; if (lot.price != null) lot.price /= t.ratio; }
      p.qty *= t.ratio;
    } else if (t.type === "div") {
      p.divLocal += t.amount; p.divBase += t.amount * fx;
    }
  }
  return { txs, positions: pos, realised, warnings, cashMode, feesBase, cashIn, cashOut };
}

/**
 * Current holdings. quote(ref) = {price, prevClose?, currency, date?, live?}; fxNow(ccy) = base per unit today.
 * Returns {rows, totals}.
 */
export function holdings(ledger, { quote = () => null, fxNow = () => 1 } = {}) {
  const rows = [];
  const exitedBy = new Map();
  for (const r of ledger.realised || []) { if (!exitedBy.has(r.ref)) exitedBy.set(r.ref, []); exitedBy.get(r.ref).push(r); }
  for (const p of ledger.positions.values()) {
    const q = quote(p.ref) || {};
    const fx = fxNow(q.currency) ?? 1;
    const price = n(q.price);
    const prev = n(q.prevClose);
    const mvLocal = p.qty > 0 && price != null ? p.qty * price : p.qty > 0 ? null : 0;
    const mvBase = mvLocal != null ? mvLocal * fx : null;
    // Today, lot by lot: a lot bought before the price's session moves from the official previous close; a lot bought ON that
    // session moves from its buy price; a lot bought after it has not moved at all. Lots sold on that session count too.
    const pd = q.date || null;
    let dayLocal = null, startLocal = 0;
    if (price != null && (prev || p.lots.some((l) => pd && l.date >= pd))) {
      dayLocal = 0;
      for (const l of p.lots) {
        const from = pd && l.date > pd ? price : pd && l.date === pd && l.price != null ? l.price : prev;
        if (from == null) continue;
        dayLocal += l.qty * (price - from); startLocal += l.qty * from;
      }
    }
    let exitedLocal = 0, exitedStart = 0, exitedQty = 0;
    if (pd && price != null) {
      for (const e of exitedBy.get(p.ref) || []) {
        if (e.sellDate !== pd) continue;
        const from = e.buyDate === pd ? e.buyPrice ?? null : prev;
        if (from == null) continue;
        exitedLocal += e.proceedsLocal - e.qty * from; exitedStart += e.qty * from; exitedQty += e.qty;
      }
    }
    const day = dayLocal != null ? dayLocal * fx : null;
    const unrealBase = mvBase != null ? mvBase - p.costBase : null;
    const totalBase = (unrealBase ?? 0) + p.realisedBase + p.divBase;
    rows.push({
      ref: p.ref, qty: p.qty, open: p.qty > 0, avgCost: p.qty > 0 ? p.costLocal / p.qty : null, costLocal: p.costLocal, costBase: p.costBase,
      price, prevClose: prev, currency: q.currency || null, live: !!q.live, ...(q.delayed ? { delayed: true } : {}), provisional: !!q.provisional, priceDate: pd, priceNote: q.note || null,
      mvLocal, mvBase, dayBase: day, dayStartBase: startLocal * fx, dayExitedBase: exitedLocal * fx, dayExitedStartBase: exitedStart * fx, dayExitedQty: exitedQty,
      dayPct: price != null && prev ? price / prev - 1 : null,
      unrealLocal: mvLocal != null ? mvLocal - p.costLocal : null, unrealBase, unrealPct: unrealBase != null && p.costBase > 0 ? unrealBase / p.costBase : null,
      realisedBase: p.realisedBase, divBase: p.divBase, totalBase,
      fxEffect: mvLocal != null && p.qty > 0 ? unrealBase - (mvLocal - p.costLocal) * fx : null,
      firstBuy: p.firstBuy, buysBase: p.buysBase, sellsBase: p.sellsBase,
    });
  }
  const open = rows.filter((r) => r.open);
  const mv = open.reduce((a, r) => a + (r.mvBase ?? 0), 0);
  for (const r of rows) r.weight = r.open && mv > 0 && r.mvBase != null ? r.mvBase / mv : null;
  const sum = (k, rs = rows) => rs.reduce((a, r) => a + (r[k] ?? 0), 0);
  const cash = ledger.cashMode ? ledger.cashIn - ledger.cashOut - sum("buysBase") + sum("sellsBase") + sum("divBase") - ledger.feesBase : null;
  const missingPrice = open.filter((r) => r.price == null).map((r) => r.ref);
  const day = sum("dayBase", open);
  const dayExited = sum("dayExitedBase");
  const dayStart = sum("dayStartBase", open) + sum("dayExitedStartBase");
  const prices = rows.filter((r) => r.priceDate && (r.open || r.dayExitedQty > 0));
  const dates = [...new Set(prices.map((r) => r.priceDate))].sort();
  return {
    rows,
    totals: {
      marketValue: mv, cash, value: mv + (cash ?? 0), cost: sum("costBase", open), unrealised: sum("unrealBase", open), realised: sum("realisedBase"), dividends: sum("divBase"),
      fees: ledger.feesBase, totalPnl: sum("unrealBase", open) + sum("realisedBase") + sum("divBase") - ledger.feesBase,
      day, dayExited, dayAll: day + dayExited, dayPct: dayStart > 0 ? (day + dayExited) / dayStart : null, dayOpenPct: sum("dayStartBase", open) > 0 ? day / sum("dayStartBase", open) : null,
      positions: open.length, missingPrice,
      priceDateNewest: dates.length ? dates[dates.length - 1] : null, priceDateOldest: dates.length ? dates[0] : null,
      stale: dates.length > 1 ? prices.filter((r) => r.priceDate === dates[0]).map((r) => r.ref) : [],
    },
  };
}

/** The cash balance as a line of the holdings: every weight is then a share of the whole portfolio, holdings plus cash. Cash can be below zero (borrowed),
 *  and then the holdings add up to more than 100%. With no cash kept (null) the rows come back as they are. */
export function withCash(rows, cash) {
  if (cash == null) return rows;
  const v = Math.abs(cash) < 0.005 ? 0 : cash, total = rows.reduce((a, r) => a + (r.open ? r.mvBase ?? 0 : 0), 0) + v, w = (x) => (total > 0 && x != null ? x / total : null);
  return [...rows.map((r) => ({ ...r, weight: r.open ? w(r.mvBase) : null })), { ref: "cash", id: "cash", isCash: true, open: true, label: "Cash", mvBase: v, weight: w(v) }];
}

/** Index of the last element <= d in a sorted date array, or -1. */
function lastLE(a, d, from = 0) { let i = from; while (i + 1 < a.length && a[i + 1] <= d) i++; return a[i] <= d ? i : -1; }

const SPLITS = [1.5, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 20, 25, 30, 40, 50];
/**
 * How many of today's shares one share of a trade stands for. Stored prices are adjusted for every later split; a trade keeps the price really paid. A trade at
 * $166 on a day the adjusted close is $55 was made before a 3-for-1: 3. Only plain split ratios count, so a price from another listing or currency stays at 1
 * (100 is left out: that is pence against pounds).
 */
export function splitScale(price, close) {
  if (!(price > 0) || !(close > 0)) return 1;
  const r = price / close, up = r >= 1, x = up ? r : 1 / r; if (x < 1.4) return 1;
  let best = null; for (const f of SPLITS) { const off = Math.abs(x / f - 1); if (off <= (f === 1.5 ? 0.05 : 0.12) && (!best || off < best.off)) best = { f, off }; }
  return best ? (up ? best.f : 1 / best.f) : 1;
}

/**
 * Daily value, money in / out and the time-weighted return.
 * series: Map(ref -> {time, close, currency}); fxAt(ccy, date) -> base per unit; end: last date (default the newest close).
 * Returns {dates, value, cash, netIn, extIn, extOut, ret, twr, missing}
 */
export function valueHistory(list, series, { fxAt = () => 1, end = null, cashAccount = null } = {}) {
  const { txs } = cleanTxs(list);
  if (!txs.length) return { dates: [], value: [], cash: [], netIn: [], extIn: [], extOut: [], ret: [], twr: [], missing: [] };
  const first = txs[0].date;
  const cashMode = cashAccount === true || txs.some((t) => t.type === "cash_in" || t.type === "cash_out");
  const set = new Set(txs.map((t) => t.date));
  let newest = first;
  for (const s of series.values()) for (const d of s.time || []) { if (d >= first) set.add(d); if (d > newest) newest = d; }
  for (const t of txs) if (t.date > newest) newest = t.date;
  const stop = end || newest;
  const dates = [...set].filter((d) => d <= stop).sort();
  const refs = [...new Set(txs.filter((t) => t.ref).map((t) => t.ref))];
  const missing = refs.filter((r) => !series.get(r)?.time?.length);
  const qty = new Map(refs.map((r) => [r, 0])), ptr = new Map(refs.map((r) => [r, 0]));
  const units = new Map(refs.map((r) => [r, 0])); // the same holding counted in the shares the price series is quoted for (see splitScale)
  const lastTradePx = new Map();
  let cash = 0, k = 0, cumIn = 0, cumOut = 0;
  const out = { dates, value: [], cash: [], netIn: [], extIn: [], extOut: [], ret: [], twr: [], missing, undefinedDays: [] };
  let prevV = 0, idx = 1;
  for (const d of dates) {
    let inn = 0, outt = 0;
    while (k < txs.length && txs[k].date <= d) {
      const t = txs[k++];
      const s = t.ref ? series.get(t.ref) : null;
      const fx = t.ref ? fxAt(s?.currency, t.date) ?? 1 : 1;
      if (t.type === "buy") { const c = (t.qty * t.price + t.fees) * fx, j = s?.time?.length ? lastLE(s.time, t.date) : -1; qty.set(t.ref, qty.get(t.ref) + t.qty); units.set(t.ref, units.get(t.ref) + t.qty * (j >= 0 ? splitScale(t.price, s.close[j]) : 1)); lastTradePx.set(t.ref, t.price); if (cashMode) cash -= c; else inn += c; }
      else if (t.type === "sell") { const held = qty.get(t.ref), q = Math.min(t.qty, held); const p = (q * t.price - t.fees * (q / t.qty)) * fx; qty.set(t.ref, held - q); units.set(t.ref, held > 0 ? units.get(t.ref) * ((held - q) / held) : 0); lastTradePx.set(t.ref, t.price); if (cashMode) cash += p; else outt += p; }
      else if (t.type === "split") {
        const held = qty.get(t.ref), scale = held > 0 ? units.get(t.ref) / held : 1; // prices already adjusted for this split: the count in series shares does not change
        if (!(Math.abs(Math.log(scale / t.ratio)) < Math.abs(Math.log(scale)))) units.set(t.ref, units.get(t.ref) * t.ratio);
        qty.set(t.ref, held * t.ratio); if (lastTradePx.has(t.ref)) lastTradePx.set(t.ref, lastTradePx.get(t.ref) / t.ratio);
      } else if (t.type === "div") { const a = t.amount * fx; if (cashMode) cash += a; else outt += a; }
      else if (t.type === "fee") { if (cashMode) cash -= t.amount; else inn += t.amount; }
      else if (t.type === "cash_in") { cash += t.amount; inn += t.amount; }
      else if (t.type === "cash_out") { cash -= t.amount; outt += t.amount; }
    }
    let v = cashMode ? cash : 0;
    for (const r of refs) {
      const q = qty.get(r);
      if (!(q > 1e-12)) continue;
      const s = series.get(r);
      let px = null, held = units.get(r);
      if (s?.time?.length) { const j = lastLE(s.time, d, ptr.get(r)); if (j >= 0) { ptr.set(r, j); px = s.close[j]; } }
      if (px == null) { px = lastTradePx.get(r) ?? null; held = q; } // no close yet (bought today, or no history): the trade price
      if (px != null) v += held * px * (fxAt(s?.currency, d) ?? 1);
    }
    // Time-weighted return, flows at the close: r = (V_end - money in + money out) / V_start - 1, where V is cash PLUS holdings.
    // Buys, sales, dividends and fees move money between cash and holdings and are not flows; only deposits / withdrawals
    // (or, with no cash account, every buy / sale) are. Cash may be negative (overdraft); equity V is what the return is on.
    // When the opening equity is zero or negative the day's return is not defined: it is left flat (0) and counted in `undefinedDays`.
    let r;
    if (prevV > 1e-9) r = (v + outt - inn) / prevV - 1;
    else if (inn > 1e-9) r = (v + outt) / inn - 1;
    else { r = 0; if (cashMode && (Math.abs(v) > 1e-9 || Math.abs(outt) > 1e-9)) out.undefinedDays.push(d); }
    if (!Number.isFinite(r)) r = 0;
    idx *= 1 + r;
    cumIn += inn; cumOut += outt;
    out.value.push(v); out.cash.push(cashMode ? cash : null); out.extIn.push(inn); out.extOut.push(outt); out.netIn.push(cumIn - cumOut); out.ret.push(r); out.twr.push(idx);
    prevV = v;
  }
  out.scale = new Map(refs.map((r) => [r, qty.get(r) > 1e-12 ? units.get(r) / qty.get(r) : 1])); // series shares per share held on the last day
  return out;
}

/** XIRR of dated cash flows [{date, amount}] (negative = money in). Null when it cannot be solved. */
export function xirr(flows) {
  const f = (flows || []).filter((x) => x && isDate(x.date) && Number.isFinite(x.amount) && x.amount !== 0).sort((a, b) => (a.date < b.date ? -1 : 1));
  if (f.length < 2 || !f.some((x) => x.amount < 0) || !f.some((x) => x.amount > 0)) return null;
  const t0 = toUTC(f[0].date), yrs = f.map((x) => (toUTC(x.date) - t0) / DAY / 365);
  const npv = (r) => f.reduce((a, x, i) => a + x.amount / (1 + r) ** yrs[i], 0);
  let lo = -0.9999, hi = 10, flo = npv(lo), fhi = npv(hi);
  for (let k = 0; k < 20 && flo * fhi > 0; k++) { hi *= 3; fhi = npv(hi); }
  if (flo * fhi > 0) return null;
  for (let k = 0; k < 300; k++) {
    const mid = (lo + hi) / 2, fm = npv(mid);
    if (Math.abs(fm) < 1e-9 || hi - lo < 1e-12) return mid;
    if (flo * fm < 0) { hi = mid; fhi = fm; } else { lo = mid; flo = fm; }
  }
  return (lo + hi) / 2;
}

/** XIRR flows from a value history: money in negative, money out positive, the last value as a final inflow. */
export function flowsFromHistory(h) {
  const flows = [];
  h.dates.forEach((d, i) => { if (h.extIn[i]) flows.push({ date: d, amount: -h.extIn[i] }); if (h.extOut[i]) flows.push({ date: d, amount: h.extOut[i] }); });
  if (h.dates.length) flows.push({ date: h.dates[h.dates.length - 1], amount: h.value[h.value.length - 1] });
  return flows;
}

/**
 * XIRR since inception, in the two forms it can be read: `period` = for the whole time so far, which stands beside the TWR since inception;
 * `yearly` = the same rate per year, only once there is a year of it (a yearly rate from a few weeks would be a huge number nobody earned).
 */
export function xirrSinceInception(h) {
  if (!h?.dates?.length) return null;
  const flows = flowsFromHistory(h), rate = xirr(flows); if (rate == null) return null;
  const start = flows[0].date, end = h.dates[h.dates.length - 1], days = Math.round((toUTC(end) - toUTC(start)) / DAY);
  return days > 0 ? { period: (1 + rate) ** (days / 365) - 1, yearly: days >= 365 ? rate : null, days, start, end } : null;
}

/** Return of an index series between the last point on or before `from` and the end; annualised when > 1 year. */
export function periodReturn(dates, idx, from) {
  if (!dates.length) return null;
  const j = lastLE(dates, from);
  const base = j >= 0 ? idx[j] : null;
  if (base == null || !(base > 0)) return null;
  const r = idx[idx.length - 1] / base - 1;
  return r;
}
export function annualise(r, from, to) {
  if (r == null || !from || !to) return null;
  const days = (toUTC(to) - toUTC(from)) / DAY;
  return days >= 365 ? (1 + r) ** (365.25 / days) - 1 : null;
}

/** Monthly and yearly returns from a chain-linked index. [{year, months: [12 or null], total}] newest first. */
export function monthlyTable(dates, idx) {
  if (!dates.length) return [];
  const ends = new Map(); // "YYYY-MM" -> index at the month's last point
  dates.forEach((d, i) => ends.set(d.slice(0, 7), idx[i]));
  const keys = [...ends.keys()];
  const years = new Map();
  let prev = 1; // the index starts at 1 before the first point
  for (const k of keys) {
    const v = ends.get(k), y = +k.slice(0, 4), m = +k.slice(5, 7) - 1;
    if (!years.has(y)) years.set(y, { year: y, months: Array(12).fill(null), start: prev, end: v });
    const row = years.get(y);
    row.months[m] = v / prev - 1; row.end = v; prev = v;
  }
  return [...years.values()].map((r) => ({ year: r.year, months: r.months, total: r.end / r.start - 1 })).sort((a, b) => b.year - a.year);
}

/** Risk of a daily return series, optionally against a benchmark's daily returns on the same dates. */
export function riskStats(ret, { bench = null, rf = 0, perYear = 252 } = {}) {
  const r = (ret || []).filter((x) => Number.isFinite(x));
  if (r.length < 20) return null;
  const mean = r.reduce((a, b) => a + b, 0) / r.length;
  const sd = Math.sqrt(r.reduce((a, b) => a + (b - mean) ** 2, 0) / (r.length - 1));
  const down = Math.sqrt(r.reduce((a, b) => a + Math.min(0, b) ** 2, 0) / r.length);
  const annRet = (r.reduce((a, b) => a * (1 + b), 1)) ** (perYear / r.length) - 1;
  let peak = 1, v = 1, mdd = 0, worstFrom = null, worstTo = null, peakAt = 0;
  r.forEach((x, i) => { v *= 1 + x; if (v > peak) { peak = v; peakAt = i; } const dd = v / peak - 1; if (dd < mdd) { mdd = dd; worstFrom = peakAt; worstTo = i; } });
  const sorted = [...r].sort((a, b) => a - b);
  const q = (p) => sorted[Math.max(0, Math.min(sorted.length - 1, Math.floor(p * (sorted.length - 1))))];
  const var95 = -q(0.05);
  const tail = sorted.slice(0, Math.max(1, Math.floor(0.05 * sorted.length)));
  const es95 = -tail.reduce((a, b) => a + b, 0) / tail.length;
  const out = {
    days: r.length, vol: sd * Math.sqrt(perYear), annReturn: annRet, sharpe: sd > 0 ? (annRet - rf) / (sd * Math.sqrt(perYear)) : null,
    sortino: down > 0 ? (annRet - rf) / (down * Math.sqrt(perYear)) : null, maxDrawdown: mdd, mddFrom: worstFrom, mddTo: worstTo,
    var95, es95, best: sorted[sorted.length - 1], worst: sorted[0], positive: r.filter((x) => x > 0).length / r.length,
  };
  if (bench && bench.length === ret.length) {
    const pairs = ret.map((x, i) => [x, bench[i]]).filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b));
    if (pairs.length >= 20) {
      const ma = pairs.reduce((a, p) => a + p[0], 0) / pairs.length, mb = pairs.reduce((a, p) => a + p[1], 0) / pairs.length;
      let cov = 0, vb = 0, va = 0;
      for (const [a, b] of pairs) { cov += (a - ma) * (b - mb); vb += (b - mb) ** 2; va += (a - ma) ** 2; }
      out.beta = vb > 0 ? cov / vb : null;
      out.correlation = va > 0 && vb > 0 ? cov / Math.sqrt(va * vb) : null;
      const diff = pairs.map(([a, b]) => a - b), md = diff.reduce((a, b) => a + b, 0) / diff.length;
      const te = Math.sqrt(diff.reduce((a, b) => a + (b - md) ** 2, 0) / (diff.length - 1)) * Math.sqrt(perYear);
      const benchAnn = (pairs.reduce((a, p) => a * (1 + p[1]), 1)) ** (perYear / pairs.length) - 1;
      out.trackingError = te; out.benchAnnReturn = benchAnn;
      out.infoRatio = te > 0 ? (annRet - benchAnn) / te : null;
      out.upCapture = capture(pairs, (b) => b > 0); out.downCapture = capture(pairs, (b) => b < 0);
    }
  }
  return out;
}
function capture(pairs, pick) {
  const p = pairs.filter(([, b]) => pick(b));
  if (p.length < 5) return null;
  const a = p.reduce((x, [r]) => x * (1 + r), 1) ** (1 / p.length) - 1, b = p.reduce((x, [, r]) => x * (1 + r), 1) ** (1 / p.length) - 1;
  return b !== 0 ? a / b : null;
}

/** Daily returns of a close series on a date grid (the previous close carried over closed days). */
export function gridReturns(dates, s) {
  const out = new Array(dates.length).fill(null);
  if (!s?.time?.length) return out;
  let j = -1, prev = null;
  dates.forEach((d, i) => {
    while (j + 1 < s.time.length && s.time[j + 1] <= d) j++;
    const px = j >= 0 ? s.close[j] : null;
    if (px != null && prev != null && prev > 0) out[i] = px / prev - 1;
    if (px != null) prev = px;
  });
  return out;
}

/** Pearson correlation of two return arrays (nulls skipped pairwise). */
export function correlation(a, b) {
  const p = [];
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (Number.isFinite(a[i]) && Number.isFinite(b[i])) p.push([a[i], b[i]]);
  if (p.length < 20) return null;
  const ma = p.reduce((s, x) => s + x[0], 0) / p.length, mb = p.reduce((s, x) => s + x[1], 0) / p.length;
  let c = 0, va = 0, vb = 0;
  for (const [x, y] of p) { c += (x - ma) * (y - mb); va += (x - ma) ** 2; vb += (y - mb) ** 2; }
  return va > 0 && vb > 0 ? c / Math.sqrt(va * vb) : null;
}

/** Concentration of weights (fractions): top-5 share, HHI and the effective number of holdings. */
export function concentration(weights) {
  const w = (weights || []).filter((x) => x > 0).sort((a, b) => b - a);
  const s = w.reduce((a, b) => a + b, 0);
  if (!s) return { top1: null, top5: null, hhi: null, effective: null };
  const ww = w.map((x) => x / s), hhi = ww.reduce((a, b) => a + b * b, 0);
  return { top1: ww[0], top5: ww.slice(0, 5).reduce((a, b) => a + b, 0), hhi, effective: 1 / hhi };
}

/** Weights by any key of the holding rows (fractions of the market value). */
export function allocation(rows, keyOf) {
  const m = new Map();
  let tot = 0;
  for (const r of rows) { if (!r.open || r.mvBase == null) continue; const k = keyOf(r) || "—"; m.set(k, (m.get(k) || 0) + r.mvBase); tot += r.mvBase; }
  return [...m].map(([key, v]) => ({ key, value: v, weight: tot > 0 ? v / tot : 0 })).sort((a, b) => b.value - a.value);
}

/**
 * Trades to reach target weights. rows: [{ref, mvBase, pxBase (price in base per share)}]; targets: {ref: weight};
 * mode "full" buys and sells, "buyOnly" puts only the new cash into the most underweight lines.
 */
export function rebalance(rows, targets, { cash = 0, mode = "full", wholeShares = true } = {}) {
  const keys = [...new Set([...rows.map((r) => r.ref), ...Object.keys(targets || {})])];
  const tw = Object.fromEntries(keys.map((k) => [k, Math.max(0, n(targets?.[k]) || 0)]));
  const tSum = Object.values(tw).reduce((a, b) => a + b, 0);
  if (!(tSum > 0)) return { lines: [], cashLeft: cash, note: "Set at least one target weight." };
  const by = new Map(rows.map((r) => [r.ref, r]));
  const mv = rows.reduce((a, r) => a + (r.mvBase || 0), 0), total = mv + (cash || 0);
  let lines = keys.map((k) => {
    const r = by.get(k), cur = r?.mvBase || 0, target = (tw[k] / tSum) * total;
    return { ref: k, current: cur, currentW: total > 0 ? cur / total : 0, targetW: tw[k] / tSum, target, diff: target - cur, px: r?.pxBase ?? null };
  });
  if (mode === "buyOnly") {
    const short = lines.filter((l) => l.diff > 0), need = short.reduce((a, l) => a + l.diff, 0);
    const scale = need > 0 ? Math.min(1, (cash || 0) / need) : 0;
    lines = lines.map((l) => ({ ...l, diff: l.diff > 0 ? l.diff * scale : 0 }));
  }
  let spent = 0;
  for (const l of lines) {
    if (l.px > 0) {
      const raw = l.diff / l.px;
      l.shares = (wholeShares ? (raw > 0 ? Math.floor(raw + 1e-9) : Math.ceil(raw - 1e-9)) : raw) || 0; // never -0
      l.trade = l.shares * l.px;
    } else { l.shares = null; l.trade = null; }
    spent += l.trade ?? 0;
    l.after = l.current + (l.trade ?? 0);
  }
  const totalAfter = lines.reduce((a, l) => a + l.after, 0) + ((cash || 0) - spent);
  for (const l of lines) l.afterW = totalAfter > 0 ? l.after / totalAfter : 0;
  return { lines, cashLeft: (cash || 0) - spent, note: lines.some((l) => l.px == null && Math.abs(l.diff) > 0) ? "Lines without a price cannot be sized." : null };
}

/** Realised gains grouped by period (India FY or calendar year) and short / long term. */
export function realisedByPeriod(realised, { fy = true } = {}) {
  const m = new Map();
  for (const r of realised) {
    const k = fy ? indianFy(r.sellDate) : r.sellDate.slice(0, 4);
    if (!m.has(k)) m.set(k, { period: k, short: 0, long: 0, proceeds: 0, cost: 0, count: 0 });
    const x = m.get(k);
    x[r.longTerm ? "long" : "short"] += r.gainBase; x.proceeds += r.proceedsBase; x.cost += r.costBase; x.count++;
  }
  return [...m.values()].sort((a, b) => (a.period < b.period ? 1 : -1));
}

/** Dividends by year and month (base currency) and trailing 12-month total. */
export function incomeTable(list, { ccyOf = () => null, fxAt = () => 1, today = null } = {}) {
  const { txs } = cleanTxs(list);
  const years = new Map();
  let ttm = 0;
  const cut = today ? new Date(toUTC(today) - 365 * DAY).toISOString().slice(0, 10) : null;
  const items = [];
  for (const t of txs) {
    if (t.type !== "div") continue;
    const a = t.amount * (fxAt(ccyOf(t.ref), t.date) ?? 1);
    const y = +t.date.slice(0, 4), m = +t.date.slice(5, 7) - 1;
    if (!years.has(y)) years.set(y, { year: y, months: Array(12).fill(0), total: 0 });
    years.get(y).months[m] += a; years.get(y).total += a;
    if (cut && t.date > cut) ttm += a;
    items.push({ ...t, amountBase: a });
  }
  return { years: [...years.values()].sort((a, b) => b.year - a.year), ttm, items };
}

// ---------------------------------------------------------------- import
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
/** Dates as brokers write them. dayFirst decides 03/04/2026 (true = 3 April, the Indian way). */
export function parseDate(s, { dayFirst = true } = {}) {
  const t = String(s || "").trim();
  if (!t) return null;
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return fmt(+m[1], +m[2], +m[3]);
  m = t.match(/^(\d{4})(\d{2})(\d{2})(?:$|[;T ,])/); // 20241001 or 20241001;093629 (Interactive Brokers)
  if (m) return fmt(+m[1], +m[2], +m[3]);
  m = t.match(/^(\d{1,2})[-/. ]([A-Za-z]{3})[A-Za-z]*[-/. ,]+(\d{2,4})/);
  if (m && MON[m[2].toLowerCase()]) return fmt(year(m[3]), MON[m[2].toLowerCase()], +m[1]);
  m = t.match(/^([A-Za-z]{3})[A-Za-z]*[ -](\d{1,2}),?[ -](\d{2,4})/);
  if (m && MON[m[1].toLowerCase()]) return fmt(year(m[3]), MON[m[1].toLowerCase()], +m[2]);
  m = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (m) {
    let a = +m[1], b = +m[2];
    const dmy = a > 12 ? true : b > 12 ? false : dayFirst;
    return dmy ? fmt(year(m[3]), b, a) : fmt(year(m[3]), a, b);
  }
  return null;
}
const year = (y) => (String(y).length === 2 ? 2000 + +y : +y);
function fmt(y, mo, d) {
  if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && y > 1900)) return null;
  const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  if (d > last) return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}
export function splitCsvLine(line, sep) {
  const out = []; let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === sep) { out.push(cur.trim()); cur = ""; }
    else cur += c;
  }
  out.push(cur.trim());
  return out;
}
const SYN = {
  date: ["date", "trade_date", "trade date", "transaction date", "tradedate", "order_execution_time", "execution time", "settlement date", "date/time", "datetime", "date time"],
  symbol: ["symbol", "ticker", "tradingsymbol", "trading symbol", "scrip", "scrip name", "instrument", "stock", "security"],
  type: ["type", "trade_type", "trade type", "side", "action", "transaction type", "buy/sell", "b/s", "transaction"],
  qty: ["quantity", "qty", "shares", "units", "no. of shares", "filled qty", "executed qty", "executed quantity", "traded qty"],
  price: ["price", "rate", "trade price", "avg price", "average price", "trade_price", "net rate", "price per share", "buy price", "sell price", "buy/sell price", "executed price", "execution price", "fill price", "t. price", "tradeprice"],
  fees: ["fees", "brokerage", "charges", "commission", "total charges", "fee"],
  amount: ["amount", "value", "net amount", "dividend"],
  ratio: ["ratio"],
  isin: ["isin", "isin code", "isin number", "isin no", "isin no."],
  exchange: ["exchange", "exch"],
  note: ["note", "notes", "remarks", "comment"],
  level: ["levelofdetail", "level of detail"],
  assetClass: ["assetclass", "asset class", "asset_class", "security type", "sec type"],
  tax: ["tax", "taxes"], code: ["code"], currency: ["currencyprimary", "currency", "ccy"], name: ["description"], under: ["underlyingsymbol", "underlying symbol", "underlying"], strike: ["strike"], expiry: ["expiry", "expiration", "expiry date"], right: ["put/call", "putcall", "right"], mult: ["multiplier"],
};
/** A Ventura Securities back-office trade report ("Contarct Number" is their own spelling). Its headings, in any order. */
const VENTURA = { symbol: ["scrip name"], date: ["trade date"], type: ["type"], qty: ["quantity"], price: ["gross rate"], isin: ["isin number"], exchange: ["exchange"], client: ["client code"], series: ["series"], gross: ["gross value"], net: ["value"], parts: ["gross brokerage", "other charges", "turnover charges", "gst", "stamp duty", "stt ctt", "ipf", "demat charges", "sebifee", "auction charges"] };
/** Lines of a CSV file; a cell in quotes may run over several lines (headings such as "Client⏎Code"): they are put back on one. */
function csvLines(text) {
  const out = []; let open = null;
  for (const l of String(text || "").replace(/^\uFEFF/, "").split(/\r\n|\n|\r/)) {
    const odd = (l.split('"').length - 1) % 2 === 1;
    if (open == null) { if (odd && /(^|[,;\t])"(?:[^"]|"")*$/.test(l)) open = [l]; else out.push(l); } else { open.push(l); if (odd) { out.push(open.join(" ")); open = null; } else if (open.length > 60) { out.push(...open); open = null; } } // a stray quote does not swallow the file
  }
  if (open) out.push(...open);
  return out.filter((l) => l.trim());
}
const MARKET_PRICE = ["cmp", "ltp", "current price", "current market price", "market price", "last price", "last traded price"];
const TYPE_WORDS = { buy: "buy", b: "buy", purchase: "buy", bought: "buy", sell: "sell", s: "sell", sold: "sell", sale: "sell", dividend: "div", div: "div", split: "split", bonus: "split", fee: "fee", charges: "fee", deposit: "cash_in", "cash in": "cash_in", cash_in: "cash_in", withdrawal: "cash_out", "cash out": "cash_out", cash_out: "cash_out" };

/** Sold first, bought back later: the ledger only follows what is owned, so a closed short is booked on the day it was closed (bought, then sold at the
 *  earlier price): the profit is exact. One not bought back yet is left out and named. Only for sales the broker itself marks as opening a position. */
function bookShorts(list) {
  const closed = [], held = new Map(), out = [];
  const pending = new Map(); // ref -> {sale, need}
  for (const t0 of list) {
    const { _short, ...t } = t0, q = held.get(t.ref) || 0, p = pending.get(t.ref);
    if (t.type === "sell" && _short && q <= t.qty * 0.01) { if (p) { const m = p.sale, n = m.qty + t.qty; p.sale = { ...m, price: +((m.price * m.qty + t.price * t.qty) / n).toFixed(6), qty: +n.toFixed(6), fees: +(m.fees + t.fees).toFixed(4) }; p.need += t.qty; } else pending.set(t.ref, { sale: t, need: t.qty }); continue; }
    out.push(t);
    if (t.type === "buy") {
      held.set(t.ref, q + t.qty);
      if (p) { p.need -= t.qty; if (p.need <= p.sale.qty * 0.001) { out.push({ ...p.sale, date: t.date, note: `sold short on ${p.sale.date}` }); held.set(t.ref, q + t.qty - p.sale.qty); closed.push(t.ref); pending.delete(t.ref); } }
    } else if (t.type === "sell") held.set(t.ref, Math.max(0, q - t.qty));
  }
  return { txs: out, closed, open: [...pending.keys()] };
}

/**
 * Broker CSV (Zerodha Console tradebook, or any file with date / symbol / type / quantity / price columns) to
 * transactions. resolve({symbol, isin, exchange}) -> ref or null. Fills of one symbol on one day and side are
 * merged at their average price. Returns {txs, missing, skipped, format, dayFirst}.
 */
export function parseTradesCsv(text, resolve, { dayFirst = true, defaultDate = null } = {}) {
  const lines = csvLines(text);
  if (lines.length < 2) return { txs: [], missing: [], skipped: 0, format: null, errors: ["The file needs a header row and at least one trade."] };
  const sepOf = (l) => [",", ";", "\t"].sort((a, b) => l.split(b).length - l.split(a).length)[0];
  const headOf = (l) => splitCsvLine(l, sepOf(l)).map((h) => h.toLowerCase().replace(/\s+/g, " ").trim());
  // The header is not always line 1: broker reports (Interactive Brokers Flex) open with a title / account line.
  // Take the first of the top lines that names a symbol column and a date, quantity or price column.
  let hi = 0;
  for (let k = 0; k < Math.min(lines.length, 25); k++) {
    const h = headOf(lines[k]);
    if (h.some((x) => SYN.symbol.includes(x)) && h.some((x) => SYN.date.includes(x) || SYN.qty.includes(x) || SYN.price.includes(x))) { hi = k; break; }
  }
  const sep = sepOf(lines[hi]);
  const head = headOf(lines[hi]);
  const col = Object.fromEntries(Object.entries(SYN).map(([k, names]) => [k, head.findIndex((h) => names.includes(h))])), notes = [];
  // Ventura: the price is the Gross Rate (before brokerage) and every charge has a column of its own; what was really paid is Value, so the charges are Value less Gross Value
  const ventura = ["scrip name", "gross rate", "gross value", "client code"].every((x) => head.includes(x)), V = ventura ? Object.fromEntries(Object.entries(VENTURA).map(([k, l]) => [k, k === "parts" ? l.map((x) => head.indexOf(x)).filter((x) => x >= 0) : head.indexOf(l[0])])) : null, clients = new Set();
  if (V) for (const k of Object.keys(SYN)) col[k] = V[k] ?? -1;
  // "Price (₹)", "Trade Price (INR)": the unit behind the name is not part of the name
  const plain = head.map((h) => h.replace(/\s*[([](₹|rs\.?|inr|usd|\$|nos?\.?)[)\]]$/, "").trim());
  if (!V) for (const [k, names] of Object.entries(SYN)) if (col[k] < 0) col[k] = plain.findIndex((h, i) => h !== head[i] && names.includes(h));
  // the desk's order lists give the market price at the time of the order ("CMP") and no other price: used only when each line says buy or sell
  if (col.price < 0 && col.type >= 0) { col.price = plain.findIndex((h) => MARKET_PRICE.includes(h)); if (col.price >= 0) notes.push(`The price was taken from the column “${splitCsvLine(lines[hi], sep)[col.price]}”.`); }
  // the trade date wins over a date / time stamp when both exist (IB: TradeDate is the exchange's session day, DateTime is local)
  if (col.date >= 0) { const pref = ["trade_date", "trade date", "tradedate"].map((n) => head.indexOf(n)).find((x) => x >= 0); if (pref != null) col.date = pref; }
  // where the share is listed says more than where the order was filled (IB: "DARK", "IBKR")
  { const l = ["listingexchange", "listing exchange"].map((n) => head.indexOf(n)).find((x) => x >= 0); if (l != null) col.exchange = l; }
  // 3/4/2025 can be read two ways. When the same column also holds a date like 9/30/2024 and none like 30/9/2024, the whole file is month first.
  if (col.date >= 0) { let mdy = 0, dmy = 0; for (let i = hi + 1; i < lines.length; i++) { const m = String(splitCsvLine(lines[i], sep)[col.date] || "").match(/^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}/); if (m) { if (+m[1] > 12) dmy++; else if (+m[2] > 12) mdy++; } } if (mdy && !dmy) dayFirst = false; else if (dmy && !mdy) dayFirst = true; }
  // A file with no quantity column but an "Amount" next to a Rate / Price: Amount is the number of shares (as in the
  // desk's IMB trade files), not a rupee value. A rupee value would sit beside a quantity column instead.
  if (col.qty < 0 && col.amount >= 0 && col.price >= 0) { col.qty = col.amount; col.amount = -1; }
  const format = head.includes("trade_type") && head.includes("order_execution_time") ? "zerodha" : V ? "ventura" : "generic";
  const fileDate = col.date < 0 ? parseDate(defaultDate) : null;
  if (col.price < 0 && col.symbol >= 0 && (col.qty >= 0 || col.amount >= 0) && lines.slice(1).some((l) => /\b(buy|sell|b|s|bought|sold|purchase|sale)\b/i.test(l))) return { txs: [], missing: [], skipped: lines.length - 1, format, errors: [`Could not find the price column (headers seen: ${head.join(", ")}).`] };
  if ((col.date < 0 && !fileDate) || col.symbol < 0) return { txs: [], missing: [], skipped: lines.length - 1, format, errors: [col.date < 0 && col.symbol >= 0 ? "The file has no date column: give the trade date." : "Could not find the date and symbol columns."] };
  const agg = new Map(), missing = new Set(), errors = [];
  let skipped = 0, skippedOther = 0, conversions = 0; const unlisted = new Set(), options = new Set(), alias = new Map();
  // Flex reports repeat each trade as EXECUTION lines and again as ORDER / summary lines: use the executions only.
  const hasExec = col.level >= 0 && lines.slice(hi + 1).some((l) => /^execution$/i.test(String(splitCsvLine(l, sep)[col.level] || "").trim()));
  // a commission column with negative numbers writes costs as negatives, and a rare positive one is money back
  const negFees = col.fees >= 0 && lines.slice(hi + 1).some((l) => +(splitCsvLine(l, sep)[col.fees] || 0) < 0), cost = (v) => (v == null || !Number.isFinite(v) ? 0 : negFees ? -v : Math.abs(v));
  const wide = col.assetClass >= 0 && col.currency >= 0; // a full broker report: it says what each line is and its currency
  // a share that changed its ticker keeps its ISIN: the ticker we know stands for the old one too (GXG is COLO today)
  if (wide && col.isin >= 0) for (let i = hi + 1; i < lines.length; i++) { const c = splitCsvLine(lines[i], sep), isin = String(c[col.isin] || "").toUpperCase(); if (!isin || alias.has(isin) || !/^(STK|STOCK|ETF|EQ)/i.test(c[col.assetClass] || "")) continue; const r = resolve({ symbol: String(c[col.symbol] || "").toUpperCase().replace(/ ([A-Z])$/, ".$1"), isin, exchange: col.exchange >= 0 ? String(c[col.exchange] || "").toUpperCase() || null : null, currency: c[col.currency] || null, price: +c[col.price] || null }); if (r) alias.set(isin, r); }
  for (let i = hi + 1; i < lines.length; i++) {
    const c = splitCsvLine(lines[i], sep);
    if (/^(BOF|EOF|BOA|EOA|BOS|EOS|HEADER|FOOTER|FOOT)$/i.test(c[0]) && (c[0].toUpperCase() !== "HEADER" || i > hi)) continue; // section markers and repeated headers
    if (hasExec && !/^execution$/i.test(String(c[col.level] || "").trim())) continue;
    const get = (k) => (col[k] >= 0 ? c[col[k]] : "");
    let venturaFees = null;
    if (V) {
      if (!get("date") && !get("symbol") && !get("type")) continue; // the totals under the list
      if (/f\s*&?\s*o|deriv|curr|comm|mcx|ncdex/i.test(get("exchange"))) { skippedOther++; continue; }
      if (c[V.client]) clients.add(c[V.client]);
      const v = (x) => (x >= 0 ? +String(c[x] || "0").replace(/,/g, "") || 0 : 0), sum = V.parts.reduce((a, x) => a + Math.abs(v(x)), 0), paid = Math.abs(v(V.net) - v(V.gross));
      venturaFees = v(V.net) && v(V.gross) && Math.abs(paid - sum) <= Math.max(2, sum * 0.05) ? paid : sum; // the columns are rounded (stamp duty to the rupee), the Value is not
    }
    // Broker files (Interactive Brokers Flex) mix stocks, options and currency conversions in one sheet. An option becomes a holding of its own, counted in
    // contracts and priced per contract (quote x 100). A currency conversion only moves money between two pockets of the same cash: it is counted and left out.
    const ac = String(get("assetClass") || "").trim().toUpperCase(), isOpt = /^OPT/.test(ac); let opt = null;
    if (isOpt) {
      const o = parseOcc(get("symbol")), r = String(get("right") || o?.right || "").trim().toUpperCase()[0], expiry = parseDate(get("expiry"), { dayFirst }) || o?.expiry, strike = +(get("strike") || o?.strike || 0), under = get("under") || o?.under, mult = +(get("mult") || 100);
      if ((r === "C" || r === "P") && expiry && strike > 0 && under && mult > 0) opt = { ref: optionRef({ ccy: get("currency") || "USD", under, expiry, right: r, strike, mult }), mult };
    }
    if (ac === "CASH") { conversions++; continue; }
    if (col.assetClass >= 0 && !opt) { if (ac && !["STK", "STOCK", "ETF", "EQ", "EQUITY", "EQUITIES"].includes(ac)) { skippedOther++; continue; } }
    const date = col.date < 0 ? fileDate : parseDate(get("date"), { dayFirst });
    const rawType = String(get("type") || "buy").toLowerCase().trim();
    const type = TYPE_WORDS[rawType] || null;
    const symbol = String(get("symbol") || "").toUpperCase().replace(/^(NSE|BSE|NASDAQ|NYSE):/, "").trim().replace(wide ? / ([A-Z])$/ : /$^/, ".$1"); // IB writes a share class as "BRK B"
    if (!date || !type || (!symbol && !["fee", "cash_in", "cash_out"].includes(type))) { skipped++; if (errors.length < 5) errors.push(`Row ${i + 1}: could not read ${!date ? "the date" : !type ? `the type “${rawType}”` : "the symbol"}`); continue; }
    const num = (k) => { const v = String(get(k) || "").replace(/[₹$,\s]/g, ""); return v === "" ? null : +v; };
    let ref = null;
    if (opt) { ref = opt.ref; options.add(ref); }
    else if (symbol) {
      const isin = String(get("isin") || "").trim().toUpperCase() || null, currency = String(get("currency") || "").trim().toUpperCase() || null;
      ref = (isin && alias.get(isin)) || resolve({ symbol, isin, exchange: String(get("exchange") || "").trim().toUpperCase().replace(V ? / .*$/ : /$^/, "") || null, currency, price: num("price") });
      if (!ref && wide && currency && isin) { ref = unlistedRef({ ccy: currency, symbol, isin }); unlisted.add(symbol); } // no prices here: kept, at the price of its own last trade
      if (!ref) { missing.add(symbol); continue; }
    }
    if (type === "buy" || type === "sell") {
      const qty = Math.abs(num("qty") ?? NaN), px0 = num("price"), price = opt && px0 != null ? +(px0 * opt.mult).toFixed(6) : px0;
      // a missing or empty price is NOT a zero price (2026-12-03: a "Buy Price" column went unread and every trade
      // was booked at 0, so the holdings showed nonsense)
      if (!(qty > 0) || price == null || !(price > 0)) { skipped++; if (errors.length < 5) errors.push(`Row ${i + 1}: ${!(qty > 0) ? "no quantity" : "no price"}`); continue; }
      const key = `${date}|${ref}|${type}`;
      const a = agg.get(key) || { date, type, ref, qty: 0, value: 0, fees: 0, note: get("note") || (ref.includes("|STK|") ? String(get("name") || "") : ""), opened: 0 };
      if (type === "sell" && /(^|;)O(;|$)/.test(String(get("code") || ""))) a.opened += qty; // the broker says this sale OPENED a position: sold short
      a.qty += qty; a.value += qty * price; a.fees += venturaFees ?? cost(num("fees")) + Math.abs(num("tax") || 0);
      agg.set(key, a);
    } else if (type === "split") {
      const ratio = num("ratio");
      if (ratio > 0) agg.set(`${date}|${ref}|split|${i}`, { date, type, ref, ratio, note: get("note") || "" }); else skipped++;
    } else {
      const amount = Math.abs(num("amount") ?? num("price") ?? NaN);
      if (amount > 0) agg.set(`${date}|${ref}|${type}|${i}`, { date, type, ref, amount, note: get("note") || "" }); else skipped++;
    }
  }
  const txs = [...agg.values()].map((a) => (a.type === "buy" || a.type === "sell" ? { date: a.date, type: a.type, ref: a.ref, qty: +a.qty.toFixed(6), price: +(a.value / a.qty).toFixed(6), fees: +a.fees.toFixed(4), note: a.note, ...(a.opened > a.qty * 0.9 ? { _short: true } : {}) } : a));
  txs.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const shorts = bookShorts(txs);
  if (clients.size > 1) notes.push(`This file has trades of ${clients.size} clients (${[...clients].slice(0, 5).join(", ")}): they would all go into this one portfolio.`);
  return { txs: shorts.txs, shorts: shorts.closed, openShorts: shorts.open, missing: [...missing], skipped, skippedOther, conversions, options: options.size, unlisted: [...unlisted], format: wide && head.includes("levelofdetail") ? "ib" : format, errors: [...notes, ...errors] };
}

/**
 * Rolling returns: for every date at least `years` after the start of the window, the annualised return of the
 * index over the `years` before it (the index on the last date on or before the start date is the base). Shows
 * how much the result depended on the day you started. windowYears limits the dates considered (10 = last 10 years).
 * bench (optional) is an index on the same dates; beat = the share of starts where the portfolio did better.
 */
export function rollingReturns(dates, idx, years, { windowYears = 10, bench = null } = {}) {
  const n = dates.length;
  if (!n) return { points: [], summary: null };
  const back = (iso, y) => `${+iso.slice(0, 4) - y}${iso.slice(4)}`;
  const from = back(dates[n - 1], windowYears);
  const points = [];
  for (let i = 0; i < n; i++) {
    if (dates[i] < from) continue;
    const start = back(dates[i], years);
    if (start < dates[0]) continue;
    const j = lastLE(dates, start);
    if (j < 0 || !(idx[j] > 0) || idx[i] == null) continue;
    const ann = (idx[i] / idx[j]) ** (1 / years) - 1;
    let b = null;
    if (bench && bench[j] > 0 && bench[i] != null && Number.isFinite(bench[i])) b = (bench[i] / bench[j]) ** (1 / years) - 1;
    points.push({ date: dates[i], value: ann, bench: b });
  }
  if (!points.length) return { points, summary: null };
  const v = points.map((p) => p.value).sort((a, b) => a - b);
  const q = (p) => v[Math.min(v.length - 1, Math.max(0, Math.round(p * (v.length - 1))))];
  const withB = points.filter((p) => p.bench != null);
  return {
    points,
    summary: {
      count: v.length, min: v[0], max: v[v.length - 1], median: q(0.5), p25: q(0.25), p75: q(0.75),
      mean: v.reduce((a, b) => a + b, 0) / v.length, positive: v.filter((x) => x > 0).length / v.length,
      beat: withB.length ? withB.filter((p) => p.value > p.bench).length / withB.length : null,
    },
  };
}

/** Trading days still needed before risk ratios mean anything (the page shows figures from `need` daily returns). */
export function historyNeeded(dates, need = 20) {
  const have = Math.max(0, (dates?.length || 0) - 1);
  return { have, need, more: Math.max(0, need - have) };
}
