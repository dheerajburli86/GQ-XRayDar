// Where the money in a portfolio really goes: the places its companies sell in, and the places its funds invest in (engine/revenueMix.js).
import { useAsync } from "../lib/useAsync.js";
import { useData } from "../data/store.jsx";
import { Empty, Loading } from "./ui.jsx";
import { BubbleMap } from "./FundSvg.jsx";
import { behind, placeWarnings, byPlace } from "../../engine/revenueMix.js";
const XY = { "Rest of the Americas": "Brazil", "Rest of Asia": "Singapore", "Middle East & Africa": "Saudi Arabia", Europe: "Germany" };
export function LookThrough({ openRows }) {
  const d = useData(), rows = openRows.filter((r) => r.sec), key = rows.map((r) => r.sec.id).join();
  const { data } = useAsync(async () => { const [mix, etf] = await Promise.all([d.api.revenueMix ? d.api.revenueMix(rows.filter((r) => r.sec.assetClass === "Stock").map((r) => r.sec.id)) : [], d.api.etfCountries ? d.api.etfCountries(rows.filter((r) => r.sec.assetClass === "ETF").map((r) => r.sec.symbol)) : []]); return { mix: new Map(mix.map((m) => [m.instrument_id, m])), etf: new Map(etf.map((e) => [e.symbol, e.countries])) }; }, [key]);
  if (!rows.length) return <Empty>No holdings to look through.</Empty>;
  if (!data) return <Loading what="revenue by place" />;
  const hs = rows.map((r) => ({ sec: r.sec, weight: r.weight || 0, geo: data.mix.get(r.sec.id)?.geo || null, etf: r.sec.assetClass === "ETF" ? data.etf.get(r.sec.symbol) || null : null, country: r.sec.country }));
  const b = behind(hs), warn = placeWarnings(b), pct = (v) => `${(v * 100).toFixed(1)}%`;
  return <div className="card"><h4 style={{ margin: "0 0 6px" }}>Where Your Money Really Goes</h4>
    {warn.map((w) => <div key={w} className="note">{w}</div>)}
    <div className="grid g2" style={{ gap: 14 }}><BubbleMap rows={b.rows.filter((r) => r.name !== "Not stated").map((r) => ({ name: XY[r.name] ? `${r.name} (${XY[r.name]})` : r.name, weight: r.weight }))} title="By place of sale" note="A bubble sits at one point of its region; its area follows the share." />
      <table className="tbl"><thead><tr><th>Place</th><th className="num">Share Of Your Money</th></tr></thead><tbody>{b.rows.map((r) => <tr key={r.name}><td>{r.name}</td><td className="num">{pct(r.weight)}</td></tr>)}</tbody></table></div>
    <details style={{ marginTop: 8 }}><summary>Holding by holding</summary><table className="tbl"><tbody>{hs.map((h) => <tr key={h.sec.id}><td>{h.sec.symbol}</td><td className="num">{pct(h.weight)}</td><td>{h.geo?.length || h.etf?.length ? byPlace(h.geo?.length ? h.geo : h.etf.map((c) => ({ name: c.country, value: c.weight }))).slice(0, 4).map((x) => `${x.name} ${Math.round(x.share * 100)}%`).join(", ") : <span className="muted">No split filed; counted in {h.country}</span>}</td></tr>)}</tbody></table></details>
    <div className="small muted">US companies: sales by place from the latest annual report. Funds: the countries they invest in. {pct(b.split)} of your money has such a split. &quot;North America&quot; and &quot;Americas&quot; include the US, because those companies do not give it apart.</div></div>;
}
