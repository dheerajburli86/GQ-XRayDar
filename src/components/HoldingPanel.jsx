// One holding, without leaving the portfolio: financial statements, valuation ratios, sector comparables
// and the technical picture, opened from small buttons next to the name (Shankar Sir, 2026-12-02).
import { SecFigure, canTrace } from "./SecLine.jsx";
import { figureBasis, TABLE_BASIS } from "../lib/figureBasis.js";
import { useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { href } from "../lib/router.js";
import { Modal } from "./Share.jsx";
import { Tabs, Seg, Badge, Pct, Loading, STAGE_BADGE } from "./ui.jsx";
import { TvChart, lineData } from "./TvChart.jsx";
import { loadInstrument } from "../lib/series.js";
import { aggregate } from "../../engine/indicators.js";
import { movingAverage } from "../../engine/studies.js";
import { valuationRatios, statementTable } from "../../engine/valuation.js";
import { fmtNum, fmtMoney, fmtCapOf } from "../lib/format.js";
import { useIndSettings } from "../lib/indSettings.js";

export const HOLDING_TABS = [{ value: "tech", label: "Chart & technicals" }, { value: "fin", label: "Financials" }, { value: "val", label: "Valuation" }, { value: "peers", label: "Comparables" }, { value: "news", label: "News" }];

/** The four small buttons that sit beside a holding's name. */
export function HoldingButtons({ sec, onOpen }) {
  if (!sec) return null;
  return (
    <span className="hold-btns" style={{ display: "inline-flex", gap: 3, marginLeft: 6 }}>
      {[["fin", "Fin", "Financial statements"], ["val", "Val", "Valuation ratios"], ["peers", "Peers", "Sector comparables"], ["tech", "Tech", "Technical analysis"]].map(([k, l, t]) => (
        <button key={k} type="button" className="btn sm" style={{ padding: "0 6px", fontSize: 11, lineHeight: "18px" }} title={`${t}: ${sec.symbol}`} onClick={() => onOpen({ sec, tab: k })}>{l}</button>
      ))}
    </span>
  );
}

const big = (v, cr = true) => (v == null ? "—" : !cr && Math.abs(v) >= 1e9 ? (v / 1e9).toLocaleString("en-US", { maximumFractionDigits: 2 }) + " B" : cr && Math.abs(v) >= 1e7 ? (v / 1e7).toLocaleString("en-US", { maximumFractionDigits: 1 }) + " Cr" : Math.abs(v) >= 1e6 ? (v / 1e6).toLocaleString("en-US", { maximumFractionDigits: 1 }) + " M" : fmtNum(v, Math.abs(v) < 100 ? 2 : 0));
const x = (v) => (v == null ? "—" : `${fmtNum(v, 1)}×`);
const p1 = (v) => (v == null ? "—" : `${fmtNum(v, 1)}%`);

import { CompanyNews } from "./CompanyNews.jsx";

export function HoldingPanel({ sec, tab: first = "fin", price, onClose }) {
  const d = useData();
  const [tab, setTab] = useState(first);
  const { data: f, loading } = useAsync(() => d.api.fundamentals(sec.id), [sec.id]);
  return (
    <Modal title={`${sec.symbol} · ${sec.name}`} onClose={onClose} width={980}>
      <div className="row between wrap"><Tabs value={tab} onChange={setTab} tabs={HOLDING_TABS} />
        <span className="row" style={{ gap: 6 }}><a className="btn sm" href={href(`stock/${sec.id}`)}>Full stock page</a><a className="btn sm" href={href(`chart/${sec.id}`)}>Chart lab</a></span></div>
      <div style={{ maxHeight: "70vh", overflow: "auto" }}>
        {tab === "fin" && (loading ? <Loading /> : <Financials f={f} sec={sec} />)}
        {tab === "val" && (loading ? <Loading /> : <Valuation sec={sec} f={f} price={price} />)}
        {tab === "peers" && <Peers sec={sec} />}
        {tab === "tech" && <Technicals sec={sec} />}
        {tab === "news" && <CompanyNews sec={sec} />}
      </div>
    </Modal>
  );
}

/** The reported statements on the stock page (US and Global), with the last twelve months beside the years. */
export function StatementsCard({ sec }) {
  const d = useData();
  const { data: f, loading } = useAsync(() => (d.api.fundamentals ? d.api.fundamentals(sec.id).catch(() => null) : null), [sec.id]);
  return <div style={{ marginTop: 12 }}><h3>Statements</h3>{loading ? <div className="small muted">Loading statements…</div> : <Financials f={f} sec={sec} />}</div>;
}

function Financials({ f, sec }) {
  const [kind, setKind] = useState("income");
  const [period, setPeriod] = useState("annual");
  const t = useMemo(() => (f ? statementTable(f, kind, period, period === "annual" ? 5 : 8) : null), [f, kind, period]);
  if (!f) return <div className="note">No financial statements are stored for this security (funds, indices and some new listings have none).</div>;
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="row wrap"><Seg value={kind} onChange={setKind} options={[{ value: "income", label: "Profit & loss" }, { value: "balance", label: "Balance sheet" }, { value: "cash", label: "Cash flow" }]} />
        <Seg value={period} onChange={setPeriod} options={[{ value: "annual", label: "Annual" }, { value: "quarter", label: "Quarterly" }]} />
        <span className="small muted">{t.currency || ""} · reported figures{f.updated_at ? ` · stored ${String(f.updated_at).slice(0, 10)}` : ""}</span></div>
      {!t.lines.length ? <div className="note">Nothing stored for this statement and period.</div> : (
        <div className="scroll-x"><table className="tbl"><thead><tr><th></th>{t.ttm && <th className="num" title={`The last four quarters added up, to ${t.ttm}`}>TTM</th>}{t.periods.map((p) => <th key={p} className="num">{p}</th>)}</tr></thead>
          <tbody>{t.lines.map((l) => <tr key={l.key}><td>{l.label}</td>{t.ttm && <td className="num"><b>{l.ttm == null ? "—" : l.key.startsWith("eps") ? fmtNum(l.ttm) : big(l.ttm, t.currency === "INR")}</b></td>}{l.values.map((v, i) => { const shown = l.key.startsWith("eps") ? fmtNum(v) : big(v, t.currency === "INR"); return <td key={i} className="num">{v != null && canTrace(sec) ? <SecFigure sec={sec} label={l.label} q={{ key: l.key, value: v, end: t.periods[i], period }}>{shown}</SecFigure> : shown}</td>; })}</tr>)}</tbody></table></div>)}
      {canTrace(sec) && <div className="small muted">Point at a figure to see its line in the company's own SEC filing. Click it to open the filing there.</div>}
    </div>
  );
}

function Valuation({ sec, f, price }) {
  const v = useMemo(() => valuationRatios(f, { price, priceCurrency: sec.currency }), [f, price, sec.currency]);
  if (!f) return <div className="note">No financial statements are stored for this security, so no valuation ratios can be computed.</div>;
  const rows = [["P/E", x(v.pe), "Price ÷ earnings per share"], ["Earnings yield", p1(v.earningsYield), "Earnings ÷ price"], ["P/B", x(v.pb), "Price ÷ book value per share"], ["P/S", x(v.ps), "Market cap ÷ revenue"], ["EV/Sales", x(v.evSales), "Enterprise value ÷ revenue"], ["EV/EBITDA", x(v.evEbitda), "Enterprise value ÷ EBITDA"], ["P/FCF", x(v.pFcf), "Market cap ÷ free cash flow"], ["FCF yield", p1(v.fcfYield), "Free cash flow ÷ market cap"], ["Dividend yield", p1(v.dividendYield), "Dividends paid in the period ÷ market cap"], ["Net debt / EBITDA", x(v.netDebtEbitda), "(Debt − cash) ÷ EBITDA"], ["Interest cover", x(v.interestCover), "Operating income ÷ interest expense"], ["ROE", p1(v.roe), "Net income ÷ shareholders' equity"]];
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="small muted">{v.basis}{v.asOf ? ` to ${v.asOf}` : ""} · statements in {v.currency || "?"} · price {price != null ? `${fmtNum(price)} ${sec.currency}` : "not available"}{v.marketCap != null ? ` · market cap ${fmtMoney(v.marketCap, sec.currency)} (price × diluted shares)` : ""}</div>
      {v.notes.map((n) => <div key={n} className="note small">{n}</div>)}
      <div className="grid g4">{rows.map(([l, val, t]) => <div key={l} className="card" title={t}><div className="small muted">{l}</div><div style={{ fontSize: 20, fontWeight: 600 }}>{val}</div></div>)}</div>
      <div className="small muted">Computed by XRayDar from the reported statements. A dash means the inputs are missing or the denominator is not positive.</div>
    </div>
  );
}

