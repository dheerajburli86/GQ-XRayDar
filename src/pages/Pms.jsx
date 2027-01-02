// PMS: the institutional view of the portfolios kept in the Portfolio manager (requirements document, 2026-12-09).
// Dashboard, performance, risk, holdings, exposure, attribution, limits, factsheet and portfolio comparison, on end-of-day
// closes, one portfolio or all of them consolidated. All maths: engine/pms.js (+ engine/portfolio.js). Read-only: trades are
// still entered in the Portfolio manager.
import { useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { PageHead, Select, Tabs, Seg, Kpi, Empty, Loading, ErrorBox, StockLink } from "../components/ui.jsx";
import { InstrumentPicker } from "../components/pickers.jsx";
import { TvChart, PALETTE } from "../components/TvChart.jsx";
import { usePersistent } from "../lib/storage.js";
import { encodeRef, decodeRef } from "../lib/instruments.js";
import { exportCsv } from "../lib/exporters.js";
import { usePmsData, stampCash } from "../lib/pmsData.js";
import { money } from "./Portfolio.jsx";
import { signClass } from "../lib/format.js";
import { capOf } from "../../engine/turnover.js";
import { majorCurrency } from "../../engine/fx.js";
import { allocation, concentration, rollingReturns, historyNeeded, monthlyTable, xirrSinceInception } from "../../engine/portfolio.js";
import { periodTable, calendarYears, monthStats, drawdownEpisodes, riskSuite, rollingRisk, returnHistogram, varTable, stressTable, liquidityProfile, checkPmsLimits, DEFAULT_LIMITS, pnlContribution, brinsonVsUniverse, PMS_VERSION } from "../../engine/pms.js";
import { useAsync } from "../lib/useAsync.js";
import { api, SERVER_ON } from "../lib/server.js";
import { indexKey, symbolKey } from "../../engine/indexWeights.js";
import { localToday as today } from "../lib/today.js";
import { Ic } from "../components/Ic.jsx";

const ALL = "__all__";
const BASES = ["INR", "USD", "EUR", "GBP", "JPY", "SGD", "AED", "HKD", "AUD", "CAD", "CHF"];
const pc = (v, d = 2) => (v == null || !Number.isFinite(v) ? "—" : `${v > 0 ? "+" : ""}${(v * 100).toFixed(d)}%`);
const pu = (v, d = 1) => (v == null || !Number.isFinite(v) ? "—" : `${(v * 100).toFixed(d)}%`);
const P = ({ v, d = 2 }) => <span className={signClass(v)}>{pc(v, d)}</span>;
const x2 = (v) => (v == null || !Number.isFinite(v) ? "—" : v.toFixed(2));
const sectorOf = (r) => r.sec?.sector || (r.sec?.assetClass === "Currency" ? "ETF" : "—");

const TABS = [["dash", "Dashboard"], ["perf", "Performance"], ["risk", "Risk"], ["hold", "Holdings"], ["expo", "Exposure & Liquidity"], ["attr", "Attribution"], ["limits", "Limits & Alerts"], ["report", "Factsheet"], ["cmp", "Compare"]];

export default function Pms() {
  const d = useData();
  const [pfs0] = usePersistent("portfolios", []);
  const pfs = useMemo(() => (Array.isArray(pfs0) ? pfs0 : []), [pfs0]);
  const [ui, setUi] = usePersistent("pms.ui", {});
  const u = ui || {};
  const set = (patch) => setUi({ ...u, ...patch });
  const sel = u.pf === ALL || pfs.some((p) => p.id === u.pf) ? u.pf : pfs.length > 1 ? ALL : pfs[0]?.id;
  const one = pfs.find((p) => p.id === sel) || null;
  const merged = useMemo(() => {
    if (sel === ALL) return { name: "All portfolios (consolidated)", txs: pfs.flatMap((p) => stampCash(p).map((t, i) => ({ ...t, id: `${p.id}:${t.id ?? i}` }))), base: u.base || pfs[0]?.base || "INR", benchmark: u.bench || pfs.find((p) => p.benchmark)?.benchmark || null };
    if (!one) return null;
    return { id: one.id, name: one.name, txs: stampCash(one), base: u.base || one.base || "INR", benchmark: u.bench || one.benchmark || null };
  }, [sel, one, pfs, u.base, u.bench]);
  const [asOf, setAsOf] = useState("");
  const tab = u.tab || "dash";
  const benchRef = merged?.benchmark ? decodeRef(merged.benchmark, d) : null;

  return (
    <div className="stack pms-page">
      <PageHead title="PMS" sub="Performance, risk, exposure, attribution, limits and factsheets for your portfolios, on end-of-day closes. Time-weighted returns are the main measure; trades are entered in the Portfolio manager.">
        <Select label="Fund / portfolio" value={sel || ""} options={[...(pfs.length > 1 ? [{ value: ALL, label: "All portfolios (consolidated)" }] : []), ...pfs.map((p) => ({ value: p.id, label: `${p.name} (${(p.txs || []).length} trades)` }))]} onChange={(v) => set({ pf: v })} />
        {merged && <Select label="Currency" value={merged.base} options={BASES} onChange={(v) => set({ base: v })} />}
        {merged && <span className="row" style={{ gap: 4 }}><span className="small muted">Benchmark</span><InstrumentPicker value={benchRef} onChange={(r) => set({ bench: encodeRef(r) })} placeholder="e.g. Nifty 500, S&P 500" width={190} />{u.bench && <button className="btn sm ghost" onClick={() => set({ bench: null })} title="Back to the portfolio's own benchmark">✕</button>}</span>}
        <label className="lbl-ctl">Valuation date<input type="date" value={asOf} max={today()} onChange={(e) => setAsOf(e.target.value)} /></label>
      </PageHead>
      {!merged ? (
        <Empty>No portfolios yet. Create one in Your Portfolio Manager (from trades or a broker file) and it appears here.</Empty>
      ) : (
        <>
          <Tabs value={tab} onChange={(v) => set({ tab: v })} tabs={TABS.map(([value, label]) => ({ value, label }))} />
          {tab === "cmp" ? <Compare pfs={pfs} base={merged.base} benchmark={merged.benchmark} asOf={asOf || null} d={d} /> : <Body key={`${sel}|${merged.base}`} pf={merged} d={d} asOf={asOf || null} tab={tab} />}
        </>
      )}
    </div>
  );
}

function summaryOf(m) {
  const { hist, bench, totals: t, openRows, base } = m;
  if (!hist?.dates.length) return null;
  const end = hist.dates.at(-1), pt = periodTable(hist.dates, hist.twr, bench ? bench.idx : null);
  const get = (l) => pt.find((r) => r.label === l);
  const rs = riskSuite(hist.ret.slice(1), bench ? bench.ret.slice(1) : null);
  const w = openRows.map((r) => r.weight || 0);
  return { end, base, value: t.value, ytd: get("Year to date")?.port, ytdB: get("Year to date")?.bench, excess: get("Year to date")?.excess, oneYear: get("1 year")?.port, sinceInception: get("Since inception")?.port, sinceB: get("Since inception")?.bench, xirr: xirrSinceInception(hist), vol: rs?.vol, sharpe: rs?.sharpe, maxDrawdown: rs?.maxDrawdown, beta: rs?.beta, trackingError: rs?.trackingError, holdings: openRows.length, cashW: t.cash != null && t.value ? t.cash / t.value : null, top1: Math.max(0, ...w), pt, rs };
}

function Body({ pf, d, asOf, tab }) {
  const m = usePmsData(pf, d, { asOf });
  const { hist, loading, error } = m;
  if (error) return <ErrorBox error={error} />;
  if (!pf.txs.length) return <Empty>This portfolio has no trades yet. Add them in Your Portfolio Manager.</Empty>;
  if (!hist || loading) return <Loading what="prices" />;
  if (!hist.dates.length) return <Empty>No history to show on this valuation date.</Empty>;
  const s = summaryOf(m);
  const props = { m, s, pf };
  return (
    <div className="stack">
      {(m.px?.fxMissing?.length > 0 || m.totals.missingPrice.length > 0) && <div className="note small">
        {m.px?.fxMissing?.length > 0 && <div>⚠ No exchange-rate history for {m.px.fxMissing.join(", ")}: those holdings are not converted.</div>}
        {m.totals.missingPrice.length > 0 && <div>⚠ No price for {m.totals.missingPrice.map((r) => m.rows.find((x) => x.ref === r)?.label || r).join(", ")}.</div>}
      </div>}
      {tab === "dash" && <Dashboard {...props} />}
      {tab === "perf" && <Performance {...props} />}
      {tab === "risk" && <Risk {...props} />}
      {tab === "hold" && <Holdings {...props} />}
      {tab === "expo" && <Exposure {...props} />}
      {tab === "attr" && <Attribution {...props} />}
      {tab === "limits" && <Limits {...props} />}
      {tab === "report" && <Factsheet {...props} />}
      <div className="small muted">Methodology v{PMS_VERSION}: time-weighted returns chain-linked daily with cash flows at the close; prices are end-of-day closes converted to {m.base} at each day's rate; transaction fees recorded in the trades are included, management and performance fees are not modelled; the benchmark is a price index (no dividends) unless you pick one named "Total Return". Valuation date {m.endDay}.</div>
    </div>
  );
}

// ---------------------------------------------------------------- Dashboard
function Dashboard({ m, s }) {
  const { hist, bench, base, totals: t, openRows } = m;
  const growth = useMemo(() => {
    const pf = { type: "custom", minMove: 0.01, formatter: (v) => v.toFixed(1) };
    const out = [{ id: "p", name: "Portfolio (growth of 100)", type: "line", data: hist.dates.map((d, i) => ({ time: d, value: hist.twr[i] * 100 })), options: { color: PALETTE[0], lineWidth: 3, priceFormat: pf } }];
    if (bench) out.push({ id: "b", name: `${bench.label} (growth of 100)`, type: "line", data: hist.dates.map((d, i) => (bench.idx[i] != null ? { time: d, value: bench.idx[i] * 100 } : null)).filter(Boolean), options: { color: "#64748b", lineWidth: 2, lineStyle: 2, priceFormat: pf } });
    return out;
  }, [hist, bench]);
  const top = [...openRows].sort((a, b) => (b.weight || 0) - (a.weight || 0)).slice(0, 10);
  const lim = useLimitStates(m, s);
  const breaches = lim.filter((x) => x.state === "breach").length, warns = lim.filter((x) => x.state === "warn").length;
  return (
    <div className="stack">
      <div className="kpis">
        <Kpi label={`NAV (${base})`} value={money(t.value, base)} sub={`as of ${s.end}`} />
        <Kpi label="Return, year to date" value={<P v={s.ytd} />} sub={bench ? `${bench.label}: ${pc(s.ytdB)}` : "pick a benchmark"} />
        <Kpi label="Active return, YTD" value={<P v={s.excess} />} sub="portfolio minus benchmark" />
        <Kpi label="Max drawdown" value={<P v={s.maxDrawdown} d={1} />} sub="whole history" />
        <Kpi label="Volatility (a year)" value={pu(s.vol)} />
        <Kpi label="Sharpe ratio" value={x2(s.sharpe)} sub="risk-free rate 0%" />
        <Kpi label="Invested / cash" value={s.cashW != null ? `${pu(1 - s.cashW)} / ${pu(s.cashW)}` : "100% / —"} sub={s.cashW == null ? "no cash entries in the trades" : ""} />
        <Kpi label="Holdings" value={String(s.holdings)} sub={`largest ${pu(s.top1)}`} />
        <Kpi label="Limits" value={breaches ? `${breaches} breach${breaches > 1 ? "es" : ""}` : warns ? `${warns} warning${warns > 1 ? "s" : ""}` : "All within"} cls={breaches ? "neg" : warns ? "" : "pos"} sub="see Limits & Alerts" />
      </div>
      <div className="card tight"><TvChart height={340} series={growth} legend hoverNames rangeKey={`dash|${hist.dates[0]}|${s.end}`} downloadName="pms_growth" /></div>
      <PeriodTable s={s} bench={bench} />
      <div className="card">
        <h3>Top 10 Holdings</h3>
        <table className="tbl"><thead><tr><th>Holding</th><th>Sector</th><th className="num">Weight</th><th className="num">Value</th><th className="num">Day</th><th className="num">Total P&L</th></tr></thead>
          <tbody>{top.map((r) => <tr key={r.ref}><td>{r.sec ? <StockLink sec={r.sec} /> : r.label}</td><td className="small">{sectorOf(r)}</td><td className="num">{pu(r.weight)}</td><td className="num mono">{money(r.mvBase, base)}</td><td className="num"><P v={r.dayPct} /></td><td className={`num mono ${signClass(r.totalBase)}`}>{money(r.totalBase, base)}</td></tr>)}</tbody></table>
      </div>
    </div>
  );
}

function PeriodTable({ s, bench }) {
  return (
    <div className="card">
      <h3>Performance by Period</h3>
      <table className="tbl"><thead><tr><th>Period</th><th className="num">Portfolio</th><th className="num">{bench ? bench.label : "Benchmark"}</th><th className="num">Excess return</th></tr></thead>
        <tbody>{s.pt.map((r) => <tr key={r.label}><td>{r.label}{r.label === "Since inception" && r.cagr != null ? <span className="small muted"> · {pc(r.cagr, 1)} a year</span> : ""}</td><td className="num"><P v={r.port} /></td><td className="num"><P v={r.bench} /></td><td className="num"><P v={r.excess} /></td></tr>)}</tbody></table>
      <div className="small muted">Periods up to 1 year are cumulative; 3 and 5 years are annualised (CAGR). A period longer than the history is left empty.</div>
    </div>
  );
}

// ---------------------------------------------------------------- Performance
function Performance({ m, s }) {
  const { hist, bench, base } = m;
  const [view, setView] = useState("growth");
  const [yrs, setYrs] = useState(1);
  const dates = hist.dates;
  const cy = useMemo(() => calendarYears(dates, hist.twr, bench ? bench.idx : null), [hist, bench, dates]);
  const ms = useMemo(() => monthStats(dates, hist.twr), [hist, dates]);
  const months = useMemo(() => monthlyTable(dates, hist.twr), [hist, dates]);
  const roll = useMemo(() => [1, 3, 5].map((y) => ({ y, r: rollingReturns(dates, hist.twr, y, { windowYears: 30, bench: bench ? bench.idx : null }) })), [hist, bench, dates]);
  const series = useMemo(() => {
    const pf = (f) => ({ type: "custom", minMove: 0.01, formatter: f });
    const pct = pf((v) => `${v > 0 ? "+" : ""}${v.toFixed(1)}%`);
    const line = (id, name, data, color, extra = {}) => ({ id, name, type: "line", data, options: { color, lineWidth: 2, priceFormat: pct, ...extra } });
    if (view === "growth") return [line("p", "Portfolio (growth of 100)", dates.map((t, i) => ({ time: t, value: hist.twr[i] * 100 })), PALETTE[0], { lineWidth: 3, priceFormat: pf((v) => v.toFixed(1)) }), ...(bench ? [line("b", `${bench.label}`, dates.map((t, i) => (bench.idx[i] != null ? { time: t, value: bench.idx[i] * 100 } : null)).filter(Boolean), "#64748b", { lineStyle: 2, priceFormat: pf((v) => v.toFixed(1)) })] : [])];
    if (view === "cum") return [line("p", "Portfolio", dates.map((t, i) => ({ time: t, value: (hist.twr[i] - 1) * 100 })), PALETTE[0], { lineWidth: 3 }), ...(bench ? [line("b", bench.label, dates.map((t, i) => (bench.idx[i] != null ? { time: t, value: (bench.idx[i] - 1) * 100 } : null)).filter(Boolean), "#64748b", { lineStyle: 2 })] : [])];
    if (view === "rel") return bench ? [line("r", "Portfolio minus benchmark (cumulative, points)", dates.map((t, i) => (bench.idx[i] != null ? { time: t, value: (hist.twr[i] - bench.idx[i]) * 100 } : null)).filter(Boolean), PALETTE[0], { lineWidth: 3 })] : [];
    if (view === "dd") { let pk = 0; return [{ id: "dd", name: "Drawdown", type: "area", data: dates.map((t, i) => { pk = Math.max(pk, hist.twr[i]); return { time: t, value: (hist.twr[i] / pk - 1) * 100 }; }), options: { lineColor: "#dc2626", topColor: "rgba(220,38,38,0.05)", bottomColor: "rgba(220,38,38,0.35)", lineWidth: 2, priceFormat: pct } }]; }
    if (view === "monthly") return [{ id: "m", name: "Monthly return", type: "histogram", data: ms.months.map((x) => ({ time: `${x.month}-28`, value: x.r * 100, color: x.r >= 0 ? "#16a34a" : "#dc2626" })), options: { priceFormat: pct } }];
    if (view === "year") return [{ id: "y", name: "Calendar-year return", type: "histogram", data: [...cy.rows].reverse().map((x) => ({ time: `${x.year}-12-28`, value: x.port * 100, color: x.port >= 0 ? "#16a34a" : "#dc2626" })), options: { priceFormat: pct } }];
    if (view === "daily") return [{ id: "d", name: "Daily return", type: "histogram", data: dates.map((t, i) => ({ time: t, value: hist.ret[i] * 100, color: hist.ret[i] >= 0 ? "#16a34a" : "#dc2626" })), options: { priceFormat: pct } }];
    if (view === "roll") { const r = roll.find((x) => x.y === yrs).r; return [line("a", `${yrs}-year rolling return, a year`, r.points.map((p) => ({ time: p.date, value: p.value * 100 })), PALETTE[0], { lineWidth: 3 }), ...(r.points.some((p) => p.bench != null) ? [line("b", `${bench.label}`, r.points.filter((p) => p.bench != null).map((p) => ({ time: p.date, value: p.bench * 100 })), "#64748b", { lineStyle: 2 })] : [])]; }
    return [];
  }, [view, hist, bench, ms, cy, roll, yrs, dates]);
  const noRoll = view === "roll" && !series[0]?.data.length;
  const note = view === "rel" && !bench ? "Pick a benchmark above to see relative performance." : noRoll ? `Not enough history for ${yrs}-year rolling returns yet.` : "";
  return (
    <div className="stack">
      <div className="card tight">
        <div className="row between wrap" style={{ padding: "2px 6px 6px" }}>
          <Seg value={view} onChange={setView} options={[["growth", "Growth of 100"], ["cum", "Cumulative %"], ["monthly", "Monthly"], ["roll", "Rolling"], ["dd", "Drawdown"], ["rel", "Relative"], ["year", "Calendar year"], ["daily", "Daily"]].map(([value, label]) => ({ value, label }))} />
          {view === "roll" && <Seg value={yrs} onChange={setYrs} options={[1, 3, 5].map((y) => ({ value: y, label: `${y}Y` }))} />}
        </div>
        {note ? <div className="note small">{note}</div> : <TvChart height={340} series={series} legend hoverNames rangeKey={`pf|${view}|${yrs}|${dates[0]}|${s.end}`} downloadName={`pms_${view}`} />}
      </div>
      <PeriodTable s={s} bench={bench} />
      <div className="card">
        <h3>Calendar-Year Performance</h3>
        <table className="tbl"><thead><tr><th>Year</th><th className="num">Portfolio</th><th className="num">{bench ? bench.label : "Benchmark"}</th><th className="num">Excess</th></tr></thead>
          <tbody>{cy.rows.map((r) => <tr key={r.year}><td>{r.year}{r.partial ? <span className="small muted"> · part year</span> : ""}</td><td className="num"><P v={r.port} /></td><td className="num"><P v={r.bench} /></td><td className="num"><P v={r.excess} /></td></tr>)}</tbody></table>
        {cy.stats && cy.stats.outperform + cy.stats.underperform > 0 && <div className="small" style={{ marginTop: 6 }}>Beat the benchmark in <b>{cy.stats.outperform}</b> of {cy.stats.outperform + cy.stats.underperform} years ({pu(cy.stats.hitRate, 0)}); average excess {pc(cy.stats.avgExcess)}; best year {cy.stats.best.year} ({pc(cy.stats.best.port, 1)}), worst {cy.stats.worst.year} ({pc(cy.stats.worst.port, 1)}).</div>}
      </div>
      {ms && <div className="kpis"><Kpi label="Best month" value={<P v={ms.best.r} d={1} />} sub={ms.best.month} /><Kpi label="Worst month" value={<P v={ms.worst.r} d={1} />} sub={ms.worst.month} /><Kpi label="Positive months" value={pu(ms.positive, 0)} sub={`of ${ms.count}`} /><Kpi label="Average month" value={<P v={ms.average} />} /></div>}
      <div className="card">
        <h3>Rolling Returns (a year)</h3>
        <table className="tbl"><thead><tr><th>Window</th><th className="num">Average</th><th className="num">Median</th><th className="num">Lowest</th><th className="num">Highest</th><th className="num">Positive</th><th className="num">Beat benchmark</th></tr></thead>
          <tbody>{roll.map(({ y, r }) => <tr key={y}><td>{y} year{y > 1 ? "s" : ""}</td>{r.summary ? <><td className="num"><P v={r.summary.mean} d={1} /></td><td className="num"><P v={r.summary.median} d={1} /></td><td className="num"><P v={r.summary.min} d={1} /></td><td className="num"><P v={r.summary.max} d={1} /></td><td className="num">{pu(r.summary.positive, 0)}</td><td className="num">{r.summary.beat != null ? pu(r.summary.beat, 0) : "—"}</td></> : <td colSpan={6} className="muted small">not enough history yet</td>}</tr>)}</tbody></table>
      </div>
      <div className="card">
        <h3>Monthly Returns ({({ INR: "₹", USD: "$", EUR: "€", GBP: "£", JPY: "¥" })[base] || base})</h3>
        <div className="scroll-x"><table className="tbl monthly"><thead><tr><th>Year</th>{["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].map((x) => <th key={x} className="num">{x}</th>)}<th className="num">Year</th></tr></thead>
          <tbody>{months.map((y) => <tr key={y.year}><td><b>{y.year}</b></td>{y.months.map((v, i) => <td key={i} className="num" style={{ background: v == null ? "" : v >= 0 ? `rgba(22,163,74,${Math.min(0.55, Math.abs(v) * 6)})` : `rgba(220,38,38,${Math.min(0.55, Math.abs(v) * 6)})` }}>{v == null ? "" : (v * 100).toFixed(1)}</td>)}<td className="num"><b>{(y.total * 100).toFixed(1)}</b></td></tr>)}</tbody></table></div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Risk
function Risk({ m }) {
  const { hist, bench, base, totals: t, rows } = m;
  const [win, setWin] = useState("All");
  const [rf, setRf] = useState(0);
  const [rw, setRw] = useState(63);
  const n = hist.dates.length;
  const from = win === "All" ? 1 : Math.max(1, n - (win === "1Y" ? 252 : 756));
  const ret = useMemo(() => hist.ret.slice(from), [hist, from]), bret = useMemo(() => (bench ? bench.ret.slice(from) : null), [bench, from]);
  const rs = useMemo(() => riskSuite(ret, bret, { rf: (+rf || 0) / 100 }), [ret, bret, rf]);
  const eps = useMemo(() => drawdownEpisodes(hist.dates, hist.twr), [hist]);
  const rr = useMemo(() => rollingRisk(hist.dates.slice(from), ret, bret, { window: rw }), [hist, from, ret, bret, rw]);
  const hg = useMemo(() => returnHistogram(ret), [ret]);
  const vt = useMemo(() => varTable(ret, t.value), [ret, t.value]);
  const st = useMemo(() => stressTable(ret, rs?.beta, t.value), [ret, rs, t.value]);
  if (!rs) { const h = historyNeeded(hist.dates, 20); return <div className="note"><b>Risk figures start after about 20–30 trading days.</b> This portfolio has {h.have} day{h.have === 1 ? "" : "s"} of returns{h.more ? `; about ${h.more} more are needed` : "; choose All above"}.</div>; }
  const line = (id, name, key, color, fmt) => ({ id, name, type: "line", data: rr.filter((x) => x[key] != null).map((x) => ({ time: x.date, value: key === "beta" ? x[key] : x[key] * 100 })), options: { color, lineWidth: 2, priceFormat: { type: "custom", minMove: 0.01, formatter: fmt } } });
  const maxBin = hg ? Math.max(...hg.bins.map((b) => b.n)) : 1;
  const metric = (label, v, hint) => <tr key={label}><td>{label}</td><td className="num mono">{v}</td><td className="small muted">{hint}</td></tr>;
  return (
    <div className="stack">
      <div className="row wrap"><Seg value={win} onChange={setWin} options={["1Y", "3Y", "All"]} /><label className="lbl-ctl">Risk-free rate % (your assumption)<input type="number" step="0.1" value={rf} onChange={(e) => setRf(e.target.value)} style={{ width: 70 }} /></label></div>
      {!bench && <div className="note small">Pick a benchmark above to see beta, alpha, tracking error and information ratio.</div>}
      <div className="grid g2">
        <div className="card"><h3>Market Risk</h3><table className="tbl"><tbody>
          {metric("Volatility (a year)", pu(rs.vol), "how much returns vary")}
          {metric("Standard deviation (daily)", pu(rs.stdev, 2), "")}
          {metric("Sharpe ratio", x2(rs.sharpe), "return above the risk-free rate per unit of risk")}
          {metric("Sortino ratio", x2(rs.sortino), "same, counting only downside")}
          {rs.beta != null && metric("Beta", x2(rs.beta), "move per 1% move of the benchmark")}
          {rs.beta != null && metric("Alpha (a year)", pc(rs.alpha, 1), "return minus benchmark return")}
          {rs.beta != null && metric("Jensen's alpha", pc(rs.jensen, 1), "return beyond what beta explains")}
          {rs.beta != null && metric("Treynor ratio", x2(rs.treynor), "excess return per unit of beta")}
          {rs.beta != null && metric("Tracking error", pu(rs.trackingError), "volatility of the difference to the benchmark")}
          {rs.beta != null && metric("Information ratio", x2(rs.infoRatio), "active return per unit of tracking error")}
          {rs.beta != null && metric("Correlation / R²", `${x2(rs.correlation)} / ${x2(rs.rSquared)}`, "share of movement explained by the benchmark")}
          {rs.upCapture != null && metric("Up / down capture", `${pu(rs.upCapture, 0)} / ${pu(rs.downCapture, 0)}`, "of the benchmark's up and down days")}
        </tbody></table></div>
        <div className="card"><h3>Drawdown & Downside</h3><table className="tbl"><tbody>
          {metric("Maximum drawdown", pc(rs.maxDrawdown, 1), "largest peak-to-trough fall")}
          {metric("Current drawdown", pc(rs.currentDrawdown, 1), "below the previous high today")}
          {metric("Average drawdown", pc(rs.avgDrawdown, 1), "")}
          {metric("Downside deviation", pu(rs.downsideDeviation), "volatility of returns below the risk-free rate")}
          {metric("Ulcer index", pu(rs.ulcer), "depth and persistence of drawdowns")}
          {metric("Pain index", pu(rs.pain), "average drawdown")}
          {metric("Calmar ratio", x2(rs.calmar), "yearly return ÷ worst drawdown")}
          {metric("Gain-to-pain", x2(rs.gainToPain), "sum of returns ÷ sum of losses")}
          {metric("Best / worst day", `${pc(rs.best)} / ${pc(rs.worst)}`, `${pu(rs.positive, 0)} of days up`)}
        </tbody></table></div>
      </div>
      <div className="card"><h3>Drawdown Episodes</h3>
        {!eps.length ? <div className="small muted">No falls of any size yet.</div> : <table className="tbl"><thead><tr><th>Peak</th><th>Trough</th><th className="num">Depth</th><th className="num">Length (days)</th><th>Recovered</th><th className="num">Recovery (days)</th></tr></thead>
          <tbody>{eps.slice(0, 8).map((e) => <tr key={e.peakDate}><td>{e.peakDate}</td><td>{e.troughDate}</td><td className="num"><P v={e.depth} d={1} /></td><td className="num">{e.days}</td><td>{e.recoveredOn || <span className="neg">not yet</span>}</td><td className="num">{e.recoveryDays ?? "—"}</td></tr>)}</tbody></table>}
      </div>
      <div className="card tight">
        <div className="row between wrap" style={{ padding: "2px 6px 6px" }}><b>Rolling volatility{bench ? ", beta and tracking error" : ""}</b><Seg value={rw} onChange={setRw} options={[{ value: 21, label: "1M" }, { value: 63, label: "3M" }, { value: 126, label: "6M" }]} /></div>
        {rr.length ? <><TvChart height={230} series={[line("v", "Volatility (a year, %)", "vol", PALETTE[0], (v) => `${v.toFixed(1)}%`), ...(bench ? [line("t", "Tracking error (%)", "te", "#f59e0b", (v) => `${v.toFixed(1)}%`)] : [])]} legend hoverNames rangeKey={`rv|${rw}|${win}`} downloadName="pms_rolling_risk" />
          {bench && <TvChart height={190} series={[line("b", "Beta", "beta", "#7c3aed", (v) => v.toFixed(2))]} legend hoverNames rangeKey={`rb|${rw}|${win}`} downloadName="pms_rolling_beta" />}</> : <div className="small muted" style={{ padding: 8 }}>Not enough history for this window.</div>}
      </div>
      {hg && <div className="card"><h3>Return Distribution (Daily)</h3>
        <div className="row" style={{ alignItems: "flex-end", gap: 2, height: 120, flexWrap: "nowrap" }}>{hg.bins.map((b, i) => <div key={i} title={`${pc(b.from)} to ${pc(b.to)}: ${b.n} days`} style={{ flex: 1, height: `${(b.n / maxBin) * 100}%`, minHeight: 1, background: b.to <= 0 ? "#dc2626" : b.from >= 0 ? "#16a34a" : "#64748b", borderRadius: 2 }} />)}</div>
        <div className="small muted">Average {pc(hg.mean, 3)} a day, standard deviation {pu(hg.sd, 2)}, skew {x2(hg.skew)}, excess kurtosis {x2(hg.kurt)} (above 0 = more extreme days than a bell curve).</div></div>}
      {vt && <div className="card"><h3>Value at Risk and Expected Shortfall</h3>
        <table className="tbl"><thead><tr><th>Confidence</th><th>Horizon</th><th className="num">Historical VaR</th><th className="num">Parametric VaR</th><th className="num">Expected shortfall</th><th className="num">Historical VaR ({base})</th></tr></thead>
          <tbody>{vt.rows.map((r) => <tr key={`${r.conf}${r.horizon}`}><td>{pu(r.conf, 0)}</td><td>{r.horizon} day{r.horizon > 1 ? "s" : ""}</td><td className="num">{pu(r.hist, 2)}</td><td className="num">{pu(r.parametric, 2)}</td><td className="num">{pu(r.es, 2)}</td><td className="num mono">{money(r.histAmt, base)}</td></tr>)}</tbody></table>
        <div className="small muted">Losses as a share of today's value, from {vt.observations} daily returns. Multi-day figures scale the 1-day figure by the square root of time. A past-data estimate, not a limit on what can be lost.</div></div>}
      <div className="card"><h3>Stress and Scenarios</h3>
        <div className="grid g2">
          <div><b className="small">Market falls (impact = move × beta {x2(rs.beta)})</b>{!st.market.length ? <div className="small muted">Needs a benchmark.</div> : <table className="tbl"><tbody>{st.market.map((r) => <tr key={r.shock}><td>Market {pc(r.shock, 0)}</td><td className="num"><P v={r.impact} d={1} /></td><td className="num mono">{money(r.amount, base)}</td></tr>)}</tbody></table>}</div>
          <div><b className="small">The portfolio's own worst days, replayed on today's value</b><table className="tbl"><tbody>{st.replay.map((r) => <tr key={r.label}><td>{r.label}</td><td className="num"><P v={r.impact} d={1} /></td><td className="num mono">{money(r.amount, base)}</td></tr>)}</tbody></table></div>
        </div>
        <div className="small muted">Simple scenarios using one beta; they do not model sector or currency shocks.</div></div>
      <div className="small muted">{rows.length} positions in the history.</div>
    </div>
  );
}

// ---------------------------------------------------------------- Holdings
function Holdings({ m }) {
  const { openRows, base, totals: t } = m;
  const [by, setBy] = useState("weight");
  const rows = [...openRows].sort((a, b) => (by === "pnl" ? (b.totalBase || 0) - (a.totalBase || 0) : by === "day" ? (b.dayPct || -9) - (a.dayPct || -9) : (b.weight || 0) - (a.weight || 0)));
  return (
    <div className="card">
      <div className="row between wrap"><h3>Holdings ({rows.length})</h3><div className="row"><Seg value={by} onChange={setBy} options={[{ value: "weight", label: "By weight" }, { value: "pnl", label: "By P&L" }, { value: "day", label: "By day move" }]} /><button className="btn sm" onClick={() => exportCsv(`pms_holdings_${m.endDay}`, ["Holding", "Sector", "Country", "Qty", "Avg cost", "Price", "Value", "Weight", "Unrealised", "Realised", "Dividends", "Total P&L"], rows.map((r) => [r.label, sectorOf(r), r.sec?.country || "", r.qty, r.avgCost, r.price, r.mvBase, r.weight, r.unrealBase, r.realisedBase, r.divBase, r.totalBase]))}><Ic n="down" /> CSV</button></div></div>
      <div className="scroll-x"><table className="tbl"><thead><tr><th>Holding</th><th>Sector</th><th>Country</th><th className="num">Qty</th><th className="num">Avg cost</th><th className="num">Price</th><th className="num">Value</th><th className="num">Weight</th><th className="num">Day</th><th className="num">Unrealised</th><th className="num">Total P&L</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.ref}><td>{r.sec ? <StockLink sec={r.sec} /> : r.label}</td><td className="small">{sectorOf(r)}</td><td className="small">{r.sec?.country || "—"}</td><td className="num mono">{r.qty}</td><td className="num mono">{r.avgCost != null ? r.avgCost.toFixed(2) : "—"}</td><td className="num mono">{r.price != null ? r.price.toFixed(2) : "—"}</td><td className="num mono">{money(r.mvBase, base)}</td><td className="num">{pu(r.weight)}</td><td className="num"><P v={r.dayPct} /></td><td className={`num mono ${signClass(r.unrealBase)}`}>{money(r.unrealBase, base)}</td><td className={`num mono ${signClass(r.totalBase)}`}>{money(r.totalBase, base)}</td></tr>)}</tbody>
        <tfoot><tr><td colSpan={6}><b>Total</b>{t.cash != null ? ` (cash ${money(t.cash, base)})` : ""}</td><td className="num mono"><b>{money(t.marketValue, base)}</b></td><td className="num">100%</td><td></td><td className={`num mono ${signClass(t.unrealised)}`}>{money(t.unrealised, base)}</td><td className={`num mono ${signClass(t.totalPnl)}`}>{money(t.totalPnl, base)}</td></tr></tfoot></table></div>
    </div>
  );
}

// ---------------------------------------------------------------- Exposure & liquidity
function Exposure({ m }) {
  const { openRows, base, fxAt } = m;
  const [part, setPart] = useState(0.2);
  const views = [["Sector", sectorOf], ["Industry group", (r) => r.sec?.industryGroup], ["Country", (r) => r.sec?.country], ["Currency", (r) => r.currency && majorCurrency(r.currency).major], ["Market-cap size", (r) => r.sec?.capSegment], ["Asset class", (r) => r.sec?.assetClass]];
  const w = openRows.map((r) => r.weight || 0);
  const c = concentration(w), top10 = [...w].sort((a, b) => b - a).slice(0, 10).reduce((a, b) => a + b, 0);
  const usdPerBase = 1 / (fxAt("USD", m.endDay) || 1);
  const liq = useMemo(() => liquidityProfile(openRows, { turnoverOf: (r) => r.sec?.turnoverUsd || 0, usdOf: (v) => v * usdPerBase, participation: part }), [openRows, part, usdPerBase]);
  return (
    <div className="stack">
      <div className="kpis"><Kpi label="Largest holding" value={pu(c.top1)} /><Kpi label="Top 5" value={pu(c.top5, 0)} /><Kpi label="Top 10" value={pu(top10, 0)} /><Kpi label="Concentration (HHI)" value={c.hhi != null ? c.hhi.toFixed(3) : "—"} sub="1 = one holding" /><Kpi label="Effective holdings" value={c.effective != null ? c.effective.toFixed(1) : "—"} sub={`of ${openRows.length}`} /></div>
      <div className="grid g3">{views.map(([title, f]) => <div key={title} className="card"><h3>{title}</h3>
        {allocation(openRows, f).map((x) => <div key={x.key} className="row" style={{ gap: 6, flexWrap: "nowrap" }}><span className="small" style={{ width: 130, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={x.key}>{x.key}</span><span className="bar-track"><span className="bar-fill pos" style={{ width: `${x.weight * 100}%` }} /></span><span className="mono small" style={{ width: 54, textAlign: "right" }}>{pu(x.weight)}</span><span className="mono small muted" style={{ width: 100, textAlign: "right" }}>{money(x.value, base)}</span></div>)}</div>)}</div>
      <div className="card">
        <div className="row between wrap"><h3>Liquidity</h3><label className="lbl-ctl">Share of daily traded value you could take<select value={part} onChange={(e) => setPart(+e.target.value)}>{[0.1, 0.2, 0.25, 0.33].map((v) => <option key={v} value={v}>{v * 100}%</option>)}</select></label></div>
        <div className="kpis"><Kpi label="Sellable in 1 day" value={pu(liq.within1, 0)} /><Kpi label="Within 5 days" value={pu(liq.within5, 0)} /><Kpi label="Within 20 days" value={pu(liq.within20, 0)} /><Kpi label="Weighted days to sell" value={liq.weightedDays != null ? liq.weightedDays.toFixed(1) : "—"} /><Kpi label="No traded-value data" value={pu(liq.unknown, 0)} sub="of the portfolio" /></div>
        <table className="tbl"><thead><tr><th>Holding</th><th className="num">Weight</th><th className="num">Value (USD)</th><th className="num">Median daily traded (USD)</th><th className="num">Days to sell</th></tr></thead>
          <tbody>{liq.items.slice(0, 15).map((i) => <tr key={i.ref}><td>{i.label}</td><td className="num">{pu(i.weight)}</td><td className="num mono">{i.mvUsd != null ? Math.round(i.mvUsd).toLocaleString("en-US") : "—"}</td><td className="num mono">{i.turnoverUsd ? Math.round(i.turnoverUsd).toLocaleString("en-US") : "—"}</td><td className="num mono">{i.days != null ? i.days.toFixed(2) : "—"}</td></tr>)}</tbody></table>
        <div className="small muted">Days to sell = position value ÷ (share of the stock's median daily traded value over 60 sessions). Funds and indices have no traded-value figure here.</div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Attribution
function Attribution({ m }) {
  const { rows, base } = m;
  const [by, setBy] = useState("sector");
  const keyOf = by === "sector" ? sectorOf : by === "country" ? (r) => r.sec?.country : (r) => r.currency && majorCurrency(r.currency).major;
  const c = useMemo(() => pnlContribution(rows, keyOf), [rows, by]); // eslint-disable-line react-hooks/exhaustive-deps
  const maxAbs = Math.max(1, ...c.lines.map((l) => Math.abs(l.pnl)), ...c.groups.map((g) => Math.abs(g.pnl)));
  const bar = (l, key, label) => <div key={key} className="row" style={{ gap: 6, flexWrap: "nowrap" }}><span className="small" style={{ width: 130, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</span><span className="bar-track"><span className={`bar-fill ${l.pnl >= 0 ? "pos" : "neg"}`} style={{ width: `${(Math.abs(l.pnl) / maxAbs) * 100}%` }} /></span><span className={`mono small ${signClass(l.pnl)}`} style={{ width: 110, textAlign: "right" }}>{money(l.pnl, base)}</span><span className="mono small muted" style={{ width: 54, textAlign: "right" }}>{l.share != null ? pu(l.share, 0) : "—"}</span></div>;
  return (
    <div className="stack">
      <div className="note small"><b>Contribution of profit.</b> Each line's total P&L (unrealised + realised + dividends) as a share of the portfolio's total P&L, in {base}, since the first trade. The split into sector choice and stock choice is below.</div>
      <div className="grid g2">
        <div className="card"><div className="row between"><h3>By Group</h3><Seg value={by} onChange={setBy} options={[{ value: "sector", label: "Sector" }, { value: "country", label: "Country" }, { value: "currency", label: "Currency" }]} /></div>{c.groups.map((g) => bar(g, g.key, g.key))}</div>
        <div className="card"><h3>By Holding</h3>{c.lines.filter((l) => l.pnl !== 0).map((l) => bar(l, l.ref, l.label))}</div>
      </div>
      <BrinsonCard m={m} />
    </div>
  );
}

function BrinsonCard({ m }) {
  const d = useData();
  const { openRows } = m;
  const countries = useMemo(() => { const c = new Map(); for (const r of openRows) if (r.sec?.country) c.set(r.sec.country, (c.get(r.sec.country) || 0) + (r.weight || 0)); return [...c.entries()].sort((a, b) => b[1] - a[1]).map((x) => x[0]); }, [openRows]);
  const [country, setCountry] = useState("");
  const [per, setPer] = useState("ret12M");
  const ctry = country || countries[0] || "";
  const [idx, setIdx] = useState("Nifty 500");
  const { data: wl } = useAsync(() => (SERVER_ON && ctry === "India" ? api("GET", "/api/index-weights").catch(() => null) : null), [ctry]);
  const names = useMemo(() => (wl?.indices || []).map((x) => x.index_name), [wl]), official = ctry === "India" && idx ? names.find((n) => indexKey(n) === indexKey(idx)) || null : null;
  const { data: ow } = useAsync(() => (official ? api("GET", `/api/index-weights?index=${encodeURIComponent(official)}`).catch(() => null) : null), [official]);
  const asOf = official && ow?.rows?.length ? ow.rows[0].d : null;
  const res = useMemo(() => {
    if (!ctry) return null;
    const hold = openRows.filter((r) => r.sec?.country === ctry && r.sec?.id != null).map((r) => ({ sector: sectorOf(r), weight: r.weight, ret: (d.rowById.get(r.sec.id)?.flat?.[per] ?? NaN) / 100 }));
    const uni = d.rows.filter((r) => r.sec?.country === ctry && r.sec?.assetClass === "Stock" && r.sec?.sector).map((r) => ({ sector: r.sec.sector, cap: capOf(r.sec), ret: (r.flat?.[per] ?? NaN) / 100 }));
    if (asOf) { const w = new Map(ow.rows.map((r) => [symbolKey(r.symbol), r.weight])), base = symbolKey; return brinsonVsUniverse(hold, d.rows.filter((r) => r.sec?.country === "India" && r.sec.assetClass === "Stock" && r.sec.sector && w.has(base(r.sec.symbol))).map((r) => ({ sector: r.sec.sector, cap: w.get(base(r.sec.symbol)), ret: (r.flat?.[per] ?? NaN) / 100 }))); }
    return brinsonVsUniverse(hold, uni);
  }, [openRows, d, ctry, per, asOf, ow]);
  const pp = (v) => `${(v * 100).toFixed(2)}%`;
  return (
    <div className="card"><div className="row between wrap"><h3>Against The Market, By Sector</h3>
      <div className="row"><Select label="Market" value={ctry} options={countries.map((c) => ({ value: c, label: c }))} onChange={setCountry} />{names.length > 0 && <Select label="Against" value={official || ""} options={names} allowEmpty="Whole market" onChange={(v) => setIdx(v || "")} />}
        <Seg value={per} onChange={setPer} options={[{ value: "ret1M", label: "1M" }, { value: "ret3M", label: "3M" }, { value: "ret6M", label: "6M" }, { value: "ret12M", label: "1Y" }]} /></div></div>
      {!res ? <Empty>No holdings with a price return and sector in this market.</Empty> : <>
        <div className="row wrap" style={{ gap: 18 }}>
          <Kpi label="Portfolio" value={pp(res.portfolio)} /><Kpi label={asOf ? official : "Market (cap-weighted)"} value={pp(res.benchmark)} /><Kpi label="Difference" value={pp(res.active)} />
          <Kpi label="Sector allocation" value={pp(res.allocation)} /><Kpi label="Stock selection" value={pp(res.selection)} /><Kpi label="Interaction" value={pp(res.interaction)} />
        </div>
        <div className="table-wrap"><table className="tbl"><thead><tr><th>Sector</th><th className="num">Portfolio weight</th><th className="num">Market weight</th><th className="num">Portfolio return</th><th className="num">Market return</th><th className="num">Allocation</th><th className="num">Selection</th><th className="num">Interaction</th></tr></thead>
          <tbody>{res.rows.map((r) => <tr key={r.key}><td>{r.key}</td><td className="num">{pu(r.wp)}</td><td className="num">{pu(r.wb)}</td><td className="num">{r.wp > 0 ? pp(r.rp) : "—"}</td><td className="num">{r.wb > 0 ? pp(r.rb) : "—"}</td><td className="num mono">{pp(r.allocation)}</td><td className="num mono">{pp(r.selection)}</td><td className="num mono">{pp(r.interaction)}</td></tr>)}</tbody></table></div>
        <div className="small muted">{asOf ? `The benchmark is ${official} with company weights at ${asOf} (${ow.rows[0].kind === "official" || !ow.rows[0].source ? "NSE Indices' own" : ow.rows[0].source.replace(/^Holdings/, "from the holdings")}; ${res.universe} companies found), grouped into our sectors.` : `The market here is every stock of ${ctry} held in XRayDar, weighted by market cap (${res.universe} stocks), not an official index.`} Holdings are taken at today's weights and held for the whole period (buy-and-hold), price returns only, no dividends; it is an approximation, not your actual time-weighted result. {res.notHeld.length > 0 && `Sectors you do not hold: ${res.notHeld.join(", ")}. `}{res.notInUniverse.length > 0 && `Held sectors the market list does not have: ${res.notInUniverse.join(", ")}.`}</div></>}
    </div>
  );
}

// ---------------------------------------------------------------- Limits
function useLimitStates(m, s) {
  const [lim] = usePersistent("pms.limits", DEFAULT_LIMITS);
  const l = { ...DEFAULT_LIMITS, ...(lim || {}) };
  const sectors = allocation(m.openRows, sectorOf).map((x) => x.weight);
  const { openRows, fxAt, endDay } = m;
  const liq = useMemo(() => liquidityProfile(openRows, { turnoverOf: (r) => r.sec?.turnoverUsd || 0, usdOf: (v) => v / (fxAt("USD", endDay) || 1), participation: 0.2 }), [openRows, fxAt, endDay]);
  const maxDays = Math.max(0, ...liq.items.map((i) => i.days ?? 0)) || null;
  return checkPmsLimits({ weights: m.openRows.map((r) => r.weight || 0), sectorWeights: sectors, cashWeight: s.cashW, holdings: m.openRows.length, drawdown: s.rs?.currentDrawdown, vol: s.vol, te: s.trackingError, illiquidDays: maxDays }, l);
}
function Limits({ m, s, pf }) {
  const [lim, setLim] = usePersistent("pms.limits", DEFAULT_LIMITS);
  const [rules, setRules] = usePersistent("alerts.rules", []);
  const myRule = pf?.id ? (rules || []).find((r) => r.kind === "pmslimit" && r.portfolioId === pf.id) : null;
  const toggleAlert = () => setRules((cur) => {
    const list = Array.isArray(cur) ? cur : [];
    if (list.some((r) => r.kind === "pmslimit" && r.portfolioId === pf.id)) return list.filter((r) => !(r.kind === "pmslimit" && r.portfolioId === pf.id));
    return [...list, { id: `pms-${pf.id}`, kind: "pmslimit", portfolioId: pf.id, enabled: true, priority: "high", name: `PMS limits: ${pf.name}` }];
  });
  const l = { ...DEFAULT_LIMITS, ...(lim || {}) };
  const res = useLimitStates(m, s);
  const FIELDS = [["maxPosition", "Largest single holding (%)", 100], ["maxTop5", "Top 5 holdings together (%)", 100], ["maxSector", "Largest sector (%)", 100], ["minHoldings", "Minimum number of holdings", 1], ["maxCash", "Cash (%)", 100], ["maxDrawdown", "Drawdown (%)", 100], ["maxVol", "Volatility, a year (%)", 100], ["maxTrackingError", "Tracking error (%)", 100], ["maxIlliquidDays", "Days to sell the slowest holding", 1]];
  const fmt = (k, v) => (v == null ? "—" : k === "minHoldings" ? String(v) : k === "maxIlliquidDays" ? v.toFixed(1) : pu(v));
  return (
    <div className="stack">
      <div className="card"><h3>Limit Monitor</h3>
        <table className="tbl"><thead><tr><th>Check</th><th className="num">Now</th><th className="num">Limit</th><th>Status</th></tr></thead>
          <tbody>{res.map((r) => <tr key={r.key}><td>{r.label}</td><td className="num mono">{fmt(r.key, r.value)}</td><td className="num mono">{r.kind === "min" ? "≥ " : "≤ "}{fmt(r.key, r.limit)}</td><td><span className={r.state === "breach" ? "neg" : r.state === "warn" ? "" : r.state === "ok" ? "pos" : "muted"} style={r.state === "warn" ? { color: "#d97706" } : null}>{{ ok: "✓ Within", warn: "▲ Close to limit", breach: "✕ Breached", na: "— no data" }[r.state]}</span></td></tr>)}</tbody></table>
        <div className="small muted">Warning = within 10% of the limit. These are limits you set for your own monitoring; they are not exchange or regulatory rules.</div></div>
      <div className="card"><h3>Your Limits</h3>
        <div className="row wrap" style={{ gap: 12 }}>{FIELDS.map(([k, label, mult]) => <label key={k} className="lbl-ctl">{label}<input type="number" step={mult === 100 ? 1 : 1} value={l[k] == null ? "" : +(l[k] * mult).toFixed(1)} onChange={(e) => setLim({ ...l, [k]: e.target.value === "" ? null : +e.target.value / mult })} style={{ width: 90 }} /></label>)}<button className="btn sm" onClick={() => setLim(DEFAULT_LIMITS)}>Reset</button></div>
        <div className="small muted" style={{ marginTop: 6 }}>Leave a box empty to switch that check off. Saved in your account. </div>
        <div className="row" style={{ gap: 8, marginTop: 8 }}>
          {pf?.id ? <label className="chk"><input type="checkbox" checked={!!myRule} onChange={toggleAlert} /> Alert me when a limit is breached</label> : <span className="small muted">Pick one portfolio (not "all") to switch on breach alerts.</span>}
        </div>
        <div className="small muted">The alert watches every check above. It fires once when a check moves into breach, not every day it stays there. Volatility, drawdown and tracking error need about three months of history, and tracking error needs a benchmark.</div></div>
    </div>
  );
}

// ---------------------------------------------------------------- Factsheet
function Factsheet({ m, s, pf }) {
  const { hist, bench, base, openRows, totals: t } = m;
  const cy = useMemo(() => calendarYears(hist.dates, hist.twr, bench ? bench.idx : null), [hist, bench]);
  const top = [...openRows].sort((a, b) => (b.weight || 0) - (a.weight || 0)).slice(0, 10);
  const sectors = allocation(openRows, sectorOf).slice(0, 8);
  const rs = s.rs;
  return (
    <div className="stack fact-sheet">
      <div className="row"><button className="btn sm primary" onClick={() => window.print()}>🖨 Print / save as PDF</button>
        <button className="btn sm" onClick={() => exportCsv(`factsheet_${m.endDay}`, ["Period", "Portfolio", "Benchmark", "Excess"], s.pt.map((r) => [r.label, r.port, r.bench, r.excess]))}><Ic n="down" /> Performance CSV</button></div>
      <div className="card">
        <div className="row between wrap"><div><h2 style={{ margin: 0 }}>{pf.name}</h2><div className="small muted">Monthly factsheet · valuation date {m.endDay} · currency {base} · benchmark {bench ? bench.label : "none selected"}</div></div><div style={{ textAlign: "right" }}><div className="small muted">NAV</div><div style={{ fontSize: 22, fontWeight: 700 }}>{money(t.value, base)}</div></div></div>
        <div className="grid g2" style={{ marginTop: 10 }}>
          <div><h3>Performance</h3><table className="tbl"><thead><tr><th></th><th className="num">Portfolio</th><th className="num">Benchmark</th><th className="num">Excess</th></tr></thead><tbody>{s.pt.map((r) => <tr key={r.label}><td>{r.label}</td><td className="num"><P v={r.port} /></td><td className="num"><P v={r.bench} /></td><td className="num"><P v={r.excess} /></td></tr>)}</tbody></table></div>
          <div><h3>Calendar Years</h3><table className="tbl"><thead><tr><th>Year</th><th className="num">Portfolio</th><th className="num">Benchmark</th></tr></thead><tbody>{cy.rows.slice(0, 7).map((r) => <tr key={r.year}><td>{r.year}</td><td className="num"><P v={r.port} /></td><td className="num"><P v={r.bench} /></td></tr>)}</tbody></table></div>
          <div><h3>Top 10 Holdings</h3><table className="tbl"><tbody>{top.map((r) => <tr key={r.ref}><td>{r.label}</td><td className="small muted">{sectorOf(r)}</td><td className="num">{pu(r.weight)}</td></tr>)}</tbody></table></div>
          <div><h3>Sector Allocation</h3>{sectors.map((x) => <div key={x.key} className="row" style={{ gap: 6, flexWrap: "nowrap" }}><span className="small" style={{ width: 130 }}>{x.key}</span><span className="bar-track"><span className="bar-fill pos" style={{ width: `${x.weight * 100}%` }} /></span><span className="mono small" style={{ width: 50, textAlign: "right" }}>{pu(x.weight)}</span></div>)}</div>
        </div>
        {rs && <><h3 style={{ marginTop: 10 }}>Risk Statistics</h3><div className="kpis"><Kpi label="Volatility" value={pu(rs.vol)} /><Kpi label="Sharpe" value={x2(rs.sharpe)} /><Kpi label="Sortino" value={x2(rs.sortino)} /><Kpi label="Max drawdown" value={pc(rs.maxDrawdown, 1)} /><Kpi label="Beta" value={x2(rs.beta)} /><Kpi label="Tracking error" value={pu(rs.trackingError)} /><Kpi label="Information ratio" value={x2(rs.infoRatio)} /><Kpi label="Holdings" value={String(openRows.length)} /></div></>}
        <div className="small muted" style={{ marginTop: 8 }}>Time-weighted returns on end-of-day closes in {base}; benchmark is a price index; fees recorded in trades included, management and performance fees not modelled. Past performance is not a guide to future returns. Method v{PMS_VERSION}.</div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Compare
function Compare({ pfs, base, benchmark, asOf, d }) {
  const [picked, setPicked] = usePersistent("pms.compare", []);
  const ids = (picked || []).filter((id) => pfs.some((p) => p.id === id));
  const use = ids.length ? ids : pfs.slice(0, 4).map((p) => p.id);
  const stamped = useMemo(() => new Map(pfs.map((p) => [p.id, stampCash(p)])), [pfs]);
  const toggle = (id) => setPicked(use.includes(id) ? use.filter((x) => x !== id) : [...use, id]);
  if (!pfs.length) return <Empty>No portfolios yet.</Empty>;
  return (
    <div className="card">
      <h3>Compare Portfolios</h3>
      <div className="row wrap" style={{ gap: 10 }}>{pfs.map((p) => <label key={p.id} className="chk"><input type="checkbox" checked={use.includes(p.id)} onChange={() => toggle(p.id)} />{p.name}</label>)}</div>
      <div className="scroll-x"><table className="tbl"><thead><tr><th>Portfolio</th><th className="num">NAV</th><th className="num">YTD</th><th className="num">1 year</th><th className="num" title="Time-weighted: new money going in or out does not change it">Since inception (TWR)</th><th className="num" title="Money-weighted: the return on the money actually invested, from the first trade to the valuation date (not per year)">XIRR since inception</th><th className="num">Volatility</th><th className="num">Sharpe</th><th className="num">Max drawdown</th><th className="num">Beta</th><th className="num">Tracking error</th><th className="num">Holdings</th></tr></thead>
        <tbody>{use.map((id) => <CompareRow key={id} pf={{ ...pfs.find((p) => p.id === id), txs: stamped.get(id), base, benchmark: benchmark || pfs.find((p) => p.id === id).benchmark }} d={d} asOf={asOf} />)}</tbody></table></div>
      <div className="small muted">All shown in {base} against the benchmark chosen above (or each portfolio's own when none is chosen). TWR is the return of the investments, whatever money went in or out: use it against the benchmark. XIRR is the return on the money actually invested. Both are for the whole time since the first trade; a yearly rate is added after one year.</div>
    </div>
  );
}
function CompareRow({ pf, d, asOf }) {
  const m = usePmsData(pf, d, { asOf });
  if (m.loading || !m.hist) return <tr><td>{pf.name}</td><td colSpan={11} className="muted small">loading…</td></tr>;
  const s = summaryOf(m);
  if (!s) return <tr><td>{pf.name}</td><td colSpan={11} className="muted small">no trades</td></tr>;
  return <tr><td><b>{pf.name}</b></td><td className="num mono">{money(s.value, m.base)}</td><td className="num"><P v={s.ytd} /></td><td className="num"><P v={s.oneYear} /></td><td className="num"><P v={s.sinceInception} /></td><td className="num"><P v={s.xirr?.period} />{s.xirr?.yearly != null && <div className="small muted">{pc(s.xirr.yearly, 1)} a year</div>}</td><td className="num">{pu(s.vol)}</td><td className="num">{x2(s.sharpe)}</td><td className="num"><P v={s.maxDrawdown} d={1} /></td><td className="num">{x2(s.beta)}</td><td className="num">{pu(s.trackingError)}</td><td className="num">{s.holdings}</td></tr>;
}
