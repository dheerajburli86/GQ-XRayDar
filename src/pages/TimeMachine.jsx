// Market Time Machine (owner's list, 20 Dec 2026): pick a past date and see the market as it stood then, using only
// data dated on or before that day. Maths: engine/timeMachine.js (every input is cut at the date first; a test changes
// every later value and checks the answer does not move). What is NOT held point in time is said on the page.
import { useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { loadStatements } from "../lib/fundLoad.js";
import { loadInstrument } from "../lib/series.js";
import { peInputs } from "../components/FundCharts.jsx";
import { PageHead, Select, Kpi, Empty, Pct } from "../components/ui.jsx";
import * as F from "../../engine/fundCharts.js";
import { marketAt, afterwards, stockAt, peAt } from "../../engine/timeMachine.js";

const today = () => new Date().toISOString().slice(0, 10);
const fmt = (v, d = 1) => (v == null ? "—" : v.toLocaleString("en-IN", { maximumFractionDigits: d }));
const MARKETS = (keys) => ["G", ...[...new Set((keys || []).map((k) => k.key).filter((k) => /^C:[^|]+$/.test(k)))].sort()];
const name = (k) => (k === "G" ? "Global" : k.slice(2));
const sectorKey = (k, scope) => { const m = /^(CW)\|(LCL|USD)\|(.+)$/.exec(k); if (!m || !m[3].startsWith(`${scope}|S:`)) return null; const rest = m[3].slice(scope.length + 1); return rest.includes("|") ? null : rest.slice(2); };

const Tbl = ({ rows, head }) => (<div><div className="small muted">{head}</div><table className="tbl"><tbody>{rows.map((r) => <tr key={r.name}><td>{r.name}</td><td className="num"><Pct v={r.ret} /></td></tr>)}</tbody></table></div>);
function Leaders({ title, data }) {
  if (!data) return null;
  return (<div className="card" style={{ margin: 0 }}><b>{title}</b><div className="small muted">{data.n} groups had data that day</div>
    <div className="grid g2"><Tbl head="Leading" rows={data.leaders} /><Tbl head="Lagging" rows={data.laggards} /></div></div>);
}

export default function TimeMachine() {
  const d = useData();
  const [scope, setScope] = useState("C:India");
  const [date, setDate] = useState("2020-03-23");
  const [q, setQ] = useState("");
  const [pick, setPick] = useState(null);
  const [reveal, setReveal] = useState(false);
  const { data: keys } = useAsync(() => d.api.breadthKeys(), []);
  const ccy = scope === "G" ? "USD" : "LCL";
  const { data: raw, loading } = useAsync(async () => {
    const [index, ew, breadth] = await Promise.all([d.api.indexSeries(`CW|${ccy}|${scope}`).catch(() => null), d.api.indexSeries(`EW|${ccy}|${scope}`).catch(() => null), d.api.breadth(scope).catch(() => null)]);
    const secKeys = (d.indices || []).map((i) => i.key).filter((k) => sectorKey(k, scope) && k.startsWith(`CW|${ccy}|`));
    const sectors = (await Promise.all(secKeys.map(async (k) => { const s = await d.api.indexSeries(k).catch(() => null); return s ? { name: sectorKey(k, scope), series: s } : null; }))).filter(Boolean);
    return { index, ew, breadth, sectors };
  }, [scope]);
  const first = raw?.index?.dates?.[0];
  const m = useMemo(() => (raw?.index ? marketAt(raw, date) : null), [raw, date]);
  const after = useMemo(() => (reveal && raw?.index ? afterwards(raw.index, date) : null), [reveal, raw, date]);
  const hits = useMemo(() => (q.length < 2 ? [] : d.secs.filter((s) => s.assetClass !== "Index" && (s.symbol?.toLowerCase().startsWith(q.toLowerCase()) || s.name?.toLowerCase().includes(q.toLowerCase()))).slice(0, 8)), [q, d.secs]);
  const stock = useAsync(async () => {
    if (!pick) return null;
    const [bars, fs] = await Promise.all([loadInstrument(d.api, { kind: "sec", id: pick.id }, d), loadStatements(d, pick).catch(() => null)]);
    const pe = fs && bars && !(fs.currency && bars.currency && fs.currency !== bars.currency) ? F.peSeries(bars.time, bars.close, peInputs(fs, pick)) : null;
    return { bars, pe };
  }, [pick?.id]);
  const st = stock.data?.bars ? stockAt(stock.data.bars, date) : null;
  const pe = stock.data?.pe ? peAt(stock.data.pe, date) : null;
  const L = m?.index;
  return (
    <div className="stack">
      <PageHead title="Market Time Machine" sub="Pick a past date and see the market exactly as it stood that day. Only data dated on or before the day is used, so there is no hindsight.">
        <Select label="Market" value={scope} options={MARKETS(keys).map((k) => ({ value: k, label: name(k) }))} onChange={(v) => { setScope(v); setReveal(false); }} />
        <label className="lbl-ctl">Date <input type="date" value={date} min={first || undefined} max={today()} onChange={(e) => { setDate(e.target.value); setReveal(false); }} /></label>
      </PageHead>
      <div className="note small">Replaying <b>{name(scope)}</b> as of <b>{date}</b>. Held point in time: house index levels, breadth, sector moves and stock prices. <b>Not held</b>: market-wide valuations and fundamentals as first published, so none are shown. A single stock's P/E below is an <b>estimate</b> rebuilt from later-restated statements.{first ? ` Earliest date for this market: ${first}.` : ""}</div>
      {loading && <Empty>Loading the stored history…</Empty>}
      {!loading && !L && <Empty>No index history for {name(scope)} on or before {date}. Try a later date.</Empty>}
      {L && <>
        <div className="row wrap" style={{ gap: 10 }}>
          <Kpi label={`Market index (${L.asOf})`} value={fmt(L.level, 2)} sub={L.stale ? `last value before the date (${L.stale})` : undefined} />
          <Kpi label="1 day" value={<Pct v={L.ret1D} />} /><Kpi label="1 month" value={<Pct v={L.ret1M} />} /><Kpi label="3 months" value={<Pct v={L.ret3M} />} /><Kpi label="1 year" value={<Pct v={L.ret1Y} />} />
          <Kpi label="From 52-week high" value={<Pct v={L.fromHigh52} />} />
        </div>
        {m.ew && <div className="small muted">Equal-weight version (every stock counts the same): 1 month <Pct v={m.ew.ret1M} />, 3 months <Pct v={m.ew.ret3M} />, 1 year <Pct v={m.ew.ret1Y} />.</div>}
        {m.breadth && <div className="card"><b>Breadth that day</b> <span className="small muted">({m.breadth.asOf})</span>
          <div className="row wrap" style={{ gap: 18, marginTop: 6 }}>
            <span>Above 20-day average: <b>{fmt(m.breadth.pct20, 0)}%</b></span><span>Above 50-day: <b>{fmt(m.breadth.pct50, 0)}%</b></span><span>Above 200-day: <b>{fmt(m.breadth.pct200, 0)}%</b></span>
            <span>New 52-week highs: <b>{fmt(m.breadth.newHigh, 0)}</b></span><span>New lows: <b>{fmt(m.breadth.newLow, 0)}</b></span></div></div>}
        <div className="grid g2"><Leaders title="Sector leaders, 3 months to that day" data={m.sectors} /><Leaders title="Sector leaders, 1 month to that day" data={m.sectors1M} /></div>
        <div className="card"><b>Look up one stock on that day</b>
          <div className="row wrap" style={{ gap: 8, marginTop: 6 }}><input placeholder="Symbol or name" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 220 }} />
            {hits.map((h) => <button key={h.id} className="btn sm" onClick={() => { setPick(h); setQ(""); }}>{h.symbol}</button>)}</div>
          {pick && <div style={{ marginTop: 8 }}><b>{pick.symbol}</b> <span className="muted">{pick.name}</span>
            {stock.loading ? <div className="small muted">Loading…</div> : !st ? <div className="small muted">No price on or before {date} (not listed yet).</div> :
              <div className="row wrap" style={{ gap: 18, marginTop: 4 }}><span>Close ({st.asOf}): <b>{fmt(st.close, 2)}</b></span><span>1M <Pct v={st.ret1M} /></span><span>3M <Pct v={st.ret3M} /></span><span>12M <Pct v={st.ret12M} /></span><span>From 52W high <Pct v={st.fromHigh52} /></span>
                <span>P/E: <b>{pe?.pe == null ? "—" : `${pe.pe.toFixed(1)}×`}</b>{pe?.estimated ? " (estimate)" : ""}</span></div>}</div>}
        </div>
        <div className="row" style={{ gap: 10, alignItems: "center" }}><button className="btn" onClick={() => setReveal(!reveal)}>{reveal ? "Hide what happened next" : "Reveal what happened next"}</button>
          {after && <span className="small">{Object.entries(after).map(([k, v]) => `${k} days later: ${v == null ? "not yet" : `${v > 0 ? "+" : ""}${v.toFixed(1)}%`}`).join(" · ")}</span>}</div>
      </>}
    </div>
  );
}
