// "My home": each person builds their own start screen from widgets (index / stock levels, news, a watchlist, top
// movers, page shortcuts). Saved as the synced doc `home.layout`, so it follows the person to every device.
// Someone who only wants Nifty 50 and Bank Nifty levels keeps exactly that; nothing here opens a page by itself.
import { useEffect, useMemo, useState } from "react";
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

const PAGES = NAV.flatMap(([, items]) => items).filter(([p]) => !isHidden(p) && p !== "home" && !MENU_MINIMISED.has(p) && !ADMIN_ONLY.has(p));
const pageLabel = (p) => PAGES.find(([k]) => k === p)?.[2] || p;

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
};

export function presetLayout(d, name) {
  const r = (...pairs) => pairs.map(([s, c]) => refOf(d, s, c)).filter(Boolean);
  let nifty = r(["NIFTY 50", "India"], ["NIFTY BANK", "India"]);
  if (!nifty.length) nifty = d.secs.filter((s) => s.assetClass === "Index").slice(0, 2).map((s) => `s:${s.id}`); // data without those two indices
  // top up with indices of the same market only (never another country's)
  const fill = (refs, country = null) => (refs.length >= 3 ? refs : [...new Set([...refs, ...d.secs.filter((s) => s.assetClass === "Index" && (!country || s.country === country)).slice(0, 6).map((s) => `s:${s.id}`)])]);
  if (name === "minimal") return { widgets: [{ id: uid(), type: "levels", refs: nifty, show: "level", market: "India", w: "full" }] };
  if (name === "blank") return { widgets: [] };
  if (name === "global") return { widgets: [
    { id: uid(), type: "levels", refs: fill(r(["^GSPC", "United States"], ["I:NDX", "United States"], ["^FTSE", "United Kingdom"], ["^GDAXI", "Germany"], ["^N225", "Japan"], ["^HSI", "Hong Kong"], ["NIFTY 50", "India"])), show: "spark", market: "Global", w: "full" },
    { id: uid(), type: "news", topic: "World business", w: "half" },
    { id: uid(), type: "movers", country: "United States", w: "half" },
  ] };
  return { widgets: [ // "india" = the default
    { id: uid(), type: "levels", refs: fill([...nifty, ...r(["SENSEX", "India"], ["NIFTY MIDCAP 100", "India"], ["INDIA VIX", "India"])], "India"), show: "spark", market: "India", w: "full" },
    { id: uid(), type: "news", topic: null, w: "half" },
    { id: uid(), type: "movers", country: "India", w: "half" },
    { id: uid(), type: "shortcuts", pages: ["chart", "screens/RSIMMA", "brp", "glocom", "watchlists", "community"], w: "full" },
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
      <div className="lvl-val mono">{level != null ? fmtNum(level) : "—"}</div>
      {show !== "level" && <div className={`lvl-chg mono ${signClass(chg)}`}>{chg != null ? `${chg > 0 ? "▲" : chg < 0 ? "▼" : ""} ${fmtPct(chg, 2)}` : "—"}</div>}
      {show === "spark" && <Spark values={closes.slice(-90)} up={(chg ?? 0) >= 0} />}
    </a>
  );
}

function LevelsWidget({ w, set, edit }) {
  const d = useData();
  const extras = useExtras(d.api);
  const market = w.market || inferMarket(d, w.refs);
  const shown = (w.refs || []).filter((r) => inMarket(d, r, market, extras));
  return (
    <>
      {edit && (
        <div className="row wrap" style={{ gap: 8, marginBottom: 8 }}>
          <div className="seg" title="Market for this widget">{MARKETS.map(([k]) => <button key={k} className={market === k ? "on" : ""} onClick={() => set({ market: k })}>{k}</button>)}</div>
          <InstrumentPicker market={marketCountry(market)} value={null} onChange={(r) => r && set({ refs: [...new Set([...(w.refs || []), encodeRef(r)])] })} placeholder={`Add an ${market === "Global" ? "" : market + " "}index, stock, ETF…`} width={240} />
          <div className="seg">{[["level", "Level only"], ["change", "+ day change"], ["spark", "+ mini chart"]].map(([k, l]) => <button key={k} className={w.show === k ? "on" : ""} onClick={() => set({ show: k })}>{l}</button>)}</div>
        </div>)}
      {!shown.length ? <div className="small muted">Click Customise, then add the {market === "Global" ? "" : market + " "}instruments you want to see here.</div> : (
        <div className={`lvl-grid ${w.show === "level" ? "big" : ""}`}>
          {shown.map((r) => <LevelTile key={r} refStr={r} show={w.show || "change"} edit={edit} onRemove={() => set({ refs: w.refs.filter((x) => x !== r) })} />)}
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
        <table className="mini-tbl"><tbody>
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
        <div><div className="small pos" style={{ fontWeight: 600 }}>Gainers</div><table className="mini-tbl"><tbody>{up.map(line)}</tbody></table></div>
        <div><div className="small neg" style={{ fontWeight: 600 }}>Losers</div><table className="mini-tbl"><tbody>{dn.map(line)}</tbody></table></div>
      </div>
    </>
  );
}

function ShortcutsWidget({ w, set, edit }) {
  const pages = w.pages || [];
  const icon = (p) => PAGES.find(([k]) => k === p)?.[1];
  return (
    <>
      <div className="shortcut-grid">
        {pages.map((p) => (
          <a key={p} className="shortcut" href={edit ? undefined : href(p)}>
            <span className="sc-ic">{icon(p)}</span><span>{pageLabel(p)}</span>
            {edit && <button className="lvl-x" onClick={(e) => { e.preventDefault(); set({ pages: pages.filter((x) => x !== p) }); }}>✕</button>}
          </a>))}
      </div>
      {edit && <select value="" onChange={(e) => e.target.value && set({ pages: [...pages, e.target.value] })} style={{ marginTop: 8 }}>
        <option value="">+ Add a page…</option>{PAGES.filter(([p]) => !pages.includes(p)).map(([p, , l]) => <option key={p} value={p}>{l}</option>)}
      </select>}
    </>
  );
}

const BODY = { levels: LevelsWidget, news: NewsWidget, watchlist: WatchlistWidget, movers: MoversWidget, shortcuts: ShortcutsWidget };

export function HomeBoard() {
  const d = useData();
  const [layout, setLayout] = usePersistent("home.layout", null);
  const [edit, setEdit] = useState(false);
  const lay = useMemo(() => layout || presetLayout(d, "india"), [layout, d]);
  const widgets = lay.widgets || [];
  const save = (ws) => setLayout({ ...lay, widgets: ws });
  const setW = (id, patch) => save(widgets.map((w) => (w.id === id ? { ...w, ...patch } : w)));
  const move = (i, k) => { const ws = [...widgets]; const j = i + k; if (j < 0 || j >= ws.length) return; [ws[i], ws[j]] = [ws[j], ws[i]]; save(ws); };
  return (
    <section className="home-board">
      <div className="row between wrap home-head">
        <div><h2 className="home-title">My Home</h2><div className="small muted">Yours alone: choose what to see here. It follows you to every device when you are signed in.</div></div>
        <div className="row" style={{ gap: 6 }}>
          {edit && <select value="" onChange={(e) => { if (e.target.value && confirm("Replace your home with this layout?")) setLayout(presetLayout(d, e.target.value)); }}>
            <option value="">Start from a layout…</option><option value="minimal">Only Nifty 50 + Bank Nifty levels</option><option value="india">India trader</option><option value="global">Global markets</option><option value="blank">Empty</option>
          </select>}
          {edit && <select value="" onChange={(e) => { const t = e.target.value; if (!t) return; save([...widgets, { id: uid(), type: t, w: t === "levels" || t === "shortcuts" ? "full" : "half", ...(t === "levels" ? (() => { const { id: _i, ...rest } = presetLayout(d, "india").widgets.find((x) => x.type === "levels") || { refs: [] }; return { ...rest, w: "full" }; })() : t === "shortcuts" ? { pages: [] } : {}) }]); }}>
            <option value="">+ Add a widget…</option>{Object.entries(WIDGETS).map(([k, v]) => <option key={k} value={k}>{v.icon} {v.label}</option>)}
          </select>}
          <button className={`btn ${edit ? "primary" : ""}`} onClick={() => setEdit(!edit)}>{edit ? "✓ Done" : "✎ Customise"}</button>
        </div>
      </div>
      {!widgets.length && <div className="card empty">Your home is empty. Click <b>Customise</b> and add widgets, or start from a ready layout.</div>}
      <div className="home-grid">
        {widgets.map((w, i) => {
          const Body = BODY[w.type]; const meta = WIDGETS[w.type];
          if (!Body) return null;
          return (
            <div key={w.id} className={`card home-w ${w.w === "full" ? "full" : ""} ${edit ? "editing" : ""}`}>
              <div className="home-w-head">
                <span className="home-w-title"><span className="hw-ic">{meta.icon}</span>{w.title || meta.label}</span>
                {edit && <span className="row" style={{ gap: 2 }}>
                  <button className="btn sm ghost" onClick={() => move(i, -1)} disabled={i === 0} title="Move up">↑</button>
                  <button className="btn sm ghost" onClick={() => move(i, 1)} disabled={i === widgets.length - 1} title="Move down">↓</button>
                  <button className="btn sm ghost" onClick={() => setW(w.id, { w: w.w === "full" ? "half" : "full" })} title="Wide / narrow">{w.w === "full" ? "◧ Narrow" : "▭ Wide"}</button>
                  <button className="btn sm ghost" onClick={() => save(widgets.filter((x) => x.id !== w.id))} title="Remove this widget">✕</button>
                </span>}
              </div>
              <Body w={w} set={(p) => setW(w.id, p)} edit={edit} />
            </div>);
        })}
      </div>
    </section>
  );
}
