// EWCW: equal-weight vs cap-weight relative strength across the hierarchy (reworked 2026-12-03).
// Ratio = EW level / CW level x 100 for the SAME scope and currency. Rising = the average constituent is
// beating the cap-weighted leaders (broad participation); falling = a few large caps are carrying the index.
// Left: drill-down tree (Global -> regions -> countries -> sectors / sizes). Right: the selected market's
// EW and CW lines, the ratio with its trend, the 3-month return spread, readings, its constituent markets
// ranked, and the broadest / narrowest markets in the whole hierarchy.
import { useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { navigate } from "../lib/router.js";
import { PageHead, Select, Badge, Pct, Loading, Seg, Kpi } from "../components/ui.jsx";
import { DataTable } from "../components/DataTable.jsx";
import { TvChart, lineData } from "../components/TvChart.jsx";
import { ewcw } from "../../engine/analytics.js";
import { LEVEL_LABEL, scopeName } from "../../engine/indexEngine.js";
import { IndexTree, geoMaps } from "../components/IndexTree.jsx";
import { buildTree } from "../lib/indexTree.js";
import { ewcwStats, windowStart } from "../../engine/ewcwStats.js";

const PERIODS = [["1Y", 365], ["3Y", 1096], ["5Y", 1826], ["All", 0]]; // calendar days
const kind = (label) => (label?.startsWith("Broad") ? "g" : label?.startsWith("Narrow") ? "r" : "");

export default function EwCw({ route }) {
  const d = useData();
  const [ccy, setCcy] = useState("USD");
  const [period, setPeriod] = useState("5Y");
  const [view, setView] = useState("tree");
  const [lvl, setLvl] = useState("");
  const sel = route.query.pair || "USD|G";
  const { data: rows, loading } = useAsync(() => d.api.ewcw(), []);
  const [ccySel, ...rest] = sel.split("|");
  const scope = rest.join("|");
  const { data: pair } = useAsync(async () => {
    const [ew, cw] = await Promise.all([d.api.indexSeries(`EW|${ccySel}|${scope}`), d.api.indexSeries(`CW|${ccySel}|${scope}`)]);
    return ew && cw ? { ...ewcw(ew, cw), ew, cw } : null;
  }, [sel]);

  const geo = useMemo(() => geoMaps(d.secs), [d.secs]);
  // one row per scope in the chosen currency (regions / global only exist in USD, so they stay in USD)
  const items = useMemo(() => {
    const best = new Map();
    for (const r of rows || []) {
      const prev = best.get(r.scopeKey);
      if (!prev || (r.ccy === ccy && prev.ccy !== ccy)) best.set(r.scopeKey, { ...r, name: scopeName(r.scopeKey) || r.name });
    }
    return [...best.values()];
  }, [rows, ccy]);
  const tree = useMemo(() => buildTree(items, geo.region, geo.cls), [items, geo]);
  const children = (tree.kids.get(scope) || []);
  const list = useMemo(() => (rows || []).filter((r) => (!lvl || r.level === lvl) && (!ccy || r.ccy === ccy)), [rows, lvl, ccy]);
  const movers = useMemo(() => {
    const ok = items.filter((r) => r.chg?.["3M"] != null && !/\|K:Micro/.test(r.scopeKey));
    const s = [...ok].sort((a, b) => b.chg["3M"] - a.chg["3M"]);
    return { broad: s.slice(0, 8), narrow: s.slice(-8).reverse() };
  }, [items]);

  const view5 = useMemo(() => {
    if (!pair?.ratio?.length) return null;
    const n = PERIODS.find((p) => p[0] === period)[1];
    const from = n ? windowStart(pair.dates, pair.dates.length - 1, n) : 0;
    const cut = (arr) => arr.slice(from);
    const dates = cut(pair.dates);
    // EW and CW rebased to 100 on the first date of the window, on the ratio's common dates
    const ewMap = new Map(pair.ew.dates.map((x, i) => [x, pair.ew.level[i]]));
    const cwMap = new Map(pair.cw.dates.map((x, i) => [x, pair.cw.level[i]]));
    const e0 = ewMap.get(dates[0]), c0 = cwMap.get(dates[0]);
    const ewL = dates.map((x) => (e0 ? (100 * ewMap.get(x)) / e0 : null));
    const cwL = dates.map((x) => (c0 ? (100 * cwMap.get(x)) / c0 : null));
    const st = ewcwStats(pair.dates, pair.ratio, pair.ew, pair.cw);
    return { dates, ewL, cwL, ratio: cut(pair.ratio), avg: cut(st.avg), spread: cut(st.spread), st };
  }, [pair, period]);

  if (loading) return <Loading />;
  const sm = pair?.summary;
  const name = items.find((r) => r.scopeKey === scope)?.name || scopeName(scope) || scope;
  const go = (r) => navigate("ewcw", { pair: r.pairKey });

  return (
    <div className="stack">
      <PageHead title="EW vs CW relative strength (EWCW)" sub="Is the whole market moving, or only its biggest companies? The equal-weighted index (every stock counts the same) against its cap-weighted twin (big companies count more), with identical constituents.">
        <Seg value={view} options={[{ value: "tree", label: "Drill-down" }, { value: "table", label: "All scopes (table)" }]} onChange={setView} />
        <Select label="Currency" value={ccy} options={[{ value: "USD", label: "USD" }, { value: "LCL", label: "Local" }]} onChange={(v) => setCcy(v || "USD")} />
        <Seg value={period} options={PERIODS.map((p) => p[0])} onChange={setPeriod} />
      </PageHead>

      <details className="card small" style={{ lineHeight: 1.5 }}>
        <summary style={{ cursor: "pointer" }}><b>How to read this page</b></summary>
        <div className="muted" style={{ marginTop: 6 }}>
          <b>EW/CW ratio</b> = equal-weighted index ÷ cap-weighted index × 100. <b>Rising</b>: the average stock is beating the large caps,
          so the move is broad (healthy participation). <b>Falling</b>: a handful of large companies are carrying the index while most stocks lag (narrow market).
          The <b>reading</b> is "Broadening" when the ratio rose more than 1% over 3 months and sits above its 6-month average, "Narrowing" for the opposite, else "Balanced".
          The <b>3-month spread</b> is the EW 3-month return minus the CW 3-month return. The <b>5-year percentile</b> says where today's ratio sits in its own last five years (0% = narrowest, 100% = broadest).
          Tap a market on the left: its constituent markets open under it and are ranked below the charts.
        </div>
      </details>

      {view === "table" ? (
        <>
          <div className="row"><Select label="Level" value={lvl} options={Object.entries(LEVEL_LABEL).map(([v, l]) => ({ value: v, label: l }))} onChange={(v) => setLvl(v || "")} allowEmpty /></div>
          <PairTable rows={list} sel={sel} onPick={(r) => { go(r); setView("tree"); }} />
        </>
      ) : (
        <div className="grid" style={{ gridTemplateColumns: "minmax(280px, 360px) minmax(0, 1fr)" }}>
          <div className="card tight">
            <IndexTree items={items} countryRegion={geo.region} countryClass={geo.cls} selectedScope={scope} onSelect={go}
              extra={(it) => <Pct v={it.chg?.["3M"]} />} maxHeight={1100} />
            <div className="small muted" style={{ padding: 6 }}>Right column: ratio change over 3 months.</div>
          </div>
          <div className="stack">
            <div className="card">
              <div className="row between">
                <div>
                  <h2 style={{ margin: 0 }}>{name} <span className="small muted">EW vs CW · {ccySel === "LCL" ? "local currency" : "USD"}</span></h2>
                  {sm && <div style={{ marginTop: 4 }}><Badge kind={kind(sm.label)}>{sm.label}</Badge></div>}
                </div>
                <div className="row">
                  <a className="btn sm primary" href={`#/screens/RSCMMA/${encodeURIComponent(`i:EW|${sel}`)}?bench=${encodeURIComponent(`idx:CW|${sel}`)}`}>RSCMMA: EW vs CW</a>
                  <a className="btn sm primary" href={`#/screens/RSCACC/${encodeURIComponent(`i:EW|${sel}`)}?bench=${encodeURIComponent(`idx:CW|${sel}`)}`}>RSCACC: EW vs CW</a>
                  <a className="btn sm" href={`#/indices?key=${encodeURIComponent(`CW|${sel}`)}`}>Open index →</a>
                </div>
              </div>
              {view5 ? (
                <div className="grid g4" style={{ marginTop: 10 }}>
                  <div className="card tight"><Kpi label="EW/CW ratio" value={sm?.ratio?.toFixed(1) ?? "—"} sub={view5.st.aboveAvg == null ? "" : view5.st.aboveAvg ? "above its 6-month average" : "below its 6-month average"} /></div>
                  <div className="card tight"><Kpi label="Ratio change" value={<span>1M <Pct v={sm?.chg?.["1M"]} /> · 3M <Pct v={sm?.chg?.["3M"]} /></span>} sub={<span>6M <Pct v={sm?.chg?.["6M"]} /> · 12M <Pct v={sm?.chg?.["12M"]} /></span>} /></div>
                  <div className="card tight"><Kpi label="5-year percentile" value={view5.st.pctile5y == null ? "—" : `${view5.st.pctile5y}%`} sub="0% narrowest, 100% broadest" /></div>
                  <div className="card tight"><Kpi label="Current regime" value={view5.st.regime || "—"} sub={view5.st.since ? `since ${view5.st.since} (${view5.st.sessions} sessions)` : ""} /></div>
                </div>
              ) : <div className="small muted" style={{ marginTop: 8 }}>No EW/CW history for this market.</div>}
            </div>

            {view5 && <>
              <div className="card tight">
                <b style={{ padding: "2px 6px", display: "block" }}>EW and CW, rebased to 100 ({period})</b>
                <TvChart height={360} series={[
                  { id: "ew", type: "line", data: lineData(view5.dates, view5.ewL), options: { color: "#2f86e8", lineWidth: 2, title: "EW" } },
                  { id: "cw", type: "line", data: lineData(view5.dates, view5.cwL), options: { color: "var(--ink)", lineWidth: 2, title: "CW" } },
                ]} />
              </div>
              <div className="grid g2">
                <div className="card tight">
                  <b style={{ padding: "2px 6px", display: "block" }}>EW/CW ratio and its 6-month average</b>
                  <TvChart height={280} series={[
                    { id: "r", type: "line", data: lineData(view5.dates, view5.ratio), options: { color: "var(--ink)", lineWidth: 2, title: "EW/CW" }, priceLines: [{ price: 100, color: "#888", title: "base" }] },
                    { id: "a", type: "line", data: lineData(view5.dates, view5.avg), options: { color: "#ea6a28", lineWidth: 1, lineStyle: 2, title: "6M avg" } },
                  ]} />
                </div>
                <div className="card tight">
                  <b style={{ padding: "2px 6px", display: "block" }}>3-month return: EW minus CW (percentage points)</b>
                  <TvChart height={280} series={[{ id: "sp", type: "histogram", data: lineData(view5.dates, view5.spread).map((p) => ({ ...p, color: p.value >= 0 ? "rgba(20,164,77,.7)" : "rgba(220,38,38,.7)" })), options: { title: "EW−CW 3M" } }]} />
                </div>
              </div>
            </>}

            {children.length > 0 && <div className="card">
              <h3>Inside {name}: {children.length} markets</h3>
              <PairTable rows={children} sel={sel} onPick={go} compact />
            </div>}

            <div className="grid g2">
              <div className="card"><h3>Broadening most (3M, {ccy === "LCL" ? "local" : "USD"})</h3><Movers rows={movers.broad} onPick={go} /></div>
              <div className="card"><h3>Narrowing Most (3M)</h3><Movers rows={movers.narrow} onPick={go} /></div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Movers({ rows, onPick }) {
  return <table className="tbl"><thead><tr><th>Market</th><th className="num">Δ 3M</th><th className="num">Δ 12M</th><th>Reading</th></tr></thead><tbody>
    {rows.map((r) => <tr key={r.pairKey}><td><a style={{ cursor: "pointer" }} onClick={() => onPick(r)}>{r.name}</a></td><td className="num"><Pct v={r.chg?.["3M"]} /></td><td className="num"><Pct v={r.chg?.["12M"]} /></td><td><Badge kind={kind(r.label)}>{r.label?.split(" (")[0]}</Badge></td></tr>)}
  </tbody></table>;
}

function PairTable({ rows, sel, onPick, compact }) {
  return <DataTable exportName="ewcw" rows={rows} rowKey={(r) => r.pairKey} selectedId={sel} onRowClick={onPick} initialSort={{ key: "c3", dir: "desc" }} pageSize={compact ? 30 : 50}
    columns={[{ key: "name", label: "Market", value: (r) => r.name }, { key: "lvl", label: "Level", value: (r) => LEVEL_LABEL[r.level] || r.level }, { key: "ccy", label: "Ccy", value: (r) => r.ccy },
      { key: "ratio", label: "EW/CW", num: true, value: (r) => r.ratio, render: (r) => r.ratio?.toFixed(1) },
      ...["1M", "3M", "6M", "12M"].map((h) => ({ key: `c${h.replace("M", "")}`, label: `Δ ${h}`, num: true, value: (r) => r.chg?.[h], render: (r) => <Pct v={r.chg?.[h]} /> })),
      { key: "trend", label: "vs 6M avg", value: (r) => (r.aboveTrend == null ? "" : r.aboveTrend ? "above" : "below") },
      { key: "label", label: "Reading", value: (r) => r.label, render: (r) => <Badge kind={kind(r.label)}>{r.label?.split(" (")[0]}</Badge> }]} />;
}
