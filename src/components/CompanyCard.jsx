// One card about a company, to read in half a minute or send as a picture: what it does, what looks good, what to look at, a year of price and returns.
// The two lists come from the same rule book as the Checks tab (engine/redFlags.js), so the card can never say something the checks do not.
import { useMemo, useRef, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { loadStatements, loadHolding } from "../lib/fundLoad.js";
import { loadInstrument } from "../lib/series.js";
import { downloadPage } from "../lib/pagePicture.js";
import { navigate } from "../lib/router.js";
import { fmtCapOf } from "../../engine/format.js";
import { redFlags, healthSummary } from "../../engine/redFlags.js";
import { officialSource, localCode } from "../../engine/officialSource.js";
import { Pct, Loading } from "./ui.jsx";
import { useReading, Points } from "./Sourced.jsx";
const RET = [["ret1D", "1D"], ["ret1M", "1M"], ["ret3M", "3M"], ["ret6M", "6M"], ["ret12M", "1Y"], ["retYTD", "YTD"]];
export function OfficialLink({ sec }) { const o = officialSource(sec); return o ? <span className="small muted">Check a figure at the source: <a href={o.url} target="_blank" rel="noreferrer">{o.name}</a>{o.direct ? "" : ` (search for ${localCode(sec)})`}</span> : null; }
function Year({ bars }) {
  const last = bars.time.at(-1) || "", from = `${+last.slice(0, 4) - 1}${last.slice(4)}`, p = bars.time.map((t, i) => [t, bars.close[i]]).filter((x) => x[0] >= from && x[1] > 0); if (p.length < 20) return null;
  const v = p.map((x) => x[1]), lo = Math.min(...v), hi = Math.max(...v), y = (x) => 8 + ((hi - x) / (hi - lo || 1)) * 84, pts = p.map((x, i) => `${(i / (p.length - 1)) * 400},${y(x[1]).toFixed(1)}`).join(" ");
  return <figure style={{ margin: 0 }}><svg viewBox="0 0 400 100" preserveAspectRatio="none" style={{ width: "100%", height: 120, display: "block" }} role="img" aria-label={`Price over one year, from ${v[0]} to ${v.at(-1)}`}><polygon points={`0,100 ${pts} 400,100`} fill="var(--ink)" opacity=".08" /><polyline points={pts} fill="none" stroke="var(--ink)" strokeWidth="2" vectorEffect="non-scaling-stroke" /></svg><figcaption className="small muted row"><span>{p[0][0]}</span><span className="spacer" /><span>Low {lo.toLocaleString("en-IN")}, high {hi.toLocaleString("en-IN")}</span><span className="spacer" /><span>{p.at(-1)[0]}</span></figcaption></figure>;
}
const List = ({ l, none }) => (l.length ? <ul className="src-points">{l.slice(0, 5).map((x) => <li key={x.key}><b>{x.label}</b>{x.detail ? `: ${x.detail}` : ""}</li>)}</ul> : <div className="small muted">{none}</div>);
export function CompanyCard({ sec, about }) {
  const d = useData(), ref = useRef(null), [busy, setBusy] = useState(false), rep = useReading("report", sec.id), flat = d.rowById?.get(sec.id)?.flat, india = sec.country === "India";
  const { data, loading } = useAsync(async () => { const [fs, holding, bars, filings] = await Promise.all([loadStatements(d, sec).catch(() => null), loadHolding(sec).catch(() => null), loadInstrument(d.api, { kind: "sec", id: sec.id }, d).catch(() => null), india && d.api.filings ? d.api.filings({ since: new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10), ids: [sec.id] }).then((x) => (x.length ? x : null)).catch(() => null) : null]); return { fs, holding, bars, filings }; }, [sec.id]);
  const hs = useMemo(() => (data?.fs ? healthSummary(redFlags({ fs: data.fs, holding: data.holding, filings: data.filings })) : null), [data]);
  if (loading) return <Loading what={sec.name} />;
  const words = rep.data?.summary || about || "", pos = rep.data?.sections?.find((s) => /strength|good|positive/i.test(s.title)), neg = rep.data?.sections?.find((s) => /risk|concern|watch|negative/i.test(s.title));
  const save = async () => { setBusy(true); try { await downloadPage(ref.current, "png", { name: `${sec.symbol}_card`, title: `${sec.name}`, subtitle: `GQ XRayDar, data to ${d.info?.asOf || ""}` }); } finally { setBusy(false); } };
  return <div className="card stack company-card" ref={ref} style={{ gap: 12 }}>
    <div className="row wrap" style={{ gap: 8 }}><h3 style={{ margin: 0 }}>{sec.name} ({sec.symbol})</h3><span className="muted small">{[sec.country, sec.sector, sec.industryGroup].filter(Boolean).join(", ")}</span><span className="spacer" /><b>{fmtCapOf(sec)}</b><button className="btn sm" data-html2canvas-ignore disabled={busy} onClick={save}>{busy ? "Saving…" : "Save as picture"}</button></div>
    {words && <p style={{ margin: 0, lineHeight: 1.55 }}>{words.length > 520 ? `${words.slice(0, 520).replace(/\s+\S*$/, "")}…` : words}</p>}
    {data?.bars && <Year bars={data.bars} />}
    <div className="row wrap" style={{ gap: 14 }}>{RET.map(([k, l]) => <span key={k}><span className="small muted">{l}</span> <b><Pct v={flat?.[k] == null ? null : flat[k] / 100} /></b></span>)}</div>
    <div className="grid g2"><div><h4>What looks good</h4>{hs ? <List l={hs.good} none="No check came out clean." /> : <div className="small muted">No statements are stored for this company.</div>}{pos && <Points list={pos.points.slice(0, 2)} />}</div><div><h4>What to look at</h4>{hs ? <List l={hs.look} none="No check raised a flag." /> : null}{neg && <Points list={neg.points.slice(0, 2)} />}</div></div>
    <div className="small muted">The two lists are fixed rules on the filed statements, not opinions. Analyst ratings are not shown: they need a paid licence. <a href={`#/stock/${sec.id}?view=fa&tab=checks`} onClick={(e) => { e.preventDefault(); navigate(`stock/${sec.id}`, { view: "fa", tab: "checks" }); }}>All checks</a></div><OfficialLink sec={sec} /></div>;
}
