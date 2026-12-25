// Which companies sit in an NSE index, from the index provider's own lists, with its own month-end weights where it publishes them; otherwise estimated from company size and labelled so.
import { useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { api, SERVER_ON } from "../lib/server.js";
import { DataTable } from "./DataTable.jsx";
import { indexKey } from "../../engine/indexWeights.js";
import { Select, Empty, Loading, StockLink } from "./ui.jsx";
const nice = (f) => f.replace(/^ind_|list\.csv$|_list\.csv$|\.csv$/gi, "").replace(/[_-]/g, " ").replace(/^nifty/i, "Nifty ").replace(/(\d+)/, " $1 ").replace(/\s+/g, " ").trim();
export function IndexMembers() {
  const d = useData(), [pick, setPick] = useState("");
  const { data: idx, error } = useAsync(() => (SERVER_ON ? api("GET", "/api/index-members") : null), []);
  const files = idx?.files || [], file = pick || files.find((f) => f.file === "ind_nifty50list.csv")?.file || files[0]?.file;
  const { data } = useAsync(() => (file ? api("GET", `/api/index-members?file=${encodeURIComponent(file)}`) : null), [file]);
  const { data: wl } = useAsync(() => (SERVER_ON ? api("GET", "/api/index-weights").catch(() => null) : null), []);
  const official = useMemo(() => { const k = indexKey(nice(file || "")); return (wl?.indices || []).find((x) => indexKey(x.index_name) === k)?.index_name || null; }, [wl, file]);
  const { data: ow } = useAsync(() => (official ? api("GET", `/api/index-weights?index=${encodeURIComponent(official)}`).catch(() => null) : null), [official]);
  const bySym = useMemo(() => new Map((d.secs || []).filter((s) => s.country === "India" && s.assetClass === "Stock").map((s) => [s.symbol, s])), [d.secs]);
  if (!SERVER_ON) return <Empty>This list needs the TA server.</Empty>;
  if (error) return <Empty>The index lists could not be loaded. Please try again.</Empty>;
  if (!idx) return <Loading what="index lists" />;
  const rows = (data?.rows || []).map((r) => ({ ...r, sec: bySym.get(r.symbol) || null })), cap = (r) => r.sec?.capLocal || 0, total = rows.reduce((s, r) => s + cap(r), 0);
  const wBy = new Map((official && ow?.rows ? ow.rows : []).map((r) => [r.symbol, r.weight])), real = wBy.size > 0, asOf = real ? ow.rows[0].d : null;
  return <div className="stack">
    <Select label="Index" value={file} onChange={setPick} options={files.map((f) => ({ value: f.file, label: `${nice(f.file)} (${f.n})` }))} />
    <DataTable title={`${nice(file || "")}: ${rows.length} Companies`} exportName="index_members" tableId="idxmem" rows={rows} rowKey={(r) => r.symbol} pageSize={60} initialSort={{ key: "w", dir: "desc" }} columns={[
      { key: "s", label: "Symbol", value: (r) => r.symbol, render: (r) => (r.sec ? <StockLink sec={r.sec} /> : r.symbol) }, { key: "n", label: "Company", value: (r) => r.company }, { key: "i", label: "Industry", value: (r) => r.industry },
      { key: "w", label: real ? "Official Weight %" : "Estimated Weight %", num: true, value: (r) => (real ? wBy.get(r.symbol) ?? null : total && cap(r) ? +((cap(r) / total) * 100).toFixed(2) : null) }]} />
    <p className="legend-note">Members are from NSE Indices&apos; own lists, refreshed weekly. {real ? `Weights are NSE Indices' own, at the close of ${asOf}. A company added since then has none yet.` : <>Official weights count only freely traded shares and are not published to us: the weights here are estimates from full company size, so they differ from the official ones.</>}</p></div>;
}
