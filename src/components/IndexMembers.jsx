// Which companies sit in an NSE or BSE index, and how much each one weighs. The line under the table always says where the weights come from: the index
// company's own file, a fund that copies the index, a wider index, or (last choice) full company size.
import { useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { api, SERVER_ON } from "../lib/server.js";
import { DataTable } from "./DataTable.jsx";
import { indexKey, symbolKey } from "../../engine/indexWeights.js";
import { Select, Empty, Loading, StockLink } from "./ui.jsx";
const nice = (f) => f.replace(/^ind_|list\.csv$|_list\.csv$|\.csv$/gi, "").replace(/[_-]/g, " ").replace(/^nifty/i, "Nifty ").replace(/(\d+)/, " $1 ").replace(/\s+/g, " ").trim();
const KIND = { official: ["Official Weight %", (r) => `Weights are NSE Indices' own, at the close of ${r.d}.`], fund: ["Weight %", (r) => `Weights are the ${r.source.replace(/^Holdings/, "holdings")} at ${r.d}, a fund that copies this index. They can differ from the official ones by a few hundredths of a point.`],
  derived: ["Weight %", (r) => `${r.source}, at ${r.d}: this index weighs companies the same way, so each weight follows from the wider index.`], estimate: ["Estimated Weight %", (r) => `${r.source}, at ${r.d}. BSE may cap how much one company can weigh here, and that cap is not applied, so treat these as estimates.`] };
export function IndexMembers() {
  const d = useData(), [pick, setPick] = useState("");
  const { data: idx, error } = useAsync(() => (SERVER_ON ? api("GET", "/api/index-members") : null), []);
  const { data: wl } = useAsync(() => (SERVER_ON ? api("GET", "/api/index-weights").catch(() => null) : null), []);
  const opts = useMemo(() => {
    const proper = new Map((wl?.indices || []).map((x) => [indexKey(x.index_name), x.index_name]));
    const files = (idx?.files || []).map((f) => ({ value: f.file, name: proper.get(indexKey(nice(f.file))) || nice(f.file), n: f.n })), have = new Set(files.map((f) => indexKey(f.name)));
    const more = (wl?.indices || []).filter((x) => !have.has(indexKey(x.index_name))).map((x) => ({ value: `w:${x.index_name}`, name: x.index_name, n: x.n }));
    return [...files, ...more].sort((a, b) => /^bse/i.test(a.name) - /^bse/i.test(b.name) || a.name.localeCompare(b.name, "en", { numeric: true }));
  }, [idx, wl]);
  const cur = opts.find((o) => o.value === pick) || opts.find((o) => indexKey(o.name) === "nifty50") || opts[0], file = cur && !cur.value.startsWith("w:") ? cur.value : null;
  const { data } = useAsync(() => (file ? api("GET", `/api/index-members?file=${encodeURIComponent(file)}`) : null), [file]);
  const wName = useMemo(() => { if (!cur) return null; const k = indexKey(cur.name); return (wl?.indices || []).find((x) => indexKey(x.index_name) === k)?.index_name || null; }, [wl, cur]);
  const { data: ow } = useAsync(() => (wName ? api("GET", `/api/index-weights?index=${encodeURIComponent(wName)}`).catch(() => null) : null), [wName]);
  const bySym = useMemo(() => new Map((d.secs || []).filter((s) => s.country === "India" && s.assetClass === "Stock").map((s) => [symbolKey(s.symbol), s])), [d.secs]);
  if (!SERVER_ON) return <Empty>This list needs the TA server.</Empty>;
  if (error) return <Empty>The index lists could not be loaded. Please try again.</Empty>;
  if (!idx) return <Loading what="index lists" />;
  const wRows = (wName && ow?.rows) || [], wBy = new Map(wRows.map((r) => [symbolKey(r.symbol), r.weight])), first = wRows[0], kind = first ? KIND[first.kind] || KIND.official : null;
  const list = file ? data?.rows || [] : wRows.map((r) => ({ symbol: r.symbol, company: r.name, industry: r.industry }));
  const rows = list.map((r) => ({ ...r, sec: bySym.get(symbolKey(r.symbol)) || null })), cap = (r) => r.sec?.capLocal || 0, total = rows.reduce((s, r) => s + cap(r), 0);
  return <div className="stack">
    <Select label="Index" value={cur?.value} onChange={setPick} options={opts.map((o) => ({ value: o.value, label: `${o.name} (${o.n})` }))} />
    <DataTable title={`${cur?.name || ""}: ${rows.length} Companies`} exportName="index_members" tableId="idxmem" rows={rows} rowKey={(r) => r.symbol} pageSize={60} initialSort={{ key: "w", dir: "desc" }} columns={[
      { key: "s", label: "Symbol", value: (r) => r.symbol, render: (r) => (r.sec ? <StockLink sec={r.sec} /> : r.symbol) }, { key: "n", label: "Company", value: (r) => r.sec?.name || r.company }, { key: "i", label: "Industry", value: (r) => r.industry || r.sec?.industryGroup || "" },
      { key: "w", label: kind ? kind[0] : "Estimated Weight %", num: true, value: (r) => (kind ? wBy.get(symbolKey(r.symbol)) ?? null : total && cap(r) ? +((cap(r) / total) * 100).toFixed(2) : null), render: (r) => { const v = kind ? wBy.get(symbolKey(r.symbol)) : total && cap(r) ? (cap(r) / total) * 100 : null; return v == null ? "—" : v.toFixed(2); } }]} />
    <p className="legend-note">{file ? "Members are from NSE Indices' own lists, refreshed weekly. " : ""}{kind ? `${kind[1](first)}${file ? " A company added since then has none yet." : ""}` : "Official weights count only freely traded shares. For this index we have no published weights yet, so these are estimates from full company size."}</p></div>;
}
