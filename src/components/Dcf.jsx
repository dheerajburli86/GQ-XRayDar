// Discounted cash flow with the reader's own inputs (engine/dcf.js), under the reverse DCF. The boxes start from the company's own past figures;
// what is typed is kept for this stock on this account.
import { useMemo } from "react";
import { usePersistent } from "../lib/storage.js";
import { HeatGrid, fmtN } from "./FundSvg.jsx";
import { Badge } from "./ui.jsx";
import { dcf, dcfGrid, dcfDefaults, dcfRange, placeInRange } from "../../engine/dcf.js";

const FIELDS = [["fcf", "Free cash flow, first year base", 1], ["g1", "Growth a year, years 1 to 5 (%)", 100], ["g2", "Growth by year 10 (%)", 100], ["terminal", "Growth for ever after (%)", 100], ["discount", "Return you want, a year (%)", 100], ["netDebt", "Borrowings minus cash", 1]];

export function DcfPanel({ fs, sec, value, price }) {
  const start = useMemo(() => dcfDefaults(fs, { india: sec.country === "India" }), [fs, sec.country]);
  const [saved, setSaved] = usePersistent("dcf.inputs", {});
  if (!start) return null;
  const mine = saved?.[sec.id] || {};
  const base = { fcf: start.fcf > 0 ? start.fcf : start.fcfMedian > 0 ? start.fcfMedian : null, g1: start.g1, g2: start.g2, terminal: start.terminal, discount: start.discount, netDebt: start.debt != null ? start.debt - (start.cash || 0) : 0 };
  const shares = value > 0 && price > 0 ? value / price : null; // in the statements' own unit, so value per share comes out in the price's currency
  const inp = { ...base, ...mine, shares };
  const r = dcf(inp), g = r.error ? null : dcfGrid(inp);
  const set = (k, v, m) => setSaved({ ...(saved || {}), [sec.id]: { ...mine, [k]: v === "" ? null : +v / m } });
  const reset = () => { const n = { ...(saved || {}) }; delete n[sec.id]; setSaved(n); };
  const gap = r.perShare != null && price > 0 ? (r.perShare / price - 1) * 100 : null;
  return (
    <div style={{ marginTop: 16 }}>
      <h4 style={{ margin: "4px 0" }}>Your own DCF: what is it worth if your numbers come true?</h4>
      <div className="row wrap" style={{ gap: 10 }}>
        {FIELDS.map(([k, l, m]) => <label key={k} className="lbl-ctl">{l} <input type="number" step={m === 100 ? 0.5 : "any"} value={inp[k] == null ? "" : +(inp[k] * m).toFixed(2)} onChange={(e) => set(k, e.target.value, m)} style={{ width: m === 100 ? 74 : 110 }} /></label>)}
        {Object.keys(mine).length > 0 && <button className="btn sm" onClick={reset}>Back to the starting values</button>}
      </div>
      {r.error ? <div className="note" style={{ marginTop: 6 }}>{r.error}</div> : <>
        <div className="row wrap" style={{ gap: 22, margin: "8px 0" }}>
          {r.perShare != null && <div><div className="small muted">Value per share on these numbers</div><b style={{ fontSize: "calc(20px * var(--fs, 1))" }}>{fmtN(r.perShare, 2)}</b>{gap != null && <span className="small muted"> · the price is {fmtN(price, 2)}, so the value is {Math.abs(gap).toFixed(0)}% {gap >= 0 ? "above" : "below"} it</span>}</div>}
          <div><div className="small muted">Value of the shares ({fs.unit})</div><b>{fmtN(r.equity, 0)}</b>{value > 0 && <span className="small muted"> · market value {fmtN(value, 0)}</span>}</div>
          <div><div className="small muted">Part that comes after year 10</div><b>{(r.terminalShare * 100).toFixed(0)}%</b> {r.terminalShare > 0.75 && <Badge kind="a" title="Most of the value rests on the far future, so small changes move it a lot">Rests on the far future</Badge>}</div>
        </div>
        <Range inp={inp} mine={mine} set={set} price={price} unit={fs.unit} />
        <HeatGrid title={`${r.perShare != null ? "Value per share" : "Value of the shares"} under other choices (rows: growth for ever, columns: return you want)`} rows={g.terminals.map((t, i) => ({ label: `${(t * 100).toFixed(1)}% for ever`, cells: g.values[i].map((v) => ({ v, text: v == null ? "—" : fmtN(v, v > 100 ? 0 : 1) })) }))} cols={g.discounts.map((x) => `${(x * 100).toFixed(1)}%`)} />
        <div className="small muted">Ten years of free cash flow, then steady growth, each brought back to today at the return you want. The starting boxes come from the latest statements{start.revenueCagr != null ? ` (sales grew ${(start.revenueCagr * 100).toFixed(0)}% a year over ${start.years} years, held between 0 and 20%)` : ""}. It is arithmetic on your inputs, not our view of the share.{start.fcf <= 0 && start.fcfMedian > 0 ? " The latest free cash flow was negative, so the middle of the last three years is used to start." : ""}</div></>}
    </div>
  );
}

