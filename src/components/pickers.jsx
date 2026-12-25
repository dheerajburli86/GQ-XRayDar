import { inScope } from "../../engine/scope.js";
import { useMemo, useRef, useState } from "react";
import { useData } from "../data/store.jsx";
import { registerStockFields } from "./DataTable.jsx";
import { figureBasis, isFundamental } from "../lib/figureBasis.js";
import { FIELD, FIELDS, fieldValue } from "../../engine/fields.js";
import { fmtField, signClass } from "../lib/format.js";
import { Select, StockLink } from "./ui.jsx";
import { CAPS } from "../../engine/indexEngine.js";
import { ANALYST_TFS, normaliseTf, tfLabel } from "../../engine/calendar.js";
import { CATEGORIES, CATEGORY_LABEL, searchInstruments, useExtras } from "../lib/instruments.js";
import { usePersistent } from "../lib/storage.js";
import { capless, effectiveScope } from "../lib/scope.js";
import { sizeText, sizeValue } from "../lib/etfAum.js";
import { AddToWatchlist } from "./AddToWatchlist.jsx";
export { capless, effectiveScope };

/** Table column from a field key. */
export function fieldColumn(key, opts = {}) {
  const f = FIELD[key];
  if (!f) return { key, label: key, value: (r) => fieldValue(key, r) };
  const num = ["num", "pct", "money"].includes(f.type);
  // Market cap: the value (for sorting) stays USD so mixed-market tables order correctly; India shows rupees only.
  if (key === "capUsd") return { key, label: opts.label || "Market cap / AUM", num, title: "Market cap for stocks (rupees for India), AUM for ETFs", value: (r) => sizeValue(r.sec), render: (r) => <span>{sizeText(r.sec)}</span>, ...opts };
  return {
    key, label: opts.label || f.label, num, title: f.label, value: (r) => f.get(r),
    basis: isFundamental(key),
    render: (r) => { const v = f.get(r); return <span className={f.type === "pct" ? signClass(v) : ""} title={(v != null && figureBasis(key, r.flat)) || undefined}>{fmtField(f.type, v)}</span>; },
    ...opts,
  };
}
/** Market cap (stocks; rupees for India) / AUM (ETFs) for any table whose rows carry a security somewhere. */
export const sizeColumn = (getSec = (r) => r.sec, opts = {}) => ({ key: "size", label: "Market cap / AUM", num: true, title: "Market cap for stocks (rupees for India), AUM for ETFs", value: (r) => sizeValue(getSec(r)), render: (r) => (getSec(r) ? sizeText(getSec(r)) : "—"), ...opts });
export const symbolColumn = { key: "symbol", label: "Symbol", w: 104, value: (r) => r.sec.symbol, render: (r) => <StockLink sec={r.sec} /> };
export const nameColumn = { key: "name", label: "Name", value: (r) => r.sec.name, render: (r) => <span title={r.sec.name}>{(r.sec.name || "").slice(0, 32)}</span> };
// the size column (market cap, or AUM for an ETF) is always part of the identity columns (owner, 2026-12-04)
// "＋" puts the row on a watchlist without opening the security (owner, 2026-12-04)
export const watchColumn = { key: "wl", stockTable: true, label: "", sortable: false, export: false, value: () => 0, render: (r) => <AddToWatchlist sec={r.sec} row={r} /> };
export const idColumns = (keys = ["country", "sector", "cap"]) => [watchColumn, symbolColumn, nameColumn, ...(keys.includes("capUsd") ? keys : [...keys, "capUsd"]).map((k) => fieldColumn(k))];

