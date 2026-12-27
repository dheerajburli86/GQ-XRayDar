// Daily / weekly / monthly market briefs written from stored calculations.
// One brief per market (owner, 2026-12-03): India, US and Global are separate; Global can be narrowed to any country.
import { useMemo, useState } from "react";
import { MarketNotes } from "../components/MarketNotes.jsx";
import { useRoute, navigate } from "../lib/router.js";
import { Tabs } from "../components/ui.jsx";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { copyText, downloadBlob } from "../lib/exporters.js";
import { PageHead, Seg, Select, Loading, ErrorBox, MarketBar } from "../components/ui.jsx";
import { writeBrief } from "../../engine/briefs.js";
import { breadthDivergence } from "../../engine/breadth.js";
import { changeOver } from "../lib/indexMath.js";
import { fmtPct } from "../lib/format.js";

// Standard brief template (Shankar Sir, Dec 2026): gaining sectors on green, declining on light pink, every signed
// percentage in the text coloured the same way.
const toneOf = (v) => (v == null ? "" : v > 0.005 ? "up" : v < -0.005 ? "dn" : "flat");
function Toned({ text }) {
  const parts = String(text).split(/([+\-−]\d[\d,]*(?:\.\d+)?\s?%)/);
  return <>{parts.map((p, i) => (i % 2 ? <span key={i} className={/^[-−]/.test(p) ? "neg" : "pos"}><b>{p}</b></span> : p))}</>;
}
function SectorBoard({ sectors, bars, period, gc, ge, label }) {
  const rows = sectors.map((s) => ({ name: s.name, v: changeOver(s.series, bars) })).filter((x) => x.v != null).sort((a, b) => b.v - a.v);
  const idx = [[`${label} CW`, changeOver(gc, bars)], [`${label} EW`, changeOver(ge, bars)]].filter(([, v]) => v != null);
  if (!rows.length && !idx.length) return null;
  const up = rows.filter((r) => r.v > 0).length;
  return (
    <div className="card brief-board" style={{ maxWidth: 980, width: "100%", boxSizing: "border-box" }}>
      <div className="row between wrap"><h3 style={{ margin: 0 }}>Sector board · {period}</h3>
        <span className="small"><span className="pos"><b>{up}</b> gaining</span> · <span className="neg"><b>{rows.length - up}</b> declining</span></span></div>
      {idx.length > 0 && <div className="brief-idx">{idx.map(([n, v]) => <div key={n} className={`brief-tile ${toneOf(v)}`}><span>{n}</span><b className="mono">{fmtPct(v, 2)}</b></div>)}</div>}
      <div className="brief-grid">{rows.map((r) => <div key={r.name} className={`brief-tile ${toneOf(r.v)}`} title={`${r.name}: ${fmtPct(r.v, 2)} over the ${period} period`}><span>{r.name}</span><b className="mono">{fmtPct(r.v, 2)}</b></div>)}</div>
    </div>
  );
}

const MARKETS = [{ value: "C:India", label: "India" }, { value: "C:United States", label: "US" }, { value: "G", label: "Global" }];

