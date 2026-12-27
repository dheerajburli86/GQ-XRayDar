// Quarterly result cards (India, NSE filings): one card a result on the Results page, and the "Results" tab of the stock page with the quarters
// side by side, the sales and profit charts and the company's own calendar and corporate actions. Maths: engine/results.js.
import { FilingLines } from "./FilingLines.jsx";
import { SectorKpis } from "./SectorKpis.jsx";
import { SendChartButton } from "./SendToChat.jsx";
import { cardPicture } from "../lib/cardPicture.js";
import { AiReport } from "./AiReport.jsx";
import { api, SERVER_ON } from "../lib/server.js";
import { useEffect, useMemo, useState } from "react";
import { Points } from "./Sourced.jsx";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { loadStatements } from "../lib/fundLoad.js";
import { Badge, Empty, Loading, StockLink } from "./ui.jsx";
import { BarChart } from "./FundSvg.jsx";
import { fmtInrUnit } from "../../engine/format.js";
import { resultCard, QTR } from "../../engine/results.js";
import { actionInfo, growthOf100 } from "../../engine/corpActions.js";

const istToday = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
export const TONE = { up: "g", down: "r", mixed: "a", none: "" };
const n0 = (v) => (v == null ? "—" : Math.abs(v) >= 100 ? Math.round(v).toLocaleString("en-IN") : (+v).toFixed(1));
export const Chg = ({ v }) => (v == null ? <span className="muted">—</span> : <span className={v > 0 ? "pos" : v < 0 ? "neg" : ""}>{v > 0 ? "+" : ""}{Math.abs(v) >= 1000 ? Math.round(v).toLocaleString("en-IN") : v}%</span>);
/** Profit change in words when the sign flips: a percentage from a loss says nothing. */
export const PatChg = ({ c }) => (c.pat == null || c.patY == null ? <span className="muted">—</span> : c.pat < 0 || c.patY < 0 ? <span className={c.pat > c.patY ? "pos" : "neg"}>from {n0(c.patY)}</span> : <Chg v={c.patYoY} />);

function Lines({ c, onSource }) {
  const num = (v, what, label) => (onSource && v != null ? <button type="button" className="src-num" title="See this line in the filed result" onClick={() => onSource(what, label)}>{n0(v)}</button> : n0(v));
  const L = c.kind === "lender" ? ["Total income", "Profit before provisions", "Net profit"] : ["Sales", "Operating profit", "Net profit"];
  return (
    <table className="tbl"><thead><tr><th>₹ Cr</th><th className="num">Now</th><th className="num">On the year</th><th className="num">On the quarter</th></tr></thead><tbody>
      <tr><td>{L[0]}</td><td className="num">{num(c.revenue, "sales", L[0])}</td><td className="num"><Chg v={c.revYoY} /></td><td className="num"><Chg v={c.revQoQ} /></td></tr>
      {c.op != null && <tr><td>{L[1]}</td><td className="num">{num(c.op, "op", L[1])}</td><td className="num"><Chg v={c.op < 0 ? null : c.opYoY} /></td><td className="num"><Chg v={c.op < 0 ? null : c.opQoQ} /></td></tr>}
      <tr><td><b>{L[2]}</b></td><td className="num"><b>{num(c.pat, "profit", L[2])}</b></td><td className="num"><PatChg c={c} /></td><td className="num">{c.pat < 0 || c.patP < 0 ? <span className="muted">{c.patP == null ? "—" : `from ${n0(c.patP)}`}</span> : <Chg v={c.patQoQ} />}</td></tr>
    </tbody></table>
  );
}

