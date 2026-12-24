// Fundamentals charts for the stock page (list of 20 Dec 2026). Pure maths lives in engine/fundCharts.js; this file loads the
// data (CMIE Prowess for India, the heatmap's FMP statements elsewhere) and draws it. Every chart says what it rests on.
// Nothing here is advice: zones read "low / high against its own history", the reverse DCF shows what the price already assumes.
import { Calculators } from "./Calculators.jsx";
import { SegmentMix } from "./SegmentMix.jsx";
import { RawMaterials } from "./RawMaterials.jsx";
import { useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { api, SERVER_ON } from "../lib/server.js";
import { loadStatements } from "../lib/fundLoad.js";
import { loadInstrument } from "../lib/series.js";
import { useExtras } from "../lib/instruments.js";
import { Seg, Select } from "./ui.jsx";
import { BarChart, BubbleMap, HeatGrid, LineChart, Pie, Radar, Sankey, Waterfall, Legend, fmtN, COLORS } from "./FundSvg.jsx";
import * as F from "../../engine/fundCharts.js";
import { DcfPanel } from "./Dcf.jsx";
import { scoreFromFlat } from "../../engine/scoring.js";
import { localToday } from "../lib/today.js";

const isIndia = (sec) => sec.country === "India";
const loadFs = loadStatements;
const yr = (p) => String(p).slice(0, 7);
const Note = ({ children }) => <div className="small muted" style={{ margin: "4px 0 10px" }}>{children}</div>;
const Empty = ({ children }) => <div className="muted small" style={{ padding: 8 }}>{children}</div>;

function Trends({ fs }) {
  const [metric, setMetric] = useState("revenue");
  const [view, setView] = useState("line");
  const [per, setPer] = useState("annual");
  const [panel, setPanel] = useState("split");
  const base = per === "annual" ? fs.annual : fs.quarterly;
  const avail = per === "annual" ? F.availableMetrics(fs) : F.METRICS.filter((m) => base.m[m.key]?.some((v) => v != null));
  const key = avail.some((m) => m.key === metric) ? metric : avail[0]?.key;
  if (!avail.length) return <Empty>No statement figures for this company.</Empty>;
  const labels = base.periods.map(yr), vals = base.m[key];
  const label = avail.find((m) => m.key === key).label;
  const gr = F.growthSeries(vals), cg = F.cagr(vals, base.periods);
  const reb = ["revenue", "opProfit", "netProfit", "cfo"].filter((k) => base.m[k]?.some((v) => v != null));
  const mg = F.margins(fs);
  const grid = ["revenue", "opProfit", "netProfit", "cfo", "fcf", "equity", "debt", "assets"].filter((k) => fs.annual.m[k]?.some((v) => v != null)).slice(0, 8);
  const lbl = (k) => F.METRICS.find((m) => m.key === k)?.label || k;
  return (
    <div>
      <div className="row wrap" style={{ gap: 10, marginBottom: 6 }}>
        <Select label="Figure" value={key} options={avail.map((m) => ({ value: m.key, label: m.label }))} onChange={setMetric} />
        <Seg value={view} onChange={setView} options={[{ value: "table", label: "Table" }, { value: "line", label: "Line" }, { value: "bar", label: "Bar" }]} />
        <Seg value={per} onChange={setPer} options={[{ value: "annual", label: "Yearly" }, { value: "quarterly", label: "Quarterly" }]} />
      </div>
      {view === "table" ? (
        <div style={{ overflowX: "auto" }}><table className="tbl"><thead><tr><th>{fs.unit}</th>{labels.map((l) => <th key={l} className="num">{l}</th>)}</tr></thead><tbody>
          {avail.map((m) => <tr key={m.key}><td>{m.label}</td>{base.m[m.key].map((v, i) => <td key={i} className="num">{fmtN(v, 1)}</td>)}</tr>)}
          <tr><td className="muted">{label} growth %</td>{gr.map((v, i) => <td key={i} className="num muted">{v == null ? "" : v.toFixed(1)}</td>)}</tr></tbody></table></div>
      ) : view === "line" ? <LineChart labels={labels} series={[{ name: label, values: vals }]} title={`${label} (${fs.unit})`} />
        : <BarChart labels={labels} series={[{ name: label, values: vals }]} title={`${label} (${fs.unit})`} />}
      <BarChart labels={labels} series={[{ name: "Year-on-year %", values: gr, color: "#4f46e5" }]} unit="%" title={`${label}: growth on the period before`} note={cg != null && per === "annual" ? `Compound yearly growth over the span shown: ${cg.toFixed(1)}% a year (first to last figure; needs both positive).` : "Growth from a loss is measured against the size of the loss."} />
      {reb.length > 0 && <LineChart labels={labels} series={reb.map((k, i) => ({ name: lbl(k), values: F.rebase0(base.m[k]), color: COLORS[i] }))} unit="%" title="Rebased: each figure as % change from its first value" note="Puts figures of very different size on one scale so you can see which grew faster." />}
      {mg.length > 0 && <><LineChart labels={fs.annual.periods.map(yr)} series={mg.map((m, i) => ({ name: m.label, values: m.values, color: COLORS[i] }))} unit="%" title="Margins (% of revenue)" /></>}
      <div className="row wrap" style={{ gap: 10, margin: "10px 0 2px", alignItems: "center" }}>
        <span className="small" style={{ fontWeight: 600 }}>All the main figures at a glance (yearly)</span>
        <Seg value={panel} onChange={setPanel} options={[{ value: "split", label: "Split (one chart each)" }, { value: "merged", label: "Merged (one chart, % change)" }]} />
      </div>
      {panel === "merged"
        ? <LineChart labels={fs.annual.periods.map(yr)} series={grid.map((k, i) => ({ name: lbl(k), values: F.rebase0(fs.annual.m[k]), color: COLORS[i % COLORS.length] }))} unit="%" title="Every figure on one axis: % change from its first value" />
        : <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(300px,1fr))", gap: 6 }}>
            {grid.map((k, i) => <MiniBars key={k} labels={fs.annual.periods.map(yr)} values={fs.annual.m[k]} title={lbl(k)} color={COLORS[i % COLORS.length]} />)}
          </div>}
    </div>
  );
}
function MiniBars({ labels, values, title, color }) {
  const l = labels.slice(-8), v = values.slice(-8), mx = Math.max(1e-9, ...v.map((x) => Math.abs(x ?? 0)));
  return <div className="card" style={{ padding: 6 }}><div className="small" style={{ fontWeight: 600 }}>{title}</div>
    <svg viewBox="0 0 200 70" style={{ width: "100%" }}>{v.map((x, i) => x == null ? null : <rect key={i} x={6 + i * 24} width="18" y={x >= 0 ? 60 - (x / mx) * 50 : 60} height={Math.max(1, (Math.abs(x) / mx) * 50)} fill={color} opacity=".85"><title>{`${l[i]}: ${fmtN(x, 1)}`}</title></rect>)}<line x1="0" x2="200" y1="60" y2="60" stroke="currentColor" opacity=".3" /></svg>
    <div className="small muted">{l[l.length - 1]}: {fmtN(v[v.length - 1], 1)}</div></div>;
}

