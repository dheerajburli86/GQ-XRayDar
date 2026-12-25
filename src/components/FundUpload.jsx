// Adding a fund house's month-end holdings file by hand, for the houses whose site gives nothing to a server. In-house only.
import { useState } from "react";
import { useAsync } from "../lib/useAsync.js";
import { api, postLong, SERVER_ON } from "../lib/server.js";
import { Empty, Loading } from "./ui.jsx";
import { DataTable } from "./DataTable.jsx";

const month = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
const read = (f) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok({ name: f.name, data: String(r.result).replace(/^data:[^,]*,/, "") }); r.onerror = () => no(new Error(`${f.name} could not be read`)); r.readAsDataURL(f); });

export function FundUpload() {
  const [tick, setTick] = useState(0), { data, error } = useAsync(() => (SERVER_ON ? api("GET", "/api/mf/houses") : null), [tick]);
  const [amc, setAmc] = useState(""), [mon, setMon] = useState(""), [files, setFiles] = useState([]), [res, setRes] = useState(null), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  if (!SERVER_ON) return <Empty>Adding a file needs the XRayDar server (sign in).</Empty>;
  if (error) return <Empty>The list of fund houses could not be loaded. Please try again.</Empty>;
  if (!data) return <Loading what="fund houses" />;
  const m = mon || data.due, hand = data.rows.filter((r) => r.page), house = data.rows.find((r) => r.amc === amc), covered = data.rows.filter((r) => r.month).reduce((a, r) => a + (r.share || 0), 0);
  const clear = () => { setRes(null); setErr(""); };
  const send = async (apply) => {
    if (files.reduce((a, f) => a + f.size, 0) > 40e6) { setErr("These files are over 40 MB together. Add them in smaller lots."); return; }
    setBusy(true); setErr("");
    try { const r = await postLong("/api/mf/upload", { amc, month: m, apply, files: await Promise.all(files.map(read)) }); setRes(r); if (r.applied) setTick((x) => x + 1); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <div className="stack">
      <div className="card stack">
        <h3>Add A Month-End File</h3>
        <p className="small muted">Holdings on file cover {covered.toFixed(0)}% of India&apos;s fund money. The fund houses in the table below do not give their file to our server, so someone downloads it from their site and adds it here, once a month. The file is checked first; nothing is saved until you press Save.</p>
        <div className="row wrap" style={{ gap: 10 }}>
          <label className="lbl-ctl">Fund house <select className="input" value={amc} onChange={(e) => { setAmc(e.target.value); clear(); }}><option value="">Choose…</option><optgroup label="Added by hand">{hand.map((r) => <option key={r.amc}>{r.amc}</option>)}</optgroup><optgroup label="Other fund houses">{data.rows.filter((r) => !r.page && !r.auto).map((r) => <option key={r.amc}>{r.amc}</option>)}</optgroup></select></label>
          <label className="lbl-ctl">Month <select className="input" value={m} onChange={(e) => { setMon(e.target.value); clear(); }}>{data.months.map((x) => <option key={x} value={x}>{month(x)}</option>)}</select></label>
          <input type="file" multiple accept=".xlsx,.xls,.zip" aria-label="Month-end file" onChange={(e) => { setFiles([...(e.target.files || [])]); clear(); }} />
          <button className="btn" disabled={busy || !amc || !files.length} onClick={() => send(false)}>Check the file</button>
          {res?.ok && !res.applied && <button className="btn primary" disabled={busy} onClick={() => send(true)}>Save {res.schemes.length} schemes</button>}
        </div>
        {house?.page && <div className="small"><a href={house.page} target="_blank" rel="noopener noreferrer">Open {house.amc}&apos;s page</a>: {house.how}</div>}
        {busy && <div className="small" role="status">Reading the file. A large one can take a minute.</div>}
        {err && <div className="note neg" role="alert">{err}</div>}
        {res?.problem && <div className="note neg" role="alert">{res.problem}</div>}
        {res && <div className={`small ${res.applied ? "pos" : ""}`}>{res.applied ? `Saved ${res.schemes.length} schemes and ${res.holdings.toLocaleString("en-IN")} holdings for ${month(res.month)}.` : `Found ${res.schemes.length} schemes and ${res.holdings.toLocaleString("en-IN")} holdings; ${res.matched} scheme names are in AMFI's list.`}{res.nSkipped > 0 && ` ${res.nSkipped} sheets were not used.`}</div>}
        {res?.skipped?.length > 0 && <details className="small muted"><summary>Sheets Not Used</summary>{res.skipped.map((x, i) => <div key={i}>{x}</div>)}</details>}
      </div>
      {res?.schemes?.length > 0 && <DataTable title="Schemes In The File" exportName="fund_file_check" rows={res.schemes} rowKey={(r) => r.scheme} pageSize={50} columns={[
        { key: "scheme", label: "Scheme", value: (r) => r.scheme }, { key: "holdings", label: "Holdings", num: true, value: (r) => r.holdings }, { key: "total", label: "Adds up to", num: true, value: (r) => r.total, render: (r) => <span className={r.total < 90 || r.total > 101.5 ? "neg" : ""}>{r.total.toFixed(1)}%</span> },
        { key: "known", label: "In AMFI's list", value: (r) => (r.known ? "Yes" : "No") }, { key: "dated", label: "Date in the sheet", value: (r) => (r.dated ? "Yes" : "Not stated") }]} />}
      <DataTable title="Files Added By Hand" exportName="fund_houses_by_hand" rows={hand} rowKey={(r) => r.amc} columns={[
        { key: "amc", label: "Fund house", value: (r) => r.amc }, { key: "share", label: "Share of fund money", num: true, value: (r) => r.share, render: (r) => (r.share == null ? "—" : `${r.share.toFixed(1)}%`) },
        { key: "month", label: "Month on file", value: (r) => r.month || "", render: (r) => (r.month ? `${month(r.month)}${r.month < data.due ? " (new month due)" : ""}` : "Not added yet") }, { key: "schemes", label: "Schemes", num: true, value: (r) => r.schemes },
        { key: "page", label: "Where to get it", value: (r) => r.page, sortable: false, render: (r) => <a href={r.page} target="_blank" rel="noopener noreferrer">Open page</a> }, { key: "how", label: "On that page", value: (r) => r.how, w: 340 }]} />
    </div>
  );
}
