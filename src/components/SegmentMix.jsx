// Revenue by line of business for Indian companies, from the company's own quarterly result file at NSE.
import { useAsync } from "../lib/useAsync.js";
import { api, SERVER_ON } from "../lib/server.js";
import { Empty } from "./ui.jsx";
import { Pie } from "./FundSvg.jsx";
import { QTR } from "../../engine/results.js";
const cr = (v) => (v == null ? "—" : Math.round(v).toLocaleString("en-IN"));
export function SegmentMix({ sec }) {
  const { data, loading, error } = useAsync(() => (SERVER_ON ? api("GET", `/api/results-segments/${sec.id}`) : null), [sec.id]);
  if (!SERVER_ON) return <Empty>The revenue split needs the TA server.</Empty>;
  if (error) return <Empty>{error.message || "The revenue split could not be loaded. Please try again."}</Empty>;
  if (loading || !data) return <Empty>Reading the company&apos;s result files…</Empty>;
  const qs = data.quarters || [], q = qs[0], was = qs.find((x) => q && x.qe.slice(5) === q.qe.slice(5) && +x.qe.slice(0, 4) === +q.qe.slice(0, 4) - 1);
  if (!q) return <Empty>No result file is on record for this company yet.</Empty>;
  if (q.single || !q.segments.length) return <Empty>This company reports a single line of business, so there is no split to show ({QTR(q.qe)} results).</Empty>;
  const old = (n) => was?.segments.find((s) => s.name.toLowerCase() === n.toLowerCase());
  return <div className="stack">
    <Pie slices={q.segments.filter((s) => s.revenue > 0).map((s) => ({ name: s.name, weight: s.share || 0 }))} title={`Revenue by line of business, ${QTR(q.qe)} (${q.cons ? "consolidated" : "standalone"})`} />
    <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Line Of Business</th><th className="num">Revenue (₹ Cr)</th><th className="num">Share</th><th className="num">On A Year Ago</th><th className="num">Profit (₹ Cr)</th></tr></thead>
      <tbody>{q.segments.map((s) => { const o = old(s.name), g = o?.revenue > 0 ? s.revenue / o.revenue - 1 : null; return <tr key={s.name}><td>{s.name}</td><td className="num">{cr(s.revenue)}</td><td className="num">{s.share == null ? "—" : `${(s.share * 100).toFixed(1)}%`}</td><td className={`num ${g == null ? "" : g >= 0 ? "pos" : "neg"}`}>{g == null ? "—" : `${g >= 0 ? "+" : ""}${(g * 100).toFixed(1)}%`}</td><td className="num">{cr(s.profit)}</td></tr>; })}</tbody></table></div>
    <div className="small muted">Read from the company&apos;s own filing with NSE. Sales between the company&apos;s own businesses are counted inside each line, so the lines can add up to more than total revenue. Segment profit is before interest and tax, as the company defines it.</div>
  </div>;
}
