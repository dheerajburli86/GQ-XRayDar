// India Results & Events: quarterly results as companies file them, the calendar of results, board meetings and ex-dates, and corporate actions.
// NSE's public files, filled by pg_cron (tas_exch_tick). Figures as filed; the labels describe the numbers and are not a view on any share.
import { useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { usePersistent } from "../lib/storage.js";
import { PageHead, Select, Loading, Empty, Tabs, Seg, StockLink, Badge } from "../components/ui.jsx";
import { DataTable } from "../components/DataTable.jsx";
import { ResultCard, Chg, PatChg, TONE } from "../components/ResultCards.jsx";
import { navigate } from "../lib/router.js";
import { api, SERVER_ON } from "../lib/server.js";
import { fmtInrUnit } from "../../engine/format.js";
import { resultCard, QTR } from "../../engine/results.js";
import { actionInfo } from "../../engine/corpActions.js";
import { sectorResults, sectorReactions, quartersOf } from "../../engine/sectorResults.js";
import { earningsDensity } from "../../engine/fundCharts.js";
import { IpoCalendar } from "../components/MarketFlows.jsx";
import { MyResults } from "../components/MyResults.jsx";
import { HeatGrid } from "../components/FundSvg.jsx";

const TABS = [{ value: "day", label: "Results filed" }, { value: "mine", label: "My companies" }, { value: "sector", label: "By sector" }, { value: "cal", label: "Results calendar" }, { value: "actions", label: "Dividends, bonus, splits" }, { value: "ipo", label: "IPOs" }];
const ist = (n = 0) => new Date(Date.now() + 5.5 * 3600_000 + n * 86400_000).toISOString().slice(0, 10);
const longWindow = async (d, days) => (SERVER_ON ? (await api("GET", `/api/results-window?days=${days}`)).rows : d.api.results ? d.api.results({ since: ist(-days) }) : []); // more than a month is too slow for a direct read
const SIZES = [["", "Any size"], ["1000", "₹1,000 Cr and above"], ["5000", "₹5,000 Cr and above"], ["20000", "₹20,000 Cr and above"], ["100000", "₹1 lakh Cr and above"]];
const READ = ["Strong growth", "Growing", "Turned to a profit", "Sales up, profit down", "Sales down, profit up", "Sales and profit down", "Turned to a loss", "Loss got smaller", "Loss got bigger"];

export default function Results({ route }) {
  const tab = TABS.some((t) => t.value === route.query.tab) ? route.query.tab : "day";
  return (
    <div className="page">
      <PageHead title="India Results & Events" sub="Quarterly results as they are filed, what is due next, and dividends, bonus issues, splits and rights." />
      <Tabs value={tab} onChange={(v) => navigate("results", { tab: v })} tabs={TABS} />
      <div style={{ marginTop: 10 }}>{tab === "mine" ? <MyResults /> : tab === "cal" ? <Calendar /> : tab === "sector" ? <BySector /> : tab === "ipo" ? <IpoCalendar /> : tab === "actions" ? <Actions /> : <Filed />}</div>
      <p className="legend-note">Source: NSE (main board and SME). Companies listed only on BSE are not covered. Labels such as &quot;Strong growth&quot; follow fixed rules on the filed numbers (sales up 10% or more and profit up 15% or more on the year) and are not advice.</p>
    </div>
  );
}

/** Filters shared by the three tabs: sector, size, my watchlists, search. */
function useFilter() {
  const d = useData();
  const [wls] = usePersistent("watchlists", {});
  const [f, setF] = useState({ sector: "", min: "", wl: "", q: "" });
  const lists = Object.entries(wls || {});
  const mine = useMemo(() => (f.wl ? new Set(Object.entries(wls || {}).filter(([k]) => f.wl === "*" || k === f.wl).flatMap(([, l]) => l.ids || []).map(String)) : null), [wls, f.wl]);
  const sectors = useMemo(() => [...new Set(d.secs.filter((s) => s.country === "India" && s.assetClass === "Stock").map((s) => s.sector).filter(Boolean))].sort(), [d.secs]);
  const t = f.q.trim().toLowerCase();
  const pass = (r, id) => { const s = d.secById.get(id); return (!f.sector || s?.sector === f.sector) && (!f.min || (s?.capLocal || 0) >= +f.min * 1e7) && (!mine || mine.has(String(id))) && (!t || `${r.symbol} ${r.name}`.toLowerCase().includes(t)); };
  const bar = <>
    <Select label="Sector" value={f.sector} onChange={(v) => setF({ ...f, sector: v || "" })} allowEmpty="All sectors" options={sectors.map((s) => ({ value: s, label: s }))} />
    <Select label="Size" value={f.min} onChange={(v) => setF({ ...f, min: v || "" })} options={SIZES.map(([value, label]) => ({ value, label }))} />
    <Select label="Watchlist" value={f.wl} onChange={(v) => setF({ ...f, wl: v || "" })} allowEmpty="Every company" options={[{ value: "*", label: "All my watchlists" }, ...lists.map(([k, l]) => ({ value: k, label: l.name }))]} />
    <input placeholder="Search company" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} style={{ width: 160 }} /></>;
  return { pass, bar };
}
const Stock = ({ id, symbol }) => { const d = useData(), s = d.secById.get(id); return s ? <StockLink sec={s} /> : <span>{symbol}</span>; };
const capCol = (d, idOf) => ({ key: "cap", label: "Market cap", num: true, value: (r) => d.secById.get(idOf(r))?.capLocal ?? null, render: (r) => { const c = d.secById.get(idOf(r))?.capLocal; return c ? fmtInrUnit(c) : "—"; } });

