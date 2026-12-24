// Watchlists, rebuilt 2026-11-29 (Shankar Sir: "best in class"). Live prices for India (Zerodha Kite) and US
// (Massive) stocks, the price and date each stock was added, notes, targets and stops, sections, any screen
// field as a column, a tiles view, the exposure overlay, CSV import / export and "open in BRP".
import { fileToCsvText } from "../lib/readTable.js";
import { postLong, SERVER_ON } from "../lib/server.js";
import { parseWatchlistImport } from "../lib/watchlistCsv.js";
import { isGlocomRestricted } from "../lib/audience.js";
// A list is still {name, ids, weights} underneath (alerts, backtests and the agent read that); rules: engine/watchlist.js.
import { useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { navigate } from "../lib/router.js";
import { PageHead, Select, Badge, Pct, Tabs, Check, Empty } from "../components/ui.jsx";
import { DataTable } from "../components/DataTable.jsx";
import { InstrumentPicker, fieldColumn, symbolColumn, nameColumn, useFieldAdder } from "../components/pickers.jsx";
import { usePersistent, uid } from "../lib/storage.js";
import { ShareButton } from "../components/Share.jsx";
import { WatchlistAlertPanel } from "../components/WatchlistAlerts.jsx";
import { useLiveQuotes } from "../lib/live.js";
import { MarketBadge } from "../components/Live.jsx";
import { marketOf } from "../../engine/intraday.js";
import { FIELDS, FIELD_GROUPS, fieldValue } from "../../engine/fields.js";
import { normaliseList, addToList, removeFromList, moveInList, setMeta, readRow, listSummary, groupBySection, FLAGS, DEFAULT_COLS } from "../../engine/watchlist.js";
import { secRankCmp } from "../../engine/turnover.js";
import { fmtNum, signClass } from "../lib/format.js";
import { confirmTwice } from "../lib/confirmTwice.js";
import { localToday as today } from "../lib/today.js";
import { Ic } from "../components/Ic.jsx";

const fr = (v) => (v == null || !Number.isFinite(v) ? "—" : `${v > 0 ? "+" : ""}${(v * 100).toFixed(2)}%`);
const F = ({ v }) => <span className={signClass(v)}>{fr(v)}</span>;
const FLAG_ORDER = [null, ...Object.keys(FLAGS)];
const GROUPS = [{ value: "section", label: "Sections" }, { value: "sector", label: "Sector" }, { value: "country", label: "Country" }, { value: "none", label: "One table" }];

/** Inline edit that saves on blur / Enter, so typing does not re-render the whole table. */
function Cell({ value, onSave, width = 70, type = "number", placeholder = "" }) {
  return <input key={String(value ?? "")} type={type} defaultValue={value ?? ""} placeholder={placeholder} style={{ width }} className="input sm"
    onBlur={(e) => { if (String(e.target.value) !== String(value ?? "")) onSave(e.target.value); }} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />;
}

export default function Watchlists() {
  const adder = useFieldAdder((r) => r.id);
  const d = useData();
  const [wls, setWls] = usePersistent("watchlists", {});
  const [prefs, setPrefs] = usePersistent("watchlists.prefs", {});
  const keys = Object.keys(wls || {});
  const [cur0, setCur] = useState(prefs?.last && wls?.[prefs.last] ? prefs.last : keys[0] || null);
  const cur = cur0 && wls?.[cur0] ? cur0 : keys[0] || null;
  const [tab, setTab] = useState("list");
  const [newName, setNewName] = useState("");
  const [importText, setImportText] = useState("");
  const [showAlerts, setShowAlerts] = useState(false);
  const [alertRules] = usePersistent("alerts.rules", []);
  const [showImport, setShowImport] = useState(false);
  const [addSection, setAddSection] = useState("");
  const [msg, setMsg] = useState("");
  const [colGroup, setColGroup] = useState("Returns");
  const group = prefs?.group || "section";

  const wl = cur ? normaliseList(wls[cur]) : null;
  const put = (next) => setWls((all) => ({ ...all, [cur]: next }));
  const pick = (k) => { setCur(k); setPrefs({ ...(prefs || {}), last: k }); };

  // rows: the screen row of each id (or just the security when the engine has not analysed it)
  const rows = useMemo(() => (wl ? wl.ids.map((id, i) => {
    const r = d.rowById.get(id), sec = r?.sec || d.secById.get(id);
    return sec ? { ...(r || { snap: null }), id, sec, order: i } : null;
  }).filter(Boolean) : []), [wl, d.rowById, d.secById]);
  const { quotes, markets } = useLiveQuotes(rows.filter((r) => marketOf(r.sec)).map((r) => r.id));
  const live = (r) => quotes[r.id] || null;
  const priceOf = (r) => live(r)?.price ?? fieldValue("close", r) ?? null; // screen rows carry `flat`, read through the field registry
  const dayOf = (r) => { const q = live(r); if (q?.changePct != null) return q.changePct / 100; const v = fieldValue("ret1D", r); return v == null ? null : v / 100; };
  const readOf = (r) => readRow(wl?.meta[r.id], priceOf(r));
  const summary = useMemo(() => listSummary(rows.map(dayOf)), [rows, quotes]); // eslint-disable-line react-hooks/exhaustive-deps
  const hits = rows.reduce((a, r) => { const x = readOf(r); return { t: a.t + (x.targetHit ? 1 : 0), s: a.s + (x.stopHit ? 1 : 0) }; }, { t: 0, s: 0 });
  const usedMarkets = [...new Set(rows.map((r) => marketOf(r.sec)).filter(Boolean))];

  // ---- list actions
  const create = () => {
    const nm = newName.trim() || `Watchlist ${keys.length + 1}`; // as many lists as anyone wants: a blank name gets a numbered one
    const id = uid();
    setWls({ ...(wls || {}), [id]: normaliseList({ name: nm, ids: [], weights: {} }) });
    pick(id); setNewName("");
  };
  const rename = () => { const nm = prompt("New name for this list", wl.name); if (nm?.trim()) put({ ...wl, name: nm.trim() }); };
  const del = () => { if (!confirmTwice(`Delete "${wl.name}"?`)) return; const n = { ...wls }; delete n[cur]; setWls(n); pick(Object.keys(n)[0] || null); };
  const addIds = (ids) => {
    const { list, added } = addToList(wl, ids, { date: today(), priceOf: (id) => { const q = quotes[id], row = d.rowById.get(id); return q?.price ?? (row ? fieldValue("close", row) : null) ?? null; }, section: addSection || null });
    put(list);
    return added;
  };
  const resolveSym = (s) => {
    const hits = d.secs.filter((x) => (x.symbol || "").toUpperCase() === s);
    return hits.length ? [...hits].sort(secRankCmp)[0].id : null;
  };
  const doImport = () => {
    const { items, missing } = parseWatchlistImport(importText, resolveSym);
    const added = addIds(items.map((x) => x.id));
    // targets / stops / notes from the file
    setWls((all) => {
      let l = normaliseList(all[cur]);
      for (const it of items) { const p = {}; if (it.target != null) p.target = it.target; if (it.stop != null) p.stop = it.stop; if (it.note) p.note = it.note; if (it.addedAt) p.addedAt = it.addedAt; if (it.addedPrice != null) p.addedPrice = it.addedPrice; if (Object.keys(p).length) l = setMeta(l, it.id, p); }
      return { ...all, [cur]: l };
    });
    setMsg(`${added.length} added${items.length - added.length ? `, ${items.length - added.length} already on the list` : ""}${missing.length ? `. Not found: ${missing.slice(0, 20).join(", ")}${missing.length > 20 ? "…" : ""}` : ""}.`);
    setImportText(""); setShowImport(false);
  };
  // a screenshot / PDF / email is read by the server's import reader (AI); its symbols go through the same checks
  const readWithAi = async (file) => {
    if (!SERVER_ON) throw new Error("Reading screenshots, PDFs and emails needs the XRayDar server (sign in).");
    setMsg(`Reading ${file.name}…`);
    const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).replace(/^data:[^,]*,/, "")); r.onerror = () => no(new Error("could not read the file")); r.readAsDataURL(file); });
    const r = await postLong("/api/import/watchlist", { watchlist: cur, files: [{ name: file.name, type: file.type, data }] });
    const ids = (r.add || []).map((x) => x.id);
    if (!ids.length) { setMsg(`Nothing new found in ${file.name}${(r.alreadyOn || []).length ? ` (${r.alreadyOn.length} already on the list)` : ""}${(r.notFound || []).length ? `. Not found: ${r.notFound.slice(0, 20).join(", ")}` : ""}${(r.errors || []).length ? `. ${r.errors.join(" · ")}` : ""}.`); return; }
    if (!confirm(`Add ${ids.length} stock${ids.length === 1 ? "" : "s"} read from ${file.name}: ${(r.add || []).map((x) => x.symbol).slice(0, 30).join(", ")}${ids.length > 30 ? "…" : ""}?`)) { setMsg(""); return; }
    const added = addIds(ids);
    setMsg(`${added.length} added from ${file.name}${(r.notFound || []).length ? `. Not found: ${r.notFound.slice(0, 20).join(", ")}` : ""}.`);
    setShowImport(false);
  };
  const exportCsv = () => {
    const head = ["symbol", "name", "country", "sector", "section", "added", "added_price", "price", "since_added_pct", "target", "stop", "note"];
    const esc = (v) => (v == null ? "" : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    const body = rows.map((r) => { const m = wl.meta[r.id] || {}, x = readOf(r); return [r.sec.symbol, r.sec.name, r.sec.country, r.sec.sector, m.section, m.addedAt, m.addedPrice, priceOf(r), x.sinceAdded != null ? (x.sinceAdded * 100).toFixed(2) : "", m.target, m.stop, m.note].map(esc).join(","); });
    const blob = new Blob([[head.join(","), ...body].join("\n")], { type: "text/csv" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `watchlist_${wl.name.replace(/\W+/g, "_")}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const openBrp = () => {
    const dates = rows.map((r) => wl.meta[r.id]?.addedAt).filter(Boolean).sort();
    navigate("brp", { r: rows.slice(0, 30).map((r) => `s:${r.id}`).join("~"), s: dates[0] || "" });
  };
  const cycleFlag = (id) => { const curF = wl.meta[id]?.flag || null; const next = FLAG_ORDER[(FLAG_ORDER.indexOf(curF) + 1) % FLAG_ORDER.length]; put(setMeta(wl, id, { flag: next || undefined })); };
  const newSection = () => { const nm = prompt("Name of the new section (for example: Breakouts, Core, Watch)"); if (nm?.trim() && !wl.sections.includes(nm.trim())) put({ ...wl, sections: [...(wl.sections.length ? wl.sections : ["List"]), nm.trim()] }); };
  const removeSection = (nm) => { if (!confirmTwice(`Remove the section "${nm}"? Its stocks move to the first section.`)) return; const meta = { ...wl.meta }; for (const id of wl.ids) if (meta[id]?.section === nm) meta[id] = { ...meta[id], section: undefined }; put({ ...wl, sections: wl.sections.filter((s) => s !== nm), meta }); };
  const toggleCol = (k, on) => put({ ...wl, cols: on ? [...wl.cols, k] : wl.cols.filter((c) => c !== k) });

  // ---- columns
  const columns = useMemo(() => {
    if (!wl) return [];
    const sections = wl.sections.length ? wl.sections : null;
    return [
      { key: "flag", label: "", value: (r) => FLAG_ORDER.indexOf(wl.meta[r.id]?.flag || null), export: false, render: (r) => { const f = wl.meta[r.id]?.flag; return <button className="wl-flag" title="Flag (click to change colour)" style={{ background: f ? FLAGS[f] : "transparent" }} onClick={() => cycleFlag(r.id)} />; } },
      { key: "order", label: "#", num: true, value: (r) => r.order, render: (r) => <span className="small muted">{r.order + 1}</span> },
      symbolColumn, nameColumn, fieldColumn("capUsd"),
      { key: "px", label: "Price", num: true, value: priceOf, render: (r) => { const q = live(r); return <span className="mono" title={q ? `Live (${marketOf(r.sec) === "IN" ? "Zerodha Kite" : "Massive"})` : "Last close"}>{fmtNum(priceOf(r))}{q && markets?.[marketOf(r.sec)]?.live ? <span className="live-dot" /> : null}</span>; } },
      { key: "day", label: "Day", num: true, value: dayOf, render: (r) => <F v={dayOf(r)} /> },
      { key: "added", label: "Added", value: (r) => wl.meta[r.id]?.addedAt || "", render: (r) => <span className="small mono" title={wl.meta[r.id]?.addedPrice != null ? `at ${fmtNum(wl.meta[r.id].addedPrice)}` : ""}>{wl.meta[r.id]?.addedAt || "—"}</span> },
      { key: "since", label: "Since added", num: true, value: (r) => readOf(r).sinceAdded, render: (r) => <F v={readOf(r).sinceAdded} /> },
      { key: "target", label: "Target", num: true, value: (r) => wl.meta[r.id]?.target ?? null, render: (r) => <Cell value={wl.meta[r.id]?.target} onSave={(v) => put(setMeta(wl, r.id, { target: v }))} /> },
      { key: "toT", label: "To target", num: true, value: (r) => readOf(r).toTarget, render: (r) => { const x = readOf(r); return x.targetHit ? <Badge kind="g">reached</Badge> : <F v={x.toTarget} />; } },
      { key: "stop", label: "Stop", num: true, value: (r) => wl.meta[r.id]?.stop ?? null, render: (r) => <Cell value={wl.meta[r.id]?.stop} onSave={(v) => put(setMeta(wl, r.id, { stop: v }))} /> },
      { key: "toS", label: "To stop", num: true, value: (r) => readOf(r).toStop, render: (r) => { const x = readOf(r); return x.stopHit ? <Badge kind="r">hit</Badge> : <F v={x.toStop} />; } },
      ...wl.cols.filter((k) => FIELDS.some((f) => f.key === k) && !isGlocomRestricted(k)).map((k) => fieldColumn(k)),
      { key: "note", label: "Note", value: (r) => wl.meta[r.id]?.note || "", render: (r) => <Cell type="text" width={150} placeholder="add a note" value={wl.meta[r.id]?.note} onSave={(v) => put(setMeta(wl, r.id, { note: v.trim() || undefined }))} /> },
      ...(sections ? [{ key: "sec", label: "Section", value: (r) => wl.meta[r.id]?.section || sections[0], export: false, render: (r) => <select className="input sm" value={wl.meta[r.id]?.section && sections.includes(wl.meta[r.id].section) ? wl.meta[r.id].section : sections[0]} onChange={(e) => put(setMeta(wl, r.id, { section: e.target.value }))}>{sections.map((s) => <option key={s}>{s}</option>)}</select> }] : []),
      { key: "act", label: "", value: () => null, export: false, render: (r) => (
        <span className="row" style={{ gap: 0, flexWrap: "nowrap" }}>
          <button className="btn sm ghost" title="Move up" onClick={() => put(moveInList(wl, r.id, -1))}>↑</button>
          <button className="btn sm ghost" title="Move down" onClick={() => put(moveInList(wl, r.id, 1))}>↓</button>
          <button className="btn sm ghost" title="Remove from the list" onClick={() => put(removeFromList(wl, [r.id]))}>✕</button>
        </span>) },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wl, quotes, markets]);

  const grouped = useMemo(() => {
    if (!wl) return [];
    if (group === "none") return [{ name: null, rows }];
    if (group === "section") {
      const byId = new Map(rows.map((r) => [r.id, r]));
      return groupBySection(wl).map((g) => ({ name: wl.sections.length ? g.name : null, rows: g.ids.map((id) => byId.get(id)).filter(Boolean) }));
    }
    const m = new Map();
    for (const r of rows) { const k = (group === "sector" ? r.sec.sector : r.sec.country) || "—"; if (!m.has(k)) m.set(k, []); m.get(k).push(r); }
    return [...m].sort((a, b) => b[1].length - a[1].length).map(([name, rs]) => ({ name, rows: rs }));
  }, [wl, rows, group]);

  return (
    <div className="stack">
      <PageHead title="Watchlists" sub="Live prices for India and US stocks during market hours (Zerodha Kite / Massive), the price each stock was added at, targets, stops, notes and any screen field as a column. Lists also feed alerts, backtests and the GQ Agent.">
        <Select label="List" value={cur} options={keys.map((k) => ({ value: k, label: `${wls[k].name} (${(wls[k].ids || []).length})` }))} onChange={pick} />
        <input placeholder="New list name" value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && create()} style={{ width: 140 }} />
        <button className="btn sm primary" onClick={create} title="Add another watchlist: there is no limit on how many you keep">＋ New watchlist</button>
        {wl && <ShareButton sourceKey="watchlists" item={cur} title={wl.name} />}
        {wl && <button className="btn sm" onClick={rename}>Rename</button>}
        {wl && <button className="btn sm ghost" onClick={del} title="Delete this list"><Ic n="trash" /></button>}
      </PageHead>
      {!wl ? <div className="note">Create a list to start. Lists feed the alerts, the custom backtest, the workspace and BRP.</div> : (
        <>
          <div className="card stack" style={{ gap: 8 }}>
            <div className="row wrap" style={{ gap: 8 }}>
              <InstrumentPicker secOnly placeholder="Add a stock or ETF…" onChange={(r) => { if (r.kind === "sec") { const a = addIds([r.id]); setMsg(a.length ? `${r.label} added.` : `${r.label} is already on the list.`); } }} />
              {wl.sections.length > 0 && <Select label="into" value={addSection || wl.sections[0]} options={wl.sections} onChange={setAddSection} />}
              <button className="btn sm" onClick={() => setShowImport(!showImport)}>Paste / import CSV</button>
              <button className="btn sm" onClick={newSection}>+ Section</button>
              <button className="btn sm" disabled={!rows.length} onClick={openBrp} title="All stocks on one chart from the date the first one was added (BRP)">Open in BRP</button>
              <button className="btn sm" disabled={!rows.length} onClick={exportCsv}>Export CSV</button>
              <button className={`btn sm${showAlerts ? " primary" : ""}`} title="Telegram / phone alerts for every stock on this list: big daily move, target, stop, 52-week high or low" onClick={() => setShowAlerts((x) => !x)}><Ic n="bell" /> Alerts{(Array.isArray(alertRules) ? alertRules : []).some((r) => r.kind === "watchlist" && r.watchlistId === cur && r.enabled !== false) ? " (on)" : ""}</button>
              <Select label="Group by" value={group} options={GROUPS} onChange={(g) => setPrefs({ ...(prefs || {}), group: g })} />
            </div>
            {showAlerts && <WatchlistAlertPanel wlId={cur} wlName={wl.name} compact />}
            {showImport && (
              <div className="stack" style={{ gap: 6 }}>
                <textarea rows={5} value={importText} onChange={(e) => setImportText(e.target.value)} placeholder={"Symbols separated by commas, spaces or new lines (TCS, INFY, AAPL), or a CSV with a header row:\nSymbol,Target,Stop,Note\nTCS,4200,3300,results on the 10th"} />
                <div className="row wrap" style={{ gap: 8 }}>
                  <input type="file" accept=".csv,.xlsx,.txt,.pdf,.png,.jpg,.jpeg,.webp,.eml,text/csv,text/plain,image/*,application/pdf,message/rfc822" onChange={async (e) => { const fl = e.target.files?.[0]; e.target.value = ""; if (!fl) return; try { if (/\.(pdf|png|jpe?g|webp|gif|eml)$/i.test(fl.name) || /^image\//.test(fl.type)) await readWithAi(fl); else setImportText(await fileToCsvText(fl)); } catch (er) { setMsg(er.message); } }} />
                  <span className="small muted">A CSV or Excel (.xlsx) file works too (first sheet), and so do a screenshot, a PDF or a saved email (.eml): those are read by AI. Optional columns: Symbol, Date, Price (when and at what price it was added), Target, Stop, Note.</span>
                </div>
                <div className="row"><button className="btn sm primary" disabled={!importText.trim()} onClick={doImport}>Add to “{wl.name}”</button><span className="small muted">A symbol listed in more than one market is taken from the largest one.</span></div>
              </div>
            )}
            {msg && <div className="small muted">{msg}</div>}
          </div>

          <div className="card row wrap" style={{ gap: 16 }}>
            <span className="small"><b>{rows.length}</b> stocks</span>
            {summary.n > 0 && <>
              <span className="small"><span className="pos">▲ {summary.up}</span> · <span className="neg">▼ {summary.down}</span>{summary.flat ? ` · ${summary.flat} flat` : ""}</span>
              <span className="small">Average day <F v={summary.avg} /> · median <F v={summary.median} /></span>
              <span className="small">Best <F v={summary.best} /> · worst <F v={summary.worst} /></span>
            </>}
            {(hits.t > 0 || hits.s > 0) && <span className="small">{hits.t > 0 && <Badge kind="g">{hits.t} at target</Badge>} {hits.s > 0 && <Badge kind="r">{hits.s} at stop</Badge>}</span>}
            <span className="row" style={{ gap: 6 }}>{usedMarkets.map((m) => <span key={m} className="small">{m === "IN" ? "India" : "US"} <MarketBadge market={m} state={markets?.[m]} /></span>)}</span>
          </div>

          <Tabs value={tab} onChange={setTab} tabs={[{ value: "list", label: "List" }, { value: "tiles", label: "Tiles" }, { value: "expo", label: "Exposure & signals" }, { value: "cols", label: "Columns" }]} />

          {tab === "list" && (rows.length === 0 ? <Empty>This list is empty. Add stocks above.</Empty> : grouped.map((g) => (
            <div key={g.name || "all"} className="stack" style={{ gap: 4 }}>
              {g.name && <div className="row between"><b>{g.name} <span className="muted small">({g.rows.length})</span></b>{group === "section" && wl.sections.length > 1 && g.name !== wl.sections[0] && <button className="btn sm ghost" onClick={() => removeSection(g.name)}>Remove section</button>}</div>}
              {g.rows.length ? <div className="mincols"><DataTable {...adder} exportName={`watchlist_${wl.name}${g.name ? `_${g.name}` : ""}`} rows={g.rows} columns={columns} initialSort={{ key: "order", dir: "asc" }} pageSize={100} /></div> : <div className="small muted">No stocks in this section yet.</div>}
            </div>)))}

          {tab === "tiles" && (rows.length === 0 ? <Empty>This list is empty.</Empty> : (
            <div className="wl-tiles">
              {rows.map((r) => { const v = dayOf(r), a = Math.min(1, Math.abs(v ?? 0) / 0.03); const f = wl.meta[r.id]?.flag; return (
                <a key={r.id} className="wl-tile" href={`#/stock/${r.id}`} title={`${r.sec.name} · ${fr(v)}`} style={{ background: v == null ? "var(--panel2, #8882)" : v >= 0 ? `rgba(22,163,74,${0.15 + 0.7 * a})` : `rgba(220,38,38,${0.15 + 0.7 * a})`, borderColor: f ? FLAGS[f] : "transparent" }}>
                  <b>{r.sec.symbol}</b><span className="mono">{fmtNum(priceOf(r))}</span><span className="mono">{fr(v)}</span>
                </a>); })}
            </div>))}

          {tab === "expo" && <Exposure rows={rows} wl={wl} put={put} />}

          {tab === "cols" && (
            <div className="card stack">
              <div className="row wrap"><Select label="Group" value={colGroup} options={FIELD_GROUPS.filter((g) => !isGlocomRestricted({ group: g }))} onChange={setColGroup} /><button className="btn sm" onClick={() => put({ ...wl, cols: DEFAULT_COLS })}>Reset to default</button><span className="small muted">{wl.cols.length} extra columns shown</span></div>
              <div className="wl-cols">
                {FIELDS.filter((f) => f.group === colGroup).map((f) => <Check key={f.key} checked={wl.cols.includes(f.key)} onChange={(on) => toggleCol(f.key, on)}>{f.label}</Check>)}
              </div>
            </div>)}
        </>)}
    </div>
  );
}