function CashFlow({ fs }) {
  const n = fs.annual.periods.length;
  const [span, setSpan] = useState("1");
  const from = span === "all" ? 0 : Math.max(0, n - Number(span));
  const k = fs.source === "fmp" ? 1e6 : 1, unit = k > 1 ? `${fs.currency || "reported currency"}, millions` : fs.unit, down = (a) => a?.map((v) => (v == null ? v : v / k));
  const w0 = F.waterfall(fs, from), w = w0 && { ...w0, steps: w0.steps.map((x) => ({ ...x, value: x.value / k })) };
  const labels = fs.annual.periods.map(yr), m = fs.annual.m;
  const cap = [{ name: "Capital spending", values: down(m.capex) }, { name: "Cash from operations", values: down(m.cfo) }, { name: "Free cash flow", values: down(m.fcf) }].filter((s) => s.values?.some((v) => v != null));
  const cx = m.capex && m.revenue ? m.capex.map((v, i) => (v != null && m.revenue[i] ? (v / m.revenue[i]) * 100 : null)) : null;
  return (
    <div>
      <div className="row wrap" style={{ gap: 10 }}><span className="small muted">Period:</span><Seg value={span} onChange={setSpan} options={[{ value: "1", label: "Last year" }, { value: "3", label: "Last 3 years" }, { value: "5", label: "Last 5 years" }, ...(n >= 10 ? [{ value: "10", label: "Last 10 years" }] : []), { value: "all", label: "All years" }]} /></div>
      {w ? <Waterfall steps={w.steps} unit="" title={`Where the cash came from and went: ${yr(w.from)} to ${yr(w.to)} (${unit})`} note={fs.source === "prowess" ? "Cash from financing is not in the CMIE export, so everything it does not break out (borrowings, share changes, unlisted items) sits in the 'Other' bar and the last bar is the reported change in cash." : "Other investing and other financing are what the statement reports beyond capital spending and dividends."} /> : <Empty>No cash-flow statement for this company.</Empty>}
      {w && F.sankeyFlows(w) && <Sankey flows={F.sankeyFlows(w)} title={`The same cash as one flow: sources on the left, uses on the right (${unit})`} />}
      {cap.length > 0 && <BarChart labels={labels} series={cap.map((s, i) => ({ ...s, color: ["#ea580c", "#2563eb", "#9333ea"][i] }))} title={`Capital spending against cash made (${unit})`} />}
      {cx && <LineChart labels={labels} series={[{ name: "Capital spending as % of revenue", values: cx, color: "#ea580c" }]} unit="%" title="How capital-hungry the business is" note="History only: no company guidance on future capital plans is held." />}
    </div>
  );
}

