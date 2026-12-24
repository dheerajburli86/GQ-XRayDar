// Key figures tagged against the industry (stock page), and "Why these stocks?" on the screener. Maths: engine/peerTags.js.
import { useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { Badge, StockLink } from "./ui.jsx";
import { openAgent } from "./AgentPanel.jsx";
import { FIELD, testCondition } from "../../engine/fields.js";
import { industryTags, whyMatched, listSummary } from "../../engine/peerTags.js";

const n1 = (v) => (v == null ? "—" : typeof v === "number" ? (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString("en-IN") : +v.toFixed(2)) : v === true ? "yes" : v === false ? "no" : String(v));
export function IndustryTags({ sec }) {
  const d = useData(), flat = d.rowById.get(sec.id)?.flat;
  const tags = useMemo(() => industryTags(flat, (d.rows || []).filter((r) => { const s = d.secById.get(r.id); return s && r.id !== sec.id && s.assetClass === "Stock" && s.country === sec.country && s.sector === sec.sector; })), [d.rows, d.secById, sec, flat]);
  if (!tags.some((t) => t.tag)) return null;
  return <div className="card" style={{ margin: 0 }}><h3 style={{ marginTop: 0 }}>Against Its Industry <span className="small muted">· {sec.sector}, {sec.country}</span></h3>
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,calc(170px * var(--fs, 1))),1fr))", gap: 10 }}>
      {tags.map((t) => <div key={t.key} className="stack" style={{ gap: 2 }}><span className="small muted">{t.label}</span><b>{t.value == null ? "—" : `${n1(t.value)}${t.unit}`}</b>{t.tag ? <><span><Badge kind={t.tone}>{t.tag}</Badge></span><span className="small muted">middle company {n1(t.median)}{t.unit}; ahead of {t.beat}% of {t.n}</span></> : <span className="small muted">Not enough companies to compare</span>}</div>)}
    </div><div className="small muted" style={{ marginTop: 6 }}>Compared with the middle company of the sector. Green means the side usually seen as stronger (a lower P/E and debt, higher returns and growth). &quot;In line&quot; is within a tenth of the middle.</div></div>;
}

export function WhyThese({ rows, conds, match }) {
  const [open, setOpen] = useState(false), d = useData();
  if (!conds.length || !rows.length) return null;
  const sum = open ? listSummary(rows, conds, FIELD) : null;
  const ask = () => openAgent(`Explain in simple words why these stocks came up in my screen and what they have in common. Conditions (${match === "any" ? "any one" : "all"} must hold): ${conds.map((c) => `${FIELD[c.field]?.label || c.field} ${c.op} ${c.value ?? ""}`).join("; ")}. First stocks: ${rows.slice(0, 12).map((r) => (r.sec || d.secById.get(r.id))?.symbol).filter(Boolean).join(", ")}.`);
  return <div className="card stack" style={{ gap: 8 }}>
    <div className="row wrap" style={{ gap: 8 }}><button className="btn sm" onClick={() => setOpen(!open)}>{open ? "Hide the reasons" : "Why these stocks?"}</button>{open && <button className="btn sm ghost" onClick={ask}>Ask the GQ Agent</button>}</div>
    {open && <><div className="small">{sum.n} stocks passed. Most are in {sum.sectors.map((s) => `${s.sector} (${s.pct}%)`).join(", ")}.{sum.mids.length ? ` Middle values: ${sum.mids.map((m) => `${m.label} ${n1(m.mid)}`).join("; ")}.` : ""}</div>
      <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Stock</th><th>Why it is here</th></tr></thead><tbody>{rows.slice(0, 15).map((r) => { const s = r.sec || d.secById.get(r.id); return <tr key={r.id}><td>{s ? <StockLink sec={s} /> : r.id}</td><td style={{ whiteSpace: "normal" }}>{whyMatched(r, conds, FIELD, testCondition).filter((w) => w.ok).map((w) => <span key={w.label + w.op + w.want} className="chip" style={{ marginRight: 4 }}>{w.label}: <b>{n1(w.value)}</b>{w.want != null ? <span className="muted"> (needed {w.op} {n1(w.want)})</span> : null}</span>)}</td></tr>; })}</tbody></table></div>
      {rows.length > 15 && <div className="small muted">The first 15 of {rows.length}.</div>}</>}
  </div>;
}