/** Weighted exposures and signal averages (the original "portfolio overlay"; weights optional, blank = equal). */
function Exposure({ rows, wl, put }) {
  const weights = wl.weights || {};
  const totalW = rows.reduce((a, r) => a + (+weights[r.id] || 0), 0);
  const w = (r) => (totalW > 0 ? (+weights[r.id] || 0) / totalW : rows.length ? 1 / rows.length : 0);
  const expo = (key) => { const m = new Map(); for (const r of rows) { const k = key(r) || "—"; m.set(k, (m.get(k) || 0) + w(r)); } return [...m].sort((a, b) => b[1] - a[1]); };
  const wavg = (f) => { let a = 0, s = 0; for (const r of rows) { const v = fieldValue(f, r); if (v != null) { a += v * w(r); s += w(r); } } return s ? a / s : null; };
  const share = (f) => { let a = 0; for (const r of rows) if (fieldValue(f, r) === true) a += w(r); return a * 100; };
  if (!rows.length) return <Empty>This list is empty.</Empty>;
  return (
    <div className="stack">
      <div className="grid g4">
        {[["Country", (r) => r.sec.country], ["Sector", (r) => r.sec.sector], ["Cap segment", (r) => r.sec.capSegment], ["Currency", (r) => r.sec.currencyMajor]].map(([t, f]) => (
          <div key={t} className="card"><h3>{t} exposure</h3>{expo(f).map(([k, v]) => <div key={k} className="row between small"><span>{k}</span><span className="mono">{(v * 100).toFixed(1)}%</span></div>)}</div>))}
      </div>
      <div className="card row wrap" style={{ gap: 18 }}>
        <span className="small">Weighted 3M return <Pct v={wavg("ret3M")} /></span>
        <span className="small">Weighted 3M RSC vs country <Pct v={wavg("rscChg_country_3M")} /></span>
        <span className="small">Avg weekly RSI <b>{wavg("rsiW")?.toFixed(1) ?? "—"}</b></span>
        <span className="small">Bullish weekly MMA <b>{share("mmaBullW").toFixed(0)}%</b></span>
        <span className="small">Above 200-day <b>{share("above200").toFixed(0)}%</b></span>
        <span className="small">Fundamentals improving <b>{share("fundImproving").toFixed(0)}%</b></span>
        <span className="small">Avg AI score <b>{wavg("score")?.toFixed(0) ?? "—"}</b></span>
      </div>
      <DataTable exportName={`watchlist_${wl.name}_exposure`} rows={rows}
        columns={[symbolColumn, nameColumn, fieldColumn("country"), fieldColumn("sector"), fieldColumn("cap"), fieldColumn("capUsd"),
          { key: "w", label: "Weight", num: true, value: (r) => +weights[r.id] || null, render: (r) => <Cell value={weights[r.id]} onSave={(v) => put({ ...wl, weights: { ...weights, [r.id]: v } })} /> },
          { key: "ew", label: "Effective %", num: true, value: (r) => w(r) * 100, render: (r) => (w(r) * 100).toFixed(1) },
          fieldColumn("ret1M"), fieldColumn("ret3M"), fieldColumn("rscChg_country_3M"), fieldColumn("mmaW"), fieldColumn("rsiW"), fieldColumn("stage"), fieldColumn("wwTrend"), fieldColumn("revenueGrowthYoY"), fieldColumn("score")]} />
      <div className="small muted">Weights are optional: leave them blank for an equal-weight view, or enter position sizes. For real holdings with costs and profit and loss, use the Portfolio manager.</div>
    </div>
  );
}