function usePrice(d, sec) { return useAsync(() => loadInstrument(d.api, { kind: "sec", id: sec.id }, d), [sec.id]); }
export function peInputs(fs, sec) {
  const q = fs.quarterly, per = fs.source === "fmp" && q.m.eps?.some((v) => v != null);
  const ttm4 = (a) => { const t = a.slice(-4); return t.length === 4 && t.every((v) => v != null) ? t.reduce((s, x) => s + x, 0) : null; };
  const capCr = isIndia(sec) && sec.capLocal ? sec.capLocal / 1e7 : null;
  const t = ttm4(q.m.netProfit || []);
  return { qDates: q.periods, qEps: per ? q.m.eps : [], qProfit: q.m.netProfit || [], peNow: !per && capCr && t > 0 ? capCr / t : null };
}

function Valuation({ fs, sec }) {
  const d = useData();
  const { data: bars, loading } = usePrice(d, sec);
  const [view, setView] = useState("zone");
  const [disc, setDisc] = useState(12), [term, setTerm] = useState(4);
  const pe = useMemo(() => {
    if (!bars || !fs) return null;
    if (fs.currency && bars.currency && fs.currency !== bars.currency) return { mismatch: true };
    const inp = peInputs(fs, sec);
    return F.peSeries(bars.time, bars.close, inp);
  }, [bars, fs, sec]);
  const zone = pe && !pe.mismatch ? F.peZone(pe) : null;
  const step = pe && !pe.mismatch ? Math.max(1, Math.floor(pe.time.length / 220)) : 1;
  const thin = (a) => a.filter((_, i) => i % step === 0 || i === a.length - 1);
  const value = isIndia(sec) ? (sec.capLocal ? sec.capLocal / 1e7 : null) : sec.currency === fs.currency ? sec.capLocal ?? null : fs.currency === "USD" ? sec.capUsd ?? null : null;
  const fcfArr = fs.annual.m.fcf || [], fcf0 = [...fcfArr].reverse().find((v) => v != null);
  const g = value && fcf0 ? F.impliedGrowth({ value, fcf0, discount: disc / 100, terminal: term / 100 }) : null;
  const grid = value && fcf0 > 0 ? F.reverseDcfGrid({ value, fcf0 }) : null;
  return (
    <div>
      <h4 style={{ margin: "4px 0" }}>P/E against its own history</h4>
      {loading && <Empty>Loading prices…</Empty>}
      {pe?.mismatch && <Empty>Prices and statements are in different currencies, so a P/E history is not drawn.</Empty>}
      {!loading && !pe && <Empty>Not enough quarterly earnings (or a positive profit run) to draw a P/E history.</Empty>}
      {pe && !pe.mismatch && <>
        <div className="row wrap" style={{ gap: 10 }}><Seg value={view} onChange={setView} options={[{ value: "zone", label: "Zones" }, { value: "lines", label: "Median, average, min, max" }]} />
          {zone && <span className="small"><b>{zone.label}</b> · now {zone.now.toFixed(1)}× · {(zone.rank * 100).toFixed(0)}% of days had a lower P/E</span>}</div>
        <LineChart labels={thin(pe.time)} series={[{ name: "P/E (trailing 12 months)", values: thin(pe.pe), color: "#2563eb" }]} unit="×"
          bands={view === "zone" && zone ? [{ lo: 0, hi: zone.p25, color: "#0891b2", label: "Low zone (bottom quarter)" }, { lo: zone.p25, hi: zone.p75, color: "#64748b", label: "Middle" }, { lo: zone.p75, hi: zone.max, color: "#ea580c", label: "High zone (top quarter)" }] : []}
          hlines={view === "lines" && zone ? [{ y: zone.median, label: "Median", color: "#9333ea" }, { y: zone.mean, label: "Average", color: "#ca8a04" }, { y: zone.min, label: "Min", color: "#0891b2" }, { y: zone.max, label: "Max", color: "#ea580c" }] : []} zeroLine={false} />
        <Note>{pe.estimated ? "India estimate: today's P/E scaled by the price and by the trailing profit on each date, assuming the share count stayed as today's (CMIE has no per-share figures). Each date uses only results filed 45 days after the quarter end." : "Price over trailing-12-month earnings per share as reported; each date uses only results that were out by then (45 days after the quarter end)."} A zone describes the stock against ITS OWN past, not a view on whether to buy or sell.</Note>
      </>}
      <h4 style={{ margin: "14px 0 4px" }}>Reverse DCF: what growth does today's price already assume?</h4>
      {!value && <Empty>Market value is not available in the same currency as the statements.</Empty>}
      {value && !(fcf0 > 0) && <Empty>Latest free cash flow is not positive, so no growth rate can be implied from it.</Empty>}
      {value && fcf0 > 0 && <>
        <div className="row wrap" style={{ gap: 10 }}>
          <label className="lbl-ctl">Discount rate % <input type="number" value={disc} step="0.5" min="1" max="30" onChange={(e) => setDisc(+e.target.value || 12)} style={{ width: 70 }} /></label>
          <label className="lbl-ctl">Long-run growth % <input type="number" value={term} step="0.5" min="0" max="8" onChange={(e) => setTerm(+e.target.value || 0)} style={{ width: 70 }} /></label>
        </div>
        <div style={{ margin: "6px 0" }}>{g == null ? "No growth rate between -50% and +100% fits these settings." : <>To justify the market value of <b>{fmtN(value, 0)}</b> with the latest free cash flow of <b>{fmtN(fcf0, 0)}</b> ({fs.unit}), cash flow would have to grow about <b>{(g * 100).toFixed(1)}% a year for 10 years</b>, then {term}% a year.</>}</div>
        <HeatGrid title="The same answer under other assumptions (rows: long-run growth, columns: discount rate)" rows={grid.terminals.map((t, ti) => ({ label: `${(t * 100).toFixed(0)}% long-run`, cells: grid.cells[ti].map((c) => ({ v: c, text: c == null ? "—" : `${(c * 100).toFixed(1)}%` })) }))} cols={grid.discounts.map((x) => `${(x * 100).toFixed(0)}%`)} max={0.3} signed />
        <Note>A simple 10-year model on reported free cash flow: it shows what the price implies, it is not a forecast or a fair value.</Note>
      </>}
      <DcfPanel fs={fs} sec={sec} value={value} price={bars?.close?.at(-1) ?? null} />
    </div>
  );
}

