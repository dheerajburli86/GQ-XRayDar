import { titleCase } from "../lib/titleCase.js";
import { isHidden } from "../lib/features.js";
import { useEffect, useState } from "react";
import { href } from "../lib/router.js";
import { fmtPct, signClass } from "../lib/format.js";
import { Ic } from "./Ic.jsx";
import { PlainIntro } from "./PlainIntro.jsx";

export function Seg({ value, options, onChange, title }) {
  return (
    <div className="seg" title={title}>
      {options.map((o) => {
        const v = typeof o === "object" ? o.value : o, l = typeof o === "object" ? o.label : o;
        return <button key={String(v)} className={value === v ? "on" : ""} title={typeof o === "object" ? o.title : undefined} onClick={() => onChange(v)}>{l}</button>;
      })}
    </div>
  );
}

export function Select({ value, options, onChange, label, style, allowEmpty }) {
  // A value that is not among the options used to make the browser show the FIRST option (alphabetically,
  // Argentina) while the page was really on something else. Show the value as it is instead.
  const vals = options.map((o) => String(typeof o === "object" ? o.value : o));
  const missing = value != null && value !== "" && !vals.includes(String(value));
  return (
    <label className="lbl-ctl">
      {label}
      <select value={value ?? ""} onChange={(e) => onChange(e.target.value || null)} style={style}>
        {allowEmpty && <option value="">{allowEmpty === true ? "All" : allowEmpty}</option>}
        {!allowEmpty && (value == null || value === "") && !vals.includes("") && <option value="" disabled>Choose…</option>}
        {missing && <option value={value}>{String(value).replace(/^[A-Z]:/, "")}</option>}
        {options.map((o) => {
          const v = typeof o === "object" ? o.value : o, l = typeof o === "object" ? o.label : o;
          return <option key={String(v)} value={v}>{l}</option>;
        })}
      </select>
    </label>
  );
}

export const Check = ({ checked, onChange, children, color }) => (
  <label className="chk">
    <input type="checkbox" checked={!!checked} onChange={(e) => onChange(e.target.checked)} />
    {color && <span className="swatch" style={{ background: color }} />}
    {children}
  </label>
);

export const Badge = ({ kind = "", children, title }) => <span className={`badge ${kind}`} title={title}>{children}</span>;

export const Kpi = ({ label, value, sub, cls }) => (
  <div className="kpi"><div className="l">{label}</div><div className={`v ${cls || ""}`}>{value}</div>{sub && <div className="small muted">{sub}</div>}</div>
);

export function Tabs({ tabs, value, onChange }) {
  return <div className="tabs">{tabs.map((t) => { const v = typeof t === "object" ? t.value : t; const l = typeof t === "object" ? t.label : t; const soon = typeof t === "object" && t.soon; return <button key={v} className={`${value === v ? "on" : ""}${soon ? " soon" : ""}`} onClick={() => onChange(v)}>{titleCase(l)}{soon && <span className="soon-tag">Coming soon</span>}</button>; })}</div>;
}

/**
 * The active market, always shown at the top of a market page with one-click switching (Shankar Sir, Dec 2026:
 * "never default silently to India"). options: [{ value, label }].
 */
export function MarketBar({ value, options, onChange, extra }) {
  const cur = options.find((o) => o.value === value);
  return (
    <div className="market-bar" data-html2canvas-ignore>
      <span className="mb-label">Market</span>
      <span className="mb-now">{cur?.label || value || "—"}</span>
      <div className="seg mb-seg">{options.map((o) => <button key={o.value} className={o.value === value ? "on" : ""} onClick={() => onChange(o.value)}>{o.label}</button>)}</div>
      {extra}
    </div>
  );
}

export const Empty = ({ children }) => <div className={typeof children === "string" && children.startsWith("Loading") ? "empty is-loading" : "empty"}>{children}</div>;
export const Loading = ({ what }) => <div className="empty is-loading" role="status">Loading{what ? ` ${what}` : ""}…</div>;
export const ErrorBox = ({ error, children }) => <div className="note warn">{children || <>Could not load: {String(error?.message || error)}</>}</div>;

