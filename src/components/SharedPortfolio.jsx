// A portfolio somebody shared, read only: what is held, its weight and its gain, at the last stored close. Nothing can be changed here.
import { useMemo } from "react";
import { useData } from "../data/store.jsx";
import { runLedger } from "../../engine/portfolio.js";
import { parseOff } from "../../engine/offRef.js";
import { Empty, StockLink } from "./ui.jsx";
export function SharedPortfolio({ pf }) {
  const d = useData();
  const rows = useMemo(() => { const out = [...runLedger(pf.txs || []).positions.values()].filter((p) => p.qty > 0).map((p) => { const id = String(p.ref).slice(2), sec = d.secById?.get(id), f = d.rowById?.get(id)?.flat, px = f?.close, usd = f?.closeUsd; return { ref: p.ref, sec, qty: p.qty, avg: p.costLocal / p.qty, px, gain: px && p.costLocal > 0 ? (p.qty * px / p.costLocal - 1) * 100 : null, usd: usd ? usd * p.qty : null }; }); const tot = out.reduce((s, r) => s + (r.usd || 0), 0); return out.map((r) => ({ ...r, w: r.usd && tot ? (r.usd / tot) * 100 : null })).sort((a, b) => (b.w || 0) - (a.w || 0)); }, [pf, d.secById, d.rowById]);
  if (!rows.length) return <Empty>No open holdings.</Empty>;
  const n = (v, k = 2) => (v == null ? "—" : v.toLocaleString("en-IN", { maximumFractionDigits: k }));
  return <div className="stack" style={{ gap: 6 }}><div className="small muted">{rows.length} holdings · read only · prices at the last stored close ({d.info?.asOf})</div><div className="tbl-wrap" style={{ maxHeight: 420, overflow: "auto" }}><table className="tbl"><thead><tr><th>Stock</th><th className="num">Weight</th><th className="num">Quantity</th><th className="num">Average Price</th><th className="num">Last Price</th><th className="num">Gain</th></tr></thead><tbody>{rows.map((r) => <tr key={r.ref}><td>{r.sec ? <StockLink sec={r.sec} /> : parseOff(r.ref)?.symbol || r.ref}</td><td className="num">{r.w == null ? "—" : `${r.w.toFixed(1)}%`}</td><td className="num">{n(r.qty, 0)}</td><td className="num">{n(r.avg)}</td><td className="num">{n(r.px)}</td><td className={`num ${r.gain > 0 ? "pos" : r.gain < 0 ? "neg" : ""}`}>{r.gain == null ? "—" : `${r.gain > 0 ? "+" : ""}${r.gain.toFixed(1)}%`}</td></tr>)}</tbody></table></div></div>;
}
