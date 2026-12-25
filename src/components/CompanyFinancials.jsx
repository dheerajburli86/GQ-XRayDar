// Company financials for Indian stocks, the same tables the heatmap dashboard shows (CMIE Prowess, standalone, ₹ crore):
// profit & loss, quarterly results, balance sheet, cash flow, ratios, shareholding, dividends and company details.
// Built on the server by engine/prowessFinancials.js from the heatmap's stock_financials(); nothing is computed here.
import { useData } from "../data/store.jsx";
import { usePersistent } from "../lib/storage.js";
import { inDollars, periodEnd, pickLines, cellNumber } from "../../engine/statementMoney.js";
import { resultCard, QTR } from "../../engine/results.js";
import { LineChart } from "./FundSvg.jsx";
import { useState } from "react";
import { api, SERVER_ON } from "../lib/server.js";
import { useAsync } from "../lib/useAsync.js";
import { ReportFigure } from "./ReportFigure.jsx";
import { Seg, Tabs } from "./ui.jsx";
import { PeerComparison } from "./HoldingPanel.jsx";
import { shareView, changeView, STATEMENT_VIEWS } from "../../engine/statementView.js";

const TABS = [
  ["pnl", "Profit & loss"], ["quarters", "Quarterly results"], ["bs", "Balance sheet"], ["cf", "Cash flow"], ["filed", "As filed (NSE)"], ["mine", "My statement"],
  ["ratios", "Ratios"], ["peers", "Peer comparison"], ["sum", "CMIE summaries"], ["holding", "Shareholding"], ["div", "Dividends"], ["co", "Company details"],
];