const PEER_COLS = [["capUsd", "Market cap"], ["ret3M", "3M"], ["ret12M", "12M"], ["pe", "P/E"], ["roe", "ROE %"], ["grossMargin", "Gross margin %"], ["operatingMargin", "Op. margin %"], ["netMargin", "Net margin %"], ["fcfMargin", "FCF margin %"], ["revenueGrowthYoY", "Rev. growth %"], ["epsGrowthYoY", "EPS growth %"], ["debtToEquity", "D/E"]];
/** Fundamentals of a stock beside its largest peers (same country and industry group or sector), with the peer median.
 *  Used by the Portfolio holding panel and the stock page / Company financials "Peers" tab. Click a column to sort. */
export function PeerComparison({ sec }) { return <Peers sec={sec} />; }
function Peers({ sec }) {
  const d = useData();
  const [by, setBy] = useState(sec.subIndustry ? "sub" : "industry");
  const peers = useMemo(() => {
    const same = (r) => r.sec.assetClass === "Stock" && r.sec.country === sec.country && (by === "sub" ? r.sec.subIndustry === sec.subIndustry : by === "industry" ? r.sec.industryGroup === sec.industryGroup : r.sec.sector === sec.sector);
    const all = d.rows.filter(same);
    const top = [...all].sort((a, b) => (b.sec.capUsdNow ?? b.sec.capUsd ?? -1) - (a.sec.capUsdNow ?? a.sec.capUsd ?? -1)).slice(0, 15);
    if (!top.some((r) => r.id === sec.id)) { const me = d.rowById.get(sec.id); if (me) top.push(me); }
    return { top, n: all.length };
  }, [d.rows, sec, by]); // eslint-disable-line react-hooks/exhaustive-deps
  const median = (k) => { const v = peers.top.map((r) => r.flat?.[k]).filter((z) => typeof z === "number" && Number.isFinite(z)).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null; };
  const [sortK, setSortK] = useState(null);
  const shownRows = sortK ? [...peers.top].sort((a, b) => (b.flat?.[sortK] ?? -Infinity) - (a.flat?.[sortK] ?? -Infinity)) : peers.top;
  const cell = (r, k) => { const v = r.flat?.[k]; if (v == null) return "—"; return k === "capUsd" ? fmtCapOf(r.sec) : k.startsWith("ret") ? <Pct v={v} /> : fmtNum(v, 1); };
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="row wrap"><Seg value={by} onChange={setBy} options={[...(sec.subIndustry ? [{ value: "sub", label: `Sub-industry: ${sec.subIndustry}` }] : []), { value: "industry", label: `Industry group: ${sec.industryGroup || "—"}` }, { value: "sector", label: `Sector: ${sec.sector || "—"}` }]} /><span className="small muted">{peers.n} stocks in {sec.country}; the {peers.top.length} largest are shown.</span></div>
      <div className="scroll-x"><table className="tbl"><thead><tr><th>Stock</th>{PEER_COLS.map(([k, l]) => <th key={k} className="num" style={{ cursor: "pointer" }} title="Sort by this column" onClick={() => setSortK(sortK === k ? null : k)}>{l}{sortK === k ? " ▼" : ""}</th>)}</tr></thead>
        <tbody>{shownRows.map((r) => <tr key={r.id} style={r.id === sec.id ? { fontWeight: 700, background: "rgba(22,163,74,.10)" } : null}>
          <td><a href={href(`stock/${r.id}`)}>{r.sec.symbol}</a> <span className="small muted">{(r.sec.name || "").slice(0, 24)}</span></td>{PEER_COLS.map(([k]) => <td key={k} className="num" title={figureBasis(k, r.flat) || undefined}>{cell(r, k)}</td>)}</tr>)}
          <tr><td className="muted">Median of those shown</td>{PEER_COLS.map(([k]) => <td key={k} className="num muted">{k === "capUsd" ? "" : k.startsWith("ret") ? <Pct v={median(k)} /> : median(k) == null ? "—" : fmtNum(median(k), 1)}</td>)}</tr></tbody></table></div>
      <div className="small muted">Peers are classified by the same sector / industry group the rest of XRayDar uses. Market caps: rupees for India, dollars elsewhere. {TABLE_BASIS}</div>
    </div>
  );
}

