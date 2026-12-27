// Mutual Funds, India: every open fund from AMFI's daily file with returns, category rank, assets and cost; categories; fund houses; side-by-side
// comparison and a SIP check on real past NAVs. Maths in engine/mutualFunds.js, returns in tas_mf_returns(). US and Global are still to come.
import { useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { usePersistent } from "../lib/storage.js";
import { PageHead, Seg, Select, Pct, Loading, Empty, Tabs } from "../components/ui.jsx";
import { DataTable } from "../components/DataTable.jsx";
import { TvChart } from "../components/TvChart.jsx";
import { FundHoldings, FundOverlap, WhoHolds } from "../components/FundHoldings.jsx";
import { FundUpload } from "../components/FundUpload.jsx";
import { isInhouse } from "../lib/audience.js";
import { UsFunds } from "../components/UsFunds.jsx";
import { MF_PERIODS, prepareFunds, categoryRanks, categoryTable, houseTable, adjustNav, compareGrowth, sipResult, rollingReturns, goalPlan } from "../../engine/mutualFunds.js";
import { localToday as today } from "../lib/today.js";

const cr = (v) => (v == null ? "—" : `₹${Math.round(v).toLocaleString("en-IN")} Cr`);
const COLORS = ["#16a34a", "#2563eb", "#d97706", "#9333ea", "#dc2626", "#0891b2"];
const GROUPS = ["Equity", "Debt", "Hybrid", "Index", "ETF", "Fund of Funds", "Goal Based", "Other"];
const label = (r) => `${r.title}${r.plan && !r.title.includes(r.plan) ? ` (${r.plan})` : ""}`;

export default function MutualFunds({ route }) {
  if (route.query.m && route.query.m !== "India") return <UsFunds world={route.query.m === "Global"} />;
  return <India />;
}

function India() {
  const d = useData();
  const { data, loading, error } = useAsync(() => (d.api.mfSchemes ? d.api.mfSchemes() : []), [d.api]);
  const [tab, setTab] = useState("funds");
  const [plan, setPlan] = usePersistent("mf.plan", "Direct");
  const [picked, setPicked] = usePersistent("mf.compare", []);
  const [open, setOpen] = useState(null);
  const all = useMemo(() => prepareFunds(data || [], today()), [data]);
  const funds = useMemo(() => all.filter((r) => r.opt === "Growth" || r.opt === "ETF"), [all]);
  const byCode = useMemo(() => new Map(funds.map((r) => [r.code, r])), [funds]);
  const chosen = picked.filter((c) => byCode.has(c));
  const toggle = (c) => setPicked(picked.includes(c) ? picked.filter((x) => x !== c) : [...chosen, c].slice(-6));
  const asOf = funds.reduce((m, r) => (r.nav_date > m ? r.nav_date : m), ""), period = all.find((r) => r.aum_period)?.aum_period;
  const total = useMemo(() => all.reduce((a, r) => a + (r.aum_cr || 0), 0), [all]);
  if (error) return <Empty>The fund list could not be loaded. Please try again.</Empty>;
  if (loading && !data) return <Loading what="Mutual funds" />;
  return (
    <div className="page">
      <PageHead title="India Mutual Funds" sub={`${funds.length.toLocaleString("en-IN")} growth plans and ETFs · NAV to ${asOf || "—"} · average assets ${period || "—"}: ${cr(total)}`} />
      <Tabs value={tab} onChange={(v) => { setTab(v); setOpen(null); }} tabs={[{ value: "funds", label: "All funds" }, { value: "cats", label: "Categories" }, { value: "houses", label: "Fund houses" }, { value: "who", label: "Who holds a stock" }, { value: "goal", label: "Goal planner" }, { value: "compare", label: `Compare (${chosen.length})` }, ...(isInhouse() ? [{ value: "add", label: "Add a holdings file" }] : [])]} />
      <div className="row wrap" style={{ gap: 10, margin: "10px 0" }}>
        {tab !== "houses" && tab !== "compare" && tab !== "goal" && tab !== "who" && tab !== "add" && <Seg value={plan} onChange={setPlan} options={[{ value: "Direct", label: "Direct plans" }, { value: "Regular", label: "Regular plans" }]} />}
      </div>
      {open && byCode.has(open) && <FundCard key={open} r={byCode.get(open)} funds={funds} onClose={() => setOpen(null)} inCompare={chosen.includes(open)} toggle={() => toggle(open)} />}
      {tab === "funds" && <Funds rows={funds} plan={plan} chosen={chosen} toggle={toggle} onOpen={setOpen} />}
      {tab === "cats" && <Categories rows={all.filter((r) => r.group)} funds={funds} plan={plan} />}
      {tab === "houses" && <Houses rows={all} period={period} />}
      {tab === "who" && <WhoHolds />}
      {tab === "add" && isInhouse() && <FundUpload />}
      {tab === "goal" && <Goal />}
      {tab === "compare" && <Compare rows={chosen.map((c) => byCode.get(c))} toggle={toggle} />}
      <p className="legend-note">Source: AMFI (daily NAV, scheme list, expense ratio, average assets for the quarter). Returns above one year are per year. NAVs are after costs and before tax. Funds that have closed are not listed, so past results of a category look better than they were. Past returns do not promise future returns.</p>
    </div>
  );
}

const P = (k, l) => ({ key: k, label: l, num: true, value: (r) => r[k], render: (r) => <Pct v={r[k]} d={2} /> });

function Funds({ rows, plan, chosen, toggle, onOpen }) {
  const [group, setGroup] = usePersistent("mf.group", "Equity");
  const [sub, setSub] = useState("");
  const [amc, setAmc] = useState("");
  const [q, setQ] = useState("");
  const [rankBy, setRankBy] = usePersistent("mf.rankBy", "r3y");
  const base = useMemo(() => rows.filter((r) => r.open && (r.group === "ETF" || r.plan === plan)), [rows, plan]);
  const ranks = useMemo(() => categoryRanks(base, rankBy), [base, rankBy]);
  const subs = useMemo(() => [...new Set(base.filter((r) => !group || r.group === group).map((r) => r.sub))].sort(), [base, group]);
  const amcs = useMemo(() => [...new Set(base.map((r) => r.amc))].sort(), [base]);
  const t = q.trim().toLowerCase();
  const list = useMemo(() => base.filter((r) => (t ? `${r.title} ${r.name} ${r.amc} ${r.isin || ""}`.toLowerCase().includes(t) : (!group || r.group === group) && (!sub || r.sub === sub)) && (!amc || r.amc === amc)), [base, group, sub, amc, t]);
  const rl = MF_PERIODS.find(([k]) => k === rankBy)?.[1];
  return (
    <DataTable title="Funds" tableId="mf-funds" exportName="mutual_funds" rows={list} rowKey={(r) => r.code} pageSize={100} initialSort={{ key: "fund_aum_cr", dir: "desc" }}
      toolbar={<>
        <Select label="Type" value={group} onChange={(v) => { setGroup(v || ""); setSub(""); }} allowEmpty="All types" options={GROUPS} />
        <Select label="Category" value={sub} onChange={(v) => setSub(v || "")} allowEmpty="All categories" options={subs} />
        <Select label="Fund house" value={amc} onChange={(v) => setAmc(v || "")} allowEmpty="All fund houses" options={amcs.map((s) => ({ value: s, label: s.replace(/ Mutual Fund$/, "") }))} />
        <Select label="Rank by" value={rankBy} onChange={setRankBy} options={MF_PERIODS.map(([value, l]) => ({ value, label: l }))} />
        <input placeholder="Search fund, house or ISIN" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 210 }} /></>}
      columns={[
        { key: "cmp", label: "Compare", value: () => null, export: false, render: (r) => <input type="checkbox" aria-label={`Compare ${r.title}`} checked={chosen.includes(r.code)} onChange={() => toggle(r.code)} /> },
        { key: "title", label: "Fund", w: 280, value: (r) => r.title, render: (r) => <button className="linklike" style={{ textAlign: "left" }} onClick={() => { onOpen(r.code); window.scrollTo({ top: 0, behavior: "smooth" }); }}>{r.title}</button> },
        { key: "amc", label: "Fund house", value: (r) => r.amc.replace(/ Mutual Fund$/, "") },
        { key: "sub", label: "Category", value: (r) => r.sub },
        { key: "fund_aum_cr", label: "Assets (₹ Cr)", num: true, value: (r) => r.fund_aum_cr, render: (r) => (r.fund_aum_cr == null ? "—" : Math.round(r.fund_aum_cr).toLocaleString("en-IN")) },
        { key: "ter", label: "Expense ratio", num: true, value: (r) => r.ter, render: (r) => (r.ter == null ? "—" : `${r.ter.toFixed(2)}%`) },
        { key: "nav", label: "NAV", num: true, value: (r) => r.nav, render: (r) => r.nav.toFixed(2) },
        { key: "rank", label: `Rank in category (${rl})`, num: true, value: (r) => ranks.get(r.code)?.rank ?? null, render: (r) => { const x = ranks.get(r.code); return x ? `${x.rank} of ${x.of}` : "—"; } },
        ...MF_PERIODS.map(([k, l]) => P(k, l)),
        { key: "vol1y", label: "Volatility 1Y", num: true, value: (r) => r.vol1y, render: (r) => (r.vol1y == null ? "—" : `${r.vol1y.toFixed(1)}%`) },
        P("dd1y", "Worst fall 1Y"),
        { key: "launch", label: "Started", value: (r) => r.launch || r.first_date },
      ]} />
  );
}

