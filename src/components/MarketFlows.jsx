// FII / DII daily totals and the IPO calendar (India). NSE's public pages, stored by pg_cron tas-feeds. Maths: engine/marketFlows.js.
import { useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { DataTable } from "./DataTable.jsx";
import { BarChart, LineChart } from "./FundSvg.jsx";
import { Badge, Empty, Kpi, Loading, Seg } from "./ui.jsx";
import { fmtInrUnit } from "../../engine/format.js";
import { flowRows, flowStreak, flowLine, ipoRow } from "../../engine/marketFlows.js";

const cr = (v) => (v == null ? "—" : `${v >= 0 ? "+" : "−"}₹${Math.abs(Math.round(v)).toLocaleString("en-IN")} Cr`);
const streak = (n) => (!n ? "" : `${n > 0 ? "Net buyer" : "Net seller"} for ${Math.abs(n)} day${Math.abs(n) > 1 ? "s" : ""} in a row`);
export function InstitutionFlows() {
  const d = useData();
  const { data, loading, error } = useAsync(() => (d.api.fiiDii ? d.api.fiiDii() : []), [d.api]);
  const [n, setN] = useState("60");
  const all = useMemo(() => flowRows(data), [data]), rows = all.slice(-n), last = rows[rows.length - 1];
  if (error) return <Empty>The flows could not be loaded. Please try again.</Empty>;
  if (loading && !data) return <Loading what="institution flows" />;
  if (!last) return <Empty>No day stored yet.</Empty>;
  const labels = rows.map((r) => r.d.slice(5));
  return (
    <div className="stack">
      <div className="kpis">
        <Kpi label={`Foreign institutions (FII), ${last.d}`} value={cr(last.fii)} sub={streak(flowStreak(all, "fii"))} cls={last.fii < 0 ? "neg" : "pos"} />
        <Kpi label={`Indian institutions (DII), ${last.d}`} value={cr(last.dii)} sub={streak(flowStreak(all, "dii"))} cls={last.dii < 0 ? "neg" : "pos"} />
        <Kpi label="Both together" value={cr(last.both)} cls={last.both < 0 ? "neg" : "pos"} />
      </div>
      <div className="note">{flowLine(last)}</div>
      {rows.length > 1 ? <div className="card"><Seg value={n} onChange={setN} options={[{ value: "20", label: "20 days" }, { value: "60", label: "60 days" }, { value: "250", label: "1 year" }]} />
        <BarChart title="Net buying (+) or selling (−) each day, ₹ crore" labels={labels} series={[{ name: "Foreign (FII)", values: rows.map((r) => r.fii), color: "#2563eb" }, { name: "Indian (DII)", values: rows.map((r) => r.dii), color: "#ea580c" }]} />
        <LineChart title="Added up since the first day stored, ₹ crore" labels={labels} series={[{ name: "Foreign (FII)", values: rows.map((r) => r.fiiCum), color: "#2563eb" }, { name: "Indian (DII)", values: rows.map((r) => r.diiCum), color: "#ea580c" }]} /></div>
        : <p className="small muted">NSE publishes only the latest day, so the history starts on {all[0].d} and grows by one day each session. Charts appear from the second day.</p>}
      <DataTable title="Day By Day" exportName="fii_dii" tableId="fiidii" rows={[...rows].reverse()} rowKey={(r) => r.d} pageSize={30} columns={[
        { key: "d", label: "Date", value: (r) => r.d }, ...[["fiiBuy", "FII bought"], ["fiiSell", "FII sold"], ["fii", "FII net"], ["diiBuy", "DII bought"], ["diiSell", "DII sold"], ["dii", "DII net"], ["both", "Both, net"]].map(([k, l]) => ({ key: k, label: `${l} (₹ Cr)`, num: true, value: (r) => r[k] ?? null, render: (r) => (r[k] == null ? "—" : <span className={["fii", "dii", "both"].includes(k) ? (r[k] < 0 ? "neg" : "pos") : ""}>{Math.round(r[k]).toLocaleString("en-IN")}</span>) }))]} />
      <p className="legend-note">Source: NSE, cash market, provisional figures across NSE, BSE and MSEI. Futures and options positions of FIIs are on the Derivatives dashboard.</p>
    </div>
  );
}

export function IpoCalendar() {
  const d = useData();
  const { data, loading, error } = useAsync(() => (d.api.ipos ? d.api.ipos() : []), [d.api]);
  const [show, setShow] = useState("now"), [board, setBoard] = useState("");
  const all = useMemo(() => (data || []).map(ipoRow), [data]);
  if (error) return <Empty>The IPO list could not be loaded. Please try again.</Empty>;
  if (loading && !data) return <Loading what="IPOs" />;
  const rows = all.filter((r) => (show === "now" ? r.status !== "Closed" : r.status === "Closed") && (!board || r.board === board)), cnt = (s) => all.filter((r) => r.status === s).length;
  return (
    <div className="stack">
      <div className="row wrap" style={{ gap: 8 }}><Seg value={show} onChange={setShow} options={[{ value: "now", label: `Open and coming (${cnt("Open") + cnt("Coming")})` }, { value: "past", label: "Past" }]} /><Seg value={board} onChange={setBoard} options={[{ value: "", label: "All" }, { value: "Main board", label: "Main board" }, { value: "SME", label: "SME" }]} /></div>
      {!rows.length ? <Empty>No share issue in this view.</Empty> : <DataTable title={show === "now" ? "Open And Coming IPOs" : "Past IPOs"} exportName="ipos" tableId={`ipo-${show}`} rows={rows} rowKey={(r) => `${r.symbol}${r.start_d}`} pageSize={50} initialSort={{ key: "s", dir: show === "now" ? "asc" : "desc" }} columns={[
        { key: "name", label: "Company", value: (r) => r.name }, ...(rows.some((r) => r.board === "Main board") ? [{ key: "ai", label: "Offer document", value: () => "", render: (r) => <a className="btn sm" href={`#/aireads?tab=ipo&id=${encodeURIComponent(r.symbol)}`}>In plain words</a> }] : []), { key: "sym", label: "Symbol", value: (r) => r.symbol }, { key: "st", label: "Status", value: (r) => r.status, render: (r) => <Badge kind={r.status === "Open" ? "g" : r.status === "Coming" ? "a" : ""}>{r.status}</Badge> }, { key: "b", label: "Board", value: (r) => r.board },
        { key: "s", label: "Opens", value: (r) => r.start_d }, { key: "e", label: "Closes", value: (r) => r.end_d || "" }, { key: "p", label: "Price band (₹)", num: true, value: (r) => r.hi, render: (r) => (r.hi == null ? "—" : r.lo !== r.hi ? `${r.lo} to ${r.hi}` : r.hi) },
        ...(show === "now" ? [{ key: "v", label: "Size at the top price", num: true, value: (r) => r.value, render: (r) => (r.value ? fmtInrUnit(r.value) : "—") }, { key: "x", label: "Times subscribed", num: true, value: (r) => r.times ?? null, render: (r) => (r.times == null ? "—" : `${(+r.times).toFixed(2)}x`) }]
          : [{ key: "f", label: "Issue price (₹)", num: true, value: (r) => r.final }, { key: "l", label: "Listed on", value: (r) => r.listing_d || "" }]), { key: "t", label: "Type", value: (r) => r.issue_type || "" }]} />}
      <p className="legend-note">Source: NSE. Issues listed only on BSE are not covered. &quot;Times subscribed&quot; is all bids against the shares on offer, as NSE last showed it. This is a calendar, not a view on any issue.</p>
    </div>
  );
}
