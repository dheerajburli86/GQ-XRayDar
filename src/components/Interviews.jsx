// Management interviews: TV clips (found by title) and call transcripts / recordings filed with NSE, with one AI reading shared by everybody.
// Used by the page, the home widget and the portfolio's Interviews tab. A reading is a summary of what was said, never advice.
import { useEffect, useMemo, useState } from "react";
import { AiReport } from "./AiReport.jsx";
import { AskFilings } from "./AskFilings.jsx";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { api, SERVER_ON } from "../lib/server.js";
import { href } from "../lib/router.js";
import { Select, Seg, Loading, Empty, StockLink, Pct } from "./ui.jsx";
import { TvChart, candleData } from "./TvChart.jsx";
import { loadInstrument } from "../lib/series.js";
import { capOf } from "../../engine/turnover.js";
import { resultCard, QTR } from "../../engine/results.js";
import { Kpi } from "./ui.jsx";
import { lookFirst, lookNow } from "../../engine/interviews.js";

const KIND = { tv: "TV clip", transcript: "Call transcript", recording: "Call recording" };
const TONE = { Positive: "g", Mixed: "a", Negative: "r" };
const when = (iso) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
export const Tone = ({ t }) => (t ? <span className={`badge ${TONE[t]}`} title="AI reading of how management described its own business">{t}</span> : <span className="small muted">Not read yet</span>);

export function useInterviews({ days, ids = null }) {
  const [tick, setTick] = useState(0);
  const key = ids ? ids.join() : "all";
  const s = useAsync(() => (!SERVER_ON || (ids && !ids.length) ? { items: [] } : api("POST", "/api/interviews", { days, ids })), [days, key, tick]);
  return { ...s, reload: () => setTick((n) => n + 1) };
}