function RadarTab({ sec }) {
  const d = useData();
  const row = d.rowById?.get(sec.id);
  const axes = F.radarAxes(scoreFromFlat(row?.flat));
  const peers = useMemo(() => d.rows.filter((r) => r.sec.assetClass === "Stock" && r.sec.country === sec.country && r.sec.industryGroup === sec.industryGroup && r.id !== sec.id), [d.rows, sec]);
  const [cmp, setCmp] = useState(false);
  if (!axes) return <Empty>No score components for this stock yet.</Empty>;
  const med = (k) => { const v = peers.map((r) => r.flat?.[`score_${k}`]).filter((x) => x != null).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null; };
  const compare = cmp && peers.length ? axes.map((a) => ({ ...a, value: med(a.key) })) : null;
  return (<div><label className="small"><input type="checkbox" checked={cmp} onChange={(e) => setCmp(e.target.checked)} /> Compare with the median of {peers.length} peers in the same industry group</label>
    <Radar axes={axes} compare={compare} title="Score components (0 to 100)" note="The same five components behind the stock's AI score. A component with no data shows a dash and is left out, never scored as zero." /></div>);
}

function Peers({ sec }) {
  const d = useData();
  const [metric, setMetric] = useState("revenue");
  const [view, setView] = useState("bars");
  const peerSecs = useMemo(() => d.rows.filter((r) => r.sec.assetClass === "Stock" && r.sec.country === sec.country && r.sec.industryGroup === sec.industryGroup && r.id !== sec.id).sort((a, b) => (b.sec.capUsdNow ?? b.sec.capUsd ?? -1) - (a.sec.capUsdNow ?? a.sec.capUsd ?? -1)).slice(0, 4).map((r) => r.sec), [d.rows, sec]);
  const { data: list, loading } = useAsync(async () => { const all = [sec, ...peerSecs]; const r = await Promise.all(all.map((s) => loadFs(d, s).catch(() => null))); return all.map((s, i) => ({ name: s.symbol, fs: r[i] })).filter((x) => x.fs); }, [sec.id, peerSecs.length]);
  if (loading) return <Empty>Loading peers…</Empty>;
  if (!list || list.length < 2) return <Empty>No peers with statements in the same industry group.</Empty>;
  const al = F.alignPeers(list, metric), labels = al.dates.map(yr);
  const keep = labels.map((_, i) => al.lines.some((l) => l.values[i] != null));
  const lab = labels.filter((_, i) => keep[i]), pick = (v) => v.filter((_, i) => keep[i]);
  return (<div>
    <div className="row wrap" style={{ gap: 10 }}><Select label="Figure" value={metric} options={F.METRICS.filter((m) => ["revenue", "opProfit", "netProfit", "cfo", "fcf", "equity", "assets"].includes(m.key)).map((m) => ({ value: m.key, label: m.label }))} onChange={setMetric} />
      <Seg value={view} onChange={setView} options={[{ value: "bars", label: "Side by side" }, { value: "stack", label: "Stacked" }, { value: "reb", label: "Rebased %" }]} /></div>
    <Legend items={al.lines.map((l, i) => ({ name: l.name, color: COLORS[i] }))} />
    {view === "reb" ? <LineChart labels={lab} series={al.lines.map((l, i) => ({ name: l.name, values: pick(F.rebase0(l.values)), color: COLORS[i] }))} unit="%" title="Rebased to 0% at each company's first figure" />
      : <BarChart labels={lab} mode={view === "stack" ? "stacked" : "grouped"} series={al.lines.map((l, i) => ({ name: l.name, values: pick(l.values), color: COLORS[i] }))} title="Figures in each company's own reporting currency" />}
    <Note>Peers = the four largest stocks of the same country and industry group. Companies report in different currencies and units, so use the rebased view to compare growth.</Note>
  </div>);
}