/** The three AI lines written when the result was filed (shared by everybody); older results have none and offer the button instead. */
let cardLines = null, cardAt = 0;
function useCardLines(key) {
  const [l, setL] = useState(null);
  useEffect(() => { if (!SERVER_ON || !key) return undefined; let on = true; if (!cardLines || Date.now() - cardAt > 120_000) { cardAt = Date.now(); cardLines = api("GET", "/api/ai-reads?kind=card&limit=500").then((r) => new Map(r.rows.map((x) => [x.key, x.lines]))).catch(() => new Map()); } cardLines.then((m) => on && setL(m.get(key) || null)); return () => { on = false; }; }, [key]);
  return l;
}
/** The same figures in three or four plain sentences, written by AI on request. */
function Explain({ id, r }) {
  const [s, setS] = useState(null);
  if (s?.text) return <div className="small stack" style={{ marginTop: 6, gap: 4, lineHeight: 1.5 }}><div>{s.text}</div><div className="muted">Written by AI from the figures above.</div><AiReport where={`Result: ${r.symbol} ${r.qe}`} answer={s.text} /></div>;
  return <div style={{ marginTop: 6 }}><button className="btn sm ghost" disabled={s === "busy"} onClick={async () => { setS("busy"); try { setS(await api("POST", "/api/results-explain", { id, qe: r.qe, cons: r.cons })); } catch (e) { setS({ err: e.message }); } }}>{s === "busy" ? "Reading…" : "Explain in plain words"}</button>{s?.err && <span className="small neg"> {s.err}</span>}</div>;
}
export function ResultCard({ r, sec, showName = true }) {
  const c = r.card || resultCard(r), [src, setSrc] = useState(null), rid = sec?.id || r.id, ai = useCardLines(rid ? `${rid}:${r.qe}` : null), canSource = SERVER_ON && rid && /\.html?$/i.test(r.doc || "");
  return (
    <div className="card" style={{ margin: 0 }}>
      <div className="row between wrap" style={{ gap: 6 }}>
        <span>{showName && <>{sec ? <StockLink sec={sec}><b>{r.symbol}</b></StockLink> : <b>{r.symbol}</b>} </>}<span className="small muted">{QTR(r.qe)} · {r.cons ? "consolidated" : "standalone"}{r.aud ? " · audited" : ""}</span></span>
        <Badge kind={TONE[c.verdict.tone]} title={c.verdict.note || "What happened to sales and profit against a year ago; not a view on the share"}>{c.verdict.label}</Badge>
      </div>
      {showName && <div className="small muted" style={{ margin: "2px 0 4px" }}>{r.name}{sec?.sector ? ` · ${sec.sector}` : ""}{sec?.capLocal ? ` · ${fmtInrUnit(sec.capLocal)}` : ""}</div>}
      <Lines c={c} onSource={canSource ? (what, label) => setSrc({ what, label }) : null} />
      {src && <FilingLines id={rid} qe={r.qe} cons={r.cons} doc={r.doc} name={r.name || r.symbol} {...src} onClose={() => setSrc(null)} />}
      {(c.opm != null || c.npm != null || c.eps != null) && <div className="small" style={{ marginTop: 4 }}>{c.opm != null && <>Margin <b>{c.opm}%</b>{c.opmY != null && <span className="muted"> (was {c.opmY}%)</span>} · </>}{c.npm != null && <>Net <b>{c.npm}%</b> · </>}{c.eps != null && <>EPS <b>₹{canSource ? <button type="button" className="src-num" title="See this line in the filed result" onClick={() => setSrc({ what: "eps", label: "earnings per share" })}>{c.eps}</button> : c.eps}</b></>}</div>}
      {c.points.length > 0 && <ul className="small" style={{ margin: "6px 0 0", paddingLeft: 18 }}>{c.points.slice(0, 5).map((p) => <li key={p}>{p}</li>)}</ul>}
      <div className="small muted" style={{ marginTop: 4 }}>Filed {r.at.slice(0, 10)} {r.at.slice(11, 16)}{r.doc && <> · <a href={r.doc} target="_blank" rel="noreferrer">Open the filing</a>{canSource && <> · press a figure to see its line</>}</>}</div>
      <SendChartButton className="btn sm ghost" label="Share as a picture" tip="Send this result as a picture to a chat or Telegram" title={`${r.symbol} ${QTR(r.qe)} result`} getBlob={() => cardPicture({ title: r.name || r.symbol, sub: `${r.symbol} · ${QTR(r.qe)} · ${r.cons ? "consolidated" : "standalone"} · filed ${r.at.slice(0, 10)}`, badge: c.verdict.label, tone: TONE[c.verdict.tone], rows: [[c.kind === "lender" ? "Total income" : "Sales", `₹${n0(c.revenue)} Cr`, c.revYoY == null ? "" : `${c.revYoY > 0 ? "+" : ""}${Math.round(c.revYoY)}% on the year`, c.revYoY], ["Net profit", `₹${n0(c.pat)} Cr`, c.pat > 0 && c.patY > 0 && c.patYoY != null ? `${c.patYoY > 0 ? "+" : ""}${Math.round(c.patYoY)}% on the year` : c.patY == null ? "" : `from ₹${n0(c.patY)} Cr`, c.pat - (c.patY ?? c.pat)], ...(c.opm != null ? [["Margin", `${c.opm}%`, c.opmY != null ? `was ${c.opmY}%` : "", 0]] : [])], lines: ai ? ai.map((x) => x.text) : c.points.slice(0, 3), foot: "GQ XRayDar · from the company's NSE filing · not advice" })} link={() => (sec?.id || r.id ? `#/stock/${sec?.id || r.id}` : "#/results")} />
      {ai ? <div className="small" style={{ marginTop: 6 }}><Points list={ai} /><span className="muted">Written by AI from the filed figures.</span></div> : SERVER_ON && (sec?.id || r.id) && <Explain id={sec?.id || r.id} r={r} />}
    </div>
  );
}

