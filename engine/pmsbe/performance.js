// Performance (blueprint section 9.1): TWRR from approved NAV snapshots and dated external flows, XIRR separately.
// Floats are used for returns (they are ratios, not money); the NAV and flow inputs are decimal strings.
import { D } from "./dec.js";
import { POLICY } from "./defaults.js";
import { daysBetween } from "./calendar.js";

export const PERF_VERSION = "1.0.0";
export class PerfError extends Error { constructor(code, message) { super(message); this.code = code; } }

/**
 * Daily sub-period returns from NAV snapshots [{date, nav}] and external flows [{date, amount}] (+ in, - out).
 * Flow timing: END_OF_DAY  r = (NAV_end - flow) / NAV_begin - 1       (blueprint default)
 *              START_OF_DAY r = NAV_end / (NAV_begin + flow) - 1
 * A day with no opening NAV (first day, or a zero NAV) has no return and is listed in `undefinedDays` - it is never silently 0.
 */
export function dailyReturns(navs, flows = [], { flowTiming = POLICY.performance.flowTiming, timing = flowTiming } = {}) {
  const fl = {};
  for (const f of flows) fl[f.date] = (fl[f.date] || D(0)).add(f.amount);
  const s = [...navs].sort((a, b) => (a.date < b.date ? -1 : 1)), out = [], undefinedDays = [];
  for (let i = 1; i < s.length; i++) {
    const begin = D(s[i - 1].nav), end = D(s[i].nav), flow = fl[s[i].date] || D(0);
    const denom = timing === "START_OF_DAY" ? begin.add(flow) : begin;
    if (denom.sign() <= 0) { undefinedDays.push({ date: s[i].date, reason: "NO_OPENING_NAV" }); continue; }
    const num = timing === "START_OF_DAY" ? end : end.sub(flow);
    out.push({ date: s[i].date, r: num.div(denom).sub(1).toNumber(), flow: flow.toString(2) });
  }
  return { returns: out, undefinedDays };
}

export const link = (rs) => rs.reduce((a, r) => a * (1 + r), 1) - 1;

/** Geometrically linked TWRR for the whole series and the standard windows. Annualised only beyond one year of calendar days. */
export function twrrSummary(returns, asOf, { annualisationDays = POLICY.performance.annualisationDays } = {}) {
  if (!returns.length) return null;
  const first = returns[0].date, last = asOf || returns[returns.length - 1].date;
  const since = (d) => returns.filter((x) => x.date > d && x.date <= last).map((x) => x.r);
  const y = last.slice(0, 4), m = last.slice(0, 7), q = `${y}-${["01", "01", "01", "04", "04", "04", "07", "07", "07", "10", "10", "10"][Number(last.slice(5, 7)) - 1]}`;
  const startOf = (prefixDate) => { const prior = returns.filter((x) => x.date < prefixDate); return prior.length ? prior[prior.length - 1].date : "0000-00-00"; };
  const mtd = link(since(startOf(`${m}-01`))), qtd = link(since(startOf(`${q}-01`))), ytd = link(since(startOf(`${y}-01-01`)));
  const incep = link(returns.filter((x) => x.date <= last).map((x) => x.r)), days = Math.max(1, daysBetween(first, last));
  return { mtd, qtd, ytd, since_inception: incep, annualised: days >= 365 ? (1 + incep) ** (annualisationDays / days) - 1 : null, days, first_return_date: first, version: PERF_VERSION };
}

/**
 * TWRR with a large mid-period flow: link the sub-periods split AT the flow. valuations = [{date, before_flow, after_flow}] where
 * `before_flow` is the portfolio value immediately before that date's flow and `after_flow` immediately after.
 * r = product over i of (V_before_i / V_after_(i-1)) - 1.
 */
export function twrrSubPeriods(valuations) {
  if (valuations.length < 2) throw new PerfError("TOO_FEW", "need at least an opening and a closing valuation");
  let g = 1;
  for (let i = 1; i < valuations.length; i++) {
    const prev = D(valuations[i - 1].after_flow), cur = D(valuations[i].before_flow);
    if (prev.sign() <= 0) throw new PerfError("NO_OPENING_VALUE", `sub-period ending ${valuations[i].date} has no opening value`);
    g *= cur.div(prev).toNumber();
  }
  return g - 1;
}

