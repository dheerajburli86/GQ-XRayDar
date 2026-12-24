// India mutual funds (AMFI). Pure helpers: category names, ranks inside a category, fund-house and category totals, growth and SIP results.
// Returns are in percent as stored; over one year they are yearly (CAGR). NAVs are after costs. Payout options are never ranked: their NAV drops at every payout.

export const MF_VERSION = "1.0";
export const MF_PERIODS = [["r1d", "1D"], ["r1w", "1W"], ["r1m", "1M"], ["r3m", "3M"], ["r6m", "6M"], ["r1y", "1Y"], ["r2y", "2Y"], ["r3y", "3Y"], ["r5y", "5Y"], ["r7y", "7Y"], ["r10y", "10Y"], ["r_all", "Since start"]];
const DAY = 86400000;

/** AMFI's own category text -> {group, sub}. Fund houses are moving between SEBI's old and new names, so both spellings give the same answer. */
export function mfCategory(cat = "") {
  const i = cat.indexOf(" - "), main = (i < 0 ? cat : cat.slice(0, i)).trim(), rest = (i < 0 ? "" : cat.slice(i + 3)).trim();
  let sub = rest.replace(/\s+/g, " ").replace(/’/g, "'");
  if (/ETF/.test(main) || (/ETF/.test(sub) && !/fund of fund|fof/i.test(cat))) {
    return { group: "ETF", sub: /gold/i.test(sub) ? "Gold ETF" : /silver/i.test(sub) ? "Silver ETF" : /debt/i.test(sub) ? "Debt ETF" : /overseas/i.test(sub) ? "Overseas ETF" : /equity/i.test(sub) ? "Equity ETF" : "Other ETF" };
  }
  if (/fund of fund|fof/i.test(cat)) return { group: "Fund of Funds", sub: /overseas/i.test(cat) ? "Overseas" : "Domestic" };
  if (/index fund/i.test(cat)) return { group: "Index", sub: /debt/i.test(sub) ? "Debt Index" : /hybrid/i.test(sub) ? "Hybrid Index" : /equity/i.test(sub) ? "Equity Index" : "Index Fund" };
  if (/^equity/i.test(main)) {
    sub = /elss/i.test(sub) ? "ELSS (Tax Saver)" : /sectoral|thematic/i.test(sub) ? "Sectoral / Thematic" : sub.replace(/ Fund$/, "");
    return { group: "Equity", sub };
  }
  if (/^(debt|income\/debt)/i.test(main)) return { group: "Debt", sub: sub.replace(/ Fund$/, "") };
  if (/^hybrid/i.test(main)) return { group: "Hybrid", sub: /balanced advantage|dynamic asset/i.test(sub) ? "Balanced Advantage" : /multi asset/i.test(sub) ? "Multi Asset Allocation" : sub.replace(/ Fund$/, "") };
  if (/solution|life cycle|children/i.test(main)) return { group: "Goal Based", sub: /retire/i.test(sub) ? "Retirement" : /child/i.test(cat) ? "Children" : "Life Cycle" };
  return { group: "Other", sub: sub || main || "Other" };
}

/** Rows ready for the page: category split, a short name, and the rank inside category + plan for `key`. */
export function prepareFunds(rows, today) {
  const lim = new Date(Date.parse(today) - 20 * DAY).toISOString().slice(0, 10);
  return rows.filter((r) => r.nav_date >= lim).map((r) => ({ ...r, ...mfCategory(r.cat), title: r.fund && r.fund.length > 3 ? r.fund : r.name, open: /^Open/i.test(r.typ || "") }));
}
const peerKey = (r) => `${r.group}|${r.sub}|${r.plan || ""}`;
/** Map code -> {rank, of} by `key`, highest first; needs at least 3 funds in the category. */
export function categoryRanks(rows, key) {
  const by = new Map(), out = new Map();
  for (const r of rows) if (r[key] != null && r.open) { const k = peerKey(r); if (!by.has(k)) by.set(k, []); by.get(k).push(r); }
  for (const l of by.values()) if (l.length >= 3) { l.sort((a, b) => b[key] - a[key]); let rk = 0; l.forEach((r, i) => { if (!i || r[key] !== l[i - 1][key]) rk = i + 1; out.set(r.code, { rank: rk, of: l.length }); }); }
  return out;
}
export const median = (a) => { const s = a.filter((v) => v != null && Number.isFinite(v)).sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };

/** One line per category for one plan: number of funds, assets, middle return for every period. */
export function categoryTable(rows, plan) {
  const by = new Map(), money = new Map();
  for (const r of rows) { const k = `${r.group}|${r.sub}`; money.set(k, (money.get(k) || 0) + (r.aum_cr || 0)); if (!r.open || (r.group !== "ETF" && plan && r.plan !== plan)) continue; if (!by.has(k)) by.set(k, []); by.get(k).push(r); }
  return [...by].map(([k, l]) => ({ key: k, group: l[0].group, sub: l[0].sub, funds: l.length, aum: money.get(k) || null, ...Object.fromEntries(MF_PERIODS.map(([p]) => [p, median(l.map((r) => r[p]))])) }));
}
/** Fund houses by assets. `all` must hold every plan and option (payout too) for the total to be right. */
export function houseTable(all) {
  const by = new Map(); let tot = 0;
  for (const r of all) { const h = by.get(r.amc) || { amc: r.amc, aum: 0, funds: new Set(), Equity: 0, Debt: 0, Hybrid: 0, ETF: 0 }; const a = r.aum_cr || 0; h.aum += a; tot += a; h.funds.add(r.fund || r.name); if (h[r.group] != null) h[r.group] += a; by.set(r.amc, h); }
  return [...by.values()].map((h) => ({ ...h, funds: h.funds.size, share: tot ? 100 * h.aum / tot : null })).filter((h) => h.aum > 0).sort((a, b) => b.aum - a.aum);
}

