// RS GloLoc Umbrella Strategy, seven sub-strategies (Shankar Sir's RSGL-DB-V1.2-24DEC2026; names and order from RSGL_STRATEGIES only). Every number comes from engine/rsGloLoc.js, run on the TA server.
import { useState } from "react";
import { PageHead, Select, Loading, ErrorBox } from "../components/ui.jsx";
import { DataTable } from "../components/DataTable.jsx";
import { TvChart } from "../components/TvChart.jsx";
import { useAsync } from "../lib/useAsync.js";
import { usePersistent } from "../lib/storage.js";
import { api, SERVER_ON } from "../lib/server.js";
import { useAccount } from "../components/Account.jsx";
import { RSGL_STRATEGIES, RSGL_INDUSTRIES, RSGL_UMBRELLA, rsglStrategy } from "../../engine/rsGloLoc.js";

const pc = (v, d = 2) => (v == null ? "—" : `${(v * 100).toFixed(d)}%`);
const nf = (v, d = 2) => (v == null ? "—" : v.toFixed(d));
const COLOR = { Strong: "#15803d", Watch: "#b45309", Out: "#6b7280" };
const N = (key, label, f) => ({ key, label, num: true, value: (r) => r[key], render: (r) => f(r[key]) });

export default function RsGloLoc() {
  const [key, setKey] = usePersistent("rsgl.strategy", RSGL_STRATEGIES[0].key);
  const st = rsglStrategy(key) || RSGL_STRATEGIES[0];
  return (
    <div>
      <PageHead title={RSGL_UMBRELLA} sub="Seven sub-strategies: international (RS Glo) 1 to 5, India (RS Loc) 6 and 7. SWWS = Stocks Within Winning Sectors: top 3 stocks of each winning sector, no sector ETFs. Rules of RSGL-DB-V1.2-24DEC2026.">
        <Select value={st.key} onChange={setKey} options={[...RSGL_STRATEGIES.map((s) => ({ value: s.key, label: `${s.no}. ${s.name}` })), ...RSGL_INDUSTRIES.map((s) => ({ value: s.key, label: s.name }))]} label="Strategy" />
      </PageHead>
      <DataTable title="The Seven Sub-Strategies" exportName="rs_gloloc_sub_strategies" tableId="rsgloloc-list" rows={RSGL_STRATEGIES} rowKey={(r) => r.key} pageSize={10}
        columns={[
          { key: "no", label: "No.", num: true, value: (r) => r.no },
          { key: "name", label: "Sub-strategy", value: (r) => r.name, render: (r) => <button className="linklike" onClick={() => setKey(r.key)} data-nohelp>{r.key === st.key ? <b>{r.name}</b> : r.name}</button> },
          { key: "holds", label: "What it holds", value: (r) => r.holds },
          N("target", "Net return a year in the specification", pc),
        ]} />
      <h2 data-nohelp style={{ margin: "14px 0 10px", fontSize: "calc(18px * var(--fs, 1))" }}>{st.name}</h2>
      {!SERVER_ON ? <div className="note">This page needs the Technical Analysis server.</div> : st.layer === 2 ? <LayerTwo st={st} /> : <LayerOne key={st.key} st={st} />}
    </div>
  );
}

/** How many rows of Sir's golden file today's calculation reproduces. */
function GoldenNote({ g, layer }) {
  if (!g) return null;
  const of = (n) => `${n} of ${g.rows}`;
  return <div className="note"><b>Check against the golden file.</b> {layer === 1
    ? `Same state on ${of(g.state)} rows; state, alert, LT tag and weeks all the same on ${of(g.signal)}; score within 0.01 on ${of(g.score)}.`
    : `Same stock in the same sector on ${of(g.picked)} rows (${g.dates} dates); tier, states, floor flag and overlap also the same on ${of(g.signal)}; weight on ${of(g.weight)}; score within 0.01 on ${of(g.score)}.`}</div>;
}

/** In-house admins load the weekly history files (6.1, 6.2, 6.3), one ZIP or one CSV. */
function BaseUpload() {
  const { me } = useAccount(), [s, setS] = useState(null);
  if (!me?.isAdmin && me?.role !== "admin") return null;
  const send = async (f) => {
    if (!f) return; setS("Reading the file…");
    try {
      const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1]); r.onerror = no; r.readAsDataURL(f); });
      const out = await api("POST", "/api/rsgloloc/base", { data });
      setS(`Loaded: ${out.loaded.map((x) => `${x.scope.replace("|", " ")} (${x.groups} groups, ${x.weeks} weeks to ${x.to})`).join("; ")}. Reload the page to see it.`);
    } catch (e) { setS(e.message); }
  };
  return <div className="row wrap small" style={{ gap: 10, margin: "0 0 12px" }}><label className="btn sm">Load weekly history files<input type="file" accept=".zip,.csv" hidden onChange={(e) => send(e.target.files[0])} /></label>{s && <span>{s}</span>}</div>;
}

