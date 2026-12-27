// Metric Builder (Sector Fundamentals): write a formula from the figures in the accounts and see it for several companies over the years, or rank a list by it.
import { useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { api, SERVER_ON } from "../lib/server.js";
import { loadStatements } from "../lib/fundLoad.js";
import { usePersistent, uid } from "../lib/storage.js";
import { InstrumentPicker } from "./pickers.jsx";
import { Seg, Select, Empty, StockLink } from "./ui.jsx";
import { DataTable } from "./DataTable.jsx";
import { LineChart } from "./FundSvg.jsx";
import { capOf } from "../../engine/turnover.js";
import { METRIC_ITEMS, METRIC_FUNCS, READY, parseMetric, namesIn, evalMetric, metricColumns } from "../../engine/metricBuilder.js";
const f = (v) => (v == null ? "—" : Math.abs(v) >= 1e9 ? `${(v / 1e9).toFixed(1)}bn` : Math.abs(v) >= 1000 ? Math.round(v).toLocaleString("en-IN") : (+v).toFixed(2));
const HUES = ["#2563eb", "#ea580c", "#16a34a", "#9333ea", "#dc2626", "#0891b2"];
async function one(d, sec, tree, names, basis) {
  const filing = names.some((n) => /^[ks]:/.test(METRIC_ITEMS[n][0])), seg = names.some((n) => METRIC_ITEMS[n][0].startsWith("s:")), kp = names.some((n) => METRIC_ITEMS[n][0].startsWith("k:"));
  const [fs, k, s] = await Promise.all([loadStatements(d, sec).catch(() => null), filing && kp && SERVER_ON && sec.country === "India" ? api("GET", `/api/results-kpis/${sec.id}`).catch(() => null) : null, seg && SERVER_ON && sec.country === "India" ? api("GET", `/api/results-segments/${sec.id}`).catch(() => null) : null]);
  const { periods, cols, missing } = metricColumns(fs, basis, names, { kpis: k?.quarters || [], segs: s?.quarters || [] });
  return { sec, periods, values: evalMetric(tree, cols, periods.length, { perYear: basis === "quarter" ? 4 : 1 }), missing };
}
export function MetricBuilder() {
  const d = useData(), [mine0, setMine] = usePersistent("metrics.mine", []), mine = Array.isArray(mine0) ? mine0 : [], [st, setSt] = usePersistent("metrics.now", { text: READY[0][1], name: READY[0][0], basis: "year", ids: [] }), [wls] = usePersistent("watchlists", {});
  const [rank, setRank] = useState(""), [saved, setSaved] = useState(null), set = (x) => setSt({ ...st, ...x });
  const biggest = useMemo(() => d.secs.filter((s) => s.assetClass === "Stock" && s.country === "India").sort((a, b) => capOf(b) - capOf(a)).slice(0, 3).map((s) => s.id), [d.secs]), ids = (st.ids?.length ? st.ids : biggest).filter((id) => d.secById.get(id));
  const p = useMemo(() => { try { const tree = parseMetric(st.text); return { tree, names: namesIn(tree) }; } catch (e) { return { err: e.message }; } }, [st.text]);
  const needQ = p.names?.some((n) => METRIC_ITEMS[n][2] === 2), needY = p.names?.some((n) => METRIC_ITEMS[n][2] === 1), basis = needQ ? "quarter" : needY ? "year" : st.basis, clash = needQ && needY;
  const { data, loading } = useAsync(() => (p.tree && !clash ? Promise.all(ids.map((id) => one(d, d.secById.get(id), p.tree, p.names, basis))) : null), [st.text, basis, ids.join(), clash]);
  const list = useMemo(() => { if (!rank) return []; const base = rank === "in50" || rank === "us50" ? d.secs.filter((s) => s.assetClass === "Stock" && s.country === (rank === "in50" ? "India" : "United States")).sort((a, b) => capOf(b) - capOf(a)).slice(0, 50) : (wls[rank]?.ids || []).map((id) => d.secById.get(String(id))).filter((s) => s?.assetClass === "Stock").slice(0, 80); return base; }, [rank, d.secs, d.secById, wls]);
  const { data: ranked, loading: ranking } = useAsync(async () => { if (!list.length || !p.tree || clash) return null; const out = []; for (let i = 0; i < list.length; i += 8) out.push(...await Promise.all(list.slice(i, i + 8).map((s) => one(d, s, p.tree, p.names, basis).catch(() => null)))); return out.filter(Boolean).map((r) => { const k = r.values.findLastIndex((v) => v != null); return { id: r.sec.id, sec: r.sec, v: k < 0 ? null : r.values[k], at: k < 0 ? null : r.periods[k], was: k > 0 ? r.values[k - 1] : null }; }).filter((r) => r.v != null); }, [list, st.text, basis, clash]);
  const labels = [...new Set((data || []).flatMap((r) => r.periods.map((x) => x.slice(0, 7))))].sort().slice(basis === "quarter" ? -16 : -12), add = (w) => set({ text: `${st.text.trim()}${/[-+*/(]\s*$/.test(st.text) || !st.text.trim() ? " " : " / "}${w}`.trim() });
  const miss = (data || []).filter((r) => r.missing.length);
  return <div className="stack">
    <div className="card stack" style={{ gap: 10 }}>
      <div className="row wrap" style={{ gap: 8, alignItems: "end" }}><Select label="Start from" value="" allowEmpty="A ready one, or one of mine" onChange={(v) => { const x = [...mine.map((m) => [m.name, m.text]), ...READY].find(([n]) => n === v); if (x) { set({ name: x[0], text: x[1] }); setSaved(null); } }} options={[...mine.map((m) => ({ value: m.name, label: `Mine: ${m.name}` })), ...READY.map(([n]) => ({ value: n, label: n }))]} />
        <Seg value={basis} onChange={(v) => set({ basis: v })} options={[{ value: "year", label: "Years" }, { value: "quarter", label: "Quarters" }]} /></div>
      <label className="stack" style={{ gap: 4 }}><span className="small muted">Formula</span><input className="mono" value={st.text} onChange={(e) => { set({ text: e.target.value }); setSaved(null); }} aria-invalid={!!p.err} spellCheck={false} /></label>
      {p.err ? <div className="note warn small">{p.err}</div> : clash ? <div className="note warn small">This mixes a yearly figure with one that is filed every quarter. Use figures of one kind.</div> : null}
      <details><summary className="small">Figures and functions you can use</summary><div className="row wrap" style={{ gap: 6, marginTop: 8 }}>{Object.entries(METRIC_ITEMS).map(([k, [, l, q]]) => <button key={k} className="btn sm ghost" title={`${l}${q === 1 ? ", yearly" : q === 2 ? ", quarterly, India" : ""}`} onClick={() => add(k)}><b className="mono">{k}</b> <span className="small muted">{l}</span></button>)}</div><ul className="small muted" style={{ paddingLeft: 18 }}>{Object.entries(METRIC_FUNCS).map(([k, w]) => <li key={k}><b className="mono">{k}()</b>: {w}</li>)}</ul></details>
      <form className="row wrap" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); if (p.err || !st.name?.trim()) return; const n = st.name.trim(); setMine([{ id: uid(), name: n, text: st.text }, ...mine.filter((m) => m.name !== n)].slice(0, 60)); setSaved(n); }}><input value={st.name || ""} onChange={(e) => set({ name: e.target.value })} placeholder="Name of the metric" aria-label="Name of the metric" style={{ width: 260 }} /><button className="btn" disabled={!!p.err || !st.name?.trim()}>Save metric</button>{mine.some((m) => m.name === st.name?.trim()) && <button type="button" className="btn ghost" onClick={() => setMine(mine.filter((m) => m.name !== st.name.trim()))}>Remove from mine</button>}{saved && <span className="small muted">Saved.</span>}</form>
    </div>
    <div className="card stack" style={{ gap: 10 }}>
      <div className="row wrap" style={{ gap: 6 }}>{ids.map((id) => <span key={id} className="chip">{d.secById.get(id).symbol}<button type="button" className="btn sm ghost" aria-label={`Remove ${d.secById.get(id).symbol}`} onClick={() => set({ ids: ids.filter((x) => x !== id) })}>✕</button></span>)}{ids.length < 6 && <InstrumentPicker value={null} secOnly category={false} placeholder="Add a company" width={220} onChange={(v) => v?.kind === "sec" && !ids.includes(v.id) && set({ ids: [...ids, v.id] })} />}</div>
      {loading ? <div className="small muted">Working it out…</div> : data && labels.length > 0 ? <><LineChart title={st.name || st.text} labels={labels} series={data.map((r, i) => ({ name: r.sec.symbol, color: HUES[i], values: labels.map((l) => { const k = r.periods.findIndex((x) => x.startsWith(l)); return k < 0 ? null : r.values[k]; }) }))} />
        <div style={{ overflowX: "auto" }}><table className="tbl"><thead><tr><th>Company</th>{labels.map((l) => <th key={l} className="num">{l}</th>)}</tr></thead><tbody>{data.map((r) => <tr key={r.sec.id}><td><StockLink sec={r.sec} /></td>{labels.map((l) => { const k = r.periods.findIndex((x) => x.startsWith(l)); return <td key={l} className="num">{f(k < 0 ? null : r.values[k])}</td>; })}</tr>)}</tbody></table></div></> : data && <Empty>These companies do not have the figures this formula needs.</Empty>}
      {miss.length > 0 && <div className="small muted">Not held: {miss.map((r) => `${r.sec.symbol} (${r.missing.map((n) => METRIC_ITEMS[n][1].toLowerCase()).join(", ")})`).join("; ")}.</div>}
      <div className="small muted">Indian yearly figures are the standalone accounts from CMIE Prowess, in ₹ crore; other companies use the data provider&apos;s, in their own currency. Bank, insurer and business-line figures come from each quarterly filing with NSE.</div>
    </div>
    <div className="card stack" style={{ gap: 10 }}><div className="row wrap" style={{ gap: 8, alignItems: "end" }}><Select label="Rank a list by this metric" value={rank} onChange={(v) => setRank(v || "")} allowEmpty="Pick a list" options={[{ value: "in50", label: "50 largest Indian companies" }, { value: "us50", label: "50 largest US companies" }, ...Object.entries(wls || {}).map(([k, v]) => ({ value: k, label: `Watchlist: ${v.name}` }))]} />{ranking && list.length > 0 && <span className="small muted">Reading {list.length} companies…</span>}</div>
      {ranked && (ranked.length ? <DataTable title={st.name || "My metric"} exportName="my_metric" tableId="metric-rank" rows={ranked} rowKey={(r) => r.id} pageSize={50} initialSort={{ key: "v", dir: "desc" }} columns={[{ key: "s", label: "Stock", value: (r) => r.sec.symbol, render: (r) => <StockLink sec={r.sec} /> }, { key: "n", label: "Company", value: (r) => r.sec.name }, { key: "v", label: "Latest", num: true, value: (r) => r.v, render: (r) => f(r.v) }, { key: "w", label: "Period before", num: true, value: (r) => r.was, render: (r) => f(r.was) }, { key: "at", label: "Period", value: (r) => r.at }]} /> : <Empty>No company in this list has the figures this formula needs.</Empty>)}</div>
  </div>;
}