function Categories({ rows, funds, plan }) {
  const t = useMemo(() => { const m = categoryTable(rows, null), c = categoryTable(funds, plan), a = new Map(m.map((x) => [x.key, x.aum])); return c.map((x) => ({ ...x, aum: a.get(x.key) ?? x.aum })); }, [rows, funds, plan]);
  return <DataTable title="Middle return of each category" exportName="mf_categories" rows={t} rowKey={(r) => r.key} pageSize={100} initialSort={{ key: "aum", dir: "desc" }} columns={[
    { key: "group", label: "Type", value: (r) => r.group }, { key: "sub", label: "Category", value: (r) => r.sub }, { key: "funds", label: "Funds", num: true, value: (r) => r.funds },
    { key: "aum", label: "Assets (₹ Cr)", num: true, value: (r) => r.aum, render: (r) => (r.aum == null ? "—" : Math.round(r.aum).toLocaleString("en-IN")) }, ...MF_PERIODS.map(([k, l]) => P(k, l))]} />;
}

function Houses({ rows, period }) {
  const t = useMemo(() => houseTable(rows), [rows]);
  const M = (k, l) => ({ key: k, label: l, num: true, value: (r) => r[k], render: (r) => Math.round(r[k]).toLocaleString("en-IN") });
  return <DataTable title={`Fund houses by average assets, ${period || ""}`} exportName="mf_fund_houses" rows={t} rowKey={(r) => r.amc} pageSize={100} initialSort={{ key: "aum", dir: "desc" }} columns={[
    { key: "amc", label: "Fund house", value: (r) => r.amc }, M("aum", "Assets (₹ Cr)"), { key: "share", label: "Share of total", num: true, value: (r) => r.share, render: (r) => `${r.share.toFixed(1)}%` },
    { key: "funds", label: "Funds", num: true, value: (r) => r.funds }, M("Equity", "Equity (₹ Cr)"), M("Debt", "Debt (₹ Cr)"), M("Hybrid", "Hybrid (₹ Cr)"), M("ETF", "ETF (₹ Cr)")]} />;
}