/** The stock page's "Results & events" tab. */
export function StockResults({ sec }) {
  const d = useData();
  const { data, loading, error } = useAsync(async () => {
    const [rows, ev, fs] = await Promise.all([d.api.results ? d.api.results({ id: sec.id }) : [], d.api.exchangeEvents ? d.api.exchangeEvents({ id: sec.id }) : [], loadStatements(d, sec).catch(() => null)]);
    return { rows, ev, fs };
  }, [sec.id]);
  const rows = useMemo(() => [...(data?.rows || [])].sort((a, b) => (a.qe < b.qe ? 1 : -1)).map((r) => ({ ...r, card: resultCard(r) })), [data]);
  if (error) return <Empty>Results could not be loaded. Please try again.</Empty>;
  if (loading && !data) return <Loading what="results" />;
  const today = istToday();
  const board = (data?.ev || []).filter((e) => e.kind === "board" && e.d >= today).sort((a, b) => (a.d < b.d ? -1 : 1)), acts = (data?.ev || []).filter((e) => e.kind === "action").sort((a, b) => (a.d < b.d ? 1 : -1));
  const basis = rows[0]?.cons, series = [...rows].filter((r) => r.cons === basis && r.m === rows[0]?.m).slice(0, 12).reverse();
  const q = data?.fs?.quarterly, k = q ? Math.max(0, q.periods.length - 12) : 0;
  const x100 = growthOf100([...acts].reverse().filter((a) => a.d <= today));
  return (
    <div className="stack" style={{ gap: 12 }}>
      {board.length > 0 && <div className="note">Coming up: {board.map((b) => <span key={b.id} style={{ marginRight: 10 }}><b>{b.d}</b> {b.cat.toLowerCase()}</span>)}</div>}
      {!rows.length ? <Empty>No quarterly result of this company in NSE&apos;s filings yet (they start in January 2025; companies listed only on BSE are not covered).</Empty> : <>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,340px),1fr))", gap: 12 }}>
          <ResultCard r={rows[0]} sec={sec} showName={false} />
          {series.length > 1 && <div className="card" style={{ margin: 0 }}><BarChart title={`Sales and net profit, ₹ crore (${basis ? "consolidated" : "standalone"}, NSE filings)`} labels={series.map((r) => QTR(r.qe))} series={[{ name: series[0].card.kind === "lender" ? "Income" : "Sales", values: series.map((r) => r.card.revenue), color: "#2563eb" }, { name: "Net profit", values: series.map((r) => r.card.pat), color: "#ea580c" }]} unit=" Cr" /></div>}
        </div>
        <SectorKpis sec={sec} />
        <div className="card"><h3>Every Quarter Filed</h3><div style={{ overflowX: "auto" }}><table className="tbl"><thead><tr><th>₹ Cr</th>{rows.map((r) => <th key={`${r.qe}${r.cons}`} className="num">{QTR(r.qe)}</th>)}</tr></thead><tbody>
          {[["Sales / income", (r) => n0(r.card.revenue)], ["Growth on the year", (r) => <Chg v={r.card.revYoY} />], ["Operating profit", (r) => n0(r.card.op)], ["Margin %", (r) => r.card.opm ?? "—"], ["Other income", (r) => n0(r.q.oi)], ["Interest", (r) => n0(r.q.int)], ["Depreciation", (r) => n0(r.q.dep)], ["Profit before tax", (r) => n0(r.q.pbt)], ["Tax", (r) => n0(r.q.tax)], ["Net profit", (r) => <b>{n0(r.card.pat)}</b>], ["Growth on the year", (r) => <PatChg c={r.card} />], ["EPS ₹", (r) => r.card.eps ?? "—"], ["Reading", (r) => <Badge kind={TONE[r.card.verdict.tone]}>{r.card.verdict.label}</Badge>], ["Basis", (r) => (r.cons ? "Consol." : "Standalone")]].map(([l, f], i) => <tr key={i}><td>{l}</td>{rows.map((r) => <td key={`${r.qe}${r.cons}`} className="num">{f(r)}</td>)}</tr>)}
        </tbody></table></div><div className="small muted">As filed with NSE. Operating profit = profit before exceptional items and tax, plus interest and depreciation, minus other income. Net profit is the part belonging to the company&apos;s shareholders.</div></div></>}
      {q?.periods?.length > 3 && <div className="card"><BarChart title="Last 12 quarters, ₹ crore (standalone, CMIE Prowess)" labels={q.periods.slice(k)} series={[{ name: "Sales", values: q.m.revenue.slice(k), color: "#2563eb" }, { name: "Net profit", values: q.m.netProfit.slice(k), color: "#ea580c" }]} unit=" Cr" /></div>}
      <div className="card"><h3>Dividends, Bonus, Splits and Rights</h3>
        {!acts.length ? <Empty>No corporate action on file (NSE, since 2005).</Empty> : <>
          {x100 > 100.5 && <p className="small">100 shares held before the first bonus or split listed here would be <b>{Math.round(x100).toLocaleString("en-IN")}</b> shares today.</p>}
          <div style={{ maxHeight: 380, overflowY: "auto" }}><table className="tbl"><thead><tr><th>Ex-date</th><th>Kind</th><th>What it meant</th><th>As filed</th></tr></thead><tbody>{acts.map((a) => <tr key={a.id}><td>{a.d}{a.d > today ? " (ahead)" : ""}</td><td><Badge>{a.cat}</Badge></td><td>{actionInfo(a.cat, a.text).note || "—"}</td><td className="small">{a.text}</td></tr>)}</tbody></table></div></>}
      </div>
    </div>
  );
}
