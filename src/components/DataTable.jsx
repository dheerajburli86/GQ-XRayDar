// Sortable, paginated table with CSV / Excel export of exactly what is shown.
// Every table can be arranged by its user (owner 2026-12-08, "as TradingView"): show / hide and reorder columns in
// "⚙ Columns", drag a header's right edge to change its width, and, where the page passes `addable`, add any screen
// field as a column. The arrangement is saved to the user's account per table (tables.<id>).
import { TABLE_BASIS } from "../lib/figureBasis.js";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { isGlocomRestricted } from "../lib/audience.js";
import { titleCase } from "../lib/titleCase.js";
import { exportCsv, exportXlsx } from "../lib/exporters.js";
import { usePersistent } from "../lib/storage.js";
import { Ic } from "./Ic.jsx";

const EMPTY = { order: [], hidden: [], widths: {}, added: [] };

/**
 * columns: [{ key, label, value: (r) => raw, render?: (r) => node, num?: bool, title?, w?: default width px }]
 * tableId: key the arrangement is saved under (default: exportName)
 * addable: [{ key, label, group }] fields the user may add; makeColumn(key) builds one
 */
// Every table has a heading (Dec 9 2026 meeting). Pass title= to name it; otherwise it is named from exportName, and
// the automatic heading is left out when the table already sits under its own heading in the same card.
const TITLE_FIX = { screen: "Matching Stocks", stocks: "Stocks", boxes: "Boxes", fx: "Exchange Rates", runs: "Calculation Runs", tape: "Trade Tape", gq_indices: "GQ Indices", ewcw: "EW vs CW", brp: "Basket Relative Performance", rs_ranking: "Relative Strength Ranking", rsc_signals: "Relative Strength Signals", group_rs: "Group Relative Strength", ai_audit: "AI Audit Log", data_issues: "Data Issues", imb_eti_characteristics: "IMB / ETI Characteristics", portfolio_xray: "Portfolio X-Ray", mwpl: "Market-Wide Position Limits", parity: "Put-Call Parity", sweeps: "Sweeps", confluence: "Signal Confluence" };
export function tableTitle(name) {
  const k = String(name || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  if (TITLE_FIX[k]) return TITLE_FIX[k];
  if (/^glocom_/.test(k)) return ""; // the page head already names it
  const t = String(name || "").replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
  return t ? titleCase(t.charAt(0).toUpperCase() + t.slice(1)).replace(/\bFo\b/g, "F&O").replace(/\bIv\b/g, "IV").replace(/\bOi\b/g, "OI").replace(/\bApi\b/g, "API").replace(/\bRs\b/g, "RS").replace(/\bPnl\b/g, "P&L") : "";
}
/** Is there already a heading above this table inside its card (or its own parent)? */
function hasHeadingAbove(el) {
  const box = el.closest(".card") || el.parentElement;
  if (!box) return false;
  for (const h of box.querySelectorAll("h1, h2, h3, h4, h5, .tbl-title, .card-title, .section-title")) {
    if (h.closest(".dt-auto-title")) continue;
    if (h.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) return true;
  }
  return false;
}

// components/pickers.jsx registers the screen fields here, so every table of stocks can add any of them (tracker 2.6-04)
let stockFields = null;
export const registerStockFields = (f) => { stockFields = f; };

export function DataTable({ title, columns: columnsIn, rows, pageSize = 50, initialSort = null, exportName = "export", onRowClick, selectedId, rowKey = (r) => r.id, maxHeight = 620, compact, toolbar, tableId, addable: addableIn = null, makeColumn: makeColumnIn = null }) {
  // GLOCOM / LOCOM columns are in-house only: they disappear for outside members (src/lib/audience.js)
  const columns = (columnsIn || []).filter((c) => c && !isGlocomRestricted(c.key));
  const auto = !addableIn && stockFields && columns.some((c) => c.stockTable) ? stockFields() : null;
  const makeColumn = auto ? auto.makeColumn : makeColumnIn, addable = (auto ? auto.addable : addableIn)?.filter((f) => !isGlocomRestricted(f)) || null;
  const id = String(tableId || exportName || "table").replace(/[^A-Za-z0-9_]+/g, "_").slice(0, 60);
  const [cfg0, setCfg] = usePersistent(`tables.${id}`, EMPTY);
  const cfg = { ...EMPTY, ...(cfg0 || {}) };
  const [panel, setPanel] = useState(false);
  const [dragW, setDragW] = useState(null); // { key, w } while a header edge is dragged

  const allCols = useMemo(() => {
    const have = new Set(columns.map((c) => c.key));
    const extra = makeColumn ? (cfg.added || []).filter((k) => !have.has(k)).map((k) => ({ ...makeColumn(k), added: true })).filter((c) => c && c.key && !isGlocomRestricted(c.key)) : [];
    return [...columns, ...extra];
  }, [columns, cfg.added, makeColumn]);
  const ordered = useMemo(() => {
    const byKey = new Map(allCols.map((c) => [c.key, c]));
    const first = (cfg.order || []).filter((k) => byKey.has(k)).map((k) => byKey.get(k));
    const seen = new Set(first.map((c) => c.key));
    return [...first, ...allCols.filter((c) => !seen.has(c.key))];
  }, [allCols, cfg.order]);
  const shownCols = ordered.filter((c) => !(cfg.hidden || []).includes(c.key));
  const widthOf = (c) => (dragW?.key === c.key ? dragW.w : cfg.widths?.[c.key] ?? c.w ?? null);

  const [sort, setSort] = useState(initialSort);
  const [page, setPage] = useState(0);
  const sorted = useMemo(() => {
    if (!sort) return rows;
    const col = allCols.find((c) => c.key === sort.key);
    if (!col) return rows;
    const dir = sort.dir === "asc" ? 1 : -1;
    return [...rows].sort((a, b) => {
      const x = col.value(a), y = col.value(b);
      if (x == null && y == null) return 0;
      if (x == null) return 1; if (y == null) return -1;
      if (typeof x === "number" && typeof y === "number") return (x - y) * dir;
      if (typeof x === "boolean") return ((x ? 1 : 0) - (y ? 1 : 0)) * dir;
      return String(x).localeCompare(String(y)) * dir;
    });
  }, [rows, sort, allCols]);
  const pages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const p = Math.min(page, pages - 1);
  const view = sorted.slice(p * pageSize, (p + 1) * pageSize);
  const toggle = (key) => setSort((s) => (s?.key === key ? { key, dir: s.dir === "desc" ? "asc" : "desc" } : { key, dir: "desc" }));
  // exportValue: what goes in the CSV / Excel when the on-screen sort value is a code (GLOCOM / LOCOM category 1-5 exports as its name);
  // exportAlso: extra columns written right after it (the code beside the name).
  const expCols = shownCols.filter((c) => c.export !== false).flatMap((c) => [{ label: c.label, value: c.exportValue || c.value }, ...(c.exportAlso || [])]);

  // ---- arranging ----
  const save = (patch) => setCfg({ ...cfg, ...patch });
  const move = (key, d) => {
    const keys = ordered.map((c) => c.key), i = keys.indexOf(key), j = i + d;
    if (i < 0 || j < 0 || j >= keys.length) return;
    [keys[i], keys[j]] = [keys[j], keys[i]];
    save({ order: keys });
  };
  const toggleHidden = (key) => save({ hidden: cfg.hidden.includes(key) ? cfg.hidden.filter((k) => k !== key) : [...cfg.hidden, key] });
  const addCol = (key) => { if (!key) return; save({ added: [...(cfg.added || []).filter((k) => k !== key), key], hidden: cfg.hidden.filter((k) => k !== key) }); };
  const removeAdded = (key) => save({ added: (cfg.added || []).filter((k) => k !== key), order: cfg.order.filter((k) => k !== key) });
  const startResize = (e, c) => {
    e.preventDefault(); e.stopPropagation();
    const th = e.currentTarget.parentElement, x0 = e.clientX, w0 = th.getBoundingClientRect().width;
    let w = w0;
    const mv = (ev) => { w = Math.max(36, Math.min(600, Math.round(w0 + ev.clientX - x0))); setDragW({ key: c.key, w }); };
    const up = () => { window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); setDragW(null); setCfg((cur) => ({ ...EMPTY, ...(cur || {}), widths: { ...((cur || {}).widths || {}), [c.key]: w } })); };
    window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up);
  };
  const colStyle = (c) => { const w = widthOf(c); return w ? { width: w, minWidth: w, maxWidth: w } : undefined; };
  // a width the user dragged clips the cell; a column's own default width only sizes it
  const cellStyle = (c) => { const w = widthOf(c), mine = dragW?.key === c.key || cfg.widths?.[c.key] != null; return w ? (mine ? { width: w, minWidth: w, maxWidth: w, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } : { width: w, maxWidth: w }) : undefined; };
  const groups = addable ? [...new Set(addable.map((a) => a.group || "Other"))] : [];
  const customised = (cfg.order?.length || cfg.hidden?.length || Object.keys(cfg.widths || {}).length || cfg.added?.length) > 0;

  const rootRef = useRef(null);
  const [autoTitle, setAutoTitle] = useState(title === undefined);
  useLayoutEffect(() => { if (title === undefined && rootRef.current) setAutoTitle(!hasHeadingAbove(rootRef.current)); }, [title]);
  const heading = title || (title === undefined && autoTitle ? tableTitle(exportName) : null);
  return (
    <div ref={rootRef}>
      {heading && <h3 className={`tbl-title ${title ? "" : "dt-auto-title"}`}>{heading}</h3>}
      <div className="tbl-foot">
        <div className="row">{toolbar}<span>{rows.length.toLocaleString()} rows</span></div>
        <div className="row">
          <button className={`btn sm ${panel ? "primary" : ""}`} title="Show, hide, reorder and add columns; drag a header's right edge to change its width" onClick={() => setPanel(!panel)}><Ic n="gear" /> Columns</button>
          <button className="btn sm" onClick={() => exportCsv(exportName, expCols, sorted)}>CSV</button>
          <button className="btn sm" onClick={() => exportXlsx(exportName, [{ name: exportName, columns: expCols, rows: sorted }])}>Excel</button>
        </div>
      </div>
      {panel && (
        <div className="card tight col-panel" style={{ marginBottom: 6 }}>
          <div className="row between" style={{ marginBottom: 6 }}>
            <b className="small">Columns · tick to show, ▲ ▼ to move{addable ? ", or add a field" : ""}. Saved to your account.</b>
            <span className="row" style={{ gap: 6 }}>
              {customised && <button className="btn sm ghost" onClick={() => setCfg(EMPTY)}>Reset</button>}
              <button className="btn sm ghost" onClick={() => setPanel(false)}>Close</button>
            </span>
          </div>
          {addable && (
            <div className="row small" style={{ gap: 6, marginBottom: 6 }}>
              <span className="muted">Add a column</span>
              <select className="input sm" value="" onChange={(e) => addCol(e.target.value)} style={{ maxWidth: 360 }}>
                <option value="">Choose a field…</option>
                {groups.map((g) => <optgroup key={g} label={g}>{addable.filter((a) => (a.group || "Other") === g && !allCols.some((c) => c.key === a.key)).map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}</optgroup>)}
              </select>
            </div>
          )}
          <div className="col-list">
            {ordered.map((c, i) => (
              <div key={c.key} className="row small col-item">
                <input type="checkbox" checked={!cfg.hidden.includes(c.key)} onChange={() => toggleHidden(c.key)} />
                <span className="grow">{c.label || (c.key === "wl" ? "＋ watchlist" : c.key)}</span>
                <button className="btn sm ghost" disabled={i === 0} onClick={() => move(c.key, -1)} title="Move left">▲</button>
                <button className="btn sm ghost" disabled={i === ordered.length - 1} onClick={() => move(c.key, 1)} title="Move right">▼</button>
                {cfg.widths?.[c.key] && <button className="btn sm ghost" title="Back to the normal width" onClick={() => { const w = { ...cfg.widths }; delete w[c.key]; save({ widths: w }); }}>↔</button>}
                {c.added && <button className="btn sm ghost" title="Remove this column" onClick={() => removeAdded(c.key)}>✕</button>}
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="tbl-wrap" style={{ maxHeight }}>
        <table className="tbl" style={compact ? { fontSize: 12 } : null}>
          <thead><tr>{shownCols.map((c) => (
            <th key={c.key} className={c.num ? "num" : ""} onClick={() => c.sortable !== false && toggle(c.key)} title={c.title || ""} style={{ ...(colStyle(c) || {}), position: "sticky" }}>
              {c.label}{sort?.key === c.key ? (sort.dir === "desc" ? " ▾" : " ▴") : ""}
              <span className="col-resize" title="Drag to change the width" onPointerDown={(e) => startResize(e, c)} onClick={(e) => e.stopPropagation()} />
            </th>))}</tr></thead>
          <tbody>
            {view.map((r) => (
              <tr key={rowKey(r)} className={selectedId != null && rowKey(r) === selectedId ? "sel" : ""} onClick={onRowClick ? () => onRowClick(r) : undefined} style={onRowClick ? { cursor: "pointer" } : null}>
                {shownCols.map((c) => <td key={c.key} className={c.num ? "num mono" : ""} style={cellStyle(c)}>{c.render ? c.render(r) : fmt(c.value(r))}</td>)}
              </tr>
            ))}
            {!view.length && <tr><td colSpan={shownCols.length} className="muted" style={{ textAlign: "center", padding: 20 }}>No rows</td></tr>}
          </tbody>
        </table>
      </div>
      {shownCols.some((c) => c.basis) && <div className="small muted" data-nohelp>{TABLE_BASIS}</div>}
      {pages > 1 && (
        <div className="tbl-foot">
          <span>Page {p + 1} of {pages}</span>
          <div className="row">
            <button className="btn sm" disabled={p === 0} onClick={() => setPage(0)}>«</button>
            <button className="btn sm" disabled={p === 0} onClick={() => setPage(p - 1)}>‹</button>
            <button className="btn sm" disabled={p >= pages - 1} onClick={() => setPage(p + 1)}>›</button>
            <button className="btn sm" disabled={p >= pages - 1} onClick={() => setPage(pages - 1)}>»</button>
          </div>
        </div>
      )}
    </div>
  );
}
const fmt = (v) => (v == null ? "—" : typeof v === "number" ? (Number.isInteger(v) ? v.toLocaleString() : v.toFixed(2)) : typeof v === "boolean" ? (v ? "Yes" : "No") : String(v));
