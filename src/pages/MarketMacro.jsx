// Market Macro Analytics: is the index rally broad or narrow? The index level on the last trading day of every month
// against the share of stocks above their own 200-day (or 50-day) average. Idea: SOIC Signals' "Same Nifty, almost half
// the breadth" exhibit (Dec 2026). Data: tas_macro_breadth / tas_macro_index, rebuilt by pg_cron from price_history.
import { Ic } from "../components/Ic.jsx";
import { useMemo, useRef, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { PageHead, Seg, Select, Kpi, Loading, Empty, Tabs } from "../components/ui.jsx";
import { navigate } from "../lib/router.js";
import { ForeignMoney } from "../components/FpiSector.jsx";
import { InstitutionFlows } from "../components/MarketFlows.jsx";
import { RawHeat } from "../components/RawHeat.jsx";
import { MarketPicture } from "../components/MarketPicture.jsx";
import { DataTable } from "../components/DataTable.jsx";
import { SendChartButton } from "../components/SendToChat.jsx";
import { MM_MARKETS, buildSeries, sliceMonths, peakMonth, compare, headline, divergence } from "../../engine/marketMacro.js";

const PERIODS = [{ value: "auto", label: "Since peak" }, { value: "12", label: "1Y" }, { value: "24", label: "2Y" }, { value: "36", label: "3Y" }, { value: "60", label: "5Y" }, { value: "all", label: "All" }];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monLabel = (m) => `${MON[+m.slice(5, 7) - 1]} ${m.slice(2, 4)}`;
const dayLabel = (d) => `${+d.slice(8, 10)} ${MON[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}`;
const num = (v) => (v == null ? "—" : Math.round(v).toLocaleString("en-IN"));
const pc = (v, d = 0) => (v == null ? "—" : `${(v * 100).toFixed(d)}%`);
const sp = (v, d = 1) => (v == null ? "—" : `${v >= 0 ? "+" : ""}${(v * 100).toFixed(d)}%`);
const C = { line: "#2f7d55", up: "#16a34a", last: "#e69a2e", bar: "#c9d6cf", grid: "var(--line)", muted: "var(--muted)", text: "var(--text)" };

function Exhibit({ rows, cmpIdx, onPick, title, indexName, maLabel, source }) {
  const ref = useRef(null);
  const [hover, setHover] = useState(null);
  const W = 1000, H = 430, L = 62, R = 70, T1 = 46, B1 = 196, T2 = 248, B2 = 392;
  const n = rows.length, step = (W - L - R) / Math.max(1, n), x = (i) => L + step * (i + 0.5);
  const lo = Math.min(...rows.map((r) => r.close)), hi = Math.max(...rows.map((r) => r.close));
  const pad = (hi - lo) * 0.12 || hi * 0.05;
  const y1 = (v) => B1 - ((v - (lo - pad)) / (hi - lo + 2 * pad)) * (B1 - T1);
  const y2 = (p) => B2 - p * (B2 - T2);
  const ticks = (() => { const s = (hi - lo + 2 * pad) / 3, m = 10 ** Math.floor(Math.log10(s)), k = [1, 2, 2.5, 5, 10].find((f) => f * m >= s) * m; const out = []; for (let v = Math.ceil((lo - pad) / k) * k; v <= hi + pad; v += k) out.push(v); return out; })();
  const every = Math.max(1, Math.ceil(n / 12));
  const last = n - 1;
  const path = rows.map((r, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y1(r.close).toFixed(1)}`).join("");
  const onMove = (e) => { const b = ref.current.getBoundingClientRect(); const px = ((e.clientX - b.left) / b.width) * W; const i = Math.floor((px - L) / step); setHover(i >= 0 && i < n ? i : null); };
  const sendBlob = () => new Promise((res) => {
    const svg = ref.current; if (!svg) return res(null);
    const cs = getComputedStyle(document.documentElement);
    const xml = new XMLSerializer().serializeToString(svg).replace(/var\((--[\w-]+)\)/g, (_, v) => cs.getPropertyValue(v).trim() || "#888");
    const img = new Image();
    img.onload = () => { const c = document.createElement("canvas"); c.width = W * 2; c.height = H * 2; const g = c.getContext("2d"); g.fillStyle = cs.getPropertyValue("--bg").trim() || "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height); c.toBlob(res, "image/png"); };
    img.onerror = () => res(null);
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
  });
  const h = hover != null ? rows[hover] : null;
  return (
    <div className="tvwrap" style={{ position: "relative" }}>
      <SendChartButton className="chart-dl chart-send" label={<Ic n="chat" />} tip="Send this chart to a chat" title={title} getBlob={sendBlob} link={() => window.location.hash || "#/mktmacro"} />
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", cursor: "pointer" }} onMouseMove={onMove} onMouseLeave={() => setHover(null)} onClick={() => hover != null && onPick(hover)}>
        <text x={L - 52} y={18} fontSize="12" fontWeight="700" fill={C.line}>EXHIBIT</text>
        <text x={L + 10} y={18} fontSize="14" fontWeight="700" fill={C.text}>{title}</text>
        <text x={L} y={T1 - 12} fontSize="11" fontWeight="600" fill={C.muted}>{indexName}, month end</text>
        {ticks.map((t) => <g key={t}><line x1={L} x2={W - R} y1={y1(t)} y2={y1(t)} stroke={C.grid} strokeWidth="0.5" /><text x={L - 6} y={y1(t) + 4} textAnchor="end" fontSize="10" fill={C.muted}>{num(t)}</text></g>)}
        <path d={path} fill="none" stroke={C.line} strokeWidth="2.2" />
        {[cmpIdx, last].filter((i) => i >= 0).map((i) => (
          <g key={i}><circle cx={x(i)} cy={y1(rows[i].close)} r="4.5" fill={i === last ? C.last : C.up} />
            <text x={x(i) + (i === last ? 8 : 6)} y={y1(rows[i].close) - 8} fontSize="12" fontWeight="700" fill={C.text}>{num(rows[i].close)}</text></g>
        ))}
        <text x={L} y={T2 - 14} fontSize="11" fontWeight="600" fill={C.muted}>Share of stocks above their {maLabel}</text>
        {[0, 0.5].map((p) => <g key={p}><line x1={L} x2={W - R} y1={y2(p)} y2={y2(p)} stroke={C.grid} strokeWidth="0.6" strokeDasharray={p ? "3 3" : ""} /><text x={L - 6} y={y2(p) + 4} textAnchor="end" fontSize="10" fill={C.muted}>{p * 100}%</text></g>)}
        {rows.map((r, i) => {
          const fill = i === last ? C.last : i === cmpIdx ? C.up : C.bar, bw = Math.max(2, step * 0.7);
          return <rect key={r.month} x={x(i) - bw / 2} y={y2(r.pct)} width={bw} height={B2 - y2(r.pct)} fill={fill} opacity={hover == null || hover === i ? 1 : 0.85} />;
        })}
        {[cmpIdx, last].filter((i) => i >= 0).map((i) => <text key={i} x={x(i)} y={y2(rows[i].pct) - 6} textAnchor="middle" fontSize="12" fontWeight="700" fill={i === last ? C.last : C.up}>{pc(rows[i].pct)}</text>)}
        {rows.map((r, i) => ((last - i) % every === 0 || i === 0) && <text key={r.month} x={x(i)} y={B2 + 16} textAnchor="middle" fontSize="10" fill={C.muted}>{i === last ? dayLabel(r.asOf).slice(0, -5) : monLabel(r.month)}</text>)}
        {h && <g pointerEvents="none">
          <line x1={x(hover)} x2={x(hover)} y1={T1} y2={B2} stroke={C.muted} strokeWidth="0.7" strokeDasharray="2 3" />
          <rect x={Math.min(x(hover) + 8, W - 210)} y={T1} width="200" height="62" rx="5" fill="var(--panel, #fff)" stroke={C.grid} />
          <text x={Math.min(x(hover) + 16, W - 202)} y={T1 + 18} fontSize="11" fontWeight="700" fill={C.text}>{dayLabel(h.asOf)}</text>
          <text x={Math.min(x(hover) + 16, W - 202)} y={T1 + 34} fontSize="11" fill={C.text}>{indexName}: {num(h.close)}</text>
          <text x={Math.min(x(hover) + 16, W - 202)} y={T1 + 50} fontSize="11" fill={C.text}>Above avg: {pc(h.pct, 1)} ({h.above.toLocaleString("en-IN")} of {h.n.toLocaleString("en-IN")})</text>
        </g>}
        <text x={L} y={H - 6} fontSize="9.5" fill={C.muted}>{source}</text>
      </svg>
    </div>
  );
}

const TABS = [{ value: "index", label: "Index against breadth" }, { value: "map", label: "Industry map" }, { value: "mood", label: "Market mood" }, { value: "picture", label: "One picture" }, { value: "flows", label: "FII and DII flows" }, { value: "owners", label: "Foreign money by sector" }, { value: "raw", label: "Raw materials" }];
export default function MarketMacro({ route }) {
  const tab = TABS.some((t) => t.value === route?.query?.tab) ? route.query.tab : "index";
  const tabs = <Tabs value={tab} onChange={(v) => navigate("mktmacro", { tab: v })} tabs={TABS} />;
  if (tab === "flows") return <div className="page"><PageHead title="Market Macro Analytics" sub="How much foreign and Indian institutions bought or sold on the Indian share market each day." />{tabs}<InstitutionFlows /></div>;
  if (tab === "owners") return <div className="page"><PageHead title="Market Macro Analytics" sub="Which sectors foreign investors bought or sold: NSDL's figures every fortnight, and an estimate by company every quarter." />{tabs}<ForeignMoney /></div>;
  if (tab === "raw") return <div className="page"><PageHead title="Market Macro Analytics" sub="How raw-material prices moved, and the listed companies that buy or sell each one." />{tabs}<RawHeat /></div>;
  return tab === "index" ? <IndexBreadth tabs={tabs} /> : <MarketPicture mode={tab} tabs={tabs} />;
}

/** The stored months of one market as the exhibit, for the one-picture view. */
export function BreadthExhibit({ mkt }) {
  const d = useData(), cfg = MM_MARKETS[mkt], [symbol, indexName] = cfg.indices[0];
  const { data } = useAsync(() => (d.api.macroBreadth ? d.api.macroBreadth(mkt) : { breadth: [], index: [] }), [d.api, mkt]);
  const rows = useMemo(() => sliceMonths(buildSeries(data?.breadth, data?.index, { symbol, threshold: cfg.defaultThreshold, ma: 200 }), 36), [data, symbol, cfg]);
  if (rows.length < 3) return <div className="small muted">No stored months yet.</div>;
  const i = peakMonth(rows, 2), cmp = compare(rows[i], rows[rows.length - 1]);
  return <Exhibit rows={rows} cmpIdx={i} onPick={() => {}} title={headline(cmp, indexName) || `${indexName} and market breadth`} indexName={indexName} maLabel="200-day average" source={`Source: XRayDar price history, ${mkt} stocks of ${cfg.thresholds.find(([v]) => v === cfg.defaultThreshold)[1]}, last session of each month.`} />;
}

function IndexBreadth({ tabs }) {
  const d = useData();
  const [mkt, setMkt] = useState("India");
  const cfg = MM_MARKETS[mkt];
  const [sym, setSym] = useState(null);
  const [th, setTh] = useState(null);
  const [ma, setMa] = useState(200);
  const [period, setPeriod] = useState("auto");
  const [pick, setPick] = useState(null); // month chosen by clicking a bar
  const { data, loading } = useAsync(() => (d.api.macroBreadth ? d.api.macroBreadth(mkt) : { breadth: [], index: [] }), [d.api, mkt]);
  const symbol = sym && cfg.indices.some(([s]) => s === sym) ? sym : cfg.indices[0][0];
  const indexName = cfg.indices.find(([s]) => s === symbol)[1];
  const threshold = th != null && cfg.thresholds.some(([v]) => v === th) ? th : cfg.defaultThreshold;
  const thLabel = cfg.thresholds.find(([v]) => v === threshold)[1];

  const full = useMemo(() => buildSeries(data?.breadth, data?.index, { symbol, threshold, ma }), [data, symbol, threshold, ma]);
  const rows = useMemo(() => {
    if (period !== "auto") return sliceMonths(full, period === "all" ? null : +period);
    const w = sliceMonths(full, 36), p = peakMonth(w, 2);
    return p >= 0 ? w.slice(p) : w;
  }, [full, period]);
  const cmpIdx = (() => { const i = pick ? rows.findIndex((r) => r.month === pick) : -1; return i >= 0 && i < rows.length - 1 ? i : peakMonth(rows, 2); })();
  const cmp = compare(rows[cmpIdx], rows[rows.length - 1]);
  const div = divergence(sliceMonths(full, 36));
  const maLabel = `${ma}-day average`;
  const title = headline(cmp, indexName) || `${indexName} and market breadth`;
  const source = `Source: XRayDar price history (${indexName} closes; ${mkt} stocks ${thLabel === "All stocks" ? "of every size" : `with market cap ${thLabel.replace(" +", " or more")}`}), close vs ${ma}-day simple average, last trading day of each month.`;

  return (
    <div className="page">
      <PageHead title="Market Macro Analytics" sub="Is the market's rise broad or narrow? The index on the last trading day of every month, against the share of stocks trading above their own long-term average." />
      {tabs}
      <div className="row wrap" style={{ gap: 10, alignItems: "center" }}>
        <Seg value={mkt} onChange={(v) => { setMkt(v); setPick(null); }} options={Object.keys(MM_MARKETS).map((k) => ({ value: k, label: k }))} />
        {cfg.indices.length > 1 && <Select label="Index" value={symbol} onChange={(v) => { setSym(v); setPick(null); }} options={cfg.indices.map(([value, label]) => ({ value, label }))} />}
        <Select label="Stocks with market cap" value={String(threshold)} onChange={(v) => setTh(+v)} options={cfg.thresholds.map(([v, l]) => ({ value: String(v), label: l }))} />
        <Seg value={String(ma)} onChange={(v) => setMa(+v)} options={[{ value: "200", label: "200-day average" }, { value: "50", label: "50-day average" }]} />
        <Seg value={period} onChange={(v) => { setPeriod(v); setPick(null); }} options={PERIODS} />
        {rows.length > 2 && <Select label="Compare with" value={rows[cmpIdx]?.month || ""} onChange={(v) => setPick(v)} options={rows.slice(0, -1).map((r) => ({ value: r.month, label: `${monLabel(r.month)} · ${num(r.close)} · ${pc(r.pct)}` })).reverse()} />}
      </div>
      {loading && !data ? <Loading what="market breadth" /> : rows.length < 3 ? (
        <Empty>No month-end breadth stored for {mkt} yet. It is rebuilt in the database every few hours; the first full build takes about an hour.</Empty>
      ) : (
        <>
          {cmp && <div className="kpis" style={{ marginTop: 12 }}>
            <Kpi label={`${indexName}: ${dayLabel(cmp.from.asOf)} → ${dayLabel(cmp.to.asOf)}`} value={sp(cmp.indexChg)} sub={`${num(cmp.from.close)} → ${num(cmp.to.close)}`} />
            <Kpi label={`Stocks above ${maLabel}`} value={`${pc(cmp.from.pct)} → ${pc(cmp.to.pct)}`} sub={`${cmp.breadthChgPts >= 0 ? "+" : ""}${(cmp.breadthChgPts * 100).toFixed(0)} percentage points`} cls={cmp.breadthChgPts < 0 ? "neg" : "pos"} />
            <Kpi label="Breadth now vs then" value={cmp.breadthRatio != null ? `${cmp.breadthRatio.toFixed(2)}×` : "—"} sub={`${cmp.to.above.toLocaleString("en-IN")} of ${cmp.to.n.toLocaleString("en-IN")} stocks today`} />
            {div && <Kpi label="Rally reading (last 3 years)" value={{ narrow: "Narrow", mixed: "Mixed", broad: "Broad", "off-high": "Index off its high" }[div.reading]} sub={`Index ${div.nearHigh ? "within 3% of" : "below"} its 3-year month-end high; breadth at the ${Math.round(div.breadthPctile * 100)}th percentile of its range`} cls={div.narrow ? "neg" : ""} />}
          </div>}
          <div className="card" style={{ marginTop: 12 }}>
            <h3 style={{ margin: "0 0 6px" }}>Index And Breadth Chart</h3>
            <Exhibit rows={rows} cmpIdx={cmpIdx} onPick={(i) => setPick(rows[i].month)} title={title} indexName={indexName} maLabel={maLabel} source={source} />
            <div className="small muted">Green = the month compared with (the highest index month in view, or the bar you click). Orange = the latest session.</div>
          </div>
          <DataTable title="Month By Month" exportName={`market_breadth_${mkt}_${ma}d`} rows={[...rows].reverse()} pageSize={60} columns={[
            { key: "asOf", label: "Last session", value: (r) => r.asOf },
            { key: "close", label: indexName, num: true, value: (r) => r.close, render: (r) => num(r.close) },
            { key: "chg", label: "Index vs compared month", num: true, value: (r) => (cmp ? r.close / cmp.from.close - 1 : null), render: (r) => (cmp ? sp(r.close / cmp.from.close - 1) : "—") },
            { key: "pct", label: `% above ${maLabel}`, num: true, value: (r) => r.pct, render: (r) => pc(r.pct, 1) },
            { key: "above", label: "Stocks above", num: true, value: (r) => r.above },
            { key: "n", label: "Stocks counted", num: true, value: (r) => r.n },
          ]} />
        </>
      )}
      <p className="legend-note">
        How it is worked out: for each stock, its close on the last trading day of the month is compared with the simple average of its last {ma} closes (stocks with fewer than {ma} sessions are not counted). Only stocks whose market cap on that day met the chosen size are counted. A past market cap is an estimate: today's share count times that day's price. The stock list is today's listed companies, so firms delisted since then are missing from older months. India excludes ETFs, bonds, InvITs and stocks with no recent trades. Global is measured against the iShares MSCI ACWI / World ETFs. A reading of the data, not a forecast or advice.
      </p>
    </div>
  );
}
