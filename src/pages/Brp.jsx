// Basket Relative Performance (BRP), Shankar Sir 2026-11-29: up to 30 securities or indices start at
// 0% on one date, one line each, so their paths since that date read on one chart. Maths: engine/brp.js.
import { useEffect, useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { href } from "../lib/router.js";
import { PageHead, Seg, Select, Check, Badge, Loading, Empty, ErrorBox, StockLink } from "../components/ui.jsx";
import { DataTable } from "../components/DataTable.jsx";
import { InstrumentPicker, sizeColumn } from "../components/pickers.jsx";
import { TvChart, PALETTE } from "../components/TvChart.jsx";
import { ShareButton } from "../components/Share.jsx";
import { usePersistent, uid } from "../lib/storage.js";
import { copyText } from "../lib/exporters.js";
import { encodeRef, decodeRef } from "../lib/instruments.js";
import { loadInstrument, closesInUsd } from "../lib/series.js";
import { buildBrp } from "../../engine/brp.js";
import { majorCurrency } from "../../engine/fx.js";
import { secRankCmp } from "../../engine/turnover.js";
import { fmtNum } from "../lib/format.js";
import { confirmTwice } from "../lib/confirmTwice.js";
import { localToday as today } from "../lib/today.js";
import { Ic } from "../components/Ic.jsx";

export const BRP_MAX = 30;
const SEP = "~";
const BASKET_COLOR = "#14a44d", BENCH_COLOR = "#64748b";
/** The same day n months earlier (clamped to the month's last day). */
export function monthsBefore(iso, n) {
  const y = +iso.slice(0, 4), m = +iso.slice(5, 7) - 1 - n, d = +iso.slice(8, 10);
  const yy = y + Math.floor(m / 12), mm = ((m % 12) + 12) % 12;
  const last = new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate();
  return `${yy}-${String(mm + 1).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}
const PRESETS = [["1M", 1], ["3M", 3], ["6M", 6], ["YTD", "ytd"], ["1Y", 12], ["3Y", 36], ["5Y", 60], ["10Y", 120]];
const MODES = [
  { value: "pct", label: "Return since start", title: "Each line is its own % change since the start date" },
  { value: "rel", label: "Relative to benchmark", title: "Each line divided by the benchmark, rebased to 0%: above 0 = ahead of the benchmark since the start" },
  { value: "diff", label: "Points vs benchmark", title: "Each line's return minus the benchmark's return, in percentage points" },
];
const pctTxt = (v, d = 1) => (v == null || !Number.isFinite(v) ? "—" : `${v > 0 ? "+" : ""}${(v * 100).toFixed(d)}%`);
const cls = (v) => (v == null ? "" : v > 0 ? "pos" : v < 0 ? "neg" : "");
const P = ({ v, d }) => <span className={cls(v)}>{pctTxt(v, d)}</span>;

function shortLabel(ref, inst, d) {
  if (ref.kind === "sec") { const s = d.secById.get(ref.id); return s ? `${s.symbol} · ${(s.name || "").slice(0, 24)}` : inst?.label || ref.id; }
  return (inst?.label || ref.label || ref.key || "").slice(0, 40);
}
const refsFromQuery = (str, d) => (str ? str.split(SEP).map((s) => decodeRef(s, d)).filter(Boolean).slice(0, BRP_MAX) : []);

export default function Brp({ route }) {
  const d = useData();
  const q0 = route.query;
  const [refs, setRefs] = useState(() => refsFromQuery(q0.r, d));
  const [bench, setBench] = useState(() => (q0.b ? decodeRef(q0.b, d) : null));
  const [start, setStart] = useState(q0.s || monthsBefore(today(), 12));
  const [end, setEnd] = useState(q0.e || "");
  const [mode, setMode] = useState(MODES.some((m) => m.value === q0.m) ? q0.m : "pct");
  const [freq, setFreq] = useState(["D", "W", "M"].includes(q0.f) ? q0.f : "D");
  const [ccy, setCcy] = useState(["auto", "local", "USD"].includes(q0.c) ? q0.c : "auto");
  const [basket, setBasket] = useState(q0.k === "1");
  const [base100, setBase100] = useState(q0.x === "1");
  const [log, setLog] = useState(false);
  const [hidden, setHidden] = useState(() => new Set());
  const [saved, setSaved] = usePersistent("brp.baskets", []);
  const [wls] = usePersistent("watchlists", {});
  const [curId, setCurId] = useState(null);
  const [name, setName] = useState("");
  const [paste, setPaste] = useState("");
  const [msg, setMsg] = useState("");
  const savedList = Array.isArray(saved) ? saved : [];

  // a link into this page (e.g. "Open in BRP" from a watchlist) replaces the lines
  const qr = route.query.r || "";
  useEffect(() => {
    if (qr && qr !== refs.map(encodeRef).join(SEP)) { setRefs(refsFromQuery(qr, d)); setHidden(new Set()); if (route.query.s) setStart(route.query.s); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qr]);
  // the address always describes the chart, so it can be copied or sent (replaceState: no Back step per click)
  useEffect(() => {
    const h = href("brp", { r: refs.map(encodeRef).join(SEP), b: bench ? encodeRef(bench) : "", s: start, e: end, m: mode === "pct" ? "" : mode, f: freq === "D" ? "" : freq, c: ccy === "auto" ? "" : ccy, k: basket ? "1" : "", x: base100 ? "1" : "" });
    if (window.location.hash !== h) window.history.replaceState(window.history.state, "", h);
  }, [refs, bench, start, end, mode, freq, ccy, basket, base100]);

  const addMany = (list) => {
    const out = [...refs], have = new Set(refs.map(encodeRef));
    let skipped = 0;
    for (const r of list) {
      if (!r) continue;
      const k = encodeRef(r);
      if (have.has(k)) continue;
      if (out.length >= BRP_MAX) { skipped++; continue; }
      out.push(r); have.add(k);
    }
    setRefs(out);
    return skipped;
  };
  const add = (r) => { const sk = addMany([r]); setMsg(sk ? `At most ${BRP_MAX} lines on one chart.` : ""); };
  const remove = (k) => setRefs(refs.filter((r) => encodeRef(r) !== k));
  const addSymbols = () => {
    const syms = [...new Set(paste.split(/[\s,;]+/).map((s) => s.trim().toUpperCase()).filter(Boolean))];
    const found = [], missing = [], several = [];
    for (const s of syms) {
      const hits = d.secs.filter((x) => (x.symbol || "").toUpperCase() === s);
      if (!hits.length) { missing.push(s); continue; }
      const best = [...hits].sort(secRankCmp)[0];
      found.push({ kind: "sec", id: best.id, label: `${best.symbol} · ${best.name}` });
      if (hits.length > 1) several.push(`${s} (${best.country})`);
    }
    const sk = addMany(found);
    setPaste("");
    setMsg([missing.length && `Not found: ${missing.join(", ")}.`, several.length && `Listed in more than one market, the largest was taken: ${several.join(", ")}.`, sk && `${sk} not added: at most ${BRP_MAX} lines.`].filter(Boolean).join(" "));
  };
  const addWatchlist = (k) => {
    const wl = wls?.[k];
    if (!wl) return;
    const sk = addMany((wl.ids || []).map((id) => { const s = d.secById.get(id); return s ? { kind: "sec", id, label: `${s.symbol} · ${s.name}` } : null; }));
    setMsg(sk ? `${sk} of “${wl.name}” not added: at most ${BRP_MAX} lines.` : "");
  };
  const example = (country) => {
    const pool = d.secs.filter((s) => s.assetClass === "Stock" && (!country || s.country === country)).sort(secRankCmp).slice(0, 10);
    setRefs(pool.map((s) => ({ kind: "sec", id: s.id, label: `${s.symbol} · ${s.name}` })));
    setHidden(new Set()); setMsg("");
  };
  // a sensible benchmark when "relative" is chosen with none: BSE 500 for India, S&P 500 for the US (the stacked screens' defaults), else Global CW
  const suggestBench = () => {
    const n = new Map();
    for (const r of refs) { const c = r.kind === "sec" ? d.secById.get(r.id)?.country : null; if (c) n.set(c, (n.get(c) || 0) + 1); }
    const top = [...n].sort((a, b) => b[1] - a[1])[0]?.[0];
    const pick = top === "India" ? d.secs.find((x) => x.symbol === "BSE500") : top === "United States" ? d.secs.find((x) => x.symbol === "^GSPC" && x.assetClass === "Index") : null;
    if (pick) return { kind: "sec", id: pick.id, label: `${pick.symbol} · ${pick.name}` };
    return d.indexByKey.has("CW|USD|G") ? { kind: "index", key: "CW|USD|G", label: d.indexByKey.get("CW|USD|G")?.name || "Global CW (USD)" } : null;
  };
  const changeMode = (m) => { setMode(m); if (m !== "pct" && !bench) { const b = suggestBench(); if (b) setBench(b); } };
  const preset = (p) => {
    const base = end || today();
    setStart(p === "ytd" ? `${+base.slice(0, 4) - 1}-12-31` : monthsBefore(base, p));
  };

  // ---- load every line (and the benchmark) in one currency
  const all = useMemo(() => {
    const list = [...refs];
    if (bench && !list.some((r) => encodeRef(r) === encodeRef(bench))) list.push(bench);
    return list;
  }, [refs, bench]);
  const loadKey = `${all.map(encodeRef).join(SEP)}|${ccy}`;
  const { data: loaded, loading, error } = useAsync(async () => {
    if (!all.length) return null;
    const insts = await Promise.all(all.map((r) => loadInstrument(d.api, r, d).catch(() => null)));
    const majors = [...new Set(insts.filter(Boolean).map((i) => majorCurrency(i.currency).major))];
    const usd = ccy === "USD" || (ccy === "auto" && majors.length > 1);
    const failed = [];
    const lines = await Promise.all(insts.map(async (inst, i) => {
      const ref = all[i];
      if (!inst) { failed.push(`${shortLabel(ref, null, d)}: no prices`); return null; }
      let close = inst.close;
      if (usd) {
        try { close = await closesInUsd(d.api, inst); } catch { failed.push(`${shortLabel(ref, inst, d)}: no ${majorCurrency(inst.currency).major}/USD rate`); return null; }
      }
      return { key: encodeRef(ref), label: shortLabel(ref, inst, d), currency: usd ? "USD" : majorCurrency(inst.currency).major, time: inst.time, close };
    }));
    return { lines: lines.filter(Boolean), usd, majors, failed };
  }, [loadKey]);

  const benchKey = bench ? encodeRef(bench) : null;
  const res = useMemo(() => (loaded ? buildBrp(loaded.lines, { start, end: end || null, mode, bench: benchKey, freq, basket }) : null), [loaded, start, end, mode, benchKey, freq, basket]);
  const order = useMemo(() => new Map(refs.map((r, i) => [encodeRef(r), i])), [refs]);
  const colorOf = (k) => PALETTE[((order.get(k) ?? 0) + 1) % PALETTE.length];

  const series = useMemo(() => {
    if (!res?.dates.length) return [];
    const disp = (v) => (base100 ? 100 * (1 + v) : 100 * v);
    const pf = { type: "custom", minMove: 0.01, formatter: (v) => (base100 ? v.toFixed(1) : `${v > 0 ? "+" : ""}${v.toFixed(1)}%`) };
    const mk = (id, nm, vals, options) => ({ id, name: nm, type: "line", data: res.dates.map((t, i) => (vals[i] == null ? null : { time: t, value: disp(vals[i]) })).filter(Boolean), options: { lastValueVisible: false, priceFormat: pf, ...options } });
    const out = [mk("__zero", base100 ? "start (100)" : "start (0%)", res.dates.map(() => 0), { color: "#9ca3af", lineWidth: 1, lineStyle: 2, crosshairMarkerVisible: false })];
    for (const l of res.lines) {
      if (hidden.has(l.key) || (l.isBench && res.mode !== "pct")) continue;
      out.push(mk(l.key, l.isBench ? `${l.label} (benchmark)` : l.label, l.values, l.isBench ? { color: BENCH_COLOR, lineWidth: 2, lineStyle: 2 } : { color: colorOf(l.key), lineWidth: 2 }));
    }
    if (res.basket && !hidden.has("__basket")) out.push(mk("__basket", res.basket.label, res.basket.values, { color: BASKET_COLOR, lineWidth: 4 }));
    return out;
    // colorOf only depends on `order`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [res, hidden, base100, order]);

  const toggle = (k, on) => { const n = new Set(hidden); if (on) n.delete(k); else n.add(k); setHidden(n); };
  const isolate = (k) => setHidden(new Set([...(res?.lines || []).map((l) => l.key), "__basket"].filter((x) => x !== k)));

  // ---- saved baskets (synced to the account, shareable)
  const cur = savedList.find((s) => s.id === curId) || null;
  const saveBasket = () => {
    const nm = name.trim() || cur?.name || `Basket ${savedList.length + 1}`;
    const prev = savedList.find((s) => s.name === nm);
    const item = { id: prev?.id || uid(), name: nm, refs: refs.map(encodeRef), bench: benchKey, start, end, mode, freq, ccy, basket, base100, savedAt: new Date().toISOString() };
    setSaved(prev ? savedList.map((s) => (s.id === prev.id ? item : s)) : [...savedList, item]);
    setCurId(item.id); setName(""); setMsg(`Saved “${nm}”.`);
  };
  const openBasket = (id) => {
    const s = savedList.find((x) => x.id === id);
    if (!s) { setCurId(null); return; }
    setRefs((s.refs || []).map((k) => decodeRef(k, d)).filter(Boolean)); setBench(s.bench ? decodeRef(s.bench, d) : null);
    setStart(s.start || start); setEnd(s.end || ""); setMode(s.mode || "pct"); setFreq(s.freq || "D"); setCcy(s.ccy || "auto");
    setBasket(!!s.basket); setBase100(!!s.base100); setHidden(new Set()); setCurId(id); setMsg("");
  };
  const deleteBasket = () => { if (!cur || !confirmTwice(`Delete the saved basket “${cur.name}”?`)) return; setSaved(savedList.filter((s) => s.id !== cur.id)); setCurId(null); };
  const copyLink = async () => setMsg((await copyText(window.location.href)) ? "Link copied." : "Could not copy the link.");

  const rows = useMemo(() => {
    if (!res) return [];
    const out = res.lines.map((l) => ({ ...l, id: l.key, sec: l.key.startsWith("s:") ? d.secById.get(l.key.slice(2)) : null }));
    if (res.basket) out.push({ ...res.basket, id: "__basket", isBasket: true, base: { date: res.anchor, close: null } });
    return out;
  }, [res, d.secById]);
  const relLabel = res?.mode === "rel" ? "Relative to benchmark" : res?.mode === "diff" ? "Points vs benchmark" : null;
  const ccyNote = loaded ? (loaded.usd ? `All lines in USD${loaded.majors.length > 1 ? ` (their own currencies differ: ${loaded.majors.join(", ")})` : ""}.` : `Each line in its own currency (${loaded.majors.join(", ") || "—"}).`) : "";

  return (
    <div className="stack">
      <PageHead title="Basket Relative Performance (BRP)" sub={`Up to ${BRP_MAX} stocks, ETFs or indices, all starting at 0% on one date; each line is its performance from that date. Optionally relative to a benchmark, with an equal-money basket line.`}>
        <Select label="Saved" value={curId || ""} allowEmpty="—" options={savedList.map((s) => ({ value: s.id, label: `${s.name} (${(s.refs || []).length})` }))} onChange={openBasket} />
        <input placeholder={cur ? `Save as (${cur.name})` : "Name this basket"} value={name} onChange={(e) => setName(e.target.value)} style={{ width: 160 }} />
        <button className="btn sm primary" disabled={!refs.length} onClick={saveBasket}>Save</button>
        {cur && <button className="btn sm ghost" onClick={deleteBasket} title="Delete this saved basket"><Ic n="trash" /></button>}
        {cur && <ShareButton sourceKey="brp.baskets" item={cur.id} title={cur.name} />}
        <button className="btn sm" disabled={!refs.length} onClick={copyLink} title="Copy a link to exactly this chart"><Ic n="link" /> Link</button>
      </PageHead>

      <div className="card stack" style={{ gap: 8 }}>
        <div className="row wrap" style={{ gap: 8 }}>
          <InstrumentPicker value={null} onChange={add} placeholder={`Add a stock, ETF or index (${refs.length}/${BRP_MAX})`} width={280} />
          <input placeholder="or paste symbols: TCS, INFY, AAPL" value={paste} onChange={(e) => setPaste(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addSymbols()} style={{ width: 220 }} />
          <button className="btn sm" disabled={!paste.trim()} onClick={addSymbols}>Add</button>
          {wls && Object.keys(wls).length > 0 && <Select label="From watchlist" value="" allowEmpty="—" options={Object.entries(wls).map(([k, v]) => ({ value: k, label: `${v.name} (${(v.ids || []).length})` }))} onChange={(k) => k && addWatchlist(k)} />}
          {refs.length > 0 && <button className="btn sm ghost" onClick={() => { setRefs([]); setHidden(new Set()); setCurId(null); }}>Clear all</button>}
        </div>
        <div className="row wrap" style={{ gap: 8 }}>
          <label className="lbl-ctl">Start<input type="date" value={start} max={end || today()} onChange={(e) => e.target.value && setStart(e.target.value)} /></label>
          <div className="seg">{PRESETS.map(([l, p]) => <button key={l} onClick={() => preset(p)} title={p === "ytd" ? "From the last close of last year" : `${l} before the end date`}>{l}</button>)}</div>
          <label className="lbl-ctl">End<input type="date" value={end} min={start} max={today()} onChange={(e) => setEnd(e.target.value)} /></label>
          {end && <button className="btn sm ghost" onClick={() => setEnd("")} title="Run to the latest price">to latest</button>}
          <Seg value={freq} onChange={setFreq} options={[{ value: "D", label: "Daily" }, { value: "W", label: "Weekly" }, { value: "M", label: "Monthly" }]} title="Points on the chart (the base date is always the start)" />
        </div>
        <div className="row wrap" style={{ gap: 8 }}>
          <Seg value={mode} onChange={changeMode} options={MODES} />
          <span className="row" style={{ gap: 4 }}><span className="small muted">Benchmark</span><InstrumentPicker value={bench} onChange={setBench} placeholder="e.g. Nifty 500, S&P 500" width={200} />{bench && <button className="btn sm ghost" onClick={() => setBench(null)} title="No benchmark">✕</button>}</span>
          <Seg value={ccy} onChange={setCcy} options={[{ value: "auto", label: "Auto ccy", title: "Own currency when every line shares one, else USD" }, { value: "local", label: "Own ccy" }, { value: "USD", label: "USD" }]} />
          <Check checked={basket} onChange={setBasket}>Basket line</Check>
          <Check checked={base100} onChange={(v) => { setBase100(v); if (!v) setLog(false); }}>Base 100</Check>
          {base100 && <Check checked={log} onChange={setLog}>Log scale</Check>}
        </div>
        {res?.lines?.length > 0 && (
          <div className="brp-prices" aria-label="Latest prices">
            {res.basket && (
              <div className="brp-chip" style={{ "--c": BASKET_COLOR }}>
                <span className="brp-chip-name">Basket</span>
                <span className="brp-chip-px">{res.basket.members.length} lines</span>
                <span className="brp-chip-ret"><P v={res.basket.stats?.ret} />{relLabel && res.bench && <span className="small muted"> · rel <P v={res.basket.stats?.last} /></span>}</span>
              </div>)}
            {res.lines.map((l) => (
              <div key={l.key} className={`brp-chip${hidden.has(l.key) ? " off" : ""}`} style={{ "--c": l.isBench ? BENCH_COLOR : colorOf(l.key) }}
                title={`${l.label}\nLatest close ${l.latest?.date || ""}; base ${fmtNum(l.base?.close)} on ${l.base?.date}`}>
                <span className="brp-chip-name">{l.label.split(" · ")[0]}{l.isBench ? " (bm)" : ""}</span>
                <span className="brp-chip-px">{l.latest?.close != null ? `${fmtNum(l.latest.close)} ${l.currency || ""}` : "—"}</span>
                <span className="brp-chip-ret"><P v={l.stats?.ret} />{relLabel && !l.isBench && <span className="small muted"> · rel <P v={l.stats?.last} /></span>}</span>
              </div>))}
          </div>)}
        {mode !== "pct" && !bench && <div className="note small">Pick a benchmark to see each line relative to it; until then the lines are plain returns since the start.</div>}
        {msg && <div className="small muted">{msg}</div>}
      </div>

      {!refs.length ? (
        <Empty>
          <div className="stack" style={{ alignItems: "center", gap: 8 }}>
            <div>Add up to {BRP_MAX} instruments above. Every line starts at 0% on the start date.</div>
            <div className="row wrap" style={{ justifyContent: "center" }}>
              <span className="small muted">Try:</span>
              <button className="btn sm" onClick={() => example("India")}>10 largest India stocks</button>
              <button className="btn sm" onClick={() => example("United States")}>10 largest US stocks</button>
              <button className="btn sm" onClick={() => example(null)}>10 largest worldwide</button>
            </div>
          </div>
        </Empty>
      ) : error ? <ErrorBox error={error} /> : loading && !res ? <Loading what="prices" /> : !res?.dates.length ? (
        <Empty>{(res?.notes || []).join(" ") || "No prices in this window."}{res?.excluded?.length ? ` Left out: ${res.excluded.map((x) => `${x.label} (${x.reason})`).join("; ")}.` : ""}</Empty>
      ) : (
        <>
          <div className="card tight">
            <div className="row between wrap" style={{ padding: "2px 6px 6px" }}>
              <b>{relLabel ? `${relLabel}: ${res.bench?.label}` : "Return since start"} · from {res.anchor}{res.anchor !== start ? ` (last close on or before ${start})` : ""} to {res.dates.at(-1)}</b>
              <span className="small muted">{ccyNote}{loading ? " Updating…" : ""}</span>
            </div>
            <TvChart height={440} series={series} hoverNames logScale={base100 && log} rangeKey={`${res.anchor}|${res.dates.at(-1)}|${freq}|${base100}`} downloadName="brp" />
            <div className="legend" style={{ padding: 6 }}>
              {res.basket && <span className="row" style={{ gap: 4 }}><Check checked={!hidden.has("__basket")} onChange={(on) => toggle("__basket", on)} color={BASKET_COLOR}><b>Basket</b></Check></span>}
              {res.lines.map((l) => (
                <span key={l.key} className="row" style={{ gap: 2 }}>
                  <Check checked={!hidden.has(l.key) && !(l.isBench && res.mode !== "pct")} onChange={(on) => toggle(l.key, on)} color={l.isBench ? BENCH_COLOR : colorOf(l.key)}>{l.label.split(" · ")[0]}{l.isBench ? " (bm)" : ""}</Check>
                  {!l.isBench && <button className="btn sm ghost" title="Show only this line" onClick={() => isolate(l.key)}>◎</button>}
                  {order.has(l.key) && <button className="btn sm ghost" title="Remove from the chart" onClick={() => remove(l.key)}>✕</button>}
                </span>))}
              {hidden.size > 0 && <button className="btn sm" onClick={() => setHidden(new Set())}>Show all</button>}
            </div>
          </div>

          <DataTable exportName="brp" rows={rows} initialSort={{ key: "rank", dir: "asc" }} pageSize={50}
            columns={[
              { key: "rank", label: "#", num: true, value: (r) => (r.isBasket ? 0 : r.stats?.rank ?? 999), render: (r) => (r.isBasket ? "—" : r.stats?.rank ?? "—") },
              { key: "name", label: "Instrument", value: (r) => r.label, render: (r) => (
                <span className="row" style={{ gap: 4 }}>
                  <span className="swatch" style={{ background: r.isBasket ? BASKET_COLOR : r.isBench ? BENCH_COLOR : colorOf(r.key) }} />
                  {r.sec ? <StockLink sec={r.sec}>{r.label}</StockLink> : r.isBasket ? <b>{r.label}</b> : <span>{r.label}</span>}
                  {r.isBench && <Badge>benchmark</Badge>}
                  {r.startsLater && <Badge kind="a" title="No price on or before the start date: this line starts at 0 on its first price">starts {r.base.date}</Badge>}
                  {r.endedEarly && <Badge kind="r" title="No prices after this date">ends {r.endedEarly}</Badge>}
                </span>) },
              sizeColumn((r) => r.sec),
              { key: "bd", label: "Base date", value: (r) => r.base?.date, render: (r) => <span className="mono">{r.base?.date || "—"}</span> },
              { key: "bp", label: "Base price", num: true, value: (r) => r.base?.close, render: (r) => (r.base?.close != null ? `${fmtNum(r.base.close)} ${r.currency || ""}` : "—") },
              { key: "lp", label: "Latest price", num: true, value: (r) => r.latest?.close, render: (r) => (r.latest?.close != null ? `${fmtNum(r.latest.close)} ${r.currency || ""}` : "—") },
              { key: "ret", label: "Return since start", num: true, value: (r) => r.stats?.ret, render: (r) => <P v={r.stats?.ret} /> },
              ...(relLabel ? [{ key: "last", label: relLabel, num: true, value: (r) => (r.isBench ? null : r.stats?.last), render: (r) => (r.isBench ? "—" : <P v={r.stats?.last} />) }] : []),
              ...(res.bench && res.mode === "pct" ? [{ key: "vsb", label: "vs benchmark", num: true, value: (r) => r.stats?.vsBench, render: (r) => (r.isBench ? "—" : <P v={r.stats?.vsBench} />) }] : []),
              { key: "hi", label: "Best point", num: true, value: (r) => r.stats?.high, render: (r) => <span title={r.stats?.highDate}><P v={r.stats?.high} /> <span className="small muted">{r.stats?.highDate || ""}</span></span> },
              { key: "lo", label: "Worst point", num: true, value: (r) => r.stats?.low, render: (r) => <span title={r.stats?.lowDate}><P v={r.stats?.low} /> <span className="small muted">{r.stats?.lowDate || ""}</span></span> },
              { key: "mdd", label: "Max drawdown", num: true, value: (r) => r.stats?.maxDrawdown, render: (r) => <P v={r.stats?.maxDrawdown} /> },
              { key: "vol", label: "Volatility (yr)", num: true, value: (r) => r.stats?.vol, render: (r) => (r.stats?.vol != null ? `${(r.stats.vol * 100).toFixed(1)}%` : "—") },
              { key: "cagr", label: "Per year", num: true, value: (r) => r.stats?.cagr, render: (r) => <P v={r.stats?.cagr} /> },
            ]} />

          {(res.notes.length > 0 || res.excluded.length > 0 || loaded?.failed?.length > 0) && (
            <div className="note small stack" style={{ gap: 4 }}>
              {res.notes.map((n) => <div key={n}>{n}</div>)}
              {res.excluded.length > 0 && <div>Left out: {res.excluded.map((x) => `${x.label} (${x.reason})`).join("; ")}.</div>}
              {loaded?.failed?.length > 0 && <div>Could not load: {loaded.failed.join("; ")}.</div>}
            </div>
          )}
          <div className="small muted">
            How it is drawn: each line's base is its last close on or before the start date; a day its market was closed repeats the previous close; a line stops at its last price.
            Returns are price returns (dividends are not included). “Relative to benchmark” = (1 + line) ÷ (1 + benchmark) − 1; “Points vs benchmark” = line − benchmark.
            The basket puts equal money into each line priced on the start date and holds it. Per year is shown for windows of a year or more.
          </div>
        </>
      )}
    </div>
  );
}