function Filed() {
  const d = useData();
  const [days, setDays] = useState(7);
  const [view, setView] = usePersistent("results.view", "cards");
  const [read, setRead] = useState("");
  const [shown, setShown] = useState(24);
  const flt = useFilter();
  const { data, loading, error } = useAsync(() => (days > 30 ? longWindow(d, days) : d.api.results ? d.api.results({ since: ist(-days) }) : []), [d.api, days]);
  const all = useMemo(() => (data || []).map((r) => ({ ...r, card: resultCard(r) })), [data]);
  const rows = all.filter((r) => flt.pass(r, r.id) && (!read || r.card.verdict.label === read));
  if (error) return <Empty>Results could not be loaded. Please try again.</Empty>;
  const up = rows.filter((r) => r.card.verdict.tone === "up").length, down = rows.filter((r) => r.card.verdict.tone === "down").length;
  // cards: the largest companies first, so the ones most people look for are on top
  const byCap = [...rows].sort((a, b) => (d.secById.get(b.id)?.capLocal || 0) - (d.secById.get(a.id)?.capLocal || 0));
  return (
    <div className="stack">
      <div className="row wrap" style={{ gap: 8, alignItems: "end" }}>
        <Select label="Filed in the last" value={String(days)} onChange={(v) => { setDays(+v); setShown(24); }} options={[1, 3, 7, 30, 90].map((n) => ({ value: String(n), label: n === 1 ? "1 day" : `${n} days` }))} />
        {flt.bar}
        <Select label="Reading" value={read} onChange={(v) => setRead(v || "")} allowEmpty="All" options={READ.map((x) => ({ value: x, label: x }))} />
        <Seg value={view} onChange={setView} options={[{ value: "cards", label: "Cards" }, { value: "table", label: "Table" }]} />
      </div>
      {loading && !data ? <Loading what="results" /> : <div className="small">{rows.length} results · <span className="pos">{up} better than a year ago</span> · <span className="neg">{down} worse</span></div>}
      {!loading && !rows.length && <Empty>No results filed in this period. Most companies report from mid-January, mid-April, mid-July and mid-October; pick a longer period above.</Empty>}
      {view === "cards" ? <>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(min(100%,calc(330px * var(--fs, 1))),1fr))", gap: 10 }}>{byCap.slice(0, shown).map((r) => <ResultCard key={`${r.symbol}${r.qe}`} r={r} sec={d.secById.get(r.id)} />)}</div>
        {rows.length > shown && <button className="btn" onClick={() => setShown(shown + 48)}>Show more ({rows.length - shown} left)</button>}
      </> : rows.length > 0 && <DataTable title="Results Filed" exportName="india_results" tableId="results" rows={rows} rowKey={(r) => `${r.symbol}${r.qe}`} pageSize={50} initialSort={{ key: "at", dir: "desc" }} columns={[
        { key: "at", label: "Filed", w: 100, value: (r) => r.at, render: (r) => <span>{r.at.slice(0, 10)} <span className="muted">{r.at.slice(11, 16)}</span></span> },
        { key: "s", label: "Stock", value: (r) => r.symbol, render: (r) => <Stock id={r.id} symbol={r.symbol} /> }, { key: "name", label: "Company", value: (r) => r.name }, capCol(d, (r) => r.id),
        { key: "sector", label: "Sector", value: (r) => d.secById.get(r.id)?.sector || "" }, { key: "qe", label: "Quarter", value: (r) => r.qe, render: (r) => QTR(r.qe) },
        { key: "read", label: "Reading", value: (r) => r.card.verdict.label, render: (r) => <Badge kind={TONE[r.card.verdict.tone]}>{r.card.verdict.label}</Badge> },
        { key: "rev", label: "Sales (₹ Cr)", num: true, value: (r) => r.card.revenue }, { key: "ry", label: "Sales, on the year", num: true, value: (r) => r.card.revYoY, render: (r) => <Chg v={r.card.revYoY} /> }, { key: "rq", label: "Sales, on the quarter", num: true, value: (r) => r.card.revQoQ, render: (r) => <Chg v={r.card.revQoQ} /> },
        { key: "opm", label: "Margin %", num: true, value: (r) => r.card.opm }, { key: "pat", label: "Net profit (₹ Cr)", num: true, value: (r) => r.card.pat }, { key: "py", label: "Profit, on the year", num: true, value: (r) => (r.card.pat < 0 || r.card.patY < 0 ? null : r.card.patYoY), render: (r) => <PatChg c={r.card} /> },
        { key: "eps", label: "EPS (₹)", num: true, value: (r) => r.card.eps }, { key: "c", label: "Basis", value: (r) => (r.cons ? "Consolidated" : "Standalone") },
        { key: "doc", label: "Filing", value: (r) => r.doc || "", render: (r) => (r.doc ? <a href={r.doc} target="_blank" rel="noreferrer">Open</a> : "—") }]} />}
    </div>
  );
}

