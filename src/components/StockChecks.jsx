// "Checks" tab on the stock page (owner's list, 20 Dec 2026): red-flag checklist (Tijori style), three verdict cards
// (quality / valuation / momentum, Trendlyne's DVM idea) and the NSE / BSE delivery view (StockEdge / Trendlyne).
// Maths: engine/redFlags.js, verdict.js, delivery.js. Every card says what it rests on; none of it is advice.
import { useMemo } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { loadStatements, loadHolding, loadDividends } from "../lib/fundLoad.js";
import { loadInstrument } from "../lib/series.js";
import { peInputs } from "./FundCharts.jsx";
import { Empty, Badge } from "./ui.jsx";
import { SixPillars } from "./ScoreReads.jsx";
import { LineChart } from "./FundSvg.jsx";
import * as F from "../../engine/fundCharts.js";
import { splitScores, scoreFromFlat } from "../../engine/scoring.js";
import { InsiderTrades } from "./InsiderTrades.jsx";
import { ScoreHistory } from "./ScoreHistory.jsx";
import { Governance } from "./Governance.jsx";
import { HealthScores, OwnershipTrend } from "./HealthScores.jsx";
import { redFlags, redFlagSummary, healthSummary, flagScorecard } from "../../engine/redFlags.js";
import { verdictCards } from "../../engine/verdict.js";
import { deliverySummary } from "../../engine/delivery.js";
import { dividendsFromProwess, returnComparison } from "../../engine/totalReturn.js";

const ICON = { ok: ["✓", "#16a34a", "Fine"], flag: ["✕", "#dc2626", "Look at this"], na: ["–", "var(--muted)", "Not available"] };
const big = (v) => (v == null ? "—" : Math.round(v).toLocaleString("en-IN"));

function Cards({ cards }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(230px,1fr))", gap: 10 }}>
      {cards.map((c) => (
        <div key={c.key} className="card" style={{ margin: 0 }}>
          <div className="small muted">{c.title}</div>
          <div style={{ fontSize: "calc(30px * var(--fs, 1))", fontWeight: 700 }}>{c.score == null ? "—" : c.score}<span className="small muted"> / 100</span></div>
          <div className="small"><b>{c.label}</b></div>
          <div className="small muted" style={{ marginTop: 4 }}>{c.sentence}</div>
        </div>
      ))}
    </div>
  );
}

