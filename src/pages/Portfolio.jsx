// Portfolio manager (Shankar Sir, 2026-11-29: "best in class"). Real holdings from transactions (buys, sells,
// dividends, splits / bonuses, fees, optional cash), live prices for India (Zerodha Kite) and US (Massive) stocks,
// time-weighted and money-weighted returns, risk against a benchmark, allocation, income, realised gains by
// financial year, rebalancing to targets, XRayDar signals for every holding, and broker CSV import.
// All maths: engine/portfolio.js (tests/portfolio.test.mjs). Saved in the synced "portfolios" document.
import { isInhouse } from "../lib/audience.js";
import { EmptyFilm } from "../components/Film.jsx";
import { holdingGeo } from "../../engine/reference/countryEtfs.js";
import { fileToCsvText } from "../lib/readTable.js";
import { makeCashTx, parseCashFlows, rejectedCsv, cashTemplateCsv, CASH_CURRENCIES, restateCash, cashTotals } from "../../engine/cashflows.js";
import { postLong, SERVER_ON } from "../lib/server.js";
import { useEffect, useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { PageHead, Select, Badge, Tabs, Check, Seg, Kpi, Empty, Loading, ErrorBox, StockLink } from "../components/ui.jsx";
import { DataTable } from "../components/DataTable.jsx";
import { InstrumentPicker, fieldColumn, useFieldAdder } from "../components/pickers.jsx";
import { TvChart, PALETTE } from "../components/TvChart.jsx";
import { ShareButton } from "../components/Share.jsx";
import { MissingSplits } from "../components/MissingSplits.jsx";
import { LookThrough } from "../components/LookThrough.jsx";
import { FactorView } from "../components/FactorView.jsx";
import { MomentumMap } from "../components/MomentumMap.jsx";
import { AllocationCharts } from "../components/AllocationCharts.jsx";
import { PortfolioReview, DecisionJournal } from "../components/PortfolioReview.jsx";
import { PortfolioTax, ClientStatus } from "../components/PortfolioTax.jsx";
import { stampCharges } from "../../engine/indiaTax.js";
import { isOff, parseOff, offSeries, offQuote } from "../../engine/offRef.js";
import { REASONS } from "../../engine/tradeJournal.js";
import { openAgent } from "../components/AgentPanel.jsx";
import { PortfolioFundamentals } from "../components/PortfolioFundamentals.jsx";
import { usePersistent, uid, load as loadLocal, save as saveLocal } from "../lib/storage.js";
import { exportCsv } from "../lib/exporters.js";
import { encodeRef, decodeRef } from "../lib/instruments.js";
import { loadInstrument } from "../lib/series.js";
import { useLiveQuotes, MARKET_TZ, sessionDate } from "../lib/live.js";
import { MarketBadge } from "../components/Live.jsx";
import { IMB_V7_NAME, IMB_V7_FILES } from "../lib/imbV7.js";
import { HoldingButtons, HoldingPanel } from "../components/HoldingPanel.jsx";
import { PortfolioTimeMachine } from "../components/PortfolioTimeMachine.jsx";
import { currencySplit, realisedSplit, fxReturnSplit } from "../../engine/currencyView.js";
import { TrailingStops, TslCell, useTrailingStops } from "../components/TrailingStops.jsx";
import { marketOf } from "../../engine/intraday.js";
import { majorCurrency } from "../../engine/fx.js";
import { pickQuote, quoteMoment } from "../../engine/liveQuote.js";
import { makeFxAt, loadFxMap } from "../lib/pmsData.js";
import { tradeResolver as sharedResolver, splitNew } from "../../server/lib/tradeResolve.mjs";
import {
  TX_TYPES, TX_LABEL, cleanTxs, runLedger, holdings, valueHistory, xirr, flowsFromHistory, periodReturn, annualise, monthlyTable,
  withCash, riskStats, rollingReturns, historyNeeded, gridReturns, correlation, concentration, allocation, rebalance, realisedByPeriod, incomeTable, parseTradesCsv,
} from "../../engine/portfolio.js";
import { fmtNum, signClass } from "../lib/format.js";
import { sizeText, sizeValue } from "../lib/etfAum.js";
import { confirmTwice } from "../lib/confirmTwice.js";
import { localToday as today } from "../lib/today.js";
import { PortfolioCharts, PortfolioCompare, AllAssets, PortfolioAsk } from "../components/PortfolioMore.jsx";
import { InterviewList } from "../components/Interviews.jsx";
import { Ic } from "../components/Ic.jsx";

const BASES = ["INR", "USD", "EUR", "GBP", "JPY", "SGD", "AED", "HKD", "AUD", "CAD", "CHF"];
const SYMBOL = { INR: "₹", USD: "$", EUR: "€", GBP: "£", JPY: "¥" };
const fmtDay = (iso) => (iso ? new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "");
const minusMonths = (iso, k) => { const y = +iso.slice(0, 4), m = +iso.slice(5, 7) - 1 - k, d = +iso.slice(8, 10); const yy = y + Math.floor(m / 12), mm = ((m % 12) + 12) % 12; const last = new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate(); return `${yy}-${String(mm + 1).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`; };
export function money(v, ccy = "INR", dp = null) {
  if (v == null || !Number.isFinite(v)) return "—";
  const d = dp ?? (Math.abs(v) >= 1000 ? 0 : 2);
  const s = Math.abs(v).toLocaleString(ccy === "INR" ? "en-IN" : "en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  const sign = v < 0 ? "−" : "";
  return SYMBOL[ccy] ? `${sign}${SYMBOL[ccy]}${s}` : `${sign}${s} ${ccy}`;
}
const pc = (v, d = 2) => (v == null || !Number.isFinite(v) ? "—" : `${v > 0 ? "+" : ""}${(v * 100).toFixed(d)}%`);
const P = ({ v, d }) => <span className={signClass(v)}>{pc(v, d)}</span>;
const M = ({ v, c, sign }) => <span className={sign ? signClass(v) : ""}>{sign && v > 0 ? "+" : ""}{money(v, c)}</span>;
function lastLE(a, d) { let lo = 0, hi = a.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (a[m] <= d) { r = m; lo = m + 1; } else hi = m - 1; } return r; }
/** Underwater line of a chain-linked index, in %. */
function drawdownLine(dates, idx) {
  const out = [];
  let peak = 0;
  for (let i = 0; i < dates.length; i++) { peak = Math.max(peak, idx[i]); out.push({ time: dates[i], value: (idx[i] / peak - 1) * 100 }); }
  return out;
}
// A trade file's symbol / ISIN to a stock (shared with the server's import receiver).
// The % under a summary figure: big, and green / red like the figure (owner, 15 Dec 2026)
const KpiPct = ({ v }) => (v == null || !Number.isFinite(v) ? null : <span className={`kpi-pct ${v > 0 ? "pos" : v < 0 ? "neg" : ""}`}>{pc(v)}</span>);
const tradeResolver = (d) => sharedResolver(d.secs, { closeOf: (id) => d.rowById?.get(id)?.flat?.close ?? d.rowById?.get(id)?.close ?? null });
const newPortfolio = (name, base = "INR") => ({ id: uid(), name, base, benchmark: null, targets: {}, txs: [], cashAccount: true, createdAt: new Date().toISOString() });

// A listed fund the engine files under Currency (UUP) is still a US-listed ETF in a portfolio.
const holdingSector = (sec) => (sec && sec.assetClass === "Currency" && /\b(fund|etf|trust)\b/i.test(sec.name || "") ? "ETF" : sec?.sector || "");

export default function Portfolio() {
  const d = useData();
  const [pfs0, setPfs] = usePersistent("portfolios", []);
  const pfs = Array.isArray(pfs0) ? pfs0 : [];
  const [ui, setUi] = usePersistent("portfolio.ui", {});
  const curId = ui?.last && pfs.some((p) => p.id === ui.last) ? ui.last : pfs[0]?.id || null;
  const pf = pfs.find((p) => p.id === curId) || null;
  const tab = ui?.tab || "holdings";
  const setTab = (t) => setUi({ ...(ui || {}), tab: t });
  const pick = (id) => setUi({ ...(ui || {}), last: id });
  const [newName, setNewName] = useState("");
  const put = (patch) => setPfs((all) => (Array.isArray(all) ? all : []).map((p) => (p.id === curId ? { ...p, ...(typeof patch === "function" ? patch(p) : patch) } : p)));

  // Showing a portfolio in another currency re-states its deposits, withdrawals and fees at the rate of their own dates; nothing is saved when a rate is missing
  const changeBase = async (to) => {
    const from = pf?.base || "INR";
    if (!pf || to === from) return;
    const txs = pf.txs || [], cash = txs.filter((t) => t.type === "cash_in" || t.type === "cash_out" || t.type === "fee");
    if (!cash.length) { put({ base: to }); return; }
    const fxAt = makeFxAt(await loadFxMap(d.api, [to, from, ...cash.map((t) => t.ccy)]), to);
    const { missing } = restateCash(txs, from, to, fxAt);
    if (missing.length) { alert(`The currency was not changed: no exchange rate is stored for ${missing.join(", ")} to ${to}, so the deposits and withdrawals cannot be converted.`); return; }
    put((p) => ((p.base || "INR") === from ? { base: to, txs: restateCash(p.txs || [], from, to, fxAt).txs } : {}));
  };
  const create = () => { const nm = newName.trim() || `Portfolio ${pfs.length + 1}`; /* as many portfolios as anyone wants: a blank name gets a numbered one */ const p = newPortfolio(nm, "INR"); /* the first import switches it to the trades' own currency */ setPfs([...pfs, p]); pick(p.id); setNewName(""); };
  const hasImb = pfs.some((p) => p.name === IMB_V7_NAME);
  const createImb = () => {
    const parts = IMB_V7_FILES.map((f) => parseTradesCsv(f.csv, tradeResolver(d), { defaultDate: f.date }));
    const txs = parts.flatMap((r) => r.txs).map((t) => ({ ...t, id: uid(), note: "IMB v7 trade file" }));
    const missing = [...new Set(parts.flatMap((r) => r.missing))];
    if (missing.length && !confirm(`These symbols were not found and will be left out: ${missing.join(", ")}. Continue?`)) return;
    const p = { ...newPortfolio(IMB_V7_NAME, "INR"), txs };
    setPfs([...pfs, p]); pick(p.id);
  };
  const rename = () => { const nm = prompt("New name", pf.name); if (nm?.trim()) put({ name: nm.trim() }); };
  const delAllTx = () => { const n = (pf.txs || []).length; if (!n) return; if (!confirmTwice(`Delete all ${n} transactions of “${pf.name}”? The portfolio itself stays.`)) return; put({ txs: [] }); };
  const del = () => { if (!confirmTwice(`Delete the portfolio “${pf.name}” and all its transactions?`)) return; const rest = pfs.filter((p) => p.id !== pf.id); setPfs(rest); pick(rest[0]?.id || null); };

  return (
    <div className="stack pf-page">
      <PageHead title="Your Portfolio Manager" sub="Your real holdings from your trades: live prices for Indian stocks and delayed prices for US and global stocks in market hours, profit and loss, time- and money-weighted returns, risk against a benchmark, allocation, dividends, realised gains by year and rebalancing.">
        <Select label="Portfolio" value={curId || ""} options={pfs.map((p) => ({ value: p.id, label: `${p.name} (${(p.txs || []).length} trades)` }))} onChange={pick} />
        {pf && <Select label="Show values in" value={pf.base || "INR"} options={BASES} onChange={changeBase} />}
        <input placeholder="New portfolio name" value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && create()} style={{ width: 160 }} />
        <button className="btn sm primary" onClick={create} title="Add another portfolio: there is no limit on how many you keep">＋ New portfolio</button>
        {!hasImb && isInhouse() && <button className="btn sm" onClick={createImb} title="Creates the portfolio from the desk's two trade files (27 and 30 Nov 2026)">＋ {IMB_V7_NAME} (from the 2 trade files)</button>}
        {pf && <ShareButton sourceKey="portfolios" item={pf.id} title={pf.name} />}
        {pf && <button className="btn sm" onClick={rename}>Rename</button>}
        {pf && (pf.txs || []).length > 0 && <button className="btn sm ghost" onClick={delAllTx} title="Delete every transaction of this portfolio in one go (asks twice)">Delete all transactions</button>}
        {pf && <button className="btn sm ghost" onClick={del} title="Delete this portfolio (asks twice)"><Ic n="trash" /> Delete portfolio</button>}
      </PageHead>
      {!pf ? (
        <div className="card"><EmptyFilm scene="portfolio" title="Start a portfolio">
          <div className="small">Type a name above and press New portfolio. Then add your trades one by one, or import a file: the Zerodha Console tradebook works as it is, and so does any file with date, symbol, buy / sell, quantity and price columns.</div>
          <div className="small muted">Everything stays in your account. Nobody sees a portfolio unless you share it.</div>
        </EmptyFilm></div>
      ) : <PortfolioBody key={pf.id} pf={pf} put={put} tab={tab} setTab={setTab} changeBase={changeBase} pfs={pfs} setPfs={setPfs} />}
    </div>
  );
}