function useNavs(codes) {
  const d = useData();
  return useAsync(async () => Promise.all(codes.map(async (c) => { const x = await d.api.mfNav(c); return { key: c, points: adjustNav(x.nav, x.splits) }; })), [codes.join(",")]);
}

function FundCard({ r, funds, onClose, inCompare, toggle }) {
  const { data, loading } = useNavs([r.code]);
  const pts = data?.[0]?.points || [];
  const peers = useMemo(() => funds.filter((x) => x.open && x.group === r.group && x.sub === r.sub && x.plan === r.plan), [funds, r]);
  const avg = useMemo(() => categoryTable(peers, null)[0], [peers]);
  const kv = [["Fund house", r.amc], ["Category", `${r.group}: ${r.sub}`], ["Plan", r.plan || (r.is_etf ? "ETF" : "—")], ["NAV", `₹${r.nav.toFixed(4)} on ${r.nav_date}`], ["Assets", `${cr(r.fund_aum_cr)}${r.aum_period ? ` (average, ${r.aum_period})` : ""}`],
    ["Expense ratio", r.ter == null ? "—" : `${r.ter.toFixed(2)}% on ${r.ter_date}`], ["Started", r.launch || r.first_date || "—"], ["ISIN", r.isin || "—"], ["Smallest first investment", r.min_amt ? (/^\d+$/.test(r.min_amt) ? `₹${(+r.min_amt).toLocaleString("en-IN")}` : r.min_amt) : "—"]];
  return (
    <div className="card">
      <div className="row wrap" style={{ justifyContent: "space-between" }}><h3>{label(r)}</h3><div className="row"><button className="btn sm" onClick={toggle}>{inCompare ? "Remove from compare" : "Add to compare"}</button><button className="btn sm" onClick={onClose}>Close</button></div></div>
      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 14 }}>
        <table className="tbl"><tbody>{kv.map(([k, v]) => <tr key={k}><td className="muted">{k}</td><td style={{ whiteSpace: "normal" }}>{v}</td></tr>)}</tbody></table>
        <table className="tbl"><thead><tr><th>Period</th><th className="num">Fund</th><th className="num">Category middle</th></tr></thead><tbody>{MF_PERIODS.map(([k, l]) => <tr key={k}><td>{l}</td><td className="num"><Pct v={r[k]} d={2} /></td><td className="num"><Pct v={avg?.[k]} d={2} /></td></tr>)}</tbody></table>
        <Sip pts={pts} />
        <Rolling lines={[{ name: null, pts }]} />
      </div>
      {loading ? <Loading what="NAV history" /> : pts.length > 1 && <TvChart height={260} title={r.title} series={[{ id: "nav", type: "line", options: { color: "var(--ink)", lineWidth: 2, title: "NAV" }, data: pts.map((p) => ({ time: p.d, value: p.nav })) }]} />}
      <FundHoldings r={r} />
      <div className="small muted">NAV history is daily for the last year and month-end before that.</div>
    </div>
  );
}

