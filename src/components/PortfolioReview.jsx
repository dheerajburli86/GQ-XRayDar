// Portfolio "Review" and "Decision journal" tabs. Maths: engine/portfolioReview.js, engine/tradeJournal.js. Facts to look at, never advice.
import { useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { DataTable } from "./DataTable.jsx";
import { Badge, Kpi, Seg, ScoreBar, StockLink, Empty } from "./ui.jsx";
import { useFieldAdder } from "./pickers.jsx";
import { MomentumBadge } from "./ScoreReads.jsx";
import { portfolioReview } from "../../engine/portfolioReview.js";
import { scoreSentence } from "../../engine/pillars.js";
import { journalRows, byReason, splitFactor, REASONS } from "../../engine/tradeJournal.js";

const MARK = { look: ["!", "neg", "Look at this"], ok: ["✓", "pos", "Fine"], na: ["–", "muted", "Not known"] };
export function PortfolioReview({ openRows, onAsk }) {
  const d = useData(), adder = useFieldAdder((r) => r.id);
  const rows = useMemo(() => openRows.filter((r) => r.sec).map((r) => ({ id: r.sec.id, sec: r.sec, symbol: r.sec.symbol, sector: r.sec.sector, weight: r.weight || 0, flat: d.rowById.get(r.sec.id)?.flat || null })), [openRows, d.rowById]);
  const v = useMemo(() => portfolioReview(rows), [rows]);
  if (!v) return <Empty>The review needs at least one holding with a price.</Empty>;
  const flags = new Map(); for (const c of v.checks) if (c.state === "look") for (const s of c.names) flags.set(s, [...(flags.get(s) || []), c.title]);
  const areas = [...new Set(v.checks.map((c) => c.area))];
  const ask = () => onAsk?.(`Explain this check of my portfolio in plain words and say which points matter most and why. ${v.checks.filter((c) => c.state === "look").map((c) => `${c.title}: ${c.text}${c.names.length ? ` (${c.names.slice(0, 8).join(", ")})` : ""}`).join(" ")} Describe the risks only; no advice to buy or sell.`.slice(0, 1400));
  return (
    <div className="stack">
      <div className="card"><div className="row between wrap"><h3 style={{ margin: 0 }}>Portfolio Review</h3>{onAsk && <button className="btn sm" onClick={ask}>Explain This Review With AI</button>}</div>
        <p style={{ margin: "6px 0 10px" }}>{v.look ? `${v.look} of ${v.look + v.ok} checks need a look.` : "Every check that could be run is inside its limit."}</p>
        <div className="grid g3">{[["technical", "Technical"], ["fundamental", "Fundamental"], ["momentum", "Momentum"]].map(([k, l]) => <Kpi key={k} label={`${l} score, by weight`} value={v.scores[k] == null ? "—" : <ScoreBar v={v.scores[k]} />} sub={scoreSentence(k, v.scores[k])} />)}</div></div>
      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,340px),1fr))", gap: 12 }}>
        {areas.map((a) => <div key={a} className="card" style={{ margin: 0 }}><h3>{a}</h3>{v.checks.filter((c) => c.area === a).map((c) => { const [m, cls, word] = MARK[c.state]; return (
          <div key={c.title} className="row" style={{ gap: 10, alignItems: "flex-start", flexWrap: "nowrap", padding: "6px 0" }}><b className={cls} title={word} style={{ width: 14 }}>{m}</b><div><b>{c.title}</b><div className="small muted">{c.text}</div>{c.names.length > 0 && <div className="small">{c.names.slice(0, 10).join(", ")}{c.names.length > 10 ? ` and ${c.names.length - 10} more` : ""}</div>}</div></div>); })}</div>)}
      </div>
      <DataTable {...adder} title="Holding By Holding" tableId="pf-review" exportName="portfolio_review" rows={rows} pageSize={100} initialSort={{ key: "w", dir: "desc" }} columns={[
        { key: "s", label: "Holding", value: (r) => r.symbol, render: (r) => <StockLink sec={r.sec} /> }, { key: "w", label: "Weight", num: true, value: (r) => r.weight, render: (r) => `${(r.weight * 100).toFixed(1)}%` },
        { key: "f", label: "Fundamental", num: true, value: (r) => r.flat?.scoreFund ?? null, render: (r) => <ScoreBar v={r.flat?.scoreFund} /> }, { key: "t", label: "Technical", num: true, value: (r) => r.flat?.scoreTech ?? null, render: (r) => <ScoreBar v={r.flat?.scoreTech} /> },
        { key: "m", label: "Momentum", value: (r) => v.rows.find((x) => x.symbol === r.symbol)?.momentum ?? null, render: (r) => <MomentumBadge flat={r.flat} /> },
        { key: "k", label: "Points to look at", value: (r) => (flags.get(r.symbol) || []).length, render: (r) => (flags.get(r.symbol) || []).join(", ") || <span className="muted">None</span> }]} />
      <div className="small muted">Limits are fixed and written beside each check. Funds and stocks without stored figures are left out of the business checks. A mark means look closer; it is not advice to buy or sell.</div>
    </div>
  );
}

