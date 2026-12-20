// Scan library (owner's list, 20 Dec 2026; StockEdge style): every ready-made screen grouped by category with a live count,
// tick several to combine them (all of them, or any of them), and rewind a screen to a past date. Maths: engine/scanLibrary.js.
import { useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { usePersistent } from "../lib/storage.js";
import { Seg, Badge, StockLink, Empty } from "./ui.jsx";
import { glocomHidden } from "../lib/audience.js";
import { rowRankCmp } from "../../engine/turnover.js";
import { buildLibrary, combineScans, runCombined, rewindScan, rewindable } from "../../engine/scanLibrary.js";

const MAX_REWIND = 200;
async function loadBars(d, ids) {
  const out = new Map(); let next = 0;
  const w = async () => { while (next < ids.length) { const id = ids[next++]; try { const b = await d.api.bars(id); if (b?.close?.length) out.set(id, b); } catch { /* skip */ } } };
  await Promise.all([w(), w(), w(), w()]);
  return out;
}

export function ScanLibrary({ scans, onLoad }) {
  const d = useData();
  const [saved] = usePersistent("screens", []);
  const [open, setOpen] = useState(false);
  const [cat, setCat] = useState(null);
  const [picked, setPicked] = useState([]);
  const [how, setHow] = useState("all");
  const [date, setDate] = useState("");
  const all = useMemo(() => [...scans, ...(saved || []).map((s) => ({ name: `My screen: ${s.name}`, conditions: s.conditions || [], match: s.match }))], [scans, saved]);
  const lib = useMemo(() => (open ? buildLibrary(all, d.rows, { hideGlocom: glocomHidden() }) : []), [open, all, d.rows]);
  const byName = (n) => all.find((s) => s.name === n);
  const combo = picked.length ? combineScans(picked.map(byName), how) : null;
  const comboRows = useMemo(() => (combo ? runCombined(d.rows, combo) : null), [combo, d.rows]);
  const current = cat ? lib.find((c) => c.name === cat) : null;
  const rewound = useAsync(async () => {
    if (!date || picked.length !== 1) return null;
    const scan = byName(picked[0]);
    if (!rewindable(scan)) return { error: "This screen uses fundamentals or scores, which have no stored history, so it cannot be rewound." };
    const ids = [...d.rows].sort(rowRankCmp).slice(0, MAX_REWIND).map((r) => r.id);
    return { ...rewindScan(await loadBars(d, ids), scan, date), ofLargest: ids.length };
  }, [date, picked.join("|")]);
  const toggle = (n) => setPicked(picked.includes(n) ? picked.filter((x) => x !== n) : [...picked, n]);
  const list = (ids) => ids.slice(0, 40).map((id) => d.secById.get(id)).filter(Boolean);
  return (
    <div className="card stack" style={{ gap: 8 }}>
      <div className="row wrap" style={{ gap: 10, alignItems: "center" }}><b>Scan library</b>
        <button className="btn sm" onClick={() => setOpen(!open)}>{open ? "Hide" : "Open the library"}</button>
        <span className="small muted">Ready-made screens by category, with how many stocks match right now. Tick several to combine them; tick one and pick a date to see what matched back then.</span></div>
      {open && <>
        <div className="row wrap" style={{ gap: 6 }}>{lib.map((c) => <button key={c.name} className={`btn sm ${cat === c.name ? "primary" : ""}`} onClick={() => setCat(cat === c.name ? null : c.name)}>{c.name} <span className="small">({c.items.length})</span></button>)}</div>
        {current && <table className="tbl"><thead><tr><th></th><th>Screen</th><th className="num">Matching now</th><th>Rewind</th></tr></thead><tbody>
          {current.items.map((it) => <tr key={it.name}><td><input type="checkbox" checked={picked.includes(it.name)} onChange={() => toggle(it.name)} /></td><td>{it.name}</td><td className="num">{it.count}</td><td className="small muted">{it.rewindable ? "Yes" : "No: needs statements or scores"}</td></tr>)}</tbody></table>}
        {!current && <div className="small muted">Pick a category to see its screens.</div>}
        {picked.length > 0 && <div className="note stack" style={{ gap: 6 }}>
          <div className="row wrap" style={{ gap: 8, alignItems: "center" }}><b>Chosen ({picked.length}):</b> {picked.map((n) => <Badge key={n} kind="n">{n}</Badge>)}
            {picked.length > 1 && <Seg value={how} onChange={setHow} options={[{ value: "all", label: "Stocks in all of them" }, { value: "any", label: "Stocks in any of them" }]} />}
            <button className="btn sm ghost" onClick={() => setPicked([])}>Clear</button></div>
          {comboRows && <div className="small"><b>{comboRows.length}</b> stocks match now: {list(comboRows.map((r) => r.id)).slice(0, 15).map((s) => <span key={s.id} style={{ marginRight: 6 }}><StockLink sec={s} /></span>)}{comboRows.length > 15 ? "…" : ""}</div>}
          {combo && combo.match === "all" && onLoad && <div><button className="btn sm primary" onClick={() => onLoad(combo.conditions)}>Open this combination in the screener</button></div>}
          {picked.length === 1 && <div className="row wrap" style={{ gap: 8, alignItems: "center" }}><label className="lbl-ctl">Rewind to <input type="date" value={date} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setDate(e.target.value)} /></label>
            <span className="small muted">Checks the {MAX_REWIND} largest stocks on stored prices only.</span></div>}
          {date && picked.length === 1 && (rewound.loading ? <div className="small muted">Replaying…</div> : rewound.data?.error ? <div className="small">{rewound.data.error}</div> : rewound.data ? <div className="small"><b>{rewound.data.matched.length}</b> of {rewound.data.checked} stocks matched on {date} ({rewound.data.short} had too little history). {list(rewound.data.matched).slice(0, 15).map((s) => <span key={s.id} style={{ marginRight: 6 }}><StockLink sec={s} /></span>)}</div> : <Empty>Nothing to show.</Empty>)}
        </div>}
      </>}
    </div>
  );
}
