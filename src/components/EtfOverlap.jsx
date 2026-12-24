// Compare what two funds hold, and find the funds that hold a stock (engine/etfOverlap.js).
import { useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { api, SERVER_ON } from "../lib/server.js";
import { DataTable } from "./DataTable.jsx";
import { InstrumentPicker } from "./pickers.jsx";
import { Empty, Loading, StockLink } from "./ui.jsx";
const p = (v) => (v == null ? "—" : `${v.toFixed(2)}%`);
export function EtfOverlap() {
  const d = useData(), etf = (s) => d.secs.find((x) => x.symbol === s && x.assetClass === "ETF" && ["India", "United States"].includes(x.country)), [a, setA] = useState(() => etf("SPY") || null), [b, setB] = useState(() => etf("QQQ") || null), [st, setSt] = useState(null);
  const pick = (set, cls) => (v) => { const s = d.secById.get(v?.id || String(v?.key || "").replace(/^s:/, "")); if (s?.assetClass === cls) set(s); };
  const { data, error, loading } = useAsync(() => (a && b && SERVER_ON ? api("GET", `/api/etf-overlap?a=${encodeURIComponent(a.symbol)}&b=${encodeURIComponent(b.symbol)}`) : null), [a?.id, b?.id]);
  const { data: who, loading: l2 } = useAsync(() => (st && SERVER_ON ? api("GET", `/api/etf-holders/${st.id}`) : null), [st?.id]);
  if (!SERVER_ON) return <Empty>This needs the TA server.</Empty>;
  const est = data?.a.estimated || data?.b.estimated, part = data && !est && (data.seenA < 95 || data.seenB < 95);
  return <div className="stack"><div className="card"><h4 style={{ margin: "0 0 6px" }}>Two Funds, Side By Side</h4><div className="row wrap" style={{ gap: 10 }}><InstrumentPicker value={a ? { label: `${a.symbol} · ${a.name}` } : null} onChange={pick(setA, "ETF")} secOnly placeholder="First ETF…" /><InstrumentPicker value={b ? { label: `${b.symbol} · ${b.name}` } : null} onChange={pick(setB, "ETF")} secOnly placeholder="Second ETF…" /></div>
      {error ? <Empty>{error.message}</Empty> : loading ? <Loading what="holdings" /> : data && (!data.a.holdings.length || !data.b.holdings.length ? <Empty>No holdings are on file for {!data.a.holdings.length ? a.symbol : b.symbol}.</Empty> : <><p style={{ margin: "10px 0" }}><b style={{ fontSize: "1.6em" }}>{data.pct.toFixed(1)}%</b> of the money sits in the same companies ({data.common.length} shared).</p>
        {est && <div className="note">Indian fund weights are estimated from company size; the list of companies is the fund&apos;s index.</div>}{part && <div className="note">Only the largest holdings are on file ({Math.round(data.seenA)}% of {a.symbol}, {Math.round(data.seenB)}% of {b.symbol}), so the real overlap is higher.</div>}
        <DataTable title="Held By Both" exportName="etf_overlap" tableId="etfov" rows={data.common} rowKey={(r) => r.symbol} pageSize={25} columns={[{ key: "s", label: "Company", value: (r) => r.symbol }, { key: "n", label: "Name", value: (r) => r.name || "" }, { key: "a", label: a.symbol, num: true, value: (r) => r.a, render: (r) => p(r.a) }, { key: "b", label: b.symbol, num: true, value: (r) => r.b, render: (r) => p(r.b) }]} /></>)}</div>
    <div className="card"><h4 style={{ margin: "0 0 6px" }}>Which Funds Hold A Stock</h4><InstrumentPicker value={st ? { label: `${st.symbol} · ${st.name}` } : null} onChange={pick(setSt, "Stock")} secOnly placeholder="Indian or US stock…" />
      {l2 ? <Loading what="funds" /> : who && (!who.rows.length ? <Empty>No fund on file holds it among its largest holdings.</Empty> : <DataTable title={`${who.rows.length} Funds Hold ${st.symbol}`} exportName="etf_holders" tableId="etfwho" rows={who.rows} rowKey={(r) => r.symbol} pageSize={25} columns={[{ key: "s", label: "Fund", value: (r) => r.symbol, render: (r) => { const s = etf(r.symbol); return s ? <StockLink sec={s} /> : r.symbol; } }, { key: "n", label: "Name", value: (r) => r.name || "" }, { key: "w", label: "Weight In The Fund", num: true, value: (r) => r.weight, render: (r) => p(r.weight) }]} />)}<div className="small muted">US funds: their 25 largest holdings. Indian funds: every company of the index they follow, without weights.</div></div></div>;
}
