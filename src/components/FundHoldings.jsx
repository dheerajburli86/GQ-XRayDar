// What a mutual fund holds, how much two funds hold the same things, and which funds hold a stock: from the fund houses' own month-end files.
import { useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { api, SERVER_ON } from "../lib/server.js";
import { DataTable } from "./DataTable.jsx";
import { InstrumentPicker } from "./pickers.jsx";
import { Empty, Loading, StockLink } from "./ui.jsx";
import { fundOverlap } from "../../engine/fundPortfolio.js";
const p = (v) => (v == null ? "—" : `${v.toFixed(2)}%`), cr = (v) => (v == null ? "—" : `₹${v.toLocaleString("en-IN", { maximumFractionDigits: v < 100 ? 2 : 0 })} Cr`);
const load = (r) => api("GET", `/api/mf/holdings?amc=${encodeURIComponent(r.amc)}&fund=${encodeURIComponent(r.fund || r.title)}`);
export function FundHoldings({ r }) {
  const d = useData(), { data, loading, error } = useAsync(() => (SERVER_ON ? load(r) : null), [r.code]);
  if (!SERVER_ON) return null;
  if (error) return <Empty>The holdings could not be loaded. Please try again.</Empty>;
  if (loading && !data) return <Loading what="holdings" />;
  if (!data?.rows?.length) return <div className="small muted">What this fund holds is not on file. Only some fund houses publish their month-end list in a form we can read; the Who Holds A Stock tab names them.</div>;
  const top = data.rows.slice(0, 10).reduce((a, x) => a + x.weight, 0);
  return <DataTable title={`What It Holds, ${data.d}: ${data.rows.length} Lines, Top Ten ${top.toFixed(1)}%`} exportName="fund_holdings" tableId="mfhold" rows={data.rows} rowKey={(x) => x.isin} pageSize={25} initialSort={{ key: "w", dir: "desc" }} columns={[
    { key: "n", label: "Holding", w: 260, value: (x) => x.name, render: (x) => { const s = d.secById.get(x.instrument_id); return s ? <StockLink sec={s}>{x.name}</StockLink> : x.name; } }, { key: "i", label: "Industry or rating", value: (x) => x.industry || "" },
    { key: "w", label: "% of the fund", num: true, value: (x) => x.weight, render: (x) => p(x.weight) }, { key: "v", label: "Value", num: true, value: (x) => x.value_cr, render: (x) => cr(x.value_cr) }, { key: "isin", label: "ISIN", value: (x) => x.isin }]} />;
}
/** Every pair of the chosen funds: the share of the money that sits in the same names. */
export function FundOverlap({ rows }) {
  const { data, loading } = useAsync(() => (SERVER_ON && rows.length > 1 ? Promise.all(rows.map((r) => load(r).then((x) => ({ r, h: x.rows || [], d: x.d }), () => ({ r, h: [] })))) : null), [rows.map((r) => r.code).join()]);
  const [pair, setPair] = useState(null), ok = (data || []).filter((x) => x.h.length), miss = (data || []).filter((x) => !x.h.length);
  const both = useMemo(() => { if (!pair) return null; const a = ok.find((x) => x.r.code === pair[0]), b = ok.find((x) => x.r.code === pair[1]); return a && b ? { a, b, ...fundOverlap(a.h, b.h) } : null; }, [pair, data]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!SERVER_ON || rows.length < 2) return null;
  return <div className="card"><h3>How Much They Hold The Same Things</h3>{loading && !data ? <Loading what="holdings" /> : ok.length < 2 ? <Empty>The holdings of at least two of these funds are needed, and they are not on file.</Empty> : <>
    <div style={{ overflowX: "auto" }}><table className="tbl"><thead><tr><th />{ok.map((x) => <th key={x.r.code}>{x.r.title}</th>)}</tr></thead><tbody>{ok.map((a) => <tr key={a.r.code}><td>{a.r.title}</td>{ok.map((b) => <td key={b.r.code} className="num">{a === b ? "" : <button className="linklike" onClick={() => setPair([a.r.code, b.r.code])}>{fundOverlap(a.h, b.h).pct.toFixed(1)}%</button>}</td>)}</tr>)}</tbody></table></div>
    {both && <DataTable title={`${both.a.r.title} And ${both.b.r.title}: ${both.both.length} Shared Names`} exportName="fund_overlap" tableId="mfover" rows={both.both} rowKey={(x) => x.isin} pageSize={25} columns={[{ key: "n", label: "Holding", value: (x) => x.name }, { key: "a", label: both.a.r.title, num: true, value: (x) => x.a, render: (x) => p(x.a) }, { key: "b", label: both.b.r.title, num: true, value: (x) => x.b, render: (x) => p(x.b) }]} />}</>}
    <div className="small muted">For each shared name the smaller of the two weights is counted. Click a figure to see the names.{miss.length > 0 && ` Not on file: ${miss.map((x) => x.r.title).join(", ")}.`}</div></div>;
}
export function WhoHolds() {
  const d = useData(), [st, setSt] = useState(null), { data: s } = useAsync(() => (SERVER_ON ? api("GET", "/api/mf/schemes") : null), []);
  const { data, loading } = useAsync(() => (st && SERVER_ON ? api("GET", `/api/mf/holders/${st.id}`) : null), [st?.id]);
  const houses = useMemo(() => { const m = new Map(); for (const x of s?.rows || []) m.set(x.amc, (m.get(x.amc) || 0) + 1); return [...m].sort((a, b) => b[1] - a[1]); }, [s]);
  if (!SERVER_ON) return <Empty>This needs the TA server.</Empty>;
  return <div className="card"><h3>Which Mutual Funds Hold A Stock</h3><InstrumentPicker value={st ? { label: `${st.symbol} · ${st.name}` } : null} secOnly placeholder="Indian stock…" onChange={(v) => { const x = d.secById.get(v?.id || String(v?.key || "").replace(/^s:/, "")); if (x?.country === "India") setSt(x); }} />
    {loading ? <Loading what="funds" /> : data && (!data.rows.length ? <Empty>No fund on file holds it.</Empty> : <DataTable title={`${data.rows.length} Funds Hold ${st.symbol}`} exportName="fund_holders" tableId="mfwho" rows={data.rows} rowKey={(r) => `${r.amc}${r.scheme}`} pageSize={50} columns={[{ key: "s", label: "Fund", w: 260, value: (r) => r.scheme }, { key: "a", label: "Fund house", value: (r) => r.amc.replace(/ Mutual Fund$/, "") }, { key: "w", label: "% of the fund", num: true, value: (r) => r.weight, render: (r) => p(r.weight) }, { key: "v", label: "Value", num: true, value: (r) => r.value_cr, render: (r) => cr(r.value_cr) }, { key: "d", label: "As of", value: (r) => r.d }]} />)}
    <div className="small muted" style={{ marginTop: 8 }}>{houses.length ? `On file: ${houses.map(([a, n]) => `${a.replace(/ Mutual Fund$/, "")} (${n} schemes)`).join(", ")}. Other fund houses hold stocks too; their lists are not on file here.` : "No fund house's list is on file yet."}</div></div>;
}
