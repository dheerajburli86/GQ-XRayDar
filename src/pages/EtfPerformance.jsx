// ETF fund performance (from the heatmap dashboard): every India and US ETF ranked on returns, risk and the
// difference to its benchmark. Price returns only (no dividends).
import { useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { PageHead, Seg, Select, Pct, StockLink, Loading, Empty } from "../components/ui.jsx";
import { DataTable } from "../components/DataTable.jsx";
import { EtfOverlap } from "../components/EtfOverlap.jsx";
import { sizeColumn } from "../components/pickers.jsx";
import { AddToWatchlist } from "../components/AddToWatchlist.jsx";
import { PERF_PERIODS, PERF_NOTE } from "../../engine/etfPerformance.js";

export default function EtfPerformance() {
  const d = useData();
  const { data, loading } = useAsync(() => (d.api.etfPerformance ? d.api.etfPerformance() : []), [d.api]);
  const [mkt, setMkt] = useState("India");
  const [type, setType] = useState("");
  const [minYears, setMinYears] = useState(0), [tab, setTab] = useState("rank");
  const [q, setQ] = useState("");
  const rows = useMemo(() => (data || []).filter((p) => p.market === mkt).map((p) => ({ ...p, sec: d.secById.get(p.id) || null }))
    .filter((r) => (!type || r.sec?.industryGroup === type) && (!minYears || (r.years || 0) >= minYears) && (!q || `${r.symbol} ${r.sec?.name || ""}`.toLowerCase().includes(q.toLowerCase()))), [data, mkt, type, minYears, q, d.secById]);
  const types = useMemo(() => [...new Set((data || []).filter((p) => p.market === mkt).map((p) => d.secById.get(p.id)?.industryGroup).filter(Boolean))].sort(), [data, mkt, d.secById]);
  const asOf = rows.reduce((m, r) => (r.asOf > m ? r.asOf : m), "");
  const P = (k, l, dd = 2) => ({ key: k, label: l, num: true, value: (r) => r[k], render: (r) => <Pct v={r[k]} d={dd} /> });
  return (
    <div className="page">
      <PageHead title="ETF fund performance" sub={`Every ${mkt} ETF ranked on returns, risk and its difference to the benchmark${asOf ? ` · as of ${asOf}` : ""}.`} />
      <Seg value={tab} onChange={setTab} options={[{ value: "rank", label: "Performance" }, { value: "overlap", label: "Compare what funds hold" }]} />
      {tab === "overlap" && <EtfOverlap />}
      {tab === "rank" && <><div className="row wrap" style={{ gap: 10 }}>
        <Seg value={mkt} onChange={setMkt} options={[{ value: "India", label: "India" }, { value: "US", label: "US" }]} />
        <Select label="Type" value={type} onChange={setType} options={[{ value: "", label: "All types" }, ...types.map((t) => ({ value: t, label: t }))]} />
        <Select label="History" value={String(minYears)} onChange={(v) => setMinYears(+v)} options={[["0", "Any"], ["1", "1 year +"], ["3", "3 years +"], ["5", "5 years +"], ["10", "10 years +"]].map(([value, label]) => ({ value, label }))} />
        <input placeholder="Search symbol or name" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 200 }} />
        <span className="small muted">{rows.length.toLocaleString("en-IN")} funds</span>
      </div>
      {loading && !data ? <Loading what="ETF performance" /> : !rows.length ? <Empty>No funds match.</Empty> : (
        <DataTable exportName={`etf_performance_${mkt}`} rows={rows} pageSize={100} initialSort={{ key: "ret_1y", dir: "desc" }} columns={[
          { key: "w", label: "", value: () => null, export: false, render: (r) => (r.sec ? <AddToWatchlist sec={r.sec} /> : null) },
          { key: "sym", label: "Fund", value: (r) => r.symbol, render: (r) => (r.sec ? <StockLink sec={r.sec} /> : r.symbol) },
          { key: "name", label: "Name", value: (r) => r.sec?.name || "", render: (r) => <span className="small">{r.sec?.name || "—"}</span> },
          { key: "type", label: "Type", value: (r) => r.sec?.industryGroup || "" },
          sizeColumn((r) => r.sec, { label: "AUM" }),
          ...PERF_PERIODS.map(([k, l]) => P(k, l)),
          { key: "ex1", label: "vs benchmark 1Y (pp)", num: true, value: (r) => r.excess_1y, render: (r) => <Pct v={r.excess_1y} d={2} /> },
          { key: "ex3", label: "vs benchmark 3Y (pp)", num: true, value: (r) => r.excess_3y, render: (r) => <Pct v={r.excess_3y} d={2} /> },
          { key: "vol", label: "Volatility 1Y", num: true, value: (r) => r.vol_1y, render: (r) => (r.vol_1y != null ? `${r.vol_1y.toFixed(1)}%` : "—") },
          P("max_dd_1y", "Max DD 1Y", 1), P("max_dd_all", "Max DD (all)", 1),
          { key: "rr", label: "Return / risk 1Y", num: true, value: (r) => r.return_risk_1y, render: (r) => r.return_risk_1y?.toFixed(2) ?? "—" },
          { key: "beta", label: "Beta 1Y", num: true, value: (r) => r.beta_1y, render: (r) => r.beta_1y?.toFixed(2) ?? "—" },
          { key: "inc", label: "Since", value: (r) => r.inception },
        ]} />
      )}
      <p className="legend-note">{PERF_NOTE} "vs benchmark" = fund return minus benchmark return, in percentage points. A ranking of past performance, not a recommendation.</p></>}
    </div>
  );
}
