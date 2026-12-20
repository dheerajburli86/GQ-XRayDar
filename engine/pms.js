// Institutional PMS analytics (from the PMS requirements document, 2026-12-09). Pure functions over what the portfolio
// engine already produces: a chain-linked time-weighted index (`twr`), daily returns and an optional benchmark.
// Everything is a fraction (0.05 = 5%). Nothing here is a forecast; limits are the viewer's own settings.
import { riskStats } from "./portfolio.js";

export const PMS_VERSION = "1.0.0";
const DAY = 86400_000;
const t = (iso) => Date.parse(`${iso}T00:00:00Z`);
function lastLE(a, d) { let lo = 0, hi = a.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (a[m] <= d) { r = m; lo = m + 1; } else hi = m - 1; } return r; }
const shiftMonths = (iso, m) => { const d = new Date(`${iso}T00:00:00Z`); const day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - m); const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); d.setUTCDate(Math.min(day, last)); return d.toISOString().slice(0, 10); };
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const sd = (a) => { if (a.length < 2) return null; const m = mean(a); return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1)); };

/** Return of an index over [from, end]: base = last point on or before `from`. Null when there is no such point. */
function span(dates, idx, from) {
  const j = lastLE(dates, from), n = dates.length - 1;
  if (j < 0 || !(idx[j] > 0) || !(idx[n] > 0)) return null;
  return idx[n] / idx[j] - 1;
}
function cagr(r, from, to) { const y = (t(to) - t(from)) / (365.25 * DAY); return r == null || y < 0.99 ? null : (1 + r) ** (1 / y) - 1; }

/** Standard period table: 1M 3M 6M YTD 1Y 3Y(CAGR) 5Y(CAGR) and since inception. `bench` is an index on the same dates (or null). */
export function periodTable(dates, twr, bench = null) {
  if (!dates.length) return [];
  const end = dates[dates.length - 1], start = dates[0];
  const rows = [];
  const add = (label, from, ann = false) => {
    if (from < start && label !== "Since inception") return rows.push({ label, port: null, bench: null, excess: null });
    const f = label === "Since inception" ? null : from;
    let p, b = null;
    if (f == null) { p = twr[twr.length - 1] - 1; b = bench && bench[bench.length - 1] != null ? bench[bench.length - 1] / (bench.find((v) => v != null) || 1) - 1 : null; }
    else { p = span(dates, twr, f); b = bench ? span(dates, bench.map((v) => v ?? NaN), f) : null; }
    const from0 = f ?? start;
    if (ann) { p = cagr(p, from0, end); b = cagr(b, from0, end); }
    else if (label === "Since inception") { rows.push({ label, port: p, bench: b, excess: p != null && b != null ? p - b : null, cagr: cagr(p, from0, end), benchCagr: cagr(b, from0, end) }); return; }
    rows.push({ label, port: p, bench: b, excess: p != null && b != null ? p - b : null });
  };
  add("1 month", shiftMonths(end, 1)); add("3 months", shiftMonths(end, 3)); add("6 months", shiftMonths(end, 6));
  add("Year to date", `${+end.slice(0, 4) - 1}-12-31`);
  add("1 year", shiftMonths(end, 12)); add("3 years (a year)", shiftMonths(end, 36), true); add("5 years (a year)", shiftMonths(end, 60), true);
  add("Since inception", start);
  return rows;
}

/** Calendar-year table with consistency statistics. The first year starts at the first point (index 1 before it). */
export function calendarYears(dates, twr, bench = null) {
  if (!dates.length) return { rows: [], stats: null };
  const years = [...new Set(dates.map((d) => d.slice(0, 4)))];
  const rows = [];
  let prevP = 1;
  const b0 = bench ? bench.find((v) => v != null) : null;
  let prevB = b0 ?? null;
  for (const y of years) {
    const j = lastLE(dates, `${y}-12-31`);
    const p = twr[j] / prevP - 1;
    const bv = bench ? bench[j] : null;
    const b = bv != null && prevB ? bv / prevB - 1 : null;
    rows.push({ year: +y, port: p, bench: b, excess: b != null ? p - b : null, partial: y === dates[dates.length - 1].slice(0, 4) || y === dates[0].slice(0, 4) });
    prevP = twr[j]; if (bv != null) prevB = bv;
  }
  const ex = rows.filter((r) => r.excess != null);
  const stats = {
    years: rows.length, outperform: ex.filter((r) => r.excess > 0).length, underperform: ex.filter((r) => r.excess <= 0).length,
    avgExcess: ex.length ? mean(ex.map((r) => r.excess)) : null, hitRate: ex.length ? ex.filter((r) => r.excess > 0).length / ex.length : null,
    best: rows.reduce((a, r) => (!a || r.port > a.port ? r : a), null), worst: rows.reduce((a, r) => (!a || r.port < a.port ? r : a), null),
  };
  return { rows: rows.reverse(), stats };
}

