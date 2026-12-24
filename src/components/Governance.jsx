// Governance checklist on the Checks tab: five stated yes / no checks on what the company filed (engine/governance.js). Indian companies.
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { governance, cashConversion } from "../../engine/governance.js";
import { peopleChange } from "../../engine/peopleChanges.js";
import { Empty } from "./ui.jsx";
const ICON = { ok: ["✓", "#16a34a"], flag: ["✕", "#dc2626"], na: ["–", "var(--muted)"] };
export function Governance({ sec, fs, filings }) {
  const d = useData(), { data: own } = useAsync(() => d.api.promoterTrend?.(sec.id).catch(() => null), [sec.id]);
  const a = fs?.annual?.m, changes = filings ? filings.map((f) => peopleChange(f.topic, f.text)).filter(Boolean) : null;
  const g = governance({ promoter: own?.holding?.map((h) => ({ d: h.d, promoter: h.promoter })), pledge: own?.pledge, changes, cfoToProfit: a ? cashConversion(a.cfo, a.netProfit) : null });
  return <div className="card"><h4 style={{ margin: "0 0 4px" }}>Governance Checklist</h4>
    {g.score == null ? <Empty>Not enough filings held to score this company.</Empty> : <div><span style={{ fontSize: "calc(28px * var(--fs, 1))", fontWeight: 700 }}>{g.score}</span><span className="small muted"> / 100 · {g.passed} of {g.of} checks passed</span></div>}
    <table className="tbl"><tbody>{g.checks.map((c) => <tr key={c.key}><td style={{ width: 28, color: ICON[c.state][1], fontWeight: 700 }}>{ICON[c.state][0]}</td><td>{c.label}</td><td className="small muted">{c.why}</td></tr>)}</tbody></table>
    <div className="small muted">The score is only the share of these checks passed. It says nothing about the people, and a failed check can have an ordinary reason.</div></div>;
}
