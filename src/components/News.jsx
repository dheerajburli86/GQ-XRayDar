// Economic news from publishers' public RSS feeds (server /api/news). Headlines only, each linking to the publisher.
// One shared fetch for the whole app, refreshed every 5 minutes while the tab is visible.
import { useSyncExternalStore } from "react";
import { api, SERVER_ON } from "../lib/server.js";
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
