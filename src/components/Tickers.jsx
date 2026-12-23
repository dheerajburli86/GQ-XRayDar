// Scrolling tickers under the top bar (owner, 2026-12-11): as many as the person wants, each holding any mix of
// stocks, ETFs, indices and other chart instruments, plus news headlines if wanted. Saved per account (doc `tickers`).
// Prices: live quote when the market is open, else the last stored close and day change.
import { useEffect, useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { usePersistent, load, uid } from "../lib/storage.js";
import { href } from "../lib/router.js";
import { decodeRef, encodeRef } from "../lib/instruments.js";
import { loadInstrument } from "../lib/series.js";
import { useLiveQuotes } from "../lib/live.js";
import { fieldValue } from "../../engine/fields.js";
import { capOf } from "../../engine/turnover.js";
import { fmtNum, fmtPct, signClass } from "../lib/format.js";
import { InstrumentPicker } from "./pickers.jsx";
import { useNews, ago } from "./News.jsx";
import { SERVER_ON } from "../lib/server.js";
import { Ic } from "./Ic.jsx";

const SPEEDS = [["slow", "Slow", 7], ["normal", "Normal", 4.5], ["fast", "Fast", 2.5]];

function topStocks(d, country, n) {
  return (d.secs || []).filter((s) => s.country === country && s.assetClass === "Stock" && !s.dormant)
    .sort((a, b) => capOf(b) - capOf(a)).slice(0, n).map((s) => `s:${s.id}`);
}

/** Default set for someone who never edited tickers: the news strip (as before) and a stock ticker. */
export function defaultTickers(d) {
  return [
    { id: "news", name: "News", refs: [], news: true, on: load("news.ticker", true) !== false, speed: "normal" },
    { id: "stocks", name: "Stocks", refs: [...topStocks(d, "India", 15), ...topStocks(d, "United States", 10)], news: false, on: true, speed: "normal" },
  ];
}

export function useTickers() {
  const d = useData();
  const [saved, setSaved] = usePersistent("tickers", null);
  const list = useMemo(() => (Array.isArray(saved) ? saved : defaultTickers(d)), [saved, d]);
  return [list, setSaved];
}

// Older series (indices, extras) are read once per session.
const serCache = new Map();
function useSeriesQuotes(refs, d) {
  const [, bump] = useState(0);
  const key = refs.join("|");
  useEffect(() => {
    let off = false;
    for (const r of refs) {
      if (serCache.has(r)) continue;
      serCache.set(r, null);
      const ref = decodeRef(r, d);
      loadInstrument(d.api, ref, d).then((x) => {
        const c = (x?.close || []).filter((v) => v != null);
        serCache.set(r, { label: x?.label, px: c.at(-1), ch: c.length > 1 ? (c.at(-1) / c.at(-2) - 1) * 100 : null });
        if (!off) bump((n) => n + 1);
      }).catch(() => {});
    }
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return serCache;
}

function TickerStrip({ t, onEdit, onHide }) {
  const d = useData();
  const news = useNews();
  const secIds = t.refs.filter((r) => r.startsWith("s:")).map((r) => r.slice(2));
  const others = t.refs.filter((r) => !r.startsWith("s:"));
  const live = useLiveQuotes(secIds).quotes;
  const sq = useSeriesQuotes(others, d);
  const items = [];
  for (const r of t.refs) {
    if (r.startsWith("s:")) {
      const id = r.slice(2), sec = d.secById?.get(id), row = d.rowById?.get(id), q = live[id];
      if (!sec) continue;
      const px = q?.price ?? (row ? fieldValue("close", row) : null), ch = q?.changePct ?? (row ? fieldValue("ret1D", row) : null);
      items.push(<a key={r} className="tk-item tk-q" href={href(`stock/${id}`)} title={sec.name}><b>{sec.symbol}</b><span className="mono">{px != null ? fmtNum(px, px >= 100 ? 1 : 2) : "—"}</span><span className={`mono ${signClass(ch)}`}>{ch != null ? `${ch > 0 ? "▲" : ch < 0 ? "▼" : ""}${fmtPct(ch, 2)}` : ""}</span></a>);
    } else {
      const x = sq.get(r), ref = decodeRef(r, d);
      items.push(<a key={r} className="tk-item tk-q" href={href(`brp?r=${encodeURIComponent(r)}`)}><b>{(x?.label || ref?.label || r).slice(0, 32)}</b><span className="mono">{x?.px != null ? fmtNum(x.px, x.px >= 100 ? 1 : 2) : "…"}</span><span className={`mono ${signClass(x?.ch)}`}>{x?.ch != null ? `${x.ch > 0 ? "▲" : x.ch < 0 ? "▼" : ""}${fmtPct(x.ch, 2)}` : ""}</span></a>);
    }
  }
  if (t.news && SERVER_ON) for (const [i, it] of news.items.slice(0, 30).entries())
    items.push(<a key={`n${i}`} className="tk-item" href={it.link} target="_blank" rel="noopener noreferrer" title={`${it.source} · ${ago(it.published)}`}><span className="tk-src">{it.source}</span>{it.title}</a>);
  if (!items.length) return null;
  const per = (SPEEDS.find((s) => s[0] === t.speed) || SPEEDS[1])[2] * (t.news ? 2 : 1);
  const dur = Math.max(30, items.length * per);
  return (
    <div className="ticker" role="region" aria-label={`${t.name} ticker`}>
      <span className="tk-label">{(t.name || "Ticker").toUpperCase()}</span>
      <div className="tk-track"><div className="tk-run" style={{ animationDuration: `${dur}s` }}>{items}{items}</div></div>
      <button className="tk-x tk-act" onClick={onEdit} title="Edit tickers: add stocks, ETFs, indices or news, make new tickers"><Ic n="gear" /></button>
      <button className="tk-x" onClick={onHide} title="Hide this ticker (bring it back from ⚙ or Settings → Home)">✕</button>
    </div>
  );
}

/** Editor for every ticker: rename, add / remove instruments, news on / off, speed, show / hide, delete, new ticker. */
export function TickerManager({ onClose }) {
  const [list, setList] = useTickers();
  const d = useData();
  const put = (id, patch) => setList(list.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  const label = (r) => { const ref = decodeRef(r, d); return ref?.kind === "sec" ? d.secById?.get(ref.id)?.symbol || ref.id : (ref?.label || r).slice(0, 28); };
  return (
    <div className="stack tk-mgr" style={{ gap: 10 }}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <b>Tickers</b>
        <div className="row" style={{ gap: 6 }}>
          <button className="btn sm primary" onClick={() => setList([...list, { id: uid(), name: `Ticker ${list.length + 1}`, refs: [], news: false, on: true, speed: "normal" }])}>＋ New ticker</button>
          {onClose && <button className="btn sm ghost" onClick={onClose}>Done</button>}
        </div>
      </div>
      {list.map((t, i) => (
        <div key={t.id} className="card stack" style={{ gap: 6, padding: 10 }}>
          <div className="row wrap" style={{ gap: 8 }}>
            <label className="chk"><input type="checkbox" checked={t.on !== false} onChange={(e) => put(t.id, { on: e.target.checked })} />Show</label>
            <input className="input sm" value={t.name} onChange={(e) => put(t.id, { name: e.target.value.slice(0, 24) })} style={{ width: 140 }} aria-label="Ticker name" />
            <label className="chk"><input type="checkbox" checked={!!t.news} onChange={(e) => put(t.id, { news: e.target.checked })} />News headlines</label>
            <select className="input sm" value={t.speed || "normal"} onChange={(e) => put(t.id, { speed: e.target.value })} title="Scrolling speed">{SPEEDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            <button className="btn sm ghost tk-act" disabled={i === 0} onClick={() => { const n = [...list]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; setList(n); }} title="Move up">▲</button>
            <button className="btn sm ghost tk-act" disabled={i === list.length - 1} onClick={() => { const n = [...list]; [n[i + 1], n[i]] = [n[i], n[i + 1]]; setList(n); }} title="Move down">▼</button>
            <button className="btn sm ghost" onClick={() => setList(list.filter((x) => x.id !== t.id))} title="Delete this ticker">Delete</button>
          </div>
          <InstrumentPicker value={null} onChange={(r) => r && put(t.id, { refs: [...new Set([...t.refs, encodeRef(r)])] })} placeholder="Add a stock, ETF, index, commodity…" width={260} />
          <div className="row wrap" style={{ gap: 4 }}>
            {t.refs.map((r) => <span key={r} className="chip">{label(r)} <button className="tk-chip-x" onClick={() => put(t.id, { refs: t.refs.filter((x) => x !== r) })} aria-label="Remove">✕</button></span>)}
            {!t.refs.length && <span className="small muted">{t.news ? "News only." : "Empty: add instruments or tick News headlines."}</span>}
          </div>
        </div>))}
    </div>
  );
}

/** Every visible ticker, stacked under the top bar. */
export function Tickers() {
  const [list, setList] = useTickers();
  const [edit, setEdit] = useState(false);
  return (
    <>
      {list.filter((t) => t.on !== false).map((t) => <TickerStrip key={t.id} t={t} onEdit={() => setEdit(true)} onHide={() => setList(list.map((x) => (x.id === t.id ? { ...x, on: false } : x)))} />)}
      {edit && <div className="tk-pop card"><TickerManager onClose={() => setEdit(false)} /></div>}
    </>
  );
}
