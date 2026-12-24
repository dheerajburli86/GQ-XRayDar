// Scans over single option contracts (tracker 3.1-08, 7.2-03): one row per strike of every underlying's nearest expiries. End-of-day exchange figures;
// IV and delta are model values. A scan says what happened in a contract, not what to do with it. Pure.
export const STRIKE_SCAN_VERSION = 1;
/** ex = one expiry of enrichChain(day).expiries. */
export function strikeRows(chain, maxExpiries = 2) {
  const out = [];
  for (const ex of chain.expiries.slice(0, maxExpiries)) for (const r of ex.rows) for (const k of ["ce", "pe"]) {
    const l = r[k]; if (!l || !(l.oi > 0 || l.vol > 0)) continue;
    const prev = l.oi - (l.chgOi || 0), dist = chain.spot > 0 ? r.strike / chain.spot - 1 : null;
    out.push({ id: `${chain.underlying}|${ex.expiry}|${r.strike}|${k}`, und: chain.underlying, kind: chain.kind, expiry: ex.expiry, dte: ex.dte, strike: r.strike, type: k === "ce" ? "Call" : "Put", spot: chain.spot, px: l.px ?? null, pxChg: l.prevClose > 0 && l.vol > 0 && l.close > 0 ? l.close / l.prevClose - 1 : null,
      oi: l.oi, chgOi: l.chgOi ?? null, oiChgPct: prev > 0 && l.chgOi != null ? l.chgOi / prev : null, vol: l.vol || 0, volOi: prev > 0 ? (l.vol || 0) / prev : null, iv: l.iv ?? null, delta: l.g?.delta ?? null, dist, otm: dist == null ? null : k === "ce" ? dist > 0 : dist < 0, value: l.vol > 0 && l.px > 0 ? l.vol * chain.lot * l.px : 0 });
  }
  // after a split or bonus every contract is renumbered: nothing was open "yesterday", so change figures mean nothing that day
  const held = out.filter((r) => r.oi > 0), fresh = held.filter((r) => r.chgOi != null && r.oi - r.chgOi <= 0).length;
  if (held.length >= 10 && fresh / held.length > 0.9) for (const r of out) { r.adjusted = true; r.chgOi = r.oiChgPct = r.pxChg = r.volOi = null; }
  return out;
}
const live = (r) => r.vol >= 100 && r.px >= 0.5;
export const STRIKE_SCANS = [
  { key: "oiadd", name: "Most open interest added", why: "Contracts where the most new positions were opened today.", test: (r) => r.chgOi > 0, by: (r) => r.chgOi },
  { key: "oicut", name: "Most open interest closed", why: "Contracts where the most positions were closed today.", test: (r) => r.chgOi < 0, by: (r) => -r.chgOi },
  { key: "oijump", name: "Open interest up 50% or more", why: "Positions grew by half or more in one day, from at least 100 contracts.", test: (r) => r.oiChgPct >= 0.5 && r.oi - r.chgOi >= 100, by: (r) => r.oiChgPct },
  { key: "volx", name: "Volume 5x the open positions", why: "Far more traded than was open the day before: fresh interest or quick in-and-out trading.", test: (r) => r.volOi >= 5 && r.vol >= 500, by: (r) => r.volOi },
  { key: "value", name: "Most money traded", why: "Largest premium value that changed hands.", test: (r) => r.value > 0, by: (r) => r.value },
  { key: "pxup", name: "Premium doubled", why: "The option's price at least doubled on the day.", test: (r) => live(r) && r.pxChg >= 1, by: (r) => r.pxChg },
  { key: "pxdown", name: "Premium halved", why: "The option's price fell by half or more on the day.", test: (r) => live(r) && r.pxChg <= -0.5, by: (r) => -r.pxChg },
  { key: "near", name: "At the money, most traded", why: "Strikes within 1% of the price, by contracts traded.", test: (r) => live(r) && Math.abs(r.dist) <= 0.01, by: (r) => r.vol },
  { key: "far", name: "Far strikes with new positions", why: "Strikes 10% or more away from the price where positions grew by 20% or more.", test: (r) => r.otm && Math.abs(r.dist) >= 0.1 && r.oiChgPct >= 0.2 && r.chgOi >= 100, by: (r) => r.chgOi },
  { key: "ivhigh", name: "Highest implied volatility", why: "Options priced for the largest moves (at least 100 traded, within 10% of the price).", test: (r) => live(r) && r.iv > 0 && Math.abs(r.dist) <= 0.1 && r.dte >= 2, by: (r) => r.iv },
  { key: "ivlow", name: "Lowest implied volatility", why: "Options priced for the smallest moves (same limits).", test: (r) => live(r) && r.iv > 0 && Math.abs(r.dist) <= 0.1 && r.dte >= 2, by: (r) => -r.iv },
];
export function runStrikeScan(rows, key, { type = "", kind = "", und = "" } = {}) {
  const s = STRIKE_SCANS.find((x) => x.key === key); if (!s) return [];
  return rows.filter((r) => (!type || r.type === type) && (!kind || r.kind === kind) && (!und || r.und === und) && s.test(r)).sort((a, b) => s.by(b) - s.by(a));
}