/** Month-by-month statistics: best / worst month, share of positive months, average month. */
export function monthStats(dates, twr) {
  const ends = new Map();
  dates.forEach((d, i) => ends.set(d.slice(0, 7), twr[i]));
  let prev = 1; const m = [];
  for (const [k, v] of ends) { m.push({ month: k, r: v / prev - 1 }); prev = v; }
  if (!m.length) return null;
  const best = m.reduce((a, x) => (x.r > a.r ? x : a)), worst = m.reduce((a, x) => (x.r < a.r ? x : a));
  return { count: m.length, best, worst, positive: m.filter((x) => x.r > 0).length / m.length, average: mean(m.map((x) => x.r)), months: m };
}

/** Drawdown episodes: each fall from a peak with its depth, length and the time to get back (null while not recovered). */
export function drawdownEpisodes(dates, idx) {
  const eps = [];
  let peak = idx[0], peakAt = 0, cur = null;
  for (let i = 0; i < idx.length; i++) {
    if (idx[i] >= peak) {
      if (cur) { cur.recoveredOn = dates[i]; cur.recoveryDays = Math.round((t(dates[i]) - t(dates[cur.troughAt])) / DAY); cur.days = Math.round((t(dates[i]) - t(dates[cur.peakAt])) / DAY); eps.push(cur); cur = null; }
      peak = idx[i]; peakAt = i;
    } else {
      const dd = idx[i] / peak - 1;
      if (!cur) cur = { peakAt, peakDate: dates[peakAt], troughAt: i, troughDate: dates[i], depth: dd, recoveredOn: null, recoveryDays: null, days: null };
      if (dd < cur.depth) { cur.depth = dd; cur.troughAt = i; cur.troughDate = dates[i]; }
    }
  }
  if (cur) { cur.days = Math.round((t(dates[dates.length - 1]) - t(dates[cur.peakAt])) / DAY); eps.push(cur); }
  return eps.filter((e) => e.depth < -0.0005).sort((a, b) => a.depth - b.depth);
}

/** Drawdown and downside measures from daily returns (Ulcer, Pain, Gain-to-Pain, Calmar, downside deviation vs MAR). */
export function downsideSuite(ret, { mar = 0, perYear = 252 } = {}) {
  const r = (ret || []).filter(Number.isFinite);
  if (r.length < 20) return null;
  let v = 1, peak = 1;
  const dd = r.map((x) => { v *= 1 + x; peak = Math.max(peak, v); return v / peak - 1; });
  const mdd = Math.min(...dd);
  const ann = v ** (perYear / r.length) - 1;
  const ulcer = Math.sqrt(mean(dd.map((x) => (x * 100) ** 2))) / 100;
  const pain = -mean(dd);
  const losses = r.filter((x) => x < 0).reduce((a, x) => a + -x, 0), gains = r.filter((x) => x > 0).reduce((a, x) => a + x, 0);
  const dmar = mar / perYear;
  const downDev = Math.sqrt(mean(r.map((x) => Math.min(0, x - dmar) ** 2))) * Math.sqrt(perYear);
  return { maxDrawdown: mdd, currentDrawdown: dd[dd.length - 1], avgDrawdown: mean(dd.filter((x) => x < 0)) ?? 0, ulcer, pain, gainToPain: losses > 0 ? (gains - losses) / losses : null, calmar: mdd < 0 ? ann / -mdd : null, downsideDeviation: downDev, annReturn: ann };
}