/** One company's card: the reading, the checks, returns and a year of prices. */
function InterviewCard({ item, onRead }) {
  const d = useData(), sec = d.secById.get(item.instrumentId), f = d.rowById.get(item.instrumentId)?.flat || {};
  const [x, setX] = useState(item), [busy, setBusy] = useState(false), [err, setErr] = useState(null);
  useEffect(() => { setX(item); setErr(null); }, [item]);
  const { data: px } = useAsync(() => (sec ? loadInstrument(d.api, { kind: "sec", id: sec.id }, d) : null), [sec?.id]);
  const series = useMemo(() => { if (!px?.time?.length) return null; const n = Math.max(0, px.time.length - 250), cut = (a) => a.slice(n); return [{ type: "candlestick", data: candleData({ time: cut(px.time), open: cut(px.open), high: cut(px.high), low: cut(px.low), close: cut(px.close) }) }]; }, [px]);
  const read = async () => { setBusy(true); setErr(null); try { const r = await api("POST", "/api/interviews/read", { id: x.id }); setX(r); onRead?.(r); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  const look = lookFirst({ tone: x.tone, epsGrowth: f.epsGrowthYoY ?? null, aboveAvg: f.above200 ?? null });
  return (
    <div className="iv-card">
      <div className="stack" style={{ gap: 8 }}>
        <div className="row wrap" style={{ gap: 8 }}><b>{x.title}</b><Tone t={x.tone} /></div>
        <div className="small muted">{KIND[x.kind]} · {x.channel} · {when(x.at)} · <a href={x.url} target="_blank" rel="noreferrer">Open the source</a></div>
        {x.summary ? <>
          <div style={{ lineHeight: 1.55 }}>{x.summary}</div>
          <div className="iv-two">
            <div><b className="small pos">Good points</b>{x.positives.length ? <ul>{x.positives.map((p) => <li key={p}>{p}</li>)}</ul> : <div className="small muted">None mentioned.</div>}</div>
            <div><b className="small neg">Problems</b>{x.negatives.length ? <ul>{x.negatives.map((p) => <li key={p}>{p}</li>)}</ul> : <div className="small muted">None mentioned.</div>}</div>
          </div>
          {x.guidance?.length > 0 && <div><b className="small">What management expects</b><ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>{x.guidance.map((g, i) => <li key={i}>{typeof g === "string" ? g : [g.topic, g.text].filter(Boolean).join(": ")}</li>)}</ul></div>}
          {x.tags?.length > 0 && <div className="row wrap" style={{ gap: 6 }}>{x.tags.map((t) => <span key={t} className="badge">{t}</span>)}</div>}
          <div className="small muted">AI summary, read from the {x.basis}. Check the source before relying on it.</div>
          <AiReport where={`Call reading: ${x.title}`.slice(0, 60)} answer={x.summary} />
        </> : x.kind === "recording" ? <div className="small muted">This is a link to a recording. Open it to listen; it cannot be summarised here.</div>
          : <div className="row wrap" style={{ gap: 8 }}><button className="btn sm primary" disabled={busy} onClick={read}>{busy ? "Reading… up to a minute" : "Summarise it"}</button>{x.kind === "tv" && <span className="small muted">Uses the clip's title and description only: nothing said on air is transcribed.</span>}</div>}
        {err && <div className="note warn small">{err}</div>}
        <div className="stack small" style={{ gap: 2 }}>{look.checks.map((c) => <span key={c.label}>{c.ok == null ? "–" : c.ok ? "✓" : "✕"} {c.label}{c.ok == null ? " (not known)" : ""}</span>)}</div>
        {sec?.country === "India" && <a className="small" href={href(`supply/${sec.id}`)}>Who it sells to and buys from</a>}
      </div>
      {sec && <div className="stack" style={{ gap: 6 }}>
        <div className="row wrap small" style={{ gap: 12 }}><StockLink sec={sec} />{[["1W", "ret1W"], ["1M", "ret1M"], ["3M", "ret3M"], ["1Y", "ret12M"]].map(([l, k]) => <span key={k}>{l} <Pct v={f[k]} /></span>)}</div>
        {series ? <TvChart series={series} height={230} title={`${sec.symbol}, one year`} /> : <div className="small muted">Loading the chart…</div>}
      </div>}
    </div>
  );
}

export function InterviewList({ ids = null, title = "Interviews and Calls", days: d0 = 14, market = null }) {
  const d = useData();
  const [days, setDays] = useState(d0), [kind, setKind] = useState(""), [tone, setTone] = useState(""), [q, setQ] = useState(""), [open, setOpen] = useState(null), [n, setN] = useState(60), [first, setFirst] = useState("all");
  const [mine, setMine] = useState({});
  const { data, loading, error } = useInterviews({ days, ids });
  const t = q.trim().toLowerCase();
  const items = useMemo(() => (data?.items || []).map((x) => mine[x.id] || x).filter((x) => { const s = d.secById.get(x.instrumentId); return !market || !s || s.country === market; }), [data, mine, d.secById, market]);
  const passes = useMemo(() => new Set(items.filter((x) => { const f = d.rowById.get(x.instrumentId)?.flat || {}; return lookFirst({ tone: x.tone, epsGrowth: f.epsGrowthYoY ?? null, aboveAvg: f.above200 ?? null }).pass; }).map((x) => x.id)), [items, d.rowById]);
  const now = useMemo(() => lookNow(items, (x) => { const f = d.rowById.get(x.instrumentId)?.flat || {}; return { epsGrowth: f.epsGrowthYoY ?? null, aboveAvg: f.above200 ?? null }; }), [items, d.rowById]);
  const count = (t) => items.filter((x) => (t ? x.tone === t : !x.tone && x.kind !== "recording")).length;
  const list = items.filter((x) => (!kind || x.kind === kind) && (!tone || x.tone === tone) && (first !== "look" || passes.has(x.id)) && (!t || `${x.symbol} ${x.name} ${x.title}`.toLowerCase().includes(t)));
  if (!SERVER_ON) return <Empty>Interviews need the TA server.</Empty>;
  if (error) return <Empty>Interviews could not be loaded. Please try again.</Empty>;
  if (loading && !data) return <Loading what="interviews" />;
  return (
    <div className="card stack">
      <h3>{title}</h3>
      {!ids && <div className="iv-board">{[["Positive", "pos"], ["Mixed", ""], ["Negative", "neg"]].map(([t, c]) => <button type="button" key={t} className={tone === t ? "on" : ""} aria-pressed={tone === t} onClick={() => setTone(tone === t ? "" : t)}><b className={c}>{count(t)}</b>{t}</button>)}<button type="button" onClick={() => setTone("")}><b>{count(null)}</b>Not read yet</button></div>}
      {!ids && now.length > 0 && <div className="note warn"><b>Look at these right away</b><div className="iv-now">{now.slice(0, 8).map(({ item: x, why }) => <button type="button" key={x.id} onClick={() => { setTone(""); setKind(""); setFirst("all"); setQ(x.symbol); setOpen(x.id); }}><b>{x.symbol}</b><Tone t={x.tone} /><span className="small">{why.join(". ")}.</span></button>)}</div></div>}
      <div className="row wrap" style={{ gap: 10 }}>
        <Seg value={first} onChange={setFirst} options={[{ value: "all", label: "All" }, { value: "look", label: `Look at first (${passes.size})` }]} />
        <Select label="Period" value={String(days)} onChange={(v) => setDays(+v)} options={[2, 7, 14, 30, 120, 365].map((v) => ({ value: String(v), label: `Last ${v} days` }))} />
        <Select label="Kind" value={kind} onChange={(v) => setKind(v || "")} allowEmpty="All kinds" options={Object.entries(KIND).map(([value, label]) => ({ value, label }))} />
        <Select label="Tone" value={tone} onChange={(v) => setTone(v || "")} allowEmpty="Any tone" options={Object.keys(TONE)} />
        <input placeholder="Search company or words" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 200 }} />
      </div>
      {first === "look" && <div className="small muted">Companies that pass three plain checks: management sounded positive, profit per share is up on a year ago, and the price is above its 200-day average. A starting point for reading, not a recommendation.</div>}
      {!list.length ? <Empty>{first === "look" ? "No company passes all three checks in this period." : "Nothing in this period. Try a longer one."}</Empty> : <div className="iv-list">
        {list.slice(0, n).map((x) => { const s = d.secById.get(x.instrumentId); return (
          <div key={x.id} className={`iv-row${open === x.id ? " on" : ""}`}>
            <button type="button" className="iv-head" aria-expanded={open === x.id} onClick={() => setOpen(open === x.id ? null : x.id)}>
              <span className="iv-sym"><b>{x.symbol}</b><span className="small muted">{(s?.name || x.name || "").slice(0, 34)}</span></span>
              <span className="iv-title">{x.title}<span className="small muted">{KIND[x.kind]} · {x.channel} · {when(x.at)}</span></span>
              {x.kind === "recording" && !x.tone ? <span className="small muted">Listen</span> : <Tone t={x.tone} />}
            </button>
            {open === x.id && <InterviewCard item={x} onRead={(r) => setMine((m) => ({ ...m, [r.id]: r }))} />}
          </div>); })}
      </div>}
      {list.length > n && <button className="btn sm" onClick={() => setN(n + 60)}>Show more ({list.length - n} left)</button>}
      <div className="small muted">{data?.note}</div>
    </div>
  );
}

/** Home widget: the newest few, larger companies first inside each day. */
export function InterviewsWidget() {
  const d = useData(), { data, error } = useInterviews({ days: 7 });
  if (!SERVER_ON || error) return <div className="small muted">Sign in to see interviews.</div>;
  if (!data) return <div className="small muted">Loading…</div>;
  const cap = (x) => { const s = d.secById.get(x.instrumentId); return s ? capOf(s) : 0; };
  const seen = new Set(), list = [...data.items].filter((x) => x.kind !== "recording").sort((a, b) => b.at.slice(0, 10).localeCompare(a.at.slice(0, 10)) || cap(b) - cap(a)).filter((x) => !seen.has(x.symbol) && seen.add(x.symbol)).slice(0, 8);
  if (!list.length) return <div className="small muted">No interviews in the last 7 days.</div>;
  return <div className="iv-list">{list.map((x) => <a key={x.id} className="iv-head" href={href("interviews", { q: x.symbol })}><span className="iv-title"><span><b>{x.symbol}</b> {x.title}</span><span className="small muted">{KIND[x.kind]} · {when(x.at)}</span></span>{x.tone && <Tone t={x.tone} />}</a>)}</div>;
}

/** The stock page's "Concall summary" tab: this company's newest call opened at once, the older ones below; lenders get their own key figures. */
export function Concalls({ sec }) {
  const d = useData(), { data, loading, error, reload } = useInterviews({ days: 365, ids: [sec.id] });
  const { data: res } = useAsync(() => (d.api.results ? d.api.results({ id: sec.id }).catch(() => []) : []), [sec.id]);
  if (!SERVER_ON) return <Empty>Call summaries need the TA server.</Empty>;
  if (error) return <Empty>Calls could not be loaded. Please try again.</Empty>;
  if (loading && !data) return <Loading what="calls" />;
  const items = [...(data?.items || [])].sort((a, b) => b.at.localeCompare(a.at)), first = items.find((x) => x.kind === "transcript") || items[0];
  const bank = [...(res || [])].filter((r) => /^(BANKING|NBFC)/.test(r.kind || "")).sort((a, b) => (a.qe < b.qe ? 1 : -1))[0];
  return (
    <div className="stack">
      {bank && <BankStrip r={bank} />}
      <AskFilings sec={sec} />
      {!first ? <Empty>No call transcript, recording or TV interview of this company in the last year. Not every company files one with NSE.</Empty> : <>
        <div className="card"><h3>Latest Call</h3><InterviewCard item={first} onRead={() => reload()} /></div>
        {items.length > 1 && <InterviewList ids={[sec.id]} title="All Calls And Interviews" days={365} />}</>}
    </div>
  );
}
/** What a lender earns between borrowing and lending, and what it set aside, from its latest filed quarter. */
function BankStrip({ r }) {
  const c = resultCard(r), n = (q) => (q && q.rev != null && q.int != null ? q.rev - q.int : null), g = (a, b) => (a != null && b > 0 ? (a / b - 1) * 100 : null), cr = (v) => (v == null ? "—" : `₹${Math.round(v).toLocaleString("en-IN")} Cr`);
  const now = r.q || {}, was = r.y || null, ni = n(now), rows = [["Net interest income", ni, n(was), "Interest earned minus interest paid"], ["Other income", now.oi ?? null, was?.oi ?? null, "Fees, trading and other income"], ["Profit before provisions", now.opb ?? null, was?.opb ?? null, "Before money set aside for bad loans"], ["Provisions", now.prov ?? null, was?.prov ?? null, "Money set aside for bad loans"], ["Net profit", c.pat, c.patY, "After tax"]].filter((x) => x[1] != null);
  if (!rows.length) return null;
  return <div className="card"><h3>Lender Key Figures, {QTR(r.qe)}</h3><div className="kpis">{rows.map(([l, v, y, t]) => <Kpi key={l} label={l} value={cr(v)} sub={y != null ? <>{g(v, y) == null ? "" : <span>{g(v, y) >= 0 ? "+" : ""}{g(v, y).toFixed(1)}% on the year</span>}</> : t} />)}</div><div className="small muted">From the filed result ({r.cons ? "consolidated" : "standalone"}). Bad-loan ratios and deposit figures are not in this filing; the call summary below covers them when management spoke of them.</div></div>;
}
