// What drove the last month: market, five factors and stock choice (engine/factors.js), against all stocks of the same market.
import { useData } from "../data/store.jsx";
import { factorAttribution, factorRow } from "../../engine/factors.js";
import { Empty, Seg } from "./ui.jsx";
import { useState } from "react";
const pct = (v) => `${v > 0 ? "+" : ""}${(v * 100).toFixed(2)}%`;
export function FactorView({ openRows }) {
  const d = useData(), stocks = openRows.filter((r) => r.sec?.assetClass === "Stock");
  const markets = [...new Set(stocks.map((r) => r.sec.country))], [pick, setPick] = useState(""), mkt = markets.includes(pick) ? pick : markets[0];
  if (!mkt) return <Empty>No stock holdings to break down.</Empty>;
  const uni = d.rows.filter((r) => r.sec.country === mkt && r.sec.assetClass === "Stock").map((r) => ({ id: r.sec.id, ...factorRow(r.flat, r.sec.capUsdNow || r.sec.capUsd) }));
  const a = factorAttribution(uni, stocks.filter((r) => r.sec.country === mkt).map((r) => ({ id: r.sec.id, weight: r.weight || 0 })));
  return <div className="stack">
    {markets.length > 1 && <Seg value={mkt} onChange={setPick} options={markets.map((m) => ({ value: m, label: m }))} />}
    {!a ? <Empty>Not enough figures to break down this month for {mkt}.</Empty> : <div className="card">
      <h4 style={{ margin: "0 0 6px" }}>Last Month, By Factor ({mkt})</h4>
      <table className="tbl"><thead><tr><th>Source</th><th className="num">Your Tilt</th><th className="num">Factor Earned</th><th className="num">Added To Your Return</th></tr></thead><tbody>
        <tr><td>The market itself</td><td className="num">—</td><td className="num">—</td><td className="num">{pct(a.market)}</td></tr>
        {a.rows.map((r) => <tr key={r.key}><td>{r.label}</td><td className="num">{r.exposure > 0 ? "+" : ""}{r.exposure.toFixed(2)}</td><td className="num">{pct(r.earned)}</td><td className={`num ${r.contribution > 0 ? "pos" : r.contribution < 0 ? "neg" : ""}`}>{pct(r.contribution)}</td></tr>)}
        <tr><td>Stock choice (the rest)</td><td className="num">—</td><td className="num">—</td><td className={`num ${a.choice > 0 ? "pos" : "neg"}`}>{pct(a.choice)}</td></tr>
        <tr><td><b>Your holdings, one month</b></td><td></td><td></td><td className="num"><b>{pct(a.total)}</b></td></tr></tbody></table>
      <div className="small muted">Tilt is how far your holdings sit from the average company (0 is average). Worked out over {a.n.toLocaleString("en-IN")} companies; {Math.round(a.covered * 100)}% of your stock value has all five figures. Today&apos;s holdings and prices, one month only, so read it as a rough guide.</div></div>}
  </div>;
}