/** Full risk suite: riskStats plus alpha, Jensen's alpha, Treynor, R-squared and the downside measures. */
export function riskSuite(ret, bench = null, { rf = 0, perYear = 252 } = {}) {
  const base = riskStats(ret, { bench, rf, perYear });
  if (!base) return null;
  const out = { ...base, ...downsideSuite(ret, { mar: rf, perYear }), stdev: sd((ret || []).filter(Number.isFinite)) };
  out.maxDrawdown = base.maxDrawdown;
  if (base.beta != null) {
    const bAnn = base.benchAnnReturn;
    out.alpha = base.annReturn - bAnn; // simple annual active return
    out.jensen = base.annReturn - (rf + base.beta * (bAnn - rf));
    out.treynor = base.beta !== 0 ? (base.annReturn - rf) / base.beta : null;
    out.rSquared = base.correlation != null ? base.correlation ** 2 : null;
  }
  return out;
}

/** Rolling volatility, and (with a benchmark) beta and tracking error, over a trailing window of daily returns. */
export function rollingRisk(dates, ret, bench = null, { window = 63, perYear = 252 } = {}) {
  const out = [];
  for (let i = window; i < ret.length; i++) {
    const a = ret.slice(i - window + 1, i + 1);
    if (a.some((x) => !Number.isFinite(x))) continue;
    const row = { date: dates[i], vol: sd(a) * Math.sqrt(perYear) };
    if (bench) {
      const b = bench.slice(i - window + 1, i + 1);
      if (b.every(Number.isFinite)) {
        const ma = mean(a), mb = mean(b); let c = 0, vb = 0;
        for (let k = 0; k < a.length; k++) { c += (a[k] - ma) * (b[k] - mb); vb += (b[k] - mb) ** 2; }
        row.beta = vb > 0 ? c / vb : null;
        row.te = sd(a.map((x, k) => x - b[k])) * Math.sqrt(perYear);
      }
    }
    out.push(row);
  }
  return out;
}

/** Histogram of daily returns: `bins` equal-width buckets between the 0.5% and 99.5% quantiles, tails folded into the end buckets. */
export function returnHistogram(ret, bins = 25) {
  const r = (ret || []).filter(Number.isFinite).sort((a, b) => a - b);
  if (r.length < 20) return null;
  const lo = r[Math.floor(0.005 * (r.length - 1))], hi = r[Math.ceil(0.995 * (r.length - 1))];
  const w = (hi - lo) / bins || 1e-9;
  const b = Array.from({ length: bins }, (_, i) => ({ from: lo + i * w, to: lo + (i + 1) * w, n: 0 }));
  for (const x of r) b[Math.max(0, Math.min(bins - 1, Math.floor((x - lo) / w)))].n++;
  return { bins: b, mean: mean(r), sd: sd(r), skew: (() => { const m = mean(r), s = sd(r); return s > 0 ? mean(r.map((x) => ((x - m) / s) ** 3)) : null; })(), kurt: (() => { const m = mean(r), s = sd(r); return s > 0 ? mean(r.map((x) => ((x - m) / s) ** 4)) - 3 : null; })() };
}

const Z = { 0.95: 1.6448536, 0.99: 2.3263479 };
/** Value at Risk and Expected Shortfall: historical and parametric (normal), 1 day and scaled by sqrt(time). Positive numbers = loss. */
export function varTable(ret, value = null, { horizons = [1, 10] } = {}) {
  const r = (ret || []).filter(Number.isFinite);
  if (r.length < 30) return null;
  const s = [...r].sort((a, b) => a - b), m = mean(r), v = sd(r);
  const q = (p) => -s[Math.max(0, Math.min(s.length - 1, Math.floor(p * (s.length - 1))))];
  const es = (p) => { const k = Math.max(1, Math.floor(p * s.length)); return -mean(s.slice(0, k)); };
  const rows = [];
  for (const conf of [0.95, 0.99]) for (const h of horizons) {
    const f = Math.sqrt(h);
    const hist = q(1 - conf) * f, par = -(m * h - Z[conf] * v * f), e = es(1 - conf) * f;
    rows.push({ conf, horizon: h, hist, parametric: par, es: e, histAmt: value != null ? hist * value : null, parAmt: value != null ? par * value : null, esAmt: value != null ? e * value : null });
  }
  return { rows, observations: r.length };
}

/** Simple scenarios: a market fall times the portfolio's beta, plus the portfolio's own worst days / months replayed on today's value. */
export function stressTable(ret, beta, value = null, { shocks = [-0.05, -0.1, -0.2, -0.3] } = {}) {
  const out = { market: [], replay: [] };
  if (beta != null) for (const s of shocks) out.market.push({ shock: s, impact: s * beta, amount: value != null ? s * beta * value : null });
  const r = (ret || []).filter(Number.isFinite);
  const worst = [...r].sort((a, b) => a - b).slice(0, 3);
  worst.forEach((x, i) => out.replay.push({ label: `Worst day ${i + 1}`, impact: x, amount: value != null ? x * value : null }));
  return out;
}