let fieldList = null;
const addableFields = () => (fieldList ||= FIELDS.filter((f) => !["symbol", "name"].includes(f.key)).map((f) => ({ key: f.key, label: f.label, group: f.group })));
registerStockFields(() => ({ addable: addableFields(), makeColumn: fieldColumn }));
/** For a table whose rows are not screen rows: idOf(row) = the stock's id. Spread the result on DataTable and every screen field can be added. */
export function useFieldAdder(idOf) {
  const d = useData();
  return { addable: addableFields(), makeColumn: (key) => { const c = fieldColumn(key), at = (r) => d.rowById.get(idOf(r)); return { ...c, value: (r) => { const x = at(r); return x ? c.value(x) : null; }, render: (r) => { const x = at(r); return x ? (c.render ? c.render(x) : c.value(x)) : "—"; } }; } };
}

/** Region / country / sector / cap filter controls bound to a scope object. */
export function ScopeFilter({ scope, onChange, show = ["region", "country", "sector", "cap", "asset"] }) {
  const d = useData();
  const set = (k, v) => onChange({ ...scope, [k]: v || null });
  const inRegion = (x, r) => (r === "India" ? x.country === "India" : x.region === r);
  const countries = scope.region ? d.countries.filter((c) => d.secs.some((s) => s.country === c && inRegion(s, scope.region))) : d.countries;
  const regionOptions = d.regions.includes("India") ? d.regions : [...d.regions, "India"].sort();
  return (
    <div className="row">
      {show.includes("region") && <Select label="Region" value={scope.region} options={regionOptions} onChange={(v) => onChange({ ...scope, region: v, country: null })} allowEmpty />}
      {show.includes("classification") && <Select label="Class" value={scope.classification} options={d.classifications} onChange={(v) => set("classification", v)} allowEmpty />}
      {show.includes("country") && <Select label="Country" value={scope.country} options={countries} onChange={(v) => set("country", v)} allowEmpty />}
      {show.includes("sector") && <Select label="Sector" value={scope.sector} options={d.sectors} onChange={(v) => set("sector", v)} allowEmpty />}
      {show.includes("cap") && <Select label="Cap" value={scope.cap} options={CAPS} onChange={(v) => set("cap", v)} allowEmpty />}
      {show.includes("asset") && <Select label="Type" value={scope.assetClass} options={["Stock", "ETF", "Index", "Commodity", "Crypto", "Currency"]} onChange={(v) => set("assetClass", v)} allowEmpty="All types" />}
    </div>
  );
}
export function applyScope(rows, scope0, market) {
  const scope = effectiveScope(scope0, market);
  return rows.filter((r) => inScope(r.sec, scope));
}

/** Plain-text line of the filters in force, why some do not apply, and a way out when nothing is in scope.
 *  Read by people and by agents driving the page, so a filter left over from an earlier question is visible. */
export function ScopeNote({ scope = {}, market, extra = [], count, onClear }) {
  const parts = [market && market !== "all" ? `Market: ${market}` : null, scope.region && `Region: ${scope.region}`, scope.classification && `Class: ${scope.classification}`,
    scope.country && `Country: ${scope.country}`, scope.sector && `Sector: ${scope.sector}`, scope.industryGroup && `Industry group: ${scope.industryGroup}`,
    scope.cap && `Size: ${scope.cap}`, scope.assetClass && `Type: ${scope.assetClass}`, ...extra].filter(Boolean);
  const dropped = scope.cap && capless(scope, market);
  const leavesIndia = false; // India has market caps since 2026-11-28 (CMIE Prowess shares x close)
  const removable = Object.keys(scope).some((k) => k !== "assetClass" && scope[k]) || extra.length > 0;
  return (
    <div className="small" style={{ marginTop: 4 }}>
      <span className="muted">Filters in force: {parts.length ? parts.join(" · ") : "none"}.</span>
      {dropped && <span className="neg"> Size filter not applied: this market has no market cap in XRayDar.</span>}
      {leavesIndia && <span className="muted"> A size filter leaves out India stocks (no market cap).</span>}
      {count === 0 && <b className="neg"> Nothing in scope: a filter removes every row.</b>}
      {onClear && removable && <> <button className="btn sm" onClick={onClear} title="Remove sector, size, region, country and watchlist filters">Clear filters</button></>}
    </div>
  );
}

