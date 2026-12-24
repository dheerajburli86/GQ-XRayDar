// Auditor, director and manager changes, and related-party disclosures (Filings page).
import { useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { DataTable } from "./DataTable.jsx";
import { Badge, Empty, Loading, Select, StockLink } from "./ui.jsx";
import { peopleChange, peopleSummary, PEOPLE_KINDS } from "../../engine/peopleChanges.js";
const ago = (n) => new Date(Date.now() + 5.5 * 3600_000 - n * 86400_000).toISOString().slice(0, 10);
export function PeopleChanges() {
  const d = useData(), [days, setDays] = useState(30), [kind, setKind] = useState("");
  const { data, loading, error } = useAsync(() => (d.api.filings ? d.api.filings({ since: ago(days) }) : []), [d.api, days]);
  const all = (data || []).map((r) => { const c = peopleChange(r.topic, r.text); return c ? { ...r, ...c } : null; }).filter(Boolean), rows = all.filter((r) => !kind || r.kind === kind), sum = peopleSummary(all);
  const S = (r) => { const s = d.secById.get(r.instrument_id || r.id); return s ? <StockLink sec={s} /> : <span>{r.symbol}</span>; };
  if (error) return <Empty>Filings could not be loaded. Please try again.</Empty>;
  return <div className="stack">
    <div className="row wrap" style={{ gap: 8 }}><Select label="Period" value={String(days)} onChange={(v) => setDays(+v)} options={[7, 30, 90, 180].map((n) => ({ value: String(n), label: `Last ${n} days` }))} /><Select label="Kind" value={kind} onChange={(v) => setKind(v || "")} allowEmpty="All kinds" options={PEOPLE_KINDS} /></div>
    {loading && !data ? <Loading what="filings" /> : <>
      <DataTable title="Companies To Look At" exportName="people_exits" tableId="people-sum" rows={sum} rowKey={(r) => r.symbol} pageSize={15} columns={[{ key: "s", label: "Stock", value: (r) => r.symbol, render: (r) => S({ symbol: r.symbol, id: r.id }) }, { key: "n", label: "Company", value: (r) => r.name }, { key: "l", label: "People who left", num: true, value: (r) => r.left }, { key: "j", label: "People who joined", num: true, value: (r) => r.joined }, { key: "a", label: "Auditor filings", num: true, value: (r) => r.auditor }, { key: "d", label: "Latest", value: (r) => r.last.slice(0, 10) }]} />
      <DataTable title="Every Change Filed" exportName="people_changes" tableId="people" rows={rows} rowKey={(r) => r.id} pageSize={50} initialSort={{ key: "at", dir: "desc" }} columns={[{ key: "at", label: "Date", value: (r) => r.at, render: (r) => String(r.at).slice(0, 10) }, { key: "s", label: "Stock", value: (r) => r.symbol, render: S }, { key: "n", label: "Company", value: (r) => r.name }, { key: "k", label: "About", value: (r) => r.kind, render: (r) => <Badge kind={r.kind === "Auditor" ? "a" : ""}>{r.kind}</Badge> }, { key: "m", label: "What happened", value: (r) => r.move }, { key: "t", label: "As filed", w: 420, value: (r) => r.text, render: (r) => <span style={{ whiteSpace: "normal" }}>{r.text}</span> }, { key: "u", label: "Document", value: (r) => r.url || "", render: (r) => (r.url ? <a href={r.url} target="_blank" rel="noreferrer">Open</a> : "—") }]} />
      <p className="legend-note">&quot;Companies to look at&quot; lists those with two or more exits or any auditor filing in the period. People also leave for ordinary reasons, such as the end of a term, so open the document before reading anything into it.</p></>}
  </div>;
}
