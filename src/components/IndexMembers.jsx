// Which companies sit in an NSE or BSE index, and how much each one weighs. The line under the table always says where the weights come from: the index
// company's own file, a fund that copies the index, a wider index, or (last choice) full company size.
import { useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { api, SERVER_ON } from "../lib/server.js";
import { DataTable } from "./DataTable.jsx";
import { indexKey, symbolKey } from "../../engine/indexWeights.js";
import { Seg, Select, Empty, Loading, StockLink } from "./ui.jsx";
const nice = (f) => f.replace(/^ind_|list\.csv$|_list\.csv$|\.csv$/gi, "").replace(/[_-]/g, " ").replace(/^nifty/i, "Nifty ").replace(/(\d+)/, " $1 ").replace(/\s+/g, " ").trim();
const KIND = { official: ["Official Weight %", (r) => `Weights are NSE Indices' own, at the close of ${r.d}.`], fund: ["Weight %", (r) => `Weights are the ${r.source.replace(/^Holdings/, "holdings")} at ${r.d}, a fund that copies this index. They can differ from the official ones by a few hundredths of a point.`],
  derived: ["Weight %", (r) => `${r.source}, at ${r.d}: this index weighs companies the same way, so each weight follows from the wider index.`], estimate: ["Estimated Weight %", (r) => `${r.source}, at ${r.d}. BSE may cap how much one company can weigh here, and that cap is not applied, so treat these as estimates.`] };
/** The list on a past date: changes undone one by one where they are published, else the list we kept nearest before that date. */
function PastMembers() {
  const d = useData(), [name, setName] = useState("Nifty 50"), [date, setDate] = useState(`${new Date().getFullYear() - 5}-01-01`);
  const { data: idx, error: e0 } = useAsync(() => api("GET", "/api/index-history"), []), cur = (idx?.indices || []).find((x) => x.key === name) || idx?.indices?.[0];
  const { data, error, loading } = useAsync(() => (cur && /^\d{4}-\d\d-\d\d$/.test(date) ? api("GET", `/api/index-history?index=${encodeURIComponent(cur.key)}&date=${date}`) : null), [cur?.key, date]);
  const us = cur && !/nifty|bse|sensex/i.test(cur.key), bySym = useMemo(() => new Map((d.secs || []).filter((s) => (us ? s.universe === "us_stocks" : s.country === "India") && s.assetClass === "Stock").map((s) => [symbolKey(s.symbol), s])), [d.secs, us]), nk = (s) => String(s || "").toLowerCase().replace(/\b(limited|ltd|inc|corp|corporation|company|co|plc)\b|[^a-z0-9]/g, "");
  const byName = useMemo(() => new Map([...bySym.values()].map((s) => [nk(s.name), s])), [bySym]);
  if (e0) return <Empty>{e0}</Empty>; if (!idx) return <Loading what="index history" />; if (!cur) return <Empty>The history is being collected. Please look again in a few minutes.</Empty>;
  const rows = (data?.rows || []).map((r) => ({ ...r, sec: (r.symbol && bySym.get(symbolKey(r.symbol))) || byName.get(nk(r.name)) || null })), gone = rows.filter((r) => r.leftOn).length;
  return <><div className="row wrap" style={{ gap: 8 }}><Select label="Index" value={cur.key} onChange={setName} options={idx.indices.map((x) => ({ value: x.key, label: `${x.name} (from ${x.from.slice(0, 7)})` }))} /><label className="lbl-ctl">Date <input type="date" value={date} min={cur.from} max={cur.to} onChange={(e) => setDate(e.target.value)} /></label></div>
    {error ? <Empty>{error}</Empty> : loading || !data ? <Loading what="the list" /> : <><DataTable title={`${cur.name} On ${data.asOf}: ${rows.length} Companies`} exportName="index_members_past" tableId="idxpast" rows={rows} rowKey={(r) => r.symbol || r.name} pageSize={60} columns={[
      { key: "s", label: "Symbol", value: (r) => r.symbol || r.sec?.symbol || "", render: (r) => (r.sec ? <StockLink sec={r.sec} /> : r.symbol || "") }, { key: "n", label: "Company", value: (r) => r.name }, { key: "x", label: "Left the index", value: (r) => r.leftOn || "", render: (r) => r.leftOn || "Still in" }, ...(rows.some((r) => r.weight) ? [{ key: "w", label: "Weight %", num: true, value: (r) => r.weight, render: (r) => r.weight?.toFixed(2) }] : [])]} />
      {data.changes?.length > 0 && <DataTable title="Changes Since Then" exportName="index_changes" tableId="idxchg" rows={data.changes} rowKey={(r, i) => `${r.d}${r.addedName}${r.removedName}${i}`} pageSize={25} columns={[{ key: "d", label: "Date", value: (r) => r.d }, { key: "a", label: "Added", value: (r) => r.addedName || r.added }, { key: "r", label: "Removed", value: (r) => r.removedName || r.removed }, { key: "w", label: "Reason", value: (r) => r.reason || "" }]} />}
      <p className="legend-note">How: {data.how}. Source: {data.source}.{gone ? ` ${gone} of these companies have left the index since.` : ""}{data.missed ? ` ${data.missed} change${data.missed > 1 ? "s" : ""} could not be matched to a company on the list, often because it changed its name, so the count can be a little off.` : ""} Use this list, not today's, when you test an idea on the past.</p></>}</>;
}
/** Companies no longer listed: a study of the past that leaves them out looks better than it was. */
function Left() {
  const d = useData(), [m, setM] = useState("India"), { data, error } = useAsync(() => api("GET", `/api/delisted?market=${encodeURIComponent(m)}`), [m]);
  if (error) return <Empty>{error}</Empty>; const rows = data?.rows || [], held = rows.filter((r) => r.id).length;
  return <><Seg value={m} onChange={setM} options={[{ value: "India", label: "India" }, { value: "United States", label: "US" }]} />{!data ? <Loading what="the list" /> : !rows.length ? <Empty>No public list has been read for this market yet.</Empty> : <DataTable title={`${rows.length.toLocaleString("en-IN")} Companies That Left`} exportName="delisted" tableId="delisted" rows={rows} rowKey={(r) => `${r.symbol}${r.d}`} pageSize={50} columns={[{ key: "d", label: "Left on", value: (r) => r.d }, { key: "s", label: "Symbol", value: (r) => r.symbol, render: (r) => { const s = r.id && d.secById?.get(r.id); return s ? <StockLink sec={s} /> : r.symbol; } }, { key: "n", label: "Company", value: (r) => r.name }, { key: "k", label: m === "India" ? "How" : "Exchange", value: (r) => r.kind }, { key: "p", label: "Prices held", value: (r) => (r.id ? "Yes" : ""), render: (r) => (r.id ? "Yes" : "No") }]} />}
    {data?.changes?.length > 0 && <DataTable title="Changed Trading Symbols" exportName="symbol_changes" tableId="symchg" rows={data.changes} rowKey={(r) => `${r.old}${r.new}${r.d}`} pageSize={25} columns={[{ key: "d", label: "From", value: (r) => r.d }, { key: "o", label: "Old", value: (r) => r.old }, { key: "n", label: "New", value: (r) => r.new }, { key: "c", label: "Company", value: (r) => r.name }]} />}
    <p className="legend-note">{rows[0] ? `Source: ${rows[0].source}. ` : ""}We hold past prices for {held} of them. No free source gives prices of companies that left India&apos;s exchanges, so a test on the past still looks a little better than it was.</p></>;
}
export function IndexMembers() {
  const [v, setV] = useState("now"); if (!SERVER_ON) return <Empty>This list needs the TA server.</Empty>;
  return <div className="stack"><Seg value={v} onChange={setV} options={[{ value: "now", label: "Today" }, { value: "past", label: "On a past date" }, { value: "left", label: "Companies that left the exchange" }]} />{v === "left" ? <Left /> : v === "past" ? <PastMembers /> : <MembersNow />}</div>;
}
function MembersNow() {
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
