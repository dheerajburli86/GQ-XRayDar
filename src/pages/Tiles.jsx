// Multi-tile screen (owner, Nov 2026): 6-8 charts on one screen, made from a written command
//   "Show us the Semiconductor sector in US, top 8 market cap companies relative to the
//    semiconductor sector index, daily charts in MMA format"
// or by hand. One timeframe toggle for every tile (keys D W M Q H Y), absolute price or
// relative to a comparison series, MMA / ACC / plain. Click a tile's ⤢ to maximise it; with
// Shift, a second one opens beside it. Charts are the Analyst panes (engine/analyst.js).
import { rowBars } from "../lib/dataWindow.js";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { navigate } from "../lib/router.js";
import { isInhouse } from "../lib/audience.js";
import { ChartLayoutToggle } from "../components/ChartLayoutToggle.jsx";
import { Seg, Check, Badge, Loading, Empty } from "../components/ui.jsx";
import { ChartSync } from "../components/TvChart.jsx";
import { useLiveLine } from "../lib/livePrice.js";
import { InstrumentPicker, TfPicker } from "../components/pickers.jsx";
import { QuickTicker } from "../components/QuickTicker.jsx";
import { Pane, StudyPane, DEFAULT_VIEW } from "../components/AnalystPane.jsx";
import { usePaneOrder } from "../lib/paneOrder.js";
import { useOverlayAll, overlaySpecs, splitOverlay, mergePanes, usePanelMode } from "../lib/overlayPanes.js";
import { loadInstrument, alignCurrency, stockBenchmark } from "../lib/series.js";
import { usePersistent, uid } from "../lib/storage.js";
import { StudiesPanel } from "../components/ChartLabPanels.jsx";
import { StudySets } from "../components/StudySets.jsx";
import { studyOverlays, drawingOverlays } from "../lib/chartOverlays.js";
import { tileDrawings } from "../../engine/drawingList.js";
import { useChartKeys } from "../lib/chartKeys.js";
import { decodeRef, encodeRef } from "../lib/instruments.js";
import { PRICE_STYLES } from "../lib/chartStyle.js";
import { SendChartButton } from "../components/SendToChat.jsx";
import { captureStack, savePng, savePdf } from "../lib/snapshot.js";
import { parseTilesCommand, selectTiles, pickBenchmark } from "../../engine/tiles.js";
import { rankedByTurnover } from "../../engine/turnover.js";
import { buildAnalystColumn, analystDate } from "../../engine/analyst.js";
import { tfLabel } from "../../engine/calendar.js";
import { fmtCapOf } from "../lib/format.js";
import { useIndSettings } from "../lib/indSettings.js";

const TFS = ["D", "W", "M", "Q", "H", "Y"];
const EXAMPLE = "Show us the Semiconductor sector in US, top 8 market cap companies relative to the semiconductor sector index, daily charts in MMA format";
const DEFAULT = { refs: [], tf: "D", format: "MMA", relative: false, bench: null, cols: 4, price: "line", log: true, rsi: false, title: "", syncMode: "time", syncZoom: true, syncCross: true, showDraw: true, tileStudies: {} };
// three modes (owner's list 44b, 17 Dec 2026): Scrip (every tile shows the same instrument; each keeps its own period), Time (zoom / scroll
// and date range together) or None. The older "both" mode is read as Time.
const NO_DRAWINGS = [];
const SYNC_MODES = [{ value: "stock", label: "Scrip Synchronisation" }, { value: "time", label: "Time Synchronisation" }, { value: "none", label: "None" }];