function Sip({ pts }) {
  const [amt, setAmt] = usePersistent("mf.sip", 5000);
  const rows = [12, 36, 60, 120].map((m) => [m, sipResult(pts, +amt || 0, m)]);
  return (
    <div><b className="small">If you had invested every month</b>
      <div className="row" style={{ margin: "6px 0" }}><label className="lbl-ctl">Amount (₹)<input type="number" min="100" step="500" value={amt} onChange={(e) => setAmt(e.target.value)} style={{ width: 110 }} /></label></div>
      <table className="tbl"><thead><tr><th>Period</th><th className="num">Invested</th><th className="num">Worth now</th><th className="num">Return a year</th></tr></thead>
        <tbody>{rows.map(([m, s]) => <tr key={m}><td>{m / 12} {m === 12 ? "year" : "years"}</td><td className="num">{s ? `₹${Math.round(s.invested).toLocaleString("en-IN")}` : "—"}</td><td className="num">{s ? `₹${Math.round(s.value).toLocaleString("en-IN")}` : "—"}</td><td className="num">{s?.xirr != null ? <Pct v={s.xirr * 100} d={2} /> : "—"}</td></tr>)}</tbody></table>
      <div className="small muted">Before tax and exit load, on past NAVs.</div></div>
  );
}

/** Every start month, not just the one that ends today: the worst, middle and best result of holding for 1, 3 and 5 years. */
function Rolling({ lines }) {
  const p = (x) => <Pct v={x} d={1} />;
  return (
    <div><b className="small">Whenever you had started</b><div style={{ overflowX: "auto" }}>
      <table className="tbl" style={{ marginTop: 6 }}><thead><tr>{lines.length > 1 && <th>Fund</th>}<th>Held for</th><th className="num">Worst</th><th className="num">Middle</th><th className="num">Best</th><th className="num">Made money</th></tr></thead>
        <tbody>{lines.flatMap((l) => [1, 3, 5].map((y) => { const r = rollingReturns(l.pts, y); return <tr key={`${l.name}${y}`}>{lines.length > 1 && <td>{y === 1 ? l.name : ""}</td>}<td>{y} {y === 1 ? "year" : "years"}</td>{r ? <><td className="num" title={`Ending ${r.worst.to}`}>{p(r.worst.r)}</td><td className="num">{p(r.middle)}</td><td className="num" title={`Ending ${r.best.to}`}>{p(r.best.r)}</td><td className="num" title={`${r.windows} start months`}>{Math.round(r.positive)}%</td></> : <td colSpan={4} className="muted small">Not enough history</td>}</tr>; }))}</tbody></table></div>
      <div className="small muted">Return a year for every start month held. Past results only.</div></div>
  );
}

