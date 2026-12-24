// Bank, lender and insurer figures quarter by quarter (engine/sectorKpis.js), read from the company's own result files at NSE.
import { useAsync } from "../lib/useAsync.js";
import { api, SERVER_ON } from "../lib/server.js";
import { QTR } from "../../engine/results.js";
const show = (r) => (!r ? "—" : r.unit === "cr" ? Math.round(r.value).toLocaleString("en-IN") : r.unit === "x" ? r.value.toFixed(2) : `${(r.value * 100).toFixed(2)}%`);
export function SectorKpis({ sec }) {
  const bankish = /bank|financ|insur/i.test(`${sec.sector} ${sec.industryGroup} ${sec.industry} ${sec.subIndustry}`), { data } = useAsync(() => (SERVER_ON && bankish ? api("GET", `/api/results-kpis/${sec.id}`).catch(() => null) : null), [sec.id]);
  const q = data?.quarters?.filter((x) => x.rows.length); if (!q?.length) return null;
  const defs = [...new Map(q.flatMap((x) => x.rows).map((r) => [r.key, r])).values()], a = q[0], y = q.find((x) => x.qe.slice(5) === a.qe.slice(5) && +x.qe.slice(0, 4) === +a.qe.slice(0, 4) - 1);
  return <div className="card"><h3>{a.kind === "BANKING" ? "Bank Figures" : "Insurance Figures"}</h3><div style={{ overflowX: "auto" }}><table className="tbl"><thead><tr><th>{a.cons ? "Consolidated" : "Standalone"}</th>{q.map((x) => <th key={x.qe} className="num">{QTR(x.qe)}</th>)}<th className="num">On A Year Ago</th></tr></thead><tbody>{defs.map((r) => { const at = (x) => x?.rows.find((z) => z.key === r.key), n = at(a), o = at(y), ch = n && o ? (r.unit === "%" ? (n.value - o.value) * 100 : r.unit === "cr" ? (n.value / o.value - 1) * 100 : n.value - o.value) : null, good = ch == null || !r.good ? 0 : Math.sign(ch) * r.good;
    return <tr key={r.key}><td title={r.note}>{r.label}{r.unit === "cr" ? " (₹ Cr)" : ""}{r.note && <div className="small muted">{r.note}</div>}</td>{q.map((x) => <td key={x.qe} className="num">{show(at(x))}</td>)}<td className={`num ${good > 0 ? "pos" : good < 0 ? "neg" : ""}`}>{ch == null ? "—" : `${ch > 0 ? "+" : ""}${ch.toFixed(2)}${r.unit === "%" ? " pts" : r.unit === "cr" ? "%" : ""}`}</td></tr>; })}</tbody></table></div><div className="small muted">Read from the result file the company sent to NSE. A dash means the company did not give that figure.</div></div>;
}
