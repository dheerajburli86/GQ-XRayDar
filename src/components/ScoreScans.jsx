// Ready-made scans on the scores, with a live count (tracker 3.1-06), and the "Clone to my screener" button used wherever a scan is shown (3.2-04).
import { useMemo } from "react";
import { useData } from "../data/store.jsx";
import { href } from "../lib/router.js";
import { testCondition } from "../../engine/fields.js";
import { SCORE_SCANS, packScreen } from "../../engine/scanMore.js";
import { Ic } from "./Ic.jsx";

export function CloneScan({ conds, scope, match, name }) {
  if (!conds?.length || conds.some((c) => c.fn || !c.field)) return null;
  return <a className="btn sm" href={href("screener", { c: packScreen({ name, match, scope: scope || {}, conditions: conds }) })} title="Opens this scan in Create Your Own Screener, where you can change and save it"><Ic n="plus" /> Clone To My Screener</a>;
}
export function ScoreScans({ market = null }) {
  const d = useData();
  const list = useMemo(() => { const rows = d.rows.filter((r) => r.sec.assetClass === "Stock" && (!market || r.sec.country === market)); return SCORE_SCANS.map((s) => ({ ...s, n: rows.filter((r) => s.conditions.every((c) => testCondition(r, c))).length })); }, [d.rows, market]);
  return <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,230px),1fr))", gap: 10 }}>
    {list.map((s) => <a key={s.name} className="card click" style={{ margin: 0, textDecoration: "none", color: "inherit" }} href={href("screener", { c: packScreen({ name: s.name, scope: { assetClass: "Stock", ...(market ? { country: market } : {}) }, conditions: s.conditions }) })}><div className="row between" style={{ gap: 8, flexWrap: "nowrap" }}><b>{s.name}</b><b className="mono">{s.n.toLocaleString()}</b></div><div className="small muted">{s.why}</div></a>)}
  </div>;
}