function PortfolioBody({ pf, put, tab, setTab, changeBase, pfs, setPfs }) {
  const d = useData();
  const base = pf.base || "INR";
  const txs = useMemo(() => pf.txs || [], [pf.txs]);
  const refs = useMemo(() => [...new Set(txs.filter((t) => t.ref).map((t) => t.ref))].sort(), [txs]);
  const benchRef = pf.benchmark ? decodeRef(pf.benchmark, d) : null;

  // ---- prices and FX
  const loadKey = `${refs.join(",")}|${pf.benchmark || ""}|${base}`;
  const { data: px0, loading, error } = useAsync(async () => {
    const want = [...refs, ...(pf.benchmark && !refs.includes(pf.benchmark) ? [pf.benchmark] : [])];
    const insts = await Promise.all(want.map((r) => loadInstrument(d.api, decodeRef(r, d), d).catch(() => null)));
    const series = new Map();
    want.forEach((r, i) => { const x = insts[i]; if (x?.time?.length) series.set(r, { time: x.time, close: x.close, high: x.high || x.close, low: x.low || x.close, currency: x.currency || d.secById.get(r.slice(2))?.currency || base }); });
    // rates for the holdings, plus every currency a deposit can be made in (they were loaded for holdings only, so a dollar deposit into a rupee portfolio found no rate)
    const need = new Set([base, ...[...series.values()].map((x) => x.currency), ...refs.filter(isOff).map((r) => parseOff(r).ccy)].map((c) => majorCurrency(c).major));
    const m = await loadFxMap(d.api, [...need, ...CASH_CURRENCIES, ...pfs.map((p) => p.base)]);
    const fx = m.fx, fxMissing = m.fxMissing.filter((c) => need.has(c));
    const unknown = {};
    await Promise.all(refs.filter((r) => r.startsWith("s:") && !d.secById.get(r.slice(2)) && d.api.instrumentInfo).map(async (r) => { const i = await d.api.instrumentInfo(r.slice(2)); if (i) unknown[r.slice(2)] = i; }));
    return { series, fx, fxMissing, unknown };
  }, [loadKey]);

  const px = useMemo(() => (px0 && refs.some(isOff) ? { ...px0, series: new Map([...px0.series, ...offSeries(txs)]) } : px0), [px0, txs, refs]);
  const fxAt = useMemo(() => makeFxAt(px, base), [px, base]);
  const ccyOf = (r) => parseOff(r)?.ccy || px?.series.get(r)?.currency || d.secById.get(r.slice(2))?.currency || px?.unknown?.[r.slice(2)]?.currency || base;

  // ---- live quotes for open India / US holdings
  const ledger = useMemo(() => runLedger(txs, { ccyOf, fxAt, cashAccount: pf.cashAccount === true }), [txs, px, fxAt, pf.cashAccount]); // eslint-disable-line react-hooks/exhaustive-deps
  const openSecIds = [...ledger.positions.values()].filter((p) => p.qty > 0 && p.ref.startsWith("s:")).map((p) => p.ref.slice(2));
  const { quotes, markets } = useLiveQuotes(openSecIds);
  // Price rule (audit 16 Dec 2026): a live tick is used only while that market is trading. Once it has closed the price is the
  // stored OFFICIAL close, and the previous close is the stored bar before it, never a live feed's last-trade change.
  // "Official close" (pf.priceBasis === "close") uses the stored close even in market hours.
  const closeOnly = pf.priceBasis === "close";
  const quote = (r) => {
    if (isOff(r)) return offQuote(r, txs);
    const s = px?.series.get(r);
    const sec = r.startsWith("s:") ? d.secById.get(r.slice(2)) || px?.unknown?.[r.slice(2)] : null;
    const m = sec ? marketOf(sec) : null;
    const lq = r.startsWith("s:") && !closeOnly ? quotes[r.slice(2)] : null;
    const n = s ? s.close.length : 0, bars = s ? [n - 2, n - 1].filter((i) => i >= 0).map((i) => ({ date: s.time[i], close: s.close[i] })) : [];
    return pickQuote({ bars, currency: s?.currency, ...quoteMoment(lq, m, markets, (x) => MARKET_TZ[x], sessionDate), today: today() });
  };
  const hold = useMemo(() => holdings(ledger, { quote, fxNow: (c) => fxAt(c, today()) }), [ledger, quotes, px, fxAt]); // eslint-disable-line react-hooks/exhaustive-deps
  // a Cash account with no deposit entered would start from borrowed money, and a return on that means nothing: the shares are then measured by themselves (as XRDinvesting does)
  const paidIn = useMemo(() => txs.some((t) => t.type === "cash_in" || t.type === "cash_out"), [txs]);
  const hist = useMemo(() => (px ? valueHistory(txs, px.series, { fxAt, cashAccount: pf.cashAccount === true && paidIn }) : null), [txs, px, fxAt, pf.cashAccount, paidIn]);

  const foreignHeld = [...(px?.series.values() || [])].some((x) => majorCurrency(x.currency).major !== base);
  const fxSplit = useMemo(() => (px && foreignHeld ? fxReturnSplit(txs, px.series, fxAt) : null), [txs, px, fxAt, foreignHeld]);
  // benchmark in the base currency on the history's dates
  const bench = useMemo(() => {
    if (!hist?.dates.length || !pf.benchmark || !px?.series.get(pf.benchmark)) return null;
    const s = px.series.get(pf.benchmark);
    const conv = { time: s.time, close: s.close.map((c, i) => c * (fxAt(s.currency, s.time[i]) ?? 1)), currency: base };
    const lvl = hist.dates.map((dt) => { const j = lastLE(conv.time, dt); return j >= 0 ? conv.close[j] : null; });
    const b0 = lvl.find((v) => v != null);
    return { label: benchRef?.label || pf.benchmark, level: lvl, idx: lvl.map((v) => (v != null && b0 ? v / b0 : null)), ret: gridReturns(hist.dates, conv) };
  }, [hist, pf.benchmark, px, fxAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const perf = useMemo(() => {
    if (!hist?.dates.length) return null;
    const flows = flowsFromHistory(hist);
    const end = hist.dates[hist.dates.length - 1], start = hist.dates[0];
    const sinceStart = hist.twr[hist.twr.length - 1] - 1;
    const x = xirr(flows), days = (Date.parse(end) - Date.parse(start)) / 86400_000;
    // IRR over the period itself (not annualised): the money-weighted return a new portfolio can show from day one
    const irrPeriod = x != null && days > 0 ? (1 + x) ** (days / 365) - 1 : null;
    return { xirr: x, irrPeriod, twr: sinceStart, twrAnn: annualise(sinceStart, start, end), start, end };
  }, [hist]);

  const secOf = (r) => (r.startsWith("s:") ? d.secById.get(r.slice(2)) || px?.unknown?.[r.slice(2)] || null : null);
  // with "Count these charges" on, a trade that is added, imported or changed gets its charges at once
  const putTx = (patch) => put((p) => { const x = typeof patch === "function" ? patch(p) : patch, client = x.client || p.client; return x.txs && client?.book ? { ...x, txs: stampCharges(x.txs, client, secOf) } : x; });
  const fxInr = useMemo(() => makeFxAt(px, "INR"), [px]);
  const labelOf = (r) => { const s = secOf(r); return s ? s.symbol : decodeRef(r, d)?.label || r; };
  const rows = useMemo(() => hold.rows.map((h) => ({ ...h, id: h.ref, sec: secOf(h.ref), off: parseOff(h.ref), label: labelOf(h.ref) })), [hold]); // eslint-disable-line react-hooks/exhaustive-deps
  const openRows = useMemo(() => rows.filter((r) => r.open), [rows]);
  const stops = useTrailingStops(pf, openRows, px?.series);
  const t = hold.totals;
  const usedMarkets = [...new Set(openRows.map((r) => marketOf(r.sec)).filter(Boolean))];
  const holdCcys = [...new Set(openRows.map((r) => majorCurrency(r.sec?.currency || "").major).filter(Boolean))];
  const ownCcy = holdCcys.length === 1 && holdCcys[0] !== base && BASES.includes(holdCcys[0]) ? holdCcys[0] : null;

  // asked before a portfolio is used; one that already has trades keeps working while the question stands on top
  if (!pf.client && !txs.length) return <ClientStatus pf={pf} put={put} />;
  return (
    <div className="stack">
      {!pf.client && tab !== "tax" && <ClientStatus pf={pf} put={put} />}
      <div className="card row wrap" style={{ gap: 10 }}>
        <span className="row" style={{ gap: 4 }}><span className="small muted">Benchmark</span><InstrumentPicker value={benchRef} onChange={(r) => put({ benchmark: encodeRef(r) })} placeholder="e.g. Nifty 500, S&P 500" width={200} />{pf.benchmark && <button className="btn sm ghost" onClick={() => put({ benchmark: null })}>✕</button>}</span>
        <WatchlistSync pf={pf} openRows={openRows} />
        <span className="row" style={{ gap: 6 }}>{usedMarkets.map((m) => <span key={m} className="small">{m === "IN" ? "India" : "US"} <MarketBadge market={m} state={markets?.[m]} /></span>)}</span>
        <Select label="Value at" value={pf.priceBasis || "last"} options={[{ value: "last", label: "Live price in market hours, else official close" }, { value: "close", label: "Last official close only" }]} onChange={(v) => put({ priceBasis: v === "close" ? "close" : null })} />
        {loading && <span className="small muted">Loading prices…</span>}
      </div>
      {t.priceDateNewest && (
        <div className={`small ${t.stale.length ? "note" : "muted"}`} style={t.stale.length ? undefined : { margin: "-4px 0 0" }}>
          Prices as of <b>{fmtDay(t.priceDateNewest)}</b> · {closeOnly ? "official close" : [...new Set(openRows.map((r) => r.priceNote).filter(Boolean))].join(" / ") || "official close"}
          {t.stale.length > 0 && <> · ⚠ {t.stale.map(labelOf).join(", ")} {t.stale.length > 1 ? "are" : "is"} still on {fmtDay(t.priceDateOldest)}</>}
          {openRows.some((r) => r.provisional) && " · a last trade is not the official close; it is replaced when the close is stored"}
        </div>)}
      {ownCcy && <div className="note small">Every holding here is priced in {ownCcy}, but values are shown in {base}. <button className="btn sm primary" onClick={() => changeBase(ownCcy)}>Show in {ownCcy}</button></div>}
      {error && <ErrorBox error={error} />}
      {openRows.some((r) => r.off) && <div className="note small">{openRows.filter((r) => r.off).map((r) => r.label).join(", ")}: no market price here, so {openRows.filter((r) => r.off).length > 1 ? "they are" : "it is"} valued at the last price you traded at.{openRows.filter((r) => r.off?.expiry && r.off.expiry < today()).map((r) => ` ${r.label} has expired: add a sale at the price it ended at (0 if it expired worthless).`)}</div>}
      {(ledger.warnings.length > 0 || px?.fxMissing?.length > 0 || t.missingPrice.length > 0 || hist?.missing?.length > 0) && (
        <div className="note small stack" style={{ gap: 2 }}>
          {ledger.warnings.slice(0, 6).map((w) => <div key={w}>⚠ {w}</div>)}
          {px?.fxMissing?.length > 0 && <div>⚠ No exchange-rate history for {px.fxMissing.join(", ")}: values in those currencies are not converted.</div>}
          {t.missingPrice.length > 0 && <div>⚠ No price for {t.missingPrice.map(labelOf).join(", ")}: shown at cost where needed.</div>}
          {hist?.missing?.length > 0 && <div>⚠ No price history for {hist.missing.map(labelOf).join(", ")}: valued at the last trade price in the history.</div>}
        </div>
      )}

      {(pf.cashAccount === true || ledger.cashMode) && <CashAccount put={put} cash={t.cash} base={base} fxAt={fxAt} pf={pf} px={px} pfs={pfs} setPfs={setPfs} />}
      {pf.cashAccount !== true && !ledger.cashMode && txs.length > 0 && <div className="small muted"><button className="btn sm" onClick={() => put({ cashAccount: true })} title="Keep a Cash position: buys take cash out, sales put it back, deposits and withdrawals are the only money in / out">＋ Turn on the Cash account</button> Without it every buy counts as money you put in.</div>}
      {hist?.undefinedDays?.length > 0 && <div className="note small">⚠ Time-weighted return is not defined on {hist.undefinedDays.length} day(s) where the portfolio had no equity (cash and holdings netted to zero or less); those days are left flat in the TWRR.</div>}
      {txs.length > 0 && (
        <div className="kpis">
          <Kpi label={`Value (${base})`} value={money(t.value, base)} sub={t.cash != null ? `incl. cash ${money(t.cash, base)}${t.value > 0 ? ` (${((t.cash / t.value) * 100).toFixed(1)}%)` : ""}` : `${t.positions} holdings`} />
          <Kpi label="Invested (cost of holdings)" value={money(t.cost, base)} />
          <Kpi label="Unrealised P&L" value={<M v={t.unrealised} c={base} sign />} sub={t.cost > 0 ? <KpiPct v={t.unrealised / t.cost} /> : ""} cls={signClass(t.unrealised)} />
          <Kpi label="Today" value={<M v={t.dayAll} c={base} sign />} sub={<><KpiPct v={t.dayPct} />{t.dayExited ? <span className="small muted"> incl. {money(t.dayExited, base)} on holdings sold that day</span> : null}</>} cls={signClass(t.dayAll)} />
          <Kpi label="Realised P&L" value={<M v={t.realised} c={base} sign />} cls={signClass(t.realised)} />
          <Kpi label="Dividends" value={money(t.dividends, base)} />
          <Kpi label="Total P&L" value={<M v={t.totalPnl} c={base} sign />} sub={<>{t.cost > 0 && <KpiPct v={t.totalPnl / t.cost} />}{t.fees ? <span className="small muted"> after {money(t.fees, base)} fees</span> : null}</>} cls={signClass(t.totalPnl)} />
          <Kpi label="XIRR (money-weighted)" value={perf && Date.parse(perf.end) - Date.parse(perf.start) < 365 * 86400_000 ? "—" : <P v={perf?.xirr} />} sub={perf && Date.parse(perf.end) - Date.parse(perf.start) < 365 * 86400_000 ? "shown after a year: a rate per year from a few days or months exaggerates" : "per year"} />
          <Kpi label="IRR (money-weighted, period)" value={<P v={perf?.irrPeriod} />} sub={perf ? `${perf.start} to ${perf.end}, not annualised` : ""} />
          <Kpi label="TWRR (time-weighted)" value={<P v={perf?.twr} />} sub={perf?.twrAnn != null ? <><KpiPct v={perf.twrAnn} /> <span className="small muted">a year</span></> : perf ? `since ${perf.start}` : ""} cls={signClass(perf?.twr)} />
        </div>
      )}

      {openRows.length > 0 && <PortfolioAsk pf={pf} base={base} openRows={openRows} totals={t} perf={perf} hist={hist} bench={bench} />}
      <Tabs value={tab} onChange={setTab} tabs={[{ value: "holdings", label: "Holdings" }, { value: "review", label: "Review" }, { value: "perf", label: "Performance" }, { value: "risk", label: "Risk" }, { value: "factors", label: "Factors" }, { value: "alloc", label: "Allocation" }, { value: "income", label: "Income & gains" }, { value: "tax", label: "Costs & tax" }, { value: "tx", label: `Transactions (${txs.length})` }, { value: "journal", label: "Decision journal" }, { value: "rebal", label: "Rebalance" }, { value: "tsl", label: `Trailing Stops${[...stops.values()].some((x) => x.res?.status === "triggered") ? " ⚠" : ""}` }, { value: "xray", label: "X-ray" }, { value: "quality", label: "Quality" }, { value: "charts", label: "Charts" }, { value: "compare", label: "Compare" }, { value: "everything", label: "All assets" }, { value: "talk", label: "Interviews" }, { value: "tm", label: "Time machine" }]} />

      {["tx", "holdings"].includes(tab) && <MissingSplits pf={pf} put={putTx} labelOf={labelOf} />}
      {tab === "tax" && <PortfolioTax pf={pf} put={put} secOf={secOf} labelOf={labelOf} fxInr={fxInr} />}
      {tab === "tx" && <Transactions pf={pf} put={putTx} ledger={ledger} labelOf={labelOf} fxAt={fxAt} />}
      {!["tx", "tax"].includes(tab) && !txs.length && <Empty>No trades yet. Open the Transactions tab to add trades or import your broker's CSV.</Empty>}
      {tab !== "tx" && txs.length > 0 && !px && loading && <Loading what="prices" />}
      {tab === "holdings" && txs.length > 0 && <Holdings rows={rows} base={base} stops={stops} cash={t.cash} />}
      {tab === "holdings" && txs.length > 0 && <CurrencyView rows={rows} base={base} realised={ledger.realised} />}
      {tab === "tsl" && txs.length > 0 && <TrailingStops pf={pf} put={put} openRows={openRows} stops={stops} series={px?.series} />}
      {(tab === "perf" || tab === "risk") && hist && !hist.dates.length && <Empty>No daily prices to work from yet. A portfolio whose first trade is newer than the last stored close shows figures after the next close.</Empty>}
      {tab === "perf" && hist?.dates.length > 0 && <Performance hist={hist} bench={bench} base={base} rows={rows} split={fxSplit} />}
      {tab === "risk" && hist?.dates.length > 0 && <Risk hist={hist} bench={bench} base={base} value={t.value} openRows={openRows} series={px?.series} />}
      {tab === "factors" && txs.length > 0 && <FactorView openRows={openRows} />}
      {tab === "alloc" && txs.length > 0 && <Allocation openRows={withCash(openRows, t.cash)} base={base} />}
      {tab === "alloc" && txs.length > 0 && <MomentumMap openRows={openRows} />}
      {tab === "income" && txs.length > 0 && <Income txs={txs} ledger={ledger} base={base} ccyOf={ccyOf} fxAt={fxAt} cost={t.cost} labelOf={labelOf} />}
      {tab === "rebal" && txs.length > 0 && <Rebalance pf={pf} put={put} rows={rows} base={base} fxNow={(c) => fxAt(c, today())} quote={quote} labelOf={labelOf} />}
      {tab === "review" && txs.length > 0 && <PortfolioReview openRows={openRows} onAsk={(q) => openAgent(q, { page: "portfolio" })} />}
      {tab === "journal" && txs.length > 0 && <DecisionJournal pf={pf} put={put} quote={quote} labelOf={labelOf} />}
      {tab === "xray" && txs.length > 0 && <><LookThrough openRows={openRows} /><XRay openRows={openRows} /></>}
      {tab === "quality" && txs.length > 0 && <PortfolioFundamentals openRows={openRows} />}
      {tab === "charts" && txs.length > 0 && <PortfolioCharts openRows={openRows} hist={hist} name={pf.name} />}
      {tab === "compare" && <PortfolioCompare pf={pf} pfs={pfs} hist={hist} base={base} fxAt={fxAt} />}
      {tab === "everything" && <AllAssets pf={pf} put={put} base={base} openRows={openRows} cash={t.cash} fxAt={fxAt} money={money} />}
      {tab === "talk" && txs.length > 0 && <InterviewList ids={openRows.filter((r) => r.sec?.assetClass === "Stock").map((r) => r.sec.id)} title="Management of My Holdings" days={120} />}
      {tab === "tm" && txs.length > 0 && <PortfolioTimeMachine txs={txs} series={px?.series} fxAt={fxAt} ccyOf={ccyOf} base={base} labelOf={labelOf} sectorOf={(r) => holdingSector(secOf(r))} cashAccount={pf.cashAccount === true} />}
    </div>
  );
}

/** Keeps a watchlist of the open holdings, so alerts, BRP and the agent can follow them. */
function WatchlistSync({ pf, openRows }) {
  const [msg, setMsg] = useState("");
  const ids = openRows.filter((r) => r.sec).map((r) => r.sec.id);
  const run = () => {
    const all = loadLocal("watchlists", {}) || {};
    const key = `pf_${pf.id}`;
    const prev = all[key];
    all[key] = { ...(prev || {}), name: `${pf.name} (holdings)`, ids, weights: Object.fromEntries(openRows.filter((r) => r.sec).map((r) => [r.sec.id, +(r.weight * 100).toFixed(2)])), meta: prev?.meta || {} };
    saveLocal("watchlists", all);
    setMsg(`Watchlist “${pf.name} (holdings)” ${prev ? "updated" : "created"} with ${ids.length} stocks.`);
  };
  return <span className="row" style={{ gap: 4 }}><button className="btn sm" disabled={!ids.length} onClick={run} title="Create or refresh a watchlist of the open holdings (with their weights), so alerts can follow them"><Ic n="list" /> Holdings → watchlist</button>{msg && <span className="small muted">{msg}</span>}</span>;
}

// Holdings table columns. DEFAULT_COLS is the owner's sheet order (4 Dec 2026), then the remaining fields; every column can be
// shown / hidden / re-ordered from "Columns" and the choice is remembered per browser (`portfolio.cols`).
const DEFAULT_COLS = ["sl", "symbol", "name", "alloc", "totpct", "totpnl", "mv", "px", "qty", "daypct", "daypnl", "avg", "cost", "asset", "region", "country", "sector",
  "realised", "unreal", "unrealpct", "div", "fx", "first", "mcap"];
const sym = (b) => SYMBOL[b] || b;
function holdingColumns(base, setPanel) {
  // Cash is a line of its own: it has a value and a share of the portfolio, and nothing else to show
  const CASH = { sl: 1, symbol: 1, name: 1, alloc: 1, mv: 1, asset: 1 };
  const C = (key, label, o) => ({ key, label, ...o, value: (r) => (r.isCash && !CASH[key] ? null : o.value(r)), render: (r) => (r.isCash && !CASH[key] ? "—" : o.render ? o.render(r) : o.value(r)) });
  return [
    C("sl", "Sl No", { num: true, value: (r) => r.sl }),
    C("symbol", "Symbol", { value: (r) => r.sec?.symbol || r.label, render: (r) => (r.sec ? <span><StockLink sec={r.sec} /><HoldingButtons sec={r.sec} onOpen={(p) => setPanel({ ...p, price: r.price })} />{!r.open && <span className="badge" style={{ marginLeft: 6 }} title="Squared off: no shares left. Realised P&L and dividends stay in the totals.">Sold</span>}</span> : <span>{r.label}{!r.open && <span className="badge" style={{ marginLeft: 6 }}>Sold</span>}</span>) }),
    C("name", "Name", { value: (r) => (r.isCash ? "Cash balance" : r.sec?.name || r.off?.name || ""), render: (r) => r.isCash ? <span className="small">Cash balance</span> : <span className="small">{r.sec?.name || r.off?.name || "—"}</span> }),
    C("alloc", "Allocation (%)", { num: true, value: (r) => r.weight, render: (r) => (r.weight != null ? `${(r.weight * 100).toFixed(2)}%` : "—") }),
    C("totpct", "Total PnL %", { num: true, title: "Total P&L (unrealised + realised + dividends) over the money put into the holding", value: (r) => (r.buysBase > 0 ? r.totalBase / r.buysBase : null), render: (r) => <P v={r.buysBase > 0 ? r.totalBase / r.buysBase : null} /> }),
    C("totpnl", `PnL (${sym(base)})`, { num: true, value: (r) => r.totalBase, render: (r) => <M v={r.totalBase} c={base} sign /> }),
    C("mv", `Current Value (${sym(base)})`, { num: true, value: (r) => r.mvBase, render: (r) => money(r.mvBase, base) }),
    C("px", "Close Price", { num: true, value: (r) => r.price, render: (r) => <span className="mono" title={r.live ? "Live" : r.delayed ? "Yahoo Finance, up to 20 minutes behind" : r.priceDate ? `Close ${r.priceDate}` : ""}>{fmtNum(r.price)}{r.live && <span className="live-dot" />}{r.delayed && <span className="live-dot late" />}</span> }),
    C("qty", "Quantity", { num: true, value: (r) => r.qty, render: (r) => fmtNum(r.qty, Number.isInteger(r.qty) ? 0 : 4) }),
    C("daypct", "Daily P&L %", { num: true, value: (r) => r.dayPct, render: (r) => <P v={r.dayPct} /> }),
    C("daypnl", `Daily PnL (${sym(base)})`, { num: true, value: (r) => r.dayBase, render: (r) => <M v={r.dayBase} c={base} sign /> }),
    C("avg", "Average Cost", { num: true, value: (r) => r.avgCost, render: (r) => fmtNum(r.avgCost) }),
    C("cost", `Cost Basis (${sym(base)})`, { num: true, value: (r) => r.costBase, render: (r) => money(r.costBase, base) }),
    C("asset", "Asset Class", { value: (r) => (r.isCash ? "Cash" : r.off?.type === "option" ? "Option" : r.sec?.assetClass || "Stock") }),
    C("region", "Region", { value: (r) => r.sec?.region || "" }),
    C("country", "Countries", { value: (r) => r.sec?.country || "" }),
    C("sector", "Sectors", { value: (r) => holdingSector(r.sec), render: (r) => <span className="small">{holdingSector(r.sec) || "—"}</span> }),
    C("realised", "Realised profit", { num: true, value: (r) => r.realisedBase, render: (r) => <M v={r.realisedBase} c={base} sign /> }),
    C("unreal", "Unrealised profit", { num: true, value: (r) => r.unrealBase, render: (r) => <M v={r.unrealBase} c={base} sign /> }),
    C("unrealpct", "Unrealised P&L %", { num: true, value: (r) => r.unrealPct, render: (r) => <P v={r.unrealPct} /> }),
    C("div", "Dividends", { num: true, value: (r) => r.divBase, render: (r) => money(r.divBase, base) }),
    C("fx", "of which FX", { num: true, value: (r) => r.fxEffect, render: (r) => (r.fxEffect != null && Math.abs(r.fxEffect) > 0.005 ? <M v={r.fxEffect} c={base} sign /> : "—") }),
    C("first", "First buy", { value: (r) => r.firstBuy, render: (r) => <span className="mono small">{r.firstBuy || "—"}</span> }),
    C("tsl", "Trailing Stop", { num: true, title: "The trailing stop in force and how far the price is above it (set on the Trailing Stops tab)", value: (r) => r.tslT?.res?.stop ?? null, render: (r) => <TslCell t={r.tslT} /> }),
    C("mcap", "Market cap / AUM", { num: true, value: (r) => (r.sec ? sizeValue(r.sec) : null), render: (r) => (r.sec ? sizeText(r.sec) : "—") }),
  ];
}
/** Saved order -> valid list: unknown keys dropped, duplicates dropped. */
function cleanCols(saved, all) { const ok = new Set(all); const out = []; for (const k of Array.isArray(saved) ? saved : []) if (ok.has(k) && !out.includes(k)) out.push(k); return out.length ? out : DEFAULT_COLS.filter((k) => ok.has(k)); }

function ColumnPicker({ all, shown, onChange }) {
  const [open, setOpen] = useState(false);
  const label = (k) => all.find((c) => c.key === k)?.label || k;
  const move = (i, d) => { const a = [...shown], j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; onChange(a); };
  const hidden = all.filter((c) => !shown.includes(c.key));
  return (
    <span style={{ position: "relative" }}>
      <button className="btn sm" onClick={() => setOpen(!open)}>Columns ▾</button>
      {open && (
        <div className="card" style={{ position: "absolute", zIndex: 30, top: 28, left: 0, width: 300, maxHeight: 420, overflow: "auto", padding: 8 }}>
          <div className="row between" style={{ marginBottom: 6 }}><b className="small">Shown, in order</b><span className="row" style={{ gap: 4 }}><button className="btn sm" onClick={() => onChange(DEFAULT_COLS)}>Reset</button><button className="btn sm" onClick={() => setOpen(false)}>Done</button></span></div>
          {shown.map((k, i) => (
            <div key={k} className="row between" style={{ padding: "1px 0" }}>
              <span className="small">{label(k)}</span>
              <span className="row" style={{ gap: 2 }}>
                <button className="btn sm" disabled={i === 0} onClick={() => move(i, -1)} title="Move left">▲</button>
                <button className="btn sm" disabled={i === shown.length - 1} onClick={() => move(i, 1)} title="Move right">▼</button>
                <button className="btn sm" disabled={shown.length <= 1} onClick={() => onChange(shown.filter((x) => x !== k))} title="Remove column">✕</button>
              </span>
            </div>
          ))}
          {hidden.length > 0 && <div className="small muted" style={{ margin: "8px 0 4px" }}>Add a column</div>}
          {hidden.map((c) => <div key={c.key} className="row between" style={{ padding: "1px 0" }}><span className="small">{c.label}</span><button className="btn sm" onClick={() => onChange([...shown, c.key])}>＋ Add</button></div>)}
        </div>
      )}
    </span>
  );
}

/** The Cash position: balance (may be negative = overdraft), Deposit and Withdraw. Buys and sales move it by themselves. */
function CashAccount({ put, cash, base, fxAt, pf, px, pfs, setPfs }) {
  const tot = useMemo(() => cashTotals(pf.txs, base), [pf.txs, base]);
  const [amt, setAmt] = useState(""), [date, setDate] = useState(today()), [ccy, setCcy] = useState(base), [rate, setRate] = useState("");
  const [imp, setImp] = useState(null);
  useEffect(() => { setCcy(base); setRate(""); }, [base]);
  const foreign = ccy !== base;
  const auto = foreign ? fxAt?.(ccy, date) : null; // base units per 1 unit of ccy, from the stored rate for that date
  const shown = rate !== "" ? rate : auto ? String(+auto.toFixed(6)) : "";
  const go = (type) => {
    const m = makeCashTx({ date, type, amount: amt, ccy, base, rate: shown });
    if (m.error) return alert(`Not saved: ${m.error}.`);
    put((p) => ({ cashAccount: true, txs: [...(p.txs || []), { id: uid(), ...m.tx }] }));
    setAmt("");
  };
  const readFile = async (file) => {
    const text = await fileToCsvText(file);
    setImp({ name: file.name, ...parseCashFlows(text, { portfolioName: pf.name, portfolios: pfs.map((p) => ({ id: p.id, name: p.name, base: p.base || "INR", existing: p.txs || [], fxAt: makeFxAt(px, p.base || "INR") })) }) });
  };
  const doImport = () => {
    const clean = (t) => { const x = { ...t }; for (const k of ["row", "rateFrom", "pfId", "pfName", "pfBase"]) delete x[k]; return { id: uid(), ...x }; };
    setPfs((all) => (Array.isArray(all) ? all : []).map((p) => { const mine = imp.accepted.filter((t) => t.pfId === p.id && t.pfBase === (p.base || "INR")); return mine.length ? { ...p, cashAccount: true, txs: [...(p.txs || []), ...mine.map(clean)] } : p; }));
    setImp({ name: imp.name, accepted: [], rejected: imp.rejected, done: imp.accepted.length });
  };
  const download = (name, text) => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: "text/csv" })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3000); };
  const neg = (cash ?? 0) < -1e-9;
  return (
    <div className="card stack" style={{ gap: 8 }}>
      <div className="row wrap" style={{ gap: 10, alignItems: "center" }}>
        <b>Cash</b>
        <span className={`mono ${neg ? "neg" : ""}`} style={{ fontSize: "1.1em" }}>{money(cash ?? 0, base)}</span>
        {neg && <span className="badge r" title="Buys were paid for with money not yet deposited">Overdraft</span>}
        <label className="lbl-ctl">Currency<select value={ccy} onChange={(e) => { setCcy(e.target.value); setRate(""); }}>{[...new Set([base, ...CASH_CURRENCIES])].map((c) => <option key={c}>{c}</option>)}</select></label>
        <label className="lbl-ctl">Amount ({ccy})<input type="number" min="0" step="any" value={amt} onChange={(e) => setAmt(e.target.value)} style={{ width: 120 }} /></label>
        {foreign && <label className="lbl-ctl" title={`${base} for 1 ${ccy}; filled from the stored rate for the date, change it if your bank gave another`}>Rate ({base} per {ccy})<input type="number" min="0" step="any" value={shown} onChange={(e) => setRate(e.target.value)} style={{ width: 110 }} /></label>}
        {foreign && +amt > 0 && +shown > 0 && <span className="small muted">= {money(+amt * +shown, base)}</span>}
        {foreign && !(+shown > 0) && <span className="small neg">No stored rate for {ccy}: type one.</span>}
        <label className="lbl-ctl">Date<input type="date" value={date} max={today()} onChange={(e) => { setDate(e.target.value); setRate(""); }} /></label>
        <button className="btn sm primary" onClick={() => go("cash_in")}>Deposit</button>
        <button className="btn sm" onClick={() => go("cash_out")}>Withdraw</button>
        <label className="btn sm" title="CSV or Excel: Transaction Date, Portfolio Name, Transaction Type, Currency, Amount, Exchange Rate, Remarks">⬆ Import deposits / withdrawals<input type="file" accept=".csv,.tsv,.txt,.xlsx" style={{ display: "none" }} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) readFile(f).catch((er) => alert(er.message)); }} /></label>
        <button className="btn sm" onClick={() => download("cash_flows_template.csv", cashTemplateCsv(base))}>Template</button>
      </div>
      <span className="small muted">A buy takes its amount (with charges) out of Cash, a sale puts the proceeds back; Cash may go below zero. Deposits and withdrawals are the only money in or out in the returns. A deposit in another currency is booked in {base} at the rate shown, and the original amount and rate stay on the transaction.</span>
      {(tot.inBase > 0 || tot.outBase > 0) && <div className="small row wrap" style={{ gap: 14 }}>
        <span>Deposits <b>{money(tot.inBase, base)}</b></span><span>Withdrawals <b>{money(tot.outBase, base)}</b></span><span>Net put in <b>{money(tot.netBase, base)}</b></span>
        {(tot.byCurrency.length > 1 || tot.byCurrency[0]?.currency !== base) && <span className="muted">As entered: {tot.byCurrency.map((g) => `${money(g.in, g.currency)} in${g.out ? `, ${money(g.out, g.currency)} out` : ""}`).join(" · ")}</span>}
      </div>}
      {imp && (
        <div className="card stack" style={{ gap: 6 }}>
          <b>{imp.done ? "Imported" : "Preview"}: {imp.name}</b>
          {imp.error ? <div className="neg small">{imp.error}</div> : <>
            <div className="small"><span className="pos">{imp.done ? `${imp.done} imported` : `${imp.accepted.length} ready to import`}</span> · <span className={imp.rejected.length ? "neg" : ""}>{imp.rejected.length} rejected</span></div>
            {imp.accepted.length > 0 && <div style={{ maxHeight: 200, overflow: "auto" }}><table className="tbl"><thead><tr><th>Row</th><th>Portfolio</th><th>Date</th><th>Type</th><th>Currency</th><th>Amount</th><th>Rate</th><th>Booked as</th><th>Remarks</th></tr></thead><tbody>
              {imp.accepted.map((t) => <tr key={t.row}><td>{t.row}</td><td>{t.pfName}</td><td>{t.date}</td><td>{t.type === "cash_in" ? "Deposit" : "Withdrawal"}</td><td>{t.ccy || t.pfBase}</td><td className="num">{fmtNum(t.orig ?? t.amount)}</td><td className="num">{t.rate ? <>{fmtNum(t.rate, 4)}{t.rateFrom && t.rateFrom !== "file" && <span className="small muted" title={t.rateFrom}> ⓘ</span>}</> : "—"}</td><td className="num">{money(t.amount, t.pfBase)}</td><td>{t.note}</td></tr>)}</tbody></table></div>}
            {imp.rejected.length > 0 && <div style={{ maxHeight: 160, overflow: "auto" }}><table className="tbl"><thead><tr><th>Row</th><th>Why it was rejected</th><th>Line</th></tr></thead><tbody>{imp.rejected.map((r) => <tr key={r.row}><td>{r.row}</td><td className="neg">{r.why}</td><td className="small mono">{r.line}</td></tr>)}</tbody></table></div>}
          </>}
          <div className="row" style={{ gap: 6 }}>
            {!imp.done && <button className="btn sm primary" disabled={!imp.accepted?.length} onClick={doImport}>Import {imp.accepted?.length || 0}</button>}
            {imp.rejected?.length > 0 && <button className="btn sm" onClick={() => download("cash_flows_errors.csv", rejectedCsv(imp.rejected))}><Ic n="down" /> Error report</button>}
            <button className="btn sm" onClick={() => setImp(null)}>{imp.done ? "Close" : "Cancel"}</button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Falcon 45c: profit split into the share's own move and the currency's move, plus every currency kept as it trades. */
function CurrencyView({ rows, base, realised }) {
  const s = useMemo(() => currencySplit(rows), [rows]);
  const sold = useMemo(() => realisedSplit(realised), [realised]);
  if (!s.byCurrency.length && !sold.costBase) return null;
  const pct = (v) => (v == null ? "—" : `${v > 0 ? "+" : ""}${(v * 100).toFixed(2)}%`);
  const t = s.total;
  return (
    <div className="card stack" style={{ marginTop: 12 }}>
      <h3 style={{ margin: 0 }}>Share move vs currency move</h3>
      <div className="small muted">Open holdings only. Share move = the profit in the currency the share trades in, valued at today's exchange rate. Currency move = what the exchange rate did to the money you put in. The two add up to the unrealised profit above.</div>
      <div className="kpis">
        <Kpi label={`Share move (${base})`} value={<M v={t.priceBase} c={base} sign />} sub={pct(t.pricePct)} cls={signClass(t.priceBase)} />
        <Kpi label={`Currency move (${base})`} value={<M v={t.fxBase} c={base} sign />} sub={pct(t.fxPct)} cls={signClass(t.fxBase)} />
        <Kpi label={`Unrealised (${base})`} value={<M v={t.unrealBase} c={base} sign />} sub={pct(t.totalPct)} cls={signClass(t.unrealBase)} />
      </div>
      {Math.abs(sold.fxBase) > 0.005 && <div className="small">Sold shares: share move <b><M v={sold.priceBase} c={base} sign /></b> + currency move <b><M v={sold.fxBase} c={base} sign /></b> = realised profit <b><M v={sold.total} c={base} sign /></b>.</div>}
      <div className="mincols"><DataTable exportName="portfolio_by_currency" title="By trading currency (not converted)" rows={s.byCurrency.map((g) => ({ ...g, id: g.currency }))} pageSize={20} columns={[
        { key: "currency", label: "Currency", value: (r) => r.currency },
        { key: "holdings", label: "Holdings", num: true, value: (r) => r.holdings },
        { key: "costLocal", label: "Cost (own currency)", num: true, value: (r) => r.costLocal, render: (r) => money(r.costLocal, r.currency) },
        { key: "mvLocal", label: "Value (own currency)", num: true, value: (r) => r.mvLocal, render: (r) => money(r.mvLocal, r.currency) },
        { key: "pnlLocal", label: "Profit (own currency)", num: true, value: (r) => r.pnlLocal, render: (r) => <M v={r.pnlLocal} c={r.currency} sign /> },
        { key: "localPct", label: "Return (own currency)", num: true, value: (r) => r.localPct, render: (r) => pct(r.localPct) },
        { key: "priceBase", label: `Share move (${base})`, num: true, value: (r) => r.priceBase, render: (r) => <M v={r.priceBase} c={base} sign /> },
        { key: "fxBase", label: `Currency move (${base})`, num: true, value: (r) => r.fxBase, render: (r) => <M v={r.fxBase} c={base} sign /> },
        { key: "basePct", label: `Return (${base})`, num: true, value: (r) => r.basePct, render: (r) => pct(r.basePct) },
      ]} /></div>
    </div>
  );
}

function Holdings({ rows: held, base, stops, cash }) {
  const adder = useFieldAdder((r) => r.sec?.id), rows = useMemo(() => withCash(held, cash), [held, cash]);
  const [showClosed, setShowClosed] = usePersistent("portfolio.showSold", true);   // squared-off positions stay visible, tagged Sold
  const [charts, setCharts] = usePersistent("portfolio.showCharts", false);
  const [panel, setPanel] = useState(null);
  const [saved, setSaved] = usePersistent("portfolio.cols", DEFAULT_COLS);
  const all = useMemo(() => holdingColumns(base, setPanel), [base]);
  const shown0 = cleanCols(saved, all.map((c) => c.key));
  // once a trailing stop is set, its column shows on the holdings screen even if the saved column list predates it
  const shown = stops?.size && !shown0.includes("tsl") ? (() => { const a = [...shown0]; const at = a.indexOf("px"); a.splice(at >= 0 ? at + 1 : a.length, 0, "tsl"); return a; })() : shown0;
  const columns = shown.map((k) => all.find((c) => c.key === k));
  // serial number = rank by current value, so it stays fixed whatever column is sorted
  const list = useMemo(() => rows.filter((r) => showClosed || r.open).slice().sort((a, b) => (a.isCash ? 1 : 0) - (b.isCash ? 1 : 0) || (b.mvBase ?? -Infinity) - (a.mvBase ?? -Infinity)).map((r, i) => ({ ...r, sl: i + 1, tslT: stops?.get(r.ref) || null })), [rows, showClosed, stops]);
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="row wrap"><ColumnPicker all={all} shown={shown} onChange={setSaved} /><Check checked={showClosed} onChange={setShowClosed}>Show sold positions</Check><Check checked={charts} onChange={setCharts}><Ic n="pie" /> Show as charts</Check><span className="small muted">Prices are live in market hours for India (Zerodha Kite) and US (Massive) stocks; otherwise the last close.</span></div>
      {charts && <AllocationCharts openRows={rows.filter((r) => r.open)} base={base} money={money} />}
      <div className="mincols"><DataTable {...adder} exportName="portfolio_holdings" rows={list} initialSort={{ key: "sl", dir: "asc" }} pageSize={100} columns={columns} /></div>
      {panel && <HoldingPanel key={`${panel.sec.id}|${panel.tab}`} sec={panel.sec} tab={panel.tab} price={panel.price} onClose={() => setPanel(null)} />}
    </div>
  );
}

function Performance({ hist, bench, base, rows, split }) {
  const [view, setView] = useState("growth");
  const dates = hist.dates;
  const end = dates[dates.length - 1];
  const fmtM = (v) => money(v, base);
  const seriesGrowth = useMemo(() => {
    const pf = { type: "custom", minMove: 0.01, formatter: (v) => `${v > 0 ? "+" : ""}${v.toFixed(1)}%` };
    const out = [{ id: "p", name: "Portfolio (time-weighted)", type: "line", data: dates.map((t, i) => ({ time: t, value: (hist.twr[i] - 1) * 100 })), options: { color: PALETTE[0], lineWidth: 3, priceFormat: pf } }];
    if (bench) out.push({ id: "b", name: `${bench.label} (benchmark)`, type: "line", data: dates.map((t, i) => (bench.idx[i] != null ? { time: t, value: (bench.idx[i] - 1) * 100 } : null)).filter(Boolean), options: { color: "#64748b", lineWidth: 2, lineStyle: 2, priceFormat: pf } });
    return out;
  }, [hist, bench]); // eslint-disable-line react-hooks/exhaustive-deps
  const seriesValue = useMemo(() => {
    const pf = { type: "custom", minMove: 1, formatter: fmtM };
    return [
      { id: "v", name: "Value", type: "line", data: dates.map((t, i) => ({ time: t, value: hist.value[i] })), options: { color: PALETTE[0], lineWidth: 3, priceFormat: pf } },
      { id: "n", name: "Money in (net)", type: "line", data: dates.map((t, i) => ({ time: t, value: hist.netIn[i] })), options: { color: "#64748b", lineWidth: 2, lineStyle: 2, priceFormat: pf } },
    ];
  }, [hist, base]); // eslint-disable-line react-hooks/exhaustive-deps
  const periods = [["1M", minusMonths(end, 1)], ["3M", minusMonths(end, 3)], ["6M", minusMonths(end, 6)], ["YTD", `${+end.slice(0, 4) - 1}-12-31`], ["1Y", minusMonths(end, 12)], ["3Y", minusMonths(end, 36)], ["5Y", minusMonths(end, 60)]];
  const pr = (idx, from) => (from < dates[0] ? null : periodReturn(dates, idx, from));
  const benchIdx = bench ? bench.idx.map((v) => v ?? NaN) : null;
  const months = monthlyTable(dates, hist.twr);
  const contrib = rows.filter((r) => Math.abs(r.totalBase) > 0).sort((a, b) => b.totalBase - a.totalBase);
  const maxAbs = Math.max(1, ...contrib.map((r) => Math.abs(r.totalBase)));
  return (
    <div className="stack">
      <div className="card tight">
        <div className="row between wrap" style={{ padding: "2px 6px 6px" }}>
          <Seg value={view} onChange={setView} options={[{ value: "growth", label: "Return vs benchmark" }, { value: "value", label: "Value vs money in" }]} />
          <span className="small muted">From {dates[0]} to {end}, on closing prices. Time-weighted: money added or taken out does not move the line.</span>
        </div>
        <TvChart height={360} series={view === "growth" ? seriesGrowth : seriesValue} legend hoverNames rangeKey={`${view}|${dates[0]}|${end}`} downloadName="portfolio_performance" />
      </div>
      {split && split.fx != null && Math.abs(split.fx) > 0.00005 && (
        <div className="card stack" style={{ gap: 6 }}>
          <h3 style={{ margin: 0 }}>Share Return vs Currency Return</h3>
          <div className="small muted">Holdings only (cash left out), {split.from} to {split.to}, time-weighted. The local-currency return holds every exchange rate where it was on the first day; the currency return is what the exchange rates added or took away. The two compound to the return in {base}.</div>
          <div className="kpis">
            <Kpi label="Return in local currencies" value={<P v={split.local} d={2} />} />
            <Kpi label="Currency effect" value={<P v={split.fx} d={2} />} />
            <Kpi label={`Return in ${base}`} value={<P v={split.base} d={2} />} />
          </div>
        </div>)}
      <div className="card">
        <h3>Returns by Period</h3>
        <table className="tbl"><thead><tr><th></th>{periods.map(([l]) => <th key={l} className="num">{l}</th>)}<th className="num">Since start</th><th className="num">Per year</th></tr></thead>
          <tbody>
            <tr><td><b>Portfolio</b></td>{periods.map(([l, f]) => <td key={l} className="num"><P v={pr(hist.twr, f)} d={1} /></td>)}<td className="num"><P v={hist.twr.at(-1) - 1} d={1} /></td><td className="num"><P v={annualise(hist.twr.at(-1) - 1, dates[0], end)} d={1} /></td></tr>
            {bench && <tr><td>{bench.label}</td>{periods.map(([l, f]) => <td key={l} className="num"><P v={pr(benchIdx, f)} d={1} /></td>)}<td className="num"><P v={bench.idx.at(-1) - 1} d={1} /></td><td className="num"><P v={annualise(bench.idx.at(-1) - 1, dates[0], end)} d={1} /></td></tr>}
          </tbody></table>
        <div className="small muted">3Y and 5Y returns are cumulative. A period longer than the portfolio's history is left empty.</div>
      </div>
      <div className="card">
        <h3>Monthly Returns (Time-Weighted)</h3>
        <div className="scroll-x"><table className="tbl monthly"><thead><tr><th>Year</th>{["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].map((m) => <th key={m} className="num">{m}</th>)}<th className="num">Year</th></tr></thead>
          <tbody>{months.map((y) => <tr key={y.year}><td><b>{y.year}</b></td>{y.months.map((v, i) => <td key={i} className="num" style={{ background: v == null ? "" : v >= 0 ? `rgba(22,163,74,${Math.min(0.55, Math.abs(v) * 6)})` : `rgba(220,38,38,${Math.min(0.55, Math.abs(v) * 6)})` }}>{v == null ? "" : (v * 100).toFixed(1)}</td>)}<td className="num"><b><P v={y.total} d={1} /></b></td></tr>)}</tbody></table></div>
      </div>
      <RollingCard hist={hist} bench={bench} />
      <AttributionCard rows={rows} base={base} />
      <div className="card">
        <h3>What made the money (total P&L by holding, {base})</h3>
        <div className="stack" style={{ gap: 3 }}>
          {contrib.map((r) => (
            <div key={r.ref} className="row" style={{ gap: 6, flexWrap: "nowrap" }}>
              <span style={{ width: 110 }} className="small">{r.sec ? <StockLink sec={r.sec} /> : r.label}</span>
              <span className="bar-track"><span className={`bar-fill ${r.totalBase >= 0 ? "pos" : "neg"}`} style={{ width: `${(Math.abs(r.totalBase) / maxAbs) * 100}%` }} /></span>
              <span className="mono small" style={{ width: 120, textAlign: "right" }}><M v={r.totalBase} c={base} sign /></span>
            </div>))}
        </div>
      </div>
    </div>
  );
}

/** Rolling 1 / 2 / 3-year returns over the last 10 years: how much the result depended on the day you started. */
function RollingCard({ hist, bench }) {
  const [yrs, setYrs] = useState(1);
  const r = useMemo(() => rollingReturns(hist.dates, hist.twr, yrs, { windowYears: 10, bench: bench ? bench.idx : null }), [hist, bench, yrs]);
  const fmt = { type: "custom", minMove: 0.01, formatter: (v) => `${v > 0 ? "+" : ""}${v.toFixed(1)}%` };
  const series = r.points.length ? [
    { id: "r", name: `Portfolio, ${yrs}-year rolling (a year)`, type: "line", data: r.points.map((p) => ({ time: p.date, value: p.value * 100 })), options: { color: PALETTE[0], lineWidth: 2, priceFormat: fmt } },
    ...(r.points.some((p) => p.bench != null) ? [{ id: "b", name: `${bench.label}, ${yrs}-year rolling`, type: "line", data: r.points.filter((p) => p.bench != null).map((p) => ({ time: p.date, value: p.bench * 100 })), options: { color: "#64748b", lineWidth: 2, lineStyle: 2, priceFormat: fmt } }] : []),
  ] : [];
  const sm = r.summary;
  return (
    <div className="card">
      <div className="row between wrap"><h3 style={{ margin: 0 }}>Rolling Returns</h3>
        <Seg value={yrs} onChange={setYrs} options={[{ value: 1, label: "1-year" }, { value: 2, label: "2-year" }, { value: 3, label: "3-year" }]} /></div>
      <div className="small muted" style={{ margin: "4px 0 8px" }}>Each point is the yearly return of someone who started {yrs} year{yrs > 1 ? "s" : ""} before that date (time-weighted, so deposits do not count), over the last 10 years.</div>
      {!sm ? <Empty>Needs more than {yrs} year{yrs > 1 ? "s" : ""} of history: this portfolio starts {hist.dates[0]}.</Empty> : (
        <>
          <div className="kpis">
            <Kpi label="Median" value={<P v={sm.median} d={1} />} sub={`middle half ${pc(sm.p25, 1)} to ${pc(sm.p75, 1)}`} />
            <Kpi label="Best / worst start" value={<span><P v={sm.max} d={1} /> / <P v={sm.min} d={1} /></span>} />
            <Kpi label="Positive" value={`${(sm.positive * 100).toFixed(0)}%`} sub={`of ${sm.count} start dates`} />
            {sm.beat != null && <Kpi label="Beat the benchmark" value={`${(sm.beat * 100).toFixed(0)}%`} sub="of start dates" />}
          </div>
          <TvChart height={240} series={series} legend hoverNames rangeKey={`roll${yrs}|${hist.dates[0]}`} downloadName={`portfolio_rolling_${yrs}y`} />
        </>)}
    </div>
  );
}

/** Where the profit came from, by sector and by country: each group's share of total P&L (contribution, not Brinson). */
function AttributionCard({ rows, base }) {
  const [by, setBy] = useState("Sector");
  const keyOf = { Sector: (r) => holdingSector(r.sec) || "Other", Country: (r) => r.sec?.country || "Other", "Asset class": (r) => r.sec?.assetClass || "Stock" }[by];
  const groups = new Map();
  for (const r of rows) {
    if (!Number.isFinite(r.totalBase)) continue;
    const k = keyOf(r), g = groups.get(k) || { key: k, pnl: 0, n: 0, weight: 0 };
    g.pnl += r.totalBase; g.n += 1; g.weight += r.open ? r.weight || 0 : 0; groups.set(k, g);
  }
  const list = [...groups.values()].sort((a, b) => b.pnl - a.pnl);
  const tot = list.reduce((a, g) => a + g.pnl, 0);
  const absTot = list.reduce((a, g) => a + Math.abs(g.pnl), 0) || 1;
  return (
    <div className="card">
      <div className="row between wrap"><h3 style={{ margin: 0 }}>Attribution</h3><Seg value={by} onChange={setBy} options={["Sector", "Country", "Asset class"]} /></div>
      <table className="tbl" style={{ marginTop: 6 }}><thead><tr><th>{by}</th><th className="num">Holdings</th><th className="num">Weight now</th><th className="num">P&L ({base})</th><th className="num">Share of total P&L</th><th style={{ width: "30%" }}></th></tr></thead>
        <tbody>{list.map((g) => <tr key={g.key}><td>{g.key}</td><td className="num">{g.n}</td><td className="num">{(g.weight * 100).toFixed(1)}%</td><td className={`num ${signClass(g.pnl)}`}><M v={g.pnl} c={base} sign /></td><td className="num">{tot ? `${((g.pnl / tot) * 100).toFixed(0)}%` : "—"}</td>
          <td><span className="bar-track"><span className={`bar-fill ${g.pnl >= 0 ? "pos" : "neg"}`} style={{ width: `${(Math.abs(g.pnl) / absTot) * 100}%` }} /></span></td></tr>)}</tbody></table>
      <div className="small muted">Realised and unrealised profit plus dividends, after fees. This is contribution by group; allocation-versus-selection (Brinson) attribution needs the benchmark's own sector weights, which are not stored.</div>
    </div>
  );
}

function Risk({ hist, bench, base, value, openRows, series }) {
  const [win, setWin] = useState("1Y");
  const [rf, setRf] = useState(0);
  const end = hist.dates[hist.dates.length - 1];
  const from = win === "All" ? hist.dates[0] : minusMonths(end, win === "3Y" ? 36 : 12);
  const i0 = Math.max(1, hist.dates.findIndex((x) => x > from));
  const ret = hist.ret.slice(i0), bret = bench ? bench.ret.slice(i0) : null;
  const st = riskStats(ret, { bench: bret, rf: (+rf || 0) / 100 });
  const dd = useMemo(() => drawdownLine(hist.dates, hist.twr), [hist]);
  const conc = concentration(openRows.map((r) => r.weight || 0));
  // correlation between the 12 largest holdings over the last year of daily closes
  const top = [...openRows].sort((a, b) => (b.mvBase || 0) - (a.mvBase || 0)).slice(0, 12).filter((r) => series?.get(r.ref));
  const corrDates = hist.dates.filter((x) => x > minusMonths(end, 12));
  const rets = top.map((r) => gridReturns(corrDates, series.get(r.ref)));
  return (
    <div className="stack">
      <div className="row wrap"><Seg value={win} onChange={setWin} options={["1Y", "3Y", "All"]} /><label className="lbl-ctl">Risk-free rate % (your assumption)<input type="number" step="0.1" value={rf} onChange={(e) => setRf(e.target.value)} style={{ width: 70 }} /></label><span className="small muted">From daily time-weighted returns, {st ? `${st.days} days` : "too few days"}.</span></div>
      {!st ? (() => { const h = historyNeeded(hist.dates, 20); return (
        <div className="note">
          <b>Risk and return ratios start after about 20–30 trading days.</b> This portfolio has {h.have} day{h.have === 1 ? "" : "s"} of returns
          {h.more > 0 ? <>; about <b>{h.more} more trading day{h.more === 1 ? "" : "s"}</b> are needed before volatility, Sharpe, Sortino, drawdown and the rest appear here</> : " in this window; choose All above"}.
          With only a few days, one move would swing every ratio, so they are held back rather than shown misleadingly. Holdings, P&L and returns are already live.
        </div>); })() : (
        <div className="kpis">
          <Kpi label="Volatility (a year)" value={pc(st.vol, 1)} />
          <Kpi label="Return (a year)" value={<P v={st.annReturn} d={1} />} />
          <Kpi label="Sharpe ratio" value={st.sharpe != null ? st.sharpe.toFixed(2) : "—"} />
          <Kpi label="Sortino ratio" value={st.sortino != null ? st.sortino.toFixed(2) : "—"} />
          <Kpi label="Calmar ratio" value={st.maxDrawdown < 0 ? (st.annReturn / -st.maxDrawdown).toFixed(2) : "—"} sub="yearly return ÷ worst drawdown" />
          <Kpi label="Max drawdown" value={<P v={st.maxDrawdown} d={1} />} sub={st.mddFrom != null ? `${hist.dates[i0 + st.mddFrom]} → ${hist.dates[i0 + st.mddTo]}` : ""} />
          <Kpi label="1-day VaR 95%" value={pc(-st.var95)} sub={`≈ ${money(-st.var95 * value, base)} on today's value`} />
          <Kpi label="Expected shortfall 95%" value={pc(-st.es95)} sub="average of the worst 5% of days" />
          <Kpi label="Best / worst day" value={<span><P v={st.best} /> / <P v={st.worst} /></span>} sub={`${(st.positive * 100).toFixed(0)}% of days up`} />
          {st.beta != null && <Kpi label="Beta vs benchmark" value={st.beta.toFixed(2)} sub={`correlation ${st.correlation?.toFixed(2)}`} />}
          {st.trackingError != null && <Kpi label="Tracking error" value={pc(st.trackingError, 1)} sub={`information ratio ${st.infoRatio?.toFixed(2) ?? "—"}`} />}
          {st.downCapture != null && <Kpi label="Downside capture" value={`${(st.downCapture * 100).toFixed(0)}%`} sub="of the benchmark's fall on its down days (below 100% = falls less)" />}
          {st.upCapture != null && <Kpi label="Up / down capture" value={`${(st.upCapture * 100).toFixed(0)}% / ${st.downCapture != null ? (st.downCapture * 100).toFixed(0) : "—"}%`} sub="of the benchmark's up and down days" />}
          <Kpi label="Concentration" value={conc.top5 != null ? `${(conc.top5 * 100).toFixed(0)}% in top 5` : "—"} sub={conc.effective != null ? `acts like ${conc.effective.toFixed(1)} equal holdings` : ""} />
        </div>)}
      {!bench && <div className="note small">Pick a benchmark above to see beta, tracking error and capture ratios.</div>}
      <div className="card tight"><div style={{ padding: "2px 6px 6px" }}><b>Drawdown from the previous high (%)</b></div><TvChart height={220} series={[{ id: "dd", name: "Drawdown", type: "area", data: dd, options: { lineColor: "#dc2626", topColor: "rgba(220,38,38,0.05)", bottomColor: "rgba(220,38,38,0.35)", invertFilledArea: false, lineWidth: 1 } }]} rangeKey={`dd|${hist.dates[0]}`} /></div>
      {top.length >= 2 && (
        <div className="card">
          <h3>How the Largest Holdings Move Together (Last 12 Months)</h3>
          <div className="scroll-x"><table className="tbl corr"><thead><tr><th></th>{top.map((r) => <th key={r.ref} className="num small">{r.label}</th>)}</tr></thead>
            <tbody>{top.map((a, i) => <tr key={a.ref}><td className="small"><b>{a.label}</b></td>{top.map((b, j) => { const c = i === j ? 1 : correlation(rets[i], rets[j]); return <td key={b.ref} className="num small" style={{ background: c == null ? "" : c >= 0 ? `rgba(220,38,38,${Math.abs(c) * 0.5})` : `rgba(37,99,235,${Math.abs(c) * 0.5})` }}>{c == null ? "—" : c.toFixed(2)}</td>; })}</tr>)}</tbody></table></div>
          <div className="small muted">1 = always move together, 0 = unrelated, −1 = opposite. Many high numbers mean less diversification than the count of holdings suggests.</div>
        </div>)}
    </div>
  );
}

function Allocation({ openRows, base }) {
  return <div className="stack"><AllocationCharts openRows={openRows} base={base} money={money} /><AllocationLists openRows={openRows} base={base} /></div>;
}
function AllocationLists({ openRows, base }) {
  const views = [["Sector", (r) => holdingSector(r.sec)], ["Industry group", (r) => r.sec?.industryGroup], ["Region", (r) => holdingGeo(r.sec).region], ["Country", (r) => holdingGeo(r.sec).country], ["Currency", (r) => r.currency && majorCurrency(r.currency).major], ["Asset class", (r) => r.sec?.assetClass || "Stock"], ["Size", (r) => r.sec?.capSegment]].map(([n, f]) => [n, (r) => (r.isCash ? "Cash" : f(r))]);
  return (
    <div className="grid g3">
      {views.map(([title, f]) => (
        <div key={title} className="card">
          <h3>{title}</h3>
          {allocation(openRows, f).map((x) => (
            <div key={x.key} className="row" style={{ gap: 6, flexWrap: "nowrap" }}>
              <span className="small" style={{ width: 130, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={x.key}>{x.key}</span>
              <span className="bar-track"><span className="bar-fill pos" style={{ width: `${x.weight * 100}%` }} /></span>
              <span className="mono small" style={{ width: 54, textAlign: "right" }}>{(x.weight * 100).toFixed(1)}%</span>
              <span className="mono small muted" style={{ width: 110, textAlign: "right" }}>{money(x.value, base)}</span>
            </div>))}
        </div>))}
    </div>
  );
}

function Income({ txs, ledger, base, ccyOf, fxAt, cost, labelOf }) {
  const [fy, setFy] = useState(base === "INR");
  const inc = incomeTable(txs, { ccyOf, fxAt, today: today() });
  const gains = realisedByPeriod(ledger.realised, { fy });
  return (
    <div className="stack">
      <div className="kpis">
        <Kpi label="Dividends, last 12 months" value={money(inc.ttm, base)} />
        <Kpi label="Yield on cost" value={cost > 0 ? `${((inc.ttm / cost) * 100).toFixed(2)}%` : "—"} sub="last 12 months ÷ cost of holdings" />
        <Kpi label="Realised gains, all time" value={<M v={ledger.realised.reduce((a, r) => a + r.gainBase, 0)} c={base} sign />} />
      </div>
      <div className="card">
        <h3>Dividends by month ({base})</h3>
        {!inc.years.length ? <div className="small muted">No dividends recorded. Add them in Transactions (type Dividend).</div> : (
          <div className="scroll-x"><table className="tbl"><thead><tr><th>Year</th>{["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].map((m) => <th key={m} className="num">{m}</th>)}<th className="num">Total</th></tr></thead>
            <tbody>{inc.years.map((y) => <tr key={y.year}><td><b>{y.year}</b></td>{y.months.map((v, i) => <td key={i} className="num small">{v ? money(v, base) : ""}</td>)}<td className="num"><b>{money(y.total, base)}</b></td></tr>)}</tbody></table></div>)}
      </div>
      <div className="card">
        <div className="row between"><h3>Realised gains by {fy ? "financial year (April–March)" : "calendar year"}</h3><Check checked={fy} onChange={setFy}>India financial year</Check></div>
        {!gains.length ? <div className="small muted">Nothing sold yet.</div> : (
          <table className="tbl"><thead><tr><th>Period</th><th className="num">Sales</th><th className="num">Proceeds</th><th className="num">Cost</th><th className="num">Short term (≤ 12 months)</th><th className="num">Long term (&gt; 12 months)</th><th className="num">Total</th></tr></thead>
            <tbody>{gains.map((g) => <tr key={g.period}><td><b>{g.period}</b></td><td className="num">{g.count}</td><td className="num">{money(g.proceeds, base)}</td><td className="num">{money(g.cost, base)}</td><td className="num"><M v={g.short} c={base} sign /></td><td className="num"><M v={g.long} c={base} sign /></td><td className="num"><b><M v={g.short + g.long} c={base} sign /></b></td></tr>)}</tbody></table>)}
        <div className="small muted">Matched first-in, first-out, with buy and sell charges in the cost and proceeds. This is a holding-period split only: tax rates, exemptions, grandfathering and set-offs are not applied here: the Costs &amp; Tax tab does that.</div>
      </div>
      {ledger.realised.length > 0 && (
        <DataTable exportName="realised_lots" rows={ledger.realised.map((r, i) => ({ ...r, id: i }))} initialSort={{ key: "sd", dir: "desc" }} pageSize={50}
          columns={[
            { key: "ref", label: "Holding", value: (r) => labelOf(r.ref) },
            { key: "bd", label: "Bought", value: (r) => r.buyDate }, { key: "sd", label: "Sold", value: (r) => r.sellDate },
            { key: "q", label: "Qty", num: true, value: (r) => r.qty, render: (r) => fmtNum(r.qty, Number.isInteger(r.qty) ? 0 : 4) },
            { key: "c", label: `Cost (${base})`, num: true, value: (r) => r.costBase, render: (r) => money(r.costBase, base) },
            { key: "p", label: `Proceeds (${base})`, num: true, value: (r) => r.proceedsBase, render: (r) => money(r.proceedsBase, base) },
            { key: "g", label: "Gain", num: true, value: (r) => r.gainBase, render: (r) => <M v={r.gainBase} c={base} sign /> },
            { key: "t", label: "Term", value: (r) => (r.longTerm ? "long" : "short"), render: (r) => <Badge kind={r.longTerm ? "g" : ""}>{r.longTerm ? "long" : "short"}</Badge> },
          ]} />)}
    </div>
  );
}

const BLANK = { type: "buy", date: today(), qty: "", price: "", fees: "", amount: "", ratio: "", note: "", tag: "", ccy: "", rate: "" };
function Transactions({ pf, put, ledger, labelOf, fxAt }) {
  const d = useData();
  const [f, setF] = useState(BLANK);
  const [inst, setInst] = useState(null);
  const [editId, setEditId] = useState(null);
  const [imp, setImp] = useState({ text: "", dayFirst: true, preview: null, date: "", files: [], ai: null, aiNames: [] });
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const needsRef = ["buy", "sell", "div", "split"].includes(f.type);
  const pfBase = pf.base || "INR", isCashType = f.type === "cash_in" || f.type === "cash_out", cashCcy = f.ccy || pfBase;
  const autoRate = isCashType && cashCcy !== pfBase ? fxAt?.(cashCcy, f.date) : null;
  const cashRate = f.rate !== "" ? f.rate : autoRate ? String(+autoRate.toFixed(6)) : "";
  const submit = () => {
    const tx = { id: editId || uid(), date: f.date, type: f.type, note: f.note || undefined, ...((f.type === "buy" || f.type === "sell") && f.tag ? { tag: f.tag } : {}) };
    if (needsRef) { if (!inst) return alert("Pick the stock or ETF first."); tx.ref = encodeRef(inst); }
    if (f.type === "buy" || f.type === "sell") Object.assign(tx, { qty: +f.qty, price: +f.price, fees: +f.fees || 0 });
    else if (f.type === "split") tx.ratio = +f.ratio;
    else if (isCashType) {
      const m = makeCashTx({ date: f.date, type: f.type, amount: f.amount, ccy: cashCcy, base: pfBase, rate: cashRate, note: f.note, id: tx.id });
      if (m.error) return alert(`Not saved: ${m.error}.`);
      Object.assign(tx, m.tx);
    } else tx.amount = +f.amount;
    const { errors } = cleanTxs([tx]);
    if (errors.length) return alert(`Not saved: ${errors[0].why}.`);
    put((p) => ({ txs: editId ? p.txs.map((x) => (x.id === editId ? tx : x)) : [...(p.txs || []), tx] }));
    setF({ ...BLANK, type: f.type, date: f.date }); setEditId(null);
  };
  const edit = (t) => { setEditId(t.id); setF({ ...BLANK, ...t, qty: t.qty ?? "", price: t.price ?? "", fees: t.feesEst ? "" : t.fees ?? "", amount: (t.ccy ? t.orig : t.amount) ?? "", ccy: t.ccy || "", rate: t.rate ?? "", ratio: t.ratio ?? "", note: t.note || "", tag: t.tag || "" }); setInst(t.ref ? decodeRef(t.ref, d) : null); window.scrollTo({ top: 0, behavior: "smooth" }); };
  const remove = (id) => { if (confirmTwice("Delete this transaction?")) put((p) => ({ txs: p.txs.filter((x) => x.id !== id) })); };
  const resolve = useMemo(() => tradeResolver(d), [d]);
  const parseAll = (files, text, dayFirst, date) => {
    const parts = [...files.map((f) => ({ text: f.text, date: f.date || date || null })), ...(text.trim() ? [{ text, date: date || null }] : [])];
    const rs = parts.map((x) => parseTradesCsv(x.text, resolve, { dayFirst, defaultDate: x.date }));
    return { txs: rs.flatMap((r, k) => r.txs.map((t) => ({ ...t, _s: k }))), missing: [...new Set(rs.flatMap((r) => r.missing))], skipped: rs.reduce((a, r) => a + r.skipped, 0), other: rs.reduce((a, r) => a + (r.skippedOther || 0), 0), conversions: rs.reduce((a, r) => a + (r.conversions || 0), 0), options: rs.reduce((a, r) => a + (r.options || 0), 0), unlisted: [...new Set(rs.flatMap((r) => r.unlisted || []))], shorts: [...new Set(rs.flatMap((r) => r.shorts || []))], openShorts: [...new Set(rs.flatMap((r) => r.openShorts || []))], format: rs[0]?.format, errors: [...new Set(rs.flatMap((r) => r.errors || []))].slice(0, 5) };
  };
  const preview = () => setImp((x) => ({ ...x, preview: combine(parseAll(x.files, x.text, x.dayFirst, x.date), x.ai) }));
  // trades of a file that are already booked are left out, so the same tradebook can be imported again (rows read by the server were checked there)
  const toAdd = (txs) => { const mine = txs.filter((t) => t._s != null); return [...splitNew(mine, imp.replace ? [] : pf.txs || []).fresh, ...txs.filter((t) => t._s == null)]; };
  const ready = imp.preview ? toAdd(imp.preview.txs) : [], held = imp.preview ? imp.preview.txs.length - ready.length : 0;
  const doImport = () => {
    const replace = !!imp.replace;
    const add = ready.map((t) => ({ ...t, id: uid(), note: t.note || undefined }));
    if (replace && (pf.txs || []).length && !confirmTwice(`Replace all ${pf.txs.length} existing transactions of “${pf.name}” with the ${add.length} from the file?`)) return;
    // A portfolio whose trades are all in one currency is shown in that currency (owner 2026-12-03: a US fund showed INR)
    const all = replace ? add : [...(pf.txs || []), ...add];
    const ccys = new Set(all.filter((t) => t.ref?.startsWith("s:")).map((t) => majorCurrency(d.secById.get(t.ref.slice(2))?.currency || "").major).filter(Boolean));
    const onlyCcy = ccys.size === 1 ? [...ccys][0] : null;
    put((p) => ({ txs: replace ? add : [...(p.txs || []), ...add], ...(onlyCcy && BASES.includes(onlyCcy) && (replace || !(p.txs || []).length) ? { base: onlyCcy } : {}) }));
    setImp({ text: "", dayFirst: imp.dayFirst, preview: null, date: "", files: [], replace: false, ai: null, aiNames: [] });
  };
  // Several files at once; a file with no date column takes the date written in its name (IMB_trade_20261130.csv = 30 Nov 2026).
  // CSV / Excel are read here; a PDF contract note, a screenshot or a saved email (.eml) goes to the server's import
  // reader (AI), and its rows come back through the same symbol checks before anything is added.
  const AI_FILE = /\.(pdf|png|jpe?g|webp|gif|eml)$/i;
  const toB64 = (file) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).replace(/^data:[^,]*,/, "")); r.onerror = () => no(new Error(`could not read ${file.name}`)); r.readAsDataURL(file); });
  const serverRead = async ({ files = [], text = null }) => {
    const r = await postLong("/api/import/portfolio", { portfolioId: pf.id, portfolio: pf.name, date: imp.date || undefined, dayFirst: imp.dayFirst, files, ...(text ? { text } : {}) });
    return { txs: (r.trades || []).map((t) => ({ date: t.date, type: t.type, ref: t.ref, qty: t.qty, price: t.price, fees: t.fees, ...(t.amount != null ? { amount: t.amount } : {}) })), missing: r.notFound || [], skipped: r.skippedRows || 0,
      errors: [...(r.errors || []), ...((r.duplicates || []).length ? [`${r.duplicates.length} trade(s) already in this portfolio were left out`] : [])], format: "ai", sources: r.sources };
  };
  const combine = (a, b) => (!a ? b : !b ? a : { txs: [...a.txs, ...b.txs], missing: [...new Set([...a.missing, ...b.missing])], skipped: a.skipped + b.skipped, errors: [...(a.errors || []), ...(b.errors || [])].slice(0, 8), format: a.format || b.format });
  const readWithAi = async (files, text) => {
    if (!SERVER_ON) return alert("Reading PDFs, screenshots and emails needs the XRayDar server (sign in).");
    setImp((x) => ({ ...x, reading: true }));
    try { const r = await serverRead({ files, text }); setImp((x) => { const t = text ? "" : x.text, ai = combine(x.ai, r); return { ...x, text: t, reading: false, ai, preview: combine(x.files.length || t.trim() ? parseAll(x.files, t, x.dayFirst, x.date) : null, ai) }; }); }
    catch (e) { setImp((x) => ({ ...x, reading: false })); alert(`Could not read it: ${e.message}`); }
  };
  const onFiles = async (list) => {
    const files = [], forAi = [];
    for (const file of Array.from(list || [])) {
      if (AI_FILE.test(file.name) || /^image\//.test(file.type)) { forAi.push({ name: file.name || "screenshot.png", type: file.type, data: await toB64(file) }); continue; }
      const m = file.name.match(/(20\d{2})(\d{2})(\d{2})/); files.push({ name: file.name, text: await fileToCsvText(file), date: m ? `${m[1]}-${m[2]}-${m[3]}` : null });
    }
    if (files.length) setImp((x) => { const fs = [...x.files, ...files]; return { ...x, files: fs, preview: combine(parseAll(fs, x.text, x.dayFirst, x.date), x.ai) }; });
    if (forAi.length) { setImp((x) => ({ ...x, aiNames: [...(x.aiNames || []), ...forAi.map((f) => f.name)] })); await readWithAi(forAi, null); }
  };
  // a screenshot pasted into the box (Ctrl+V) is read like an uploaded one
  const onPaste = (e) => { const imgs = [...(e.clipboardData?.files || [])].filter((f) => /^image\//.test(f.type)); if (imgs.length) { e.preventDefault(); onFiles(imgs).catch((er) => alert(er.message)); } };
  const list = [...(pf.txs || [])].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  return (
    <div className="stack">
      <div className="card stack" style={{ gap: 8 }}>
        <b>{editId ? "Edit transaction" : "Add a transaction"}</b>
        <div className="row wrap" style={{ gap: 8 }}>
          <Select label="Type" value={f.type} options={TX_TYPES.map((t) => ({ value: t, label: TX_LABEL[t] }))} onChange={(v) => set("type", v)} />
          <label className="lbl-ctl">Date<input type="date" value={f.date} max={today()} onChange={(e) => set("date", e.target.value)} /></label>
          {needsRef && <InstrumentPicker secOnly value={inst} onChange={setInst} placeholder="Stock or ETF…" width={230} />}
          {(f.type === "buy" || f.type === "sell") && <>
            <label className="lbl-ctl">Quantity<input type="number" min="0" step="any" value={f.qty} onChange={(e) => set("qty", e.target.value)} style={{ width: 90 }} /></label>
            <label className="lbl-ctl">Price{inst ? ` (${d.secById.get(inst.id)?.currency || ""})` : ""}<input type="number" min="0" step="any" value={f.price} onChange={(e) => set("price", e.target.value)} style={{ width: 100 }} /></label>
            <label className="lbl-ctl">Charges<input type="number" min="0" step="any" value={f.fees} onChange={(e) => set("fees", e.target.value)} style={{ width: 80 }} placeholder="0" /></label>
          </>}
          {f.type === "split" && <label className="lbl-ctl" title="Shares after ÷ shares before: 2-for-1 split or 1:1 bonus = 2; 1:10 consolidation = 0.1">Ratio (after ÷ before)<input type="number" min="0" step="any" value={f.ratio} onChange={(e) => set("ratio", e.target.value)} style={{ width: 80 }} /></label>}
          {["div", "fee", "cash_in", "cash_out"].includes(f.type) && <label className="lbl-ctl">Amount{f.type === "div" ? " (in the stock's currency)" : ` (${isCashType ? cashCcy : pfBase})`}<input type="number" min="0" step="any" value={f.amount} onChange={(e) => set("amount", e.target.value)} style={{ width: 110 }} /></label>}
          {isCashType && <label className="lbl-ctl">Currency<select value={cashCcy} onChange={(e) => setF((x) => ({ ...x, ccy: e.target.value, rate: "" }))}>{[...new Set([pfBase, ...CASH_CURRENCIES])].map((c) => <option key={c}>{c}</option>)}</select></label>}
          {isCashType && cashCcy !== pfBase && <label className="lbl-ctl" title={`${pfBase} for 1 ${cashCcy} on that date; change it if your bank gave another`}>Rate ({pfBase} per {cashCcy})<input type="number" min="0" step="any" value={cashRate} onChange={(e) => set("rate", e.target.value)} style={{ width: 110 }} /></label>}
          {(f.type === "buy" || f.type === "sell") && <Select label="Reason" value={f.tag} allowEmpty="Pick a reason" options={REASONS} onChange={(v) => set("tag", v || "")} />}
          <input placeholder="Note (why, source…)" value={f.note} onChange={(e) => set("note", e.target.value)} style={{ width: 180 }} />
          <button className="btn sm primary" onClick={submit}>{editId ? "Save" : "Add"}</button>
          {editId && <button className="btn sm ghost" onClick={() => { setEditId(null); setF(BLANK); setInst(null); }}>Cancel</button>}
        </div>
        <div className="small muted">With the Cash account on (the default for new portfolios) a buy takes cash out and a sale puts it back; Cash can go negative (overdraft). Use Deposit / Withdraw above the holdings. With it off, every buy counts as money you put in and every sale, dividend or fee as money that left.</div>
      </div>

      <div className="card stack" style={{ gap: 8 }}>
        <b>Import from your broker: CSV, Excel, PDF contract note, screenshot or email</b>
        <div className="row wrap" style={{ gap: 8 }}>
          <input type="file" multiple accept=".csv,.tsv,.txt,.xlsx,.pdf,.png,.jpg,.jpeg,.webp,.eml,text/csv,image/*,application/pdf,message/rfc822" onChange={(e) => { const fl = e.target.files; onFiles(fl).catch((er) => alert(er.message)); e.target.value = ""; }} />
          <label className="lbl-ctl" title="Used for a file or pasted text that has no date column and no date in its file name">Trade date<input type="date" value={imp.date} max={today()} onChange={(e) => setImp((x) => ({ ...x, date: e.target.value, preview: null }))} /></label>
          <Check checked={imp.dayFirst} onChange={(v) => setImp((x) => ({ ...x, dayFirst: v, preview: x.text || x.files.length ? parseAll(x.files, x.text, v, x.date) : null }))}>Dates are day/month/year (tick if your file writes 25/12/2026)</Check>
        </div>
        <textarea rows={4} placeholder={"…or paste the CSV here. Zerodha Console → Reports → Tradebook works as it is, and so does the Ventura back-office trade file (.xlsx).\nOther brokers: a header row with Date, Symbol, Type (buy / sell / dividend / bonus), Quantity, Price and optionally Charges, Amount, Ratio, ISIN."} value={imp.text} onPaste={onPaste} onChange={(e) => setImp((x) => ({ ...x, text: e.target.value, preview: null }))} />
        {(imp.files.length > 0 || (imp.aiNames || []).length > 0) && <div className="small muted">{[...imp.files.map((f) => `${f.name}${f.date ? ` (${f.date})` : ""}`), ...(imp.aiNames || []).map((n) => `${n} (read by AI)`)].join(" · ")} <button className="btn sm ghost" onClick={() => setImp((x) => ({ ...x, files: [], ai: null, aiNames: [], preview: null }))}>clear</button></div>}
        {imp.reading && <div className="small">Reading the file… (PDFs and screenshots take a few seconds)</div>}
        <div className="row"><button className="btn sm" disabled={!imp.text.trim() && !imp.files.length && !imp.ai} onClick={preview}>Check the file</button>
          {imp.text.trim() && <button className="btn sm ghost" disabled={imp.reading} title="For a pasted email, contract note or any text that is not a table" onClick={() => readWithAi([], imp.text)}>Read pasted text with AI</button>}
          {imp.preview && <span className="small">{imp.preview.format === "zerodha" ? "Zerodha tradebook. " : imp.preview.format === "ventura" ? "Ventura back-office file. " : imp.preview.format === "ib" ? "Interactive Brokers trade file. " : ""}{ready.length} transactions ready{held ? `; ${held} already here, left out` : ""}{imp.preview.missing.length ? `; not found: ${imp.preview.missing.slice(0, 12).join(", ")}${imp.preview.missing.length > 12 ? "…" : ""}` : ""}{imp.preview.skipped ? `; ${imp.preview.skipped} rows skipped` : ""}.{imp.preview.options ? ` ${imp.preview.options} option contract${imp.preview.options > 1 ? "s" : ""} included, priced per contract (100 shares).` : ""}{imp.preview.unlisted?.length ? ` No market prices here for ${imp.preview.unlisted.join(", ")}: kept, valued at your last trade.` : ""}{imp.preview.shorts?.length ? ` Sold first and bought back later (${imp.preview.shorts.map(labelOf).join(", ")}): booked on the day it was closed.` : ""}{imp.preview.openShorts?.length ? ` Not booked, because it was sold first and is still open: ${imp.preview.openShorts.map(labelOf).join(", ")}.` : ""}{imp.preview.conversions ? ` ${imp.preview.conversions} currency conversions left out: they only move your own cash.` : ""}{imp.preview.other ? ` ${imp.preview.other} futures or other rows left out.` : ""}</span>}
          {imp.preview?.txs.length > 0 && (pf.txs || []).length > 0 && <label className="small"><input type="checkbox" checked={!!imp.replace} onChange={(e) => setImp((x) => ({ ...x, replace: e.target.checked }))} /> Replace the {pf.txs.length} existing transactions</label>}
          {ready.length > 0 && <button className="btn sm primary" onClick={doImport}>{imp.replace ? "Replace with" : "Add"} {ready.length} {imp.replace ? "" : `to “${pf.name}”`}</button>}
        </div>
        {imp.preview?.errors?.length > 0 && <div className="small muted">{imp.preview.errors.join(" · ")}</div>}
        <div className="small muted">Fills of one stock on one day and side are merged at their average price. The Ventura back-office trade file works as it is, with all its charges. The full Interactive Brokers trade file too: shares of any country, ETFs and options. Futures are left out. Something you sold first is booked once you have bought it back. PDFs, screenshots (you can also paste one into the box) and emails are read by AI: check the rows before adding. A screenshot of holdings with no dates uses the Trade date above.</div>
      </div>

      {ledger.warnings.length > 0 && <div className="note small">{ledger.warnings.map((w) => <div key={w}>⚠ {w}</div>)}</div>}
      {list.length > 0 && (
        <>
          <div className="row"><button className="btn sm" onClick={() => exportCsv(`portfolio_${pf.name}_transactions`, [
            { label: "date", value: (t) => t.date }, { label: "type", value: (t) => t.type }, { label: "symbol", value: (t) => (t.ref ? labelOf(t.ref) : "") }, { label: "ref", value: (t) => t.ref || "" },
            { label: "quantity", value: (t) => t.qty ?? "" }, { label: "price", value: (t) => t.price ?? "" }, { label: "charges", value: (t) => t.fees ?? "" }, { label: "amount", value: (t) => t.amount ?? "" }, { label: "amount currency", value: (t) => (t.amount == null ? "" : t.type === "div" ? d.secById.get(t.ref?.slice(2))?.currency || "" : pfBase) }, { label: "entered currency", value: (t) => t.ccy || "" }, { label: "entered amount", value: (t) => t.orig ?? "" }, { label: "exchange rate", value: (t) => t.rate ?? "" }, { label: "ratio", value: (t) => t.ratio ?? "" }, { label: "note", value: (t) => t.note || "" },
          ], list)}>Export transactions (CSV)</button></div>
          <DataTable exportName={`portfolio_${pf.name}_tx`} rows={list} pageSize={100}
            columns={[
              { key: "date", label: "Date", value: (t) => t.date, render: (t) => <span className="mono">{t.date}</span> },
              { key: "type", label: "Type", value: (t) => t.type, render: (t) => <Badge kind={t.type === "buy" ? "g" : t.type === "sell" ? "r" : ""}>{TX_LABEL[t.type] || t.type}</Badge> },
              { key: "ref", label: "Holding", value: (t) => (t.ref ? labelOf(t.ref) : ""), render: (t) => (t.ref ? labelOf(t.ref) : "—") },
              { key: "qty", label: "Qty", num: true, value: (t) => t.qty ?? null, render: (t) => (t.qty != null ? fmtNum(t.qty, Number.isInteger(t.qty) ? 0 : 4) : "") },
              { key: "price", label: "Price", num: true, value: (t) => t.price ?? null, render: (t) => (t.price != null ? fmtNum(t.price) : "") },
              { key: "fees", label: "Charges", num: true, value: (t) => t.fees ?? null, render: (t) => (t.fees ? <span title={t.feesEst ? "Estimated from the cost structure (Costs & tax)" : ""}>{fmtNum(t.fees)}{t.feesEst ? " est." : ""}</span> : "") },
              { key: "amount", label: `Amount (${pfBase}) / ratio`, num: true, value: (t) => t.amount ?? t.ratio ?? null, render: (t) => (t.amount != null ? <>{fmtNum(t.amount)}{t.ccy && <div className="small muted" title="Entered in this currency at this exchange rate (base units per 1)">{t.ccy} {fmtNum(t.orig)} @ {fmtNum(t.rate, 4)}</div>}</> : t.ratio != null ? `× ${t.ratio}` : "") },
              { key: "value", label: "Value", num: true, value: (t) => (t.qty != null ? t.qty * t.price : null), render: (t) => (t.qty != null ? fmtNum(t.qty * t.price) : "") },
              { key: "note", label: "Note", value: (t) => t.note || "", render: (t) => <span className="small">{t.note || ""}</span> },
              { key: "act", label: "", value: () => null, export: false, render: (t) => <span className="row" style={{ gap: 0, flexWrap: "nowrap" }}><button className="btn sm ghost" onClick={() => edit(t)} title="Edit"><Ic n="pen" /></button><button className="btn sm ghost" onClick={() => remove(t.id)} title="Delete">✕</button></span> },
            ]} />
        </>)}
    </div>
  );
}

function Rebalance({ pf, put, rows, base, fxNow, quote, labelOf }) {
  const d = useData();
  const targets = pf.targets || {};
  const [cash, setCash] = useState("");
  const [mode, setMode] = useState("full");
  const [whole, setWhole] = useState(true);
  const [extra, setExtra] = useState(null);
  const open = rows.filter((r) => r.open);
  const keys = [...new Set([...open.map((r) => r.ref), ...Object.keys(targets)])];
  const lines = keys.map((k) => {
    const r = open.find((x) => x.ref === k), q = quote(k);
    const pxBase = q?.price != null ? q.price * (fxNow(q.currency) ?? 1) : null;
    return { ref: k, mvBase: r?.mvBase || 0, pxBase };
  });
  const res = rebalance(lines, targets, { cash: +cash || 0, mode, wholeShares: whole });
  const tSum = Object.values(targets).reduce((a, b) => a + (+b || 0), 0);
  const setT = (k, v) => put({ targets: { ...targets, [k]: v === "" ? undefined : +v } });
  const [rules, setRules] = usePersistent("alerts.rules", []);
  const drift = (Array.isArray(rules) ? rules : []).find((r) => r.kind === "drift" && r.portfolioId === pf.id);
  const setDrift = (points) => setRules((cur) => { const rest = (Array.isArray(cur) ? cur : []).filter((r) => !(r.kind === "drift" && r.portfolioId === pf.id)); return points ? [...rest, { id: `drift-${pf.id}`, kind: "drift", portfolioId: pf.id, points, enabled: true, priority: "normal", name: `Weight drift: ${pf.name}` }] : rest; });
  const equal = () => put({ targets: Object.fromEntries(open.map((r) => [r.ref, +(100 / open.length).toFixed(2)])) });
  const current = () => put({ targets: Object.fromEntries(open.map((r) => [r.ref, +((r.weight || 0) * 100).toFixed(2)])) });
  const record = () => {
    const trades = res.lines.filter((l) => l.shares && l.px > 0);
    if (!trades.length || !confirm(`Record ${trades.length} trades dated today at today's prices? You can edit or delete them in Transactions.`)) return;
    const add = trades.map((l) => { const q = quote(l.ref); return { id: uid(), date: today(), type: l.shares > 0 ? "buy" : "sell", ref: l.ref, qty: Math.abs(l.shares), price: q.price, fees: 0, note: "rebalance" }; });
    const cashTx = +cash > 0 && (pf.txs || []).some((t) => t.type === "cash_in" || t.type === "cash_out") ? [{ id: uid(), date: today(), type: "cash_in", amount: +cash, note: "rebalance cash" }] : [];
    put((p) => ({ txs: [...(p.txs || []), ...cashTx, ...add] }));
  };
  return (
    <div className="stack">
      <div className="card row wrap" style={{ gap: 10 }}>
        <Seg value={mode} onChange={setMode} options={[{ value: "full", label: "Buy and sell to targets" }, { value: "buyOnly", label: "New money only (no sales)" }]} />
        <label className="lbl-ctl">New money to add ({base})<input type="number" min="0" value={cash} onChange={(e) => setCash(e.target.value)} style={{ width: 110 }} /></label>
        <Check checked={whole} onChange={setWhole}>Whole shares</Check>
        <button className="btn sm" onClick={equal}>Equal weights</button>
        <button className="btn sm" onClick={current}>Targets = today's weights</button>
        <InstrumentPicker secOnly value={extra} onChange={(r) => { setExtra(null); put({ targets: { ...targets, [encodeRef(r)]: 0 } }); }} placeholder="Add a stock to the targets…" width={200} />
        <span className={`small ${Math.abs(tSum - 100) > 0.01 && tSum > 0 ? "neg" : "muted"}`}>Targets add up to {tSum.toFixed(1)}%{Math.abs(tSum - 100) > 0.01 && tSum > 0 ? " (they are scaled to 100%)" : ""}</span>
      </div>
      <div className="card row wrap" style={{ gap: 10 }}><Check checked={!!drift} onChange={(on) => setDrift(on ? 5 : 0)}>Alert me when a holding drifts from its target</Check>
        {drift && <Select label="By more than" value={String(drift.points)} options={["2", "3", "5", "10"].map((v) => ({ value: v, label: `${v} points` }))} onChange={(v) => setDrift(+v)} />}
        <span className="small muted">{tSum > 0 ? "Checked after each day's closing prices; one message each time a holding moves outside the band. 5 points: a 20% target alerts below 15% or above 25%." : "Set target weights below first."}</span></div>
      {res.note && <div className="note small">{res.note}</div>}
      <DataTable exportName="rebalance" rows={res.lines.map((l) => ({ ...l, id: l.ref, sec: l.ref.startsWith("s:") ? d.secById.get(l.ref.slice(2)) : null }))} initialSort={{ key: "tw", dir: "desc" }} pageSize={100}
        columns={[
          { key: "name", label: "Holding", value: (l) => labelOf(l.ref), render: (l) => (l.sec ? <StockLink sec={l.sec} /> : labelOf(l.ref)) },
          { key: "cw", label: "Now", num: true, value: (l) => l.currentW, render: (l) => `${(l.currentW * 100).toFixed(1)}%` },
          { key: "tw", label: "Target %", num: true, value: (l) => +targets[l.ref] || 0, render: (l) => <input type="number" className="input sm" style={{ width: 70 }} key={String(targets[l.ref] ?? "")} defaultValue={targets[l.ref] ?? ""} onBlur={(e) => setT(l.ref, e.target.value)} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} /> },
          { key: "diff", label: `Gap (${base})`, num: true, value: (l) => l.diff, render: (l) => <M v={l.diff} c={base} sign /> },
          { key: "px", label: `Price (${base})`, num: true, value: (l) => l.px, render: (l) => money(l.px, base, 2) },
          { key: "sh", label: "Trade", num: true, value: (l) => l.shares, render: (l) => (l.shares == null ? "no price" : l.shares === 0 ? "—" : <b className={l.shares > 0 ? "pos" : "neg"}>{l.shares > 0 ? `Buy ${fmtNum(l.shares, whole ? 0 : 4)}` : `Sell ${fmtNum(-l.shares, whole ? 0 : 4)}`}</b>) },
          { key: "tv", label: `Trade value (${base})`, num: true, value: (l) => l.trade, render: (l) => (l.trade ? <M v={l.trade} c={base} sign /> : "—") },
          { key: "aw", label: "After", num: true, value: (l) => l.afterW, render: (l) => `${(l.afterW * 100).toFixed(1)}%` },
        ]} />
      <div className="row"><span className="small">Cash left after the trades: <b>{money(res.cashLeft, base)}</b></span><button className="btn sm" disabled={!res.lines.some((l) => l.shares)} onClick={record}>Record these trades</button></div>
      <div className="small muted">Prices are the live price in market hours, else the last close. Charges and taxes on the trades are not included.</div>
    </div>
  );
}

function XRay({ openRows }) {
  const d = useData();
  const rows = openRows.filter((r) => r.sec).map((r) => ({ ...(d.rowById.get(r.sec.id) || { sec: r.sec, snap: null }), id: r.sec.id, weight: r.weight }));
  if (!rows.length) return <Empty>No holdings that XRayDar analyses.</Empty>;
  const wavg = (k) => { let a = 0, s = 0; for (const r of rows) { const f = fieldColumn(k).value(r); if (f != null && Number.isFinite(f)) { a += f * (r.weight || 0); s += r.weight || 0; } } return s ? a / s : null; };
  const share = (k) => rows.reduce((a, r) => a + (fieldColumn(k).value(r) === true ? r.weight || 0 : 0), 0);
  return (
    <div className="stack">
      <div className="card row wrap" style={{ gap: 18 }}>
        <span className="small">Weighted AI setup score <b>{wavg("score")?.toFixed(0) ?? "—"}</b></span>
        <span className="small">Weighted daily RSI <b>{wavg("rsiD")?.toFixed(1) ?? "—"}</b></span>
        <span className="small">Weighted weekly RSI <b>{wavg("rsiW")?.toFixed(1) ?? "—"}</b></span>
        <span className="small">In a bullish weekly MMA <b>{(share("mmaBullW") * 100).toFixed(0)}%</b> of the value</span>
        <span className="small">Weighted 3M return <b className={signClass(wavg("ret3M"))}>{wavg("ret3M") != null ? `${wavg("ret3M").toFixed(1)}%` : "—"}</b></span>
      </div>
      <DataTable exportName="portfolio_xray" rows={rows} initialSort={{ key: "w", dir: "desc" }} pageSize={100}
        columns={[
          { key: "sym", label: "Holding", value: (r) => r.sec.symbol, render: (r) => <StockLink sec={r.sec} /> },
          { key: "w", label: "Weight", num: true, value: (r) => r.weight, render: (r) => `${((r.weight || 0) * 100).toFixed(1)}%` },
          fieldColumn("glocom"), fieldColumn("locom"), fieldColumn("score"), fieldColumn("stage"), fieldColumn("mmaW"), fieldColumn("rsiD"), fieldColumn("rsiW"),
          fieldColumn("ret1M"), fieldColumn("ret3M"), fieldColumn("pctFromHigh52"), fieldColumn("rscChg_country_3M"), fieldColumn("wwTrend"),
        ]} />
      <div className="small muted">These are XRayDar's readings of each holding (as on the screens), not advice to buy or sell.</div>
    </div>
  );
}