const TIER = { 1: "Dual-Strong", 2: "Strong + Watch", 3: "Single-Strong", 4: "Watch", 5: "Fallback" };
const short = (t) => t.replace(/\.NS$/, "");
const stateBadge = (v) => <span className="badge" style={{ background: COLOR[v], color: "#fff" }}>{v}</span>;

function LayerTwo({ st }) {
  const { loading, data: d, error } = useAsync(() => api("GET", `/api/rsgloloc?s=${st.key}`), [st.key]);
  const [wk, setWk] = useState(null);
  if (error) return <ErrorBox error={error} />;
  if (loading || !d) return <Loading what="RS GloLoc" />;
  const week = d.weeks.find((w) => w.date === wk) || d.weeks[0], p = d.perf, prev = d.weeks[d.weeks.indexOf(week) + 1];
  const held = (w) => [...new Map((w?.rows || []).map((r) => [r.ticker, r])).values()], now = held(week), before = new Set(held(prev).map((r) => r.ticker)), after = new Set(now.map((r) => r.ticker));
  const kpi = (label, value, note) => <div className="kpi"><div className="l">{label}</div><div className="v">{value}</div>{note && <div className="small">{note}</div>}</div>;
  return (
    <>
      <div className="kpis" style={{ marginBottom: 12 }}>
        {kpi("Net return a year", pc(p.cagr), `${d.curve.dates[0]} to ${d.asOf}, after 0.30% cost`)}
        {kpi("Target in the specification", pc(d.target), `difference ${((p.cagr - d.target) * 100).toFixed(2)} points`)}
        {kpi("Worst fall", pc(p.maxDrawdown, 1), `volatility ${pc(p.vol, 1)} a year`)}
        {kpi("Stocks held this week", String(now.length), prev ? `${now.filter((r) => !before.has(r.ticker)).length} in, ${[...before].filter((t) => !after.has(t)).length} out since ${prev.date}` : "")}
      </div>
      <GoldenNote g={d.golden} layer={2} />
      <div className="note">100% stocks, 0% sector ETFs: the top 3 stocks of every winning sector, rebuilt each week. Prices are adjusted for dividends ({d.prices}). This is a back-test on today's stock lists, so companies that failed or left are not in it; it is not a forecast.{d.missing.length > 0 && ` No usable prices, left out: ${d.missing.map(short).join(", ")}.`}{d.ownPrices?.length > 0 && ` Exchange prices adjusted for splits and bonuses, without dividends: ${d.ownPrices.map(short).join(", ")}.`}</div>
      <DataTable title={`Stocks for the week of ${week.date}`} exportName={`rsgloloc_${st.key}_${week.date}`} tableId="rsgloloc-stocks" rows={week.rows} rowKey={(r) => r.sector + r.ticker} pageSize={100} initialSort={{ key: "weight", dir: "desc" }}
        toolbar={<Select value={week.date} onChange={setWk} options={d.weeks.map((w) => w.date)} label="Week" />}
        columns={[
          { key: "ticker", label: "Stock", value: (r) => short(r.ticker), render: (r) => <b>{short(r.ticker)}{prev && !before.has(r.ticker) ? <span className="badge" style={{ marginLeft: 6 }}>new</span> : null}</b> },
          { key: "sector", label: "Sector", value: (r) => r.sector },
          N("weight", "Portfolio weight", pc),
          { key: "tier", label: "Tier", num: true, value: (r) => r.tier, render: (r) => `${r.tier} ${TIER[r.tier]}` },
          { key: "mkt", label: "Against the market", value: (r) => r.mkt, render: (r) => stateBadge(r.mkt) },
          { key: "sec", label: "Against its sector", value: (r) => r.sec, render: (r) => stateBadge(r.sec) },
          N("comp", "Combined score", nf), N("g2m", "Score vs market", nf), N("g2s", "Score vs sector", nf), N("slice", "Weight in this sector", pc),
          N("overlap", "Sectors holding it", (v) => v),
          { key: "relaxed", label: "Traded-value limit", value: (r) => (r.relaxed ? "relaxed" : "met") },
        ]} />
      <div className="card"><div className="h3">Growth of 100 after cost (log scale), against {d.bench}</div>
        <TvChart height={320} logScale series={[
          { id: "net", type: "line", options: { color: "var(--ink)", lineWidth: 2, title: "Strategy" }, data: d.curve.dates.map((t, i) => ({ time: t, value: d.curve.net[i] })) },
          { id: "bench", type: "line", options: { color: "#6b7280", lineWidth: 1, title: d.bench }, data: d.curve.dates.map((t, i) => ({ time: t, value: d.curve.bench[i] })).filter((x) => x.value != null) }]} /></div>
    </>
  );
}

