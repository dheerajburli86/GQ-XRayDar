// The figures of a portfolio that need its history (cash, drawdown, volatility, tracking error, days to sell), worked out on the server for the limit
// alerts with the same engine functions the PMS page uses. One result a portfolio and data date is kept, so the alert tick stays light.
import crypto from "node:crypto";
import { runLedger, holdings, valueHistory, gridReturns } from "../../engine/portfolio.js";
import { riskSuite, liquidityProfile } from "../../engine/pms.js";
import { majorCurrency } from "../../engine/fx.js";
import { isOff, offSeries } from "../../engine/offRef.js";
const le = (a, d) => { let lo = 0, hi = a.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (a[m] <= d) { r = m; lo = m + 1; } else hi = m - 1; } return r; };
export function createPmsBook({ pool, data }) {
  const kept = new Map();
  async function series(ref, st) {
    const id = String(ref || "").slice(2);
    if (ref.startsWith("s:")) { const b = await data.api.bars(id); return b?.time?.length ? { time: b.time, close: b.close, currency: st.secById.get(id)?.currency } : null; }
    if (ref.startsWith("i:")) { const s = await data.api.indexSeries(id); return s ? { time: s.dates, close: s.level, currency: /\|USD\|/.test(id) ? "USD" : null } : null; }
    if (ref.startsWith("x:")) { const { rows } = await pool.query(`select dates::text[] d, close, currency from tas_extra_series where symbol = $1`, [id]); return rows[0] ? { time: rows[0].d, close: rows[0].close, currency: rows[0].currency } : null; }
    return null;
  }
  async function build(pf, st) {
    const base = pf.base || "INR", refs = [...new Set((pf.txs || []).map((t) => t.ref).filter(Boolean))], map = new Map();
    if (!refs.length || refs.length > 400) return null;
    for (const [r, s] of offSeries(pf.txs)) map.set(r, s);
    for (const r of refs) { if (isOff(r)) continue; const s = await series(r, st); if (s) map.set(r, s); }
    const bench = pf.benchmark ? await series(pf.benchmark, st).catch(() => null) : null;
    const ccys = [...new Set([base, bench?.currency, ...[...map.values()].map((s) => s.currency)].filter(Boolean).map((c) => majorCurrency(c).major).filter((c) => c !== "USD"))];
    const { rows } = ccys.length ? await pool.query(`select currency, dates::text[] d, rate from tas_fx where currency = any($1)`, [ccys]) : { rows: [] };
    const fx = new Map(rows.map((r) => [r.currency, r]));
    if (ccys.some((c) => !fx.has(c))) return null; // a missing rate would give a wrong figure
    const usd = (c, d) => { const { major, divisor } = majorCurrency(c || base); if (major === "USD") return 1 / divisor; const s = fx.get(major), j = le(s.d, d); return s.rate[j >= 0 ? j : 0] / divisor; };
    const fxAt = (c, d) => usd(c, d) / usd(base, d), ccyOf = (r) => map.get(r)?.currency || base, end = st.info.asOf, opt = { ccyOf, fxAt, cashAccount: pf.cashAccount ?? null };
    const hold = holdings(runLedger(pf.txs, opt), { quote: (r) => { const s = map.get(r); return s ? { price: s.close.at(-1), currency: s.currency } : null; }, fxNow: (c) => fxAt(c, end) });
    const hist = valueHistory(pf.txs, map, { fxAt, cashAccount: pf.cashAccount ?? null });
    if (!hist.dates.length || hist.missing.length) return null;
    const bret = bench ? gridReturns(hist.dates, { time: bench.time, close: bench.close.map((c, i) => c * fxAt(bench.currency, bench.time[i])) }).slice(1) : null;
    const rs = hist.ret.length > 60 ? riskSuite(hist.ret.slice(1), bret) : null, t = hold.totals;
    const liq = liquidityProfile(hold.rows.filter((r) => r.open), { turnoverOf: (r) => st.secById.get(String(r.ref).slice(2))?.turnoverUsd || 0, usdOf: (v) => v * usd(base, end), participation: 0.2 });
    return { cashWeight: t.cash != null && t.value > 0 ? t.cash / t.value : null, drawdown: rs?.currentDrawdown ?? null, vol: rs?.vol ?? null, te: rs?.trackingError ?? null, illiquidDays: Math.max(0, ...liq.items.map((i) => i.days ?? 0)) || null };
  }
  /** -> {cashWeight, drawdown, vol, te, illiquidDays} (null where it cannot be worked out), or null. */
  return async function figures(userId, pf, st) {
    const key = `${userId}|${pf.id}`, stamp = `${st.info.asOf}|${pf.txs?.length || 0}|${pf.base}|${pf.benchmark}|${crypto.createHash("md5").update(JSON.stringify(pf.txs || [])).digest("hex")}`, hit = kept.get(key);
    if (hit?.stamp === stamp) return hit.v;
    const v = await build(pf, st).catch(() => null);
    if (kept.size > 500) kept.delete(kept.keys().next().value);
    kept.set(key, { stamp, v }); return v;
  };
}
