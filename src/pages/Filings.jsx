// Company Filings and Big Deals (India): special situations, filings of the stocks on my watchlists, every filing, and bulk / block deals with the
// names I follow. NSE's public announcements and deal files, filled by pg_cron (tas_filing_tick). Facts as filed; nothing here is a recommendation.
import { useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { usePersistent, uid } from "../lib/storage.js";
import { PageHead, Select, Loading, Empty, Tabs, StockLink, Check } from "../components/ui.jsx";
import { DataTable } from "../components/DataTable.jsx";
import { PeopleChanges } from "../components/PeopleChanges.jsx";
import { InsiderTrades } from "../components/InsiderTrades.jsx";
import { Ideas } from "../components/Ideas.jsx";
import { FilingSearch, ReportReader } from "../components/FilingSearch.jsx";
import { Orders } from "../components/Orders.jsx";
import { api, SERVER_ON } from "../lib/server.js";
import { InvestorStakes } from "../components/InvestorStakes.jsx";
import { navigate } from "../lib/router.js";
import { dealsByStock, followedDeals } from "../../engine/deals.js";
import { impactOf, isCapex } from "../../engine/filingRank.js";

const SPECIAL = ["Buyback", "Open offer", "Large holding change", "Delisting", "Merger / demerger", "Insolvency", "New shares / fund raising", "Bonus / split", "Acquisition", "Sale / closure"];
const OTHER = ["Order won", "Business update", "Results / board meeting", "Dividend / record date", "Credit rating", "Risk / legal", "Investor meet / press", "Management change", "Other"];
const TABS = [{ value: "special", label: "Special situations" }, { value: "search", label: "Search inside filings" }, { value: "reports", label: "Annual reports" }, { value: "capex", label: "New capacity" }, { value: "orders", label: "Orders won" }, { value: "mine", label: "My watchlists" }, { value: "people", label: "Auditor and board changes" }, { value: "insider", label: "Insider trades" }, { value: "ideas", label: "Ideas" }, { value: "all", label: "All filings" }, { value: "deals", label: "Bulk & block deals" }, { value: "stakes", label: "Investor stakes" }];
const ago = (n) => new Date(Date.now() + 5.5 * 3600_000 - n * 86400_000).toISOString().slice(0, 10);

export default function Filings({ route }) {
  const tab = TABS.some((t) => t.value === route.query.tab) ? route.query.tab : "special";
  return (
    <div className="page">
      <PageHead title="Company Filings & Big Deals" sub="What Indian listed companies told the exchange, sorted by kind, and who bought or sold large blocks of shares." />
      <Tabs value={tab} onChange={(v) => navigate("filings", { tab: v })} tabs={TABS} />
      <div style={{ marginTop: 10 }}>{tab === "search" ? <FilingSearch cats={[...SPECIAL, ...OTHER]} /> : tab === "reports" ? <ReportReader /> : tab === "deals" ? <Deals /> : tab === "stakes" ? <InvestorStakes /> : tab === "insider" ? <InsiderTrades /> : tab === "ideas" ? <Ideas /> : tab === "people" ? <PeopleChanges /> : tab === "orders" ? <Orders /> : <FilingList key={tab} mode={tab} />}</div>
      <p className="legend-note">Source: NSE corporate announcements (main board and SME) and NSE bulk / block deal reports, and the shareholding pattern each company files every quarter. Companies listed only on BSE are not covered. The kind is read from the company's own words by fixed rules, so check the document before relying on it. Impact says how rare or large an event is, not whether it is good or bad: High for buybacks, open offers, mergers, delistings, insolvency, downgrades and amounts of 5% or more of market value. The amount is the largest one written in the filing's text; most filings give it only inside the document.</p>
    </div>
  );
}

const TONE = { High: "r", Medium: "a", Low: "" };
const Stock = ({ r }) => { const d = useData(), s = d.secById.get(r.instrument_id); return s ? <StockLink sec={s} /> : <span>{r.symbol}</span>; };

/** One plain sentence about a filing, written by AI on request and then shared by everybody. */
function OneLine({ id, line }) {
  const [s, setS] = useState(line ? { line } : null);
  if (s?.line) return <div style={{ marginTop: 4 }}><b>{s.line}</b> <span className="small muted">Written by AI</span></div>;
  return <div><button className="btn sm ghost" disabled={s === "busy"} onClick={async () => { setS("busy"); try { setS(await api("POST", "/api/filing-line", { id })); } catch (e) { setS({ err: e.message }); } }}>{s === "busy" ? "Reading…" : "In one line"}</button>{s?.err && <span className="small neg"> {s.err}</span>}</div>;
}
function FilingList({ mode }) {
  const d = useData();
  const [wls] = usePersistent("watchlists", {});
  const [days, setDays] = useState(mode === "all" ? 2 : mode === "capex" ? 90 : 30);
  const [cat, setCat] = useState("");
  const [wl, setWl] = useState("");
  const [q, setQ] = useState("");
  const [imp, setImp] = useState("");
  const lists = Object.entries(wls || {});
  const ids = useMemo(() => [...new Set(lists.filter(([k]) => !wl || k === wl).flatMap(([, l]) => l.ids || []).map(String))].filter((id) => d.secById.get(id)?.country === "India"), [wls, wl, d.secById]); // eslint-disable-line react-hooks/exhaustive-deps
  const cats = mode === "special" ? SPECIAL : [...SPECIAL, ...OTHER];
  const { data, loading, error } = useAsync(() => (d.api.filings ? d.api.filings({ since: ago(days), cats: cat ? [cat] : mode === "special" ? SPECIAL : mode === "capex" ? ["Business update", "Acquisition", "Investor meet / press", "Other"] : null, ids: mode === "mine" ? ids : null }) : []), [d.api, days, cat, mode, mode === "mine" ? ids.join() : ""]);
  const t = q.trim().toLowerCase();
  const read = useMemo(() => (data || []).filter((r) => mode !== "capex" || isCapex(r.text)).map((r) => { const cap = d.secById.get(r.instrument_id)?.capLocal; const x = impactOf(r, cap ? cap / 1e7 : null); return { ...r, cat: x.cat, imp: x }; }), [data, mode, d.secById]);
  const rows = read.filter((r) => (!imp || r.imp.level === imp) && (!t || `${r.symbol} ${r.name} ${r.text} ${r.ai_line || ""}`.toLowerCase().includes(t)));
  if (mode === "mine" && !ids.length) return <Empty>No Indian stocks on your watchlists yet. Add some on the Watchlists page and their filings will show here.</Empty>;
  if (error) return <Empty>Filings could not be loaded. Please try again.</Empty>;
  return (
    <DataTable title={mode === "special" ? "Special Situations" : mode === "capex" ? "New Plants and Capacity" : mode === "mine" ? "Filings of My Stocks" : "All Filings"} tableId="filings" exportName="filings" rows={rows} rowKey={(r) => r.id} pageSize={50} initialSort={{ key: "at", dir: "desc" }} maxHeight={900}
      toolbar={<>
        <Select label="Period" value={String(days)} onChange={(v) => setDays(+v)} options={(mode === "all" ? [1, 2, 7] : [7, 30, 90]).map((n) => ({ value: String(n), label: n === 1 ? "Since yesterday" : `Last ${n} days` }))} />
        <Select label="Impact" value={imp} onChange={(v) => setImp(v || "")} allowEmpty="Any" options={["High", "Medium", "Low"].map((v) => ({ value: v, label: v }))} />
        <Select label="Kind" value={cat} onChange={(v) => setCat(v || "")} allowEmpty="All kinds" options={cats.map((c) => ({ value: c, label: c }))} />
        {mode === "mine" && <Select label="Watchlist" value={wl} onChange={(v) => setWl(v || "")} allowEmpty="All my lists" options={lists.map(([k, l]) => ({ value: k, label: l.name }))} />}
        <input placeholder="Search company or words" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 200 }} />{loading && <span className="small muted">Loading…</span>}</>}
      columns={[
        { key: "at", label: "Date and time", w: 110, value: (r) => r.at, render: (r) => <span style={{ whiteSpace: "normal" }}>{r.at.slice(0, 10)}<br /><span className="muted">{r.at.slice(11, 16)}</span></span> },
        { key: "stock", label: "Stock", value: (r) => r.symbol, render: (r) => <Stock r={r} /> },
        { key: "name", label: "Company", value: (r) => r.name }, { key: "cat", label: "Kind", value: (r) => r.cat, render: (r) => <span className="badge">{r.cat}</span> },
        { key: "imp", label: "Impact", value: (r) => ({ High: 3, Medium: 2, Low: 1 })[r.imp.level], render: (r) => <span className={`badge ${TONE[r.imp.level]}`} title={r.imp.why}>{r.imp.level}</span> },
        { key: "val", label: "Amount named (₹ Cr)", num: true, value: (r) => r.imp.value, render: (r) => (r.imp.value == null ? "" : <span title={r.imp.share != null ? `${(r.imp.share * 100).toFixed(1)}% of the company's market value` : ""}>{r.imp.value.toLocaleString("en-IN")}</span>) },
        { key: "text", label: "What was filed", w: 460, value: (r) => r.text, render: (r) => <span style={{ whiteSpace: "normal" }}>{r.ai_line && <OneLine id={r.id} line={r.ai_line} />}<span className={r.ai_line ? "small muted" : ""}>{r.text}</span>{!r.ai_line && SERVER_ON && r.url && <OneLine id={r.id} />}</span> },
        { key: "url", label: "Document", value: (r) => r.url || "", render: (r) => (r.url ? <a href={r.url} target="_blank" rel="noreferrer">Open</a> : "—") }]} />
  );
}