/** Liquidity: days to sell each open position at `participation` of its median daily traded value (USD). `usd(mvBase)` converts a value to USD. */
export function liquidityProfile(rows, { turnoverOf, usdOf, participation = 0.2 } = {}) {
  const items = [];
  for (const r of rows) {
    if (!r.open || r.mvBase == null) continue;
    const tv = turnoverOf(r), mv = usdOf(r.mvBase);
    const days = tv > 0 && mv != null ? mv / (participation * tv) : null;
    items.push({ ref: r.ref, label: r.label, weight: r.weight, mvUsd: mv, turnoverUsd: tv || null, days });
  }
  const known = items.filter((i) => i.days != null), total = items.reduce((a, i) => a + (i.weight || 0), 0) || 1;
  const within = (n) => known.filter((i) => i.days <= n).reduce((a, i) => a + (i.weight || 0), 0) / total;
  return { items: items.sort((a, b) => (b.days ?? -1) - (a.days ?? -1)), within1: within(1), within5: within(5), within20: within(20), unknown: items.filter((i) => i.days == null).reduce((a, i) => a + (i.weight || 0), 0) / total, weightedDays: known.length ? known.reduce((a, i) => a + i.days * (i.weight || 0), 0) / (known.reduce((a, i) => a + (i.weight || 0), 0) || 1) : null };
}

export const DEFAULT_LIMITS = { maxPosition: 0.1, maxTop5: 0.45, maxSector: 0.3, minHoldings: 15, maxCash: 0.1, maxDrawdown: 0.2, maxVol: 0.25, maxTrackingError: 0.08, maxIlliquidDays: 10 };
/** Checks the book against limits. Each result: {key, label, value, limit, state: "ok" | "warn" (within 90%..100% of the limit) | "breach" | "na"}. */
export function checkPmsLimits({ weights = [], sectorWeights = [], cashWeight = null, holdings = 0, drawdown = null, vol = null, te = null, illiquidDays = null }, lim = DEFAULT_LIMITS) {
  const rows = [];
  const upper = (key, label, value, limit) => { if (limit == null || value == null) return rows.push({ key, label, value, limit, state: "na", kind: "max" }); rows.push({ key, label, value, limit, kind: "max", state: value > limit ? "breach" : value > 0.9 * limit ? "warn" : "ok" }); };
  const sorted = [...weights].sort((a, b) => b - a);
  upper("maxPosition", "Largest single holding", sorted[0] ?? null, lim.maxPosition);
  upper("maxTop5", "Top 5 holdings together", sorted.length ? sorted.slice(0, 5).reduce((a, b) => a + b, 0) : null, lim.maxTop5);
  upper("maxSector", "Largest sector", sectorWeights.length ? Math.max(...sectorWeights) : null, lim.maxSector);
  upper("maxCash", "Cash", cashWeight, lim.maxCash);
  upper("maxDrawdown", "Current drawdown (size)", drawdown != null ? -drawdown : null, lim.maxDrawdown);
  upper("maxVol", "Volatility (a year)", vol, lim.maxVol);
  upper("maxTrackingError", "Tracking error", te, lim.maxTrackingError);
  upper("maxIlliquidDays", "Days to sell the position that takes longest", illiquidDays, lim.maxIlliquidDays);
  if (lim.minHoldings != null) rows.push({ key: "minHoldings", label: "Number of holdings (minimum)", value: holdings, limit: lim.minHoldings, kind: "min", state: holdings < lim.minHoldings ? "breach" : holdings < lim.minHoldings * 1.1 ? "warn" : "ok" });
  return rows;
}

