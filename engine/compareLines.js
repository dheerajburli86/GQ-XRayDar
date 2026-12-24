// Portfolios, mutual funds and benchmarks side by side over any dates: every line starts at 100 on the same day. Pure helpers.
export const COMPARE_LINES_VERSION = "1.0";
const DAY = 86400_000;
const at = (l, d) => { let lo = 0, hi = l.dates.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (l.dates[m] <= d) { r = m; lo = m + 1; } else hi = m - 1; } return r; };
/** The first day every line has a value and the last day all of them reach. */
export function commonWindow(lines) { const l = lines.filter((x) => x.dates.length > 1); return l.length ? { from: l.reduce((a, x) => (x.dates[0] > a ? x.dates[0] : a), ""), to: l.reduce((a, x) => (x.dates.at(-1) < a ? x.dates.at(-1) : a), "9999") } : null; }
/**
 * lines: [{key, label, dates[], values[]}] -> the same lines from `from` to `to`, starting at 100, with return, yearly return, volatility and largest fall.
 * The start is the last value on or before `from`; a line that begins later is left out and named in `late`.
 */
export function compareLines(lines, { from, to }) {
  const out = [], late = [];
  for (const l0 of lines) {
    const ok = l0.values.map((v) => v != null && Number.isFinite(v)), l = ok.every(Boolean) ? l0 : { ...l0, dates: l0.dates.filter((_, i) => ok[i]), values: l0.values.filter((_, i) => ok[i]) }; // days with no exchange rate
    const i0 = at(l, from), i1 = at(l, to), base = l.values[i0];
    if (i0 < 0 || i1 <= i0 || !(base > 0)) { late.push({ key: l.key, label: l.label, first: l.dates[0] || null }); continue; }
    const dates = l.dates.slice(i0, i1 + 1), idx = l.values.slice(i0, i1 + 1).map((v) => (100 * v) / base);
    const ret = idx.at(-1) / 100 - 1, days = (Date.parse(dates.at(-1)) - Date.parse(dates[0])) / DAY;
    // week-end values, so a fund (business days) and a portfolio (its own days) are measured alike
    const wk = new Map(); dates.forEach((d, i) => wk.set(Math.floor((Date.parse(d) / DAY + 3) / 7), idx[i]));
    const w = [...wk.values()], rs = w.slice(1).map((v, i) => v / w[i] - 1), m = rs.reduce((a, b) => a + b, 0) / rs.length;
    const vol = rs.length >= 12 ? Math.sqrt(rs.reduce((a, b) => a + (b - m) ** 2, 0) / (rs.length - 1)) * Math.sqrt(52) : null;
    let peak = 0, dd = 0; for (const v of idx) { peak = Math.max(peak, v); dd = Math.min(dd, v / peak - 1); }
    out.push({ key: l.key, label: l.label, dates, idx, ret, cagr: days >= 365 ? (1 + ret) ** (365.25 / days) - 1 : null, vol, dd, start: dates[0], end: dates.at(-1) });
  }
  return { lines: out, late };
}