const pc = (v) => (v == null ? "—" : <span className={v > 0 ? "pos" : v < 0 ? "neg" : ""}>{v > 0 ? "+" : ""}{(v * 100).toFixed(1)}%</span>);
export function DecisionJournal({ pf, put, quote, labelOf }) {
  const [show, setShow] = useState("all");
  const all = useMemo(() => { const sf = splitFactor(pf.txs); return journalRows(pf.txs, { priceOf: (ref) => quote(ref)?.price ?? null, splitOf: sf }); }, [pf.txs, quote]);
  const rows = show === "none" ? all.filter((r) => !r.tag) : all, sum = useMemo(() => byReason(all), [all]), missing = all.filter((r) => !r.tag).length;
  const setTag = (id, tag) => put((p) => ({ txs: p.txs.map((t) => (t.id === id ? { ...t, tag: tag || undefined } : t)) }));
  const setNote = (id, note) => put((p) => ({ txs: p.txs.map((t) => (t.id === id ? { ...t, note: note || undefined } : t)) }));
  if (!all.length) return <Empty>No buys or sells yet.</Empty>;
  return (
    <div className="stack">
      <DataTable title="How Each Reason Worked Out" tableId="pf-reasons" exportName="reasons" rows={sum} rowKey={(r) => r.key} pageSize={30} columns={[
        { key: "tag", label: "Reason", value: (r) => r.tag }, { key: "type", label: "Trade", value: (r) => r.type, render: (r) => <Badge kind={r.type === "buy" ? "g" : "r"}>{r.type === "buy" ? "Buy" : "Sell"}</Badge> }, { key: "n", label: "Trades", num: true, value: (r) => r.trades },
        { key: "m", label: "Price since, middle trade", num: true, value: (r) => r.middle, render: (r) => pc(r.middle) }, { key: "r", label: "Price moved your way", num: true, value: (r) => r.right, render: (r) => (r.right == null ? "—" : `${Math.round(r.right * 100)}%`) }]} />
      <div className="row wrap"><Seg value={show} onChange={setShow} options={[{ value: "all", label: `All trades (${all.length})` }, { value: "none", label: `No reason yet (${missing})` }]} /></div>
      <DataTable title="Every Buy And Sell" tableId="pf-journal" exportName="decision_journal" rows={rows} pageSize={50} columns={[
        { key: "d", label: "Date", value: (r) => r.date }, { key: "t", label: "Trade", value: (r) => r.type, render: (r) => <Badge kind={r.type === "buy" ? "g" : "r"}>{r.type === "buy" ? "Buy" : "Sell"}</Badge> }, { key: "s", label: "Holding", value: (r) => labelOf(r.ref) }, { key: "p", label: "Price", num: true, value: (r) => r.price },
        { key: "m", label: "Price since", num: true, value: (r) => r.move, render: (r) => pc(r.move) },
        { key: "g", label: "Reason", value: (r) => r.tag, render: (r) => <select value={r.tag} aria-label="Reason" onChange={(e) => setTag(r.id, e.target.value)}><option value="">Pick a reason</option>{REASONS.map((x) => <option key={x}>{x}</option>)}</select> },
        { key: "n", label: "What I was thinking", value: (r) => r.note, render: (r) => <input key={r.note} defaultValue={r.note} placeholder="Add a note" onBlur={(e) => e.target.value !== r.note && setNote(r.id, e.target.value)} style={{ minWidth: 180 }} /> }]} />
      <div className="small muted">Price since is today&apos;s price against the trade price, adjusted for splits recorded in this portfolio, before dividends and charges. After a sale, a fall means the sale helped.</div>
    </div>
  );
}
