// Indices (Dec 2026): the exchanges' indices (Nifty, Sensex, S&P 500 ...) and our GQ house indices on one page, with
// level, returns, a chart, and how each is built (ⓘ). Weights of a GQ index open in the CW / EW hierarchy page, which
// holds its point-in-time constituents. Exchange-index weights and rulebooks belong to their providers and are not
// held here; the info card says so rather than inventing them.
import { IndexMembers } from "../components/IndexMembers.jsx";
import { useMemo, useState } from "react";
import { isHidden } from "../lib/features.js";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { navigate, href } from "../lib/router.js";
import { PageHead, Seg, Tabs, Pct, Loading, Empty } from "../components/ui.jsx";
import { DataTable } from "../components/DataTable.jsx";
import { TvChart, lineData } from "../components/TvChart.jsx";
import { loadInstrument } from "../lib/series.js";
import { indexCode, indexDescription } from "../../engine/indexNomenclature.js";
import { fmtNum } from "../lib/format.js";

const UNIV = { India: "india_indices", US: "us_indices", Global: "global_indices" };
const HS = ["1D", "1W", "1M", "3M", "6M", "12M", "YTD"];
const RANGES = [{ value: 365, label: "1Y" }, { value: 1826, label: "5Y" }, { value: 0, label: "All" }];

function provider(sec) {
  const s = `${sec.symbol} ${sec.name}`.toUpperCase();
  if (sec.universe === "india_indices") return /SENSEX|BSE|BANKEX/.test(s) ? "BSE (Asia Index)" : "NSE Indices";
  if (sec.universe === "us_indices") return /NASDAQ|NDX|COMP|SOX|BKX|I:BANK/.test(s) ? "Nasdaq" : /DOW|DJ/.test(s) ? "S&P Dow Jones Indices" : /RUSSELL|RUT/.test(s) ? "FTSE Russell" : /VIX/.test(s) ? "Cboe" : "S&P Dow Jones Indices";
  return `${sec.country || "local"} exchange / index provider`;
}
const exInfo = (sec) => `${sec.name} is published by ${provider(sec)}. The level shown is its official close in ${sec.currency || "local currency"}. Which companies it holds, their weights and the rules for changing them are set by the provider; this app stores the index level, not its rulebook or member weights.`;

export default function IndicesHub({ route }) {
  const d = useData();
  const q = route.query;
  const t = q.t === "gq" ? "gq" : q.t === "members" ? "members" : "ex";
  return (
    <div className="stack">
      <PageHead title="Indices" sub="Exchange indices are published by the exchanges and index providers. GQ indices are our own, built from the stocks in this app by a stated method." />
      <Tabs value={t} onChange={(v) => navigate("idx", { t: v })} tabs={[{ value: "ex", label: "Exchange indices" }, { value: "gq", label: "GQ indices" }, { value: "members", label: "Who is in an index" }]} />
      {t === "members" ? <IndexMembers /> : t === "ex" ? <ExchangeIndices d={d} q={q} /> : <GqIndices d={d} q={q} />}
    </div>
  );
}

function Info({ text }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="info-trigger" onClick={(e) => e.stopPropagation()}>
      <button className="btn sm ghost info-btn" title={text} aria-label="How this index is built" onClick={() => setOpen(!open)}>ⓘ</button>
      {open && <div className="info-pop" role="dialog"><div className="small">{text}</div><button className="btn sm" onClick={() => setOpen(false)}>Close</button></div>}
    </span>
  );
}

function ChartCard({ title, loadKey, load, info, links }) {
  const [range, setRange] = useState(365);
  const { data, loading } = useAsync(load, [loadKey]);
  const pts = useMemo(() => {
    if (!data?.time?.length) return [];
    const from = range ? new Date(Date.parse(data.time.at(-1)) - range * 86400000).toISOString().slice(0, 10) : "";
    const i0 = range ? Math.max(0, data.time.findIndex((x) => x >= from)) : 0;
    return lineData(data.time.slice(i0), data.close.slice(i0));
  }, [data, range]);
  return (
    <div className="card">
      <div className="row between wrap"><div className="h3">{title}</div><span className="row" style={{ gap: 6 }}>{links}<Seg value={range} options={RANGES} onChange={setRange} /></span></div>
      {info && <div className="small muted" style={{ margin: "4px 0 8px" }}>{info}</div>}
      {loading ? <Loading /> : pts.length ? <TvChart height={320} title={title} series={[{ id: "lvl", type: "line", data: pts, options: { lineWidth: 2 } }]} /> : <Empty>No history stored.</Empty>}
    </div>
  );
}

