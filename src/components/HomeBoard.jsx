// Home widgets: each person builds their own start screen from widgets (index / stock levels, news, a watchlist, top
// movers, page shortcuts). Saved as the synced doc `home.layout`, so it follows the person to every device.
// Someone who only wants Nifty 50 and Bank Nifty levels keeps exactly that; nothing here opens a page by itself.
import { useEffect, useMemo, useRef, useState } from "react";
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
import { navigate } from "../lib/router.js";
import { NEWS_TOPICS } from "../../engine/news.js";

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
  levels: { label: "Index & stock levels", icon: "▤", desc: "Big numbers for the instruments you pick" },
  news: { label: "Economic news", icon: "📰", desc: "Headlines, a new edition every hour; page back through earlier hours and days" },
  watchlist: { label: "Watchlist", icon: "☰", desc: "One of your lists with prices and day change" },
  movers: { label: "Top movers", icon: "⇅", desc: "Biggest gainers and losers of one market" },
  shortcuts: { label: "Shortcuts", icon: "★", desc: "Your favourite pages, one click away" },
  portfolio: { label: "Portfolio", icon: "₹", desc: "Value, today's change and the biggest holdings of one portfolio" },
  chat: { label: "GQ Chat", icon: "💬", desc: "Unread messages and your latest conversations" },
  xasset: { label: "Cross Asset Comparison", icon: "⊕", desc: "Equities, bonds, commodities, currencies and crypto as coloured tiles" },
  heatmap: { label: "Market Heatmap", icon: "▦", desc: "The sectors of one market as coloured tiles, for today or a longer period" },
  charts: { label: "Price Charts", icon: "📈", desc: "One to four small price charts side by side" },
  funds: { label: "Funds", icon: "◴", desc: "Best-performing ETFs; mutual funds coming soon" },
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
  const [ticker, setTicker] = usePersistent("news.ticker", true);
  return (
    <>
      <div className="row wrap" style={{ gap: 6, marginBottom: 6 }}>
        <div className="seg seg-wrap">{[[null, "All"], ...NEWS_TOPICS.map((t) => [t, t])].map(([k, l]) => <button key={l} className={(w.topic || null) === k ? "on" : ""} onClick={() => set({ topic: k })}>{l}</button>)}</div>
        {edit && <label className="chk small"><input type="checkbox" checked={ticker} onChange={(e) => setTicker(e.target.checked)} />Scrolling strip at the top</label>}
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
            <span className="sc-ic">{icon(p)}</span><span>{pageLabel(p)}</span>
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
function PerfTable({ pf, t, ccy }) {
  const d = useData();
  const bench = useMemo(() => (pf.benchmark ? decodeRef(pf.benchmark, d) : (() => { const x = findSec(d, "NIFTY 500", "India") || findSec(d, "^GSPC", "United States"); return x ? { kind: "sec", id: x.id, label: x.name } : null; })()), [pf.benchmark, d]);
  const refs = useMemo(() => [...new Set((pf.txs || []).filter((x) => x.ref).map((x) => x.ref))].sort(), [pf.txs]);
  const [px, setPx] = useState(null);
  useEffect(() => {
    let off = false;
    (async () => {
      const series = new Map();
      await Promise.all(refs.map(async (r) => { const x = await loadInstrument(d.api, decodeRef(r, d), d).catch(() => null); if (x?.time?.length) series.set(r, { time: x.time, close: x.close, currency: x.currency || ccy }); }));
      const b = bench ? await loadInstrument(d.api, bench, d).catch(() => null) : null;
      if (!off) setPx({ series, bench: b });
    })();
    return () => { off = true; };
  }, [refs.join(","), bench?.id, d]); // eslint-disable-line react-hooks/exhaustive-deps
  const perf = useMemo(() => {
    if (!px || !px.series.size) return null;
    const hist = valueHistory(pf.txs || [], px.series, {});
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
    return { twr, xirr: x, bench: b, start };
  }, [px, pf.txs]);
  const P = (v, dp = 2) => (v == null || !Number.isFinite(v) ? "—" : fmtPct(v * 100, dp));
  return (
    <table className="mini-tbl perf-tbl">
      <thead><tr><th></th><th className="num">Today</th><th className="num" title="Time-weighted return since your first trade">Since Inception (TWR)</th><th className="num" title="Money-weighted, per year; shown after a year of history">XIRR</th></tr></thead>
      <tbody>
        <tr><td><b>Portfolio</b></td>
          <td className={`num mono ${signClass(t.day)}`}>{ccy === "INR" ? "₹" : ""}{fmtNum(t.day, 0)} <small>({t.dayPct != null ? fmtPct(t.dayPct * 100, 2) : "—"})</small></td>
          <td className={`num mono ${signClass(t.totalPnl)}`}>{ccy === "INR" ? "₹" : ""}{fmtNum(t.totalPnl, 0)} <small>({P(perf?.twr, 1)})</small></td>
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
  const ledger = useMemo(() => (pf ? runLedger(pf.txs || []) : null), [pf]);
  const ids = ledger ? [...ledger.positions.values()].filter((p) => p.qty > 0 && p.ref.startsWith("s:")).map((p) => p.ref.slice(2)) : [];
  const live = useLiveQuotes(ids).quotes;
  // one currency per portfolio here (no FX on the home page): the full page converts properly
  const hold = useMemo(() => (ledger ? holdings(ledger, { quote: (r) => {
    const id = r.slice(2), q = live[id], row = d.rowById.get(id);
    const px = q?.price ?? (row ? fieldValue("close", row) : null);
    const ch = q?.changePct ?? (row ? fieldValue("ret1D", row) : null);
    return px == null ? null : { price: px, prevClose: ch != null ? px / (1 + ch / 100) : null };
  } }) : null), [ledger, live, d]);
  if (!list.length) return <div className="small muted">No portfolios yet. <a href={href("portfolio")}>Create one</a> from your trades or a broker file.</div>;
  const t = hold?.totals || {};
  const top = (hold?.rows || []).filter((r) => r.open).sort((a, b) => (b.mvBase || 0) - (a.mvBase || 0)).slice(0, w.w === "full" ? 10 : 6);
  const ccy = pf.base || "INR";
  return (
    <>
      {(edit || list.length > 1) && <div style={{ marginBottom: 6 }}><select value={pf.id} onChange={(e) => set({ pf: e.target.value })}>{list.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>}
      <PerfTable pf={pf} t={t} ccy={ccy} />
      <table className="mini-tbl"><thead><tr><th>Top Holdings</th><th className="num">Value ({ccy})</th><th className="num">Weight</th><th className="num">Day %</th></tr></thead><tbody>{top.map((r) => { const sec = d.secById.get(r.ref.slice(2)); const q = live[r.ref.slice(2)]; const ch = q?.changePct ?? (sec ? fieldValue("ret1D", d.rowById.get(sec.id)) : null);
        return <tr key={r.ref}><td>{sec ? <a href={href(`stock/${sec.id}`)}><b>{sec.symbol}</b></a> : r.ref}</td><td className="num mono">{fmtNum(r.mvBase, 0)}</td><td className="num mono">{t.value ? fmtPct((r.mvBase / t.value) * 100, 1) : "—"}</td><td className={`num mono ${signClass(ch)}`}>{fmtPct(ch, 2)}</td></tr>; })}</tbody></table>
      <div className="small" style={{ marginTop: 4 }}><a href={href("portfolio")}>Open Your Portfolio Manager →</a> <span className="muted">(risk, XIRR, rolling returns)</span></div>
    </>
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
  if (!SERVER_ON) return <div className="small muted">GQ Chat needs the TA server.</div>;
  if (err) return <div className="small muted">Sign in to see your chats.</div>;
  const list = (rooms || []).filter((r) => r.kind !== "board").slice(0, w.w === "full" ? 10 : 6);
  return (
    <>
      <div className="row between" style={{ marginBottom: 6 }}><span className="small">{unread > 0 ? <b className="pos">{unread} unread</b> : <span className="muted">No unread messages</span>}</span><a className="btn sm primary" href={href("community")}>Open GQ Chat</a></div>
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
      title: name, onClick: () => navigate("heatmap", { level: "stocks", country, sector: name, h: h === "1D" ? "1D" : undefined }), tip: [["Average return", fmtPct(avg, 2)], ["Stocks up", `${x.up} of ${x.n}`]] }; });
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
    <a className="mc-tile" href={sec ? href(`chart/${sec.id}`) : href(`brp?r=${encodeURIComponent(refStr)}`)}>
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
      <div className="small muted" style={{ marginTop: 4 }}>Last year of closes. Click a chart for the full chart.</div>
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

const BODY = { levels: LevelsWidget, news: NewsWidget, watchlist: WatchlistWidget, movers: MoversWidget, shortcuts: ShortcutsWidget, portfolio: PortfolioWidget, chat: ChatWidget, xasset: XassetWidget, heatmap: HeatmapWidget, charts: ChartsWidget, funds: FundsWidget };

// width of a widget in grid columns (4 across): saved as `span`; older layouts saved w: "full" | "half"
const spanOf = (w) => Math.max(1, Math.min(4, Math.round(w.span || (w.w === "full" ? 4 : 2))));

// Picking a widget and adding it are two steps: a select that added on every change turned each arrow-key press over
// it into another widget (one account had six identical "Index & stock levels" widgets).
function AddWidget({ onAdd }) {
  const [t, setT] = useState("");
  return (
    <span className="row" style={{ gap: 4 }}>
      <select value={t} onChange={(e) => setT(e.target.value)} aria-label="Widget to add">
        <option value="">Choose a widget…</option>{Object.entries(WIDGETS).filter(([k]) => !(k === "funds" && isHidden("etfperf"))).map(([k, v]) => <option key={k} value={k}>{v.icon} {v.label}</option>)}
      </select>
      <button className="btn sm primary" disabled={!t} onClick={() => { onAdd(t); setT(""); }}>＋ Add</button>
    </span>
  );
}

/** Widgets that are exact copies of an earlier one (same type and settings), kept once. */
const dedupe = (ws) => { const seen = new Set(); return ws.filter((w) => { const { id: _id, title: _t, ...rest } = w; const k = JSON.stringify(rest); if (seen.has(k)) return false; seen.add(k); return true; }); };

export function HomeBoard() {
  const d = useData();
  const [layout, setLayout] = usePersistent("home.layout", null);
  const [edit, setEdit] = useState(false);
  const [dragId, setDragId] = useState(null);
  const [overId, setOverId] = useState(null);
  const [live, setLive] = useState(null); // {id, span, h} while a resize handle is being dragged
  const gridRef = useRef(null);
  const lay = useMemo(() => layout || presetLayout(d, "india"), [layout, d]);
  const widgets = lay.widgets || [];
  // one-time clean-up of the copies the old add-widget picker made (each saved layout is cleaned once, then left alone)
  useEffect(() => { if (layout && !layout.deduped) { const ws = dedupe(layout.widgets || []); setLayout({ ...layout, widgets: ws, deduped: true }); } }, [layout]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = (ws) => setLayout({ ...lay, widgets: ws });
  const setW = (id, patch) => save(widgets.map((w) => (w.id === id ? { ...w, ...patch } : w)));
  const density = lay.density || "comfortable";
  const cols = [2, 3, 4].includes(lay.cols) ? lay.cols : 4; // columns across (Shankar Sir: 2, 3 or 4)
  const spanIn = (w) => (cols === 4 ? spanOf(w) : w.span ? Math.min(w.span, cols) : w.w === "full" ? cols : 1);
  const move = (i, k) => { const ws = [...widgets]; const j = i + k; if (j < 0 || j >= ws.length) return; [ws[i], ws[j]] = [ws[j], ws[i]]; save(ws); };
  // drag a widget by its header onto another one: it takes that widget's place
  const dropOn = (targetId) => {
    if (!dragId || dragId === targetId) { setDragId(null); setOverId(null); return; }
    const ws = widgets.filter((x) => x.id !== dragId), moving = widgets.find((x) => x.id === dragId);
    const j = targetId == null ? ws.length : ws.findIndex((x) => x.id === targetId);
    ws.splice(j < 0 ? ws.length : j, 0, moving);
    save(ws); setDragId(null); setOverId(null);
  };
  // the corner handle: drag sideways for width (1 to 4 columns), down for height
  const startResize = (e, w, el) => {
    e.preventDefault(); e.stopPropagation();
    const grid = gridRef.current; if (!grid) return;
    const cols = getComputedStyle(grid).gridTemplateColumns.split(" ").length || 4;
    const colW = grid.clientWidth / cols, x0 = e.clientX, y0 = e.clientY, s0 = Math.min(spanOf(w), cols), h0 = el.getBoundingClientRect().height;
    let cur = { id: w.id, span: s0, h: w.h || null };
    const moveH = (ev) => { cur = { id: w.id, span: Math.max(1, Math.min(cols, Math.round(s0 + (ev.clientX - x0) / colW))), h: Math.max(160, Math.min(1200, Math.round(h0 + ev.clientY - y0))) }; setLive(cur); };
    const up = () => { window.removeEventListener("pointermove", moveH); window.removeEventListener("pointerup", up); setLive(null); setW(w.id, { span: cur.span, h: cur.h, w: cur.span >= 4 ? "full" : "half" }); };
    window.addEventListener("pointermove", moveH); window.addEventListener("pointerup", up);
  };
  return (
    <section className={`home-board density-${density}`}>
      <div className="row between wrap home-head">
        <div className="small muted">Your own widgets. Drag a widget by its header to move it, drag its bottom-right corner to resize it, or resize them all at once with “All Widgets”. Your layout follows you to every device when you are signed in.</div>
        <div className="row" style={{ gap: 6 }}>
          {edit && <select value="" onChange={(e) => { if (e.target.value && confirm("Replace your home with this layout?")) setLayout(presetLayout(d, e.target.value)); }}>
            <option value="">Start from a Layout…</option><option value="minimal">Only Nifty 50 + Bank Nifty levels</option><option value="india">India trader</option><option value="global">Global markets</option><option value="charts">Charts and heatmaps, no news</option><option value="blank">Empty</option>
          </select>}
          {edit && <AddWidget onAdd={(t) => save([...widgets, { id: uid(), type: t, w: t === "levels" || t === "shortcuts" ? "full" : "half", ...(t === "levels" ? (() => { const { id: _i, ...rest } = presetLayout(d, "india").widgets.find((x) => x.type === "levels") || { refs: [] }; return { ...rest, w: "full" }; })() : t === "shortcuts" ? { pages: [] } : {}) }])} />}
          <div className="row hw-all" style={{ gap: 4 }} title="Resize every widget at once; each one can still be changed on its own afterwards">
            <span className="small muted">All widgets:</span>
            <select value="" onChange={(e) => { const v = +e.target.value; if (v) save(widgets.map((w) => ({ ...w, span: v, w: v >= 4 ? "full" : "half" }))); }} aria-label="Width of every widget">
              <option value="">Width…</option><option value="1">¼ width (4 a row)</option><option value="2">½ width (2 a row)</option><option value="3">¾ width</option><option value="4">Full width</option>
            </select>
            <select value="" onChange={(e) => { const v = e.target.value; if (!v) return; save(widgets.map((w) => ({ ...w, h: v === "auto" ? null : +v }))); }} aria-label="Height of every widget">
              <option value="">Height…</option><option value="auto">Automatic</option><option value="220">Small</option><option value="360">Medium</option><option value="520">Large</option><option value="720">Extra large</option>
            </select>
          </div>
          <div className="seg" title="How many widgets sit side by side">{[[2, "2 Columns"], [3, "3 Columns"], [4, "4 Columns"]].map(([k, l]) => <button key={k} className={cols === k ? "on" : ""} onClick={() => setLayout({ ...lay, cols: k })}>{l}</button>)}</div>
          <div className="seg" title="How tightly widgets are packed">{[["compact", "Compact"], ["comfortable", "Roomy"]].map(([k, l]) => <button key={k} className={density === k ? "on" : ""} onClick={() => setLayout({ ...lay, density: k })}>{l}</button>)}</div>
          <button className={`btn ${edit ? "primary" : ""}`} onClick={() => setEdit(!edit)}>{edit ? "✓ Done" : "✎ Customise"}</button>
        </div>
      </div>
      {!widgets.length && <div className="card empty">Your home is empty. Click <b>Customise</b> and add widgets, or start from a ready layout.</div>}
      <div className="home-grid" ref={gridRef} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }} onDragOver={(e) => e.preventDefault()} onDrop={() => dropOn(null)}>
        {widgets.map((w, i) => {
          if (w.type === "funds" && isHidden("etfperf")) return null; // ETF fund performance is in-house only
          const Body = BODY[w.type]; const meta = WIDGETS[w.type];
          if (!Body) return null;
          const span = live?.id === w.id ? live.span : spanIn(w), h = live?.id === w.id ? live.h : w.h;
          return (
            <div key={w.id} className={`card home-w ${edit ? "editing" : ""} ${dragId === w.id ? "dragging" : ""} ${overId === w.id ? "drop-over" : ""}`}
              style={{ gridColumn: `span ${span}`, ...(h ? { height: h } : {}) }}
              onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); if (dragId && overId !== w.id) setOverId(w.id); }}
              onDrop={(e) => { e.preventDefault(); e.stopPropagation(); dropOn(w.id); }}>
              <div className="home-w-head" draggable onDragStart={(e) => { setDragId(w.id); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", w.id); }} onDragEnd={() => { setDragId(null); setOverId(null); }} title="Drag to move this widget">
                <span className="home-w-title"><span className="hw-grip" aria-hidden>⋮⋮</span><span className="hw-ic">{meta.icon}</span>
                  {edit ? <input className="hw-title-in" value={w.title ?? meta.label} onChange={(e) => setW(w.id, { title: e.target.value })} onMouseDown={(e) => e.stopPropagation()} aria-label="Widget title" /> : (w.title || meta.label)}
                  <button {...helpIconProps({ ...(WIDGET_HELP[w.type] || { title: meta.label, what: `${meta.desc}.`, why: "It keeps this in front of you on your home page.", how: "Drag the header to move it; Customise changes it." }), title: w.title || meta.label })}>ⓘ</button></span>
                <span className="row" style={{ gap: 2 }}>
                  {edit && <>
                    <button className="btn sm ghost" onClick={() => move(i, -1)} disabled={i === 0} title="Move earlier">↑</button>
                    <button className="btn sm ghost" onClick={() => move(i, 1)} disabled={i === widgets.length - 1} title="Move later">↓</button>
                    <select className="hw-size" value={span} onChange={(e) => setW(w.id, { span: +e.target.value, w: +e.target.value >= 4 ? "full" : "half" })} title="Width">{[[1, "¼ width"], [2, "½ width"], [3, "¾ width"], [4, "Full width"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                    {w.h && <button className="btn sm ghost" onClick={() => setW(w.id, { h: null })} title="Back to automatic height">↕ Auto</button>}
                    <button className="btn sm ghost" onClick={() => save(widgets.filter((x) => x.id !== w.id))} title="Remove this widget">✕</button>
                  </>}
                </span>
              </div>
              <div className="home-w-body"><Body w={w} set={(p) => setW(w.id, p)} edit={edit} /></div>
              <span className="hw-resize" onPointerDown={(e) => startResize(e, w, e.currentTarget.parentElement)} title="Drag to resize (width and height)" aria-label="Resize" />
            </div>);
        })}
      </div>
    </section>
  );
}
