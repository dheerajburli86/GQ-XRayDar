// The commodities a business like this mainly buys or sells, with their latest move. The list comes from the kind of business, not from the company's accounts.
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { loadInstrument } from "../lib/series.js";
import { commonSubIndustry } from "../../engine/subIndustryCommon.js";
import { rawMaterialsOf, NAMES } from "../../engine/rawMaterials.js";
import { Pct, Empty } from "./ui.jsx";
import { href } from "../lib/router.js";
const back = (s, days) => { const t = new Date(Date.parse(s.time.at(-1)) - days * 864e5).toISOString().slice(0, 10); let i = s.time.length - 1; while (i > 0 && s.time[i] > t) i--; return s.time[i] <= t ? (s.close.at(-1) / s.close[i] - 1) * 100 : null; };
export function RawMaterials({ sec }) {
  const d = useData(), common = commonSubIndustry(sec.subIndustry), m = rawMaterialsOf(common), keys = m ? [...m.sells, ...m.buys] : [];
  const { data } = useAsync(async () => { const out = []; for (const k of keys) { const s = await loadInstrument(d.api, { kind: "x", key: k }, d).catch(() => null); if (s?.close?.length > 5) out.push({ k, asOf: s.time.at(-1), m1: back(s, 30), m3: back(s, 91), y1: back(s, 365) }); } return out; }, [sec.id, keys.join()]);
  if (!m) return <Empty>No main commodity is known for this kind of business{common ? ` (${common})` : ""}.</Empty>;
  return <div className="stack raw-mat" style={{ gap: 6 }}><h4 style={{ margin: 0 }}>Main Commodities For {common}</h4><div className="small">{m.why}</div>
    {!data ? <Empty>Loading prices…</Empty> : <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Commodity</th><th>For This Business</th><th className="num">1 Month</th><th className="num">3 Months</th><th className="num">1 Year</th><th>Price To</th></tr></thead><tbody>{data.map((r) => { const sell = m.sells.includes(r.k); return <tr key={r.k}><td><a href={href(`chart/x:${encodeURIComponent(r.k)}`)}>{NAMES[r.k]}</a></td><td>{sell ? "It sells this" : "A cost"}</td><td className="num"><Pct v={r.m1} /></td><td className="num"><Pct v={r.m3} /></td><td className="num"><Pct v={r.y1} /></td><td>{r.asOf}</td></tr>; })}</tbody></table></div>}
    <div className="small muted">Chosen by the kind of business, not read from this company&apos;s accounts. World prices in dollars. A company may also be protected by contracts or hedges.</div></div>;
}
