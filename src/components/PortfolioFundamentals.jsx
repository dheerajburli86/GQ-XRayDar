// Portfolio "Quality" tab: weighted-average fundamentals, a 0-100 quality grade per holding and for the portfolio, mini profit
// bars and a P/E cloud. Maths in engine/fundCharts.js. A summary of reported figures, not a view on any holding.
import { useMemo } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { api, SERVER_ON } from "../lib/server.js";
import * as F from "../../engine/fundCharts.js";
import { COLORS, fmtN } from "./FundSvg.jsx";

async function loadFs(d, sec) {
  try {
    if (sec.country === "India") { if (!SERVER_ON) return null; const r = await api("GET", `/api/financials/${encodeURIComponent(sec.id)}`); return r?.tables ? F.fromProwess(r.tables) : null; }
    const f = await d.api.fundamentals?.(sec.id); return f ? F.fromFmp(f) : null;
  } catch { return null; }
}
const nonNull = (v) => v != null && Number.isFinite(v);
function MiniProfit({ bars }) {
  const mx = Math.max(1e-9, ...bars.map((b) => Math.abs(b.value ?? 0)));
  return <svg viewBox="0 0 90 28" width="90" height="28">{bars.map((b, i) => b.value == null ? null : <rect key={i} x={2 + i * 17} width="13" y={b.value >= 0 ? 24 - (b.value / mx) * 20 : 24} height={Math.max(1, (Math.abs(b.value) / mx) * 20)} fill={b.value >= 0 ? "#2563eb" : "#ea580c"} opacity=".85"><title>{`${String(b.period).slice(0, 7)}: ${fmtN(b.value, 1)}`}</title></rect>)}<line x1="0" x2="90" y1="24" y2="24" stroke="currentColor" opacity=".3" /></svg>;
}

