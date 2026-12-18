// FX engine (blueprint section 6): rate normalisation and selection by source hierarchy, quality checks, conversion, return split.
import { D, ZERO, money, currencyDp } from "./dec.js";
import { POLICY } from "./defaults.js";
import { daysBetween } from "./calendar.js";

// observation: { id, base_ccy, quote_ccy, rate (quote per 1 base, as the source quotes it), rate_type, source, observed_at (ISO date), valid_to?, raw }
// stored normalised: { from, to, rate } meaning `rate` units of `to` per ONE unit of `from`.

export class FxError extends Error { constructor(code, message) { super(message); this.code = code; } }

/** Normalise a quote to "units of `to` per one unit of `from`". `quoted` = "FROM_TO" (default: rate is to-per-from) or "TO_FROM" (rate is from-per-to). */
export function normalizePair(from, to, rate, quoted = "FROM_TO") {
  const r = D(rate);
  if (r.sign() <= 0) throw new FxError("BAD_RATE", "an FX rate must be positive");
  return quoted === "TO_FROM" ? { from, to, rate: D(1).div(r).toString() } : { from, to, rate: r.toString() };
}

/**
 * Pick the rate for from -> to on `date`. Direct pair first, then the inverse, then a cross through `via` (default USD).
 * Honours the source hierarchy and rate type, and reports staleness. Never overwrites an observation.
 */
export function selectRate(observations, { from, to, date, hierarchy = POLICY.fx.hierarchy, rateTypes = null, maxAgeDays = POLICY.fx.maxAgeDays, via = "USD" }) {
  if (from === to) return { rate: "1", source: "SAME", stale: false, observation_id: null, age_days: 0, method: "IDENTITY" };
  const pick = (a, b) => {
    const direct = observations.filter((o) => o.from === a && o.to === b && o.observed_at <= date && (!rateTypes || rateTypes.includes(o.rate_type)));
    const inverse = observations.filter((o) => o.from === b && o.to === a && o.observed_at <= date && (!rateTypes || rateTypes.includes(o.rate_type)));
    const cands = [...direct.map((o) => ({ o, inv: false })), ...inverse.map((o) => ({ o, inv: true }))];
    if (!cands.length) return null;
    const rank = (c) => { const i = hierarchy.indexOf(c.o.source); return i < 0 ? 999 : i; };
    cands.sort((x, y) => (x.o.observed_at === y.o.observed_at ? rank(x) - rank(y) : x.o.observed_at < y.o.observed_at ? 1 : -1));
    const best = cands[0], rate = best.inv ? D(1).div(best.o.rate) : D(best.o.rate);
    return { rate, source: best.o.source, observation_id: best.o.id, observed_at: best.o.observed_at, method: best.inv ? "INVERSE" : "DIRECT" };
  };
  let p = pick(from, to);
  if (!p && via && from !== via && to !== via) {
    const a = pick(from, via), b = pick(via, to);
    if (a && b) p = { rate: a.rate.mul(b.rate), source: `${a.source}+${b.source}`, observation_id: `${a.observation_id}+${b.observation_id}`, observed_at: a.observed_at < b.observed_at ? a.observed_at : b.observed_at, method: `CROSS:${via}` };
  }
  if (!p) throw new FxError("FX_MISSING", `no FX rate for ${from}/${to} on or before ${date}`);
  const age = daysBetween(p.observed_at, date);
  return { rate: p.rate.toString(), source: p.source, stale: age > maxAgeDays, observation_id: p.observation_id, observed_at: p.observed_at, age_days: age, method: p.method };
}

/** Quality checks over a batch of observations: outliers vs the previous observation, non-positive rates, cross-rate inconsistency. */
export function checkRates(observations, { outlierMovePct = POLICY.fx.outlierMovePct, crossToleranceBps = POLICY.fx.crossToleranceBps } = {}) {
  const issues = [];
  const by = new Map();
  for (const o of [...observations].sort((a, b) => (a.observed_at < b.observed_at ? -1 : 1))) {
    if (D(o.rate).sign() <= 0) { issues.push({ kind: "NON_POSITIVE", id: o.id, pair: `${o.from}/${o.to}` }); continue; }
    const k = `${o.from}/${o.to}`, prev = by.get(k);
    if (prev) { const mv = D(o.rate).sub(prev.rate).div(prev.rate).abs().mul(100); if (mv.gt(outlierMovePct)) issues.push({ kind: "OUTLIER", id: o.id, pair: k, move_pct: mv.toString(2) }); }
    by.set(k, o);
  }
  // triangle: A/B * B/C should equal A/C on the same date
  const byDate = new Map();
  for (const o of observations) { const m = byDate.get(o.observed_at) || new Map(); m.set(`${o.from}/${o.to}`, D(o.rate)); byDate.set(o.observed_at, m); }
  for (const [date, m] of byDate) for (const [k1, r1] of m) for (const [k2, r2] of m) {
    const [a, b] = k1.split("/"), [b2, c] = k2.split("/");
    if (b !== b2 || a === c) continue;
    const direct = m.get(`${a}/${c}`); if (!direct) continue;
    const dev = r1.mul(r2).sub(direct).div(direct).abs().mul(10000);
    if (dev.gt(crossToleranceBps)) issues.push({ kind: "CROSS_INCONSISTENT", date, pair: `${a}/${b}/${c}`, deviation_bps: dev.toString(1) });
  }
  return issues;
}

/** Convert an amount with a rate; rounds at the target currency's posting boundary. */
export function convert(amount, rate, toCurrency) { return money(D(amount).mul(rate), toCurrency); }

/** Base-currency return = (1 + local) x (1 + fx) - 1, split into local, FX and the cross term so attribution never double counts. */
export function fxReturnSplit(local, fx) {
  const l = D(local), f = D(fx), total = D(1).add(l).mul(D(1).add(f)).sub(1);
  return { local: l.toString(), fx: f.toString(), cross: l.mul(f).toString(), total: total.toString(), check: l.add(f).add(l.mul(f)).sub(total).abs().lt("0.000000000000001") };
}

/** Conversion posting spec: example sell USD 10,000 at 86.00 -> INR 860,000. Both legs share one conversion id; not an external flow. */
export function fxConversion({ sell_currency, sell_amount, rate, buy_currency, conversion_id }) {
  const buy = money(D(sell_amount).mul(rate), buy_currency);
  return { conversion_id, sell_currency, sell_amount: D(sell_amount).toString(currencyDp(sell_currency)), buy_currency, buy_amount: buy.toString(currencyDp(buy_currency)), rate: D(rate).toString(), external_flow: false };
}
export const IDENT = ZERO;
