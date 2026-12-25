// Industry map, market mood and the one-picture view (tracker 21.3-01 and 21.3-01.1). Counts of today's stored rows; maths in engine/marketPicture.js.
import { useMemo, useRef, useState } from "react";
import { useData } from "../data/store.jsx";
import { PageHead, Seg, Select, Empty } from "./ui.jsx";
import { DataTable } from "./DataTable.jsx";
import { Treemap, divergingColor } from "./Treemap.jsx";
import { Ic } from "./Ic.jsx";
import { downloadPage } from "../lib/pagePicture.js";
import { capOf } from "../../engine/turnover.js";
import { marketMood, industryMap, quadrant, MOOD_BANDS } from "../../engine/marketPicture.js";
import { MarketPoster } from "./MarketPoster.jsx";

const MKT = { India: "India", US: "United States", Global: null };
const pct = (v, d = 0) => (v == null ? "—" : `${v > 0 ? "+" : ""}${v.toFixed(d)}%`);
function Mood({ m }) {
  if (m.score == null) return <Empty>Not enough stocks to read a mood.</Empty>;
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="row wrap" style={{ gap: 16, alignItems: "baseline" }}><span style={{ fontSize: "calc(44px * var(--fs, 1))", fontWeight: 700, lineHeight: 1 }}>{Math.round(m.score)}</span><span><b>{m.band}</b> <span className="muted">out of 100, from {m.stocks.toLocaleString("en-IN")} stocks</span></span></div>
      <div className="mood-bar" role="img" aria-label={`${Math.round(m.score)} of 100, ${m.band}`}>{MOOD_BANDS.map(([to, l]) => <span key={to} className={l === m.band ? "on" : ""}>{l}</span>)}<i style={{ left: `${m.score}%` }} /></div>
      <div className="stack" style={{ gap: 8 }}>{m.parts.map((p) => <div key={p.key} className="mood-part"><span>{p.label}</span><span className="mood-track"><i style={{ width: `${p.pct}%` }} /></span><b>{p.pct.toFixed(0)}%</b><span className="small muted">{p.note || `${p.yes.toLocaleString("en-IN")} of ${p.n.toLocaleString("en-IN")}`}</span></div>)}</div>
      <div className="small muted">The mood is the plain average of these five shares. 50 means as many stocks doing well as badly. It describes the last close; it does not say what comes next.</div>
    </div>
  );
}
export function MarketPicture({ mode, tabs }) {
  const d = useData(), ref = useRef(null);
  const [mkt, setMkt] = useState(["India", "US", "Global"].includes(d.settings.market) ? d.settings.market : "India");
  const [min, setMin] = useState("100000000"), [by, setBy] = useState("rs"), [busy, setBusy] = useState(false), [detail, setDetail] = useState("industryGroup"), [n500, setN500] = useState(true);
  const scope = mkt === "India" ? (n500 ? "nifty500" : "india") : mkt === "US" ? "us" : "global";
  const pool = useMemo(() => d.rows.filter((r) => r.sec.assetClass === "Stock" && !r.sec.dormant && (!MKT[mkt] || r.sec.country === MKT[mkt]) && (!+min || capOf(r.sec) >= +min)), [d.rows, mkt, min]);
  const mood = useMemo(() => marketMood(pool), [pool]);
  const inds = useMemo(() => industryMap(pool, { by: MKT[mkt] ? "industryGroup" : "gicsIndustryGroup" }), [pool, mkt]);
  const items = useMemo(() => inds.map((x) => ({ key: x.name, size: x.n, label: x.name, sub: by === "rs" ? `Strength ${x.rs == null ? "—" : Math.round(x.rs)} · EPS ${pct(x.eps)}` : `EPS ${pct(x.eps)} · Strength ${x.rs == null ? "—" : Math.round(x.rs)}`, color: by === "rs" ? divergingColor(x.rs == null ? null : x.rs - 50, 30) : divergingColor(x.eps, 40),
    title: x.name, tip: [["Companies", x.n], ["Strength (0 to 100)", x.rs == null ? "—" : Math.round(x.rs)], ["EPS growth, middle company", pct(x.eps)], ["Return 3M, middle company", pct(x.ret3M, 1)], ["Above 200-day average", x.above == null ? "—" : `${x.above.toFixed(0)}%`]] })), [inds, by]);
  const map = (h) => (items.length ? <Treemap items={items} height={h} /> : <Empty>No industry has three or more stocks of this size.</Empty>);
  const save = async (kind) => { setBusy(true); try { await downloadPage(ref.current, kind, { name: `market_picture_${mkt}`, title: `${mkt} market in one picture`, bare: true }); } finally { setBusy(false); } };
  return (
    <div className="page">
      <PageHead title="Market Macro Analytics" sub="How the market is doing underneath the index: industry by industry, and as one mood reading." />
      {tabs}
      <div className="row wrap" style={{ gap: 10, margin: "12px 0" }}>
        <Seg value={mkt} onChange={setMkt} options={Object.keys(MKT).map((k) => ({ value: k, label: k }))} />
        <Select label="Company size" value={min} onChange={(v) => setMin(v || "0")} options={[["0", "All companies"], ["100000000", "$100M and above"], ["1000000000", "$1B and above"], ["10000000000", "$10B and above"]].map(([value, label]) => ({ value, label }))} />
        {mode === "map" && <Seg value={by} onChange={setBy} options={[{ value: "rs", label: "Colour: strength" }, { value: "eps", label: "Colour: EPS growth" }]} />}
        {mode === "picture" && mkt === "India" && <Seg value={n500 ? "n" : "a"} onChange={(v) => setN500(v === "n")} options={[{ value: "n", label: "Mood: Nifty 500" }, { value: "a", label: "Mood: all India" }]} />}
        {mode === "picture" && MKT[mkt] && <Seg value={detail} onChange={setDetail} options={[{ value: "industryGroup", label: "Industries" }, { value: "subIndustry", label: "Finer industries" }]} />}
        {mode === "picture" && <><button className="btn sm primary" disabled={busy} onClick={() => save("png")}><Ic n="down" /> {busy ? "Making it…" : "Download picture"}</button><button className="btn sm" disabled={busy} onClick={() => save("pdf")}>PDF</button></>}
      </div>
      {mode === "mood" && <div className="card"><h3>Market Mood: {mkt}</h3><Mood m={mood} /></div>}
      {mode === "map" && <>
        <div className="card"><h3>Industry Map: {mkt}</h3>{map(560)}<div className="small muted" style={{ marginTop: 8 }}>A bigger tile has more companies. Green is stronger, red is weaker. Strength is the middle company's rank against its whole market over the past year (0 to 100). EPS growth is the middle company's profit per share against a year ago.</div></div>
        <DataTable title="Industries" exportName={`industry_map_${mkt}`} tableId="industry-map" rows={inds} rowKey={(r) => r.name} pageSize={60} initialSort={{ key: "rs", dir: "desc" }} columns={[
          { key: "name", label: "Industry", value: (r) => r.name }, { key: "sector", label: "Sector", value: (r) => r.sector }, { key: "n", label: "Companies", num: true, value: (r) => r.n }, { key: "rs", label: "Strength", num: true, value: (r) => r.rs, render: (r) => (r.rs == null ? "—" : Math.round(r.rs)) },
          { key: "eps", label: "EPS growth", num: true, value: (r) => r.eps, render: (r) => pct(r.eps, 1) }, { key: "ret3M", label: "Return 3M", num: true, value: (r) => r.ret3M, render: (r) => pct(r.ret3M, 1) }, { key: "above", label: "Above 200-day average", num: true, value: (r) => r.above, render: (r) => (r.above == null ? "—" : `${r.above.toFixed(0)}%`) }, { key: "q", label: "Where it sits", value: (r) => quadrant(r) || "—" }]} />
      </>}
      {mode === "picture" && <MarketPoster ref={ref} mkt={mkt} scope={scope} rows={pool} by={MKT[mkt] ? detail : "gicsIndustryGroup"} asOf={d.info?.asOf} />}
    </div>
  );
}