export function PortfolioFundamentals({ openRows }) {
  const d = useData();
  const holdings = useMemo(() => openRows.filter((r) => r.sec && r.sec.assetClass === "Stock").map((r) => ({ sec: r.sec, weight: r.weight || 0, row: d.rowById.get(r.sec.id) })), [openRows, d.rowById]);
  const key = holdings.map((h) => h.sec.id).join(",");
  const priced = holdings.some((h) => h.weight > 0); // weights arrive with the prices, after the names
  const { data: raw, loading } = useAsync(async () => { const top = [...holdings].sort((a, b) => b.weight - a.weight).slice(0, 25); const r = await Promise.all(top.map((h) => loadFs(d, h.sec))); return top.map((h, i) => ({ ...h, fs: r[i], q: r[i] ? F.qualityGrade(r[i]) : null })); }, [key, priced]);
  const fss = raw?.map((h) => ({ ...h, weight: holdings.find((x) => x.sec.id === h.sec.id)?.weight ?? 0 }));
  if (!holdings.length) return <div className="muted small" style={{ padding: 8 }}>No stock holdings to analyse.</div>;
  const w = F.weightedFundamentals(holdings.map((h) => ({ weight: h.weight, pe: h.row?.flat?.pe, roe: h.row?.flat?.roe, growth: h.row?.flat?.epsGrowthYoY, margin: h.row?.flat?.netMargin, debt: h.row?.flat?.debtToEquity })), ["roe", "growth", "margin", "debt"]);
  // Sales and EPS growth a year over 3 and 5 fiscal years; CMIE's Indian statements carry no per-share line, so net profit stands in for EPS there
  const gr = (fss || []).filter((h) => h.fs).map((h) => { const e = h.fs.annual.m.eps?.some((v) => v != null) ? "eps" : "netProfit"; return { id: h.sec.id, sym: h.sec.symbol, weight: h.weight, profitUsed: e === "netProfit", s3: F.cagrOver(h.fs, "revenue", 3), s5: F.cagrOver(h.fs, "revenue", 5), e3: F.cagrOver(h.fs, e, 3), e5: F.cagrOver(h.fs, e, 5) }; });
  const allW = holdings.reduce((s, h) => s + h.weight, 0), gAll = F.weightedFundamentals([...gr, { weight: Math.max(0, allW - gr.reduce((s, h) => s + h.weight, 0)) }], ["s3", "s5", "e3", "e5"]);
  const graded = (fss || []).filter((h) => h.q);
  const gw = graded.reduce((s, h) => s + h.weight, 0), grade = gw ? graded.reduce((s, h) => s + h.q.score * h.weight, 0) / gw : null;
  const cov = (x) => (x ? `${(x.coverage * 100).toFixed(0)}% of value` : "");
  const tile = (label, x, unit, d1 = 1) => <div className="card" style={{ padding: 8, minWidth: 150 }}><div className="small muted">{label}</div><div style={{ fontSize: 20, fontWeight: 700 }}>{x ? `${x.value.toFixed(d1)}${unit}` : "—"}</div><div className="small muted">{cov(x)}</div></div>;
  const cloud = holdings.map((h) => ({ sym: h.sec.symbol, pe: h.row?.flat?.pe, weight: h.weight })).filter((h) => nonNull(h.pe) && h.pe > 0 && h.pe < 200);
  const maxPe = Math.max(10, ...cloud.map((c) => c.pe)), maxW = Math.max(1e-9, ...cloud.map((c) => c.weight));
  return (
    <div className="stack">
      <div className="row wrap" style={{ gap: 10 }}>
        {tile("P/E (weighted, earnings-yield basis)", w.pe, "×")}{tile("Return on equity", w.roe, "%")}{tile("EPS growth, last year", w.growth, "%")}{tile("Net margin", w.margin, "%")}{tile("Debt to equity", w.debt, "×", 2)}
        {!loading && <>{tile("Sales growth a year, 3 years", gAll.s3, "%")}{tile("Sales growth a year, 5 years", gAll.s5, "%")}{tile("EPS growth a year, 3 years", gAll.e3, "%")}{tile("EPS growth a year, 5 years", gAll.e5, "%")}</>}
        <div className="card" style={{ padding: 8, minWidth: 170 }}><div className="small muted">Portfolio quality grade (0 to 100)</div><div style={{ fontSize: 26, fontWeight: 700 }}>{loading ? "…" : grade == null ? "—" : Math.round(grade)}</div><div className="small muted">{graded.length} of {Math.min(25, holdings.length)} holdings graded</div></div>
      </div>
      <div className="small muted">Averages are weighted by position size; a holding with no figure (a loss-maker has no P/E) is left out of that average and the share of value covered is shown. The grade uses four equal parts from reported statements: return on equity, 4-year profit growth, cash made against profit, and debt against equity.</div>
      {gr.length > 0 && <div className="card"><h3>Growth a year by holding</h3><div style={{ overflowX: "auto" }}><table className="tbl"><thead><tr><th>Holding</th><th className="num">Weight</th><th className="num">Sales 3Y %</th><th className="num">Sales 5Y %</th><th className="num">EPS 3Y %</th><th className="num">EPS 5Y %</th></tr></thead><tbody>
        {gr.map((h) => <tr key={h.id}><td>{h.sym}</td><td className="num">{(h.weight * 100).toFixed(1)}%</td><td className="num">{fmtN(h.s3)}</td><td className="num">{fmtN(h.s5)}</td><td className="num">{fmtN(h.e3)}{h.profitUsed && h.e3 != null ? "*" : ""}</td><td className="num">{fmtN(h.e5)}{h.profitUsed && h.e5 != null ? "*" : ""}</td></tr>)}</tbody></table></div>
        <div className="small muted">Compound growth (CAGR) of the last full year against 3 and 5 years earlier. Empty when a year is missing or was a loss. * net profit is used, because the Indian statements held have no per-share line; new shares issued would make the EPS figure lower.</div></div>}
      <div className="card"><h3>P/E cloud</h3>
        <svg viewBox="0 0 640 150" style={{ width: "100%", maxWidth: 900 }}>
          <line x1="30" x2="620" y1="120" y2="120" stroke="currentColor" opacity=".3" />
          {[0, 0.25, 0.5, 0.75, 1].map((t) => <text key={t} x={30 + t * 590} y="138" fontSize="10" textAnchor="middle" fill="currentColor" opacity=".7">{(t * maxPe).toFixed(0)}×</text>)}
          {cloud.map((c, i) => <g key={c.sym}><circle cx={30 + (c.pe / maxPe) * 590} cy={70 + ((i * 37) % 40) - 20} r={5 + 22 * Math.sqrt(c.weight / maxW)} fill={COLORS[i % COLORS.length]} fillOpacity=".35" stroke={COLORS[i % COLORS.length]}><title>{`${c.sym}: P/E ${c.pe.toFixed(1)}×, ${(c.weight * 100).toFixed(1)}% of the portfolio`}</title></circle><text x={30 + (c.pe / maxPe) * 590} y={74 + ((i * 37) % 40) - 20} fontSize="9" textAnchor="middle" fill="currentColor">{c.sym.slice(0, 8)}</text></g>)}
        </svg>
        <div className="small muted">Each bubble is a holding: left to right is its P/E, size is its weight. Vertical spread is only to keep names apart.</div></div>
      <div className="card"><h3>Quality grade and profit by holding</h3>
        {loading ? <div className="muted small">Loading statements…</div> : <div style={{ overflowX: "auto" }}><table className="tbl"><thead><tr><th>Holding</th><th className="num">Weight</th><th className="num">Grade</th><th className="num">ROE %</th><th className="num">Profit growth %/yr</th><th className="num">Cash / profit</th><th className="num">Debt / equity</th><th>Profit, last 5 years</th></tr></thead><tbody>
          {(fss || []).map((h) => { const p = Object.fromEntries((h.q?.parts || []).map((x) => [x.key, x.raw])); return <tr key={h.sec.id}><td>{h.sec.symbol}</td><td className="num">{(h.weight * 100).toFixed(1)}%</td><td className="num"><b>{h.q ? h.q.score : "—"}</b></td><td className="num">{fmtN(p.roe)}</td><td className="num">{fmtN(p.growth)}</td><td className="num">{fmtN(p.cash, 2)}</td><td className="num">{fmtN(p.debt, 2)}</td><td>{h.q ? <MiniProfit bars={h.q.bars} /> : <span className="muted small">no statements</span>}</td></tr>; })}</tbody></table></div>}
      </div>
    </div>
  );
}
