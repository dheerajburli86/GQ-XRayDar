// Cross Asset Comparison (renamed from Cross-asset context, Dec 2026; first item under Heatmaps): equities, REITs, commodities, crypto, currencies and
// fixed income on one page, in USD: returns heatmap, correlation matrix,
// volatility and relative strength against global equities.
import { useMemo, useState } from "react";
import { PageHead, Seg, Loading, ErrorBox, Empty, Pct, Check } from "../components/ui.jsx";
import { HeatmapBar } from "../components/HeatmapBar.jsx";
import { DataTable } from "../components/DataTable.jsx";
import { TvChart, PALETTE } from "../components/TvChart.jsx";
import { useAsync } from "../lib/useAsync.js";
import { loadSeries } from "../lib/xasset.js";
import { XASSETS, xReturns, correlationMatrix, weeklyVol, relativeLine } from "../../engine/crossAsset.js";


const heatAlpha = (v) => Math.min(0.85, Math.abs(v) * 6 + 0.08);
const heat = (v) => (v == null ? "transparent" : `hsla(${v >= 0 ? 140 : 0}, 70%, 42%, ${heatAlpha(v)})`);
// on a strongly coloured tile the green / red figure would vanish into the tile: write it in white there
const strongTile = (v) => v != null && heatAlpha(v) > 0.35;

const WINDOWS = [{ value: 365, label: "1 year" }, { value: 1095, label: "3 years" }, { value: 1826, label: "5 years" }];
const DEFAULT_LINES = ["EQ_GLOBAL", "EQ_IN", "EQ_US", "CM_GOLD", "CM_OIL", "FI_MID", "FX_USD", "CR_BTC"];

/** Each series rebased to 100 on the first close inside the window (calendar days back from its own last date). */
function rebased(s, days) {
  const end = s.dates.at(-1);
  if (!end) return [];
  const from = new Date(Date.parse(end) - days * 86400000).toISOString().slice(0, 10);
  const i0 = s.dates.findIndex((d) => d >= from);
  if (i0 < 0 || !(s.close[i0] > 0)) return [];
  const out = [];
  for (let i = i0; i < s.dates.length; i++) if (s.close[i] > 0) out.push({ time: s.dates[i], value: (s.close[i] / s.close[i0]) * 100 });
  return out;
}

