// Portfolio "Time Machine" tab: the portfolio exactly as it stood on a past date. Maths: engine/portfolioTimeMachine.js
// (every trade and price is cut at the date first). "Reveal" is a separate step that holds those positions and values them later.
import { useMemo, useState } from "react";
import { portfolioAt, holdThenReveal } from "../../engine/portfolioTimeMachine.js";
import { TvChart, PALETTE } from "./TvChart.jsx";
import { Kpi, Empty } from "./ui.jsx";

const money = (v, c) => (v == null || !Number.isFinite(v) ? "—" : `${c ? c + " " : ""}${Math.round(v).toLocaleString("en-IN")}`);
const pct = (v, d = 1) => (v == null || !Number.isFinite(v) ? "—" : `${v > 0 ? "+" : ""}${v.toFixed(d)}%`);
const todayIso = () => new Date().toISOString().slice(0, 10);

export function PortfolioTimeMachine({ txs, series, fxAt, ccyOf, base, labelOf, sectorOf, cashAccount }) {
  const first = txs.length ? txs.map((t) => t.date).sort()[0] : null;
  const [date, setDate] = useState(() => { const t = new Date(); t.setFullYear(t.getFullYear() - 1); const s = t.toISOString().slice(0, 10); return first && s < first ? first : s; });
  const [reveal, setReveal] = useState(false);
  const p = useMemo(() => (series ? portfolioAt(txs, series, date, { ccyOf, fxAt, cashAccount, sectorOf }) : null), [txs, series, date, fxAt, cashAccount]); // eslint-disable-line react-hooks/exhaustive-deps
  const after = useMemo(() => (reveal && p && !p.empty && series ? holdThenReveal(p.rows.map((r) => ({ ref: r.ref, qty: r.qty })), series, date, { fxAt, cashBase: p.totals.cash || 0 }) : null), [reveal, p, series, date, fxAt]);
  const line = useMemo(() => (p && !p.empty ? [{ id: "v", name: "Value that day", type: "line", data: p.history.dates.map((t, i) => ({ time: t, value: p.history.value[i] })), options: { color: PALETTE[0], lineWidth: 2 } }] : null), [p]);
  return (
    <div className="stack">
      <div className="row wrap" style={{ gap: 10, alignItems: "center" }}>
        <label className="lbl-ctl">Date <input type="date" value={date} min={first || undefined} max={todayIso()} onChange={(e) => { setDate(e.target.value); setReveal(false); }} /></label>
        <span className="small muted">{first ? `Your first trade is dated ${first}.` : ""}</span>
      </div>
      {!series && <Empty>Loading prices…</Empty>}
      {p?.empty && <Empty>Nothing had been bought by {date}.{p.firstTrade ? ` The first trade is on ${p.firstTrade}.` : ""}</Empty>}
      {p && !p.empty && <>
        <div className="note small">Built only from the {p.trades} trades and the stored closes dated on or before <b>{date}</b>. Later trades, later splits and later prices are not seen. Values are in {base}.</div>
        <div className="row wrap" style={{ gap: 10 }}>
          <Kpi label="Value that day" value={money(p.totals.value, base)} />
          <Kpi label="Invested (cost)" value={money(p.totals.cost, base)} />
          <Kpi label="Unrealised" value={money(p.totals.unrealised, base)} sub={p.totals.cost > 0 ? pct((100 * p.totals.unrealised) / p.totals.cost) : ""} />
          <Kpi label="Realised so far" value={money(p.totals.realised, base)} />
          <Kpi label="Time-weighted return to that day" value={pct(p.twr == null ? null : p.twr * 100, 2)} />
          <Kpi label="Holdings" value={p.totals.positions} />
        </div>
        {(p.stale.length > 0 || p.noPrice.length > 0) && <div className="note small">{p.noPrice.length ? `No price yet for ${p.noPrice.map(labelOf).join(", ")} on that date. ` : ""}{p.stale.length ? `Older than 10 days at that date: ${p.stale.map((x) => `${labelOf(x.ref)} (${x.priceDate})`).join(", ")}.` : ""}</div>}
        <div className="grid g2">
          <div className="card"><b>Holdings that day</b>
            <div style={{ overflowX: "auto", maxHeight: 360, overflowY: "auto" }}><table className="tbl"><thead><tr><th>Holding</th><th className="num">Qty</th><th className="num">Price</th><th className="num">Value</th><th className="num">Weight</th><th className="num">Gain</th></tr></thead><tbody>
              {p.rows.sort((a, b) => (b.mvBase || 0) - (a.mvBase || 0)).map((r) => <tr key={r.ref}><td>{labelOf(r.ref)}</td><td className="num">{+r.qty.toFixed(4)}</td><td className="num">{r.price == null ? "—" : r.price.toLocaleString("en-IN", { maximumFractionDigits: 2 })}</td><td className="num">{money(r.mvBase, base)}</td><td className="num">{r.weight == null ? "—" : `${(r.weight * 100).toFixed(1)}%`}</td><td className="num">{r.unrealPct == null ? "—" : pct(r.unrealPct * 100)}</td></tr>)}
            </tbody></table></div></div>
          <div className="card"><b>By sector that day</b>
            <table className="tbl"><thead><tr><th>Sector</th><th className="num">Weight</th></tr></thead><tbody>{p.alloc.map((a) => <tr key={a.key}><td>{a.key}</td><td className="num">{(a.weight * 100).toFixed(1)}%</td></tr>)}</tbody></table></div>
        </div>
        {line && <div className="card tight"><div style={{ padding: "2px 6px 6px" }}><b>Value up to that day</b></div><TvChart height={240} series={line} rangeKey={`ptm|${date}`} downloadName="portfolio_time_machine" /></div>}
        <div className="row wrap" style={{ gap: 10, alignItems: "center" }}>
          <button className="btn" onClick={() => setReveal(!reveal)}>{reveal ? "Hide what happened next" : "Reveal what happened next"}</button>
          {after && <span className="small">{Object.entries(after.afterDays).map(([k, v]) => `${k} days later: ${v ? `${pct(v.pct)} (${money(v.value, base)})` : "not yet"}`).join(" · ")}</span>}
        </div>
        {after && <div className="small muted">{after.note}</div>}
      </>}
    </div>
  );
}
