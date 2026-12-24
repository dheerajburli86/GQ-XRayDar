// Factor breakdown of a portfolio's last month. Each stock of the market gets five measurements known before the month (size, value, quality,
// steadiness, earlier momentum), turned into standard scores. A regression across the whole market says what each factor earned that month;
// the portfolio's share of each is its weighted score times that. What is left is stock choice. An estimate from one month, not a forecast. Pure.
export const FACTORS_VERSION = 1;
export const FACTORS = [["size", "Size (large companies)"], ["value", "Value (cheap on earnings)"], ["quality", "Quality (return on equity)"], ["steady", "Steadiness (low swings)"], ["momentum", "Momentum (the 11 months before)"]];
const num = (v) => (Number.isFinite(v) ? v : null);
/** flat row -> raw factor values and the month's return (all from screen fields, returns in %). */
export function factorRow(flat, cap) {
  const r1 = num(flat?.ret1M), r12 = num(flat?.ret12M), pe = num(flat?.pe), vol = num(flat?.vol1Y) ?? num(flat?.atrPctD);
  return { ret: r1 == null ? null : r1 / 100, size: cap > 0 ? Math.log(cap) : null, value: pe > 0 ? 1 / pe : null, quality: num(flat?.roe), steady: vol == null ? null : -vol, momentum: r1 == null || r12 == null || r1 <= -100 ? null : (1 + r12 / 100) / (1 + r1 / 100) - 1 };
}
const winsor = (xs) => { const s = [...xs].sort((a, b) => a - b), lo = s[Math.floor(0.02 * (s.length - 1))], hi = s[Math.ceil(0.98 * (s.length - 1))]; return xs.map((v) => Math.min(hi, Math.max(lo, v))); };
function solve(A, b) {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) { let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r; if (Math.abs(M[p][c]) < 1e-12) return null; [M[c], M[p]] = [M[p], M[c]]; for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; } }
  return M.map((r, i) => r[n] / r[i]);
}
/** universe: [{id, ...factorRow}], holdings: [{id, weight}] -> {market, rows:[{key,label,exposure,earned,contribution}], choice, total, n, covered} */
export function factorAttribution(universe, holdings) {
  const use = universe.filter((u) => u.ret != null && FACTORS.every(([k]) => u[k] != null));
  if (use.length < 50) return null;
  const z = use.map((u) => ({ id: u.id, ret: u.ret, f: [] }));
  winsor(use.map((u) => u.ret)).forEach((v, i) => (z[i].ret = v));
  for (const [k] of FACTORS) { const x = winsor(use.map((u) => u[k])), m = x.reduce((a, b) => a + b, 0) / x.length, sd = Math.sqrt(x.reduce((a, b) => a + (b - m) ** 2, 0) / x.length) || 1; x.forEach((v, i) => z[i].f.push((v - m) / sd)); }
  const X = z.map((r) => [1, ...r.f]), p = FACTORS.length + 1;
  const XtX = Array.from({ length: p }, (_, i) => Array.from({ length: p }, (_, j) => X.reduce((s, r) => s + r[i] * r[j], 0))), Xty = Array.from({ length: p }, (_, i) => X.reduce((s, r, k) => s + r[i] * z[k].ret, 0));
  const beta = solve(XtX, Xty); if (!beta) return null;
  const by = new Map(z.map((r) => [r.id, r])), held = holdings.filter((h) => by.has(h.id) && h.weight > 0), all = holdings.reduce((s, h) => s + (h.weight || 0), 0), w = held.reduce((s, h) => s + h.weight, 0);
  if (!(w > 0)) return null;
  const rows = FACTORS.map(([key, label], i) => { const exposure = held.reduce((s, h) => s + h.weight * by.get(h.id).f[i], 0) / w; return { key, label, exposure, earned: beta[i + 1], contribution: exposure * beta[i + 1] }; });
  const total = held.reduce((s, h) => s + h.weight * by.get(h.id).ret, 0) / w;
  return { market: beta[0], rows, choice: total - beta[0] - rows.reduce((s, r) => s + r.contribution, 0), total, n: use.length, covered: all > 0 ? w / all : 0 };
}
