// Economic news from publishers' public RSS feeds (server /api/news). Headlines only, each linking to the publisher.
// One shared fetch for the whole app, refreshed every 5 minutes while the tab is visible.
import { useEffect, useState, useSyncExternalStore } from "react";
import { api, SERVER_ON } from "../lib/server.js";
import { hourStart } from "../../engine/news.js";
import { usePersistent } from "../lib/storage.js";

let snap = { items: [], feeds: [], fetchedAt: null, error: null, loading: true };
const subs = new Set();
let timer = null, inflight = null;
const emit = () => subs.forEach((f) => f());
async function pull() {
  if (inflight || !SERVER_ON) return;
  inflight = api("GET", "/api/news").then((r) => { snap = { ...r, error: null, loading: false }; })
    .catch((e) => { snap = { ...snap, error: e.message, loading: false }; })
    .finally(() => { inflight = null; emit(); });
}
function subscribe(f) {
  subs.add(f);
  if (subs.size === 1) { pull(); timer = setInterval(() => { if (!document.hidden) pull(); }, 5 * 60e3); }
  return () => { subs.delete(f); if (!subs.size) clearInterval(timer); };
}
export const useNews = () => useSyncExternalStore(subscribe, () => snap);

export function ago(iso, now = Date.now()) {
  if (!iso) return "";
  const m = Math.max(0, Math.round((now - Date.parse(iso)) / 60e3));
  return m < 1 ? "just now" : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`;
}

/** Thin scrolling strip under the top bar. Pauses on hover; hidden with ✕ (remembered); off when no server. */
export function NewsTicker() {
  const [on, setOn] = usePersistent("news.ticker", true);
  const n = useNews();
  if (!SERVER_ON || !on || !n.items.length) return null;
  const items = n.items.slice(0, 30);
  const dur = Math.max(60, items.length * 9);
  const row = items.map((it, i) => (
    <a key={i} className="tk-item" href={it.link} target="_blank" rel="noopener noreferrer" title={`${it.source} · ${ago(it.published)}`}>
      <span className="tk-src">{it.source}</span>{it.title}
    </a>));
  return (
    <div className="ticker" role="region" aria-label="Economic news">
      <span className="tk-label">NEWS</span>
      <div className="tk-track"><div className="tk-run" style={{ animationDuration: `${dur}s` }}>{row}{row}</div></div>
      <button className="tk-x" onClick={() => setOn(false)} title="Hide the news strip (turn it back on from the Start page)">✕</button>
    </div>
  );
}

/** Headlines list for the home page. */
export function NewsList({ topic, limit = 12 }) {
  const n = useNews();
  if (!SERVER_ON) return <div className="small muted">News needs the TA server.</div>;
  if (n.loading) return <div className="small muted">Loading headlines…</div>;
  const items = (topic ? n.items.filter((x) => x.topic === topic) : n.items).slice(0, limit);
  if (!items.length) return <div className="small muted">{n.error ? `Could not load news (${n.error}).` : "No headlines right now."}</div>;
  return (
    <ul className="news-list">
      {items.map((it, i) => (
        <li key={i}><a href={it.link} target="_blank" rel="noopener noreferrer">{it.title}</a>
          <div className="small muted">{it.source} · {ago(it.published)}</div></li>))}
    </ul>
  );
}

// ---------------------------------------------------------------- hourly editions
const hourMs = 3600e3;
const fmtHour = (iso) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const localDay = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const dayStart = (day) => new Date(`${day}T00:00:00`).getTime(); // local midnight
const editionCache = new Map(); // hour iso -> edition (past hours never change)

/**
 * The home widget's news: one edition per clock hour. "Now" follows the current hour (it changes by itself when the
 * hour turns); ◀ ▶, the day box and the hour list page back through every earlier edition kept on the server.
 */
export function NewsEditions({ topic, limit = 12 }) {
  const [at, setAt] = useState(null); // null = the current hour, else an ISO hour start
  const [ed, setEd] = useState(null);
  const [err, setErr] = useState(null);
  const [day, setDay] = useState(() => localDay(Date.now()));
  const [hours, setHours] = useState(null);
  const [first, setFirst] = useState(null);
  const [tick, setTick] = useState(0);
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => { setClock(Date.now()); }, [tick, at]);
  // follow the clock: re-ask a minute after each hour turns while showing "now"
  useEffect(() => {
    if (at) return;
    const ms = Date.parse(hourStart(Date.now())) + hourMs - Date.now() + 60e3;
    const t = setTimeout(() => setTick((x) => x + 1), ms);
    return () => clearTimeout(t);
  }, [at, tick]);
  useEffect(() => {
    if (!SERVER_ON) return;
    let off = false;
    const hit = at && editionCache.get(at);
    if (hit) { setEd(hit); return; }
    setErr(null);
    api("GET", `/api/news/edition${at ? `?at=${encodeURIComponent(at)}` : ""}`).then((e) => { if (off) return; if (at) editionCache.set(at, e); setEd(e); }).catch((e) => { if (!off) setErr(e.message); });
    return () => { off = true; };
  }, [at, tick]);
  useEffect(() => {
    if (!SERVER_ON) return;
    let off = false;
    const from = dayStart(day);
    api("GET", `/api/news/editions?from=${new Date(from).toISOString()}&to=${new Date(from + 86400e3).toISOString()}`)
      .then((r) => { if (!off) { setHours(r.hours); setFirst(r.first); } }).catch(() => { if (!off) setHours([]); });
    return () => { off = true; };
  }, [day, ed?.hour]);
  if (!SERVER_ON) return <div className="small muted">News needs the TA server.</div>;
  const cur = ed?.hour;
  const nowHour = hourStart(clock);
  const go = (iso) => { if (!iso || iso >= nowHour) { setAt(null); setDay(localDay(clock)); } else { setAt(iso); setDay(localDay(iso)); } };
  const step = (k) => cur && go(new Date(Date.parse(cur) + k * hourMs).toISOString());
  const items = (ed?.items || []).filter((x) => !topic || x.topic === topic).slice(0, limit);
  const minDay = first ? localDay(first) : undefined, maxDay = localDay(clock);
  return (
    <div className="news-ed">
      <div className="row wrap news-ed-bar">
        <button className="btn sm ghost" onClick={() => step(-1)} disabled={!cur || (first && cur <= first)} title="Previous hour's headlines">◀</button>
        <span className="news-ed-when">{cur ? <>{at ? "" : <span className="live-dot" title="This hour" />}<b>{fmtHour(cur)}–{fmtHour(new Date(Date.parse(cur) + hourMs).toISOString())}</b> <span className="muted">{new Date(cur).toLocaleDateString([], { day: "numeric", month: "short" })}</span>{ed?.fresh ? <span className="badge g" title="Headlines first seen this hour">{ed.fresh} new</span> : null}</> : "…"}</span>
        <button className="btn sm ghost" onClick={() => step(1)} disabled={!at} title="Next hour's headlines">▶</button>
        {at && <button className="btn sm" onClick={() => go(null)}>Now</button>}
        <span className="grow" />
        <input type="date" className="sm" value={day} min={minDay} max={maxDay} onChange={(e) => e.target.value && setDay(e.target.value)} title="Pick a day" />
        <select className="sm" value={at && localDay(at) === day ? at : ""} onChange={(e) => go(e.target.value || null)} title="Pick an hour of that day">
          <option value="">{day === maxDay ? "This hour" : "Pick an hour…"}</option>
          {(hours || []).map((h) => <option key={h.hour} value={h.hour}>{fmtHour(h.hour)} · {h.count} headlines{h.fresh ? `, ${h.fresh} new` : ""}</option>)}
        </select>
      </div>
      {err ? <div className="small muted">Could not load news ({err}).</div> : !ed ? <div className="small muted">Loading headlines…</div> : !items.length ? <div className="small muted">No headlines {topic ? `on ${topic} ` : ""}in this edition.</div> : (
        <ul className="news-list">
          {items.map((it, i) => (
            <li key={i} className={it.new ? "is-new" : ""}><a href={it.link} target="_blank" rel="noopener noreferrer">{it.title}</a>
              <div className="small muted">{it.new && <span className="new-tag">NEW</span>}{it.source}{it.published ? ` · ${new Date(it.published).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : ""}</div></li>))}
        </ul>)}
      {ed?.sources?.includes("reconstructed from publish times") && <div className="small muted">This hour is from before the archive started: rebuilt from the headlines' publish times.</div>}
      {hours && !hours.length && day !== maxDay && <div className="small muted">No editions kept for that day (the archive starts {first ? new Date(first).toLocaleDateString() : "today"}).</div>}
    </div>
  );
}
