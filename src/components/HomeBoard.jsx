// Home widgets: each person builds their own start screen from widgets (index / stock levels, news, a watchlist, top
// movers, page shortcuts). Saved as the synced doc `home.layout`, so it follows the person to every device.
// Someone who only wants Nifty 50 and Bank Nifty levels keeps exactly that; nothing here opens a page by itself.
import { NavIcon } from "./NavIcon.jsx";
import { Search } from "lucide-react";
import { useAccount } from "./Account.jsx";
import { openGuide, greeting, firstName } from "../lib/guide/bus.js";
import { SignalsWidget } from "./SignalCards.jsx";
import { ScoreScans } from "./ScoreScans.jsx";
import { FinXrayWidget } from "./FinXrayFeed.jsx";
import { InterviewsWidget } from "./Interviews.jsx";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAsync } from "../lib/useAsync.js";
import { loadFxMap, makeFxAt } from "../lib/pmsData.js";
import { helpIconProps } from "../lib/helpOpen.js";
import { WIDGET_HELP } from "../lib/help/menuHelp.js";
import { useData } from "../data/store.jsx";
import { usePersistent, uid } from "../lib/storage.js";
import { href } from "../lib/router.js";
import { NAV, MENU_MINIMISED, ADMIN_ONLY } from "../lib/nav.js";
import { isHidden } from "../lib/features.js";
import { InstrumentPicker } from "./pickers.jsx";
import { encodeRef, decodeRef, useExtras } from "../lib/instruments.js";
import { loadInstrument } from "../lib/series.js";
import { useLiveQuotes } from "../lib/live.js";
import { fieldValue } from "../../engine/fields.js";
import { fmtNum, fmtPct, signClass } from "../lib/format.js";
import { NewsEditions, useNews } from "./News.jsx";
import { Treemap, divergingColor } from "./Treemap.jsx";
import { api, SERVER_ON } from "../lib/server.js";
import { onUnread } from "../lib/community.js";
import { loadSeries as loadXasset } from "../lib/xasset.js";
import { xReturns } from "../../engine/crossAsset.js";
import { runLedger, holdings, valueHistory, xirr, flowsFromHistory } from "../../engine/portfolio.js";
import { parseOff, offSeries, offQuote } from "../../engine/offRef.js";
import { navigate } from "../lib/router.js";
import { NEWS_TOPICS } from "../../engine/news.js";
import ReactGridLayout, { useContainerWidth, verticalCompactor, getCompactor } from "react-grid-layout";
import "react-grid-layout/css/styles.css";
import { GRID_COLS, ROW_H, GAP, MIN_W, MIN_H, rowsFor, sizeOf, placeMissing, reflow, upgradeLayout, sameGeometry } from "../lib/homeGrid.js";
import { LaunchWidget, GuideWidget, LAUNCH } from "./HomeSections.jsx";
import { DEFAULT_LAUNCH } from "../lib/uiPrefs.js";

// Markets a levels widget can show. Global = no country filter.
const MARKETS = [["India", "India"], ["US", "United States"], ["Global", null]];
const marketCountry = (m) => (MARKETS.find(([k]) => k === m) || [])[1] ?? null;
const countryMarket = (c) => (c === "India" ? "India" : c === "United States" ? "US" : "Global");
// A widget saved before the market choice existed takes the market of its first instrument.
function inferMarket(d, refs) {
  for (const r of refs || []) {
    const sec = typeof r === "string" && r.startsWith("s:") ? d.secById.get(Number(r.slice(2)) || r.slice(2)) : null;
    if (sec?.country) return countryMarket(sec.country);
  }
  return "Global";
}
// Keep a ref only if it belongs to the widget's market. A ref whose country we cannot tell is dropped, never shown.
const inMarket = (d, r, market, extras = []) => {
  const c = marketCountry(market);
  if (!c) return true;
  if (typeof r === "string" && r.startsWith("s:")) return d.secById.get(r.slice(2))?.country === c;
  if (typeof r === "string" && r.startsWith("x:")) return extras.find((x) => x.key === r.slice(2) || x.symbol === r.slice(2))?.country === c;
  return false;
};

const ALL_PAGES = NAV.flatMap(([, items]) => items).filter(([p]) => p !== "home" && !MENU_MINIMISED.has(p) && !ADMIN_ONLY.has(p));
// read at render time: what an outside member may open is known only once their account has loaded
const pagesNow = () => ALL_PAGES.filter(([p]) => !isHidden(p.split("?")[0]));
const pageLabel = (p) => ALL_PAGES.find(([k]) => k === p)?.[2] || p;

function findSec(d, symbol, country) {
  return d.secs.find((s) => s.symbol === symbol && s.assetClass === "Index" && (!country || s.country === country));
}
const refOf = (d, symbol, country) => { const s = findSec(d, symbol, country); return s ? `s:${s.id}` : null; };

export const WIDGETS = {
  levels: { label: "Index & stock levels", desc: "Big numbers for the instruments you pick" },
  news: { label: "Economic news", desc: "Headlines, a new edition every hour; page back through earlier hours and days" },
  watchlist: { label: "Watchlist", desc: "One of your lists with prices and day change" },
  movers: { label: "Top movers", desc: "Biggest gainers and losers of one market" },
  signals: { label: "Daily Signals", desc: "New highs, breakouts, strong results and other events in the latest data" },
  interviews: { label: "Management Interviews", desc: "What company managements said lately, with the tone of each" },
  finxray: { label: "GQ FinXray Alerts", desc: "Your own GQ FinXray alerts, newest first" },
  scorescans: { label: "Score Scans", desc: "Ready-made lists on the momentum, technical and fundamental scores, with today's count" },
  shortcuts: { label: "Shortcuts", desc: "Your favourite pages, one click away" },
  portfolio: { label: "Portfolio", desc: "Value, today's change and the biggest holdings of one portfolio" },
  pfperf: { label: "Portfolio Performance", desc: "Market value, daily and open P/L, benchmark and every holding, like a broker app" },
  chat: { label: "XRD Chat", desc: "Unread messages and your latest conversations" },
  xasset: { label: "Cross Asset Comparison", desc: "Equities, bonds, commodities, currencies and crypto as coloured tiles" },
  heatmap: { label: "Market Heatmap", desc: "The sectors of one market as coloured tiles, for today or a longer period" },
  charts: { label: "Price Charts", desc: "One to four small price charts side by side" },
  funds: { label: "Funds", desc: "Best-performing ETFs; mutual funds coming soon" },
};

