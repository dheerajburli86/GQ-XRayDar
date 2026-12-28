// Options backtester (engine/deriv/optionBacktest.js): the rules are typed here, the server runs them over the stored option chains.
import { useState } from "react";
import { useAsync } from "../lib/useAsync.js";
import { api, SERVER_ON } from "../lib/server.js";
import { DataTable } from "./DataTable.jsx";
import { Select, Check, Empty, Loading } from "./ui.jsx";
import { TvChart } from "./TvChart.jsx";
import { STRATEGIES } from "../../engine/deriv/optionBacktest.js";
const rs = (v) => (v == null ? "—" : `${v < 0 ? "-" : ""}₹${Math.round(Math.abs(v)).toLocaleString("en-IN")}`);
const N = ({ label, v, set, step = 1 }) => <label className="lbl-ctl">{label}<input type="number" className="input sm" style={{ width: 80 }} step={step} value={v} onChange={(e) => set(e.target.value)} /></label>;
// the page opens on this example, already worked out, so it is never an empty screen
const START = { und: "NIFTY", strategy: "shortStrangle", offset: 2, minDte: 5, maxDte: 35, target: 50, stop: 100, exitDte: 1, slippage: 0.5, costs: true };
export function OptionBacktest({ unds }) {
  const [f, setF] = useState(START), [ask, setAsk] = useState(START), up = (k) => (v) => setF((c) => ({ ...c, [k]: v }));
  const { data, error, loading } = useAsync(() => (ask && SERVER_ON ? api("POST", "/api/deriv/option-backtest", ask) : null), [ask]);
  if (!SERVER_ON) return <Empty>The option chains sit on the TA server; sign in to use this.</Empty>;
  const s = data?.stats;
  return <div className="stack"><div className="card"><div className="row wrap" style={{ gap: 10, alignItems: "end" }}>
      <Select label="Underlying" value={f.und} onChange={up("und")} options={unds.map((u) => ({ value: u, label: u }))} /><Select label="Strategy" value={f.strategy} onChange={up("strategy")} options={Object.entries(STRATEGIES).map(([value, x]) => ({ value, label: x.label }))} />
      <N label="Distance from price %" v={f.offset} set={up("offset")} step={0.5} /><N label="Fewest days to expiry" v={f.minDte} set={up("minDte")} /><N label="Most days to expiry" v={f.maxDte} set={up("maxDte")} /><N label="Take profit at % of premium" v={f.target} set={up("target")} step={5} /><N label="Stop at % of premium" v={f.stop} set={up("stop")} step={5} /><N label="Leave with days left" v={f.exitDte} set={up("exitDte")} /><N label="Slippage %" v={f.slippage} set={up("slippage")} step={0.1} />
      <Check checked={f.costs} onChange={up("costs")}>Take off brokerage and taxes</Check><button className="btn primary" onClick={() => setAsk({ ...f })}>Run backtest</button></div>
      <div className="small muted" style={{ marginTop: 6 }}>One lot, one position at a time, opened and closed at the day&apos;s closing price of contracts that really traded. 0 switches a target, stop or days-left rule off.</div></div>
    {error ? <Empty>{error.message}</Empty> : loading ? <Loading what="option chains" /> : data && (!data.sessions ? <Empty>No option chain is stored for {ask.und}.</Empty> : <>
      <div className="kpis"><Kpi label="Result, one lot" value={rs(s.total)} sub={`${data.from} to ${data.to}`} /><Kpi label="Trades closed" value={s.n} sub={`${data.sessions} sessions`} /><Kpi label="Winning trades" value={s.winRate == null ? "—" : `${Math.round(s.winRate * 100)}%`} /><Kpi label="Average trade" value={rs(s.avg)} /><Kpi label="Best / worst" value={`${rs(s.best)} / ${rs(s.worst)}`} /><Kpi label="Deepest fall" value={rs(s.maxDrawdown)} /><Kpi label="Costs paid" value={rs(s.costs)} /></div>
      {s.n < 20 && <div className="note">Only {s.n} trades: far too few to judge a strategy by. Chains are kept from {data.from} and grow by one session a day.</div>}
      <TvChart height={260} title={`${ask.und}: profit and loss, one lot (₹)`} series={[{ id: "pnl", type: "line", data: data.curve.map((c) => ({ time: c.d, value: c.v })), options: { color: "var(--ink)", lineWidth: 2, title: "Profit and loss" } }]} />
      <DataTable title="Trades" exportName="option_backtest" tableId="optbt" rows={data.trades} rowKey={(t) => t.in} pageSize={25} columns={[{ key: "in", label: "Opened", value: (t) => t.in }, { key: "out", label: "Closed", value: (t) => t.out }, { key: "ex", label: "Expiry", value: (t) => t.expiry }, { key: "l", label: "Contracts", value: (t) => t.legs.map((l) => `${l.side > 0 ? "Buy" : "Sell"} ${l.strike} ${l.cp > 0 ? "CE" : "PE"} ${l.px.toFixed(2)} → ${l.out.toFixed(2)}`).join("; "), render: (t) => <span style={{ whiteSpace: "normal" }}>{t.legs.map((l, i) => <div key={i}>{l.side > 0 ? "Buy" : "Sell"} {l.strike} {l.cp > 0 ? "CE" : "PE"}: {l.px.toFixed(2)} → {l.out.toFixed(2)}</div>)}</span> }, { key: "s", label: "Price Then / Now", value: (t) => t.spotOut, render: (t) => `${t.spotIn} / ${t.spotOut}` }, { key: "c", label: "Costs", num: true, value: (t) => t.cost, render: (t) => rs(t.cost) }, { key: "n", label: "Result", num: true, value: (t) => t.net, render: (t) => <span className={t.net > 0 ? "pos" : "neg"}>{rs(t.net)}</span> }, { key: "w", label: "Why It Closed", value: (t) => t.why }]} />
      <p className="legend-note">A record of these sessions, not a forecast. The day&apos;s low and high are not looked at, so a stop inside a day is seen only at the close, and margin is not modelled. {data.skipped ? `${data.skipped} sessions had no entry because a contract did not trade.` : ""}</p></>)}</div>;
}
function Kpi({ label, value, sub }) { return <div className="kpi"><div className="l">{label}</div><div className="v">{value}</div>{sub && <div className="small muted">{sub}</div>}</div>; }