function LayerOne({ st }) {
  const { loading, data: d, error } = useAsync(() => api("GET", `/api/rsgloloc?s=${st.key}`), [st.key]);
  const [wk, setWk] = useState(null);
  if (error) return <ErrorBox error={error} />;
  if (loading || !d) return <Loading what="RS GloLoc" />;
  const week = d.weeks.find((w) => w.date === wk) || d.weeks[0], p = d.perf;
  const kpi = (label, value, note) => <div className="kpi"><div className="l">{label}</div><div className="v">{value}</div>{note && <div className="small">{note}</div>}</div>;
  return (
    <>
      <div className="kpis" style={{ marginBottom: 12 }}>
        {kpi("Net return a year", pc(p.cagr), `${d.curve.dates[0]} to ${d.asOf}, after 0.30% cost`)}
        {d.target != null ? kpi("Target in the specification", pc(d.target), `ours to ${d.targetTo}, its last week: ${pc(d.atTarget ?? p.cagr)}`) : kpi("Target in the specification", "—", "none given for industries")}
        {kpi("Worst fall", pc(p.maxDrawdown, 1), `volatility ${pc(p.vol, 1)} a year`)}
        {kpi("In the portfolio now", String(d.weeks[0].rows.filter((r) => r.weight > 0).length), `of ${d.weeks[0].rows.length} groups`)}
      </div>
      <GoldenNote g={d.golden} layer={1} />
      {d.target != null && <div className="note">{d.baseAt ? "The history up to December 2026 is Shankar Sir's own weekly files; our weeks follow after it, so the past no longer moves." : "XRayDar recalculates its weekly history every night, so the past moves a little until Shankar Sir's weekly files are loaded."} In the first 15 weeks of 2010, before any signal can exist, the back-test holds all rated groups equally. This is a back-test on today's group membership, not a forecast.</div>}
      <BaseUpload />
      <DataTable title={`Week of ${week.date}`} exportName={`rsgloloc_${st.key}_${week.date}`} tableId="rsgloloc" rows={week.rows} rowKey={(r) => r.group} pageSize={100} initialSort={{ key: "g2_ema2", dir: "desc" }}
        toolbar={<Select value={week.date} onChange={setWk} options={d.weeks.map((w) => w.date)} label="Week" />}
        columns={[
          { key: "group", label: "Group", value: (r) => r.group },
          N("g2_ema2", "G2 score (2-week EMA)", nf),
          { key: "state", label: "State", value: (r) => r.state, render: (r) => <span className="badge" style={{ background: COLOR[r.state], color: "#fff" }}>{r.state}</span> },
          { key: "alert", label: "Alert", value: (r) => r.alert },
          N("weeks", "Weeks in state", (v) => v),
          { key: "lt", label: "LT tag", value: (r) => r.lt },
          N("weight", "Target weight", (v) => (v ? pc(v) : "—")),
          N("ret_1w", "1 week", pc), N("spread", "RS spread", pc), N("rsi", "RSI of RS", (v) => nf(v, 1)), N("rs", "RS index", nf),
          { key: "band", label: "GLOCOM band", value: (r) => r.band },
        ]} />
      <div className="card"><div className="h3">Growth of 100 after cost (log scale)</div>
        <TvChart height={320} logScale series={[{ id: "net", type: "line", options: { color: "var(--ink)", lineWidth: 2, title: "Net" }, data: d.curve.dates.map((t, i) => ({ time: t, value: d.curve.net[i] })) }]} /></div>
      {d.glitches.length > 0 && <DataTable title="Data errors replaced (weeks beyond ±50%)" exportName={`rsgloloc_${st.key}_glitches`} rows={d.glitches} rowKey={(r) => r.group + r.date} pageSize={25}
        columns={[{ key: "group", label: "Group", value: (r) => r.group }, { key: "date", label: "Week", value: (r) => r.date }, N("raw", "Raw 1 week", pc), N("used", "Used instead", pc)]} />}
    </>
  );
}
