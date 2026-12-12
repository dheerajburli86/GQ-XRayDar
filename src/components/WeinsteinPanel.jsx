// Weinstein Stage Analysis + Mansfield Relative Strength for one instrument (owner's guide, Dec 2026).
// Weekly candles, the 30-week SMA coloured by stage, Stage 2A / 2B markers, Mansfield RS against the broad
// market and against the stock's own sector index, the regime matrix and the top-down market / sector / stock
// check. All maths is engine/weinstein.js (the same function the nightly screen stores).
import { useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { usePersistent } from "../lib/storage.js";
import { Badge, Seg, Loading } from "./ui.jsx";
import { TvChart, ChartSync } from "./TvChart.jsx";
import { loadInstrument, closesInUsd, stockBenchmark, defaultBenchmark } from "../lib/series.js";
import { majorCurrency } from "../../engine/fx.js";
import { countryFamily } from "../../engine/geography.js";
import { weinstein, weeklyOf, WEINSTEIN_DEFAULTS, STAGE_INFO, REGIMES } from "../../engine/weinstein.js";
import { fmtNum } from "../../engine/format.js";
import { WeinAlertButton } from "./WeinAlerts.jsx";

export const STAGE_COLOR = { 1: "#ca8a04", 2: "#16a34a", 3: "#ea580c", 4: "#dc2626" };
const num = (v) => typeof v === "number" && Number.isFinite(v);
const f2 = (v, d = 2) => (num(v) ? v.toFixed(d) : "—");
const ago = (k) => (k == null ? "none in 52 weeks" : k === 0 ? "this week" : `${k} week${k === 1 ? "" : "s"} ago`);
const sgn = (v, d = 2) => (num(v) ? `${v > 0 ? "+" : ""}${v.toFixed(d)}` : "—");

/** Sector index of a stock: its country-sector index in local currency, when one exists. */
export function sectorIndexRef(sec, d) {
  if (!sec?.sector || (sec.assetClass && sec.assetClass !== "Stock")) return null;
  const key = `${countryFamily(sec.country)}|LCL|C:${sec.country}|S:${sec.sector}`;
  return d.indexByKey.has(key) ? { kind: "index", key, label: `${sec.sector} (${sec.country})` } : null;
}

/** Benchmark daily series plus, when its currency differs from the asset's, both converted to USD for the ratio. */
async function benchFor(api, inst, ref, d) {
  if (!ref) return null;
  const b = await loadInstrument(api, ref, d).catch(() => null);
  if (!b?.time?.length) return null;
  const same = majorCurrency(inst.currency).major === majorCurrency(b.currency).major;
  if (same) return { label: ref.label || b.label, daily: { time: b.time, close: b.close }, usd: null };
  const [ua, ub] = await Promise.all([closesInUsd(api, inst), closesInUsd(api, b)]);
  return { label: ref.label || b.label, daily: { time: b.time, close: ub }, usd: { time: inst.time, close: ua } };
}

export function StageBadge({ stage, short }) {
  if (!stage) return <span className="muted">—</span>;
  const s = STAGE_INFO[stage];
  return <span className="badge" style={{ background: STAGE_COLOR[stage] + "22", color: STAGE_COLOR[stage], borderColor: STAGE_COLOR[stage] + "66" }} title={`${s.label}: ${s.name}. ${s.action}`}>{short ? s.label : `${s.label} · ${s.name}`}</span>;
}
export function RegimeBadge({ reg }) {
  if (!reg || !REGIMES[reg]) return <span className="muted">—</span>;
  return <Badge kind={REGIMES[reg].kind} title={REGIMES[reg].text}>{REGIMES[reg].label}</Badge>;
}
const Tick = ({ ok }) => (ok == null ? <span className="muted">n/a</span> : ok ? <b style={{ color: "#16a34a" }}>✓ Yes</b> : <b style={{ color: "#dc2626" }}>✗ No</b>);

export function WeinsteinPanel({ sec, daily }) {
  const d = useData();
  const [mkt, setMkt] = usePersistent("wein.market", "official");
  const [gate, setGate] = usePersistent("wein.gate", WEINSTEIN_DEFAULTS.marketGate);
  const [pIn, setPIn] = usePersistent("wein.params", {});
  const [sync] = useState(() => new ChartSync());
  const params = useMemo(() => {
    const o = { ...WEINSTEIN_DEFAULTS, marketGate: gate };
    for (const [k, v] of Object.entries(pIn || {})) if (num(+v) && +v > 0 && k in o) o[k] = +v;
    return o;
  }, [pIn, gate]);
  const mRef = mkt === "house" ? defaultBenchmark(sec) : stockBenchmark(sec, d.secs);
  const sRef = sectorIndexRef(sec, d);
  const { data: benches, loading } = useAsync(async () => {
    if (!daily?.time?.length) return null;
    const [m, s] = await Promise.all([benchFor(d.api, daily, mRef, d), benchFor(d.api, daily, sRef, d)]);
    return { m, s };
  }, [sec?.id, mkt, daily]);

  const res = useMemo(() => {
    if (!daily?.time?.length || !benches) return null;
    const { m, s } = benches;
    return weinstein(daily, m?.daily || null, s?.daily || null, {
      params,
      rsWeeklyM: m?.usd ? weeklyOf(m.usd) : null,
      rsWeeklyS: s?.usd ? weeklyOf(s.usd) : null,
    });
  }, [daily, benches, params]);

  const charts = useMemo(() => {
    if (!res?.enough) return null;
    const { w, st, sig, mrsM, mrsS } = res;
    const T = w.time;
    const markers = [];
    for (let i = 0; i < T.length; i++) {
      if (sig.s2a[i]) markers.push({ time: T[i], position: "belowBar", color: "#16a34a", shape: "arrowUp", text: "2A" });
      if (sig.s2b[i]) markers.push({ time: T[i], position: "belowBar", color: "#2563eb", shape: "arrowUp", text: "2B" });
    }
    const L = res.last;
    return {
      price: [
        { type: "candles", data: T.map((t, i) => ({ time: t, open: w.open[i], high: w.high[i], low: w.low[i], close: w.close[i] })), options: { upColor: "#16a34a", downColor: "#dc2626", borderVisible: false, wickUpColor: "#16a34a", wickDownColor: "#dc2626" }, markers,
          priceLines: num(L.resistance) ? [{ price: L.resistance, color: "#64748b", title: "Base resistance" }] : [] },
        { type: "line", data: T.map((t, i) => ({ time: t, value: st.sma[i], color: STAGE_COLOR[st.stage[i]] || "#94a3b8" })).filter((x) => num(x.value)), options: { lineWidth: 3, title: `${params.smaWeeks}-week SMA`, lastValueVisible: false, priceLineVisible: false } },
      ],
      vol: w.volume.some((v) => num(v) && v > 0) ? [{ type: "histogram", data: T.map((t, i) => ({ time: t, value: w.volume[i] || 0, color: num(st.relVol[i]) && st.relVol[i] >= params.breakoutVolume ? "#16a34acc" : "#94a3b866" })), options: { priceFormat: { type: "volume" }, title: "Weekly volume" } }] : null,
      rs: [
        { type: "histogram", data: T.map((t, i) => ({ time: t, value: mrsM[i], color: num(mrsM[i]) && mrsM[i] >= 0 ? "#16a34aaa" : "#dc2626aa" })).filter((x) => num(x.value)), options: { title: "Mansfield RS vs market", priceLineVisible: false }, priceLines: [{ price: 0, color: "#64748b", title: "Zero line" }] },
        ...(mrsS.some(num) ? [{ type: "line", data: T.map((t, i) => ({ time: t, value: mrsS[i] })).filter((x) => num(x.value)), options: { color: "#7c3aed", lineWidth: 2, title: "Mansfield RS vs sector", lastValueVisible: false, priceLineVisible: false } }] : []),
      ],
    };
  }, [res, params]);

  if (!daily?.time?.length) return <div className="card"><div className="note">No price history is stored for this security.</div></div>;
  if (loading && !res) return <Loading what="Weinstein stage" />;
  if (!res?.enough) return <div className="card"><h3>Weinstein Stage & Mansfield RS</h3><div className="note">Needs at least {params.smaWeeks + params.slopeWeeks} weeks of history; this instrument has {res?.n ?? 0}.</div></div>;
  const L = res.last;
  const lastDay = daily.time[daily.time.length - 1];
  const wtd = new Date(`${lastDay}T00:00:00Z`).getUTCDay() !== 5;
  const recent = res.events.slice(-8).reverse();
  const changes = [];
  for (let i = res.st.stage.length - 1; i > 0 && changes.length < 6; i--) if (res.st.stage[i] && res.st.stage[i - 1] && res.st.stage[i] !== res.st.stage[i - 1]) changes.push({ time: res.w.time[i], from: res.st.stage[i - 1], to: res.st.stage[i] });
  const sectorLabel = benches?.s?.label;
  return (
    <div className="stack">
      <div className="card stack" style={{ gap: 8 }}>
        <div className="row between wrap" style={{ gap: 8 }}>
          <h3 style={{ margin: 0 }}>Weinstein Stage & Mansfield Relative Strength</h3>
          <div className="row wrap" style={{ gap: 8 }}>
            <Seg value={mkt} onChange={setMkt} title="The broad market the stock is compared with" options={[{ value: "official", label: stockBenchmark(sec, d.secs).label || "Exchange index" }, { value: "house", label: "GQ country index" }]} />
            <Seg value={gate} onChange={setGate} title="Market condition the top-down check asks for" options={[{ value: "s12", label: "Market in Stage 1 or 2" }, { value: "not4", label: "Market not in Stage 4" }]} />
          </div>
        </div>
        <div className="row wrap" style={{ gap: 8 }}><WeinAlertButton sec={sec} /></div>
        <div className="small muted">Weekly candles ({wtd ? `the last one is the week so far, to ${lastDay}` : `to ${lastDay}`}). Market: {benches?.m?.label || "—"}{benches?.m?.usd ? " (ratio taken in USD)" : ""}. Sector: {sectorLabel || "no sector index for this instrument"}.</div>
        <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 8 }}>
          <div className="kpi"><span className="l">Stage</span><div><StageBadge stage={L.stage} /></div><span className="small muted">since {L.since || "—"} · {STAGE_INFO[L.stage]?.action}</span></div>
          <div className="kpi"><span className="l">Stage + RS regime</span><div><RegimeBadge reg={L.regime} /></div><span className="small muted">{REGIMES[L.regime]?.text}</span></div>
          <div className="kpi"><span className="l">{params.smaWeeks}-week SMA</span><b>{fmtNum(L.sma)}</b><span className="small muted">slope {sgn(L.smaSlopePct)}% over {params.slopeWeeks} weeks · price {sgn(L.pctFromSma, 1)}% from it</span></div>
          <div className="kpi"><span className="l">Mansfield RS vs market</span><b style={{ color: num(L.mrsM) ? (L.mrsM >= 0 ? "#16a34a" : "#dc2626") : undefined }}>{sgn(L.mrsM)}</b><span className="small muted">{num(L.mrsMSlope) ? (L.mrsMSlope > 0 ? "rising" : "falling") : "—"} ({sgn(L.mrsMSlope)} in {params.slopeWeeks} weeks){L.crossUp ? " · crossed above zero this week" : ""}</span></div>
          <div className="kpi"><span className="l">Mansfield RS vs sector</span><b style={{ color: num(L.mrsS) ? (L.mrsS >= 0 ? "#16a34a" : "#dc2626") : undefined }}>{sgn(L.mrsS)}</b><span className="small muted">{num(L.mrsSSlope) ? (L.mrsSSlope > 0 ? "rising" : "falling") : sectorLabel ? "—" : "no sector index"}</span></div>
          <div className="kpi"><span className="l">Base (last {params.baseWeeks} weeks)</span><b>{fmtNum(L.resistance)}</b><span className="small muted">resistance · support {fmtNum(L.support)} · volume {f2(L.relVol)}x its {params.volWeeks}-week average</span></div>
        </div>
      </div>

      {charts && <div className="card tight">
        <TvChart height={360} series={charts.price} sync={sync} title={`${sec.symbol} · weekly`} ohlcv={{ name: sec.symbol, tf: "W", bars: res.w }} legend logScale rangeKey={`wein:${sec.id}:p`} visibleRange={{ from: res.w.time[Math.max(0, res.w.time.length - 156)], to: res.w.time[res.w.time.length - 1] }} />
        {charts.vol && <TvChart height={80} series={charts.vol} sync={sync} rangeKey={`wein:${sec.id}:v`} visibleRange={{ from: res.w.time[Math.max(0, res.w.time.length - 156)], to: res.w.time[res.w.time.length - 1] }} />}
        <TvChart height={140} series={charts.rs} sync={sync} title="Mansfield RS" rangeKey={`wein:${sec.id}:rs`} visibleRange={{ from: res.w.time[Math.max(0, res.w.time.length - 156)], to: res.w.time[res.w.time.length - 1] }} />
        <div className="small muted" style={{ padding: "4px 4px 0" }}>
          SMA colour = stage: <b style={{ color: STAGE_COLOR[1] }}>Stage 1</b> · <b style={{ color: STAGE_COLOR[2] }}>Stage 2</b> · <b style={{ color: STAGE_COLOR[3] }}>Stage 3</b> · <b style={{ color: STAGE_COLOR[4] }}>Stage 4</b>.
          Arrows: <b style={{ color: "#16a34a" }}>2A</b> breakout, <b style={{ color: "#2563eb" }}>2B</b> pullback. Green volume bars are at least {params.breakoutVolume}x the previous {params.volWeeks}-week average.
          Histogram = Mansfield RS against the market (above zero = beating it over the last {params.rsWeeks} weeks); purple line = against the sector.
        </div>
      </div>}

      <div className="grid g2">
        <div className="card"><h3>Top-Down Check (Market → Sector → Stock)</h3>
          <table className="tbl"><tbody>
            <tr><td className="muted">Market ({benches?.m?.label || "—"}) stage</td><td><StageBadge stage={L.mktStage} short /></td><td><Tick ok={L.marketOk} /></td></tr>
            <tr><td className="muted">Sector ({sectorLabel || "none"}) stage</td><td><StageBadge stage={L.secStage} short /></td><td rowSpan={2}><Tick ok={L.sectorOk} /></td></tr>
            <tr><td className="muted">Sector Mansfield RS vs market</td><td>{sgn(L.secMrs)} {num(L.secMrsSlope) ? (L.secMrsSlope > 0 ? "rising" : "falling") : ""}</td></tr>
            <tr><td className="muted" title="Stage 2, Mansfield RS against the market above zero and rising, and above zero against the sector">Stock: Stage 2 with RS leadership</td><td><StageBadge stage={L.stage} short /></td><td><Tick ok={L.stockOk} /></td></tr>
            <tr><td><b>All three aligned</b></td><td>Leadership score <b>{f2(L.score)}</b></td><td><Tick ok={L.aligned} /></td></tr>
          </tbody></table>
          <div className="small muted" style={{ marginTop: 6 }}>Score = 0.6 × stock RS vs market + 0.4 × sector RS vs market. The market check is {gate === "s12" ? "Stage 1 or 2 (the guide's ranking protocol)" : "anything but Stage 4 (the guide's signal rule)"}.</div>
        </div>
        <div className="card"><h3>Signals & Stage Changes</h3>
          <div className="small" style={{ marginBottom: 6 }}>This week: {L.s2a ? <Badge kind="g">Stage 2A breakout</Badge> : null}{L.s2b ? <Badge kind="b">Stage 2B pullback</Badge> : null}{!L.s2a && !L.s2b ? <span className="muted">no entry signal</span> : null}
            {" "}· last 2A {ago(L.weeksSince2A)} · last 2B {ago(L.weeksSince2B)}</div>
          <table className="tbl compact"><thead><tr><th>Week</th><th>Event</th></tr></thead><tbody>
            {[...recent.map((e) => ({ time: e.time, el: e.type === "2A" ? <Badge kind="g">Stage 2A breakout</Badge> : <Badge kind="b">Stage 2B pullback</Badge> })),
              ...changes.map((c) => ({ time: c.time, el: <span><StageBadge stage={c.from} short /> → <StageBadge stage={c.to} short /></span> }))]
              .sort((a, b) => (a.time < b.time ? 1 : -1)).slice(0, 12).map((e, k) => <tr key={k}><td>{e.time}</td><td>{e.el}</td></tr>)}
          </tbody></table>
        </div>
      </div>

      <details className="card">
        <summary><b>Settings</b> <span className="small muted">(the guide's defaults; changes apply to this tab only, the nightly screen keeps the defaults)</span></summary>
        <div className="row wrap" style={{ gap: 10, marginTop: 8 }}>
          {[["smaWeeks", "Stage SMA (weeks)"], ["rsWeeks", "Mansfield RS base (weeks)"], ["baseWeeks", "Base resistance look-back (weeks)"], ["slopeWeeks", "Slope look-back (weeks)"], ["flatBand", "Flat SMA band (fraction, 0.005 = 0.5%)"], ["pullbackBand", "Stage 2B pullback zone (fraction)"], ["breakoutVolume", "Breakout volume (x average)"], ["volWeeks", "Volume average (weeks)"]].map(([k, l]) => (
            <label key={k} className="small lbl-ctl">{l} <input className="input sm" style={{ width: 80 }} value={pIn?.[k] ?? WEINSTEIN_DEFAULTS[k]} onChange={(e) => setPIn({ ...(pIn || {}), [k]: e.target.value })} /></label>))}
          <button className="btn sm" onClick={() => setPIn({})}>↺ Defaults</button>
        </div>
      </details>
    </div>
  );
}