function Deals() {
  const d = useData();
  const [days, setDays] = useState(7);
  const [net, setNet] = useState(true);
  const [names0, setNames] = usePersistent("deals.follow", []);
  const names = Array.isArray(names0) ? names0 : [];
  const [add, setAdd] = useState("");
  const [rules0, setRules] = usePersistent("alerts.rules", []);
  const rules = Array.isArray(rules0) ? rules0 : [], dealRule = rules.find((r) => r.kind === "deals");
  const setDealAlert = (v) => setRules(dealRule ? rules.map((r) => (r === dealRule ? { ...r, enabled: v } : r)) : [...rules, { id: uid(), kind: "deals", name: "Deals by names I follow", enabled: v, createdAt: new Date().toISOString() }]);
  const { data, loading, error } = useAsync(() => (d.api.deals ? d.api.deals(ago(days)) : []), [d.api, days]);
  const deals = useMemo(() => data || [], [data]);
  const byStock = useMemo(() => dealsByStock(deals, { net }), [deals, net]);
  const mine = useMemo(() => followedDeals(deals, names), [deals, names0]); // eslint-disable-line react-hooks/exhaustive-deps
  if (error) return <Empty>Deals could not be loaded. Please try again.</Empty>;
  if (loading && !data) return <Loading what="Deals" />;
  const n2 = (v) => v.toLocaleString("en-IN", { maximumFractionDigits: 2 });
  const M = (k, l) => ({ key: k, label: l, num: true, value: (r) => r[k], render: (r) => n2(r[k]) });
  const dealCols = [{ key: "d", label: "Date", value: (r) => r.d }, { key: "stock", label: "Stock", value: (r) => r.symbol, render: (r) => <Stock r={r} /> }, { key: "name", label: "Company", value: (r) => r.name }, { key: "client", label: "Name in the report", w: 260, value: (r) => r.client },
    { key: "side", label: "Bought / sold", value: (r) => r.side, render: (r) => <span className={r.side === "BUY" ? "pos" : "neg"}>{r.side === "BUY" ? "Bought" : "Sold"}</span> }, M("qty", "Shares"), M("price", "Price (₹)"), M("value_cr", "Value (₹ Cr)"), { key: "kind", label: "Deal", value: (r) => r.kind }];
  return (
    <div className="stack">
      <div className="row wrap" style={{ gap: 10 }}>
        <Select label="Period" value={String(days)} onChange={(v) => setDays(+v)} options={[1, 7, 30, 90, 365].map((n) => ({ value: String(n), label: n === 1 ? "Since yesterday" : n === 365 ? "Last 1 year" : `Last ${n} days` }))} />
        <Check checked={net} onChange={setNet}>Leave out names that bought and sold about the same amount on the day</Check>
      </div>
      <div className="card stack" style={{ gap: 8 }}><b>Names I Follow</b>
        <form className="row wrap" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); const v = add.trim(); if (v && !names.includes(v)) setNames([...names, v]); setAdd(""); }}><input placeholder="Investor or fund, as named in deals" value={add} onChange={(e) => setAdd(e.target.value)} style={{ width: 260 }} /><button className="btn sm primary" disabled={!add.trim()}>Follow</button>
          {names.map((n) => <span key={n} className="chip">{n} <button type="button" className="btn sm ghost" aria-label={`Stop following ${n}`} onClick={() => setNames(names.filter((x) => x !== n))}>✕</button></span>)}</form>
        {names.length > 0 && <Check checked={!!dealRule && dealRule.enabled !== false} onChange={setDealAlert}>Send me an alert when one of these names shows up in a bulk or block deal</Check>}
        {names.length > 0 && (mine.length ? <DataTable title="Their Deals" exportName="followed_deals" tableId="deals" rows={mine} rowKey={(r) => r.id} pageSize={25} initialSort={{ key: "d", dir: "desc" }} columns={dealCols} /> : <span className="small muted">No deals by these names in this period.</span>)}
      </div>
      <DataTable title="Stocks With the Most Buying" exportName="deals_by_stock" tableId="deals-stock" rows={byStock} rowKey={(r) => r.symbol} pageSize={25} initialSort={{ key: "net", dir: "desc" }} columns={[
        { key: "stock", label: "Stock", value: (r) => r.symbol, render: (r) => <Stock r={r} /> }, { key: "name", label: "Company", value: (r) => r.name }, M("net", "Bought minus sold (₹ Cr)"), M("buy", "Bought (₹ Cr)"), M("sell", "Sold (₹ Cr)"), M("buyers", "Buyers"), M("sellers", "Sellers"), { key: "last", label: "Last deal", value: (r) => r.last }]} />
      <DataTable title="Every Deal" exportName="deals" tableId="deals" rows={deals} rowKey={(r) => r.id} pageSize={50} initialSort={{ key: "d", dir: "desc" }} columns={dealCols} />
      <p className="legend-note">A bulk deal is one client trading more than 0.5% of a company's shares in a day; a block deal is a single large trade in a special window. Both sides are usually reported, so the same shares can appear once as bought and once as sold.</p>
    </div>
  );
}
