// Import older daily prices (stock, index or ETF) from a CSV / Excel file, to reach back beyond the ~5,000 sessions the
// data providers give. Only dates BEFORE the first stored price are added; the file is checked against the stored
// closes on the dates both have. server/lib/historyImport.mjs does the work; charts read the result at once.
import { useEffect, useState } from "react";
import { PageHead, Check } from "../components/ui.jsx";
import { InstrumentPicker } from "../components/pickers.jsx";
import { DataTable } from "../components/DataTable.jsx";
import { api, postLong, SERVER_ON } from "../lib/server.js";

export default function HistoryImport() {
  const [inst, setInst] = useState(null), [file, setFile] = useState(null), [text, setText] = useState("");
  const [dayFirst, setDayFirst] = useState(true), [rescale, setRescale] = useState(false);
  const [res, setRes] = useState(null), [busy, setBusy] = useState(false), [err, setErr] = useState(""), [list, setList] = useState([]);
  const loadList = () => api("GET", "/api/history/imports").then(setList).catch(() => {});
  useEffect(() => { if (SERVER_ON) loadList(); }, []);
  const send = async (apply) => {
    setBusy(true); setErr("");
    try {
      const body = { ref: inst?.ref, dayFirst, rescale, apply, ...(file ? { file } : { text }) };
      const r = await postLong("/api/history/import", body);
      setRes(r); if (r.applied) loadList();
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const pick = (f) => { if (!f) return; const r = new FileReader(); r.onload = () => { setFile({ name: f.name, type: f.type, data: String(r.result).replace(/^data:[^,]*,/, "") }); setRes(null); }; r.readAsDataURL(f); };
  if (!SERVER_ON) return <div className="note">Importing history needs the XRayDar server (sign in).</div>;
  return (
    <div className="stack">
      <PageHead title="Import Price History" sub="Add older daily prices for a stock, index or ETF from a CSV or Excel file. Our data sources give about 5,000 trading days (roughly 20 years); a file reaches further back." />
      <div className="card stack">
        <div className="row wrap" style={{ gap: 10 }}>
          <InstrumentPicker value={inst} onChange={(r) => { setInst(r); setRes(null); }} secOnly placeholder="Stock, index or ETF…" />
          <input type="file" accept=".csv,.txt,.tsv,.xlsx,text/csv" onChange={(e) => pick(e.target.files?.[0])} />
          <Check checked={dayFirst} onChange={setDayFirst}>Dates are day/month/year (tick if your file writes 25/12/2026)</Check>
          <Check checked={rescale} onChange={setRescale}>Rescale onto the stored prices</Check>
        </div>
        {!file && <textarea className="input" rows={5} placeholder={"…or paste it here. Needs a Date and a Close column; Open, High, Low, Volume are optional.\nDate,Open,High,Low,Close,Volume\n02-01-1995,1000,1010,990,1005,12000"} value={text} onChange={(e) => { setText(e.target.value); setRes(null); }} />}
        {file && <div className="small">{file.name} <button className="btn sm ghost" onClick={() => { setFile(null); setRes(null); }}>clear</button></div>}
        <div className="row" style={{ gap: 8 }}>
          <button className="btn sm" disabled={busy || !inst || (!file && !text.trim())} onClick={() => send(false)}>Check the file</button>
          {res && !res.applied && res.toAdd > 0 && <button className="btn sm primary" disabled={busy} onClick={() => send(true)}>Add {res.toAdd.toLocaleString()} older bars</button>}
        </div>
        {busy && <div className="small">Working…</div>}
        {err && <div className="note neg">{err}</div>}
        {res && (
          <div className="stack small" style={{ gap: 4 }}>
            <div><b>{res.instrument.symbol}</b> {res.instrument.name}: file {res.fileRows.toLocaleString()} rows, {res.fileFrom} to {res.fileTo}; stored prices start {res.storedFrom || "nowhere (none stored)"}.</div>
            <div>{res.toAdd ? <>Adds <b>{res.toAdd.toLocaleString()}</b> bars, {res.addFrom} to {res.addTo}.</> : "Adds nothing."} {res.overlapDays ? <>Checked on {res.overlapDays} shared dates: file / stored close = {res.overlapRatio}{res.rescaled ? " (rescaled to fit)" : ""}.</> : null}</div>
            {res.warnings?.map((w) => <div key={w} className="neg">⚠ {w}</div>)}
            {res.errors?.length > 0 && <div className="muted">Rows skipped: {res.errors.join(" · ")}</div>}
            <div className={res.applied ? "pos" : "muted"}>{res.note}</div>
          </div>
        )}
      </div>
      <DataTable title="Imported History" rows={list} exportName="history-imports" columns={[
        { key: "symbol", label: "Symbol" }, { key: "name", label: "Name" }, { key: "n", label: "Bars", num: true }, { key: "from", label: "From" }, { key: "to", label: "To" },
        { key: "at", label: "Imported", value: (r) => String(r.at || "").slice(0, 16).replace("T", " ") },
        { key: "rm", label: "", sortable: false, export: false, render: (r) => <button className="btn sm ghost" title="Remove the imported bars of this instrument" onClick={async () => { if (confirm(`Remove all imported bars of ${r.symbol}?`)) { await api("DELETE", `/api/history/import/${r.id}`); loadList(); } }}>✕</button> },
      ]} />
    </div>
  );
}
