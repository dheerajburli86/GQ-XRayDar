// Ideas from filings: companies whose promoters raised their holding last quarter, and rating filings that speak of an upgrade. A list to look at, not advice.
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { DataTable } from "./DataTable.jsx";
import { Empty, Loading, StockLink } from "./ui.jsx";
import { promoterBuys } from "../../engine/ideas.js";
const ago = (n) => new Date(Date.now() + 5.5 * 3600_000 - n * 86400_000).toISOString().slice(0, 10);
export function Ideas() {
  const d = useData();
  const { data, error } = useAsync(async () => Promise.all([d.api.promoterAll ? d.api.promoterAll(ago(400)) : [], d.api.filings ? d.api.filings({ since: ago(120), cats: ["Credit rating"] }) : []]), []);
  if (error) return <Empty>This could not be loaded. Please try again.</Empty>;
  if (!data) return <Loading what="filings" />;
  const buys = promoterBuys(data[0]), ups = data[1].filter((r) => /upgrad/i.test(r.text || ""));
  const S = (id, sym) => { const s = d.secById.get(id); return s ? <StockLink sec={s} /> : <span>{sym}</span>; };
  return <div className="stack">
    <DataTable title="Promoters Raised Their Holding" exportName="promoter_buying" tableId="promobuy" rows={buys} rowKey={(r) => r.symbol} pageSize={25} initialSort={{ key: "c", dir: "desc" }} columns={[{ key: "s", label: "Stock", value: (r) => r.symbol, render: (r) => S(r.instrument_id, r.symbol) }, { key: "n", label: "Company", value: (r) => r.name }, { key: "w", label: "Before %", num: true, value: (r) => r.was }, { key: "p", label: "Now %", num: true, value: (r) => r.now }, { key: "c", label: "Change (points)", num: true, value: (r) => r.change }, { key: "d", label: "Quarter", value: (r) => r.d }]} />
    <DataTable title="Rating Upgrades Filed (Last 120 Days)" exportName="upgrades" tableId="upgrades" rows={ups} rowKey={(r) => r.id} pageSize={25} columns={[{ key: "at", label: "Date", value: (r) => String(r.at).slice(0, 10) }, { key: "s", label: "Stock", value: (r) => r.symbol, render: (r) => S(r.instrument_id, r.symbol) }, { key: "t", label: "As Filed", w: 420, value: (r) => r.text, render: (r) => <span style={{ whiteSpace: "normal" }}>{r.text}</span> }, { key: "u", label: "Document", value: (r) => r.url || "", render: (r) => (r.url ? <a href={r.url} target="_blank" rel="noreferrer">Open</a> : "—") }]} />
    <p className="legend-note">A promoter can raise a holding for many reasons, including a new share issue, and a filing that says &quot;upgrade&quot; may be about another instrument or company, so open the document.</p></div>;
}