/**
 * XIRR on dated investor cash flows plus the terminal value (investor sign: money in is negative, money out and terminal value positive).
 * Newton from a few starts, then bisection over a wide bracket. Returns { ok:false, reason } for no sign change, no solution or no convergence.
 */
export function xirr(flows, terminal, { dayCount = POLICY.performance.xirrDayCount } = {}) {
  const cf = flows.map((f) => ({ date: f.date, amount: D(f.amount).toNumber() }));
  if (terminal) cf.push({ date: terminal.date, amount: D(terminal.value).toNumber() });
  cf.sort((a, b) => (a.date < b.date ? -1 : 1));
  if (cf.length < 2) return { ok: false, reason: "NEED_TWO_FLOWS" };
  if (!cf.some((x) => x.amount > 0) || !cf.some((x) => x.amount < 0)) return { ok: false, reason: "NO_SIGN_CHANGE" };
  const t0 = cf[0].date, yrs = cf.map((x) => daysBetween(t0, x.date) / dayCount);
  if (yrs[yrs.length - 1] <= 0) return { ok: false, reason: "SAME_DAY" };
  const f = (r) => cf.reduce((a, x, i) => a + x.amount / (1 + r) ** yrs[i], 0);
  const df = (r) => cf.reduce((a, x, i) => a - (yrs[i] * x.amount) / (1 + r) ** (yrs[i] + 1), 0);
  for (const g of [0.1, 0, -0.5, 1, 5]) {
    let r = g;
    for (let k = 0; k < 100; k++) {
      const v = f(r), d = df(r);
      if (!Number.isFinite(v) || !Number.isFinite(d) || d === 0) break;
      const nr = r - v / d;
      if (nr <= -0.999999) break;
      if (Math.abs(nr - r) < 1e-12) return { ok: true, rate: nr, method: "NEWTON" };
      r = nr;
    }
  }
  let lo = -0.999999, hi = 1000, flo = f(lo), fhi = f(hi);
  if (!Number.isFinite(flo) || !Number.isFinite(fhi) || flo * fhi > 0) return { ok: false, reason: "NO_SOLUTION" };
  for (let k = 0; k < 400; k++) { const mid = (lo + hi) / 2, fm = f(mid); if (flo * fm <= 0) { hi = mid; } else { lo = mid; flo = fm; } if (hi - lo < 1e-14) break; }
  return { ok: true, rate: (lo + hi) / 2, method: "BISECTION" };
}

/** Gross vs net of fees: net return per period = (1 + gross) / (1 + fee drag) - 1 with the fee drag from the fee ledger over average NAV. */
export function grossNet(grossReturn, fees, avgNav) {
  const drag = D(avgNav).isZero() ? 0 : D(fees).div(avgNav).toNumber();
  return { gross: grossReturn, fee_drag: drag, net: (1 + grossReturn) * (1 - drag) - 1 };
}

/** Benchmark comparison from aligned daily series: relative return, annualised tracking error and information ratio. */
export function benchmarkCompare(returns, bench, { perYear = 252 } = {}) {
  const b = new Map(bench.map((x) => [x.date, x.r])), a = returns.filter((x) => b.has(x.date)), diff = a.map((x) => x.r - b.get(x.date));
  if (diff.length < 2) return null;
  const mean = diff.reduce((s, x) => s + x, 0) / diff.length, sd = Math.sqrt(diff.reduce((s, x) => s + (x - mean) ** 2, 0) / (diff.length - 1));
  const rp = link(a.map((x) => x.r)), rb = link(a.map((x) => b.get(x.date)));
  return { portfolio: rp, benchmark: rb, relative: rp - rb, tracking_error: sd * Math.sqrt(perYear), information_ratio: sd > 0 ? (mean * perYear) / (sd * Math.sqrt(perYear)) : null, observations: diff.length, missing: returns.length - a.length };
}