function Events({ sec }) {
  const d = useData();
  const [cut] = useState(() => new Date(Date.now() - 2 * 365 * 864e5).toISOString().slice(0, 10));
  const us = !isIndia(sec);
  const { data: bars } = usePrice(d, sec);
  const get = (path) => (SERVER_ON && us ? api("GET", path) : null);
  const q = encodeURIComponent(sec.symbol);
  const { data: ins } = useAsync(() => get(`/api/fmp/insider?sym=${q}`), [sec.id]);
  const { data: ern } = useAsync(() => get(`/api/fmp/earnings?sym=${q}`), [sec.id]);
  const { data: prod } = useAsync(() => get(`/api/fmp/segments?sym=${q}&kind=product`), [sec.id]);
  const { data: geo } = useAsync(() => get(`/api/fmp/segments?sym=${q}&kind=geo`), [sec.id]);
  const [show, setShow] = useState({ ins: true, ern: true });
  if (!us) return <div><h4 style={{ margin: "0 0 6px" }}>Where the revenue comes from</h4><SegmentMix sec={sec} /><Note>Insider trades are not published in a form that can be read for Indian companies.</Note></div>;
  const note = (r) => r?.error && <Note>{r.error}</Note>;
  let price = null, markers = [];
  if (bars) {
    const idx = bars.time.map((t, i) => (t >= cut ? i : -1)).filter((i) => i >= 0);
    const time = idx.map((i) => bars.time[i]), close = idx.map((i) => bars.close[i]);
    const at = (dt) => { let k = time.findIndex((t) => t >= dt); return k < 0 ? null : k; };
    price = { time, close };
    if (show.ins) for (const r of ins?.rows || []) { const k = at(r.date); if (k != null) markers.push({ x: k, y: close[k], side: r.side, label: `${r.date} ${r.side === "buy" ? "bought" : "sold"} ${r.shares ?? "?"} shares ${r.who ? `(${r.who})` : ""}` }); }
    if (show.ern) for (const r of ern?.rows || []) { const k = at(r.date); if (k != null && r.date <= time[time.length - 1]) markers.push({ x: k, y: close[k], side: "up", color: "#9333ea", label: `${r.date} results${r.epsActual != null ? ` · EPS ${r.epsActual}` : ""}` }); }
  }
  const mixSlices = (r) => (r?.segments ? F.mixSlices(r.segments.rows) : []);
  const ps = mixSlices(prod), gs = mixSlices(geo);
  return (<div>
    {price ? <>
      <div className="row wrap small" style={{ gap: 12 }}><label><input type="checkbox" checked={show.ins} onChange={(e) => setShow({ ...show, ins: e.target.checked })} /> Insider trades (▲ bought, ▼ sold)</label><label><input type="checkbox" checked={show.ern} onChange={(e) => setShow({ ...show, ern: e.target.checked })} /> Results dates (purple)</label></div>
      <LineChart labels={price.time} series={[{ name: "Close", values: price.close, color: "#2563eb" }]} markers={markers} zeroLine={false} title="Last 2 years with insider trades and results dates" note={`${ins?.rows?.length ?? 0} insider trades and ${ern?.rows?.length ?? 0} results dates found (source: FMP). Hover a marker for the detail.`} />
      {note(ins)}{note(ern)}
    </> : <Empty>Loading…</Empty>}
    <h4 style={{ margin: "10px 0 4px" }}>Where the revenue comes from</h4>
    {ps.length > 0 && <Pie slices={ps} title={`By product (${prod.segments.date})`} />}
    {gs.length > 0 && <Pie slices={gs} title={`By region (${geo.segments.date})`} />}
    {!ps.length && !gs.length && <Empty>No revenue split from FMP for this company{prod?.error || geo?.error ? ": " + (prod?.error || geo?.error) : "."}</Empty>}
    {gs.length > 0 && <BubbleMap rows={gs.filter((s) => !s.name.startsWith("Other"))} title="Revenue by region on the map" note="Bubble area follows the share of revenue; each bubble sits at the centre of its region." />}
  </div>);
}

