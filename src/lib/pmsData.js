// Data for the PMS page: the same prices / FX / valuation path as the Portfolio manager, at end-of-day closes.
// A "portfolio" here is any {txs, base, benchmark}: one saved portfolio, or all of them merged (consolidated).
import { useMemo } from "react";
import { useAsync } from "./useAsync.js";
import { decodeRef } from "./instruments.js";
import { loadInstrument, loadFx } from "./series.js";
import { majorCurrency } from "../../engine/fx.js";
import { restateCash } from "../../engine/cashflows.js";
import { runLedger, holdings, valueHistory, gridReturns } from "../../engine/portfolio.js";
import { localToday } from "./today.js";
import { isOff, parseOff, offSeries } from "../../engine/offRef.js";

function lastLE(a, d) { let lo = 0, hi = a.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (a[m] <= d) { r = m; lo = m + 1; } else hi = m - 1; } return r; }
/** Marks each deposit / withdrawal / fee with the currency its portfolio keeps its books in, so portfolios can be shown together or in another currency. */
export const stampCash = (p) => (p.txs || []).map((t) => (t.type === "cash_in" || t.type === "cash_out" || t.type === "fee" ? { ...t, cashBase: p.base || "INR" } : t));
/** The USD rate histories of these currencies: { fx: Map(major -> {dates, rate}), fxMissing: [major] }. */
export async function loadFxMap(api, ccys) {
  const majors = new Set((ccys || []).filter(Boolean).map((c) => majorCurrency(c).major));
  const fx = new Map(), fxMissing = [];
  await Promise.all([...majors].map(async (m) => { if (m === "USD") return; const f = await loadFx(api, m).catch(() => null); if (f?.dates?.length) fx.set(m, f); else fxMissing.push(m); }));
  return { fx, fxMissing };
}
/** fxAt(ccy, date) = base-currency units per one unit of ccy, from the loaded USD rate histories (null when unknown). */
export function makeFxAt(px, base) {
  if (!px) return () => 1;
  const usdPer = (ccy, dt) => {
    const { major, divisor } = majorCurrency(ccy);
    if (major === "USD") return 1 / divisor;
    const s = px.fx.get(major);
    if (!s) return null;
    const j = lastLE(s.dates, dt);
    return s.rate[j >= 0 ? j : 0] / divisor;
  };
  return (ccy, dt) => {
    if (!ccy) return 1;
    const day = dt || localToday();
    const a = usdPer(ccy, day), b = usdPer(base, day);
    return a != null && b ? a / b : null;
  };
}

