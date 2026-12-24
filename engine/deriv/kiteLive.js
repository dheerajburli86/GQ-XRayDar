// Live derivatives from Zerodha Kite Connect (owner, 2026-12-04: "cover every derivative Kite offers").
//
// Pure functions only (no I/O): the instrument list, the binary WebSocket tick format, which contracts get the
// three streaming connections, the live chain in the same shape as an end-of-day session (so every chain analytic
// in engine/deriv/chain.js works on it unchanged), trade classification for the tape, sweeps, and the minute
// series of each underlying. The server module (server/lib/kiteDeriv.mjs) does the fetching.
//
// Facts vs interpretation: prices, quantities, OI, depth and trade times are what the exchange published through
// Kite. Trade side (buyer / seller initiated), blocks and sweeps are classifications made here and say so.

import { impliedVol, gbs } from "./pricing.js";
import { splitCsvLine } from "./nse.js";

/** Derivative exchanges Kite carries, with their session (IST minutes), option expiry time and display name. */
export const KITE_DERIV_EXCHANGES = {
  NFO: { name: "NSE F&O", open: 555, close: 930, expiryHm: "15:30", spot: "NSE" },
  BFO: { name: "BSE F&O", open: 555, close: 930, expiryHm: "15:30", spot: "BSE" },
  MCX: { name: "MCX commodities", open: 540, close: 1430, expiryHm: "23:30", spot: null },
  CDS: { name: "NSE currency", open: 540, close: 1020, expiryHm: "12:30", spot: null },
};
/** Kite's index tradingsymbols for the index underlyings (spot = the index itself). */
export const KITE_INDEX_SPOT = {
  "NFO:NIFTY": "NSE:NIFTY 50", "NFO:BANKNIFTY": "NSE:NIFTY BANK", "NFO:FINNIFTY": "NSE:NIFTY FIN SERVICE",
  "NFO:MIDCPNIFTY": "NSE:NIFTY MID SELECT", "NFO:NIFTYNXT50": "NSE:NIFTY NEXT 50",
  "BFO:SENSEX": "BSE:SENSEX", "BFO:BANKEX": "BSE:BANKEX", "BFO:SENSEX50": "BSE:SNSX50",
};
export const WS_CONNECTIONS = 3, WS_PER_CONNECTION = 3000;

/** Underlying key used everywhere: NSE F&O keeps the bare name (NIFTY, RELIANCE) so it joins the end-of-day data. */
export const undKey = (exch, name) => (exch === "NFO" ? name : `${exch}:${name}`);
export function splitUndKey(key) {
  const i = String(key).indexOf(":");
  return i < 0 ? { exch: "NFO", name: key } : { exch: key.slice(0, i), name: key.slice(i + 1) };
}

/**
 * Kite's instrument dump (CSV) -> { contracts, spots }.
 * contracts: every future / option on the derivative exchanges; spots: equity and index rows that are underlyings.
 */
export function parseInstruments(csv, today = null) {
  const lines = String(csv || "").split(/\r?\n/).filter(Boolean);
  if (!lines.length) return { contracts: [], spots: new Map() };
  const head = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  const need = ["instrument_token", "tradingsymbol", "name", "expiry", "strike", "lot_size", "instrument_type", "segment", "exchange", "tick_size"];
  const ix = Object.fromEntries(need.map((k) => [k, head.indexOf(k)]));
  const missing = need.filter((k) => ix[k] < 0);
  if (missing.length) throw new Error(`Kite instrument list: missing ${missing.join(", ")} in header ${head.join(",")}`);
  const contracts = [], spots = new Map();
  for (let i = 1; i < lines.length; i++) {
    const c = splitCsvLine(lines[i]);
    const exch = c[ix.exchange], type = c[ix.instrument_type];
    if (KITE_DERIV_EXCHANGES[exch] && (type === "FUT" || type === "CE" || type === "PE")) {
      const expiry = c[ix.expiry] || null;
      if (today && expiry && expiry < today) continue;
      const name = c[ix.name] || c[ix.tradingsymbol];
      contracts.push({
        token: +c[ix.instrument_token], sym: c[ix.tradingsymbol], exch, name, und: undKey(exch, name), expiry,
        type, cp: type === "CE" ? 1 : type === "PE" ? -1 : 0, strike: type === "FUT" ? null : +c[ix.strike],
        lot: +c[ix.lot_size] || 1, tick: +c[ix.tick_size] || 0.05,
      });
    } else if (exch === "NSE" || exch === "BSE") {
      const seg = c[ix.segment];
      if (seg === "INDICES" || type === "EQ") spots.set(`${exch}:${c[ix.tradingsymbol]}`, { token: +c[ix.instrument_token], sym: c[ix.tradingsymbol], exch, index: seg === "INDICES" });
    }
  }
  return { contracts, spots };
}

