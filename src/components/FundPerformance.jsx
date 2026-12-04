// ETF fund performance panel (stock page of an ETF): returns vs the benchmark, risk and calendar years, from the
// heatmap's etf_performance table. Price returns only (no dividends).
import { useMemo } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { Pct } from "./ui.jsx";
import { PERF_PERIODS, PERF_RISK, PERF_NOTE, rankBy } from "../../engine/etfPerformance.js";

const f2 = (v) => (v == null ? "—" : v.toFixed(2));
export function FundPerformancePanel({ sec }) {
  const d = useData();
  const { data: all } = useAsync(() => (d.api.etfPerformance ? d.api.etfPerformance() : []), [d.api]);
  const p = useMemo(() => (all || []).find((x) => x.id === String(sec.id)) || null, [all, sec.id]);
  const peers = useMemo(() => (p ? (all || []).filter((x) => x.universe === p.universe) : []), [all, p]);
  if (!all) return null;
  if (!p) return <div className="card"><h3>Fund performance</h3><div className="small muted">Not computed for this fund yet.</div></div>;
  const r1 = rankBy(peers, "ret_1y"), r3 = rankBy(peers, "cagr_3y");
  const bench = { ret_1y: p.bench_ret_1y, cagr_3y: p.bench_cagr_3y, cagr_5y: p.bench_cagr_5y };
  return (
    <div className="card">
      <h3>Fund performance <span className="small muted">as of {p.asOf} · since {p.inception}</span></h3>
      <table className="tbl"><thead><tr><th></th>{PERF_PERIODS.map(([k, l]) => <th key={k} className="num">{l}</th>)}</tr></thead>
        <tbody>
          <tr><td>{sec.symbol}</td>{PERF_PERIODS.map(([k]) => <td key={k} className="num"><Pct v={p[k]} d={2} /></td>)}</tr>
          <tr><td className="muted">{p.benchmark || "Benchmark"}</td>{PERF_PERIODS.map(([k]) => <td key={k} className="num muted">{bench[k] != null ? <Pct v={bench[k]} d={2} /> : ""}</td>)}</tr>
          <tr><td className="muted">Difference (pp)</td>{PERF_PERIODS.map(([k]) => { const x = { ret_1y: p.excess_1y, cagr_3y: p.excess_3y, cagr_5y: p.excess_5y }[k]; return <td key={k} className="num">{x != null ? <Pct v={x} d={2} /> : ""}</td>; })}</tr>
        </tbody></table>
      <div className="grid g2" style={{ marginTop: 8 }}>
        <table className="tbl"><tbody>
          {PERF_RISK.map(([k, l]) => <tr key={k}><td className="muted">{l}</td><td className="num">{k.startsWith("max_dd") ? <Pct v={p[k]} d={1} /> : p[k] != null ? `${p[k].toFixed(1)}%` : "—"}</td></tr>)}
          <tr><td className="muted">Return / risk (1Y)</td><td className="num">{f2(p.return_risk_1y)}</td></tr>
          <tr><td className="muted">Beta / correlation vs {p.benchmark || "benchmark"} (1Y)</td><td className="num">{f2(p.beta_1y)} / {f2(p.corr_1y)}</td></tr>
          <tr><td className="muted">Rank among {p.market} ETFs: 1Y / 3Y CAGR</td><td className="num">{r1.rank(p) ?? "—"} of {r1.of} · {r3.rank(p) ?? "—"} of {r3.of}</td></tr>
        </tbody></table>
        <table className="tbl"><thead><tr><th>Calendar year</th><th className="num">Return</th></tr></thead>
          <tbody>{p.calendar.slice(0, 10).map((c) => <tr key={c.year}><td>{c.year}{c.year === new Date().getFullYear() ? " (to date)" : ""}</td><td className="num"><Pct v={c.ret} d={2} /></td></tr>)}</tbody></table>
      </div>
      <p className="legend-note">{PERF_NOTE}</p>
    </div>
  );
}
