// Sum of the parts, IRR and a linked three-statement model (engine/model.js). Every figure used is one you type or can see and change.
import { useState } from "react";
import { sumOfParts, irr, threeStatement } from "../../engine/model.js";
const n0 = (v) => (v == null || !Number.isFinite(v) ? "—" : Math.round(v).toLocaleString("en-IN"));
const num = (s) => (s === "" || s == null ? NaN : +String(s).replace(/,/g, ""));
const In = ({ label, value, onChange, w = 100 }) => <label className="small muted" style={{ display: "grid", gap: 2 }}>{label}<input className="input sm" style={{ width: w }} value={value} onChange={(e) => onChange(e.target.value)} /></label>;
const last = (a) => { for (let i = (a?.length || 0) - 1; i >= 0; i--) if (a[i] != null) return a[i]; return null; };
export function Calculators({ fs }) {
  const m = fs?.annual?.m || {}, sales = last(m.revenue), at = (v, f = 0) => (v == null ? f : Math.round(v));
  const [parts, setParts] = useState([{ name: "Main business", metric: "", multiple: "" }, { name: "Second business", metric: "", multiple: "" }]);
  const [debt, setDebt] = useState(""), [shares, setShares] = useState("");
  const [flows, setFlows] = useState("-100, 10, 10, 10, 130");
  const [base, setBase] = useState({ sales: at(sales, 1000), cash: at(last(m.cash)), debt: at(last(m.debt)), assets: at(last(m.assets) != null ? last(m.assets) * 0.4 : null, 500), wc: at(sales != null ? sales * 0.15 : null, 150), equity: at(last(m.equity), 500) });
  const [a, setA] = useState({ growth: 10, margin: 18, dep: 10, rate: 9, tax: 25, capex: 7, wcPct: 15, payout: 25, repay: 0 });
  const s = sumOfParts(parts.map((p) => ({ name: p.name, metric: num(p.metric), multiple: num(p.multiple) })), { netDebt: num(debt) || 0, shares: num(shares) });
  const r = irr(flows.split(/[,\s]+/).filter(Boolean).map(Number).filter(Number.isFinite));
  const model = threeStatement(Object.fromEntries(Object.entries(base).map(([k, v]) => [k, num(v) || 0])), Object.fromEntries(Object.entries(a).map(([k, v]) => [k, k === "repay" ? num(v) || 0 : (num(v) || 0) / 100])));
  const set = (i, k, v) => setParts(parts.map((p, j) => (j === i ? { ...p, [k]: v } : p)));
  const LINES = [["Profit and loss", null], ["Sales", "sales"], ["EBITDA", "ebitda"], ["Depreciation", "dep"], ["Interest", "interest"], ["Tax", "tax"], ["Net profit", "profit"], ["Cash flow", null], ["From operations", "cfo"], ["Investing", "cfi"], ["Financing", "cff"], ["Balance sheet", null], ["Cash", "cash"], ["Fixed assets", "assets"], ["Working capital", "wc"], ["Borrowings", "debt"], ["Shareholders' funds", "equity"]];
  return <div className="stack" style={{ gap: 12 }}>
    <div className="card"><h4 style={{ margin: "0 0 6px" }}>Sum Of The Parts</h4>
      {parts.map((p, i) => <div key={i} className="row wrap" style={{ gap: 8, marginBottom: 4 }}><In label="Business" w={180} value={p.name} onChange={(v) => set(i, "name", v)} /><In label="Its profit or sales (₹ Cr)" value={p.metric} onChange={(v) => set(i, "metric", v)} /><In label="Times (x)" w={70} value={p.multiple} onChange={(v) => set(i, "multiple", v)} /></div>)}
      <div className="row wrap" style={{ gap: 8, alignItems: "end" }}><button className="btn sm" onClick={() => setParts([...parts, { name: `Business ${parts.length + 1}`, metric: "", multiple: "" }])}>Add a business</button><In label="Borrowings less cash (₹ Cr)" value={debt} onChange={setDebt} /><In label="Shares (crore)" value={shares} onChange={setShares} /></div>
      <div style={{ marginTop: 6 }}>Whole business <b>₹{n0(s.ev)} Cr</b> · to shareholders <b>₹{n0(s.equity)} Cr</b>{s.perShare != null && <> · a share <b>₹{n0(s.perShare)}</b></>}</div></div>
    <div className="card"><h4 style={{ margin: "0 0 6px" }}>IRR (Yearly Return Of A Set Of Cash Flows)</h4>
      <In label="Cash flows, one a year, money paid out with a minus" w={320} value={flows} onChange={setFlows} />
      <div style={{ marginTop: 6 }}>IRR <b>{r == null ? "needs at least one amount paid and one received" : `${(r * 100).toFixed(2)}% a year`}</b></div></div>
    <div className="card"><h4 style={{ margin: "0 0 6px" }}>Three-Statement Model (5 Years)</h4>
      <div className="row wrap" style={{ gap: 8 }}>{[["sales", "Sales now"], ["cash", "Cash"], ["debt", "Borrowings"], ["assets", "Fixed assets"], ["wc", "Working capital"], ["equity", "Shareholders' funds"]].map(([k, l]) => <In key={k} label={`${l} (₹ Cr)`} value={base[k]} onChange={(v) => setBase({ ...base, [k]: v })} />)}</div>
      <div className="row wrap" style={{ gap: 8, marginTop: 6 }}>{[["growth", "Sales growth %"], ["margin", "EBITDA margin %"], ["dep", "Depreciation %"], ["rate", "Interest rate %"], ["tax", "Tax %"], ["capex", "Capex % of sales"], ["wcPct", "Working capital % of sales"], ["payout", "Dividend % of profit"], ["repay", "Loan repaid a year (₹ Cr)"]].map(([k, l]) => <In key={k} label={l} w={90} value={a[k]} onChange={(v) => setA({ ...a, [k]: v })} />)}</div>
      <div className="tbl-wrap" style={{ marginTop: 8 }}><table className="tbl"><thead><tr><th>₹ Cr</th>{model.map((y) => <th key={y.year} className="num">Year {y.year}</th>)}</tr></thead><tbody>{LINES.map(([l, k]) => <tr key={l}>{k ? <><td>{l}</td>{model.map((y) => <td key={y.year} className="num">{n0(y[k])}</td>)}</> : <td colSpan={model.length + 1}><b>{l}</b></td>}</tr>)}</tbody></table></div>
      <div className="small muted">The starting boxes are filled from the statements where held; fixed assets and working capital are rough starting guesses, so change them. Cash is what is left after everything else, which keeps the balance sheet balanced. These are your assumptions worked through, not a forecast.</div></div>
  </div>;
}
