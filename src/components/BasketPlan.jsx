// Turns one of the user's own baskets into whole shares for an amount, and compares it with a portfolio they already hold.
import { useMemo, useState } from "react";
import { usePersistent } from "../lib/storage.js";
import { DataTable } from "./DataTable.jsx";
import { Select, StockLink } from "./ui.jsx";
import { basketPlan, basketDrift } from "../../engine/basket.js";
import { runLedger } from "../../engine/portfolio.js";
export function BasketPlan({ members, method, ccy, prices, name }) {
  const [amount, setAmount] = useState("100000"), [pf, setPf] = useState(""), [pfs] = usePersistent("portfolios", []);
  const amt = +String(amount).replace(/,/g, ""), byId = useMemo(() => new Map(members.map((m) => [m.id, m.sec])), [members]);
  const list = members.map((m) => ({ id: m.id, price: prices.get(m.id)?.price, weight: method === "EW" ? 1 : method === "CUSTOM" ? +m.weight : prices.get(m.id)?.cap }));
  const chosen = (Array.isArray(pfs) ? pfs : []).find((p) => p.id === pf);
  const held = useMemo(() => (chosen ? new Map([...runLedger(chosen.txs || [], { cashAccount: chosen.cashAccount }).positions.values()].filter((x) => x.qty > 0).map((x) => [String(x.ref).replace(/^s:/, ""), x.qty])) : null), [chosen]);
  const r = held ? basketDrift(list, held, amt > 0 ? amt : 0) : basketPlan(list, amt), n = (v) => (v == null || !Number.isFinite(v) ? "" : v.toLocaleString(ccy === "INR" ? "en-IN" : "en-US", { maximumFractionDigits: 2 }));
  return <div className="card"><div className="h3">Turn This Basket Into Shares</div>
    <div className="row wrap" style={{ gap: 10 }}><label className="lbl-ctl">{held ? "New money to add" : "Amount"} ({ccy}) <input className="input" inputMode="decimal" style={{ width: 130 }} value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
      <Select label="Compare with my portfolio" value={pf} onChange={(v) => setPf(v || "")} allowEmpty="None" options={(Array.isArray(pfs) ? pfs : []).map((p) => ({ value: p.id, label: p.name }))} /></div>
    {r.rows.length > 0 && <><DataTable title="Shares For Each Stock" compact pageSize={50} exportName={`${name} plan`} rows={r.rows} columns={[
      { key: "s", label: "Stock", value: (x) => byId.get(x.id)?.symbol, render: (x) => <StockLink sec={byId.get(x.id)} /> }, { key: "w", label: "Your weight %", num: true, value: (x) => x.weight * 100 }, { key: "p", label: `Last close (${ccy})`, num: true, value: (x) => x.price },
      ...(held ? [{ key: "h", label: "Shares held", num: true, value: (x) => x.held }, { key: "hw", label: "Weight now %", num: true, value: (x) => x.heldWeight * 100 }] : []), { key: "q", label: held ? "Shares at your weights" : "Shares", num: true, value: (x) => x.shares }, ...(held ? [{ key: "c", label: "Difference in shares", num: true, value: (x) => x.change }] : []), { key: "v", label: `Value (${ccy})`, num: true, value: (x) => x.value }]} />
      <div className="small muted">{n(r.spent)} in shares, {n(r.cash)} left over because only whole shares are counted. Closing prices, before brokerage and tax.{r.left.length ? ` Left out, no price or weight: ${r.left.map((x) => byId.get(x.id)?.symbol).join(", ")}.` : ""} {held ? "Stocks in the portfolio that are not in this basket are not counted. " : ""}You choose the stocks and the weights; this is arithmetic, not advice.</div></>}
  </div>;
}