/** Search box over securities, indices and the chart-only extras, with a country / category filter.
 *  value: {kind:'sec'|'index'|'x', id|key, label} */
export function InstrumentPicker({ value, onChange, placeholder = "Search stock or index…", allowIndex = true, secOnly = false, width = 260, category = true, market = null }) {
  const d = useData();
  const extras = useExtras(d.api);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const closing = useRef(0); // the list closes a moment after the box is left; coming straight back must keep it (and what is typed)
  const [cat, setCat] = usePersistent("ticker.category", "All");
  const results = useMemo(() => (q.trim() ? searchInstruments(d, extras, q, cat, { allowIndex: allowIndex && !secOnly, allowExtra: !secOnly, limit: q.trim().length <= 2 ? 60 : 25 }).filter((r) => !market || !r.country || r.country === market) : []), [q, d, extras, cat, allowIndex, secOnly, market]);
  return (
    <div className="row" style={{ gap: 4, flexWrap: "nowrap" }}>
      {category && <select className="input sm" value={cat} title="Country / category first, then the name" onChange={(e) => setCat(e.target.value)} style={{ width: 92 }}>
        {CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c] || c}</option>)}
      </select>}
      <div className="cmd" style={{ maxWidth: width, minWidth: width }}>
        <span className="ico">⌕</span>
        <input value={open ? q : value?.label || ""} placeholder={placeholder} onFocus={() => { clearTimeout(closing.current); setOpen(true); setQ(""); }} onClick={() => { if (!open) { setQ(""); setOpen(true); } }} onBlur={() => { closing.current = setTimeout(() => setOpen(false), 150); }} onChange={(e) => { setOpen(true); setQ(e.target.value); }} style={{ paddingRight: 10 }}
          onKeyDown={(e) => { if (e.key === "Enter" && results[0]) { onChange(results[0]); setOpen(false); e.currentTarget.blur(); } }} />
        {open && results.length > 0 && (
          <div className="dropdown">
            {results.map((r) => <div key={r.kind + (r.id || r.key)} className="it" onMouseDown={() => { onChange(r); setOpen(false); }}><span>{r.label}</span><span className="muted small">{r.sub}</span></div>)}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Timeframe picker: the standard list (D, W, 1-11 months, 1 and 2 years) plus any
 * timeframe the user types ("18M", "3Y", "13W"). Invalid input is refused, never guessed.
 */
export function TfPicker({ value, onChange, title = "Candle period", dark = false }) {
  const [custom, setCustom] = useState(false);
  const [text, setText] = useState("");
  const bad = text.trim() !== "" && !normaliseTf(text);
  const opts = ANALYST_TFS.includes(value) ? ANALYST_TFS : [...ANALYST_TFS, value];
  const style = dark ? { background: "#111", color: "#eee", border: "1px solid #444" } : undefined;
  if (custom) {
    return (
      <input autoFocus className="input sm" style={{ width: 92, ...style, ...(bad ? { borderColor: "#dc2626" } : {}) }} value={text} placeholder="e.g. 18M, 3Y, 13W"
        title="Months (M), weeks (W) or years (Y). Enter to apply, Esc to cancel"
        onChange={(e) => setText(e.target.value)} onBlur={() => setCustom(false)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setCustom(false);
          if (e.key === "Enter") { const tf = normaliseTf(text); if (tf) { onChange(tf); setCustom(false); setText(""); } }
        }} />
    );
  }
  return (
    <select className="input sm" style={style} title={title} value={value} onChange={(e) => (e.target.value === "__custom" ? setCustom(true) : onChange(e.target.value))}>
      {opts.map((t) => <option key={t} value={t}>{tfLabel(t)}</option>)}
      <option value="__custom">Custom…</option>
    </select>
  );
}
