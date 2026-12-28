// Portfolio holdings as pictures (owner, 2026-12-11): split by sector, by stock, by region or by country, drawn as a
// pie chart, a bar chart or both. Weights are current market value in the portfolio's base currency (engine allocation()).
import { holdingGeo } from "../../engine/reference/countryEtfs.js";
import { useState } from "react";
import { allocation } from "../../engine/portfolio.js";
import { usePersistent } from "../lib/storage.js";

const PALETTE = ["#4f86e8", "#f59e0b", "#5aa64f", "#7b4fb3", "#d01f1f", "#9ca3af", "#7fb0f0", "#14b8a6", "#ec4899", "#a16207", "#0ea5e9", "#84cc16", "#f97316", "#6366f1"];
const MAX_SLICES = 12;

export const holdingSectorOf = (sec) => (sec && sec.assetClass === "Currency" && /\b(fund|etf|trust)\b/i.test(sec.name || "") ? "ETF" : sec?.sector || (sec?.assetClass && sec.assetClass !== "Stock" ? sec.assetClass : ""));
const DIMS = [
  ["sector", "Sectors", (r) => holdingSectorOf(r.sec) || "Other"],
  ["stock", "Stocks", (r) => r.sec?.symbol || r.label],
  ["region", "Regions", (r) => holdingGeo(r.sec).region],
  ["country", "Countries", (r) => holdingGeo(r.sec).country],
];

function slices(rows, f) {
  const a = allocation(rows.filter((r) => r.mvBase > 0), (r) => (r.isCash ? "Cash" : f(r))).filter((x) => x.value > 0);
  if (a.length <= MAX_SLICES) return a;
  const rest = a.slice(MAX_SLICES - 1);
  return [...a.slice(0, MAX_SLICES - 1), { key: `Others (${rest.length})`, value: rest.reduce((s, x) => s + x.value, 0), weight: rest.reduce((s, x) => s + x.weight, 0) }];
}

function Pie({ data, title }) {
  const R = 110, C = 130;
  const starts = data.reduce((acc, x) => [...acc, acc.at(-1) + x.weight * Math.PI * 2], [-Math.PI / 2]);
  const arcs = data.map((x, i) => {
    const a0 = starts[i], a1 = starts[i + 1];
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const p0 = [C + R * Math.cos(a0), C + R * Math.sin(a0)], p1 = [C + R * Math.cos(a1), C + R * Math.sin(a1)];
    const mid = (a0 + a1) / 2;
    const lab = [C + R * 0.66 * Math.cos(mid), C + R * 0.66 * Math.sin(mid)];
    const d = data.length === 1 ? `M ${C - R} ${C} A ${R} ${R} 0 1 1 ${C + R} ${C} A ${R} ${R} 0 1 1 ${C - R} ${C} Z` : `M ${C} ${C} L ${p0[0]} ${p0[1]} A ${R} ${R} 0 ${large} 1 ${p1[0]} ${p1[1]} Z`;
    return { d, lab, x, color: PALETTE[i % PALETTE.length] };
  });
  return (
    <div className="alloc-pie">
      <svg viewBox="0 0 260 260" role="img" aria-label={`${title} pie chart`}>
        {arcs.map((s) => <path key={s.x.key} d={s.d} fill={s.color} stroke="var(--panel)" strokeWidth="1.5"><title>{`${s.x.key}: ${(s.x.weight * 100).toFixed(1)}%`}</title></path>)}
        {arcs.filter((s) => s.x.weight >= 0.035).map((s) => <text key={s.x.key} x={s.lab[0]} y={s.lab[1]} textAnchor="middle" dominantBaseline="middle" className="alloc-pie-lab">{Math.round(s.x.weight * 100)}%</text>)}
      </svg>
      <ul className="alloc-legend">{arcs.map((s) => <li key={s.x.key}><i style={{ background: s.color }} />{s.x.key}</li>)}</ul>
    </div>
  );
}

function Bars({ data, base, money }) {
  const max = Math.max(...data.map((x) => x.weight), 0.0001);
  return (
    <div className="alloc-bars">
      {data.map((x, i) => (
        <div key={x.key} className="alloc-bar-row" title={`${x.key}: ${(x.weight * 100).toFixed(1)}%`}>
          <span className="alloc-bar-k">{x.key}</span>
          <span className="alloc-bar-t"><span style={{ width: `${(x.weight / max) * 100}%`, background: PALETTE[i % PALETTE.length] }} /></span>
          <span className="mono small alloc-bar-v">{(x.weight * 100).toFixed(1)}%</span>
          {money && <span className="mono small muted alloc-bar-m">{money(x.value, base)}</span>}
        </div>))}
    </div>
  );
}

/** Toggles: Sectors / Stocks / Regions / Countries (several at once with "All four") and Pie / Bar / Both. */
export function AllocationCharts({ openRows, base, money }) {
  const [dim, setDim] = usePersistent("portfolio.chartDim", "sector");
  const [kind, setKind] = usePersistent("portfolio.chartKind", "both");
  const [all, setAll] = useState(false);
  const shown = all ? DIMS : DIMS.filter(([k]) => k === dim);
  if (!openRows.some((r) => r.mvBase > 0)) return <div className="small muted">No open holdings with a price yet.</div>;
  return (
    <div className="stack">
      <div className="row wrap" style={{ gap: 8 }}>
        <div className="seg">{DIMS.map(([k, l]) => <button key={k} className={!all && dim === k ? "on" : ""} onClick={() => { setDim(k); setAll(false); }}>{l}</button>)}<button className={all ? "on" : ""} onClick={() => setAll(true)}>All four</button></div>
        <div className="seg">{[["pie", "Pie chart"], ["bar", "Bar chart"], ["both", "Both"]].map(([k, l]) => <button key={k} className={kind === k ? "on" : ""} onClick={() => setKind(k)}>{l}</button>)}</div>
      </div>
      <div className={all ? "grid g2" : "stack"}>
        {shown.map(([k, l, f]) => {
          const data = slices(openRows, f);
          return (
            <div key={k} className="card alloc-card">
              <h3 style={{ textAlign: "center" }}>Holdings by {l.replace(/s$/, "").replace(/ie$/, "y")} (as % of portfolio value)</h3>
              <div className={`alloc-body ${kind}`}>
                {kind !== "bar" && <Pie data={data} title={l} />}
                {kind !== "pie" && <Bars data={data} base={base} money={money} />}
              </div>
            </div>);
        })}
      </div>
      <div className="small muted">Weights are today's market value in {base}. More than {MAX_SLICES - 1} slices are grouped as Others.</div>
    </div>
  );
}