/** NAVs restated for unit splits: every NAV before a split is multiplied by the split's factor (0.1 for 1 -> 10 units). */
export function adjustNav(points, splits = []) {
  const s = [...splits].sort((a, b) => (a.d < b.d ? -1 : 1));
  return points.map((p) => ({ d: p.d, nav: p.nav * s.filter((x) => x.d > p.d).reduce((a, x) => a * x.factor, 1) }));
}
const onOrBefore = (pts, d) => { let lo = 0, hi = pts.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (pts[m].d <= d) { r = m; lo = m + 1; } else hi = m - 1; } return r < 0 ? null : pts[r]; };

/** Several funds rebased to 100 on the first day all of them have a NAV (or `from` when later). */
export function compareGrowth(series, from = null) {
  const live = series.filter((s) => s.points.length); if (!live.length) return { start: null, lines: [] };
  let start = live.reduce((m, s) => (s.points[0].d > m ? s.points[0].d : m), ""); if (from && from > start) start = from;
  return { start, lines: live.map((s) => { const b = onOrBefore(s.points, start); return { key: s.key, points: [{ d: start, v: 100 }, ...s.points.filter((p) => p.d > start).map((p) => ({ d: p.d, v: 100 * p.nav / b.nav }))] }; }) };
}

/** Yearly rate that makes the flows worth zero today (flows = [{d, v}], money in negative). Bisection; null when there is no answer. */
export function xirr(flows) {
  const t0 = Date.parse(flows[0].d), f = (r) => flows.reduce((a, x) => a + x.v / (1 + r) ** ((Date.parse(x.d) - t0) / DAY / 365), 0);
  let lo = -0.99, hi = 10; if (!(f(lo) * f(hi) < 0)) return null;
  for (let i = 0; i < 200; i++) { const m = (lo + hi) / 2; if (f(lo) * f(m) <= 0) hi = m; else lo = m; }
  return (lo + hi) / 2;
}
/** Same amount every month for `months` months, bought at the last NAV on or before that day; the first buy is `months` months before the last NAV. */
export function sipResult(points, amount, months) {
  if (points.length < 2 || !(amount > 0)) return null;
  const last = points.at(-1), [y, m, dd] = last.d.split("-").map(Number), flows = []; let units = 0;
  for (let k = months; k >= 1; k--) {
    const f = new Date(Date.UTC(y, m - 1 - k, 1)), end = new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth() + 1, 0)).getUTCDate();
    const d = new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth(), Math.min(dd, end))).toISOString().slice(0, 10), p = onOrBefore(points, d);
    if (!p || Date.parse(d) - Date.parse(p.d) > 45 * DAY) return null;
    units += amount / p.nav; flows.push({ d, v: -amount });
  }
  const value = units * last.nav, invested = amount * months;
  return { invested, value, gain: value - invested, xirr: xirr([...flows, { d: last.d, v: value }]), months, asOf: last.d };
}

/** Rolling returns: what every start month would have given over `years` (% a year). Month-end NAVs; needs at least 12 windows. */
export function rollingReturns(points, years) {
  const m = new Map(); for (const p of points) m.set(p.d.slice(0, 7), p.nav);
  const out = [];
  for (const [k, nav] of m) { const from = m.get(`${+k.slice(0, 4) - years}${k.slice(4)}`); if (from > 0) out.push({ to: k, r: ((nav / from) ** (1 / years) - 1) * 100 }); }
  if (out.length < 12) return null;
  const v = out.map((x) => x.r), worst = out.reduce((a, b) => (b.r < a.r ? b : a)), best = out.reduce((a, b) => (b.r > a.r ? b : a));
  return { years, windows: out.length, worst, best, middle: median(v), positive: (100 * v.filter((x) => x > 0).length) / v.length };
}
/** Monthly amount (paid at the start of each month) that reaches `target` in `years` at `rate` % a year; `saved` grows at the same rate. The target is raised by inflation first. */
export function goalPlan({ target, years, rate, saved = 0, inflation = 0 }) {
  if (!(target > 0) || !(years > 0) || !(rate > -100)) return null;
  const n = Math.round(years * 12), i = (1 + rate / 100) ** (1 / 12) - 1, need = target * (1 + inflation / 100) ** years, have = saved * (1 + i) ** n, gap = Math.max(0, need - have);
  const monthly = gap === 0 ? 0 : i === 0 ? gap / n : gap / ((((1 + i) ** n - 1) / i) * (1 + i));
  return { need, have, monthly, paid: monthly * n + saved, growth: need > have ? need - monthly * n - saved : have - saved };
}