/** Group contracts by underlying with the spot instrument each one reads. */
export function groupUnderlyings(contracts, spots) {
  const by = new Map();
  for (const c of contracts) {
    let u = by.get(c.und);
    if (!u) { u = { und: c.und, exch: c.exch, name: c.name, futures: [], options: [], expiries: new Set(), lot: c.lot }; by.set(c.und, u); }
    (c.type === "FUT" ? u.futures : u.options).push(c);
    u.expiries.add(c.expiry);
  }
  for (const u of by.values()) {
    u.futures.sort((a, b) => (a.expiry < b.expiry ? -1 : 1));
    u.expiries = [...u.expiries].sort();
    const idx = KITE_INDEX_SPOT[`${u.exch}:${u.name}`];
    const sp = idx ? spots.get(idx) : KITE_DERIV_EXCHANGES[u.exch].spot ? spots.get(`${KITE_DERIV_EXCHANGES[u.exch].spot}:${u.name}`) : null;
    u.kind = idx ? "index" : u.exch === "MCX" ? "commodity" : u.exch === "CDS" ? (/^[A-Z]{6}$/.test(String(u.name || u.und).replace(/^.*:/, "")) ? "currency" : "interest rate") : "stock";
    u.spot = sp ? { token: sp.token, sym: sp.sym, index: sp.index } : null; // MCX / currency: the nearest future stands in
    u.lot = (u.futures[0] || u.options[0])?.lot || u.lot;
  }
  return by;
}

/**
 * Pick what the three WebSocket connections stream (budget 9,000 in full mode, depth included). Priority:
 * spots, every future, then options around the money (nearest expiries first, wider for indices), ranked by how
 * close the strike is to the reference price. Everything else is still refreshed by the REST quote sweep.
 */
export function planStream(unds, refPrice, budget = WS_CONNECTIONS * WS_PER_CONNECTION) {
  const out = [], seen = new Set();
  const add = (t) => { if (t && !seen.has(t) && out.length < budget) { seen.add(t); out.push(t); } };
  const list = [...unds.values()];
  for (const u of list) add(u.spot?.token);
  for (const u of list) for (const f of u.futures) add(f.token);
  // options: rounds of strikes, nearest ring first across every underlying, so no underlying is starved
  const cand = [];
  for (const u of list) {
    const ref = refPrice(u);
    if (!(ref > 0)) continue;
    const nExp = u.kind === "index" ? 3 : u.kind === "commodity" ? 2 : 1;
    const ring = u.kind === "index" ? 40 : u.kind === "commodity" ? 15 : 10;
    u.expiries.filter((e) => u.options.some((o) => o.expiry === e)).slice(0, nExp).forEach((exp, ei) => {
      const ks = [...new Set(u.options.filter((o) => o.expiry === exp).map((o) => o.strike))].sort((a, b) => Math.abs(a - ref) - Math.abs(b - ref)).slice(0, ring);
      const rank = new Map(ks.map((k, i) => [k, i]));
      for (const o of u.options) if (o.expiry === exp && rank.has(o.strike)) cand.push({ t: o.token, r: rank.get(o.strike) + ei * 6 + (u.kind === "index" ? 0 : 2) });
    });
  }
  cand.sort((a, b) => a.r - b.r);
  for (const c of cand) add(c.t);
  return out;
}
/** Split a token list into connection-sized chunks. */
export const chunkTokens = (tokens, n = WS_PER_CONNECTION) => Array.from({ length: Math.ceil(tokens.length / n) }, (_, i) => tokens.slice(i * n, (i + 1) * n));

// --------------------------------------------------------------------------- binary ticks
const divisorOf = (token) => { const seg = token & 0xff; return seg === 3 ? 1e7 : seg === 6 ? 1e4 : 100; };

