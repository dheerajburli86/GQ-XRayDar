// Results of the companies you own or watch: profit growth of the last quarters as a heat grid, with how the share moved after the latest result.
import { useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { usePersistent } from "../lib/storage.js";
import { api, SERVER_ON } from "../lib/server.js";
import { runLedger } from "../../engine/portfolio.js";
import { resultCard, QTR } from "../../engine/results.js";
import { HeatGrid } from "./FundSvg.jsx";
import { Empty, Loading, Pct, Seg, Select, StockLink } from "./ui.jsx";
import { PatChg, Chg } from "./ResultCards.jsx";
export function MyResults() {
  const d = useData(), [wls] = usePersistent("watchlists", {}), [pfs] = usePersistent("portfolios", []), [src, setSrc] = useState(""), [what, setWhat] = useState("pat");
  const lists = [...(Array.isArray(pfs) ? pfs : []).map((p) => ({ value: `p:${p.id}`, label: `Portfolio: ${p.name}` })), ...Object.entries(wls || {}).map(([k, l]) => ({ value: `w:${k}`, label: `Watchlist: ${l.name}` }))];
  const cur = lists.some((l) => l.value === src) ? src : lists[0]?.value;
  const ids = useMemo(() => { if (!cur) return []; const id = cur.slice(2), all = cur[0] === "p" ? [...runLedger((pfs || []).find((p) => p.id === id)?.txs || []).positions.values()].filter((p) => p.qty > 0 && String(p.ref).startsWith("s:")).map((p) => p.ref.slice(2)) : (wls[id]?.ids || []).map(String);
    return [...new Set(all)].filter((x) => d.secById.get(x)?.country === "India" && d.secById.get(x)?.assetClass === "Stock").slice(0, 40); }, [cur, pfs, wls, d.secById]);
  const { data, loading } = useAsync(async () => { const out = []; for (let i = 0; i < ids.length; i += 6) out.push(...await Promise.all(ids.slice(i, i + 6).map(async (id) => ({ id, rows: await d.api.results({ id }).catch(() => []) })))); return out; }, [ids.join(",")]);
  const shaped = useMemo(() => (data || []).map(({ id, rows }) => { const s = [...rows].sort((a, b) => (a.qe < b.qe ? 1 : -1)), basis = s[0]?.cons, q = s.filter((r) => r.cons === basis && r.m === 3).map((r) => ({ ...r, c: resultCard(r) })); return { id, sec: d.secById.get(id), q }; }).filter((x) => x.q.length), [data, d.secById]);
  const qes = [...new Set(shaped.flatMap((x) => x.q.map((r) => r.qe)))].sort().slice(-6), last = qes.at(-1);
  const { data: react } = useAsync(() => (SERVER_ON && last ? api("GET", `/api/results-reaction?qe=${last}`).catch(() => null) : null), [last]);
  const mv = new Map(react?.moves || []);
  if (!lists.length) return <Empty>Make a watchlist or a portfolio first; its Indian companies show here.</Empty>;
  const val = (c) => { const v = what === "pat" ? (c.pat > 0 && c.patY > 0 ? c.patYoY : null) : c.revYoY; return v == null ? null : Math.max(-100, Math.min(100, Math.round(v))); };
  return <div className="stack">
    <div className="row wrap" style={{ gap: 8 }}><Select label="Companies from" value={cur} onChange={setSrc} options={lists} /><Seg value={what} onChange={setWhat} options={[{ value: "pat", label: "Profit growth" }, { value: "rev", label: "Sales growth" }]} /></div>
    {loading && !data ? <Loading what="results" /> : !shaped.length ? <Empty>No filed result for the Indian companies in this list yet.</Empty> : <>
      <div className="card"><HeatGrid signed max={50} title={`${what === "pat" ? "Net profit" : "Sales"} against the same quarter a year before, %`} cols={qes.map(QTR)} rows={shaped.map((x) => ({ label: x.sec?.symbol || x.id, cells: qes.map((q) => { const r = x.q.find((y) => y.qe === q); return { v: r ? val(r.c) : null }; }) }))} note="Cut at 100% either way. Blank = not filed, or a loss in one of the two quarters, where a percentage says nothing." /></div>
      <div className="card"><h3>Latest Result Of Each</h3><div className="tbl-wrap"><table className="tbl"><thead><tr><th>Stock</th><th>Quarter</th><th>Filed</th><th>Reading</th><th className="num">Sales</th><th className="num">Net Profit</th><th className="num">Share Price After</th></tr></thead><tbody>{shaped.map((x) => { const r = x.q[0]; return <tr key={x.id}><td>{x.sec ? <StockLink sec={x.sec} /> : x.id}</td><td>{QTR(r.qe)}</td><td className="small">{r.at.slice(0, 10)}</td><td>{r.c.verdict.label}</td><td className="num"><Chg v={r.c.revYoY} /></td><td className="num"><PatChg c={r.c} /></td><td className="num">{r.qe === last && mv.has(x.id) ? <Pct v={mv.get(x.id) * 100} /> : "—"}</td></tr>; })}</tbody></table></div><div className="small muted">Share price after = the first close after the result against the close before it. Indian companies only, up to 40.</div></div></>}
  </div>;
}
