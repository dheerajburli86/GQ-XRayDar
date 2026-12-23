// RSGloLoc V1 (Shankar Sir's specification v1.1, 23 Dec 2026). Every number comes from engine/rsGloLoc.js, run on the TA server.
import { useState } from "react";
import { PageHead, Select, Loading, ErrorBox } from "../components/ui.jsx";
import { DataTable } from "../components/DataTable.jsx";
import { TvChart } from "../components/TvChart.jsx";
import { useAsync } from "../lib/useAsync.js";
import { usePersistent } from "../lib/storage.js";
import { api, SERVER_ON } from "../lib/server.js";
import { RSGL_STRATEGIES } from "../../engine/rsGloLoc.js";

const pc = (v, d = 2) => (v == null ? "—" : `${(v * 100).toFixed(d)}%`);
const nf = (v, d = 2) => (v == null ? "—" : v.toFixed(d));
const COLOR = { Strong: "#15803d", Watch: "#b45309", Out: "#6b7280" };
const N = (key, label, f) => ({ key, label, num: true, value: (r) => r[key], render: (r) => f(r[key]) });

export default function RsGloLoc() {
  const [key, setKey] = usePersistent("rsgl.strategy", "india");
  const st = RSGL_STRATEGIES.find((s) => s.key === key) || RSGL_STRATEGIES[0];
  return (
    <div>
      <PageHead title="RSGloLoc V1" sub="Relative strength plus GLOCOM / LOCOM: each group's weekly state (Strong, Watch, Out) and its share of the model portfolio. Rules exactly as in Shankar Sir's specification v1.1.">
        <Select value={st.key} onChange={setKey} options={RSGL_STRATEGIES.map((s) => ({ value: s.key, label: s.name }))} label="Strategy" />
      </PageHead>
      {!SERVER_ON ? <div className="note">This page needs the Technical Analysis server.</div> : st.layer === 2 ? <LayerTwo st={st} /> : <LayerOne key={st.key} st={st} />}
    </div>
  );
}

function LayerTwo({ st }) {
  return (
    <div className="card">
      <div className="h3">{st.name}</div>
      <p>The stock rules are coded and pass the specification's unit tests, and they rebuild every tier, overlap and final weight in the golden file. The strategy cannot run yet: the specification does not include the list of stocks inside each sector.</p>
      <p className="small">Target after cost: {pc(st.target)} a year. No result is shown here until it has been calculated.</p>
    </div>
  );
}

function LayerOne({ st }) {
  const { loading, data: d, error } = useAsync(() => api("GET", `/api/rsgloloc?s=${st.key}`), [st.key]);
  const [wk, setWk] = useState(null);
  if (error) return <ErrorBox error={error} />;
  if (loading || !d) return <Loading what="RSGloLoc" />;
  const week = d.weeks.find((w) => w.date === wk) || d.weeks[0], p = d.perf;
  const kpi = (label, value, note) => <div className="kpi"><div className="l">{label}</div><div className="v">{value}</div>{note && <div className="small">{note}</div>}</div>;
  return (
    <>
      <div className="kpis" style={{ marginBottom: 12 }}>
        {kpi("Net return a year", pc(p.cagr), `${d.curve.dates[0]} to ${d.asOf}, after 0.30% cost`)}
        {d.target != null ? kpi("Target in the specification", pc(d.target), `difference ${((p.cagr - d.target) * 100).toFixed(2)} points`) : kpi("Target in the specification", "—", "none given for industries")}
        {kpi("Worst fall", pc(p.maxDrawdown, 1), `volatility ${pc(p.vol, 1)} a year`)}
        {kpi("In the portfolio now", String(d.weeks[0].rows.filter((r) => r.weight > 0).length), `of ${d.weeks[0].rows.length} groups`)}
      </div>
      {d.target != null && <div className="note">The target was calculated on an earlier copy of our weekly history. XRayDar recalculates that history every night (price repairs, share counts), so the two differ until the original files are loaded. This is a back-test on today's group membership, not a forecast.</div>}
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
        <TvChart height={320} logScale series={[{ id: "net", type: "line", options: { color: "#16a34a", lineWidth: 2, title: "Net" }, data: d.curve.dates.map((t, i) => ({ time: t, value: d.curve.net[i] })) }]} /></div>
      {d.glitches.length > 0 && <DataTable title="Data errors replaced (weeks beyond ±50%)" exportName={`rsgloloc_${st.key}_glitches`} rows={d.glitches} rowKey={(r) => r.group + r.date} pageSize={25}
        columns={[{ key: "group", label: "Group", value: (r) => r.group }, { key: "date", label: "Week", value: (r) => r.date }, N("raw", "Raw 1 week", pc), N("used", "Used instead", pc)]} />}
    </>
  );
}