const heat = (k, label) => ({ key: k, label, num: true, value: (r) => r[k].v, render: (r) => { const { v, n } = r[k]; return v == null ? <span className="muted">—</span> : <span title={`${n} companies`} style={{ display: "inline-block", minWidth: 64, padding: "2px 8px", borderRadius: 4, background: `rgba(${v >= 0 ? "22,163,74" : "220,38,38"},${Math.min(0.75, 0.12 + Math.abs(v) * 12).toFixed(2)})` }}>{v > 0 ? "+" : ""}{(v * 100).toFixed(1)}%</span>; } });
/** The season so far: every sector's filed results added up against the same companies a year ago. */
function BySector() {
  const d = useData();
  const [qe, setQe] = useState("");
  const [open, setOpen] = useState(null);
  const { data, loading, error } = useAsync(() => longWindow(d, 200), [d.api]);
  const all = useMemo(() => (data || []).map((r) => ({ ...r, card: resultCard(r) })), [data]);
  const qs = useMemo(() => quartersOf(all).filter((x) => x.n >= 20).slice(0, 4), [all]);
  const cur = qe || qs[0]?.qe, sectorOf = (r) => d.secById.get(r.id)?.sector;
  const rows = useMemo(() => sectorResults(all, cur, sectorOf), [all, cur, d.secById]); // eslint-disable-line react-hooks/exhaustive-deps
  const { data: mv, loading: mvL, error: mvE } = useAsync(() => (SERVER_ON && cur ? api("GET", `/api/results-reaction?qe=${cur}`) : null), [cur]);
  const react = useMemo(() => (mv?.moves ? sectorReactions(all, cur, sectorOf, new Map(mv.moves)) : null), [mv, all, cur, d.secById]); // eslint-disable-line react-hooks/exhaustive-deps
  if (error) return <Empty>Results could not be loaded. Please try again.</Empty>;
  if (loading && !data) return <Loading what="results" />;
  if (!rows.length) return <Empty>No quarter has enough filed results yet.</Empty>;
  const Co = ({ x }) => (x ? <><Stock id={x.r.id} symbol={x.r.symbol} /> <span className={x.d >= 0 ? "pos" : "neg"}>{x.d >= 0 ? "+" : "−"}₹{Math.round(Math.abs(x.d)).toLocaleString("en-IN")} Cr</span></> : "—");
  const list = open ? all.filter((r) => r.qe === cur && (sectorOf(r) || "Not classified") === open) : [];
  return (
    <div className="stack">
      <Seg value={cur} onChange={(v) => { setQe(v); setOpen(null); }} options={qs.map((x) => ({ value: x.qe, label: `${QTR(x.qe)} (${x.n})` }))} />
      <DataTable title={`${QTR(cur)} Results by Sector`} tableId="sector-results" exportName="sector_results" rows={rows} rowKey={(r) => r.sector} pageSize={50} initialSort={{ key: "filed", dir: "desc" }} columns={[
        { key: "sector", label: "Sector", value: (r) => r.sector, render: (r) => <button className="linklike" onClick={() => setOpen(open === r.sector ? null : r.sector)}>{r.sector}</button> },
        { key: "filed", label: "Companies filed", num: true, value: (r) => r.filed }, { key: "rev", label: "Sales, on the year", num: true, value: (r) => r.revYoY, render: (r) => <Chg v={r.revYoY} /> },
        { key: "pat", label: "Profit, on the year", num: true, value: (r) => (r.pat < 0 || r.patY < 0 ? null : r.patYoY), render: (r) => (r.pat < 0 ? "Loss" : r.patY < 0 ? "Was a loss" : <Chg v={r.patYoY} />) }, { key: "tot", label: "Profit now (₹ Cr)", num: true, value: (r) => Math.round(r.pat), render: (r) => Math.round(r.pat).toLocaleString("en-IN") },
        { key: "up", label: "Companies with higher profit", num: true, value: (r) => r.upPct, render: (r) => (r.upPct == null ? "—" : `${r.upPct}% (${r.up} of ${r.compared})`) },
        { key: "best", label: "Added most", value: (r) => r.best?.r.symbol || "", render: (r) => <Co x={r.best} /> }, { key: "worst", label: "Took away most", value: (r) => r.worst?.r.symbol || "", render: (r) => <Co x={r.worst} /> }]} />
      {mvL && !react ? <div className="small muted">Working out how prices moved after each result…</div> : mvE ? <div className="small muted">Price moves after results could not be loaded.</div> : react?.length > 0 && <DataTable title="How Prices Moved After The Result" tableId="sector-reaction" exportName="sector_reaction" rows={react} rowKey={(r) => r.sector} pageSize={50} initialSort={{ key: "n", dir: "desc" }} columns={[
        { key: "sector", label: "Sector", value: (r) => r.sector }, { key: "n", label: "Results", num: true, value: (r) => r.n }, heat("all", "All results"), heat("better", "Better results"), heat("mixed", "Mixed results"), heat("worse", "Weaker results"),
        { key: "rose", label: "Prices that rose", num: true, value: (r) => r.rose, render: (r) => (r.rose == null ? "—" : `${Math.round(r.rose * 100)}%`) }]} />}
      {react?.length > 0 && <div className="small muted">The middle company&apos;s price change on the first trading day after its result (the same day when filed before 15:30). Needs three companies; the market&apos;s own move that day is included. Better, mixed and weaker follow the label on each result card.</div>}
      {open && <DataTable title={`${open}: ${QTR(cur)}`} tableId="sector-results-co" exportName="sector_results_companies" rows={list} rowKey={(r) => r.symbol} pageSize={50} initialSort={{ key: "pat", dir: "desc" }} columns={[
        { key: "s", label: "Stock", value: (r) => r.symbol, render: (r) => <Stock id={r.id} symbol={r.symbol} /> }, { key: "name", label: "Company", value: (r) => r.name }, { key: "read", label: "Reading", value: (r) => r.card.verdict.label, render: (r) => <Badge kind={TONE[r.card.verdict.tone]}>{r.card.verdict.label}</Badge> },
        { key: "rev", label: "Sales (₹ Cr)", num: true, value: (r) => r.card.revenue }, { key: "ry", label: "Sales, on the year", num: true, value: (r) => r.card.revYoY, render: (r) => <Chg v={r.card.revYoY} /> }, { key: "pat", label: "Net profit (₹ Cr)", num: true, value: (r) => r.card.pat }, { key: "py", label: "Profit, on the year", num: true, value: (r) => (r.card.pat < 0 || r.card.patY < 0 ? null : r.card.patYoY), render: (r) => <PatChg c={r.card} /> }]} />}
      <div className="small muted">Growth adds up only companies that also filed the same quarter a year ago. Click a sector for its companies. One very large company can move a whole sector, so read the share of companies with higher profit beside it.</div>
    </div>
  );
}