export function presetLayout(d, name) {
  const r = (...pairs) => pairs.map(([s, c]) => refOf(d, s, c)).filter(Boolean);
  let nifty = r(["NIFTY 50", "India"], ["NIFTY BANK", "India"]);
  if (!nifty.length) nifty = d.secs.filter((s) => s.assetClass === "Index").slice(0, 2).map((s) => `s:${s.id}`); // data without those two indices
  // top up with indices of the same market only (never another country's)
  const fill = (refs, country = null) => (refs.length >= 3 ? refs : [...new Set([...refs, ...d.secs.filter((s) => s.assetClass === "Index" && (!country || s.country === country)).slice(0, 6).map((s) => `s:${s.id}`)])]);
  if (name === "minimal") return { widgets: [{ id: uid(), type: "levels", refs: nifty, show: "level", market: "India", w: "full" }] };
  if (name === "blank") return { widgets: [] };
  if (name === "charts") return { density: "compact", widgets: [
    { id: uid(), type: "levels", refs: nifty, show: "change", market: "India", w: "full" },
    { id: uid(), type: "charts", refs: fill(nifty, "India").slice(0, 4), cols: 4, w: "full" },
    { id: uid(), type: "heatmap", country: "India", h: "1D", w: "half" },
    { id: uid(), type: "watchlist", w: "half" },
  ] };
  if (name === "global") return { widgets: [
    { id: uid(), type: "levels", refs: fill(r(["^GSPC", "United States"], ["I:NDX", "United States"], ["^FTSE", "United Kingdom"], ["^GDAXI", "Germany"], ["^N225", "Japan"], ["^HSI", "Hong Kong"], ["NIFTY 50", "India"])), show: "spark", market: "Global", w: "full" },
    { id: uid(), type: "news", topic: "World business", w: "half" },
    { id: uid(), type: "movers", country: "United States", w: "half" },
  ] };
  return { widgets: [ // "india" = the default: the high-use items (portfolio, watchlist, funds, chat) visible at once
    { id: uid(), type: "levels", refs: fill([...nifty, ...r(["SENSEX", "India"], ["NIFTY MIDCAP 100", "India"], ["INDIA VIX", "India"])], "India"), show: "spark", market: "India", w: "full" },
    { id: uid(), type: "portfolio", w: "half" },
    { id: uid(), type: "watchlist", w: "half" },
    { id: uid(), type: "chat", w: "half" },
    { id: uid(), type: "news", topic: null, lines: 6, w: "half" },
    { id: uid(), type: "heatmap", country: "India", h: "1D", w: "half" },
    { id: uid(), type: "funds", market: "India", w: "half" },
    { id: uid(), type: "shortcuts", pages: ["portfolio", "watchlists", "etfperf", "community", "xasset", "chart", "screener", "dchain"], w: "full" },
  ] };
}

