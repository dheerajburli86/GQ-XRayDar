// Company headlines from the economic news feeds, matched on the company name or symbol.
import { useNews } from "./News.jsx";

/** Headlines about this company from the economic news feeds (matched on its name), plus a Google News link. */
export function CompanyNews({ sec }) {
  const n = useNews();
  const core = String(sec.name || "").replace(/\b(limited|ltd|inc|corp(oration)?|plc|co|company|holdings?|the|group|sa|ag|nv|se)\b\.?/gi, "").replace(/[^\w&\s]/g, " ").trim().split(/\s+/).slice(0, 2).join(" ");
  const re = core.length >= 3 ? new RegExp(`\\b${core.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i") : null;
  const sym = sec.symbol && sec.symbol.length >= 3 ? new RegExp(`\\b${sec.symbol.replace(/[^\w]/g, "")}\\b`) : null;
  const items = (n.items || []).filter((it) => (re && re.test(it.title)) || (sym && sym.test(it.title)));
  const q = encodeURIComponent(`${core || sec.name} ${sec.country === "India" ? "share" : "stock"}`);
  return (
    <div className="card"><h3>Real-Time News</h3>
      {n.loading ? <div className="small muted">Loading headlines…</div> : !items.length ? <div className="small muted">No headline in the current news feeds mentions {core || sec.name}.</div> : (
        <ul className="news-list">{items.slice(0, 20).map((it, i) => <li key={i}><a href={it.link} target="_blank" rel="noopener noreferrer">{it.title}</a><div className="small muted">{it.source} · {it.published ? new Date(it.published).toLocaleString() : ""}</div></li>)}</ul>)}
      <div className="small" style={{ marginTop: 6 }}><a href={`https://news.google.com/search?q=${q}`} target="_blank" rel="noopener noreferrer">More on Google News ↗</a> <span className="muted">· headlines link to the publisher</span></div>
    </div>
  );
}