export function StockChecks({ sec }) {
  const d = useData();
  const india = sec.country === "India";
  const { data, loading } = useAsync(async () => {
    const [fs, holding, bars, extras, divs, filings] = await Promise.all([
      loadStatements(d, sec).catch(() => null), loadHolding(sec).catch(() => null),
      loadInstrument(d.api, { kind: "sec", id: sec.id }, d).catch(() => null), india ? d.api.stockExtras(sec).catch(() => null) : null, loadDividends(sec).catch(() => null),
      india && d.api.filings ? d.api.filings({ since: new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10), ids: [sec.id] }).then((x) => (x.length ? x : null)).catch(() => null) : null,
    ]);
    return { fs, holding, bars, extras, divs, filings };
  }, [sec.id]);
  const row = d.rowById?.get(sec.id);
  const out = useMemo(() => {
    if (!data) return null;
    const { fs, holding, bars, extras, divs } = data;
    const pe = fs && bars && !(fs.currency && bars.currency && fs.currency !== bars.currency) ? F.peSeries(bars.time, bars.close, peInputs(fs, sec)) : null;
    const split = row?.flat ? splitScores(scoreFromFlat(row.flat)) : null;
    return {
      flags: fs ? redFlags({ fs, holding, filings: data.filings }) : null,
      cards: verdictCards({ fs, pe, split, rets: { ret3M: row?.flat?.ret3M, ret1M: row?.flat?.ret1M } }),
      delivery: extras?.delivery?.length ? deliverySummary(extras.delivery) : null,
      totalReturn: bars?.time?.length && (india || divs?.length) ? returnComparison(bars.time, bars.close, india ? dividendsFromProwess(divs) : divs) : null,
    };
  }, [data, row, sec, india]);
  if (loading) return <Empty>Loading statements and prices…</Empty>;
  if (!out) return <Empty>Nothing to check yet.</Empty>;
  const sum = out.flags ? redFlagSummary(out.flags) : null;
  const hs = out.flags ? healthSummary(out.flags) : null;
  const dv = out.delivery;
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div><h4 style={{ margin: "4px 0" }}>Three quick reads</h4>
        <Cards cards={out.cards} />
        <div className="small muted" style={{ marginTop: 4 }}>Each is 0 to 100 (higher is better for someone holding it). They are readings of numbers the app already holds, not advice. Valuation means P/E against the stock's OWN past, not against other companies.</div></div>
      {hs && (hs.good.length > 0 || hs.look.length > 0) && <div className="card"><h4 style={{ margin: "0 0 4px" }}>In Short</h4>
        <div className="grid g2" style={{ gap: 14 }}>
          <div><b className="pos">Looks healthy</b>{hs.good.length ? <ul className="small" style={{ margin: "6px 0", paddingLeft: 18 }}>{hs.good.map((x) => <li key={x.key}>{x.label}. <span className="muted">{x.detail}.</span></li>)}</ul> : <div className="small muted">Nothing in the checklist.</div>}</div>
          <div><b className="neg">Worth a look</b>{hs.look.length ? <ul className="small" style={{ margin: "6px 0", paddingLeft: 18 }}>{hs.look.map((x) => <li key={x.key}>{x.detail}.</li>)}</ul> : <div className="small muted">Nothing in the checklist.</div>}</div>
        </div></div>}
      <div className="card"><h4 style={{ margin: "0 0 4px" }}>Red-flag checklist</h4>
        {!out.flags ? <Empty>No statements held for this company.</Empty> : <>
          <div className="small" style={{ marginBottom: 6 }}>{sum.line}</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,170px),1fr))", gap: 10, marginBottom: 10 }}>{flagScorecard(out.flags).map((g) => <div key={g.group} className="card tight" style={{ margin: 0 }}><div className="small muted">{g.group}</div><b className={g.flags.length ? "neg" : g.of ? "pos" : "muted"} style={{ fontSize: "calc(20px * var(--fs, 1))" }}>{g.of ? `${g.ok} of ${g.of} fine` : "Not known"}</b></div>)}</div>
          <table className="tbl"><tbody>{out.flags.map((f) => { const [ic, col, word] = ICON[f.status]; return (
            <tr key={f.key}><td style={{ width: 28, color: col, fontWeight: 700 }} title={word}>{ic}</td><td><b>{f.label}</b><div className="small muted">{f.rule}</div></td><td className="small">{f.detail}</td></tr>); })}</tbody></table>
          <div className="small muted" style={{ marginTop: 4 }}>A cross means "worth a closer look", never "avoid". A dash means the numbers needed are not in the data held. {india ? "India figures are the standalone CMIE Prowess statements." : ""}</div></>}
      </div>
      <SixPillars sec={sec} fs={data?.fs ?? null} />
      <ScoreHistory sec={sec} />
      {india && <Governance sec={sec} fs={data?.fs ?? null} filings={data?.filings ?? null} />}
      <HealthScores sec={sec} />
      {india && <div className="card"><InsiderTrades id={sec.id} /></div>}
      {india && <OwnershipTrend sec={sec} holding={data?.holding} />}
      {out.totalReturn && <div className="card"><h4 style={{ margin: "0 0 4px" }}>Price Return Vs Total Return (Dividends Reinvested)</h4>
        {!out.totalReturn.rows.length ? <Empty>Not enough price history for a 1-year window.</Empty> : <table className="tbl"><thead><tr><th>Period</th><th className="num">Price only</th><th className="num">With dividends</th><th className="num">Difference</th></tr></thead>
          <tbody>{out.totalReturn.rows.map((r) => <tr key={r.label}><td>{r.label}{r.years > 1 ? " (per year)" : ""}</td><td className="num">{(r.priceAnn * 100).toFixed(2)}%</td><td className="num">{(r.totalAnn * 100).toFixed(2)}%</td><td className="num">{((r.totalAnn - r.priceAnn) * 100).toFixed(2)}%</td></tr>)}</tbody></table>}
        <div className="small muted">{out.totalReturn.applied ? `${out.totalReturn.applied} dividends in the period, each reinvested at the close of its ex-date, before tax.` : "No dividends on file for this stock, so the two are equal."} {india ? "Dividend dates come from the CMIE Prowess export (to September 2026)." : "Dividends come from FMP, in today's share terms. Only Indian and US stocks have a dividend list here."}</div>
      </div>}
      {india && <div className="card"><h4 style={{ margin: "0 0 4px" }}>Delivery: shares kept, not squared off</h4>
        {!dv ? <Empty>No delivery data held for this stock yet.</Empty> : <>
          <div className="row wrap" style={{ gap: 14 }}>
            <div><div className="small muted">Latest ({dv.last.date})</div><b>{dv.last.totalPct == null ? "—" : `${dv.last.totalPct.toFixed(1)}%`}</b> delivered</div>
            <div><div className="small muted">Average of earlier {dv.sessions - 1} days</div><b>{dv.avgPct == null ? "—" : `${dv.avgPct.toFixed(1)}%`}</b></div>
            <Badge kind={dv.tone === "high" ? "g" : dv.tone === "low" ? "r" : "n"}>{dv.tone === "high" ? "Above its usual" : dv.tone === "low" ? "Below its usual" : "Usual"}</Badge></div>
          <div className="small" style={{ margin: "6px 0" }}>{dv.note}</div>
          <table className="tbl"><thead><tr><th>Exchange</th><th className="num">Traded</th><th className="num">Delivered</th><th className="num">Delivery %</th></tr></thead><tbody>
            <tr><td>NSE</td><td className="num">{big(dv.last.nseTraded)}</td><td className="num">{big(dv.last.nseDelivered)}</td><td className="num">{dv.last.nsePct == null ? "—" : `${dv.last.nsePct.toFixed(1)}%`}</td></tr>
            <tr><td>BSE</td><td className="num">{big(dv.last.bseTraded)}</td><td className="num">{big(dv.last.bseDelivered)}</td><td className="num">{dv.last.bsePct == null ? "—" : `${dv.last.bsePct.toFixed(1)}%`}</td></tr>
            <tr><td><b>Both</b></td><td className="num">{big(dv.last.traded)}</td><td className="num">{big(dv.last.delivered)}</td><td className="num">{dv.last.totalPct == null ? "—" : `${dv.last.totalPct.toFixed(1)}%`}</td></tr></tbody></table>
          {dv.series.length > 2 && <LineChart labels={dv.series.map((s) => s.date.slice(5))} series={[{ name: "Delivery % (both exchanges)", values: dv.series.map((s) => s.totalPct), color: "#2563eb" }]} unit="%" title={`Delivery % over the last ${dv.series.length} sessions`} />}
          <div className="small muted">From the exchanges' own end-of-day files. A reading of how the day's shares were used, not a signal.</div></>}
      </div>}
    </div>
  );
}