function Goal() {
  const [g, setG] = usePersistent("mf.goal", { target: 5000000, years: 10, rate: 10, saved: 0, inflation: 5 });
  const r = goalPlan({ target: +g.target, years: +g.years, rate: +g.rate, saved: +g.saved || 0, inflation: +g.inflation || 0 });
  const rs = (v) => `₹${Math.round(v).toLocaleString("en-IN")}`;
  const box = (k, l, step) => <label className="lbl-ctl">{l}<input type="number" min="0" step={step} value={g[k]} onChange={(e) => setG({ ...g, [k]: e.target.value })} style={{ width: 130 }} /></label>;
  return (
    <div className="card stack"><h3>How Much to Put Aside Every Month</h3>
      <div className="row wrap" style={{ gap: 12 }}>{box("target", "What it costs today (₹)", 100000)}{box("years", "Years from now", 1)}{box("saved", "Already saved (₹)", 10000)}{box("rate", "Return you assume (% a year)", 0.5)}{box("inflation", "Prices rise by (% a year)", 0.5)}</div>
      {!r ? <Empty>Fill in the amount and the years.</Empty> : <>
        <div className="kpis"><div className="kpi"><div className="l">Every month</div><div className="v">{rs(r.monthly)}</div></div><div className="kpi"><div className="l">You will need</div><div className="v">{rs(r.need)}</div></div><div className="kpi"><div className="l">You put in, in total</div><div className="v">{rs(r.paid)}</div></div></div>
        <table className="tbl" style={{ maxWidth: 520 }}><thead><tr><th>If the return is</th><th className="num">Every month</th></tr></thead><tbody>{[-4, -2, 0, 2].map((k) => +g.rate + k).filter((x) => x >= 0).map((x) => { const y = goalPlan({ target: +g.target, years: +g.years, rate: x, saved: +g.saved || 0, inflation: +g.inflation || 0 }); return <tr key={x}><td>{x}% a year{x === +g.rate ? " (your figure)" : ""}</td><td className="num">{rs(y.monthly)}</td></tr>; })}</tbody></table></>}
      <div className="small muted">Arithmetic on the return you typed, before tax and costs. Real returns go up and down every year and can be lower; nothing here is a promise or advice.</div>
    </div>
  );
}

function Compare({ rows, toggle }) {
  const { data, loading } = useNavs(rows.map((r) => r.code));
  const [yrs, setYrs] = useState("5");
  const from = yrs === "all" ? null : new Date(Date.UTC(new Date().getUTCFullYear() - +yrs, new Date().getUTCMonth(), new Date().getUTCDate())).toISOString().slice(0, 10);
  const g = useMemo(() => compareGrowth(data || [], from), [data, from]);
  if (!rows.length) return <Empty>Tick up to six funds in the "All funds" tab to compare them here.</Empty>;
  const name = (c) => rows.find((r) => r.code === c)?.title || "";
  const line = [["Fund house", (r) => r.amc.replace(/ Mutual Fund$/, "")], ["Category", (r) => r.sub], ["Assets", (r) => cr(r.fund_aum_cr)], ["Expense ratio", (r) => (r.ter == null ? "—" : `${r.ter.toFixed(2)}%`)],
    ...MF_PERIODS.map(([k, l]) => [l, (r) => <Pct v={r[k]} d={2} />]), ["Volatility 1Y", (r) => (r.vol1y == null ? "—" : `${r.vol1y.toFixed(1)}%`)], ["Worst fall 1Y", (r) => <Pct v={r.dd1y} d={1} />]];
  return (
    <>
      <div className="card"><div className="row wrap" style={{ justifyContent: "space-between" }}><h3>Growth of ₹100{g.start ? ` since ${g.start}` : ""}</h3><Seg value={yrs} onChange={setYrs} options={["1", "3", "5", "10"].map((v) => ({ value: v, label: `${v}Y` })).concat({ value: "all", label: "All" })} /></div>
        {loading ? <Loading what="NAV history" /> : <TvChart height={340} series={g.lines.map((l, i) => ({ id: String(l.key), type: "line", options: { color: COLORS[i % COLORS.length], lineWidth: 2, title: name(l.key).slice(0, 28) }, data: l.points.map((p) => ({ time: p.d, value: p.v })) }))} />}
        <div className="small muted">Starts on the first day every chosen fund has a NAV.</div></div>
      {!loading && data?.length > 0 && <div className="card"><h3>Rolling Returns</h3><Rolling lines={data.map((x) => ({ name: name(x.key), pts: x.points }))} /></div>}
      <FundOverlap rows={rows} />
      <div className="card" style={{ overflowX: "auto" }}><h3>Side by side</h3>
        <table className="tbl"><thead><tr><th />{rows.map((r, i) => <th key={r.code} style={{ color: COLORS[i % COLORS.length], minWidth: 150 }}>{label(r)} <button className="btn xs" aria-label={`Remove ${r.title}`} onClick={() => toggle(r.code)}>✕</button></th>)}</tr></thead>
          <tbody>{line.map(([l, f]) => <tr key={l}><td className="muted">{l}</td>{rows.map((r) => <td key={r.code} className="num">{f(r)}</td>)}</tr>)}</tbody></table></div>
    </>
  );
}