function Calendar() {
  const d = useData();
  const [kind, setKind] = useState("Results");
  const flt = useFilter();
  const { data, loading, error } = useAsync(async () => {
    const [ev, exp] = await Promise.all([d.api.exchangeEvents ? d.api.exchangeEvents({ from: ist() }) : [], d.api.resultsExpected ? d.api.resultsExpected() : []]);
    return { ev, exp };
  }, [d.api]);
  const rows = useMemo(() => {
    if (!data) return [];
    const ev = data.ev.map((e) => ({ key: e.id, d: e.d, id: e.instrument_id, symbol: e.symbol, name: e.name, cat: e.kind === "action" ? `${e.cat} (ex-date)` : e.cat, text: e.text, url: e.url, sure: true, board: e.kind === "board" }));
    const has = new Set(ev.filter((e) => e.cat === "Results").map((e) => e.symbol));
    const exp = data.exp.filter((e) => !has.has(e.symbol)).map((e) => ({ key: `x${e.symbol}`, d: e.d, id: e.id, symbol: e.symbol, name: e.name, cat: "Results", text: `${QTR(e.qe)}: about when the company reported the same quarter last year`, sure: false, board: true }));
    return [...ev, ...exp];
  }, [data]);
  if (error) return <Empty>The calendar could not be loaded. Please try again.</Empty>;
  if (loading && !data) return <Loading what="calendar" />;
  const list = rows.filter((r) => flt.pass(r, r.id) && (kind === "all" || (kind === "Results" ? r.cat === "Results" : kind === "ex" ? !r.board : r.board && r.cat !== "Results")));
  const den = earningsDensity(rows.filter((r) => r.cat === "Results" && flt.pass(r, r.id)).map((r) => r.d), ist(), 8, 7);
  return (<div className="stack">
    <div className="card"><HeatGrid title="How many Indian companies report, next 8 weeks" cols={["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]} rows={den.grid.map((g) => ({ label: `Week of ${g.week.slice(8)}/${g.week.slice(5, 7)}`, cells: g.days.map((v, i) => ({ v, text: v || "", title: `${g.dates[i]}: ${v} companies` })) }))} note="Announced dates, plus our own estimates from last year's date where a company has not announced one yet. Follows the filters below." /></div>
    <DataTable title="What Is Coming" exportName="india_calendar" tableId="results-cal" rows={list} rowKey={(r) => r.key} pageSize={100} initialSort={{ key: "d", dir: "asc" }}
      toolbar={<><Seg value={kind} onChange={setKind} options={[{ value: "Results", label: "Results" }, { value: "board", label: "Other board meetings" }, { value: "ex", label: "Ex-dates" }, { value: "all", label: "All" }]} />{flt.bar}</>}
      columns={[
        { key: "d", label: "Date", w: 96, value: (r) => r.d }, { key: "s", label: "Stock", value: (r) => r.symbol, render: (r) => <Stock id={r.id} symbol={r.symbol} /> }, { key: "name", label: "Company", value: (r) => r.name }, capCol(d, (r) => r.id),
        { key: "sector", label: "Sector", value: (r) => d.secById.get(r.id)?.sector || "" }, { key: "cat", label: "What", value: (r) => r.cat, render: (r) => <Badge>{r.cat}</Badge> },
        { key: "sure", label: "Date is", value: (r) => (r.sure ? "Announced" : "Estimated"), render: (r) => <Badge kind={r.sure ? "g" : "a"} title={r.sure ? "The company told the exchange" : "Our estimate from last year's date; the company has not announced it"}>{r.sure ? "Announced" : "Estimated"}</Badge> },
        { key: "text", label: "Details", w: 380, value: (r) => r.text, render: (r) => <span style={{ whiteSpace: "normal" }}>{r.text}{r.url && <> <a href={r.url} target="_blank" rel="noreferrer">Open</a></>}</span> }]} />
  </div>);
}

function Actions() {
  const d = useData();
  const [per, setPer] = useState("90");
  const [cat, setCat] = useState("");
  const flt = useFilter();
  const { data, loading, error } = useAsync(() => (d.api.exchangeEvents ? d.api.exchangeEvents({ kind: "action", from: per === "ahead" ? ist() : ist(-per) }) : []), [d.api, per]);
  const cats = useMemo(() => [...new Set((data || []).map((r) => r.cat))].sort(), [data]);
  const rows = useMemo(() => (data || []).map((r) => ({ ...r, info: actionInfo(r.cat, r.text) })), [data]);
  if (error) return <Empty>Corporate actions could not be loaded. Please try again.</Empty>;
  if (loading && !data) return <Loading what="corporate actions" />;
  const lately = ist(-370);
  const px = (r) => (r.d >= lately ? d.rowById.get(r.instrument_id)?.flat?.close : null); // an old dividend against today's price says nothing
  return (
    <DataTable title="Corporate Actions" exportName="india_corporate_actions" tableId="corp-actions" rows={rows.filter((r) => (!cat || r.cat === cat) && flt.pass(r, r.instrument_id))} rowKey={(r) => r.id} pageSize={100} initialSort={{ key: "d", dir: per === "ahead" ? "asc" : "desc" }}
      toolbar={<><Select label="Ex-date" value={per} onChange={(v) => setPer(v || "90")} options={[["ahead", "Coming up"], ["30", "Last 30 days and ahead"], ["90", "Last 90 days and ahead"], ["365", "Last 1 year and ahead"], ["1825", "Last 5 years and ahead"]].map(([value, label]) => ({ value, label }))} />
        <Select label="Kind" value={cat} onChange={(v) => setCat(v || "")} allowEmpty="All kinds" options={cats.map((c) => ({ value: c, label: c }))} />{flt.bar}</>}
      columns={[
        { key: "d", label: "Ex-date", w: 96, value: (r) => r.d }, { key: "s", label: "Stock", value: (r) => r.symbol, render: (r) => <Stock id={r.instrument_id} symbol={r.symbol} /> }, { key: "name", label: "Company", value: (r) => r.name }, capCol(d, (r) => r.instrument_id),
        { key: "cat", label: "Kind", value: (r) => r.cat, render: (r) => <Badge>{r.cat}</Badge> }, { key: "note", label: "What it means", value: (r) => r.info.note },
        { key: "y", label: "Dividend, % of latest price", num: true, value: (r) => (r.info.dividend && px(r) > 0 ? (100 * r.info.dividend) / px(r) : null), render: (r) => (r.info.dividend && px(r) > 0 ? `${((100 * r.info.dividend) / px(r)).toFixed(2)}%` : "—") },
        { key: "text", label: "As filed", w: 380, value: (r) => r.text, render: (r) => <span style={{ whiteSpace: "normal" }}>{r.text}</span> }]} />
  );
}
