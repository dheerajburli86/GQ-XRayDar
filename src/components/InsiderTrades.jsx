// Insider trades and large-shareholder disclosures (NSE), for the filings page and, with `id`, for one company.
import { useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { DataTable } from "./DataTable.jsx";
import { Check, Empty, Loading, Select, StockLink } from "./ui.jsx";
import { insiderNet, insiderText, isBuy, isSell, onMarket, who } from "../../engine/insider.js";
const ago = (n) => new Date(Date.now() + 5.5 * 3600_000 - n * 86400_000).toISOString().slice(0, 10);
const cr = (v) => (v == null ? "—" : `₹${(v / 1e7).toLocaleString("en-IN", { maximumFractionDigits: 2 })} Cr`);
export function InsiderTrades({ id = null }) {
  const d = useData(), [days, setDays] = useState(id ? 365 : 30), [mkt, setMkt] = useState(!id);
  const { data, error } = useAsync(() => (d.api.insider ? Promise.all([d.api.insider(ago(days), id), d.api.sast(ago(days), id)]) : [[], []]), [d.api, days, id]);
  if (error) return <Empty>Insider trades could not be loaded. Please try again.</Empty>;
  if (!data) return <Loading what="insider trades" />;
  const S = (r) => { const s = d.secById.get(r.instrument_id); return s ? <StockLink sec={s} /> : <span>{r.symbol}</span>; };
  const rows = data[0].filter((r) => !mkt || onMarket(r)), net = id ? [] : insiderNet(data[0]);
  const stock = id ? [] : [{ key: "s", label: "Stock", value: (r) => r.symbol, render: S }, { key: "n", label: "Company", value: (r) => r.name }];
  return <div className="stack">
    <div className="row wrap" style={{ gap: 10 }}><Select label="Period" value={String(days)} onChange={(v) => setDays(+v)} options={[7, 30, 90, 365].map((n) => ({ value: String(n), label: `Last ${n} days` }))} /><Check checked={mkt} onChange={setMkt}>Only trades made on the market</Check></div>
    {!id && <DataTable title="Money Insiders Put In Or Took Out" exportName="insider_net" tableId="insnet" rows={net} rowKey={(r) => r.symbol} pageSize={20} columns={[...stock, { key: "b", label: "Bought", num: true, value: (r) => r.bought, render: (r) => cr(r.bought) }, { key: "x", label: "Sold", num: true, value: (r) => r.sold, render: (r) => cr(r.sold) }, { key: "net", label: "Net", num: true, value: (r) => r.net, render: (r) => <span className={r.net > 0 ? "pos" : "neg"}>{cr(r.net)}</span> }, { key: "k", label: "Trades", num: true, value: (r) => r.n }, { key: "l", label: "Latest", value: (r) => r.last }]} />}
    <DataTable title="Insider Trades" exportName="insider_trades" tableId="insider" rows={rows} rowKey={(r) => r.id} pageSize={id ? 15 : 50} initialSort={{ key: "at", dir: "desc" }} columns={[{ key: "at", label: "Filed", value: (r) => r.at, render: (r) => String(r.at).slice(0, 10) }, ...stock, { key: "w", label: "Who", value: (r) => who(r) }, { key: "side", label: "Side", value: (r) => (isBuy(r) ? "Buy" : isSell(r) ? "Sell" : r.side || "—"), render: (r) => <span className={isBuy(r) ? "pos" : isSell(r) ? "neg" : ""}>{isBuy(r) ? "Buy" : isSell(r) ? "Sell" : r.side || "—"}</span> }, { key: "q", label: "Shares", num: true, value: (r) => r.qty }, { key: "v", label: "Value", num: true, value: (r) => r.value, render: (r) => cr(r.value) }, { key: "m", label: "How", value: (r) => r.mode }, { key: "a", label: "Holding After %", num: true, value: (r) => r.after_pct }, { key: "t", label: "In Words", value: insiderText }]} />
    <DataTable title="Large Shareholders (5% And Above)" exportName="sast" tableId="sast" rows={data[1]} rowKey={(r) => r.id} pageSize={id ? 10 : 25} initialSort={{ key: "at", dir: "desc" }} columns={[{ key: "at", label: "Filed", value: (r) => r.at, render: (r) => String(r.at).slice(0, 10) }, ...stock, { key: "w", label: "Shareholder", value: (r) => r.acquirer }, { key: "side", label: "Side", value: (r) => r.side }, { key: "m", label: "Moved %", num: true, value: (r) => r.moved_pct }, { key: "a", label: "Holds After %", num: true, value: (r) => r.after_pct }, { key: "u", label: "Document", value: (r) => r.url || "", render: (r) => (r.url ? <a href={r.url} target="_blank" rel="noreferrer">Open</a> : "—") }]} />
    <p className="legend-note">As filed with NSE under the insider-trading and takeover rules. NSE changed the form for insider trades in May 2026; trades filed after 28 April 2026 are not loaded yet, so the insider tables stop there. The large-shareholder table is up to date. Insiders sell for ordinary reasons too (tax, a house, share options), so one sale says little.</p></div>;
}