/** One binary WebSocket message -> ticks. Heartbeats (1 byte) give []. */
export function parseTicks(buf) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  if (b.length < 2) return [];
  const n = b.readInt16BE(0), out = [];
  let off = 2;
  for (let p = 0; p < n && off + 2 <= b.length; p++) {
    const len = b.readInt16BE(off); off += 2;
    const pk = b.subarray(off, off + len); off += len;
    if (pk.length < 8) continue;
    const token = pk.readUInt32BE(0), div = divisorOf(token), seg = token & 0xff;
    const px = (o) => pk.readInt32BE(o) / div;
    if (seg === 9) { // index
      const t = { token, ltp: px(4) };
      if (len >= 28) Object.assign(t, { high: px(8), low: px(12), open: px(16), close: px(20), change: px(24) });
      if (len >= 32) t.ts = pk.readInt32BE(28) * 1000;
      out.push(t); continue;
    }
    const t = { token, ltp: px(4) };
    if (len >= 44) Object.assign(t, { lq: pk.readInt32BE(8), atp: px(12), vol: pk.readUInt32BE(16), bq: pk.readUInt32BE(20), sq: pk.readUInt32BE(24), open: px(28), high: px(32), low: px(36), close: px(40) });
    if (len >= 184) {
      Object.assign(t, { ltt: pk.readInt32BE(44) * 1000, oi: pk.readUInt32BE(48), oiH: pk.readUInt32BE(52), oiL: pk.readUInt32BE(56), ts: pk.readInt32BE(60) * 1000 });
      const lvl = (o) => [pk.readInt32BE(o + 4) / div, pk.readUInt32BE(o), pk.readInt16BE(o + 8)];
      t.depth = { b: [0, 1, 2, 3, 4].map((i) => lvl(64 + i * 12)), s: [5, 6, 7, 8, 9].map((i) => lvl(64 + i * 12)) };
    }
    out.push(t);
  }
  return out;
}

/** A Kite REST quote (/quote) -> the same record shape as a tick. */
export function quoteToTick(q) {
  const lv = (a) => (a || []).map((x) => [x.price, x.quantity, x.orders]);
  return {
    token: q.instrument_token, ltp: q.last_price, lq: q.last_quantity, atp: q.average_price, vol: q.volume, bq: q.buy_quantity, sq: q.sell_quantity,
    open: q.ohlc?.open, high: q.ohlc?.high, low: q.ohlc?.low, close: q.ohlc?.close, oi: q.oi, oiH: q.oi_day_high, oiL: q.oi_day_low,
    ltt: q.last_trade_time ? Date.parse(q.last_trade_time.replace(" ", "T") + "+05:30") : null, ts: q.timestamp ? Date.parse(q.timestamp.replace(" ", "T") + "+05:30") : null,
    uc: q.upper_circuit_limit, lc: q.lower_circuit_limit, depth: q.depth ? { b: lv(q.depth.buy), s: lv(q.depth.sell) } : null,
  };
}

/** Merge a new tick / quote into the stored record (a lighter packet never erases depth or OI it does not carry). */
export function mergeQuote(prev, t, src, at) {
  const r = { ...(prev || {}) };
  for (const [k, v] of Object.entries(t)) if (v != null) r[k] = v;
  r.src = src; r.at = at;
  return r;
}

// --------------------------------------------------------------------------- tape
const bestBid = (q) => (q?.depth?.b?.[0]?.[1] > 0 ? q.depth.b[0][0] : null);
const bestAsk = (q) => (q?.depth?.s?.[0]?.[1] > 0 ? q.depth.s[0][0] : null);
export const bidAsk = (q) => ({ bid: bestBid(q), ask: bestAsk(q), bidQty: q?.depth?.b?.[0]?.[1] ?? null, askQty: q?.depth?.s?.[0]?.[1] ?? null });

/**
 * The trade(s) between two streamed ticks of one contract, or null. Size = the volume added since the last tick
 * (several prints can fall between two ticks). Side: at or above the previous best ask = buyer-initiated, at or
 * below the previous best bid = seller-initiated, else by the tick rule; an interpretation, labelled as one.
 */
export function tradeBetween(prev, cur) {
  if (!prev || prev.vol == null || cur.vol == null || !(cur.vol > prev.vol)) return null;
  const qty = cur.vol - prev.vol, px = cur.ltp;
  const bid = bestBid(prev), ask = bestAsk(prev);
  let side = 0, how = "tick";
  if (ask != null && px >= ask) { side = 1; how = "quote"; }
  else if (bid != null && px <= bid) { side = -1; how = "quote"; }
  else if (prev.ltp != null) side = px > prev.ltp ? 1 : px < prev.ltp ? -1 : 0;
  return { t: cur.ltt || cur.ts || Date.now(), px, qty, lq: cur.lq ?? null, side, how };
}