/** Contribution of each holding (and group) to the portfolio's profit: total P&L of the line over the portfolio's total P&L. A P&L share, not a Brinson effect. */
export function pnlContribution(rows, groupOf = () => null) {
  const total = rows.reduce((a, r) => a + (r.totalBase || 0), 0);
  const lines = rows.map((r) => ({ ref: r.ref, label: r.label, group: groupOf(r) || "—", pnl: r.totalBase || 0, share: total !== 0 ? (r.totalBase || 0) / Math.abs(total) : null, weight: r.weight })).sort((a, b) => b.pnl - a.pnl);
  const g = new Map();
  for (const l of lines) g.set(l.group, (g.get(l.group) || 0) + l.pnl);
  const groups = [...g].map(([key, pnl]) => ({ key, pnl, share: total !== 0 ? pnl / Math.abs(total) : null })).sort((a, b) => b.pnl - a.pnl);
  return { total, lines, groups };
}

/** Brinson-Fachler attribution for one period given group weights and returns of the portfolio (p) and the benchmark (b). */
export function brinson(groups) {
  const Rb = groups.reduce((a, g) => a + g.wb * g.rb, 0), Rp = groups.reduce((a, g) => a + g.wp * g.rp, 0);
  const rows = groups.map((g) => { const allocation = (g.wp - g.wb) * (g.rb - Rb), selection = g.wb * (g.rp - g.rb), interaction = (g.wp - g.wb) * (g.rp - g.rb); return { key: g.key, allocation, selection, interaction, total: allocation + selection + interaction }; });
  return { rows, portfolio: Rp, benchmark: Rb, active: Rp - Rb, allocation: rows.reduce((a, r) => a + r.allocation, 0), selection: rows.reduce((a, r) => a + r.selection, 0), interaction: rows.reduce((a, r) => a + r.interaction, 0) };
}

/**
 * Brinson-Fachler by sector against a HOUSE benchmark: the cap-weighted stocks of the chosen universe (not an official index,
 * whose sector weights are not held). One period, buy-and-hold: the holdings' weights today and the period return each earned
 * (price returns, no dividends). holdings: [{sector, weight, ret}]; universe: [{sector, cap, ret}] (cap > 0). Returns are fractions.
 * A sector the portfolio does not hold takes the benchmark's own return (no selection); a held sector the universe lacks has
 * benchmark weight 0 and the portfolio's own return. `note` lists both cases so the page can say so.
 */
export function brinsonVsUniverse(holdings, universe) {
  const H = (holdings || []).filter((h) => Number.isFinite(h.weight) && h.weight > 0 && Number.isFinite(h.ret));
  const U = (universe || []).filter((u) => Number.isFinite(u.cap) && u.cap > 0 && Number.isFinite(u.ret));
  const wpTot = H.reduce((a, h) => a + h.weight, 0), cbTot = U.reduce((a, u) => a + u.cap, 0);
  if (!(wpTot > 0) || !(cbTot > 0)) return null;
  const g = new Map();
  const grp = (k) => { if (!g.has(k)) g.set(k, { key: k, wp: 0, rpN: 0, wb: 0, rbN: 0 }); return g.get(k); };
  for (const h of H) { const x = grp(h.sector || "Unclassified"); x.wp += h.weight / wpTot; x.rpN += (h.weight / wpTot) * h.ret; }
  for (const u of U) { const x = grp(u.sector || "Unclassified"); x.wb += u.cap / cbTot; x.rbN += (u.cap / cbTot) * u.ret; }
  const groups = [], notHeld = [], notInUniverse = [];
  for (const x of g.values()) {
    const rp = x.wp > 0 ? x.rpN / x.wp : null, rb = x.wb > 0 ? x.rbN / x.wb : null;
    if (rp == null) notHeld.push(x.key);
    if (rb == null) notInUniverse.push(x.key);
    groups.push({ key: x.key, wp: x.wp, wb: x.wb, rp: rp ?? rb, rb: rb ?? rp });
  }
  const out = brinson(groups);
  out.rows = out.rows.map((r) => { const q = groups.find((x) => x.key === r.key); return { ...r, wp: q.wp, wb: q.wb, rp: q.rp, rb: q.rb }; }).sort((a, b) => Math.abs(b.allocation + b.selection + b.interaction) - Math.abs(a.allocation + a.selection + a.interaction));
  return { ...out, notHeld, notInUniverse, holdings: H.length, universe: U.length };
}

/** One-line comparison of several portfolios from their summaries. */
export function compareSummary(s) {
  return { name: s.name, value: s.value, ytd: s.ytd, oneYear: s.oneYear, sinceInception: s.sinceInception, vol: s.vol, sharpe: s.sharpe, maxDrawdown: s.maxDrawdown, beta: s.beta, trackingError: s.trackingError, holdings: s.holdings };
}
