// Raw materials against the businesses that buy or sell them: commodity moves as a heat grid, and the listed companies linked to each.
import { spreads } from "../../engine/spreads.js";
import { useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { loadInstrument } from "../lib/series.js";
import { commonSubIndustry } from "../../engine/subIndustryCommon.js";
import { rawMaterialsOf, NAMES, RAW_MATERIAL_KEYS } from "../../engine/rawMaterials.js";
import { HeatGrid } from "./FundSvg.jsx";
import { DataTable } from "./DataTable.jsx";
import { Empty, Loading, Pct, Seg, Select, StockLink } from "./ui.jsx";
const WIN = [["1 week", 7], ["1 month", 30], ["3 months", 91], ["6 months", 182], ["1 year", 365]];
const chg = (s, days) => { const t = new Date(Date.parse(s.time.at(-1)) - days * 864e5).toISOString().slice(0, 10); let i = s.time.length - 1; while (i > 0 && s.time[i] > t) i--; return s.time[i] <= t && s.close[i] > 0 ? (s.close.at(-1) / s.close[i] - 1) * 100 : null; };
export function RawHeat() {
  const d = useData(), [pick, setPick] = useState(null), [mkt, setMkt] = useState("India"), [side, setSide] = useState("");
  const { data } = useAsync(async () => (await Promise.all(RAW_MATERIAL_KEYS.map(async (k) => { const s = await loadInstrument(d.api, { kind: "x", key: k }, d).catch(() => null); return s?.close?.length > 5 ? { k, name: NAMES[k], asOf: s.time.at(-1), v: WIN.map(([, n]) => chg(s, n)) } : null; }))).filter(Boolean).sort((a, b) => (b.v[1] ?? -99) - (a.v[1] ?? -99)), [d.api]);
  const cur = pick || data?.[0]?.k;
  const rows = useMemo(() => (d.secs || []).filter((s) => s.assetClass === "Stock" && s.country === mkt).map((s) => { const m = rawMaterialsOf(commonSubIndustry(s.subIndustry)); return m && (m.buys.includes(cur) || m.sells.includes(cur)) ? { sec: s, side: m.sells.includes(cur) ? "Sells it" : "Buys it", why: m.why, flat: d.rowById.get(s.id)?.flat } : null; }).filter((r) => r && (!side || r.side === side)), [d.secs, d.rowById, cur, mkt, side]);
  if (!data) return <Loading what="commodity prices" />;
  if (!data.length) return <Empty>No commodity prices held.</Empty>;
  const c = data.find((x) => x.k === cur);
  return <div className="stack">
    <div className="card"><HeatGrid title="Change in world price, % (dollars)" signed rows={data.map((x) => ({ label: x.name, cells: x.v.map((v) => ({ v: v == null ? null : Math.round(v * 10) / 10 })) }))} cols={WIN.map(([l]) => l)} max={30} note={`Latest prices to ${data.map((x) => x.asOf).sort().at(-1)}`} /></div>
    <Spreads />
    <div className="row wrap" style={{ gap: 8 }}><Select label="Commodity" value={cur} onChange={setPick} options={data.map((x) => ({ value: x.k, label: x.name }))} /><Seg value={mkt} onChange={setMkt} options={["India", "United States"].map((v) => ({ value: v, label: v }))} /><Seg value={side} onChange={setSide} options={[{ value: "", label: "All" }, { value: "Buys it", label: "A cost for them" }, { value: "Sells it", label: "They sell it" }]} /></div>
    <div className="note">{c.name} is {c.v[1] == null ? "—" : `${c.v[1] >= 0 ? "up" : "down"} ${Math.abs(c.v[1]).toFixed(1)}%`} in a month. A higher price usually helps the companies that sell it and raises costs for those that buy it.</div>
    <DataTable title={`Companies Linked To ${c.name}`} exportName="raw_material_companies" tableId="rawheat" rows={rows} rowKey={(r) => r.sec.id} pageSize={50} initialSort={{ key: "cap", dir: "desc" }} columns={[{ key: "s", label: "Stock", value: (r) => r.sec.symbol, render: (r) => <StockLink sec={r.sec} /> }, { key: "n", label: "Company", value: (r) => r.sec.name }, { key: "side", label: "Link", value: (r) => r.side }, { key: "sub", label: "Business", value: (r) => r.sec.subIndustry || "" },
      { key: "cap", label: "Market cap", num: true, value: (r) => r.sec.capUsdNow || r.sec.capUsd || 0, render: (r) => (mkt === "India" ? (r.sec.capLocal ? `₹${Math.round(r.sec.capLocal / 1e7).toLocaleString("en-IN")} Cr` : "—") : r.sec.capUsd ? `$${(r.sec.capUsd / 1e9).toFixed(1)}B` : "—") }, { key: "m", label: "Share price, 1 month", num: true, value: (r) => r.flat?.ret1M ?? null, render: (r) => <Pct v={r.flat?.ret1M} /> }, { key: "w", label: "Why", w: 260, value: (r) => r.why, render: (r) => <span style={{ whiteSpace: "normal" }}>{r.why}</span> }]} />
    <p className="legend-note">The link comes from the kind of business, not from each company&apos;s accounts. Contracts and hedges can protect a company from a price change.</p></div>;
}

/** Margins and ratios between the commodity prices (engine/spreads.js). */
function Spreads() {
  const d = useData();
  const { data } = useAsync(async () => spreads(Object.fromEntries(await Promise.all(["RBUSD", "HOUSD", "CLUSD", "BZUSD", "GCUSD", "SIUSD", "HGUSD", "ALIUSD"].map(async (k) => [k, await loadInstrument(d.api, { kind: "x", key: k }, d).catch(() => null)])))), []);
  if (!data?.length) return null;
  const f = (v) => (v == null ? "—" : v.toFixed(1));
  return <div className="card"><h4 style={{ margin: "0 0 4px" }}>Spreads And Ratios</h4><div className="tbl-wrap"><table className="tbl"><thead><tr><th>What</th><th className="num">Now</th><th className="num">A Month Ago</th><th className="num">A Year Ago</th><th>Matters To</th></tr></thead>
    <tbody>{data.map((s) => <tr key={s.key}><td>{s.name}</td><td className="num">{f(s.now)}</td><td className="num">{f(s.monthAgo)}</td><td className="num">{f(s.yearAgo)}</td><td>{s.who}</td></tr>)}</tbody></table></div>
    <div className="small muted">World futures prices in dollars, a rough guide to a margin. A company&apos;s own margin also depends on taxes, contracts and costs.</div></div>;
}
