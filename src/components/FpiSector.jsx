// What foreign portfolio investors bought and sold in each sector, fortnight by fortnight, as NSDL reports it (engine/fpiSector.js).
import { useState } from "react";
import { useAsync } from "../lib/useAsync.js";
import { api, SERVER_ON } from "../lib/server.js";
import { isInhouse } from "../lib/audience.js";
import { fpiPeriod } from "../../engine/fpiSector.js";
import { DataTable } from "./DataTable.jsx";
import { BarChart, LineChart } from "./FundSvg.jsx";
import { Empty, Kpi, Loading, Select, Seg } from "./ui.jsx";
import { OwnerFlows } from "./OwnerFlows.jsx";
const cr = (v) => (v == null ? "—" : `${v >= 0 ? "+" : "−"}₹${Math.abs(Math.round(v)).toLocaleString("en-IN")} Cr`), day = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const TWO = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 420px), 1fr))", gap: 16 };
const SPAN = [{ value: "1", label: "Latest fortnight" }, { value: "2", label: "1 month" }, { value: "6", label: "3 months" }, { value: "12", label: "6 months" }, { value: "24", label: "1 year" }, { value: "999", label: "All" }];
export function ForeignMoney() {
  const [view, setView] = useState("nsdl");
  return <div className="stack"><Seg value={view} onChange={setView} options={[{ value: "nsdl", label: "Every fortnight, by sector" }, { value: "own", label: "Every quarter, by company" }]} />{view === "nsdl" ? <FpiSector /> : <OwnerFlows />}</div>;
}
function FpiSector() {
  const [tick, setTick] = useState(0), { data, error } = useAsync(() => (SERVER_ON ? api("GET", "/api/fpi-sector") : null), [tick]), [span, setSpan] = useState("2"), [to, setTo] = useState(""), [sec, setSec] = useState("");
  const rows = data?.rows || [], P = fpiPeriod(rows, { n: +span, to: to || null }), dates = [...new Set(rows.map((r) => r.d))].sort();
  if (!SERVER_ON) return <Empty>This view needs the XRayDar server (sign in).</Empty>; if (error) return <Empty>{error}</Empty>; if (!data) return <Loading what="NSDL figures" />;
  if (!P) return <div className="stack"><Empty>No NSDL file has been added yet.</Empty><Add done={() => setTick((x) => x + 1)} /></div>;
  const S = P.sectors, line = dates.filter((d) => d <= P.to), of = (d) => rows.filter((r) => r.d === d && (!sec || r.sector === sec)), sum = (f) => line.map((d) => of(d).reduce((a, r) => a + r[f], 0)), up = S.filter((s) => s.net > 0).length, src = rows.find((r) => r.d === P.to && r.source)?.source;
  return <div className="stack">
    <div className="row wrap" style={{ gap: 10 }}><Seg value={span} onChange={setSpan} options={SPAN} /><Select label="Up to" value={P.to} onChange={setTo} options={[...dates].reverse().map((d) => ({ value: d, label: day(d) }))} /></div>
    <div className="kpis"><Kpi label="Foreign investors, net" value={cr(P.total.net)} cls={P.total.net < 0 ? "neg" : "pos"} sub={P.n === 1 ? `Fortnight to ${day(P.to)}` : `${P.n} fortnights to ${day(P.to)}`} /><Kpi label="Shares they hold" value={`₹${(P.total.auc / 1e5).toFixed(2)} lakh Cr`} sub={day(P.to)} /><Kpi label="Sectors bought" value={`${up} of ${S.length}`} /></div>
    <div className="card" style={TWO}><BarChart title="Bought (+) or sold (−) in each sector, ₹ crore" labels={S.map((s) => s.sector)} series={[{ name: "Net investment", values: S.map((s) => s.net), color: "#2563eb" }]} /></div>
    <DataTable title="Sectors" exportName="fpi_nsdl_sectors" tableId="fpinsdl" rows={S} rowKey={(r) => r.sector} pageSize={30} onRowClick={(r) => setSec(sec === r.sector ? "" : r.sector)} columns={[{ key: "s", label: "Sector", value: (r) => r.sector }, { key: "n", label: "Net (₹ Cr)", num: true, value: (r) => r.net, render: (r) => <span className={r.net < 0 ? "neg" : "pos"}>{cr(r.net)}</span> }, { key: "p", label: "Net, % of what they held", num: true, value: (r) => r.ofHeld, render: (r) => (r.ofHeld == null ? "—" : `${r.ofHeld.toFixed(1)}%`) }, { key: "a", label: "Holding (₹ Cr)", num: true, value: (r) => r.auc, render: (r) => Math.round(r.auc).toLocaleString("en-IN") }, { key: "h", label: "Share of all holdings", num: true, value: (r) => r.share, render: (r) => `${r.share.toFixed(1)}%` }, { key: "r", label: "Fortnights in a row", num: true, value: (r) => r.run, render: (r) => (r.run > 0 ? `${r.run} bought` : r.run < 0 ? `${-r.run} sold` : "—") }]} />
    <div className="card stack"><Select label="Sector" value={sec} onChange={setSec} options={[{ value: "", label: "All sectors" }, ...S.map((s) => s.sector).sort().map((x) => ({ value: x, label: x }))]} />
      <div style={TWO}><BarChart title={`${sec || "All sectors"}: net each fortnight, ₹ crore`} labels={line.map((d) => d.slice(2))} series={[{ name: "Net investment", values: sum("net"), color: "#2563eb" }]} />
      <LineChart title={`${sec || "All sectors"}: value held, ₹ lakh crore`} labels={line} series={[{ name: "Holding", values: sum("auc").map((v) => v / 1e5), color: "#2563eb" }]} /></div></div>
    <p className="legend-note">Source: NSDL, fortnightly sector-wise FPI data, equity only. The holding also moves with share prices, not only with buying and selling. {src && <a href={src} target="_blank" rel="noopener noreferrer">Open NSDL&apos;s report for {day(P.to)}</a>}</p>
    <Add done={() => setTick((x) => x + 1)} />
  </div>;
}
function Add({ done }) {
  const [msg, setMsg] = useState(""); if (!isInhouse()) return null;
  const send = async (f) => { if (!f) return; setMsg("Reading the file…"); try { const r = await api("POST", "/api/fpi-sector", { csv: await f.text() }); setMsg(`Saved ${r.rows.toLocaleString("en-IN")} rows, ${r.fortnights} fortnights, ${day(r.from)} to ${day(r.to)}.`); done(); } catch (e) { setMsg(e.message); } };
  return <div className="row wrap small" style={{ gap: 10 }}><label className="btn sm">Add an NSDL file<input type="file" accept=".csv" hidden onChange={(e) => { send(e.target.files[0]); e.target.value = ""; }} /></label><span>{msg || "NSDL gives new figures twice a month. Its site does not allow programs, so the file is added by hand."}</span></div>;
}
