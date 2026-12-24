// Orders won, read from the filings: the amount named in the document and how large it is against the company's last four quarters of sales.
import { useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { api, SERVER_ON } from "../lib/server.js";
import { DataTable } from "./DataTable.jsx";
import { Select, Empty, StockLink } from "./ui.jsx";
export function Orders() {
  const d = useData(), [days, setDays] = useState(90), [min, setMin] = useState("");
  const { data, loading, error } = useAsync(() => (SERVER_ON ? api("GET", `/api/orders?days=${days}`) : { rows: [] }), [days]);
  const rows = useMemo(() => (data?.rows || []).map((r) => ({ ...r, sec: d.secById.get(r.instrument_id) || null })).filter((r) => !min || (r.share != null && r.share >= +min)), [data, d.secById, min]);
  if (!SERVER_ON) return <Empty>Orders need the TA server.</Empty>;
  if (error) return <Empty>Orders could not be loaded. Please try again.</Empty>;
  const all = data?.rows || [], named = all.filter((r) => r.amount != null).length, wait = all.filter((r) => !r.read).length;
  return <DataTable title="Orders Won" tableId="orders" exportName="orders" rows={rows} rowKey={(r) => r.id} pageSize={50} initialSort={{ key: "at", dir: "desc" }} maxHeight={900}
    toolbar={<><Select label="Period" value={String(days)} onChange={(v) => setDays(+v)} options={[7, 30, 90, 180, 365].map((n) => ({ value: String(n), label: `Last ${n} days` }))} /><Select label="Size against yearly sales" value={min} onChange={(v) => setMin(v || "")} allowEmpty="Any" options={[["0.05", "5% or more"], ["0.1", "10% or more"], ["0.25", "25% or more"], ["0.5", "50% or more"]].map(([value, label]) => ({ value, label }))} />
      <span className="small muted">{loading ? "Loading…" : `${named} of ${all.length} filings name an amount${wait ? `; ${wait} still to be read` : ""}.`}</span></>}
    columns={[{ key: "at", label: "Date", value: (r) => r.at, render: (r) => r.at.slice(0, 10) }, { key: "stock", label: "Stock", value: (r) => r.symbol, render: (r) => (r.sec ? <StockLink sec={r.sec} /> : r.symbol) }, { key: "name", label: "Company", value: (r) => r.name },
      { key: "amount", label: "Order Value (₹ Cr)", num: true, value: (r) => r.amount, render: (r) => (r.amount == null ? <span className="muted">{r.read ? "Not named" : "Not read yet"}</span> : <span title={r.quote || ""}>{r.amount.toLocaleString("en-IN", { maximumFractionDigits: 2 })}</span>) },
      { key: "sales", label: "Sales, Last 4 Quarters (₹ Cr)", num: true, value: (r) => r.sales, render: (r) => (r.sales == null ? "—" : <span title={`Four filed quarters up to ${r.upto}`}>{Math.round(r.sales).toLocaleString("en-IN")}</span>) },
      { key: "share", label: "Order As % Of Sales", num: true, value: (r) => r.share, render: (r) => (r.share == null ? "—" : `${(r.share * 100).toFixed(1)}%`) },
      { key: "quote", label: "Words In The Filing", w: 420, value: (r) => r.quote || r.text, render: (r) => <span style={{ whiteSpace: "normal" }}>{r.quote || r.text}</span> }, { key: "url", label: "Document", value: (r) => r.url || "", render: (r) => (r.url ? <a href={r.url} target="_blank" rel="noreferrer">Open</a> : "—") }]} />;
}
