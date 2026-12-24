// More of the Portfolio manager (tracker 22.1-02, 04, 06, 07): all holdings as charts with indicators on the portfolio line, a comparison with other
// portfolios, mutual funds and indices over any dates, everything a person owns on one page, and one-click questions to the GQ Agent.
import { useCallback, useEffect, useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { usePersistent, uid } from "../lib/storage.js";
import { localToday } from "../lib/today.js";
import { loadInstrument } from "../lib/series.js";
import { encodeRef, decodeRef } from "../lib/instruments.js";
import { loadFxMap, makeFxAt, usePmsData, stampCash } from "../lib/pmsData.js";
import { href } from "../lib/router.js";
import { Seg, Select, Check, Loading, Empty, StockLink, Pct, Kpi } from "./ui.jsx";
import { DataTable } from "./DataTable.jsx";
import { InstrumentPicker } from "./pickers.jsx";
import { TvChart, ChartSync, lineData, candleData, PALETTE } from "./TvChart.jsx";
import { openAgent } from "./AgentPanel.jsx";
import { sma, rsi } from "../../engine/indicators.js";
import { allocation, riskStats, concentration } from "../../engine/portfolio.js";
import { adjustNav, prepareFunds } from "../../engine/mutualFunds.js";
import { compareLines, commonWindow } from "../../engine/compareLines.js";
import { ASSET_KINDS, kindLabel, cleanAsset, valueAssets, byClass } from "../../engine/otherAssets.js";

const pc = (v, dp = 1) => (v == null || !Number.isFinite(v) ? "—" : `${v > 0 ? "+" : ""}${(v * 100).toFixed(dp)}%`);
const cls = (v) => (v > 0 ? "pos" : v < 0 ? "neg" : "");

// ---------------------------------------------------------------- charts
function HoldingChart({ r, avgs, bars }) {
  const d = useData();
  const { data: px, loading } = useAsync(() => loadInstrument(d.api, decodeRef(r.ref, d), d), [r.ref]);
  const series = useMemo(() => {
    if (!px?.time?.length) return null;
    const n = Math.max(0, px.time.length - bars), cut = (a) => a.slice(n);
    const out = [{ type: "candlestick", data: candleData({ time: cut(px.time), open: cut(px.open), high: cut(px.high), low: cut(px.low), close: cut(px.close) }) }];
    if (avgs) [[50, PALETTE[1]], [200, PALETTE[2]]].forEach(([k, color]) => out.push({ type: "line", data: lineData(cut(px.time), cut(sma(px.close, k))), options: { color, lineWidth: 1.5, title: `${k}-day` } }));
    return out;
  }, [px, avgs, bars]);
  return (
    <div className="card stack" style={{ gap: 6 }}>
      <div className="row between"><span>{r.sec ? <StockLink sec={r.sec} /> : <b>{r.label}</b>} <span className="small muted">{r.weight != null ? `${(r.weight * 100).toFixed(1)}% of the portfolio` : ""}</span></span><b className={cls(r.unrealPct)} title="Profit or loss since you bought">{pc(r.unrealPct)}</b></div>
      {series ? <TvChart series={series} height={220} title={r.label} rangeKey={`${r.ref}${bars}`} /> : <div className="small muted" style={{ height: 220 }}>{loading ? "Loading…" : "No price history."}</div>}
    </div>
  );
}
export function PortfolioCharts({ openRows, hist, name }) {
  const [ui, setUi] = usePersistent("portfolio.charts", { a50: true, a200: true, rsi: true, avgs: true, bars: 250 });
  const [n, setN] = useState(12);
  const [sync] = useState(() => new ChartSync());
  const set = (p) => setUi({ ...ui, ...p });
  const rows = useMemo(() => [...openRows].sort((a, b) => (b.weight || 0) - (a.weight || 0)), [openRows]);
  const line = useMemo(() => {
    if (!hist?.dates.length) return null;
    const v = hist.twr.map((x) => x * 100), t = hist.dates, add = (on, k, color) => (on && v.length > k ? [{ type: "line", data: lineData(t, sma(v, k)), options: { color, lineWidth: 1.5, title: `${k}-day average` } }] : []);
    return { main: [{ type: "line", data: lineData(t, v), options: { color: PALETTE[0], lineWidth: 2, title: name } }, ...add(ui.a50, 50, PALETTE[1]), ...add(ui.a200, 200, PALETTE[2])], rsi: v.length > 20 ? [{ type: "line", data: lineData(t, rsi(v, 14)), options: { color: PALETTE[6], lineWidth: 1.5, title: "RSI 14" }, priceLines: [{ price: 70, color: "#64748b" }, { price: 30, color: "#64748b" }] }] : null, n: v.length };
  }, [hist, ui.a50, ui.a200, name]);
  return (
    <div className="stack">
      <div className="card stack">
        <div className="row wrap between" style={{ gap: 10 }}><h3 style={{ margin: 0 }}>The Portfolio as a Chart</h3><span className="row wrap" style={{ gap: 12 }}><Check checked={ui.a50} onChange={(v) => set({ a50: v })}>50-day average</Check><Check checked={ui.a200} onChange={(v) => set({ a200: v })}>200-day average</Check><Check checked={ui.rsi} onChange={(v) => set({ rsi: v })}>RSI</Check></span></div>
        {!line ? <Empty>No daily prices to draw yet.</Empty> : <><TvChart series={line.main} height={300} sync={sync} legend title={name} />{ui.rsi && line.rsi && <TvChart series={line.rsi} height={120} sync={sync} title="RSI" />}
          <div className="small muted">Time-weighted: starts at 100 on your first trade, with money you added or took out removed.{line.n <= 200 ? ` An average appears once the portfolio has enough days (${line.n} so far).` : ""}</div></>}
      </div>
      <div className="row wrap" style={{ gap: 12 }}><h3 style={{ margin: 0 }}>Every Holding</h3><Seg value={String(ui.bars)} onChange={(v) => set({ bars: +v })} options={[{ value: "125", label: "6M" }, { value: "250", label: "1Y" }, { value: "750", label: "3Y" }]} /><Check checked={ui.avgs} onChange={(v) => set({ avgs: v })}>50 and 200-day averages</Check><a className="btn sm" href={href("tiles", { refs: rows.slice(0, 12).map((r) => r.ref).join(","), cols: 3 })}>Open in Multi-Tile Charts</a></div>
      <div className="pf-tiles">{rows.slice(0, n).map((r) => <HoldingChart key={r.ref} r={r} avgs={ui.avgs} bars={ui.bars} />)}</div>
      {rows.length > n && <button className="btn sm" onClick={() => setN(n + 12)}>Show 12 more ({rows.length - n} left)</button>}
    </div>
  );
}

// ---------------------------------------------------------------- comparison
/** Works out another portfolio's own line (its trades, in the shown currency) and hands it up. */
function OtherPortfolio({ pf, base, onLine }) {
  const d = useData(), p = useMemo(() => ({ ...pf, txs: stampCash(pf), base, benchmark: null }), [pf, base]);
  const { hist } = usePmsData(p, d);
  useEffect(() => { if (hist?.dates.length) onLine(pf.id, { key: `p:${pf.id}`, label: pf.name, dates: hist.dates, values: hist.twr }); }, [hist, pf.id, pf.name, onLine]);
  return null;
}
function useFunds() {
  const d = useData();
  const { data, loading } = useAsync(() => (d.api.mfSchemes ? d.api.mfSchemes() : []), [d.api]);
  const funds = useMemo(() => prepareFunds(data || [], localToday()).filter((r) => r.opt === "Growth" || r.opt === "ETF"), [data]);
  return { funds, loading: loading && !data, byCode: useMemo(() => new Map((data || []).map((r) => [String(r.code), r])), [data]) };
}
const fundLabel = (r) => `${r.title || r.fund || r.name}${r.plan ? ` (${r.plan})` : ""}`;
function FundPicker({ funds, onPick, placeholder = "Search a mutual fund…" }) {
  const [q, setQ] = useState(""), w = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hits = useMemo(() => (q.trim().length < 3 ? [] : funds.filter((r) => { const s = `${r.title} ${r.name} ${r.amc} ${r.plan || ""} ${r.isin || ""}`.toLowerCase(); return w.every((x) => s.includes(x)); }).sort((a, b) => (b.plan === "Direct") - (a.plan === "Direct") || (b.fund_aum_cr || 0) - (a.fund_aum_cr || 0)).slice(0, 20)), [q, funds]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="cmd" style={{ maxWidth: 320, minWidth: 280 }}><span className="ico">⌕</span><input placeholder={placeholder} value={q} onChange={(e) => setQ(e.target.value)} />{hits.length > 0 && <div className="dropdown">{hits.map((r) => <div key={r.code} className="it" onMouseDown={() => { onPick(r); setQ(""); }}><span>{fundLabel(r)}</span><span className="muted small">{r.sub}</span></div>)}</div>}</div>;
}
export function PortfolioCompare({ pf, pfs, hist, base }) {
  const d = useData(), { funds, byCode } = useFunds();
  const [cfg0, setCfg] = usePersistent("portfolio.compare", {});
  const cfg = { pfs: [], funds: [], refs: ["x"], ...(cfg0?.[pf.id] || {}) }, put = (p) => setCfg({ ...(cfg0 || {}), [pf.id]: { ...cfg, ...p } });
  const refs = cfg.refs[0] === "x" ? (pf.benchmark ? [pf.benchmark] : []) : cfg.refs; // untouched: start with the portfolio's own benchmark
  const [others, setOthers] = useState({});
  const onLine = useCallback((id, l) => setOthers((o) => ({ ...o, [id]: l })), []);
  const picked = pfs.filter((p) => p.id !== pf.id && cfg.pfs.includes(p.id));
  const { data: ext, loading } = useAsync(async () => {
    const insts = await Promise.all(refs.map((r) => loadInstrument(d.api, decodeRef(r, d), d).catch(() => null)));
    const fx = makeFxAt(await loadFxMap(d.api, [base, "INR", ...insts.filter(Boolean).map((x) => x.currency)]), base), out = [];
    insts.forEach((x, i) => { if (x?.time?.length) out.push({ key: `r:${refs[i]}`, label: x.label || decodeRef(refs[i], d)?.label, dates: x.time, values: x.close.map((c, k) => { const f = fx(x.currency, x.time[k]); return f == null ? null : c * f; }) }); });
    for (const code of cfg.funds) { const { nav, splits } = await d.api.mfNav(code).catch(() => ({ nav: [], splits: [] })); const p = adjustNav(nav, splits); if (p.length) out.push({ key: `f:${code}`, code, label: null, dates: p.map((x) => x.d), values: p.map((x) => { const f = fx("INR", x.d); return f == null ? null : x.nav * f; }) }); }
    return out;
  }, [refs.join(), cfg.funds.join(), base]);
  const pickedKey = picked.map((p) => p.id).join();
  const lines = useMemo(() => [
    ...(hist?.dates.length ? [{ key: `p:${pf.id}`, label: pf.name, dates: hist.dates, values: hist.twr }] : []), ...picked.map((p) => others[p.id]).filter(Boolean),
    ...(ext || []).map((l) => (l.code ? { ...l, label: byCode.get(String(l.code)) ? fundLabel(byCode.get(String(l.code))) : `Fund ${l.code}` } : l)),
  ], [hist, pf, pickedKey, others, ext, byCode]); // eslint-disable-line react-hooks/exhaustive-deps
  const win = commonWindow(lines), from = cfg.from || win?.from, to = cfg.to || win?.to;
  const res = useMemo(() => (from && to && from < to ? compareLines(lines, { from, to }) : { lines: [], late: [] }), [lines, from, to]);
  const color = (k) => PALETTE[Math.max(0, lines.findIndex((l) => l.key === k)) % PALETTE.length];
  const series = useMemo(() => res.lines.map((l) => ({ type: "line", data: lineData(l.dates, l.idx), options: { color: color(l.key), lineWidth: l.key === `p:${pf.id}` ? 3 : 2, title: l.label } })), [res]); // eslint-disable-line react-hooks/exhaustive-deps
  const quick = (m) => { if (!win) return; const e = new Date(`${win.to}T00:00:00Z`); e.setUTCMonth(e.getUTCMonth() - m); put({ from: e.toISOString().slice(0, 10), to: null }); };
  const remove = (k) => (k.startsWith("p:") ? put({ pfs: cfg.pfs.filter((x) => `p:${x}` !== k) }) : k.startsWith("f:") ? put({ funds: cfg.funds.filter((x) => `f:${x}` !== k) }) : put({ refs: refs.filter((x) => `r:${x}` !== k) }));
  const C = (key, label) => ({ key, label, num: true, value: (r) => r[key], render: (r) => <span className={cls(r[key])}>{pc(r[key])}</span> });
  return (
    <div className="stack">
      {picked.map((p) => <OtherPortfolio key={p.id} pf={p} base={base} onLine={onLine} />)}
      <div className="card stack">
        <h3>Compare Over Any Dates</h3>
        <div className="row wrap" style={{ gap: 10 }}>
          {pfs.length > 1 && <Select label="Add a portfolio" value="" allowEmpty="Choose…" onChange={(v) => v && put({ pfs: [...new Set([...cfg.pfs, v])] })} options={pfs.filter((p) => p.id !== pf.id && !cfg.pfs.includes(p.id) && (p.txs || []).length).map((p) => ({ value: p.id, label: p.name }))} />}
          <FundPicker funds={funds} onPick={(r) => put({ funds: [...new Set([...cfg.funds, r.code])].slice(-8) })} />
          <InstrumentPicker value={null} placeholder="Add an index or stock…" width={220} onChange={(r) => put({ refs: [...new Set([...refs, encodeRef(r)])].slice(-8) })} />
        </div>
        <div className="row wrap" style={{ gap: 10 }}>
          <label className="lbl-ctl">From<input type="date" value={from || ""} max={to || undefined} onChange={(e) => put({ from: e.target.value || null })} /></label><label className="lbl-ctl">To<input type="date" value={to || ""} min={from || undefined} onChange={(e) => put({ to: e.target.value || null })} /></label>
          {[["1M", 1], ["3M", 3], ["6M", 6], ["1Y", 12], ["3Y", 36], ["5Y", 60]].map(([l, m]) => <button key={l} className="btn sm ghost" onClick={() => quick(m)}>{l}</button>)}<button className="btn sm ghost" onClick={() => put({ from: null, to: null })}>Longest all share</button>
        </div>
        <div className="row wrap" style={{ gap: 6 }}>{lines.map((l) => <span key={l.key} className="chip"><i style={{ width: 10, height: 10, borderRadius: 5, background: color(l.key) }} />{l.label}{l.key !== `p:${pf.id}` && <button className="btn sm ghost" aria-label={`Remove ${l.label}`} onClick={() => remove(l.key)}>✕</button>}</span>)}</div>
        {res.lines.length ? <TvChart series={series} height={340} title="Start = 100" rangeKey={`${from}${to}${res.lines.length}`} /> : loading ? <Loading what="prices" /> : <Empty>Add a fund, an index or another portfolio, and pick dates they all cover.</Empty>}
        {res.late.length > 0 && <div className="note small">Not drawn, because it has no value on the start date: {res.late.map((l) => `${l.label}${l.first ? ` (starts ${l.first})` : ""}`).join(", ")}. Pick a later start.</div>}
      </div>
      {res.lines.length > 0 && <DataTable title="Side by Side" exportName="portfolio_comparison" tableId="pf-compare" rows={res.lines} rowKey={(r) => r.key} pageSize={20} initialSort={{ key: "ret", dir: "desc" }} columns={[{ key: "label", label: "Name", w: 280, value: (r) => r.label }, C("ret", "Return"), C("cagr", "A year"), { key: "vol", label: "Swings a year", num: true, value: (r) => r.vol, render: (r) => (r.vol == null ? "—" : `${(r.vol * 100).toFixed(1)}%`) }, C("dd", "Largest fall"), { key: "start", label: "From", value: (r) => r.start }, { key: "end", label: "To", value: (r) => r.end }]} />}
      <div className="small muted">Everything is in {base} and starts at 100. Portfolios are time-weighted, so money you added does not count as return. Fund values are after the fund's costs and before tax; indices and stocks are prices without dividends. “A year” needs at least one year.</div>
    </div>
  );
}

// ---------------------------------------------------------------- everything a person owns
const EMPTY = { kind: "mf", name: "", code: null, units: "", cost: "", date: "", value: "", valueDate: "", ccy: "INR", note: "" };
export function AllAssets({ pf, put, base, openRows, cash, fxAt, money }) {
  const { funds, byCode, loading } = useFunds();
  const [f, setF] = useState(null), [err, setErr] = useState(null);
  const today = localToday(), assets = useMemo(() => pf.assets || [], [pf.assets]);
  const rows = valueAssets(assets, { today, nav: (c) => { const r = byCode.get(String(c)); return r?.nav != null ? { nav: r.nav, date: r.nav_date } : null; }, fx: (c) => fxAt(c, today) });
  const cl = byClass([...openRows.map((r) => ({ label: r.sec?.assetClass === "Stock" ? "Stocks" : r.sec?.assetClass === "ETF" || /etf/i.test(r.sec?.sector || "") ? "ETFs" : r.sec?.assetClass || "Other listed", value: r.mvBase })), ...(cash != null ? [{ label: "Cash in this portfolio", value: cash }] : []), ...rows.map((r) => ({ label: kindLabel(r.kind), value: r.value }))]);
  const cost = rows.reduce((a, r) => a + (r.cost ?? 0), 0) + openRows.reduce((a, r) => a + (r.costBase ?? 0), 0), noValue = rows.filter((r) => r.value == null), old = rows.filter((r) => r.old);
  const save = () => { try { const a = cleanAsset(f); put((p) => ({ assets: f.id ? (p.assets || []).map((x) => (x.id === f.id ? { ...a, id: f.id } : x)) : [...(p.assets || []), { ...a, id: uid() }] })); setF(null); setErr(null); } catch (e) { setErr(e.message); } };
  const I = (k, l, type = "text", w = 130) => <label className="lbl-ctl">{l}<input type={type} min={type === "number" ? 0 : undefined} step="any" value={f[k] ?? ""} onChange={(e) => setF({ ...f, [k]: e.target.value })} style={{ width: w }} /></label>;
  return (
    <div className="stack">
      <div className="kpis"><Kpi label={`Everything together (${base})`} value={money(cl.total, base)} /><Kpi label="Money put in (where known)" value={money(cost, base)} /><Kpi label="Outside this portfolio's trades" value={money(rows.reduce((a, r) => a + (r.value ?? 0), 0), base)} sub={`${rows.length} entries`} /></div>
      {cl.rows.length > 0 && <div className="card stack"><h3>By Kind</h3>{cl.rows.map((r) => <div key={r.label} className="mood-part"><span>{r.label}</span><span className="mood-track"><i style={{ width: `${Math.max(0, 100 * (r.share || 0))}%` }} /></span><b>{((r.share || 0) * 100).toFixed(1)}%</b><span className="small">{money(r.value, base)}</span></div>)}</div>}
      <div className="card stack">
        <div className="row between"><h3 style={{ margin: 0 }}>Mutual Funds, AIFs and Other Assets</h3>{!f && <button className="btn sm primary" onClick={() => { setF(EMPTY); setErr(null); }}>＋ Add an asset</button>}</div>
        {f && <div className="stack note" style={{ gap: 10 }}>
          <Select label="Kind" value={f.kind} onChange={(v) => setF({ ...EMPTY, id: f.id, kind: v })} options={ASSET_KINDS.map(([value, label]) => ({ value, label }))} />
          {f.kind === "mf" ? <div className="row wrap" style={{ gap: 10 }}>{f.code ? <span className="chip">{f.name} <button className="btn sm ghost" aria-label="Pick another fund" onClick={() => setF({ ...f, code: null, name: "" })}>✕</button></span> : loading ? <span className="small muted">Loading the fund list…</span> : <FundPicker funds={funds} onPick={(r) => setF({ ...f, code: r.code, name: fundLabel(r) })} />}{I("units", "Units you hold", "number")}{I("cost", "Amount invested (₹)", "number")}{I("date", "Bought on", "date", 150)}</div>
            : <div className="row wrap" style={{ gap: 10 }}>{I("name", "Name", "text", 240)}<Select label="Currency" value={f.ccy} onChange={(v) => setF({ ...f, ccy: v })} options={["INR", "USD", "EUR", "GBP", "SGD", "AED"]} />{I("cost", "Amount invested", "number")}{I("date", "Invested on", "date", 150)}{I("value", "Worth now", "number")}{I("valueDate", "Valued on", "date", 150)}</div>}
          {I("note", "Note (optional)", "text", 300)}
          {err && <span className="small neg">{err}</span>}
          <span className="row" style={{ gap: 8 }}><button className="btn sm primary" onClick={save}>{f.id ? "Save changes" : "Add it"}</button><button className="btn sm ghost" onClick={() => setF(null)}>Cancel</button></span>
        </div>}
        {!rows.length ? !f && <Empty>Nothing added yet. Mutual funds are valued every day from their published price (NAV). For an AIF, deposit, bond, gold or property you enter what it is worth.</Empty> : <DataTable title="Your Other Assets" exportName="other_assets" tableId="pf-assets" rows={rows} rowKey={(r) => r.id} pageSize={50} initialSort={{ key: "value", dir: "desc" }} columns={[
          { key: "name", label: "Name", w: 260, value: (r) => r.name, render: (r) => <span title={r.note || ""}>{r.name}</span> }, { key: "kind", label: "Kind", value: (r) => kindLabel(r.kind) }, { key: "units", label: "Units", num: true, value: (r) => r.units ?? null, render: (r) => (r.units == null ? "—" : r.units.toLocaleString("en-IN", { maximumFractionDigits: 3 })) },
          { key: "cost", label: `Invested (${base})`, num: true, value: (r) => r.cost, render: (r) => money(r.cost, base) }, { key: "value", label: `Worth now (${base})`, num: true, value: (r) => r.value, render: (r) => money(r.value, base) }, { key: "gain", label: "Gain", num: true, value: (r) => r.gain, render: (r) => <Pct v={r.gain == null ? null : r.gain * 100} /> }, { key: "yearly", label: "A year", num: true, value: (r) => r.yearly, render: (r) => <Pct v={r.yearly == null ? null : r.yearly * 100} /> },
          { key: "asOf", label: "Valued on", value: (r) => r.asOf || "", render: (r) => <span className={r.old ? "neg" : ""}>{r.asOf || "not dated"}</span> }, { key: "x", label: "", sortable: false, export: false, value: () => null, render: (r) => { const src = assets.find((a) => a.id === r.id); return <span className="row" style={{ gap: 4 }}><button className="btn sm ghost" onClick={() => { setErr(null); setF({ ...EMPTY, ...src }); }}>Edit</button><button className="btn sm ghost" onClick={() => confirm(`Remove ${r.name}?`) && put((p) => ({ assets: (p.assets || []).filter((a) => a.id !== r.id) }))}>Remove</button></span>; } }]} />}
        {noValue.length > 0 && !loading && <div className="note warn small">No price found for {noValue.map((r) => r.name).join(", ")}: left out of the total.</div>}
        {old.length > 0 && <div className="note small">Valued more than 100 days ago, or not dated: {old.map((r) => r.name).join(", ")}. Press Edit to update it.</div>}
      </div>
      <div className="small muted">These entries count only on this tab. The returns, risk and benchmark figures elsewhere come from your trades alone, because an asset without a daily price would make them wrong.</div>
    </div>
  );
}

// ---------------------------------------------------------------- questions to the GQ Agent
const ASKS = ["Where do the risks of my portfolio sit?", "Which of my industries are doing well, and which badly?", "Explain my portfolio in simple words"];
export function PortfolioAsk({ pf, base, openRows, totals, perf, hist, bench }) {
  const d = useData(), [q, setQ] = useState("");
  const ask = (question) => {
    const r1 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 1000) / 10), r2 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10);
    const flat = (r) => d.rowById.get(r.sec?.id)?.flat || {}, risk = hist ? riskStats(hist.ret, { bench: bench?.ret || null }) : null, con = concentration(openRows.map((r) => r.weight));
    const countries = [...new Set(openRows.map((r) => r.sec?.country).filter(Boolean))];
    const sectors = allocation(openRows, (r) => r.sec?.sector).slice(0, 15).map((s) => {
      const mine = openRows.filter((r) => (r.sec?.sector || "—") === s.key), c = mine[0]?.sec?.country, all = d.rows.filter((x) => x.sec.assetClass === "Stock" && x.sec.country === c && x.sec.sector === s.key), m = (k) => { const v = all.map((x) => x.flat[k]).filter((x) => x != null).sort((a, b) => a - b); return v.length ? r2(v[v.length >> 1]) : null; };
      return { sector: s.key, country: c, weight: r1(s.weight), marketMiddleStock1M: m("ret1M"), marketMiddleStock3M: m("ret3M"), marketMiddleStock1Y: m("ret12M"), middleEpsGrowth: m("epsGrowthYoY") };
    });
    openAgent(question, { page: "portfolio", portfolio: {
      name: pf.name, currency: base, pricesOf: totals.priceDateNewest, value: Math.round(totals.value), holdings: openRows.length, countries, gainOnCost: totals.cost > 0 ? r1(totals.unrealised / totals.cost) : null, timeWeightedReturn: r1(perf?.twr), since: perf?.start, benchmark: bench?.label || null, benchmarkReturn: bench ? r1((bench.idx.at(-1) ?? NaN) - 1) : null,
      risk: { largestHolding: r1(con.top1), topFive: r1(con.top5), swingsAYear: r1(risk?.vol), largestFall: r1(risk?.maxDrawdown), betaToBenchmark: risk?.beta != null ? Math.round(risk.beta * 100) / 100 : null, badDayLoss1In20: r1(risk?.var95) }, sectors,
      top: [...openRows].sort((a, b) => (b.weight || 0) - (a.weight || 0)).slice(0, 30).map((r) => { const f = flat(r); return { s: r.label, sector: r.sec?.sector, w: r1(r.weight), gain: r1(r.unrealPct), m1: r2(f.ret1M), m3: r2(f.ret3M), y1: r2(f.ret12M), pe: r2(f.pe), eps: r2(f.epsGrowthYoY), debtEq: f.debtToEquity == null ? null : Math.round(f.debtToEquity * 100) / 100, above200d: f.above200 ?? null }; }),
    } });
  };
  return (
    <div className="card row wrap" style={{ gap: 8 }}><b>Ask AI About This Portfolio</b>{ASKS.map((a) => <button key={a} className="btn sm" onClick={() => ask(a)}>{a}</button>)}
      <form className="row" style={{ gap: 6 }} onSubmit={(e) => { e.preventDefault(); if (q.trim()) { ask(q.trim()); setQ(""); } }}><input placeholder="Or ask your own question" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 220 }} /><button className="btn sm primary" disabled={!q.trim()}>Ask</button></form>
      <span className="small muted">Sends this portfolio's holdings and figures to the GQ Agent with your question.</span></div>
  );
}