function Grid({ t, first, src, docs, trace }) {
  if (!t) return <div className="muted small">Not in the Prowess export for this company.</div>;
  return (
    <div style={{ overflowX: "auto" }}>
      <table className="tbl">
        <thead><tr><th>{first || ""}</th>{t.columns.map((c) => <th key={c} className="num">{docs?.get(periodEnd(c)) ? <a href={docs.get(periodEnd(c))} target="_blank" rel="noreferrer" title="Open the result the company filed for this period">{c}</a> : c}</th>)}</tr></thead>
        <tbody>{t.rows.map((r) => <tr key={r.label}><td>{r.label}</td>{r.values.map((v, i) => <td key={i} className="num" title={v && src ? `${r.label}, ${t.columns[i]}. ${src}` : undefined}>{trace && !/%|margin|payout|days|ratio/i.test(r.label) && Math.abs(cellNumber(v) ?? 0) >= 1 && /mar|dec|jun|sep|fy/i.test(t.columns[i]) ? <button type="button" className="fig-src" aria-label={`${r.label}, ${t.columns[i]}: find it in the annual report`} onClick={() => trace({ label: r.label, col: t.columns[i], value: cellNumber(v) })}>{v}</button> : v ?? ""}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}


const BASE = { pnl: ["Sales", "Revenue"], quarters: ["Sales", "Revenue"], bs: ["Total Assets"], cf: [] };
/** Amounts, share of sales (or of total assets), change on the column before. */
function Viewed({ t, k, view, first, src, docs, trace }) {
  if (view === "amount" || !t) return <Grid t={t} first={first} src={src} docs={docs} trace={trace} />;
  const v = view === "share" ? shareView(t, BASE[k]) : changeView(t);
  if (!v) return <div className="muted small">{view === "share" ? "This statement has no total to compare with." : "Needs at least two periods."}</div>;
  return <><div className="small muted" style={{ margin: "4px 0" }}>{view === "share" ? `Each line as a share of ${v.base}.` : `Each line against the ${k === "quarters" ? "quarter" : "year"} before.`}</div><Grid t={v} first="%" /></>;
}

function Summary({ s }) {
  const peer = s.kind === "peer_cashflow";
  return (
    <div style={{ marginBottom: 16 }}>
      <h4 style={{ margin: "12px 0 4px" }}>{s.title} <span className="muted small">· {s.basis ? `${s.basis} · ` : ""}₹ crore · CMIE Prowess{peer ? " · Y = condition holds, _ = it does not" : ""}</span></h4>
      <div style={{ overflowX: "auto" }}>
        <table className="tbl">
          <thead><tr><th>{peer ? "Company" : "₹ Cr"}</th>{s.columns.map((c) => <th key={c} className="num">{c}</th>)}</tr></thead>
          <tbody>{s.rows.map((r, j) => (
            <tr key={j} style={peer && r.label === s.self ? { background: "rgba(34,197,94,.14)", fontWeight: 600 } : undefined}>
              <td style={{ paddingLeft: 8 + (r.level || 0) * 14, fontWeight: !peer && !r.level ? 600 : undefined }}>{r.label}</td>
              {r.values.map((v, i) => <td key={i} className="num">{v ?? ""}</td>)}
            </tr>))}</tbody>
        </table>
      </div>
    </div>
  );
}

export function CompanyFinancials({ sec }) {
  const [tab, setTab] = useState("pnl"); // opens on profit & loss, never on an empty "choose" state (meeting 2026-12-09)
  const [view, setView] = useState("amount");
  const [detail, setDetail] = useState(false), [fig, setFig] = useState(null);
  const { data: f, loading, error } = useAsync(() => (SERVER_ON && sec.country === "India" ? api("GET", `/api/financials/${encodeURIComponent(sec.id)}`) : null), [sec.id]);
  const d = useData(), [ccy, setCcy] = usePersistent("fin.ccy", "INR"), [mine, setMine] = usePersistent("fin.lines", []);
  const { data: fx } = useAsync(() => (ccy === "USD" && sec.country === "India" ? d.api.fxSeries("INR") : null), [ccy, sec.country]);
  const { data: filed } = useAsync(() => (sec.country === "India" && d.api.results ? d.api.results({ id: sec.id }).catch(() => []) : []), [sec.id]);
  if (sec.country !== "India") return null;
  if (!SERVER_ON) return null;
  const usd = ccy === "USD" && !!fx?.dates?.length, T0 = f?.tables || {}, P = f?.prowess || {};
  const T = usd ? Object.fromEntries(Object.entries(T0).map(([k, t]) => [k, t?.columns && k !== "growth" ? inDollars(t, fx) : t])) : T0, unit = usd ? "$ mn" : "₹ Cr";
  const src = `Source: ${f?.source || "CMIE Prowess"}, ${f?.basis || "standalone"}, ${usd ? "$ million at that period's closing rate" : "₹ crore"}`, docs = new Map((filed || []).filter((r) => r.doc).map((r) => [r.qe, r.doc]));
  const body = {
    pnl: <>
      <Viewed t={T.pnl_annual} k="pnl" view={view} first={unit} src={src} trace={usd ? null : setFig} />
      {T.pnl_annual_detail && <div style={{ marginTop: 8 }}><button className="btn small" onClick={() => setDetail(!detail)}>{detail ? "Hide" : "Show"} CMIE annual detail</button>{detail && <Grid t={T.pnl_annual_detail} first="₹ Cr" />}</div>}
    </>,
    quarters: <Viewed t={T.pnl_quarterly} k="quarters" view={view} first={unit} src={src} docs={docs} />,
    bs: <><Viewed t={T.balance_sheet} k="bs" view={view} first={unit} src={src} trace={usd ? null : setFig} />{T.balance_sheet_quarterly && <><h4 style={{ margin: "12px 0 4px" }}>Half-yearly / quarterly balance sheet</h4><Grid t={T.balance_sheet_quarterly} first="₹ Cr" /></>}</>,
    cf: <><Viewed t={T.cash_flow} k="cf" view={view === "share" ? "amount" : view} first={unit} src={src} trace={usd ? null : setFig} />{T.contingent && <><h4 style={{ margin: "12px 0 4px" }}>Contingent liabilities</h4><Grid t={T.contingent} first="₹ Cr" /></>}</>,
    filed: <AsFiled rows={filed} />,
    mine: <MyStatement tables={T} picks={Array.isArray(mine) ? mine : []} setPicks={setMine} unit={unit} src={src} />,
    ratios: <Grid t={T.growth} />,
    peers: <PeerComparison sec={sec} />,
    sum: P.summaries?.length ? P.summaries.map((x) => <Summary key={x.kind} s={x} />) : <div className="muted small">No CMIE summary statements loaded for this company.</div>,
    holding: <Grid t={P.holding} />,
    div: P.dividends
      ? <div style={{ overflowX: "auto" }}><table className="tbl"><thead><tr>{P.dividends.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead><tbody>{P.dividends.rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j} className={j >= 4 && j <= 5 ? "num" : ""}>{v ?? ""}</td>)}</tr>)}</tbody></table></div>
      : <div className="muted small">No dividends in the Prowess export for this company.</div>,
    co: <>
      {P.description && <p className="small" style={{ maxWidth: 900 }}>{P.description}</p>}
      {P.master ? <table className="tbl"><tbody>{P.master.map((r) => <tr key={r.label}><td className="muted" style={{ width: 240 }}>{r.label}</td><td>{String(r.value)}</td></tr>)}</tbody></table> : <div className="muted small">No company details in the export.</div>}
    </>,
  }[tab];
  return (
    <div className="card">
      <h3 style={{ margin: 0 }}>Financial analysis <span className="muted small">· {f?.source || "CMIE Prowess"}, {f?.basis || "standalone"}, ₹ crore</span></h3>
      <Tabs value={tab} onChange={setTab} tabs={TABS.filter(([v]) => v !== "peers").map(([value, label]) => ({ value, label }))} />
      {["pnl", "quarters", "bs", "cf", "mine"].includes(tab) && <div className="row wrap" style={{ marginTop: 8, gap: 8 }}><Seg value={ccy} onChange={setCcy} options={[{ value: "INR", label: "Rupees" }, { value: "USD", label: "Dollars" }]} />{ccy === "USD" && <span className="small muted">{usd ? "Each period at the rate on its last day." : "Loading exchange rates…"}</span>}</div>}
      {["pnl", "quarters", "bs", "cf"].includes(tab) && <div style={{ marginTop: 8 }}><Seg value={tab === "cf" && view === "share" ? "amount" : view} onChange={setView} options={STATEMENT_VIEWS.filter(([v]) => tab !== "cf" || v !== "share").map(([value, label]) => ({ value, label: value === "share" ? (tab === "bs" ? "% of total assets" : "% of sales") : value === "change" && tab === "quarters" ? "Change on the quarter" : label }))} /></div>}
      {loading && <div className="muted small" style={{ padding: 8 }}>Loading financials…</div>}
      {error && <div className="muted small" style={{ padding: 8 }}>Financials could not be loaded: {String(error.message || error)}</div>}
      {f?.empty && <div className="muted small" style={{ padding: 8 }}>This company is not in the Prowess export.</div>}
      {f && !f.empty && tab && <div style={{ marginTop: 8 }}>{body}</div>}
      {f && !f.empty && <div className="small muted" style={{ marginTop: 6 }}>{src}{T0.pnl_quarterly?.columns?.length ? `. Latest quarter held: ${T0.pnl_quarterly.columns.at(-1)}` : ""}. Hold the mouse over any figure to see its source; a quarter with a link opens the company's own filing. Click a yearly figure to find it in the company's annual report.</div>}
      {fig && <ReportFigure sec={sec} {...fig} onClose={() => setFig(null)} />}
      {f?.notes?.length > 0 && <details style={{ marginTop: 8 }}><summary className="small muted">How these figures are built</summary><ul className="small muted">{f.notes.map((n, i) => <li key={i}>{n}</li>)}</ul></details>}
    </div>
  );
}

/** The figures exactly as the company filed them with NSE, beside CMIE's standardised layout on the other tabs. */
function AsFiled({ rows }) {
  const [cons, setCons] = useState(null), has = new Set((rows || []).map((r) => r.cons)), c = cons ?? has.has(true), list = (rows || []).filter((r) => r.cons === c).sort((a, b) => (a.qe < b.qe ? 1 : -1)).slice(0, 8).map((r) => ({ ...r, card: resultCard(r) }));
  if (!rows?.length) return <div className="muted small">No result filed with NSE is held for this company (they start in January 2025).</div>;
  const n = (v) => (v == null ? "—" : v.toLocaleString("en-IN", { maximumFractionDigits: 2 }));
  return <div className="stack" style={{ gap: 8 }}>{has.size > 1 && <Seg value={c ? "c" : "s"} onChange={(v) => setCons(v === "c")} options={[{ value: "c", label: "Consolidated" }, { value: "s", label: "Standalone" }]} />}
    <div style={{ overflowX: "auto" }}><table className="tbl"><thead><tr><th>₹ Cr, as filed</th>{list.map((r) => <th key={r.qe} className="num">{r.doc ? <a href={r.doc} target="_blank" rel="noreferrer">{QTR(r.qe)}</a> : QTR(r.qe)}</th>)}</tr></thead><tbody>
      {[["Sales / income", (r) => n(r.card.revenue)], ["Other income", (r) => n(r.q?.oi)], ["Interest", (r) => n(r.q?.int)], ["Depreciation", (r) => n(r.q?.dep)], ["Net profit", (r) => n(r.card.pat)], ["EPS (₹)", (r) => n(r.card.eps)], ["Audited", (r) => (r.aud ? "yes" : "no")], ["Filed on", (r) => r.at.slice(0, 10)]].map(([l, g]) => <tr key={l}><td>{l}</td>{list.map((r) => <td key={r.qe} className="num">{g(r)}</td>)}</tr>)}</tbody></table></div>
    <div className="small muted">These are the company&apos;s own numbers. The other tabs use CMIE&apos;s standard layout, so a line can differ slightly.</div></div>;
}
/** Your own statement: any lines from the tabs above in one table, kept for every company. */
function MyStatement({ tables, picks, setPicks, unit, src }) {
  const G = [["pnl_annual", "Profit & loss, yearly"], ["pnl_quarterly", "Quarterly results"], ["balance_sheet", "Balance sheet"], ["cash_flow", "Cash flow"], ["growth", "Ratios"]], t = pickLines(tables, picks), nums = t.rows.map((r) => ({ name: r.label, values: r.values.map(cellNumber) })).filter((r) => r.values.filter((v) => v != null).length > 1);
  return <div className="stack" style={{ gap: 8 }}><div className="row wrap" style={{ gap: 8 }}><select value="" aria-label="Add a line" onChange={(e) => e.target.value && !picks.includes(e.target.value) && setPicks([...picks, e.target.value])}><option value="">Add a line…</option>{G.filter(([k]) => tables[k]?.rows?.length).map(([k, l]) => <optgroup key={k} label={l}>{tables[k].rows.map((r) => <option key={r.label} value={`${k}|${r.label}`}>{r.label}</option>)}</optgroup>)}</select>
    {picks.map((p) => <span key={p} className="chip">{p.split("|")[1]} <button className="btn sm ghost" aria-label={`Remove ${p.split("|")[1]}`} onClick={() => setPicks(picks.filter((x) => x !== p))}>✕</button></span>)}</div>
    {!picks.length ? <div className="muted small">Pick the lines you want to see together. Your choice is kept and used for every company.</div> : <><Grid t={t} first={unit} src={src} />{nums.length > 0 && <LineChart labels={t.columns} series={nums.slice(0, 6).map((r, i) => ({ ...r, color: ["#2563eb", "#ea580c", "#16a34a", "#9333ea", "#0891b2", "#a16207"][i] }))} title="The lines you picked" />}</>}</div>;
}