/** Loads prices and builds holdings, value history and the benchmark for one portfolio-like object, valued on `asOf` (or the latest close). */
export function usePmsData(pf, d, { asOf = null } = {}) {
  const base = pf?.base || "INR";
  const txsAll = useMemo(() => pf?.txs || [], [pf?.txs]);
  const refs = useMemo(() => [...new Set(txsAll.filter((t) => t.ref).map((t) => t.ref))].sort(), [txsAll]);
  const benchRef = pf?.benchmark ? decodeRef(pf.benchmark, d) : null;
  // deposits are stored in their own portfolio's currency (`cashBase`, stamped where portfolios are merged): they are re-stated in the one shown
  const cashCcys = useMemo(() => [...new Set(txsAll.filter((t) => t.cashBase).flatMap((t) => [t.cashBase, t.ccy || t.cashBase]))].sort(), [txsAll]);
  const key = `${refs.join(",")}|${pf?.benchmark || ""}|${base}|${cashCcys.join(",")}`;
  const { data: px0, loading, error } = useAsync(async () => {
    if (!refs.length && !pf?.benchmark) return { series: new Map(), fx: new Map(), fxMissing: [] };
    const want = [...refs, ...(pf.benchmark && !refs.includes(pf.benchmark) ? [pf.benchmark] : [])];
    const insts = await Promise.all(want.map((r) => loadInstrument(d.api, decodeRef(r, d), d).catch(() => null)));
    const series = new Map();
    want.forEach((r, i) => { const x = insts[i]; if (x?.time?.length) series.set(r, { time: x.time, close: x.close, currency: x.currency || d.secById.get(r.slice(2))?.currency || base }); });
    const { fx, fxMissing } = await loadFxMap(d.api, [base, ...cashCcys, ...[...series.values()].map((x) => x.currency), ...refs.filter(isOff).map((r) => parseOff(r).ccy)]);
    return { series, fx, fxMissing };
  }, [key]);

  const px = useMemo(() => (px0 && refs.some(isOff) ? { ...px0, series: new Map([...px0.series, ...offSeries(txsAll)]) } : px0), [px0, txsAll, refs]);
  const fxAt = useMemo(() => makeFxAt(px, base), [px, base]);
  const txs = useMemo(() => {
    const list = asOf ? txsAll.filter((t) => t.date <= asOf) : txsAll;
    if (!px || !cashCcys.length) return list;
    return cashCcys.length === 1 && cashCcys[0] === base ? list : list.map((t) => (t.cashBase && t.cashBase !== base ? restateCash([t], t.cashBase, base, fxAt).txs[0] : t));
  }, [txsAll, asOf, px, cashCcys, base, fxAt]);
  const ccyOf = (r) => parseOff(r)?.ccy || px?.series.get(r)?.currency || d.secById.get(r.slice(2))?.currency || base;
  const endDay = asOf || localToday();
  const ledger = useMemo(() => runLedger(txs, { ccyOf, fxAt }), [txs, px, fxAt]); // eslint-disable-line react-hooks/exhaustive-deps
  const hist = useMemo(() => (px ? valueHistory(txs, px.series, { fxAt, end: asOf || null }) : null), [txs, px, fxAt, asOf]);
  const quote = (r) => {
    const s = px?.series.get(r);
    if (!s) return null;
    const j = lastLE(s.time, endDay);
    if (j < 0) return null;
    const m = asOf ? hist?.scale?.get(r) ?? 1 : 1; // on a past date the stored close already carries a later split, the shares held then do not
    return { price: s.close[j] * m, prevClose: j > 0 ? s.close[j - 1] * m : null, currency: s.currency, date: s.time[j], live: false };
  };
  const hold = useMemo(() => holdings(ledger, { quote, fxNow: (c) => fxAt(c, endDay) }), [ledger, px, fxAt, endDay, hist]); // eslint-disable-line react-hooks/exhaustive-deps
  const bench = useMemo(() => {
    if (!hist?.dates.length || !pf?.benchmark || !px?.series.get(pf.benchmark)) return null;
    const s = px.series.get(pf.benchmark);
    const conv = { time: s.time, close: s.close.map((c, i) => c * (fxAt(s.currency, s.time[i]) ?? 1)), currency: base };
    const lvl = hist.dates.map((dt) => { const j = lastLE(conv.time, dt); return j >= 0 ? conv.close[j] : null; });
    const b0 = lvl.find((v) => v != null);
    return { label: benchRef?.label || pf.benchmark, level: lvl, idx: lvl.map((v) => (v != null && b0 ? v / b0 : null)), ret: gridReturns(hist.dates, conv) };
  }, [hist, pf?.benchmark, px, fxAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows = useMemo(() => hold.rows.map((h) => { const sec = h.ref.startsWith("s:") ? d.secById.get(h.ref.slice(2)) : null; return { ...h, id: h.ref, sec, label: sec ? sec.symbol : decodeRef(h.ref, d)?.label || h.ref }; }), [hold]); // eslint-disable-line react-hooks/exhaustive-deps
  return { base, px, loading, error, fxAt, ledger, hold, hist, bench, rows, openRows: rows.filter((r) => r.open), totals: hold.totals, benchRef, endDay };
}