function Spark({ values, up }) {
  if (!values || values.length < 2) return null;
  const lo = Math.min(...values), hi = Math.max(...values), span = hi - lo || 1;
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * 100).toFixed(1)},${(28 - ((v - lo) / span) * 26 - 1).toFixed(1)}`).join(" ");
  return (
    <svg className="spark" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={`0,28 ${pts} 100,28`} className={`spark-fill ${up ? "up" : "dn"}`} />
      <polyline points={pts} className={`spark-line ${up ? "up" : "dn"}`} />
    </svg>
  );
}

function LevelTile({ refStr, show, edit, onRemove }) {
  const d = useData();
  const ref = useMemo(() => decodeRef(refStr, d), [refStr, d]);
  const sec = ref?.kind === "sec" ? d.secById.get(ref.id) : null;
  const row = sec ? d.rowById.get(sec.id) : null;
  const live = useLiveQuotes(sec ? [sec.id] : []).quotes[sec?.id];
  const [ser, setSer] = useState(null);
  useEffect(() => {
    let off = false;
    if (ref && (show === "spark" || !row)) loadInstrument(d.api, ref, d).then((x) => { if (!off) setSer(x); }).catch(() => {});
    return () => { off = true; };
  }, [ref, show, row, d]);
  const closes = ser?.close?.filter((v) => v != null) || [];
  const level = live?.price ?? (row ? fieldValue("close", row) : closes.at(-1));
  const chg = live?.changePct ?? (row ? fieldValue("ret1D", row) : closes.length > 1 ? (closes.at(-1) / closes.at(-2) - 1) * 100 : null);
  const name = sec ? sec.name : ser?.label || ref?.label || refStr;
  const [clock, setClock] = useState(0); // ms since epoch, refreshed every 20 s (render must stay pure)
  useEffect(() => { setClock(Date.now()); const t = setInterval(() => setClock(Date.now()), 20_000); return () => clearInterval(t); }, [live?.asOf]);
  const fresh = !!live && clock - (live.asOf || 0) < 5 * 60_000; // the dot means a price from the last five minutes, not just "has a quote"
  const link = sec ? href(`chart/${sec.id}`) : href(`brp?r=${encodeURIComponent(refStr)}`);
  return (
    <a className={`lvl-tile ${signClass(chg)}`} href={edit ? undefined : link} title={`${name}${fresh ? " · live" : " · last price"}`}>
      {edit && <button className="lvl-x" onClick={(e) => { e.preventDefault(); onRemove(); }} title="Remove">✕</button>}
      <div className="lvl-name">{name}{fresh && <span className="live-dot" title="Live price" />}</div>
      <div className="lvl-val mono">{level != null ? fmtNum(level, Math.abs(level) >= 100 ? 0 : 2) : "—"}</div>
      {show !== "level" && <div className={`lvl-chg mono ${signClass(chg)}`}>{chg != null ? `${chg > 0 ? "▲" : chg < 0 ? "▼" : ""} ${fmtPct(chg, 2)}` : "—"}</div>}
      {show === "spark" && <Spark values={closes.slice(-90)} up={(chg ?? 0) >= 0} />}
    </a>
  );
}

function LevelsWidget({ w, set, edit }) {
  const d = useData();
  const extras = useExtras(d.api);
  // a widget saved empty (or emptied) shows the default indices of its market instead of a blank box
  const refs0 = w.refs?.length ? w.refs : presetLayout(d, (w.market || "India") === "Global" ? "global" : "india").widgets[0].refs;
  const market = w.market || inferMarket(d, refs0);
  const shown = refs0.filter((r) => inMarket(d, r, market, extras));
  return (
    <>
      {edit && (
        <div className="row wrap" style={{ gap: 8, marginBottom: 8 }}>
          <div className="seg" title="Market for this widget">{MARKETS.map(([k]) => <button key={k} className={market === k ? "on" : ""} onClick={() => set({ market: k })}>{k}</button>)}</div>
          <InstrumentPicker market={marketCountry(market)} value={null} onChange={(r) => r && set({ refs: [...new Set([...refs0, encodeRef(r)])] })} placeholder={`Add an ${market === "Global" ? "" : market + " "}index, stock, ETF…`} width={240} />
          <div className="seg">{[["level", "Level only"], ["change", "+ day change"], ["spark", "+ mini chart"]].map(([k, l]) => <button key={k} className={w.show === k ? "on" : ""} onClick={() => set({ show: k })}>{l}</button>)}</div>
        </div>)}
      {!shown.length ? <div className="small muted">Click Customise, then add the {market === "Global" ? "" : market + " "}instruments you want to see here.</div> : (
        <div className={`lvl-grid ${w.show === "level" ? "big" : ""}`}>
          {shown.map((r) => <LevelTile key={r} refStr={r} show={w.show || "change"} edit={edit} onRemove={() => set({ refs: refs0.filter((x) => x !== r) })} />)}
        </div>)}
    </>
  );
}

function NewsWidget({ w, set, edit }) {
  const n = useNews();
  return (
    <>
      <div className="row wrap" style={{ gap: 6, marginBottom: 6 }}>
        <div className="seg seg-wrap">{[[null, "All"], ...NEWS_TOPICS.map((t) => [t, t])].map(([k, l]) => <button key={l} className={(w.topic || null) === k ? "on" : ""} onClick={() => set({ topic: k })}>{l}</button>)}</div>
        {edit && <label className="small">Headlines <select value={w.lines || ""} onChange={(e) => set({ lines: Number(e.target.value) || null })}><option value="">Auto</option>{[3, 5, 8, 12, 20, 30].map((k) => <option key={k} value={k}>{k}</option>)}</select></label>}
      </div>
      <NewsEditions topic={w.topic} limit={w.lines || (w.w === "full" ? 16 : 10)} />
      {n.feeds?.length > 0 && <div className="small muted" style={{ marginTop: 6 }}>Headlines link to the publisher. Sources: {[...new Set(n.feeds.filter((f) => f.ok).map((f) => f.source))].join(", ")}.</div>}
    </>
  );
}

function WatchlistWidget({ w, set, edit }) {
  const d = useData();
  const [wls] = usePersistent("watchlists", {});
  const keys = Object.keys(wls || {});
  const key = w.wl && wls?.[w.wl] ? w.wl : keys[0];
  const list = key ? wls[key] : null;
  const ids = (list?.ids || []).slice(0, 15);
  const live = useLiveQuotes(ids).quotes;
  return (
    <>
      {(edit || keys.length > 1) && <div style={{ marginBottom: 6 }}><select value={key || ""} onChange={(e) => set({ wl: e.target.value })}>{keys.map((k) => <option key={k} value={k}>{wls[k].name}</option>)}</select></div>}
      {!list ? <div className="small muted">No watchlists yet. <a href={href("watchlists")}>Make one</a>.</div> : (
        <table className="mini-tbl"><thead><tr><th>Stock</th><th className="num">Price</th><th className="num">Day %</th></tr></thead><tbody>
          {ids.map((id) => {
            const sec = d.secById.get(id), row = d.rowById.get(id), q = live[id];
            const px = q?.price ?? (row ? fieldValue("close", row) : null), ch = q?.changePct ?? (row ? fieldValue("ret1D", row) : null);
            return sec ? <tr key={id}><td><a href={href(`stock/${id}`)}><b>{sec.symbol}</b></a> <span className="muted small">{sec.name?.slice(0, 26)}</span></td><td className="num mono">{fmtNum(px)}</td><td className={`num mono ${signClass(ch)}`}>{fmtPct(ch, 2)}</td></tr> : null;
          })}
        </tbody></table>)}
    </>
  );
}

function MoversWidget({ w, set }) {
  const d = useData();
  const country = w.country || "India";
  const { up, dn } = useMemo(() => {
    const xs = d.rows.filter((r) => r.sec.country === country && r.sec.assetClass === "Stock" && !r.sec.dormant)
      .map((r) => ({ r, v: fieldValue("ret1D", r) })).filter((x) => x.v != null && Math.abs(x.v) < 60).sort((a, b) => b.v - a.v);
    return { up: xs.slice(0, 5), dn: xs.slice(-5).reverse() };
  }, [d.rows, country]);
  const line = ({ r, v }) => <tr key={r.id}><td><a href={href(`stock/${r.id}`)}><b>{r.sec.symbol}</b></a> <span className="muted small">{r.sec.name?.slice(0, 22)}</span></td><td className={`num mono ${signClass(v)}`}>{fmtPct(v, 2)}</td></tr>;
  return (
    <>
      <div style={{ marginBottom: 6 }}><select value={country} onChange={(e) => set({ country: e.target.value })}>{d.countries.map((c) => <option key={c}>{c}</option>)}</select> <span className="small muted">last session, local currency</span></div>
      <div className="grid g2" style={{ gap: 10 }}>
        <div><div className="small pos" style={{ fontWeight: 600 }}>Gainers</div><table className="mini-tbl"><thead><tr><th>Stock</th><th className="num">Day %</th></tr></thead><tbody>{up.map(line)}</tbody></table></div>
        <div><div className="small neg" style={{ fontWeight: 600 }}>Losers</div><table className="mini-tbl"><thead><tr><th>Stock</th><th className="num">Day %</th></tr></thead><tbody>{dn.map(line)}</tbody></table></div>
      </div>
    </>
  );
}

function ShortcutsWidget({ w, set, edit }) {
  const pages = w.pages || [];
  const icon = (p) => ALL_PAGES.find(([k]) => k === p)?.[1];
  return (
    <>
      <div className="shortcut-grid">
        {pages.filter((p) => !isHidden(String(p).split("?")[0])).map((p) => (
          <a key={p} className="shortcut" href={edit ? undefined : href(p)}>
            <span className="sc-ic"><NavIcon k={p} fallback={icon(p)} /></span><span>{pageLabel(p)}</span>
            {edit && <button className="lvl-x" onClick={(e) => { e.preventDefault(); set({ pages: pages.filter((x) => x !== p) }); }}>✕</button>}
          </a>))}
      </div>
      {edit && <select value="" onChange={(e) => e.target.value && set({ pages: [...pages, e.target.value] })} style={{ marginTop: 8 }}>
        <option value="">+ Add a Page…</option>{pagesNow().filter(([p]) => !pages.includes(p)).map(([p, , l]) => <option key={p} value={p}>{l}</option>)}
      </select>}
    </>
  );
}

// Today / since inception (time-weighted) / XIRR of the portfolio next to its benchmark (Shankar Sir, Dec 2026).
// One currency per portfolio here (no FX on the home page); the Portfolio Manager converts properly.
/** Portfolio value history (TWR) and its benchmark over the same dates; shared by the two portfolio widgets. */
/** Exchange rates for one portfolio: its holdings are converted to the portfolio's own currency (a dollar stock in a rupee portfolio used to be added as if it were rupees). */
function usePfFx(pf) {
  const d = useData();
  const base = pf?.base || "INR";
  const ccyOf = useCallback((r) => parseOff(r)?.ccy || (r?.startsWith("s:") ? d.secById.get(r.slice(2))?.currency : null) || base, [d, base]);
  const need = useMemo(() => [...new Set([base, ...(pf?.txs || []).filter((t) => t.ref).map((t) => ccyOf(t.ref))])].sort().join(","), [pf?.txs, base, ccyOf]);
  const foreign = need !== base;
  const { data } = useAsync(() => (foreign ? loadFxMap(d.api, need.split(",")) : Promise.resolve(null)), [need]);
  const fxAt = useMemo(() => (foreign ? (data ? makeFxAt(data, base) : () => null) : () => 1), [foreign, data, base]);
  return { fxAt, ccyOf, ready: !foreign || !!data, missing: data?.fxMissing || [] };
}
const FxNote = ({ fx }) => (!fx.ready ? <div className="small muted">Loading exchange rates…</div> : fx.missing.length ? <div className="small neg">No exchange rate stored for {fx.missing.join(", ")}: those holdings are not converted.</div> : null);
function usePfPerf(pf, ccy, fx) {
  const d = useData();
  const bench = useMemo(() => (pf.benchmark ? decodeRef(pf.benchmark, d) : (() => { const x = findSec(d, "NIFTY 500", "India") || findSec(d, "^GSPC", "United States"); return x ? { kind: "sec", id: x.id, label: x.name } : null; })()), [pf.benchmark, d]);
  const refs = useMemo(() => [...new Set((pf.txs || []).filter((x) => x.ref).map((x) => x.ref))].sort(), [pf.txs]);
  const [px, setPx] = useState(null);
  useEffect(() => {
    let off = false;
    (async () => {
      const series = new Map();
      await Promise.all(refs.map(async (r) => { const x = await loadInstrument(d.api, decodeRef(r, d), d).catch(() => null); if (x?.time?.length) series.set(r, { time: x.time, close: x.close, currency: x.currency || fx.ccyOf(r) }); }));
      const b = bench ? await loadInstrument(d.api, bench, d).catch(() => null) : null;
      if (!off) setPx({ series, bench: b });
    })();
    return () => { off = true; };
  }, [refs.join(","), bench?.id, d]); // eslint-disable-line react-hooks/exhaustive-deps
  const perf = useMemo(() => {
    if (!px || !px.series.size || !fx.ready) return null;
    const hist = valueHistory(pf.txs || [], new Map([...px.series, ...offSeries(pf.txs)]), { fxAt: fx.fxAt, cashAccount: pf.cashAccount === true });
    if (!hist?.dates?.length) return null;
    const start = hist.dates[0], end = hist.dates.at(-1);
    const twr = hist.twr.at(-1) - 1, days = (Date.parse(end) - Date.parse(start)) / 86400_000;
    const x = days >= 365 ? xirr(flowsFromHistory(hist)) : null;
    let b = null;
    if (px.bench?.time?.length) {
      const ix = px.bench.time.findIndex((tm) => tm >= start), cl = px.bench.close, n = cl.length;
      if (ix >= 0 && cl[ix]) {
        const bx = days >= 365 ? (cl[n - 1] / cl[ix]) ** (365 / days) - 1 : null;
        b = { today: n > 1 && cl[n - 2] ? cl[n - 1] / cl[n - 2] - 1 : null, since: cl[n - 1] / cl[ix] - 1, xirr: bx };
      }
    }
    // rebased lines for a chart: portfolio TWR and benchmark, both 0% at the first trade
    let line = null;
    if (hist.twr?.length) {
      const bt = px.bench?.time || [], bc = px.bench?.close || [];
      let j = 0, b0 = null;
      line = hist.dates.map((dt, i) => { while (j + 1 < bt.length && bt[j + 1] <= dt) j++; const bv = bt[j] <= dt ? bc[j] : null; if (b0 == null && bv) b0 = bv; return { t: dt, p: hist.twr[i] - 1, b: b0 && bv ? bv / b0 - 1 : null }; });
    }
    return { twr, xirr: x, bench: b, start, line };
  }, [px, pf.txs, pf.cashAccount, fx.fxAt, fx.ready]);
  return { perf, bench };
}

function PerfTable({ pf, t, ccy, fx }) {
  const { perf, bench } = usePfPerf(pf, ccy, fx);
  const P = (v, dp = 2) => (v == null || !Number.isFinite(v) ? "—" : fmtPct(v * 100, dp));
  return (
    <table className="mini-tbl perf-tbl">
      <thead><tr><th></th><th className="num">Today</th><th className="num" title="Time-weighted return since your first trade">Since Inception (TWR)</th><th className="num" title="Money-weighted, per year; shown after a year of history">XIRR</th></tr></thead>
      <tbody>
        <tr><td><b>Portfolio</b></td>
          <td className={`num mono ${signClass(t.day)}`}>{symOf(ccy)}{fmtNum(t.day, 0)} <small>({t.dayPct != null ? fmtPct(t.dayPct * 100, 2) : "—"})</small></td>
          <td className={`num mono ${signClass(t.totalPnl)}`}>{symOf(ccy)}{fmtNum(t.totalPnl, 0)} <small>({P(perf?.twr, 1)})</small></td>
          <td className={`num mono ${signClass(perf?.xirr)}`}>{P(perf?.xirr, 1)}</td></tr>
        <tr><td>{bench?.label ? `Benchmark (${String(bench.label).slice(0, 18)})` : "Benchmark"}</td>
          <td className={`num mono ${signClass(perf?.bench?.today)}`}>{P(perf?.bench?.today)}</td>
          <td className={`num mono ${signClass(perf?.bench?.since)}`}>{P(perf?.bench?.since, 1)}</td>
          <td className={`num mono ${signClass(perf?.bench?.xirr)}`}>{P(perf?.bench?.xirr, 1)}</td></tr>
      </tbody>
    </table>
  );
}

function PortfolioWidget({ w, set, edit }) {
  const d = useData();
  const [pfs] = usePersistent("portfolios", []);
  const list = Array.isArray(pfs) ? pfs : [];
  const pf = list.find((p) => p.id === w.pf) || list[0];
  const fx = usePfFx(pf), { fxAt, ccyOf } = fx, txs = pf?.txs;
  const ledger = useMemo(() => (pf && fx.ready ? runLedger(pf.txs || [], { ccyOf, fxAt, cashAccount: pf.cashAccount === true }) : null), [pf, ccyOf, fxAt, fx.ready]);
  const ids = ledger ? [...ledger.positions.values()].filter((p) => p.qty > 0 && p.ref.startsWith("s:")).map((p) => p.ref.slice(2)) : [];
  const live = useLiveQuotes(ids).quotes;
  const hold = useMemo(() => (ledger ? holdings(ledger, { quote: (r) => {
    if (parseOff(r)) return offQuote(r, txs);
    const id = r.slice(2), q = live[id], row = d.rowById.get(id);
    const px = q?.price ?? (row ? fieldValue("close", row) : null);
    const ch = q?.changePct ?? (row ? fieldValue("ret1D", row) : null);
    return px == null ? null : { price: px, prevClose: ch != null ? px / (1 + ch / 100) : null, currency: ccyOf(r) };
  }, fxNow: (c) => fxAt(c) }) : null), [ledger, live, d, ccyOf, fxAt, txs]);
  if (!list.length) return <div className="small muted">No portfolios yet. <a href={href("portfolio")}>Create one</a> from your trades or a broker file.</div>;
  const t = hold?.totals || {};
  const top = (hold?.rows || []).filter((r) => r.open).sort((a, b) => (b.mvBase || 0) - (a.mvBase || 0)).slice(0, w.w === "full" ? 10 : 6);
  const ccy = pf.base || "INR";
  return (
    <>
      {(edit || list.length > 1) && <div style={{ marginBottom: 6 }}><select value={pf.id} onChange={(e) => set({ pf: e.target.value })}>{list.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>}
      <FxNote fx={fx} /><PerfTable pf={pf} t={t} ccy={ccy} fx={fx} />
      <table className="mini-tbl"><thead><tr><th>Top Holdings</th><th className="num">Value ({ccy})</th><th className="num">Weight</th><th className="num">Day %</th></tr></thead><tbody>{top.map((r) => { const sec = d.secById.get(r.ref.slice(2)); const q = live[r.ref.slice(2)]; const ch = q?.changePct ?? (sec ? fieldValue("ret1D", d.rowById.get(sec.id)) : null);
        return <tr key={r.ref}><td>{sec ? <a href={href(`stock/${sec.id}`)}><b>{sec.symbol}</b></a> : parseOff(r.ref)?.symbol || r.ref}</td><td className="num mono">{fmtNum(r.mvBase, 0)}</td><td className="num mono">{t.value ? fmtPct((r.mvBase / t.value) * 100, 1) : "—"}</td><td className={`num mono ${signClass(ch)}`}>{fmtPct(ch, 2)}</td></tr>; })}</tbody></table>
      <div className="small" style={{ marginTop: 4 }}><a href={href("portfolio")}>Open Your Portfolio Manager →</a> <span className="muted">(risk, XIRR, rolling returns)</span></div>
    </>
  );
}

// Portfolio Performance (owner, 2026-12-11, broker-app style): market value, daily and open P/L, the benchmark over the
// same day and since the first trade, a rebased line of portfolio vs benchmark, and every holding with qty @ avg price
// and its daily or open P/L. Values are in the portfolio's own currency; foreign holdings are converted (usePfFx).
const SYM = { INR: "₹", USD: "$", EUR: "€", GBP: "£", JPY: "¥" };
/** currency symbol, or the three-letter code with a space when there is no symbol */
const symOf = (c) => SYM[c] || (c ? `${c} ` : "");
const money0 = (v, ccy) => (v == null || !Number.isFinite(v) ? "—" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${symOf(ccy)}${fmtNum(Math.abs(v), Math.abs(v) >= 1000 ? 0 : 2)}`);
const big = (v, ccy) => { if (v == null) return "—"; const a = Math.abs(v), sym = symOf(ccy); return a >= 1e7 && ccy === "INR" ? `${sym}${fmtNum(v / 1e7, 2)} Cr` : a >= 1e5 && ccy === "INR" ? `${sym}${fmtNum(v / 1e5, 2)} L` : a >= 1e6 ? `${sym}${fmtNum(v / 1e6, 2)}M` : `${sym}${fmtNum(v, 0)}`; };
function PerfLine({ line }) {
  const pts = (line || []).filter((x) => x.p != null);
  if (pts.length < 2) return null;
  const vals = pts.flatMap((x) => [x.p, x.b]).filter((v) => v != null);
  const lo = Math.min(0, ...vals), hi = Math.max(0, ...vals), span = hi - lo || 1;
  const X = (i) => ((i / (pts.length - 1)) * 100).toFixed(2), Y = (v) => (38 - ((v - lo) / span) * 36).toFixed(2);
  const path = (k) => pts.map((x, i) => (x[k] == null ? null : `${X(i)},${Y(x[k])}`)).filter(Boolean).join(" ");
  return (
    <div className="pfp-chart">
      <svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-label="Portfolio against benchmark since the first trade">
        <line x1="0" x2="100" y1={Y(0)} y2={Y(0)} className="pfp-zero" />
        <polyline points={path("b")} className="pfp-b" />
        <polyline points={path("p")} className="pfp-p" />
      </svg>
      <div className="small row" style={{ gap: 12 }}><span><i className="pfp-key p" />Portfolio</span><span><i className="pfp-key b" />Benchmark</span><span className="muted">since {pts[0].t}</span></div>
    </div>
  );
}
function PfPerfWidget({ w, set, edit }) {
  const d = useData();
  const [pfs] = usePersistent("portfolios", []);
  const list = Array.isArray(pfs) ? pfs : [];
  const pf = list.find((p) => p.id === w.pf) || list[0];
  const fx = usePfFx(pf), { fxAt, ccyOf } = fx, txs = pf?.txs;
  const ledger = useMemo(() => (pf && fx.ready ? runLedger(pf.txs || [], { ccyOf, fxAt, cashAccount: pf.cashAccount === true }) : null), [pf, ccyOf, fxAt, fx.ready]);
  const ids = ledger ? [...ledger.positions.values()].filter((p) => p.qty > 0 && p.ref.startsWith("s:")).map((p) => p.ref.slice(2)) : [];
  const live = useLiveQuotes(ids).quotes;
  const hold = useMemo(() => (ledger ? holdings(ledger, { quote: (r) => {
    if (parseOff(r)) return offQuote(r, txs);
    const id = r.slice(2), q = live[id], row = d.rowById.get(id);
    const px = q?.price ?? (row ? fieldValue("close", row) : null);
    const ch = q?.changePct ?? (row ? fieldValue("ret1D", row) : null);
    return px == null ? null : { price: px, prevClose: ch != null ? px / (1 + ch / 100) : null, currency: ccyOf(r) };
  }, fxNow: (c) => fxAt(c) }) : null), [ledger, live, d, ccyOf, fxAt, txs]);
  const ccy = pf?.base || "INR";
  const { perf, bench } = usePfPerf(pf || { txs: [] }, ccy, fx);
  const mode = w.mode || "daily";
  if (!list.length) return <div className="small muted">No portfolios yet. <a href={href("portfolio")}>Create one</a> from your trades or a broker file.</div>;
  const t = hold?.totals || {};
  const openPct = t.cost > 0 ? t.unrealised / t.cost : null;
  const rows = (hold?.rows || []).filter((r) => r.open).sort((a, b) => (b.mvBase || 0) - (a.mvBase || 0));
  const P = (v, dp = 2) => (v == null || !Number.isFinite(v) ? "—" : fmtPct(v * 100, dp));
  return (
    <div className="pfp">
      <div className="row between wrap" style={{ gap: 6 }}>
        {(edit || list.length > 1) ? <select value={pf.id} onChange={(e) => set({ pf: e.target.value })}>{list.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select> : <b>{pf.name}</b>}
        <span className="small muted">{Object.keys(live).length ? "Live prices" : `Last close ${d.info?.asOf || ""}`}</span>
      </div>
      <div className="pfp-sum">
        <div className="pfp-k">Market Value</div><div className="pfp-v big">{big(t.marketValue, ccy)}</div>
        <div className="pfp-k">Daily P/L</div><div className={`pfp-v ${signClass(t.day)}`}>{money0(t.day, ccy)} ({P(t.dayPct)})</div>
        <div className="pfp-k">Open P/L</div><div className={`pfp-v ${signClass(t.unrealised)}`}>{money0(t.unrealised, ccy)} ({P(openPct)})</div>
        <div className="pfp-k">{bench?.label ? `Benchmark · ${String(bench.label).slice(0, 22)}` : "Benchmark"}</div>
        <div className="pfp-v small"><span className={signClass(perf?.bench?.today)}>Today {P(perf?.bench?.today)}</span> · <span className={signClass(perf?.bench?.since)}>Since start {P(perf?.bench?.since, 1)}</span></div>
        <div className="pfp-k">Portfolio since start (TWR)</div>
        <div className={`pfp-v small ${signClass(perf?.twr)}`}>{P(perf?.twr, 1)}{perf?.twr != null && perf?.bench?.since != null && <span className={signClass(perf.twr - perf.bench.since)}> · {perf.twr >= perf.bench.since ? "ahead of" : "behind"} benchmark by {fmtPct(Math.abs(perf.twr - perf.bench.since) * 100, 1)}</span>}</div>
      </div>
      <FxNote fx={fx} />
      <PerfLine line={perf?.line} />
      <div className="seg" style={{ alignSelf: "flex-end" }}>{[["daily", "Daily"], ["open", "Open"]].map(([k, l]) => <button key={k} className={mode === k ? "on" : ""} onClick={() => set({ mode: k })}>{l}</button>)}</div>
      <div className="pfp-list">
        {rows.map((r) => {
          const sec = d.secById.get(r.ref.slice(2));
          const pl = mode === "daily" ? r.dayBase : r.unrealBase, pct = mode === "daily" ? r.dayPct : r.unrealPct;
          return (
            <a key={r.ref} className="pfp-row" href={sec ? href(`stock/${sec.id}`, { view: "tf" }) : undefined}>
              <span className="pfp-l"><b>{sec?.name || parseOff(r.ref)?.symbol || r.ref}</b><span className="small muted">{sec ? `${sec.exchange || sec.country || ""} | ${sec.symbol}` : ""}</span><span className="small muted">BUY {fmtNum(r.qty, 0)} @ {fmtNum(r.avgCost, 2)}</span></span>
              <span className="pfp-r"><b className="mono">{fmtNum(r.price, 2)}</b><span className={`mono ${signClass(pl)}`}>{money0(pl, ccy)} ({P(pct)})</span></span>
            </a>);
        })}
      </div>
      <div className="small"><a href={href("portfolio")}>Open Your Portfolio Manager →</a></div>
    </div>
  );
}

function ChatWidget({ w }) {
  const [rooms, setRooms] = useState(null);
  const [unread, setUnread] = useState(0);
  const [err, setErr] = useState(null);
  useEffect(() => onUnread(setUnread), []);
  useEffect(() => {
    if (!SERVER_ON) return;
    let off = false;
    const load = () => api("GET", "/api/rooms").then((r) => { if (!off) setRooms(r); }).catch((e) => { if (!off) setErr(e.message); });
    load(); const t = setInterval(() => { if (!document.hidden) load(); }, 30_000);
    return () => { off = true; clearInterval(t); };
  }, [unread]);
  if (!SERVER_ON) return <div className="small muted">XRD Chat needs the TA server.</div>;
  if (err) return <div className="small muted">Sign in to see your chats.</div>;
  const list = (rooms || []).filter((r) => r.kind !== "board").slice(0, w.w === "full" ? 10 : 6);
  return (
    <>
      <div className="row between" style={{ marginBottom: 6 }}><span className="small">{unread > 0 ? <b className="pos">{unread} unread</b> : <span className="muted">No unread messages</span>}</span><a className="btn sm primary" href={href("community")}>Open XRD Chat</a></div>
      {!rooms ? <div className="small muted">Loading chats…</div> : !list.length ? <div className="small muted">No conversations yet.</div> : (
        <div className="chatw-list">{list.map((r) => (
          <a key={r.id} className="chatw-row" href={href(`community/${r.id}`)}>
            <span className="chatw-av">{(r.name || "?").slice(0, 1).toUpperCase()}</span>
            <span className="chatw-body"><b>{r.name}</b><span className="small muted">{r.last ? `${r.last.mine ? "You" : r.last.by}: ${r.last.body}` : r.kind === "dm" ? "Direct message" : "Group"}</span></span>
            {r.unread > 0 && <span className="unread">{r.unread}</span>}
          </a>))}</div>)}
    </>
  );
}

const xheat = (v) => (v == null ? "transparent" : `hsla(${v >= 0 ? 140 : 350}, 70%, ${v >= 0 ? 42 : 55}%, ${Math.min(0.85, Math.abs(v) * 6 + 0.1)})`);
function XassetWidget({ w, set }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  useEffect(() => { loadXasset().then(setData).catch((e) => setErr(e.message)); }, []);
  const h = w.h || "1W";
  return (
    <>
      <div className="seg" style={{ marginBottom: 6 }}>{["1D", "1W", "1M", "3M", "6M", "12M", "YTD"].map((k) => <button key={k} className={h === k ? "on" : ""} onClick={() => set({ h: k })}>{k}</button>)}</div>
      {err ? <div className="small muted">Could not load ({err}).</div> : !data ? <div className="small muted">Loading…</div> : (
        <div className="xw-grid">{data.map((s) => { const r = xReturns(s)[h]; return (
          <a key={s.key} className="xw-tile" href={href("xasset")} style={{ background: xheat(r), color: r != null && Math.abs(r) > 0.045 ? "#fff" : undefined }} title={`${s.label} · last ${s.dates.at(-1)}`}>
            <span>{s.label}</span><b className="mono">{r == null ? "—" : fmtPct(r * 100, 1)}</b></a>); })}</div>)}
    </>
  );
}

function HeatmapWidget({ w, set }) {
  const d = useData();
  const country = w.country || "India";
  const h = w.h || "1D";
  const ids = useMemo(() => (h === "1D" ? d.rows.filter((r) => r.sec.country === country && r.sec.assetClass === "Stock" && !r.sec.dormant).map((r) => r.id) : []), [d.rows, country, h]);
  const live = useLiveQuotes(country === "India" || country === "United States" ? ids : []).quotes;
  const items = useMemo(() => {
    const g = new Map();
    for (const r of d.rows) {
      if (r.sec.country !== country || r.sec.assetClass !== "Stock" || r.sec.dormant || !r.sec.sector) continue;
      const v = h === "1D" ? live[r.id]?.changePct ?? fieldValue("ret1D", r) : fieldValue(`ret${h}`, r);
      if (v == null || Math.abs(v) > 80) continue;
      const x = g.get(r.sec.sector) || { n: 0, sum: 0, up: 0 };
      x.n += 1; x.sum += v; x.up += v > 0 ? 1 : 0; g.set(r.sec.sector, x);
    }
    return [...g].map(([name, x]) => { const avg = x.sum / x.n; return { key: name, label: name, size: x.n, color: divergingColor(avg, h === "1D" ? 2.5 : h === "1W" ? 5 : 12), sub: fmtPct(avg, 2),
      title: name, onClick: () => navigate("heatmap", { country, sector: name }), tip: [["Average return", fmtPct(avg, 2)], ["Stocks up", `${x.up} of ${x.n}`]] }; });
  }, [d.rows, country, h, live]);
  return (
    <>
      <div className="row wrap" style={{ gap: 6, marginBottom: 6 }}>
        <div className="seg">{[["India", "India"], ["United States", "US"]].map(([k, l]) => <button key={k} className={country === k ? "on" : ""} onClick={() => set({ country: k })}>{l}</button>)}</div>
        <div className="seg">{["1D", "1W", "1M", "3M"].map((k) => <button key={k} className={h === k ? "on" : ""} onClick={() => set({ h: k })}>{k}</button>)}</div>
        <span className="small muted">tile size = number of stocks; colour = average return</span>
      </div>
      {items.length ? <Treemap items={items} height={w.w === "full" ? 320 : 260} /> : <div className="small muted">No data.</div>}
    </>
  );
}

function MiniChart({ refStr }) {
  const d = useData();
  const ref = useMemo(() => decodeRef(refStr, d), [refStr, d]);
  const [ser, setSer] = useState(null);
  useEffect(() => { let off = false; if (ref) loadInstrument(d.api, ref, d).then((x) => { if (!off) setSer(x); }).catch(() => {}); return () => { off = true; }; }, [ref, d]);
  const closes = (ser?.close || []).filter((v) => v != null).slice(-250);
  const chg = closes.length > 1 ? (closes.at(-1) / closes.at(-2) - 1) * 100 : null;
  const yr = closes.length > 1 ? (closes.at(-1) / closes[0] - 1) * 100 : null;
  const sec = ref?.kind === "sec" ? d.secById.get(ref.id) : null;
  return (
    <a className="mc-tile" href={sec ? href(`stock/${sec.id}`, { view: "tf" }) : href(`brp?r=${encodeURIComponent(refStr)}`)} title={sec ? `${sec.name}: open the Techno-Fundamental page` : undefined}>
      <div className="row between"><b className="small">{sec?.symbol || ser?.label || ref?.label}</b><span className={`small mono ${signClass(chg)}`}>{fmtPct(chg, 2)}</span></div>
      <div className="mono">{closes.length ? fmtNum(closes.at(-1)) : "…"} <span className={`small ${signClass(yr)}`}>1Y {fmtPct(yr, 1)}</span></div>
      <Spark values={closes} up={(yr ?? 0) >= 0} />
    </a>
  );
}
function ChartsWidget({ w, set, edit }) {
  const d = useData();
  const refs = w.refs?.length ? w.refs : presetLayout(d, "india").widgets[0].refs.slice(0, 2);
  const cols = w.cols || Math.min(4, Math.max(1, refs.length));
  return (
    <>
      {edit && <div className="row wrap" style={{ gap: 6, marginBottom: 6 }}>
        <InstrumentPicker value={null} onChange={(r) => r && set({ refs: [...new Set([...refs, encodeRef(r)])].slice(0, 8) })} placeholder="Add a chart…" width={200} />
        <div className="seg" title="Charts per row">{[1, 2, 3, 4].map((k) => <button key={k} className={cols === k ? "on" : ""} onClick={() => set({ cols: k })}>{k}</button>)}</div>
        {refs.map((r) => <button key={r} className="btn sm ghost" onClick={() => set({ refs: refs.filter((x) => x !== r) })} title="Remove">✕ {decodeRef(r, d)?.label || r}</button>)}
      </div>}
      <div className="mc-grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>{refs.map((r) => <MiniChart key={r} refStr={r} />)}</div>
      <div className="small muted" style={{ marginTop: 4 }}>Last year of closes. Click a chart to open its Techno-Fundamental page.</div>
    </>
  );
}

function FundsWidget({ w, set }) {
  const d = useData();
  const [rows, setRows] = useState(null);
  useEffect(() => { let off = false; (d.api.etfPerformance ? d.api.etfPerformance() : Promise.resolve([])).then((r) => { if (!off) setRows(r || []); }).catch(() => { if (!off) setRows([]); }); return () => { off = true; }; }, [d]);
  const k = w.metric || "ret_1y";
  const mkt = w.market || "India";
  const top = (rows || []).filter((r) => r[k] != null && r.market === mkt).sort((a, b) => b[k] - a[k]).slice(0, w.w === "full" ? 10 : 6);
  return (
    <>
      <div className="row between wrap" style={{ marginBottom: 6, gap: 6 }}><div className="seg">{["India", "US"].map((m) => <button key={m} className={mkt === m ? "on" : ""} onClick={() => set({ market: m })}>{m}</button>)}</div><span className="small muted">Top ETFs, 1-year price return</span><span className="badge" title="Mutual fund NAVs are not loaded yet">Mutual funds: coming soon</span></div>
      {!rows ? <div className="small muted">Loading…</div> : !top.length ? <div className="small muted">No fund performance stored yet. <a href={href("etfperf")}>ETF fund performance</a></div> : (
        <table className="mini-tbl"><thead><tr><th>Fund</th><th className="num">1Y Return</th></tr></thead><tbody>{top.map((r) => <tr key={r.id}><td><a href={href(`stock/${r.id}`)}><b>{r.symbol}</b></a> <span className="muted small">{String(d.secById.get(r.id)?.name || "").slice(0, 26)}</span></td><td className={`num mono ${signClass(r[k])}`}>{fmtPct(r[k], 1)}</td></tr>)}</tbody></table>)}
      <div className="small" style={{ marginTop: 4 }}><a href={href("etfperf")}>All fund performance →</a></div>
    </>
  );
}

const BODY = { levels: LevelsWidget, news: NewsWidget, watchlist: WatchlistWidget, movers: MoversWidget, signals: SignalsWidget, interviews: InterviewsWidget, finxray: FinXrayWidget, scorescans: () => <ScoreScans />, shortcuts: ShortcutsWidget, portfolio: PortfolioWidget, pfperf: PfPerfWidget, chat: ChatWidget, xasset: XassetWidget, heatmap: HeatmapWidget, charts: ChartsWidget, funds: FundsWidget, launch: LaunchWidget, guide: GuideWidget };
const META = { ...WIDGETS, launch: { label: "Shortcuts section", desc: "Central Command, Analysis Centre or User Essentials shortcuts" }, guide: { label: "What do you want to do?", desc: "Find any page, be taken there, or be shown how it works" } };
const titleOf = (w) => w.title || (w.type === "launch" ? LAUNCH[w.section]?.[0] : null) || META[w.type]?.label || w.type;

// Picking a widget and adding it are two steps: a select that added on every change turned each arrow-key press over
// it into another widget (one account had six identical "Index & stock levels" widgets).
function AddWidget({ onAdd, present }) {
  const [t, setT] = useState("");
  const opts = [
    ...Object.entries(WIDGETS).filter(([k]) => !(k === "funds" && isHidden("etfperf"))).map(([k, v]) => [k, v.label]),
    ...Object.entries(LAUNCH).filter(([k]) => !present.has(`launch-${k}`)).map(([k, [lab]]) => [`launch:${k}`, `${lab} shortcuts`]),
    ...(present.has("guide") ? [] : [["guide", "Guide to Every Page"]]),
  ];
  return (
    <span className="row" style={{ gap: 4 }}>
      <select value={t} onChange={(e) => setT(e.target.value)} aria-label="Widget to add">
        <option value="">Choose a widget…</option>{opts.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
      <button className="btn sm primary" disabled={!t} onClick={() => { onAdd(t); setT(""); }}>＋ Add</button>
    </span>
  );
}

/** Widgets that are exact copies of an earlier one (same type and settings), kept once. */
const dedupe = (ws) => { const seen = new Set(); return ws.filter((w) => { const { id: _id, title: _t, g: _g, ...rest } = w; const k = JSON.stringify(rest); if (seen.has(k)) return false; seen.add(k); return true; }); };

const HANDLES = ["s", "e", "w", "n", "se", "sw", "ne", "nw"];
const PRESETS = [["minimal", "Only Nifty 50 + Bank Nifty levels"], ["india", "India trader"], ["global", "Global markets"], ["charts", "Charts and heatmaps, no news"], ["blank", "Empty"]];

export function HomeBoard() {
  const d = useData();
  const who = firstName(useAccount().me);
  const [clock, setClock] = useState(() => new Date()); // the greeting changes at noon and at five while the page stays open
  useEffect(() => { const t = setInterval(() => setClock(new Date()), 60_000); return () => clearInterval(t); }, []);
  const [layout, setLayout] = usePersistent("home.layout", null);
  const [launch0] = usePersistent("home.launch", DEFAULT_LAUNCH);
  const [guide0] = usePersistent("home.guide", true);
  const [edit, setEdit] = useState(false);
  const { width, containerRef, mounted } = useContainerWidth({ initialWidth: 1200 });
  const busy = useRef(false); // a drag or resize is under way: its layout is saved when it ends
  // a home saved by any earlier version (or the starting layout) is brought onto the free grid once
  const lay = useMemo(() => {
    const base = layout || presetLayout(d, "india");
    return upgradeLayout(base, { launch: { ...DEFAULT_LAUNCH, ...(launch0 || {}) }, guide: guide0 !== false }) || base;
  }, [layout, d, launch0, guide0]);
  useEffect(() => { if (layout && layout.v !== 2) setLayout({ ...lay, widgets: dedupe(lay.widgets), deduped: true }); }, [layout]); // eslint-disable-line react-hooks/exhaustive-deps
  const widgets = useMemo(() => placeMissing((lay.widgets || []).filter((w) => BODY[w.type] && !(w.type === "funds" && isHidden("etfperf")))), [lay]);
  const save = (ws) => setLayout({ ...lay, v: 2, widgets: ws });
  const setW = (id, patch) => save(widgets.map((w) => (w.id === id ? { ...w, ...patch } : w)));
  const density = lay.density || "comfortable";
  const pack = lay.pack === "free" ? "free" : "up";
  const locked = !!lay.locked;
  const present = new Set(widgets.map((w) => w.id));
  const phone = width < 760;

  const gridLayout = widgets.map((w) => ({ i: w.id, ...w.g, minW: MIN_W, minH: MIN_H, resizeHandles: HANDLES }));
  const applyGeometry = (l) => {
    if (sameGeometry(widgets.map((w) => ({ i: w.id, ...w.g })), l)) return;
    const m = new Map(l.map((x) => [x.i, { x: x.x, y: x.y, w: x.w, h: x.h }]));
    save(widgets.map((w) => (m.has(w.id) ? { ...w, g: m.get(w.id) } : w)));
  };
  const remove = (w) => save(widgets.filter((x) => x.id !== w.id));
  const add = (t) => {
    const ws = widgets.map((w) => ({ ...w, g: { ...w.g, y: w.g.y } }));
    let nw;
    if (t.startsWith("launch:")) { const k = t.slice(7); nw = { id: `launch-${k}`, type: "launch", section: k }; }
    else if (t === "guide") nw = { id: "guide", type: "guide" };
    else if (t === "levels") { const { id: _i, g: _g, ...rest } = presetLayout(d, "india").widgets.find((x) => x.type === "levels") || { refs: [] }; nw = { ...rest, id: uid(), type: "levels" }; }
    else nw = { id: uid(), type: t, ...(t === "shortcuts" ? { pages: [] } : {}) };
    // a new widget goes in just under the shortcut sections, where it is seen at once; everything below moves down
    const [gw, gh] = sizeOf(nw.type);
    const body = ws.filter((w) => w.type !== "launch");
    const y0 = nw.type === "launch" ? 0 : body.length ? Math.min(...body.map((w) => w.g.y)) : ws.reduce((m, w) => Math.max(m, w.g.y + w.g.h), 0);
    save([{ ...nw, g: { x: 0, y: y0, w: gw, h: gh } }, ...ws.map((w) => (w.g.y >= y0 ? { ...w, g: { ...w.g, y: w.g.y + gh } } : w))]);
  };
  // fit a widget's height to what it holds (its body's full height)
  const fit = (w) => {
    const el = document.querySelector(`[data-hw="${CSS.escape(w.id)}"]`);
    if (!el) return;
    const head = el.querySelector(".home-w-head"), body = el.querySelector(".home-w-body");
    const px = (head?.offsetHeight || 0) + (body?.scrollHeight || 0) + 34;
    setW(w.id, { g: { ...w.g, h: rowsFor(px) } });
  };
  const allSize = (perRow, hPx) => {
    let ws = widgets;
    if (perRow) ws = reflow(ws, perRow);
    if (hPx) ws = ws.map((w) => ({ ...w, g: { ...w.g, h: rowsFor(hPx) } }));
    save(ws);
  };

  const card = (w) => {
    const Body = BODY[w.type]; const meta = META[w.type];
    const help = WIDGET_HELP[w.type] || { title: meta.label, what: `${meta.desc}.`, why: "It keeps this in front of you on your home page.", how: "Drag the header to move it; drag any edge or corner to resize it." };
    return (
      <div key={w.id} data-hw={w.id} className={`card home-w type-${w.type} ${edit ? "editing" : ""} ${w.g.w < 8 || phone ? "narrow" : ""}`}>
        <div className="home-w-head" title={locked ? "" : "Drag anywhere on the widget to move it; drag any edge or corner to resize"}>
          <span className="home-w-title"><span className="hw-grip" aria-hidden>⋮⋮</span>
            {edit ? <input className="hw-title-in" value={w.title ?? titleOf(w)} onChange={(e) => setW(w.id, { title: e.target.value })} aria-label="Widget title" /> : <span className="hw-t">{titleOf(w)}</span>}
            <button {...helpIconProps({ ...help, title: titleOf(w) })}>ⓘ</button></span>
          <span className="row hw-tools" style={{ gap: 2 }}>
            <button className="btn sm ghost" onClick={() => fit(w)} title="Fit the height to what this widget holds">↕ Fit</button>
            {edit && <button className="btn sm ghost" onClick={() => remove(w)} title="Remove this widget (add it back from Customise)">✕</button>}
          </span>
        </div>
        <div className="home-w-body"><Body w={w} set={(p) => setW(w.id, p)} edit={edit} /></div>
      </div>
    );
  };

  return (
    <section className={`home-board density-${density}`}>
      <div className="hero" data-nohelp data-notitle>
        <h1>{greeting(clock)}{who ? `, ${who}` : ""}</h1>
        <button className="hero-ask" onClick={() => openGuide()}><Search size={18} aria-hidden /><span>What do you want to work on?</span><kbd className="kbd">?</kbd></button>
      </div>
      <div className="home-bar">
        <button className={`btn sm ${edit ? "primary" : ""}`} onClick={() => setEdit(!edit)} aria-expanded={edit}>{edit ? "Done" : "Customise"}</button>
      </div>
      {edit && (
        <div className="card home-custom">
          <div className="row wrap" style={{ gap: 10 }}>
            <AddWidget onAdd={add} present={present} />
            <select value="" onChange={(e) => { const v = e.target.value; if (v && confirm("Replace your home with this layout?")) setLayout(v === "blank" ? { v: 2, widgets: [] } : { ...presetLayout(d, v), v: undefined }); }} aria-label="Start from a layout">
              <option value="">Start from a layout…</option>{PRESETS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
            <span className="row" style={{ gap: 4 }}><span className="small muted">All widgets:</span>
              <select value="" onChange={(e) => +e.target.value && allSize(+e.target.value, null)} aria-label="Widgets per row">
                <option value="">Per row…</option>{[1, 2, 3, 4, 6].map((n) => <option key={n} value={n}>{n} per row</option>)}
              </select>
              <select value="" onChange={(e) => +e.target.value && allSize(null, +e.target.value)} aria-label="Height of every widget">
                <option value="">Height…</option><option value="220">Small</option><option value="360">Medium</option><option value="520">Large</option><option value="720">Extra large</option>
              </select></span>
            <div className="seg" title="Pack: widgets slide up to fill gaps. Free: each stays exactly where you drop it.">{[["up", "Pack"], ["free", "Free"]].map(([k, l]) => <button key={k} className={pack === k ? "on" : ""} onClick={() => setLayout({ ...lay, v: 2, pack: k })}>{l}</button>)}</div>
            <div className="seg" title="Space between and inside widgets">{[["compact", "Compact"], ["comfortable", "Roomy"]].map(([k, l]) => <button key={k} className={density === k ? "on" : ""} onClick={() => setLayout({ ...lay, v: 2, density: k })}>{l}</button>)}</div>
            <button className={`btn sm ${locked ? "primary" : ""}`} onClick={() => setLayout({ ...lay, v: 2, locked: !locked })} title="Stop widgets moving or resizing by accident">{locked ? "Locked" : "🔓 Lock layout"}</button>
          </div>
          <div className="small muted" style={{ marginTop: 6 }}>Your layout is saved to your account and follows you to every device. Edit a title by typing in it; ✕ removes a widget.</div>
        </div>
      )}
      {!widgets.length && <div className="card empty">Your home is empty. Click <b>Customise</b> and add widgets, or start from a ready layout.</div>}
      <div ref={containerRef} className="home-grid-wrap">
        {mounted && (phone
          ? <div className="home-stack">{[...widgets].sort((a, b) => a.g.y - b.g.y || a.g.x - b.g.x).map(card)}</div>
          : <ReactGridLayout
              width={width}
              layout={gridLayout}
              gridConfig={{ cols: GRID_COLS, rowHeight: ROW_H, margin: [GAP, GAP], containerPadding: [0, 0] }}
              dragConfig={{ enabled: !locked, handle: ".home-w", cancel: "button, input, select, textarea, a, .nav-i, .react-resizable-handle, canvas, .tv-lightweight-charts", threshold: 5 }}
              resizeConfig={{ enabled: !locked, handles: HANDLES }}
              compactor={pack === "free" ? getCompactor(null, false, true) : verticalCompactor}
              onDragStart={() => { busy.current = true; }} onResizeStart={() => { busy.current = true; }}
              onDragStop={(l) => { busy.current = false; applyGeometry(l); }}
              onResizeStop={(l) => { busy.current = false; applyGeometry(l); }}
              onLayoutChange={(l) => { if (!busy.current) applyGeometry(l); }}
              className="home-rgl">
              {widgets.map(card)}
            </ReactGridLayout>)}
      </div>
    </section>
  );
}
