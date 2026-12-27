// India's official macro figures on the Macro page: inflation, growth, factory output, the bond yield and the RBI's rate (engine/indiaMacro.js).
import { useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { localToday } from "../lib/today.js";
import { Seg } from "./ui.jsx";
import { TvChart } from "./TvChart.jsx";
import { macroCards, realRate } from "../../engine/indiaMacro.js";
const f = (v) => (v == null ? "—" : `${v.toFixed(2)}%`);
export function IndiaMacro() {
  const d = useData(), [pick, setPick] = useState("cpi");
  const { data } = useAsync(() => (d.api.macroPoints ? d.api.macroPoints() : []), [d.api]);
  if (!data) return null;
  const cards = macroCards(data, localToday()), c = cards.find((x) => x.key === pick) || cards[0], rr = realRate(cards);
  if (!c) return null;
  return <div className="card"><h4 style={{ margin: "0 0 6px" }}>India&apos;s Economy</h4>
    <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(calc(190px * var(--fs, 1)), 1fr))", gap: 8 }}>{cards.map((x) => <div key={x.key} className="card tight click" style={{ margin: 0 }} onClick={() => setPick(x.key)} title={x.note}><div className="small muted">{x.label}</div><div style={{ fontWeight: 700, fontSize: "1.25em" }}>{f(x.last)}</div><div className="small muted">{x.every === "meeting" ? `since ${x.date}` : x.date.slice(0, 7)} · before {f(x.prev)} · a year ago {f(x.yearAgo)}</div></div>)}</div>
    {rr != null && <div style={{ marginTop: 8 }}>The RBI&apos;s rate less inflation is <b>{rr > 0 ? "+" : ""}{rr.toFixed(2)} points</b>. {rr > 0 ? "Above zero, borrowing costs more than prices are rising." : "Below zero, prices are rising faster than the cost of borrowing."}</div>}
    <div style={{ marginTop: 8 }}><Seg value={c.key} onChange={setPick} options={cards.map((x) => ({ value: x.key, label: x.label }))} /></div>
    <TvChart height={280} title={c.label} series={[{ id: c.key, type: "line", data: c.time.map((t, i) => ({ time: t, value: c.values[i] })), options: { color: "var(--ink)", lineWidth: 2, title: c.label } }]} />
    <div className="small muted">{c.note} From: {c.from}. The purchasing managers&apos; index (PMI) is licensed and is not shown. More series, with other countries: <a href="#/dmacro?m=India">Macro Data</a>.</div></div>;
}
