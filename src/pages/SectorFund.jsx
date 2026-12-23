// Sector Fundamentals (tracker 1.10-02): the middle company of every sector or industry on P/E, return on equity, growth, margins and debt.
import { useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { PageHead, MarketBar, Seg, Select, StockLink } from "../components/ui.jsx";
import { DataTable } from "../components/DataTable.jsx";
import { navigate } from "../lib/router.js";
import { sectorMedians, SECTOR_FIELDS } from "../../engine/sectorFund.js";

const MKT = { India: "India", US: "United States" };
export default function SectorFund({ route }) {
  const d = useData(), q = route.query;
  const m = ["India", "US", "Global"].includes(q.m) ? q.m : ["India", "US", "Global"].includes(d.settings.market) ? d.settings.market : "India";
  const by = q.by === "industry" ? "industry" : "sector", open = q.g || null;
  const [min, setMin] = useState("0");
  const pool = useMemo(() => d.rows.filter((r) => (r.sec.assetClass || "Stock") === "Stock" && !r.sec.dormant && (!MKT[m] || r.sec.country === MKT[m]) && (!+min || (r.sec.capUsdNow ?? r.sec.capUsd ?? 0) >= +min)), [d.rows, m, min]);
  const keyOf = useMemo(() => (r) => (by === "industry" ? (MKT[m] ? r.sec.industryGroup : r.sec.gicsIndustryGroup || r.sec.industryGroup) : MKT[m] ? r.sec.sector : r.sec.gicsSector || r.sec.sector), [by, m]);
  const rows = useMemo(() => sectorMedians(pool, keyOf), [pool, keyOf]);
  const inside = open ? pool.filter((r) => keyOf(r) === open) : [];
  const num = (k, l, f, title) => ({ key: k, label: l, num: true, title, value: f, render: (r) => { const v = f(r); return v == null ? "—" : v.toFixed(1); } });
  return (
    <div className="page">
      <MarketBar value={m} options={["India", "US", "Global"].map((v) => ({ value: v, label: v }))} onChange={(v) => navigate("sectorfund", { m: v, by })} />
      <PageHead title="Sector Fundamentals" sub="The middle company of each sector: half of its companies are above the figure and half below, so one giant or one odd number does not move it.">
        <Seg value={by} options={[{ value: "sector", label: "Sectors" }, { value: "industry", label: "Industries" }]} onChange={(v) => navigate("sectorfund", { m, by: v })} />
        <Select label="Company size" value={min} onChange={(v) => setMin(v || "0")} options={[["0", "All companies"], ["100000000", "$100M and above"], ["1000000000", "$1B and above"]].map(([value, label]) => ({ value, label }))} />
      </PageHead>
      <DataTable title={by === "industry" ? "Industries, Middle Company" : "Sectors, Middle Company"} exportName={`sector_fundamentals_${m}`} tableId="sectorfund" rows={rows} rowKey={(r) => r.name} pageSize={60} initialSort={{ key: "n", dir: "desc" }} onRowClick={(r) => navigate("sectorfund", { m, by, g: r.name })} selectedId={open}
        columns={[{ key: "name", label: by === "industry" ? "Industry" : "Sector", value: (r) => r.name }, { key: "n", label: "Companies", num: true, value: (r) => r.n },
          ...SECTOR_FIELDS.map((f) => num(f.key, f.label, (r) => r[f.key], f.title)), { key: "loss", label: "Making a loss %", num: true, value: (r) => r.loss, render: (r) => (r.loss == null ? "—" : `${r.loss.toFixed(0)}%`) }]} />
      {open && <DataTable title={`${open}: Every Company`} exportName={`sector_${open}`} tableId="sectorfund-stocks" rows={inside} rowKey={(r) => r.id} pageSize={50} initialSort={{ key: "cap", dir: "desc" }} columns={[
        { key: "s", label: "Stock", value: (r) => r.sec.symbol, render: (r) => <StockLink sec={r.sec} /> }, { key: "name", label: "Company", value: (r) => r.sec.name }, { key: "cap", label: "Market cap ($M)", num: true, value: (r) => { const c = r.sec.capUsdNow ?? r.sec.capUsd; return c ? Math.round(c / 1e6) : null; }, render: (r) => { const c = r.sec.capUsdNow ?? r.sec.capUsd; return c ? Math.round(c / 1e6).toLocaleString("en-US") : "—"; } },
        ...SECTOR_FIELDS.map((f) => num(f.key, f.label, (r) => r.flat[f.key] ?? null, f.title))]} />}
      <p className="legend-note">Click a row to see its companies. P/E uses only companies that made a profit. A figure needs at least 5 companies that report it. From the statements held (last four quarters where available).</p>
    </div>
  );
}