function Link({ sec }) { return <div className="stack"><RawMaterials sec={sec} /><LinkGrid sec={sec} /></div>; }
function LinkGrid({ sec }) {
  const d = useData();
  const extras = useExtras(d.api);
  const { data: bars } = usePrice(d, sec);
  const [sel, setSel] = useState(null);
  const list = useMemo(() => (extras || []).filter((x) => x.category === "Commodity").slice(0, 40), [extras]);
  const { data: res, loading } = useAsync(async () => {
    if (!bars || !list.length) return null;
    const out = [];
    for (const x of list) { try { const s = await loadInstrument(d.api, { kind: "x", key: x.symbol }, d); if (!s) continue; const c = F.weeklyCorr(bars.time, bars.close, s.time, s.close); if (c) out.push({ key: x.symbol, label: x.label, ...c, s }); } catch { /* skip */ } }
    return out.sort((a, b) => Math.abs(b.corr) - Math.abs(a.corr));
  }, [bars, list.length]);
  if (!list.length) return <Empty>No commodity series are held yet.</Empty>;
  if (loading || !bars) return <Empty>Measuring…</Empty>;
  if (!res?.length) return <Empty>Not enough overlapping history with any commodity.</Empty>;
  const cur = res.find((r) => r.key === sel) || res[0];
  const cut = bars.time[Math.max(0, bars.time.length - 780)];
  const common = bars.time.filter((t) => t >= cut), mp = new Map(cur.s.time.map((t, i) => [t, cur.s.close[i]]));
  const a = common.map((t) => bars.close[bars.time.indexOf(t)]), b = common.map((t) => mp.get(t) ?? null);
  const stp = Math.max(1, Math.floor(common.length / 200)), th = (v) => v.filter((_, i) => i % stp === 0);
  return (<div>
    <HeatGrid title="How closely the stock moves with each commodity (weekly returns, last ~3 years)" cols={["Link", "Weeks"]} rows={res.slice(0, 15).map((r) => ({ label: r.label, cells: [{ v: r.corr, text: r.corr.toFixed(2), title: "1 = move together, -1 = opposite, 0 = no link" }, { v: null, text: String(r.weeks) }] }))} max={1} signed note="A high number means the two moved together in the past, not that one causes the other." />
    <Select label="Show" value={cur.key} options={res.slice(0, 15).map((r) => ({ value: r.key, label: r.label }))} onChange={setSel} />
    <LineChart labels={th(common)} series={[{ name: sec.symbol, values: th(F.rebase0(a)), color: "#2563eb" }, { name: cur.label, values: th(F.rebase0(b)), color: "#ea580c" }]} unit="%" title={`${sec.symbol} and ${cur.label}, each rebased to 0%`} />
  </div>);
}