export function PageHead({ title, sub, children }) {
  return (
    <div className="page-head">
      <div><h1>{titleCase(title)}</h1><PlainIntro sub={sub} /></div>
      <div className="row">{children}</div>
    </div>
  );
}

// A stock's name opens its page as before; the small arrow (or a right-click) offers every other screen for it
// (owner, improvement 20: "if I click any stock there should be an option to load its screen").
const STOCK_SCREENS = [["Stock Page", (id) => `stock/${id}`], ["Chart Lab", (id) => `chart/${id}`], ["RSIMMA", (id) => `screens/RSIMMA/${encodeURIComponent(`s:${id}`)}`], ["RSIACC", (id) => `screens/RSIACC/${encodeURIComponent(`s:${id}`)}`], ["RSCMMA", (id) => `screens/RSCMMA/${encodeURIComponent(`s:${id}`)}`], ["RSCACC", (id) => `screens/RSCACC/${encodeURIComponent(`s:${id}`)}`], ["Multi-Chart", (id) => `tiles?inst=${encodeURIComponent(`s:${id}`)}`]];
export function StockLink({ sec, children }) {
  const [m, setM] = useState(null);
  useEffect(() => {
    if (!m) return undefined;
    const close = () => setM(null), key = (e) => e.key === "Escape" && close();
    window.addEventListener("click", close); window.addEventListener("scroll", close, true); window.addEventListener("keydown", key);
    return () => { window.removeEventListener("click", close); window.removeEventListener("scroll", close, true); window.removeEventListener("keydown", key); };
  }, [m]);
  if (!sec) return <span>—</span>;
  const open = (e) => { e.preventDefault(); e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect?.(); setM(e.type === "contextmenu" ? { x: e.clientX, y: e.clientY } : { x: r.left, y: r.bottom + 2 }); };
  return (
    <span className="stocklink">
      <a href={href(`stock/${sec.id}`)} title={sec.name} onContextMenu={open}>{children || sec.symbol}</a>
      <button type="button" className="sl-arrow" title="Load this stock in another screen" aria-label={`Screens for ${sec.symbol}`} onClick={open}>▾</button>
      {m && (
        <div className="sl-menu" style={{ left: Math.min(m.x, window.innerWidth - 170), top: Math.min(m.y, window.innerHeight - 250) }} onClick={(e) => e.stopPropagation()}>
          <div className="sl-head">{sec.symbol}</div>
          <a href="#" onClick={(e) => { e.preventDefault(); setM(null); window.dispatchEvent(new CustomEvent("gqta-quicklook", { detail: { id: String(sec.id), tab: "tech" } })); }}><Ic n="search" /> Quick look (stay here)</a>
          {STOCK_SCREENS.filter(([, path]) => !isHidden(path("x").split("/").slice(0, 2).join("/"))).map(([label, path]) => <a key={label} href={href(path(sec.id))} onClick={() => setM(null)}>{label}</a>)}
        </div>
      )}
    </span>
  );
}
export const Pct = ({ v, d = 1 }) => <span className={signClass(v)}>{fmtPct(v, d)}</span>;

export const STAGE_BADGE = { 0: "r", 1: "a", 2: "", 3: "b", 4: "b", 5: "g", 6: "g", 7: "g" };
export const QUAD_COLOR = { Leading: "#16a34a", Improving: "#2563eb", Weakening: "#d97706", Lagging: "#dc2626" };
export const TREND_BADGE = { rising: "g", turn_up_from_low: "g", falling: "r", turn_down_from_high: "r", sideways: "", insufficient: "" };

export function ScoreBar({ v }) {
  return <div className="row" style={{ gap: 6, flexWrap: "nowrap" }}><div className="scorebar" style={{ width: 60 }}><div style={{ width: `${v ?? 0}%` }} /></div><span className="mono small">{v ?? "—"}</span></div>;
}
