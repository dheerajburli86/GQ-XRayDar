// Market Cap Weighted Sector Performance (Analysis Centre; renamed and switched from the median stock to market-cap
// weights at the Dec 9 2026 meeting): every sector of India, the US or the world on one table: its cap-weighted return,
// how many of its stocks are in an uptrend, its GLOCOM / LOCOM band (in-house members only) and its leaders.
// India and US use the sectors the dashboard publishes for them; Global uses GICS, as every cross-market view does.
import { useMemo } from "react";
import { useData } from "../data/store.jsx";
import { navigate, href } from "../lib/router.js";
import { PageHead, MarketBar, Pct, Seg } from "../components/ui.jsx";
import { DataTable } from "../components/DataTable.jsx";
import { glocomBand } from "../../engine/glocom.js";
import { fmtNum } from "../lib/format.js";
import { capOf } from "../../engine/turnover.js";

const MKT = { India: "India", US: "United States" };
/** Market-cap weighted mean of one field; stocks with no cap do not count; with no cap in the group, the plain average. */
const capWeighted = (rs, get) => {
  let ws = 0, wt = 0, sum = 0, n = 0;
  for (const r of rs) { const v = get(r); if (v == null || !Number.isFinite(v)) continue; sum += v; n++; const c = capOf(r.sec); if (c > 0) { ws += c * v; wt += c; } }
  return wt > 0 ? ws / wt : n ? sum / n : null;
};
const median = (a) => { const v = a.filter((x) => x != null && Number.isFinite(x)).sort((x, y) => x - y); if (!v.length) return null; const m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
const HS = ["1W", "1M", "3M", "6M", "12M"];

// Shown as "coming soon" for now (owner / Alok Sir, 10 Dec 2026): the page below is built and held back. Set SECTORAL_READY to true to open it.
const SECTORAL_READY = false;

export default function SectorAnalysis({ route }) {
  if (!SECTORAL_READY) return <div className="stack"><div className="card coming-soon"><div className="cs-badge">Coming soon</div><h1>Sectoral</h1><p className="muted">Sector and industry performance for India, the US and the world, with returns weighted by market cap.</p></div></div>;
  return <SectorAnalysisLive route={route} />;
}

function SectorAnalysisLive({ route }) {
  const d = useData();
  const q = route.query;
  const mkt = ["India", "US", "Global"].includes(q.m) ? q.m : d.settings.market === "US" ? "US" : d.settings.market === "Global" ? "Global" : "India";
  const by = q.by === "industry" ? "industry" : "sector";
  const rows = useMemo(() => {
    const country = MKT[mkt];
    const pool = d.rows.filter((r) => (r.sec.assetClass || "Stock") === "Stock" && !r.sec.dormant && (!country || r.sec.country === country));
    const key = (r) => (by === "industry" ? (country ? r.sec.industryGroup : r.sec.gicsIndustryGroup || r.sec.industryGroup) : country ? r.sec.sector : r.sec.gicsSector || r.sec.sector);
    const groups = new Map();
    for (const r of pool) { const k = key(r); if (!k || k === "Others") continue; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
    const rk = (h) => (country ? `ret${h}` : `retUsd${h}`);
    return [...groups].filter(([, rs]) => rs.length >= 3).map(([name, rs]) => {
      const out = { id: name, name, n: rs.length };
      for (const h of HS) out[h] = capWeighted(rs, (r) => r.flat[rk(h)]);
      out.bull = (rs.filter((r) => r.flat.mmaW === "bull").length / rs.length) * 100;
      out.rsi = median(rs.map((r) => r.flat.rsiW));
      const g = rs.find((r) => r.flat[by === "industry" ? "industryGlocom" : "sectorGlocom"])?.flat;
      out.band = g ? g[by === "industry" ? "industryGlocom" : "sectorGlocom"] : null;
      out.bandCode = g ? g[by === "industry" ? "industryGlocomCode" : "sectorGlocomCode"] : null;
      out.leaders = [...rs].filter((r) => r.flat[rk("3M")] != null).sort((a, b) => b.flat[rk("3M")] - a.flat[rk("3M")]).slice(0, 3);
      return out;
    }).sort((a, b) => (b["3M"] ?? -1e9) - (a["3M"] ?? -1e9));
  }, [d.rows, mkt, by]);
  const country = MKT[mkt];
  const heat = (name) => navigate("heatmap", country ? { cat: mkt === "US" ? "us" : "india", level: "stocks", country, sector: name } : { cat: "global", level: "stocks", sector: name });
  return (
    <div className="stack">
      <MarketBar value={mkt} options={["India", "US", "Global"].map((v) => ({ value: v, label: v }))} onChange={(v) => navigate("sectors", { ...q, m: v })} />
      <PageHead title={`Market Cap Weighted Sector Performance · ${mkt === "Global" ? "Global" : mkt} Equities`} sub={`Each row is one ${by} of ${mkt === "Global" ? "the world (GICS)" : mkt}. Returns are weighted by market cap (${country ? "local currency" : "USD"}), so larger companies count for more, as in a sector index. Select a row to open its Heatmap.`}>
        <Seg value={by} options={[{ value: "sector", label: "Sectors" }, { value: "industry", label: "Industries" }]} onChange={(v) => navigate("sectors", { ...q, m: mkt, by: v })} />
      </PageHead>
      <div className="card">
        <h3 className="tbl-title">{by === "industry" ? "Industries" : "Sectors"} by Market Cap Weighted Return</h3>
        <DataTable rows={rows} exportName={`sectors ${mkt}`} pageSize={50} onRowClick={(r) => heat(r.name)} columns={[
          { key: "name", label: by === "industry" ? "Industry" : "Sector", value: (r) => r.name, render: (r) => <a href={href("heatmap", country ? { cat: mkt === "US" ? "us" : "india", level: "stocks", country, sector: r.name } : { cat: "global", level: "stocks", sector: r.name })} onClick={(e) => e.stopPropagation()}><b>{r.name}</b></a> },
          { key: "n", label: "Stocks", num: true, value: (r) => r.n },
          ...HS.map((h) => ({ key: h, label: h, num: true, value: (r) => r[h], render: (r) => <Pct v={r[h]} /> })),
          { key: "bull", label: "% in Uptrend (Weekly MMA)", num: true, value: (r) => r.bull, render: (r) => `${fmtNum(r.bull, 0)}%` },
          { key: "rsi", label: "Median RSI (W)", num: true, value: (r) => r.rsi, render: (r) => fmtNum(r.rsi, 0) },
          { key: "band", label: mkt === "India" ? "LOCOM" : "GLOCOM", value: (r) => r.bandCode ?? 9, exportValue: (r) => r.band || "", exportAlso: [{ label: `${mkt === "India" ? "LOCOM" : "GLOCOM"} code`, value: (r) => r.bandCode ?? "" }], render: (r) => (r.band ? <span className="badge" style={{ background: glocomBand(r.bandCode).bg, color: glocomBand(r.bandCode).fg }}>{r.band}</span> : <span className="muted">—</span>) },
          { key: "lead", label: "Leaders (3M)", value: (r) => r.leaders.map((x) => x.sec.symbol).join(", "), render: (r) => <span className="row" style={{ gap: 6 }}>{r.leaders.map((x) => <a key={x.id} href={href(`stock/${x.id}`)} onClick={(e) => e.stopPropagation()}>{x.sec.symbol}</a>)}</span> },
        ]} />
      </div>
      <div className="small muted">Groups with fewer than 3 stocks are left out. Returns are weighted by each stock's market cap; stocks without a known market cap do not count towards them. % in Uptrend = the share of stocks whose weekly moving-average ribbon is in bullish order.</div>
    </div>
  );
}