export default function Tiles({ route }) {
  const d = useData();
  const [st, setSt] = usePersistent("tiles.current", DEFAULT);
  const s = { ...DEFAULT, ...(st || {}) };
  const set = (patch) => setSt({ ...s, ...patch });
  const [shortcuts, setShortcuts] = usePersistent("tiles.shortcuts", {});
  const [studies, setStudies] = usePersistent("tiles.studies", {});
  const [trayOpen, setTrayOpen] = useState(false);
  const [wls] = usePersistent("watchlists", {});
  // point-and-click builder (owner 2026-12-03: the typed command alone was hard to use)
  const [b, setB] = useState({ country: "India", level: "sector", group: "", n: 8, sort: "cap" });
  const groupOptions = useMemo(() => [...new Set(d.secs.filter((x) => (x.assetClass || "Stock") === "Stock" && (!b.country || x.country === b.country)).map((x) => x[b.level]).filter(Boolean))].sort(), [d.secs, b.country, b.level]);
  const build = () => {
    const group = b.group ? { level: b.level, name: b.group } : null;
    let picked = selectTiles(d.secs, { country: b.country || null, group, n: b.sort === "cap" ? b.n : 400 });
    if (b.sort !== "cap") {
      const key = { r1m: "ret1M", r3m: "ret3M", rs: "rsRank" }[b.sort];
      picked = picked.map((x) => ({ x, v: d.rowById.get(x.id)?.flat?.[key] })).filter((o) => o.v != null).sort((a, c) => c.v - a.v).slice(0, b.n).map((o) => o.x);
    }
    if (!picked.length) { setNote({ kind: "warn", text: "Nothing matched these choices." }); return; }
    // a sector / industry gets its own index; with no group each tile is read against its own benchmark (BSE 500 / S&P 500)
    const bm = s.relative && group ? pickBenchmark(d.secs, d.indices, { country: b.country, group }) : null;
    setMax([]); setPage(0);
    setSt({ ...s, refs: picked.map((x) => `s:${x.id}`), bench: bm ? encodeRef(bm.ref) : null,
      title: `${b.group || "All stocks"}${b.country ? ` · ${b.country}` : ""} · top ${picked.length} by ${{ cap: rankedByTurnover(picked) ? "turnover" : "market cap", r1m: "1-month return", r3m: "3-month return", rs: "relative-strength rank" }[b.sort]}` });
    setNote({ kind: "", text: `${picked.length} stocks${bm ? ` · comparison: ${bm.ref.label}` : ""}.` });
  };
  const [page, setPage] = useState(0);
  const [cmdOpen, setCmdOpen] = useState(false);
  // a watchlist fills the tiles (owner 2026-12-03); up to 12 tiles, in the list's own order
  const fromWatchlist = (key) => {
    const w = wls?.[key];
    if (!w) return;
    const ids = (w.ids || []).filter((id) => d.secById.has(id));
    setMax([]);
    setPage(0);
    set({ refs: ids.slice(0, 48).map((id) => `s:${id}`), title: `Watchlist: ${w.name || key}` });
    setNote({ kind: "", text: `${Math.min(48, ids.length)} stocks from the watchlist "${w.name || key}"${ids.length > 12 ? ", 12 per page" : ""}.` });
  };
  const [cmd, setCmd] = useState(route.query.q || "");
  const [note, setNote] = useState(null);
  const [max, setMax] = useState([]); // indexes of maximised tiles (0, 1 or 2)
  const [picking, setPicking] = useState(null); // {index|null, initial}
  const [sync] = useState(() => new ChartSync());
  const [allDrawings, setAllDrawings] = usePersistent("drawings", {});
  const addTileDrawing = (secId, dw) => setAllDrawings({ ...allDrawings, [secId]: [...(allDrawings[secId] || []), { id: uid(), ...dw }] });
  useEffect(() => { sync.configure({ zoom: s.syncZoom !== false, crosshair: s.syncCross !== false }); }, [sync, s.syncZoom, s.syncCross]);
  const syncMode = s.syncMode === "both" ? "time" : s.syncMode;
  const timeSync = syncMode === "time";
  const stockSync = syncMode === "stock";
  const [tileInd, setTileInd] = useState(null); // index of the tile whose own indicators are being edited
  const setSyncMode = (m) => {
    const next = { syncMode: m };
    // stock sync: every tile takes the first tile's instrument (periods stay as they are)
    if (m === "stock" && s.refs.length > 1) next.refs = s.refs.map(() => s.refs[0]);
    set(next);
  };

  // run a command (typed here, or arriving from the main search box as ?q=)
  const run = (text) => {
    const c = parseTilesCommand(text, { secs: d.secs });
    const picked = selectTiles(d.secs, c);
    if (!picked.length) { setNote({ kind: "warn", text: `Nothing matched (${c.understood.join(" · ")}). Try naming a country and an industry, e.g. "${EXAMPLE}".` }); return; }
    const bm = c.relative && (c.group || c.benchName) ? pickBenchmark(d.secs, d.indices, c) : null;
    setMax([]); setPage(0);
    setSt({ ...s, refs: picked.map((x) => `s:${x.id}`), tf: c.tf || s.tf, format: c.format, relative: c.relative, bench: bm ? encodeRef(bm.ref) : null,
      title: `${c.group?.name || "Largest stocks"}${c.country ? ` · ${c.country}` : ""} · top ${picked.length} by ${rankedByTurnover(picked) ? "turnover (traded value, not market cap)" : "market cap"}` });
    setNote({ kind: "", text: `Read as: ${c.understood.join(" · ")}${bm ? ` · comparison: ${bm.ref.label} (${bm.why})` : ""}. ${picked.length < c.n ? `Only ${picked.length} found.` : ""}` });
  };
  useEffect(() => { if (route.query.q) run(route.query.q); }, [route.query.q]); // eslint-disable-line react-hooks/exhaustive-deps
  // a list of instruments handed over by another page (Analysis Centre · Technical: "multi-tile")
  useEffect(() => {
    const refs = String(route.query.refs || "").split(",").filter(Boolean).slice(0, 24);
    if (!refs.length) return;
    const n = Math.max(1, Math.min(4, +route.query.cols || 0)) || null;
    set({ refs, ...(n ? { cols: n } : {}), title: route.query.title || "Your instruments" });
  }, [route.query.refs]); // eslint-disable-line react-hooks/exhaustive-deps
  // opened from a chart screen with ?inst=: that instrument and its largest industry peers
  useEffect(() => {
    if (!route.query.inst) return;
    const r = decodeRef(route.query.inst, d);
    const sec = r?.kind === "sec" ? d.secById.get(r.id) : null;
    if (!sec) { set({ refs: [route.query.inst] }); return; }
    // coming back from the single chart with a layout button: the tiles the person already arranged stay as they were
    // (before, 1 -> 3 per row replaced them with the stock's peers); only the layout and the period change
    if (route.query.cols && (s.refs || []).includes(`s:${sec.id}`)) { set({ cols: Math.max(2, Math.min(4, +route.query.cols || 2)), ...(route.query.tf ? { tf: route.query.tf } : {}) }); return; }
    const peers = selectTiles(d.secs, { country: sec.country, group: { level: "industryGroup", name: sec.industryGroup }, n: 8 }).filter((x) => x.id !== sec.id).slice(0, 7);
    const n = Math.max(2, Math.min(4, +route.query.cols || 0)) || null;
    // the layout buttons on a chart (2 / 3 / 4 per row) ask for exactly that many charts: that stock and the next largest peers, never the whole peer list
    const wanted = route.query.cols ? peers.slice(0, n - 1) : peers;
    set({ ...(route.query.cols ? { cols: n } : {}), ...(route.query.tf ? { tf: route.query.tf, tileTf: {} } : {}), refs: [`s:${sec.id}`, ...wanted.map((x) => `s:${x.id}`)], title: `${sec.symbol} and its ${sec.industryGroup} peers · ${sec.country}`, format: route.query.mode?.includes("ACC") ? "ACC" : "MMA", relative: route.query.mode?.startsWith("RSC") || s.relative });
  }, [route.query.inst]); // eslint-disable-line react-hooks/exhaustive-deps

  const refs = useMemo(() => s.refs.map((k) => decodeRef(k, d)).filter(Boolean), [s.refs, d]);
  const benchRef = useMemo(() => (s.bench ? decodeRef(s.bench, d) : null), [s.bench, d]);
  // RSI MMA / ACC are internal set-ups: outside members get plain price tiles only
  const fmt = isInhouse() ? s.format : "PLAIN";
  const mode = s.relative ? (fmt === "ACC" ? "RSCACC" : "RSCMMA") : (fmt === "ACC" ? "RSIACC" : "RSIMMA");
  const view = useMemo(() => ({ ...DEFAULT_VIEW, log: s.log, price: s.price, short: fmt !== "PLAIN", long: fmt !== "PLAIN" }), [s.log, s.price, fmt]);

  useChartKeys({ onTf: (tf) => set({ tf, tileTf: {} }), onSearch: (ch) => setPicking({ index: null, initial: ch }) });

  // layout: every tile fits the window
  const gridRef = useRef(null);
  const [top, setTop] = useState(220);
  const [vh, setVh] = useState(window.innerHeight);
  useEffect(() => { const h = () => setVh(window.innerHeight); window.addEventListener("resize", h); return () => window.removeEventListener("resize", h); }, []);
  useLayoutEffect(() => { if (gridRef.current) setTop(gridRef.current.getBoundingClientRect().top + window.scrollY); }, [note, refs.length, max.length, s.relative]);
  const PER = 12, pages = Math.max(1, Math.ceil(refs.length / PER)), pg = Math.min(page, pages - 1);
  const shown = max.length ? max.filter((i) => i < refs.length) : refs.map((_, i) => i).slice(pg * PER, pg * PER + PER);
  const cols = max.length ? max.length : Math.min(s.cols, Math.max(1, shown.length));
  const rowsN = Math.max(1, Math.ceil(shown.length / cols));
  // tile size (owner's list 44a): the width of the grid is measured, so a change of tiles per row re-sizes every tile at once. Tiles fill the window
  // when that leaves them a usable height (>= 300 px); otherwise they keep the proportion of their own width (about 2 : 3) and the page scrolls,
  // so 2 / 3 / 4 per row give the same shape of chart instead of squashed or cut-off ones.
  const [gw, setGw] = useState(0);
  useLayoutEffect(() => {
    const el = gridRef.current; if (!el) return undefined;
    const measure = () => { const r = el.getBoundingClientRect(); setGw(Math.round(r.width)); setTop(r.top + window.scrollY); };
    measure();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [refs.length > 0, cols, max.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const tileW = gw > 0 ? (gw - 6 - 4 * (cols - 1)) / cols : 400;
  const propH = Math.min(560, Math.max(240, Math.round(tileW * 0.68)));
  const fitH = Math.floor((vh - top - 16) / rowsN) - 6;
  const tileH = max.length ? Math.max(300, fitH) : fitH >= 300 ? fitH : propH;

  // ⤢ maximises a tile; Shift + ⤢ marks it, so the next ⤢ opens the marked tile and that one
  // side by side. A maximised tile can also take a second one beside it from the list.
  const [marked, setMarked] = useState(null);
  const toggleMax = (i, e) => {
    if (max.includes(i)) { setMax(max.filter((x) => x !== i)); return; }
    if (e?.shiftKey) { setMarked(marked === i ? null : i); return; }
    if (marked != null && marked !== i) { setMax([marked, i]); setMarked(null); return; }
    setMax(max.length === 1 ? [max[0], i] : [i]);
  };
  const replace = (i, r) => {
    const k = encodeRef(r);
    if (stockSync && s.refs.length) { set({ refs: i == null ? [...s.refs.map(() => k), k].slice(0, 48) : s.refs.map(() => k) }); return; }
    set({ refs: i == null ? [...s.refs, k].slice(0, 48) : s.refs.map((x, j) => (j === i ? k : x)) });
  };
  const shiftMap = (o, i) => Object.fromEntries(Object.entries(o || {}).filter(([k]) => +k !== i).map(([k, v]) => [+k > i ? +k - 1 : +k, v]));
  const remove = (i) => { set({ refs: s.refs.filter((_, j) => j !== i), tileTf: shiftMap(s.tileTf, i), tileStudies: shiftMap(s.tileStudies, i) }); setMax(max.filter((x) => x !== i).map((x) => (x > i ? x - 1 : x))); };

  const sendBlob = () => new Promise((res) => { if (!gridRef.current) return res(null); captureStack(gridRef.current, { title: s.title || "Multi-tile screen", subtitle: `GQ XRayDar · ${new Date().toISOString().slice(0, 10)}` }).toBlob(res, "image/png"); });
  const savePicture = async (kind) => {
    if (!gridRef.current) return;
    const title = `${s.title || "Multi-tile screen"} · ${tfLabel(s.tf)} · ${s.relative ? `relative to ${benchRef?.label || "comparison"}` : "absolute"} · ${fmt}`;
    const c = captureStack(gridRef.current, { title, subtitle: `GQ XRayDar · ${new Date().toISOString().slice(0, 10)}` });
    const name = `tiles_${(s.title || "screen").replace(/[^\w]+/g, "_").slice(0, 40)}_${s.tf}`;
    if (kind === "png") await savePng(c, `${name}.png`); else await savePdf(c, `${name}.pdf`, { footer: title });
  };

  return (
    <div className="stack" style={{ gap: 6 }}>
      {picking && <QuickTicker initial={picking.initial} title={picking.index == null ? "Add a tile" : "Change this tile"} onClose={() => setPicking(null)} onPick={(r) => replace(picking.index, r)} />}
      <div className="card tiles-builder">
        <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "flex-end" }}>
          <b>Build a screen</b>
          <label className="lbl-ctl">Country<select value={b.country} onChange={(e) => setB({ ...b, country: e.target.value, group: "" })}><option value="">All countries</option>{d.countries.map((c) => <option key={c}>{c}</option>)}</select></label>
          <label className="lbl-ctl">Group by<select value={b.level} onChange={(e) => setB({ ...b, level: e.target.value, group: "" })}><option value="sector">Sector</option><option value="industryGroup">Industry group</option><option value="industry">Industry</option></select></label>
          <label className="lbl-ctl">{b.level === "sector" ? "Sector" : b.level === "industryGroup" ? "Industry group" : "Industry"}<select value={b.group} onChange={(e) => setB({ ...b, group: e.target.value })}><option value="">All</option>{groupOptions.map((g) => <option key={g}>{g}</option>)}</select></label>
          <label className="lbl-ctl">How many<select value={b.n} onChange={(e) => setB({ ...b, n: +e.target.value })}>{[4, 6, 8, 9, 12, 16, 24, 36, 48].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
          <label className="lbl-ctl">Pick by<select value={b.sort} onChange={(e) => setB({ ...b, sort: e.target.value })}><option value="cap">Largest market cap</option><option value="r1m">Best 1-month return</option><option value="r3m">Best 3-month return</option><option value="rs">Best RS rank</option></select></label>
          <button className="btn sm primary" onClick={build}>Show tiles</button>
          <select className="input sm" value="" title="Fill the tiles with a watchlist" onChange={(e) => e.target.value && fromWatchlist(e.target.value)}>
            <option value="">From watchlist…</option>
            {Object.entries(wls || {}).map(([k, w]) => <option key={k} value={k}>{w.name || k} ({(w.ids || []).length})</option>)}
          </select>
          <button className="btn sm ghost" onClick={() => setCmdOpen(!cmdOpen)}>{cmdOpen ? "Hide typed command" : "Or type a command…"}</button>
          {refs.length > 0 && <button className="btn sm ghost" onClick={() => { set({ refs: [], title: "" }); setNote(null); setMax([]); }}>Clear</button>}
        </div>
        {cmdOpen && <div style={{ marginTop: 6 }}>
      <div className="row" style={{ gap: 6, flexWrap: "nowrap" }}>
        <input className="input" style={{ flex: 1, minWidth: 200 }} value={cmd} placeholder={`Type a command, e.g. "${EXAMPLE}"`} onChange={(e) => setCmd(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && cmd.trim()) run(cmd.trim()); }} />
        <button className="btn sm primary" disabled={!cmd.trim()} onClick={() => run(cmd.trim())}>Show</button>
        <select className="input sm" value="" title="Saved shortcuts" onChange={(e) => { const k = e.target.value; if (k && shortcuts[k]) { setSt({ ...DEFAULT, ...shortcuts[k], syncMode: shortcuts[k].syncMode && shortcuts[k].syncMode !== "none" ? shortcuts[k].syncMode : "time" }); setMax([]); setNote(null); } }}>
          <option value="">Shortcuts…</option>
          {Object.keys(shortcuts).map((k) => <option key={k} value={k}>{k}</option>)}
        </select>
        <button className="btn sm" disabled={!refs.length} title="Save this screen as a shortcut" onClick={() => { const n = prompt("Shortcut name", s.title || "My tiles"); if (n) setShortcuts({ ...shortcuts, [n.slice(0, 40)]: s }); }}>Save shortcut</button>
        {Object.keys(shortcuts).length > 0 && <button className="btn sm ghost" title="Delete a shortcut" onClick={() => { const n = prompt(`Delete which shortcut? (${Object.keys(shortcuts).join(", ")})`); if (n && shortcuts[n]) { const c = { ...shortcuts }; delete c[n]; setShortcuts(c); } }}>✕</button>}
      </div>
        </div>}
        {s.title && <div className="small" style={{ marginTop: 6 }}><b>{s.title}</b>{refs.length > 12 && <span className="row" style={{ display: "inline-flex", gap: 4, marginLeft: 10 }}>
          <button className="btn sm" disabled={pg <= 0} onClick={() => setPage(pg - 1)}>◀ Prev 12</button>
          <span className="mono small">{pg * 12 + 1}–{Math.min(refs.length, pg * 12 + 12)} of {refs.length}</span>
          <button className="btn sm" disabled={pg >= pages - 1} onClick={() => setPage(pg + 1)}>Next 12 ▶</button></span>}</div>}
      </div>
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <div className="seg" title="Period of every tile (keys D W M Q H Y)">{TFS.map((t) => <button key={t} className={s.tf === t ? "on" : ""} onClick={() => set({ tf: t, tileTf: {} })}>{tfLabel(t)}</button>)}</div>
        <TfPicker value={s.tf} onChange={(tf) => set({ tf, tileTf: {} })} />
        <button className={`btn sm ${Object.values(studies).some((x) => x?.on) ? "primary" : ""}`} onClick={() => setTrayOpen(!trayOpen)} title="Add any indicator from the library to every tile (ƒ on a tile gives that tile its own)">Indicators (all tiles){Object.values(studies).filter((x) => x?.on).length ? ` (${Object.values(studies).filter((x) => x?.on).length})` : ""} ▾</button>
        <Seg value={s.relative ? "rel" : "abs"} options={[{ value: "abs", label: "Absolute price" }, { value: "rel", label: "Relative" }]} onChange={(x) => set({ relative: x === "rel" })} />
        {s.relative && <><span className="small muted">vs</span><InstrumentPicker value={benchRef ? { label: benchRef.label } : null} onChange={(r) => set({ bench: r ? encodeRef(r) : null })} placeholder="Each stock's benchmark (BSE 500 / S&P 500)" width={240} category={false} />{benchRef && <button className="btn sm ghost" title="Back to each stock's own benchmark" onClick={() => set({ bench: null })}>✕</button>}</>}
        {isInhouse() && <Seg value={s.format} options={[{ value: "MMA", label: "MMA" }, { value: "ACC", label: "ACC" }, { value: "PLAIN", label: "Plain" }]} onChange={(format) => set({ format })} />}
        {!s.relative && <select className="input sm" value={s.price} onChange={(e) => set({ price: e.target.value })} title="Price as a line (green up / red down), bars or candles">{PRICE_STYLES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>}
        <Check checked={s.log} onChange={(x) => set({ log: x })}>Log</Check>
        <Check checked={s.rsi} onChange={(x) => set({ rsi: x })}>RSI pane</Check>
        <Seg value={syncMode} options={SYNC_MODES} onChange={setSyncMode} />
        {timeSync && <Check checked={s.syncZoom !== false} onChange={(x) => set({ syncZoom: x })}>Link zoom</Check>}
        {timeSync && <Check checked={s.syncCross !== false} onChange={(x) => set({ syncCross: x })}>Link crosshair</Check>}
        <Check checked={s.showDraw !== false} onChange={(x) => set({ showDraw: x })}>Show my drawings</Check>
        <button className="btn sm" onClick={() => setPicking({ index: null, initial: "" })} disabled={refs.length >= 48}>+ Tile</button>
        {max.length > 0 && <button className="btn sm primary" onClick={() => setMax([])}>Back to all tiles</button>}
        {max.length === 1 && refs.length > 1 && <select className="input sm" value="" title="Open a second tile beside this one" onChange={(e) => e.target.value !== "" && setMax([max[0], +e.target.value])}>
          <option value="">Add beside…</option>
          {refs.map((r, j) => (j === max[0] ? null : <option key={j} value={j}>{j + 1}. {(r.kind === "sec" ? d.secById.get(r.id)?.symbol : r.label) || r.label}</option>))}
        </select>}
        {refs.length > 0 && <SendChartButton title={s.title || "Multi-tile screen"} getBlob={sendBlob} link={() => window.location.hash || "#/tiles"} />}
        {refs.length > 0 && <><button className="btn sm" onClick={() => savePicture("png")}>Download PNG</button><button className="btn sm" onClick={() => savePicture("pdf")}>Download PDF</button></>}
      </div>
      {!max.length && <ChartLayoutToggle value={Math.min(4, s.cols)} onChange={(n) => {
        if (n > 1) return set({ cols: n });
        const first = refs[0]; // one chart = the Chart lab on the first tile, same period
        if (first?.kind === "sec") navigate(`chart/${first.id}`, { tf: s.tf }); else set({ cols: 1 });
      }} />}
      {trayOpen && <div className="card tight stack" style={{ gap: 6 }}>
        <div className="row between"><b>Indicators on every tile</b><button className="btn sm ghost" onClick={() => setTrayOpen(false)}>Close</button></div>
        <StudySets kind="studies" value={studies} onLoad={setStudies} />
        <StudiesPanel studies={studies} onChange={setStudies} />
        <div className="small muted">Pick any indicator, set its periods, and save the set under a name to load it again later. Each tile calculates it on its own candles and period. Choose "Plain" above for tiles with no moving-average format.</div>
      </div>}
      {tileInd != null && refs[tileInd] && <div className="card tight stack" style={{ gap: 6 }}>
        <div className="row between"><b>Indicators on tile {tileInd + 1} only ({(refs[tileInd].kind === "sec" ? d.secById.get(refs[tileInd].id)?.symbol : refs[tileInd].label) || ""})</b>
          <span className="row" style={{ gap: 6 }}>{s.tileStudies?.[tileInd] && <button className="btn sm" onClick={() => { const o = { ...(s.tileStudies || {}) }; delete o[tileInd]; set({ tileStudies: o }); }}>Use the screen's indicators</button>}<button className="btn sm ghost" onClick={() => setTileInd(null)}>Close</button></span></div>
        <StudySets kind="studies" value={s.tileStudies?.[tileInd] || {}} onLoad={(v) => set({ tileStudies: { ...(s.tileStudies || {}), [tileInd]: v } })} />
        <StudiesPanel studies={s.tileStudies?.[tileInd] || {}} onChange={(v) => set({ tileStudies: { ...(s.tileStudies || {}), [tileInd]: v } })} />
        <div className="small muted">These indicators replace the screen-wide ones on this tile. Saved with the screen.</div>
      </div>}
      {stockSync && <div className="note small">Scrip synchronisation is on: every tile shows the same instrument. Change it on any tile (✎ or C) and all follow; give each tile its own period with its period box.</div>}
      {note && <div className={`note small ${note.kind}`}>{note.text}</div>}
      {!refs.length ? <Empty>Choose a country and a sector above and press “Show tiles”, fill from a watchlist, type a command, or add tiles one by one.</Empty> : (
        <div ref={gridRef} className="anl tiles" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
          {shown.map((i) => (
            <Tile key={s.refs[i] + i} r={refs[i]} i={i} relative={s.relative} benchChoice={benchRef} mode={mode} tf={s.tileTf?.[i] || s.tf} onTf={(t) => set({ tileTf: { ...(s.tileTf || {}), [i]: t } })} studies={s.tileStudies?.[i] || studies} ownStudies={!!s.tileStudies?.[i]} onStudies={() => setTileInd(tileInd === i ? null : i)} canDraw={s.showDraw !== false && refs[i]?.kind === "sec"} onDraw={addTileDrawing} drawings={s.showDraw !== false && refs[i]?.kind === "sec" ? allDrawings[refs[i].id] || NO_DRAWINGS : NO_DRAWINGS} v={view} rsiPane={s.rsi} full={max.length > 0}
              height={tileH} sync={max.length || !timeSync ? null : sync} maximised={max.includes(i)} marked={marked === i}
              onMax={(e) => toggleMax(i, e)} onChange={() => setPicking({ index: i, initial: "" })} onRemove={() => remove(i)} />
          ))}
        </div>
      )}
      <div className="small muted">Keys: D W M Q H Y change every tile's period · C adds a tile. ⤢ maximises a tile with all its RSI panes; Shift + ⤢ marks a tile, then ⤢ on another opens the two side by side (or use “Add beside” when one is open). {s.relative ? "Relative = the instrument divided by the comparison series, in one currency." : ""}</div>
    </div>
  );
}

function Tile({ r, i, relative: rel, benchChoice, mode, tf, onTf, studies, ownStudies, onStudies, drawings = NO_DRAWINGS, canDraw = false, onDraw = null, v, rsiPane, full, height, sync, maximised, marked, onMax, onChange, onRemove }) {
  const [ind] = useIndSettings();
  const paneOrd = usePaneOrder("tiles");
  const [ovl] = useOverlayAll();
  const [panelMode] = usePanelMode();
  const d = useData();
  const sec = r.kind === "sec" ? d.secById.get(r.id) : null;
  const liveLine = useLiveLine(sec);
  // drawing on a tile: one click for a level, two for a trend line, placed on this tile's own bars (the same shapes the Chart lab saves)
  const [tool, setTool] = useState("none");
  const toolRef = useRef(tool), pendingRef = useRef([]), seriesGet = useRef(null), drawRef = useRef(null);
  useEffect(() => { toolRef.current = tool; pendingRef.current = []; }, [tool]);
  useEffect(() => { drawRef.current = onDraw && sec ? (dw) => onDraw(sec.id, dw) : null; });
  const onChart = (chart, getSeries) => {
    seriesGet.current = getSeries;
    chart.subscribeClick((p) => {
      const t = toolRef.current, ser = seriesGet.current?.();
      if (t === "none" || !drawRef.current || !p.point || p.time == null || !ser) return;
      const price = ser.coordinateToPrice(p.point.y);
      if (price == null || !(price > 0)) return;
      const pt = { time: p.time, price: +price.toFixed(4) };
      if (t === "hline") { drawRef.current({ type: "hline", a: pt }); setTool("none"); return; }
      pendingRef.current.push(pt);
      if (pendingRef.current.length >= 2) {
        const [a, b] = pendingRef.current; pendingRef.current = [];
        if (a.time !== b.time) { drawRef.current({ type: "trend", a, b }); setTool("none"); }
      }
    });
  }; // live / delayed price and previous close on the price pane while the market is open
  // relative tiles with no comparison picked: each stock against its own benchmark (it used to load no comparison at all)
  const bench = useMemo(() => (!rel ? null : benchChoice || (sec ? stockBenchmark(sec, d.secs) : { kind: "index", key: "CW|USD|G", label: "Global CW (USD)" })), [rel, benchChoice, sec, d.secs]);
  const { data, loading, error } = useAsync(async () => {
    const bars = await loadInstrument(d.api, r, d);
    if (!bars) return { bars: null };
    let b = null, aligned = null;
    if (bench) {
      b = await loadInstrument(d.api, bench, d).catch(() => null);
      if (b && !b.label) b.label = bench.label;
      if (b) aligned = await alignCurrency(d.api, bars, b).catch(() => null);
    }
    return { bars, b, aligned };
  }, [r.kind, r.id, r.key, bench?.kind, bench?.id, bench?.key]);
  const m0 = d.info.methodology.indicators;
  const col = useMemo(() => {
    if (!data?.bars) return null;
    return buildAnalystColumn({ mode, tf, bars: data.bars, benchLabel: bench?.label?.split(" · ")[0] || "", bench: data.b && data.aligned ? { time: data.b.time, close: data.aligned.b } : null, rscCloses: data.aligned?.a,
      rsiPeriod: ind.rsi, rsiMethod: m0.rsiMethod, rscBase: ind.rscBase, mmaShort: ind.mmaShort, mmaLong: ind.mmaLong, accPeriods: ind.acc });
  }, [data, mode, tf, bench?.label, m0, ind]);
  const extra = useMemo(() => {
    const o = col?.rows?.[0]?.ohlc || col?.rows?.find((x) => x.kind === "price")?.ohlc;
    const pr = col?.rows?.find((x) => x.kind === "price");
    const studiesOn = Object.values(studies || {}).some((x) => x?.on);
    if (!o || !pr?.time?.length || (!studiesOn && !drawings.length)) return null;
    const b = { time: pr.time, open: o.open, high: o.high, low: o.low, close: o.close, volume: o.volume };
    let so = { price: [], levels: [], markers: [], panes: [], notes: [] };
    try { if (studiesOn) so = studyOverlays(b, studies, tf); } catch { /* keep the chart */ }
    const sp = splitOverlay(so.panes, ovl);   // indicators set to "on the price chart" (or the all-on-one switch) become lines on the price chart
    const own = overlaySpecs(sp.over);
    so = { ...so, panes: mergePanes(sp.rest, panelMode) };
    if (!drawings.length) return { bars: b, price: [...so.price, ...own], levels: so.levels, markers: so.markers, panes: so.panes, notes: so.notes };
    const price = [...(so.price || []), ...own], levels = [...(so.levels || [])], markers = [...(so.markers || [])];
    try {
      const dw = drawingOverlays(b, drawings), tl = tileDrawings(drawings, b.time);
      price.push(...dw.price); levels.push(...dw.levels); markers.push(...dw.markers);
      levels.push(...tl.levels);
      for (const sg of tl.segments) price.push({ type: "line", data: sg.time.map((t, j) => ({ time: t, value: sg.value[j] })), options: { color: sg.color, lineWidth: 1, lineStyle: 2, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false, title: sg.title } });
    } catch { /* a drawing that cannot be placed is left out */ }
    markers.sort((x, y) => (x.time < y.time ? -1 : x.time > y.time ? 1 : 0));
    return { bars: b, price, levels, markers, panes: so.panes || [], notes: so.notes || [] };
  }, [col, studies, tf, drawings, ovl, panelMode]);
  const relative = mode.startsWith("RSC");
  const mainIdx = relative ? 1 : 0;
  // a maximised tile shows its whole Analyst column; a small one its main pane (+ RSI if asked)
  const rowIdx = col ? (full ? col.rows.map((_, k) => k) : rsiPane ? [mainIdx, mainIdx + 1] : [mainIdx]) : [];
  const head = col?.header;
  const hH = 20;
  const nExtra = extra?.panes?.length || 0;
  const avail = height - hH - 3 * (rowIdx.length + nExtra) - 3 * Math.max(0, rowIdx.length + nExtra - 1); // column gaps and pane borders
  const availMain = nExtra ? Math.floor(avail * 0.62) : avail, exEach = nExtra ? Math.max(50, Math.floor((avail - availMain) / nExtra)) : 0;
  const hs = rowIdx.length <= 1 ? [availMain] : rowIdx.map((_, k) => Math.floor(k === 0 ? availMain * (full ? 0.34 : 0.62) : (availMain * (full ? 0.66 : 0.38)) / (rowIdx.length - 1)));
  const name = sec ? sec.symbol : (r.label || "").split(" · ")[0];
  return (
    <div className="anl-col tile" style={{ height }}>
      <div className={`anl-head ${marked ? "on" : ""}`} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", height: 20, minHeight: 20, flex: "0 0 20px" }} title={sec ? `${sec.symbol} · ${sec.name} · ${sec.country}${sec.capUsdNow ? ` · cap ${fmtCapOf(sec)}` : ""}` : r.label}>
        <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{i + 1}. {name}{head ? `  ${head.close.toFixed(2)}  [${head.chg == null ? "—" : `${head.chg >= 0 ? "+" : ""}${(head.chg * 100).toFixed(2)}%`}]  ${analystDate(head.date)}` : ""}{sec?.capUsdNow ? `  · ${fmtCapOf(sec)}` : ""}</span>
        <span className="tile-tools" data-html2canvas-ignore>
          {sec && <a title="Open in the Analyst screens" onClick={() => navigate(`screens/${mode}/${encodeURIComponent(`s:${sec.id}`)}`, bench ? { bench: bench.kind === "index" ? `idx:${bench.key}` : bench.kind === "x" ? `x:${bench.key}` : bench.id } : undefined)}>↗</a>}
          {canDraw && !relative && <><a title={tool === "hline" ? "Click a price on the chart to place the level (click here to cancel)" : "Draw a horizontal level: click here, then click a price"} onClick={() => setTool(tool === "hline" ? "none" : "hline")} style={tool === "hline" ? { color: "#22c55e", fontWeight: 700 } : undefined}>━</a>
          <a title={tool === "trend" ? "Click two points on the chart (click here to cancel)" : "Draw a trend line: click here, then click two points"} onClick={() => setTool(tool === "trend" ? "none" : "trend")} style={tool === "trend" ? { color: "#22c55e", fontWeight: 700 } : undefined}>╱</a></>}
          <TfPicker dark value={tf} onChange={onTf} />
          <a title={ownStudies ? "This tile has its own indicators: edit them" : "Add indicators to this tile only"} onClick={onStudies} style={ownStudies ? { color: "#22c55e", fontWeight: 700 } : undefined}>ƒ</a>
          <a title="Change instrument" onClick={onChange}>✎</a>
          <a title={maximised ? "Back to all tiles" : marked ? "Marked: click ⤢ on another tile to open both" : "Maximise (Shift + click marks it to open with another)"} onClick={onMax}>{maximised ? "⤡" : "⤢"}</a>
          <a title="Remove" onClick={onRemove}>✕</a>
        </span>
      </div>
      {loading ? <div className="anl-empty" style={{ height: avail }}><Loading /></div> : error ? <div className="anl-empty" style={{ height: avail }}>{String(error.message)}</div>
        : !col ? <div className="anl-empty" style={{ height: avail }}>no price history</div>
        : rowIdx.map((k, j) => (
          <Pane key={k} row={col.rows[k]} ri={k} last={j === rowIdx.length - 1} mode={mode} overlay={mode.endsWith("ACC") ? "acc" : "mma"} v={v} tf={tf} from=""
            height={Math.max(60, hs[j])} sync={sync} rangeKey={`${tf}|${mode}|${r.id || r.key}`} extra={col.rows[k].kind === "price" ? extra : null} live={liveLine} onChart={canDraw && !relative ? onChart : null}
            dw={rowBars(col.rows.find((x) => x.kind === "price")) ? { name: sec?.symbol || r.label || r.key || "", tf, bars: rowBars(col.rows.find((x) => x.kind === "price")), overlay: mode.endsWith("ACC") ? "acc" : "mma" } : null} />
        ))}
      {paneOrd.apply(extra?.panes || []).map((pn, pi, all) => (
        <StudyPane key={pn.key} onMove={paneOrd.mover(all, pi)} pane={pn} time={col.rows.find((x) => x.kind === "price").time} last={pi === all.length - 1} tf={tf} from="" height={exEach} sync={sync} rangeKey={`${tf}|${mode}|${r.id || r.key}|${pn.key}`}
          dw={{ name: sec?.symbol || r.label || r.key || "", tf, bars: rowBars(col.rows.find((x) => x.kind === "price")) }} />
      ))}
      {relative && col && !col.rows[1]?.time?.length && <Badge kind="r">no comparison series</Badge>}
    </div>
  );
}