const VIEWS = [{ value: "brief", label: "Brief from the numbers" }, { value: "notes", label: "Market commentary" }];
export default function Briefs() {
  const r = useRoute(), v = r.query.v === "notes" ? "notes" : "brief";
  return <><Tabs value={v} onChange={(x) => navigate("briefs", x === "notes" ? { v: x } : {})} tabs={VIEWS} />{v === "notes" ? <MarketNotes /> : <BriefPage />}</>;
}
function BriefPage() {
  const d = useData();
  const [period, setPeriod] = useState("weekly");
  const [market, setMarket] = useState(() => ({ India: "C:India", US: "C:United States", Global: "G" }[d.settings.market] || "C:India"));
  const [gCountry, setGCountry] = useState("");
  const [copied, setCopied] = useState(null);
  const scope = market === "G" && gCountry ? `C:${gCountry}` : market;
  const isG = scope === "G";
  const label = isG ? "Global" : scope.slice(2) === "United States" ? "US" : scope.slice(2);
  const idx = useMemo(() => {
    const has = new Set(d.indices.map((x) => x.key));
    const fam = isG || !has.has(`CW|LCL|${scope}`) ? "USD" : "LCL";
    const ccy = fam === "USD" ? "USD" : d.secs.find((x) => x.country === scope.slice(2) && x.currency)?.currency || "local currency";
    const sectors = isG ? [] : d.indices.filter((x) => x.key.startsWith(`CW|${fam}|${scope}|S:`) && !x.key.slice(`CW|${fam}|${scope}|S:`.length).includes("|")).map((x) => ({ key: x.key, name: x.key.split("|S:")[1] }));
    return { fam, ccy, sectors, cw: `CW|${fam}|${scope}`, ew: `EW|${fam}|${scope}` };
  }, [d.indices, d.secs, scope, isG]);
  const { data, loading, error } = useAsync(async () => {
    const [gc, ge, br, rot, ewcw] = await Promise.all([d.api.indexSeries(idx.cw), d.api.indexSeries(idx.ew), d.api.breadth(scope), d.api.rotation(scope), d.api.ewcw()]);
    const regions = isG ? await Promise.all(d.regions.map(async (r) => ({ name: r, series: await d.api.indexSeries(`CW|USD|R:${r}`) }))) : [];
    const countries = isG ? await Promise.all(d.countries.map(async (c) => ({ name: c, series: await d.api.indexSeries(`CW|USD|C:${c}`) }))) : [];
    const sectors = await Promise.all(idx.sectors.map(async (s) => ({ name: s.name, series: await d.api.indexSeries(s.key) })));
    return { gc, ge, br, rot, ewcw, regions, countries, sectors };
  }, [scope, idx.cw]);
  const rows = useMemo(() => (isG ? d.rows : d.rows.filter((r) => r.sec.country === scope.slice(2))), [d.rows, scope, isG]);
  const controls = (
    <>
      {market === "G" && <Select value={gCountry} onChange={(v) => setGCountry(v || "")} allowEmpty="Whole world" options={[...d.countries.filter((c) => c !== "India" && c !== "United States").map((c) => ({ value: c, label: c }))]} />}
      <Seg value={period} options={["daily", "weekly", "monthly"]} onChange={setPeriod} />
    </>
  );
  if (error) return <div className="stack"><MarketBar value={market} options={MARKETS} onChange={(v) => { setMarket(v); setGCountry(""); d.setSetting("market", { "C:India": "India", "C:United States": "US", G: "Global" }[v]); }} /><PageHead title="Market briefs">{controls}</PageHead><ErrorBox error={error} /></div>;
  if (loading || !data) return <div className="stack"><MarketBar value={market} options={MARKETS} onChange={(v) => { setMarket(v); setGCountry(""); d.setSetting("market", { "C:India": "India", "C:United States": "US", G: "Global" }[v]); }} /><PageHead title="Market briefs">{controls}</PageHead><Loading what={`${label} brief inputs`} /></div>;
  const bars = { daily: 1, weekly: 5, monthly: 21 }[period];
  const since = data.br?.dates?.[Math.max(0, data.br.dates.length - 1 - bars)];
  const ewcwRow = data.ewcw.find((e) => e.pairKey === `${idx.fam}|${scope}`) || data.ewcw.find((e) => e.pairKey === `USD|${scope}`);
  // the date of THIS market's own newest index point (India / US / a country can end on a different day from the run's overall as-of)
  const marketAsOf = (data.gc?.dates?.length ? data.gc.dates[data.gc.dates.length - 1] : null) || d.info.asOf;
  const brief = writeBrief({ period, asOf: marketAsOf, sinceDate: since, market: { label, scopeKey: scope, ccy: idx.ccy }, global: { CW: data.gc, EW: data.ge },
    regions: data.regions.filter((r) => r.series), countries: data.countries.filter((c) => c.series), sectors: data.sectors.filter((s) => s.series),
    breadth: { global: data.br }, rotation: data.rot || [], regimes: d.regimes, ewcwGlobal: ewcwRow, rows, divergence: data.gc && data.br ? breadthDivergence(data.gc, data.br, bars < 5 ? 5 : bars) : null });
  const text = `${brief.title} — ${brief.asOf}\n\n${brief.sections.map((s) => `${s.title}\n${s.lines.map((l) => `- ${l}`).join("\n")}`).join("\n\n")}\n\n${brief.note}\n`;
  return (
    <div className="stack">
      <MarketBar value={market} options={MARKETS} onChange={(v) => { setMarket(v); setGCountry(""); d.setSetting("market", { "C:India": "India", "C:United States": "US", G: "Global" }[v]); }} />
      <PageHead title="Market briefs" sub="Automated research summaries, one per market. Every number comes from the stored index, breadth, rotation and signal calculations for the date shown.">
        {controls}
        <button className="btn sm" onClick={() => copyText(text).then((ok) => setCopied(ok ? "Copied" : "Select the text and press Ctrl+C"))}>{copied || "Copy"}</button>
        <button className="btn sm" onClick={() => downloadBlob(new Blob([text], { type: "text/markdown" }), `gq_${label.replace(/\s+/g, "_")}_${period}_brief_${brief.asOf}.md`)}>Download</button>
      </PageHead>
      <SectorBoard sectors={data.sectors.filter((x) => x.series)} bars={bars} period={period} gc={data.gc} ge={data.ge} label={label} />
      <div className="card brief" style={{ maxWidth: 980, width: "100%", boxSizing: "border-box" }}>
        <h2>{brief.title} · {brief.asOf}</h2>
        {marketAsOf !== d.info.asOf && <p className="small muted">{label} data runs to {marketAsOf}; the latest date across all markets is {d.info.asOf}.</p>}
        {!data.gc && <p className="muted">No stored {label} index series yet.</p>}
        {brief.sections.map((s) => <div key={s.title} style={{ marginBottom: 10 }}><h3>{s.title}</h3>{s.lines.map((l, i) => <p key={i}><Toned text={l} /></p>)}</div>)}
        <div className="small muted">{brief.note}</div>
      </div>
    </div>
  );
}
