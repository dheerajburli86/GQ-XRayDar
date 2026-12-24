// Find Companies: search by what a company makes, ready-made themes, and business groups (Tata, Adani ...). Words are matched in stored descriptions; no AI.
import { useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { api, SERVER_ON } from "../lib/server.js";
import { navigate } from "../lib/router.js";
import { PageHead, Seg, Select, Tabs, Empty, Loading, Pct, Kpi } from "../components/ui.jsx";
import { DataTable } from "../components/DataTable.jsx";
import { idColumns, fieldColumn } from "../components/pickers.jsx";
import { TvChart } from "../components/TvChart.jsx";
import { loadInstrument } from "../lib/series.js";
import { THEMES, GROUPS } from "../../engine/themes.js";
const TABS = [{ value: "make", label: "By what they make" }, { value: "theme", label: "Themes" }, { value: "group", label: "Business groups" }];
const FIELDS = ["pe", "roe", "revenueGrowthYoY", "ret1M", "ret12M"];
const wavg = (rows, k) => { let w = 0, s = 0; for (const r of rows) { const c = r.sec.capUsdNow || r.sec.capUsd, v = r.flat?.[k]; if (c > 0 && Number.isFinite(v)) { w += c; s += c * v; } } return w ? s / w : null; };
export default function FindCompanies({ route }) {
  const tab = TABS.some((t) => t.value === route.query.tab) ? route.query.tab : "make";
  return <div className="stack"><PageHead title="Find Companies" sub="Search companies by what they make, or open a ready-made theme or a business group." /><Tabs value={tab} onChange={(v) => navigate("findco", { tab: v })} tabs={TABS} />{tab === "group" ? <Groups pick={route.query.g} /> : <ByWords key={tab} mode={tab} q0={route.query.q || ""} />}</div>;
}
function ByWords({ mode, q0 }) {
  const d = useData(), [t, setT] = useState(q0), [q, setQ] = useState(q0), [theme, setTheme] = useState(THEMES[0].name), [mkt, setMkt] = useState("India");
  const words = mode === "theme" ? THEMES.find((x) => x.name === theme).words : q ? [q] : [];
  const { data, loading, error } = useAsync(() => (SERVER_ON && words.length ? api("POST", "/api/business-search", { words, market: mkt, limit: 150 }) : null), [words.join("|"), mkt]);
  const rows = useMemo(() => (data?.rows || []).map((r) => { const x = d.rowById.get(r.id); return x ? { ...x, snippet: r.snippet, fit: r.score } : null; }).filter(Boolean), [data, d.rowById]);
  if (!SERVER_ON) return <Empty>This search needs the TA server.</Empty>;
  return <div className="stack">
    <div className="card row wrap" style={{ gap: 8, alignItems: "end" }}>
      {mode === "theme" ? <Select label="Theme" value={theme} onChange={setTheme} options={THEMES.map((x) => ({ value: x.name, label: x.name }))} />
        : <form className="row wrap" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); setQ(t.trim()); }}><input aria-label="What the company makes" placeholder="For example: railway wagons, printed circuit boards, footwear" value={t} onChange={(e) => setT(e.target.value)} style={{ width: "min(80vw, 420px)" }} /><button className="btn primary">Search</button></form>}
      <Seg value={mkt} onChange={setMkt} options={[{ value: "India", label: "India" }, { value: "US", label: "US" }, { value: "", label: "Both" }]} />
    </div>
    {mode === "theme" && mkt !== "US" && <ThemeChart name={theme} />}
    {mode === "make" && !q ? <div className="row wrap" style={{ gap: 6 }}>{["electric buses", "defence electronics", "specialty chemicals", "hospital chain", "solar modules", "auto components"].map((x) => <button key={x} className="btn sm" onClick={() => { setT(x); setQ(x); }}>{x}</button>)}</div>
      : error ? <Empty>The search did not answer. Please try again.</Empty> : loading && !data ? <Loading what="companies" /> : !rows.length ? <Empty>No company description has all these words. Try fewer or simpler words.</Empty>
        : <DataTable title={`${rows.length} Companies`} exportName="companies_by_business" tableId="findco" rows={rows} pageSize={50} initialSort={{ key: "fit", dir: "desc" }} columns={[...idColumns(["sector", "cap"]), { key: "snip", label: "What the description says", w: 380, value: (r) => r.snippet, render: (r) => <span className="small" style={{ whiteSpace: "normal" }}>{r.snippet}</span> }, ...FIELDS.map((k) => fieldColumn(k)), { key: "fit", label: "Match", num: true, value: (r) => r.fit }]} />}
    <p className="legend-note">{data ? `${data.searched.toLocaleString("en-IN")} descriptions searched. ` : ""}Words are matched in each company&apos;s stored description, so a company appears if the word is there even when it is a small part of the business. Companies with no stored description are not found.</p>
  </div>;
}
function Groups({ pick }) {
  const d = useData(), g = GROUPS.find((x) => x.name === pick) || GROUPS[0];
  const all = useMemo(() => { const by = new Map(d.rows.filter((r) => r.sec.country === "India" && r.sec.assetClass === "Stock").map((r) => [r.sec.symbol, r])); return GROUPS.map((x) => ({ name: x.name, rows: x.symbols.map((s) => by.get(s)).filter(Boolean) })); }, [d.rows]);
  const cur = all.find((x) => x.name === g.name), cap = (rows) => rows.reduce((s, r) => s + (r.sec.capLocal || 0), 0), cr = (v) => `₹${Math.round(v / 1e7).toLocaleString("en-IN")} Cr`;
  return <div className="stack"><Select label="Group" value={g.name} onChange={(v) => navigate("findco", { tab: "group", g: v })} options={GROUPS.map((x) => ({ value: x.name, label: x.name }))} />
    <div className="kpis"><Kpi label="Listed companies" value={cur.rows.length} /><Kpi label="Market cap together" value={cr(cap(cur.rows))} /><Kpi label="Price, 1 month (by size)" value={<Pct v={wavg(cur.rows, "ret1M")} />} /><Kpi label="Price, 1 year (by size)" value={<Pct v={wavg(cur.rows, "ret12M")} />} /></div>
    <DataTable title={`${g.name} Group`} exportName="group" tableId="groupco" rows={cur.rows} columns={[...idColumns(["sector", "cap"]), ...FIELDS.map((k) => fieldColumn(k))]} />
    <DataTable title="All Groups" exportName="groups" tableId="groups" rows={all} rowKey={(r) => r.name} columns={[{ key: "n", label: "Group", value: (r) => r.name, render: (r) => <button className="btn sm ghost" onClick={() => navigate("findco", { tab: "group", g: r.name })}>{r.name}</button> }, { key: "c", label: "Companies", num: true, value: (r) => r.rows.length }, { key: "cap", label: "Market cap", num: true, value: (r) => cap(r.rows), render: (r) => cr(cap(r.rows)) }, { key: "m", label: "1 month", num: true, value: (r) => wavg(r.rows, "ret1M"), render: (r) => <Pct v={wavg(r.rows, "ret1M")} /> }, { key: "y", label: "1 year", num: true, value: (r) => wavg(r.rows, "ret12M"), render: (r) => <Pct v={wavg(r.rows, "ret12M")} /> }]} />
    <p className="legend-note">The lists are our own and name the main listed companies of each group; tell us with &quot;Report a problem&quot; if one is missing or has left.</p></div>;
}