function ExchangeIndices({ d, q }) {
  const mkt = ["India", "US", "Global"].includes(q.m) ? q.m : d.settings.market === "US" ? "US" : "India";
  const rows = useMemo(() => d.rows.filter((r) => r.sec.universe === UNIV[mkt]), [d.rows, mkt]);
  const sel = rows.find((r) => r.id === q.id) || rows.find((r) => /NIFTY 50$|\^GSPC|\^FTSE/.test(r.sec.symbol)) || rows[0];
  return (
    <>
      <div className="row"><Seg value={mkt} options={["India", "US", "Global"]} onChange={(v) => navigate("idx", { t: "ex", m: v })} /><span className="small muted">{rows.length} indices</span></div>
      {sel && <ChartCard title={sel.sec.name} loadKey={sel.id} load={() => loadInstrument(d.api, { kind: "sec", id: sel.id }, d)} info={exInfo(sel.sec)} links={<a className="btn sm" href={href(`chart/${sel.id}`)}>Chart lab</a>} />}
      <div className="card">
        <DataTable rows={rows} exportName={`exchange indices ${mkt}`} selectedId={sel?.id} onRowClick={(r) => navigate("idx", { t: "ex", m: mkt, id: r.id })} pageSize={100} columns={[
          { key: "n", label: "Index", value: (r) => r.sec.name, render: (r) => <span className="row" style={{ gap: 4 }}><b>{r.sec.name}</b><Info text={exInfo(r.sec)} /></span> },
          { key: "s", label: "Symbol", value: (r) => r.sec.symbol },
          { key: "p", label: "Provider", value: (r) => provider(r.sec) },
          { key: "l", label: "Level", num: true, value: (r) => r.flat.close, render: (r) => fmtNum(r.flat.close, r.flat.close >= 100 ? 0 : 2) },
          ...HS.map((h) => ({ key: h, label: h, num: true, value: (r) => r.flat[`ret${h}`], render: (r) => <Pct v={r.flat[`ret${h}`]} /> })),
        ]} />
      </div>
    </>
  );
}

const KINDS = [["all", "All", () => true], ["mkt", "Markets", (k) => !/\|[SWA]:/.test(k)], ["sec", "Sectors", (k) => /\|[SW]:/.test(k)], ["ind", "India industries", (k) => /\|A:/.test(k)]];
function GqIndices({ d, q }) {
  const [txt, setTxt] = useState("");
  const kind = KINDS.find(([k]) => k === q.k) || KINDS[0];
  const rows = useMemo(() => d.rows.filter((r) => r.sec.universe === "house_indices" && kind[2](String(r.id)) && (!txt || `${r.sec.name} ${r.sec.symbol}`.toLowerCase().includes(txt.toLowerCase()))), [d.rows, txt, kind]);
  const keyOf = (r) => String(r.id).replace(/^h:/, "");
  const sel = rows.find((r) => r.id === q.id) || rows.find((r) => keyOf(r) === "CW|USD|G") || rows[0];
  const info = (r) => { try { return `${indexDescription(keyOf(r))} Code ${indexCode(keyOf(r))}.`; } catch { return "GQ house index."; } };
  return (
    <>
      <div className="row wrap"><Seg value={kind[0]} options={KINDS.map(([value, label]) => ({ value, label }))} onChange={(v) => navigate("idx", { t: "gq", k: v })} />
        <input className="input" placeholder="Filter: API, CDMO, India, Financials ..." value={txt} onChange={(e) => setTxt(e.target.value)} style={{ width: 280 }} /><span className="small muted">{rows.length} GQ indices with stored analysis · every level, sector and size: <a href={href("indices")}>CW / EW hierarchy</a></span></div>
      {sel && <ChartCard title={sel.sec.name} loadKey={sel.id} info={info(sel)} links={isHidden("indices") ? null : <a className="btn sm" href={href("indices", { key: keyOf(sel) })} title="Members and their CW / EW weights">Weights & members</a>}
        load={async () => { const s = await d.api.indexSeries(keyOf(sel)); return s ? { time: s.dates, close: s.level } : null; }} />}
      <div className="card">
        <DataTable rows={rows} exportName="GQ indices" selectedId={sel?.id} onRowClick={(r) => navigate("idx", { t: "gq", k: kind[0], id: r.id })} pageSize={100} columns={[
          { key: "n", label: "Index", value: (r) => r.sec.name, render: (r) => <span className="row" style={{ gap: 4 }}><b>{r.sec.name}</b><Info text={info(r)} /></span> },
          { key: "c", label: "Code", value: (r) => { try { return indexCode(keyOf(r)); } catch { return r.sec.symbol; } } },
          { key: "l", label: "Level", num: true, value: (r) => r.flat.close, render: (r) => fmtNum(r.flat.close, 0) },
          ...HS.map((h) => ({ key: h, label: h, num: true, value: (r) => r.flat[`ret${h}`], render: (r) => <Pct v={r.flat[`ret${h}`]} /> })),
          { key: "w", label: "", export: false, value: () => "", render: (r) => <a href={href("indices", { key: keyOf(r) })} onClick={(e) => e.stopPropagation()}>Weights</a> },
        ]} />
      </div>
    </>
  );
}