function Technicals({ sec }) {
  const d = useData();
  const [ind] = useIndSettings();
  const [tf, setTf] = useState("D");
  const { data, loading } = useAsync(async () => { const [snap, inst] = await Promise.all([d.api.snapshot(sec.id), loadInstrument(d.api, { kind: "sec", id: sec.id }, d)]); return { snap, inst }; }, [sec.id]);
  const series = useMemo(() => {
    if (!data?.inst) return null;
    const b = aggregate({ ...data.inst, volume: data.inst.volume || data.inst.close.map(() => 0) }, tf);
    return { bars: b, price: [{ type: "candles", data: b.time.map((t, i) => ({ time: t, open: b.open[i], high: b.high[i], low: b.low[i], close: b.close[i] })), options: { upColor: ind.colors.up, downColor: ind.colors.down, borderVisible: false, wickUpColor: ind.colors.up, wickDownColor: ind.colors.down } },
      ...ind.lines.filter((l) => !l.off).map((l) => ({ type: "line", data: lineData(b.time, movingAverage(l.kind, b.close, l.n)), options: { color: l.color, lineWidth: 1, lastValueVisible: false, title: `${l.kind}${l.n}` } }))] };
  }, [data, tf, ind]);
  if (loading) return <Loading />;
  const sn = data?.snap?.snap;
  return (
    <div className="stack" style={{ gap: 8 }}>
      {series && <div className="card tight"><div className="row between" style={{ padding: "0 4px 4px" }}><span className="small muted">Candles with the moving-average groups chosen in Settings</span><Seg value={tf} options={[{ value: "D", label: "D" }, { value: "W", label: "W" }, { value: "M", label: "M" }]} onChange={setTf} /></div>
        <TvChart height={300} series={series.price} ohlcv={{ name: sec.symbol, tf, bars: series.bars }} legend /></div>}
      {!sn ? <div className="note">No stored technical analysis for this security yet.</div> : (
        <div className="grid g2">
          <div className="card"><h3>Where It Stands</h3>
            <div className="small">Stage: <Badge kind={STAGE_BADGE[sn.stage.id]}>{sn.stage.label}</Badge> · agreement <Badge kind={sn.agreement.includes("bull") ? "g" : sn.agreement.includes("bear") ? "r" : "a"}>{sn.agreement.replace("_", " ")}</Badge> ({sn.bullSignals.length} bullish, {sn.bearSignals.length} bearish)</div>
            <div className="small">Returns: 1M <Pct v={sn.ret["1M"]} /> · 3M <Pct v={sn.ret["3M"]} /> · 12M <Pct v={sn.ret["12M"]} /> · YTD <Pct v={sn.ret.YTD} /></div>
            <div className="small">52W high {fmtNum(sn.day.high52)} (<Pct v={sn.day.pctFromHigh52} />) · low {fmtNum(sn.day.low52)} · volume {sn.day.volRatio}× its 50-day average</div>
            <div className="small muted">As of {sn.asOf}</div></div>
          <div className="card"><h3>Timeframe States</h3>
            <table className="tbl"><thead><tr><th></th><th>Daily</th><th>Weekly</th><th>Monthly</th></tr></thead><tbody>
              {[["MMA", (t) => t?.mma], ["RSI (14)", (t) => t?.rsi], ["MACD", (t) => t?.macd], ["Consolidation", (t) => String(t?.consolidation)]].map(([l, fn]) => <tr key={l}><td className="muted">{l}</td>{["D", "W", "M"].map((k) => <td key={k}>{fn(sn.tf[k]) ?? "—"}</td>)}</tr>)}
            </tbody></table></div>
        </div>)}
      <div className="row wrap" style={{ gap: 6 }}>{[["RSIMMA", "RSIMMA"], ["RSIACC", "RSIACC"], ["RSCMMA", "RSCMMA"], ["RSCACC", "RSCACC"]].map(([l, m]) => <a key={l} className="btn sm" href={href(`screens/${m}/${encodeURIComponent(`s:${sec.id}`)}`)}>{l}</a>)}</div>
    </div>
  );
}