/** Three cases from the reader's own numbers. The gaps between the cases are boxes too, so nothing here is our opinion. */
function Range({ inp, mine, set, price, unit }) {
  const pick = (k, dflt) => (mine[k] == null ? dflt : mine[k]);
  const ch = { low: { growth: -Math.abs(pick("loG", 0.04)), discount: Math.abs(pick("loD", 0.01)) }, high: { growth: Math.abs(pick("hiG", 0.04)), discount: -Math.abs(pick("hiD", 0.01)) } };
  const res = dcfRange(inp, ch), place = placeInRange(price, res), per = inp.shares > 0;
  const Box = ({ k, v, label }) => <label className="lbl-ctl">{label} <input type="number" min="0" step="0.5" value={+(Math.abs(v) * 100).toFixed(2)} onChange={(e) => set(k, e.target.value, 100)} style={{ width: 64 }} /></label>;
  return (
    <div style={{ margin: "10px 0" }}>
      <h4 style={{ margin: "4px 0" }}>Low, middle and high value from your numbers</h4>
      <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Case</th><th className="num">Growth, years 1 to 5</th><th className="num">Return you want</th><th className="num">{per ? "Value per share" : `Value of the shares (${unit})`}</th>{price > 0 && per && <th className="num">Against the price</th>}</tr></thead><tbody>
        {[["low", "Low"], ["mid", "Middle"], ["high", "High"]].map(([k, l]) => { const c = res.cases[k], v = per ? c.perShare : c.equity; return <tr key={k}><td>{l}</td><td className="num">{(c.inputs.g1 * 100).toFixed(1)}%</td><td className="num">{(c.inputs.discount * 100).toFixed(1)}%</td><td className="num">{c.error ? "" : fmtN(v, per ? 2 : 0)}</td>{price > 0 && per && <td className="num">{c.error ? "" : `${((v / price - 1) * 100).toFixed(0)}%`}</td>}</tr>; })}
      </tbody></table></div>
      <div className="row wrap" style={{ gap: 10, marginTop: 6 }}>{Box({ k: "loG", v: ch.low.growth, label: "Low case: growth lower by (%)" })}{Box({ k: "loD", v: ch.low.discount, label: "and return higher by (%)" })}{Box({ k: "hiG", v: ch.high.growth, label: "High case: growth higher by (%)" })}{Box({ k: "hiD", v: ch.high.discount, label: "and return lower by (%)" })}</div>
      <div className="small muted">{place ? `The price of ${fmtN(price, 2)} is ${place}. ` : ""}This is arithmetic on the numbers in the boxes, which you choose. It is not a forecast, a target or advice.</div>
    </div>
  );
}