/** The theme as one line: an equal-weight index of its largest Indian companies (cli/themeIndexJob.mjs), beside the Nifty 500. */
function ThemeChart({ name }) {
  const d = useData();
  const { data } = useAsync(async () => { const n5 = d.secs.find((s) => s.universe === "india_indices" && s.symbol === "NIFTY 500"), [a, b] = await Promise.all([loadInstrument(d.api, { kind: "x", key: `GQTHEME:${name}` }, d).catch(() => null), n5 ? loadInstrument(d.api, { kind: "sec", id: n5.id }, d).catch(() => null) : null]); return { a, b }; }, [name, d.secs.length]);
  if (!data?.a?.time?.length) return null;
  const from = `${+data.a.time.at(-1).slice(0, 4) - 5}${data.a.time.at(-1).slice(4)}`, line = (s, id, color, title) => { const i = s.time.findIndex((t) => t >= from), base = s.close[i]; return { id, type: "line", data: s.time.slice(i).map((t, k) => ({ time: t, value: (s.close[i + k] / base) * 100 })), options: { color, lineWidth: 2, title } }; };
  return <div className="card"><div className="row between wrap"><b>{name} Index, Last 5 Years (100 At The Start)</b><a className="btn sm" href={`#/screens/RSCMMA/${encodeURIComponent(`x:GQTHEME:${name}`)}`}>Open the full chart</a></div><TvChart height={260} title={`${name} index`} series={[line(data.a, "t", "var(--ink)", name), ...(data.b?.time?.length ? [line(data.b, "n", "#2563eb", "Nifty 500")] : [])]} /><div className="small muted">Equal weight in up to 30 of the largest companies in the theme today, set back to equal every month. Companies that failed or left the exchange are missing, so the past looks better than it was.</div></div>;
}