/** Block print: size in lots or money above the thresholds (premium for options, notional for futures). */
export function isBlock(contract, trade, th = { lots: 50, premium: 2_500_000, notional: 50_000_000 }) {
  if (!trade) return false;
  const lots = trade.qty / (contract.lot || 1), money = trade.qty * trade.px;
  return lots >= th.lots || (contract.type === "FUT" ? money >= th.notional : money >= th.premium);
}

/**
 * Sweeps: aggressive prints on 3+ strikes of one underlying, expiry and option type, same side, within `windowMs`.
 * prints = [{und, expiry, cp, strike, side, t, qty, px}] sorted by time. Returns one event per sweep.
 */
export function findSweeps(prints, windowMs = 2000, minStrikes = 3) {
  const out = [], open = new Map();
  for (const p of prints) {
    if (!p.cp || !p.side) continue;
    const key = `${p.und}|${p.expiry}|${p.cp}|${p.side}`;
    let g = open.get(key);
    if (!g || p.t - g.t0 > windowMs) { if (g && g.strikes.size >= minStrikes) out.push(close(g)); g = { key, und: p.und, expiry: p.expiry, cp: p.cp, side: p.side, t0: p.t, t1: p.t, strikes: new Set(), qty: 0, premium: 0 }; open.set(key, g); }
    g.strikes.add(p.strike); g.qty += p.qty; g.premium += p.qty * p.px; g.t1 = p.t;
  }
  for (const g of open.values()) if (g.strikes.size >= minStrikes) out.push(close(g));
  return out.sort((a, b) => b.t1 - a.t1);
  function close(g) { return { und: g.und, expiry: g.expiry, cp: g.cp, side: g.side, t0: g.t0, t1: g.t1, strikes: [...g.strikes].sort((a, b) => a - b), qty: g.qty, premium: g.premium }; }
}