function Density() {
  const [[from, to]] = useState(() => [localToday(), new Date(Date.now() + 55 * 864e5).toISOString().slice(0, 10)]);
  const { data, error } = useAsync(() => (SERVER_ON ? api("GET", `/api/fmp/earnings-calendar?from=${from}&to=${to}`) : null), []);
  if (!SERVER_ON) return null;
  if (error || data?.error) return <Empty>Results calendar not available: {String(error?.message || data?.error)}</Empty>;
  if (!data) return <Empty>Loading the results calendar…</Empty>;
  const den = F.earningsDensity(data.rows.map((r) => r.date), from, 8);
  return <HeatGrid title="How many US / global companies report results, next 8 weeks" cols={["Mon", "Tue", "Wed", "Thu", "Fri"]} rows={den.grid.map((g) => ({ label: `Week of ${g.week.slice(5)}`, cells: g.days.map((v, i) => ({ v, text: v || "", title: `${g.dates[i]}: ${v} companies` })) }))} max={den.max} note={`${den.total} reports in the window (source: FMP calendar). Darker = busier day.`} />;
}

const SECTIONS = [["trends", "Trends & growth"], ["cash", "Cash flow"], ["val", "Valuation"], ["radar", "Strength radar"], ["peers", "Peers"], ["events", "Events & revenue mix"], ["link", "Commodity link"], ["cal", "Results calendar"], ["calc", "Calculators"]];
export function FundCharts({ sec }) {
  const d = useData();
  const [sec2, setSec2] = useState("trends");
  const { data: fs, loading, error } = useAsync(() => loadFs(d, sec), [sec.id]);
  const needFs = !["radar", "events", "link", "cal"].includes(sec2);
  return (
    <div className="card">
      <h3 style={{ margin: 0 }}>Fundamentals charts <span className="muted small">· {isIndia(sec) ? "CMIE Prowess, standalone, ₹ crore" : fs?.currency ? `statements as reported, ${fs.currency}` : "statements as reported"}</span></h3>
      <div className="row wrap" style={{ margin: "8px 0" }}><Seg value={sec2} onChange={setSec2} options={SECTIONS.map(([value, label]) => ({ value, label }))} /></div>
      {needFs && loading && <Empty>Loading statements…</Empty>}
      {needFs && error && <Empty>Could not load statements: {String(error.message || error)}</Empty>}
      {needFs && !loading && !error && !fs && <Empty>No statements held for this company.</Empty>}
      {sec2 === "trends" && fs && <Trends fs={fs} />}
      {sec2 === "cash" && fs && <CashFlow fs={fs} />}
      {sec2 === "val" && fs && <Valuation fs={fs} sec={sec} />}
      {sec2 === "peers" && fs && <Peers sec={sec} />}
      {sec2 === "radar" && <RadarTab sec={sec} />}
      {sec2 === "events" && <Events sec={sec} />}
      {sec2 === "link" && <Link sec={sec} />}
      {sec2 === "cal" && <Density />}
      {sec2 === "calc" && <Calculators key={sec.id} fs={fs} />}
    </div>
  );
}