export default function CrossAsset({ embedded = false }) {
  const { data, loading, error } = useAsync(loadSeries, []);
  const [win, setWin] = useState(365);
  const [cls, setCls] = useState("picked");
  const [picked, setPicked] = useState(DEFAULT_LINES);
  const [weeks, setWeeks] = useState(52);
  const [h, setH] = useState("3M");
  const rows = useMemo(() => (data || []).map((s) => ({ ...s, id: s.key, ret: xReturns(s), vol: weeklyVol(s, weeks), last: s.dates.at(-1) })), [data, weeks]);
  const corr = useMemo(() => (data?.length ? correlationMatrix(data, weeks) : null), [data, weeks]);
  const glob = data?.find((s) => s.key === "EQ_GLOBAL");
  const rsSeries = useMemo(() => {
    if (!glob) return [];
    const reps = ["EQ_EM", "RE_US", "CM_GOLD", "CM_OIL", "CR_BTC", "FX_USD", "FI_LONG", "FI_HY"];
    return reps.map((k, i) => { const s = data.find((x) => x.key === k); if (!s) return null; const r = relativeLine(s, glob); return { id: k, type: "line", data: r.dates.map((d, j) => ({ time: d, value: r.values[j] })), options: { color: PALETTE[i % PALETTE.length], lineWidth: 2, title: s.label.split(" (")[0] } }; }).filter(Boolean);
  }, [data, glob]);
  const classes = useMemo(() => [...new Set((data || []).map((s) => s.cls))], [data]);
  const lines = useMemo(() => {
    const pool = (data || []).filter((s) => (cls === "picked" ? picked.includes(s.key) : s.cls === cls));
    return pool.map((s, i) => ({ id: s.key, type: "line", data: rebased(s, win), options: { color: PALETTE[i % PALETTE.length], lineWidth: 2, title: s.label.split(" (")[0] } })).filter((x) => x.data.length > 1);
  }, [data, cls, picked, win]);
  const bar = embedded ? null : <HeatmapBar active="xasset" />;
  if (loading) return <>{bar}<Loading what="cross-asset series" /></>;
  if (error) return <>{bar}<ErrorBox error={error} /></>;
  if (!data?.length) return <>{bar}<Empty>No cross-asset series yet. The server builds them once a day (tas_xasset).</Empty></>;
  const missing = XASSETS.filter((a) => !data.some((s) => s.key === a.key));
  return (
    <div className="stack">
      {bar}
      <PageHead title="Cross Asset Comparison" sub="Equities, REITs, commodities, crypto, currencies and fixed income side by side, in USD." />
      <div className="card">
        <div className="row between wrap">
          <div className="h3">Performance over {WINDOWS.find((w) => w.value === win)?.label} (rebased to 100)</div>
          <div className="row wrap" style={{ gap: 6 }}>
            <Seg value={cls} onChange={setCls} options={[{ value: "picked", label: "My picks" }, ...classes.map((c) => ({ value: c, label: c }))]} />
            <Seg value={win} onChange={setWin} options={WINDOWS} />
          </div>
        </div>
        {cls === "picked" && <div className="row wrap small" data-nohelp style={{ gap: 8, margin: "6px 0" }}>{data.map((s) => <Check key={s.key} checked={picked.includes(s.key)} onChange={(v) => setPicked(v ? [...picked, s.key] : picked.filter((k) => k !== s.key))}>{s.label.split(" (")[0]}</Check>)}</div>}
        {lines.length ? <TvChart height={340} series={lines} /> : <Empty>Pick at least one asset.</Empty>}
        <p className="legend-note">Every line starts at 100 on the first trading day of the window, so the lines show who did better over the same year. A line above 120 gained 20%; below 100 it lost money. Short windows such as a week are left out on purpose: they are mostly noise.</p>
      </div>
      <div className="card">
        <div className="row between"><div className="h3">Returns</div><Seg value={h} onChange={setH} options={["1D", "1W", "1M", "3M", "6M", "12M", "YTD"]} /></div>
        <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(170px, 1fr))", gap: 6 }}>
          {rows.map((r) => <div key={r.key} className="card tight" style={{ background: heat(r.ret[h]) }} title={`${r.label} · ${r.source} · last ${r.last}`}><div className="small">{r.label}</div><div style={{ fontWeight: 700 }}>{strongTile(r.ret[h]) ? <span style={{ color: "#fff" }}>{r.ret[h] > 0 ? "+" : ""}{(r.ret[h] * 100).toFixed(1)}%</span> : <Pct v={r.ret[h] == null ? null : r.ret[h] * 100} />}</div><div className="small muted">{r.cls}</div></div>)}
        </div>
      </div>
      <div className="card">
        <DataTable rows={rows} exportName="cross-asset" columns={[
          { key: "c", label: "Class", value: (r) => r.cls }, { key: "l", label: "Asset", value: (r) => r.label },
          ...["1D", "1W", "1M", "3M", "6M", "12M", "YTD"].map((k) => ({ key: k, label: k, num: true, value: (r) => r.ret[k], render: (r) => <Pct v={r.ret[k] == null ? null : r.ret[k] * 100} /> })),
          { key: "v", label: `Volatility (${weeks}w)`, num: true, value: (r) => r.vol, render: (r) => (r.vol == null ? "—" : `${(r.vol * 100).toFixed(1)}%`) },
          { key: "d", label: "Last", value: (r) => r.last }, { key: "s", label: "Source", value: (r) => r.source },
        ]} />
        {missing.length > 0 && <p className="legend-note">Not available yet: {missing.map((m) => m.label).join(", ")}.</p>}
      </div>
      <div className="card">
        <div className="row between"><div className="h3">Correlation of weekly returns ({corr?.weeks} weeks)</div><Seg value={weeks} onChange={setWeeks} options={[{ value: 26, label: "26w" }, { value: 52, label: "52w" }, { value: 156, label: "3y" }]} /></div>
        <div className="tbl-wrap"><table className="tbl chain">
          <thead><tr><th />{data.map((s) => <th key={s.key} title={s.label} style={{ writingMode: "vertical-rl", transform: "rotate(180deg)", height: 110 }}>{s.label.split(" (")[0]}</th>)}</tr></thead>
          <tbody>{data.map((s, i) => <tr key={s.key}><td className="small">{s.label.split(" (")[0]}</td>{corr.matrix[i].map((v, j) => <td key={j} className="num" style={{ background: v == null ? undefined : `hsla(${v >= 0 ? 210 : 20}, 75%, 45%, ${Math.abs(v) * 0.85})`, color: v != null && Math.abs(v) > 0.5 ? "#fff" : undefined }}>{v == null ? "" : v.toFixed(2)}</td>)}</tr>)}</tbody>
        </table></div>
        <p className="legend-note">Weekly returns align markets with different holidays and closing times. Blue = move together, orange = move opposite.</p>
      </div>
      {rsSeries.length > 0 && <div className="card"><div className="h3">Relative strength vs global equities (rebased to 100)</div><TvChart height={300} series={rsSeries} /></div>}
    </div>
  );
}