// --------------------------------------------------------------------------- live chain in the end-of-day shape
export const istDate = (ms = Date.now()) => new Date(ms + 5.5 * 3600_000).toISOString().slice(0, 10);
export const istMinutes = (ms = Date.now()) => { const d = new Date(ms + 5.5 * 3600_000); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
/** Exact year fraction from now to the contract's expiry time (IST) on that exchange; never below 15 minutes. */
export function liveYearFrac(exch, expiry, nowMs = Date.now()) {
  const hm = KITE_DERIV_EXCHANGES[exch]?.expiryHm || "15:30";
  const end = Date.parse(`${expiry}T${hm}:00+05:30`);
  return Math.max((end - nowMs) / (365 * 86400_000), 15 / (365 * 1440));
}

/**
 * One underlying's live session in the shape engine/deriv/chain.js reads (plus live-only fields per contract:
 * bid, ask, bidQty, askQty, ltt, at, src, token, sym, totBuy, totSell, oiH, oiL, atp).
 * close = last traded price; prevClose = the previous session's close; settle = mid of bid / ask when the
 * contract has not traded today (so the chain prices untraded strikes off the live market), else the last price.
 */
/**
 * Kite quotes F&O open interest and volume in UNITS (shares) on NSE / BSE F&O, while NSE's end-of-day chain and
 * the rest of engine/deriv work in CONTRACTS. When most of an underlying's non-zero
 * values divide by the lot they are units. "Most" = half: a count of contracts divides by a lot of 20 one time in twenty, while
 * after a change of lot size many contracts still hold OI in steps of the OLD lot (SENSEX, 24 Dec 2026: 81% divided by 20, so
 * the former 90% rule left it in shares and showed changes of 9 crore). Small lots keep 90%. Returns the divisor (lot or 1).
 */
export function oiUnitFactor(contracts, valueOf, lot) {
  if (!(lot > 1)) return 1;
  let n = 0, div = 0;
  for (const c of contracts) { const v = valueOf(c); if (v > 0) { n++; if (v % lot === 0) div++; } }
  return n >= 5 && div / n >= (lot >= 10 ? 0.5 : 0.9) ? lot : 1;
}
/** A stored session whose OI and volume were saved in units, in contracts. */
export function inContracts(day) {
  const all = [...(day.futures || []), ...(day.options || [])], f = oiUnitFactor(all, (o) => o.oi, day.lot);
  if (f === 1) return day;
  const d = (o) => ({ ...o, ...Object.fromEntries(["oi", "vol", "chgOi", "oiH", "oiL"].filter((k) => o[k] != null).map((k) => [k, o[k] / f])) });
  return { ...day, futures: (day.futures || []).map(d), options: (day.options || []).map(d) };
}

/**
 * opts.prevPx: token -> the previous session's close, used as prevClose once the session is over (after the
 * close Kite's ohlc.close becomes TODAY's close, so every change would read 0.00%). opts.closed: the session is over.
 */
export function liveDay(u, quotes, prevOi, nowMs = Date.now(), opts = {}) {
  const date = istDate(nowMs);
  const all = [...u.futures, ...u.options];
  const f = oiUnitFactor(all, (c) => quotes.get(c.token)?.oi, u.lot);
  const fp = prevOi ? oiUnitFactor(all, (c) => prevOi.get(c.token), u.lot) : 1;
  const leg = (c) => {
    const q = quotes.get(c.token) || {};
    const { bid, ask, bidQty, askQty } = bidAsk(q);
    const tradedToday = q.vol > 0 && (!q.ltt || istDate(q.ltt) === date);
    const mid = bid > 0 && ask > 0 && ask >= bid ? (bid + ask) / 2 : null;
    const oi = q.oi != null ? q.oi / f : null, po0 = prevOi?.get(c.token), po = po0 != null ? po0 / fp : null;
    const pp = opts.closed ? opts.prevPx?.get(c.token) : null;
    return {
      expiry: c.expiry, strike: c.strike, cp: c.cp, token: c.token, sym: c.sym,
      close: q.ltp ?? null, settle: tradedToday ? q.ltp ?? null : mid ?? q.close ?? null, prevClose: opts.closed ? (pp > 0 ? pp : null) : q.close ?? null,
      open: q.open ?? null, high: q.high ?? null, low: q.low ?? null, vol: tradedToday ? q.vol / f : 0, oi, chgOi: oi != null && po != null ? oi - po : null,
      turnover: tradedToday && q.atp ? q.vol * q.atp : 0, atp: q.atp ?? null,
      bid, ask, bidQty, askQty, totBuy: q.bq ?? null, totSell: q.sq ?? null, oiH: q.oiH != null ? q.oiH / f : null, oiL: q.oiL != null ? q.oiL / f : null,
      ltt: q.ltt ?? null, at: q.at ?? null, src: q.src ?? null, uc: q.uc ?? null, lc: q.lc ?? null,
    };
  };
  const futures = u.futures.map(leg);
  const options = u.options.map(leg);
  const sq = u.spot ? quotes.get(u.spot.token) : null;
  const f0 = futures.find((f) => f.close > 0 || f.settle > 0);
  const spot = sq?.ltp > 0 ? sq.ltp : f0 ? f0.close || f0.settle : null;
  return {
    date, underlying: u.und, exch: u.exch, name: u.name, kind: u.kind, lot: u.lot, live: true, asOf: nowMs,
    units: f > 1 ? "contracts (Kite units / lot)" : "contracts",
    spot, spotSource: sq?.ltp > 0 ? (u.spot.index ? "index" : "cash market") : "nearest future (no cash market on this exchange)",
    spotPrevClose: sq?.close ?? null, spotEstimated: !(sq?.ltp > 0),
    futures, options,
  };
}

/** Headline numbers of a live day (cheap: no full chain): futures price, OI totals, PCRs, ATM IV of the nearest expiry. */
export function liveSummary(day, r = 0.065) {
  const ce = { oi: 0, vol: 0, chg: 0, n: 0 }, pe = { oi: 0, vol: 0, chg: 0, n: 0 };
  for (const o of day.options) { const s = o.cp > 0 ? ce : pe; s.oi += o.oi || 0; s.vol += o.vol || 0; if (o.chgOi != null) { s.chg += o.chgOi; s.n++; } }
  const fut = day.futures.find((f) => f.close > 0 || f.settle > 0) || null;
  const futPx = fut ? (fut.vol > 0 ? fut.close : fut.settle || fut.close) : null;
  const exps = [...new Set(day.options.map((o) => o.expiry))].filter((e) => e >= day.date).sort();
  let atmIv = null, atmStrike = null, nearExp = exps[0] || null;
  if (nearExp && day.spot > 0) {
    const T = liveYearFrac(day.exch, nearExp, day.asOf);
    const legs = day.options.filter((o) => o.expiry === nearExp);
    const ks = [...new Set(legs.map((o) => o.strike))];
    atmStrike = ks.reduce((b, k) => (b == null || Math.abs(k - day.spot) < Math.abs(b - day.spot) ? k : b), null);
    const F = futPx && fut.expiry === nearExp ? futPx : day.spot * Math.exp(r * T);
    const ivs = legs.filter((o) => o.strike === atmStrike).map((o) => { const px = o.vol > 0 ? o.close : o.settle; return px > 0.05 ? impliedVol("BLACK76", { cp: o.cp, S: F, F, K: o.strike, T, r, q: 0 }, px) : null; }).filter((v) => v > 0);
    atmIv = ivs.length ? ivs.reduce((a, b) => a + b, 0) / ivs.length : null;
  }
  return {
    und: day.underlying, exch: day.exch, name: day.name, kind: day.kind, lot: day.lot, spot: day.spot, spotPrevClose: day.spotPrevClose,
    spotChg: day.spot > 0 && day.spotPrevClose > 0 ? day.spot / day.spotPrevClose - 1 : null,
    fut: futPx, futExpiry: fut?.expiry || null, futPrevClose: fut?.prevClose ?? null, futChg: futPx > 0 && fut?.prevClose > 0 ? futPx / fut.prevClose - 1 : null,
    futOi: fut?.oi ?? null, futChgOi: fut?.chgOi ?? null, futVol: fut?.vol ?? null,
    basis: futPx > 0 && day.spot > 0 && !day.spotEstimated ? futPx / day.spot - 1 : null,
    ceOi: ce.oi, peOi: pe.oi, ceVol: ce.vol, peVol: pe.vol, ceChgOi: ce.n ? ce.chg : null, peChgOi: pe.n ? pe.chg : null,
    pcrOi: ce.oi > 0 ? pe.oi / ce.oi : null, pcrVol: ce.vol > 0 ? pe.vol / ce.vol : null,
    nearExpiry: nearExp, atmStrike, atmIv, contracts: day.options.length + day.futures.length, asOf: day.asOf,
  };
}

/** One point of an underlying's intraday series (stored once a minute). */
export const seriesPoint = (s, t) => ({ t, spot: s.spot, fut: s.fut, ceOi: s.ceOi, peOi: s.peOi, pcrOi: s.pcrOi, pcrVol: s.pcrVol, atmIv: s.atmIv, ceVol: s.ceVol, peVol: s.peVol });

/**
 * Unusual activity on the live board: volume against open interest, money traded, and how far the price is from
 * the money. Each row says why it is listed; a ranking of activity, never a signal.
 */
export function unusualLive(day, { minVolOi = 1, minTurnover = 1_000_000 } = {}) {
  const out = [];
  for (const o of day.options) {
    if (!(o.vol > 0)) continue;
    const vo = o.oi > 0 ? o.vol / o.oi : null, money = o.turnover || o.vol * (o.close || 0);
    const why = [];
    if (vo != null && vo >= minVolOi) why.push(`volume ${vo.toFixed(1)}x OI`);
    if (money >= minTurnover) why.push(`premium traded ${(money / 1e7).toFixed(2)} Cr`);
    if (o.chgOi != null && o.oi > 0 && Math.abs(o.chgOi) / Math.max(1, o.oi - o.chgOi) >= 0.5) why.push(`OI ${o.chgOi > 0 ? "up" : "down"} ${Math.round((Math.abs(o.chgOi) / Math.max(1, o.oi - o.chgOi)) * 100)}%`);
    if (!why.length) continue;
    out.push({ und: day.underlying, expiry: o.expiry, strike: o.strike, cp: o.cp, sym: o.sym, token: o.token, px: o.close, vol: o.vol, oi: o.oi, chgOi: o.chgOi, volOi: vo, premium: money, moneyness: day.spot > 0 ? o.strike / day.spot - 1 : null, why });
  }
  return out;
}

/** Bid / ask implied volatility of one live option leg (Black-76 on the forward), for the chain's bid IV / ask IV. */
export function bidAskIv(leg, F, T, r = 0.065) {
  const iv = (px) => (px > 0.05 ? impliedVol("BLACK76", { cp: leg.cp, S: F, F, K: leg.strike, T, r, q: 0 }, px) : null);
  return { bidIv: leg.bid > 0 ? iv(leg.bid) : null, askIv: leg.ask > 0 ? iv(leg.ask) : null };
}
/** Theoretical price at a volatility (for "fair value vs market" on the depth panel). */
export const theo = (leg, F, T, v, r = 0.065) => (v > 0 ? gbs(leg.cp, F, leg.strike, T, r, 0, v).price : null);
