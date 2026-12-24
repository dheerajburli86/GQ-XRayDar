// Daily signal cards: the grid used by the Signals page and the home widget (engine/signalCards.js).
import { useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { usePersistent } from "../lib/storage.js";
import { href } from "../lib/router.js";
import { StockLink, Pct } from "./ui.jsx";
import { AddToWatchlist } from "./AddToWatchlist.jsx";
import { capOf } from "../../engine/turnover.js";
import { dealsByStock } from "../../engine/deals.js";
import { signalCards, fileCards } from "../../engine/signalCards.js";

const MKT = { India: "India", US: "United States" };
const SPECIAL = ["Buyback", "Open offer", "Large holding change", "Delisting", "Merger / demerger", "Insolvency", "New shares / fund raising", "Bonus / split", "Acquisition"];
const day = (n) => new Date(Date.now() + 5.5 * 3600_000 - n * 86400_000).toISOString().slice(0, 10);

/** market: India | US | Global; minUsd: smallest company; wl: watchlist id or "*" for all my lists. */
export function useSignals({ market, minUsd = 0, wl = "" }) {
  const d = useData();
  const [wls] = usePersistent("watchlists", {});
  const india = market === "India";
  // the exchange files of the last three days: the newest day that has any is used
  const { data: files } = useAsync(() => (india && d.api.deals ? Promise.all([d.api.deals(day(4)).catch(() => []), d.api.filings({ since: day(1), cats: SPECIAL }).catch(() => []), d.api.insider ? d.api.insider(day(7)).catch(() => []) : []]) : null), [d.api, india]);
  return useMemo(() => {
    const mine = wl ? new Set(Object.entries(wls || {}).filter(([k]) => wl === "*" || k === wl).flatMap(([, l]) => l.ids || []).map(String)) : null;
    const ok = (s) => (!MKT[market] || s.country === MKT[market]) && (!minUsd || capOf(s) >= minUsd) && (!mine || mine.has(String(s.id)));
    const cards = signalCards(d.rows.filter((r) => ok(r.sec)), { sizeOf: capOf });
    let extra = [];
    if (files) {
      const last = files[0].reduce((m, x) => (x.d > m ? x.d : m), "");
      extra = fileCards({ deals: dealsByStock(files[0].filter((x) => x.d === last)), filings: files[1], insiders: files[2] }, d.secById).map((c) => ({ ...c, items: c.items.filter((i) => ok(i.sec)), date: /^bulk/.test(c.key) ? last : null })).filter((c) => c.items.length);
    }
    const order = { up: 0, watch: 1, down: 2 };
    return [...cards, ...extra].sort((a, b) => order[a.tone] - order[b.tone]);
  }, [d.rows, d.secById, files, market, minUsd, wl, wls]);
}

const EDGE = { up: "var(--pos)", down: "var(--neg)", watch: "var(--warn)" };
export function SignalCard({ c, n = 6 }) {
  const [all, setAll] = useState(false);
  const list = all ? c.items.slice(0, 200) : c.items.slice(0, n);
  return (
    <div className="card" style={{ margin: 0, minWidth: 0, borderTop: `3px solid ${EDGE[c.tone]}` }}>
      <div className="row between"><b>{c.title}</b><span className="badge">{c.items.length}</span></div>
      <div className="small muted" style={{ margin: "2px 0 4px" }}>{c.rule}{c.date ? ` · ${c.date}` : ""}</div>
      <div style={{ maxHeight: all ? 360 : undefined, overflowY: all ? "auto" : undefined }}><table className="tbl" style={{ width: "100%" }}><tbody>{list.map((i) => (
        <tr key={i.id}><td style={{ width: 24 }}><AddToWatchlist sec={i.sec} /></td><td><StockLink sec={i.sec} /></td><td className="small muted" style={{ width: "100%", maxWidth: 0 }} title={i.sec.name}>{i.sec.name || ""}</td><td className="num small">{i.value ?? (i.ret != null ? <Pct v={i.ret} /> : "")}</td></tr>))}</tbody></table></div>
      {c.items.length > n && <button className="btn sm" style={{ marginTop: 6 }} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${c.items.length}`}</button>}
    </div>
  );
}

/** Home widget: one line a card with the largest names. */
export function SignalsWidget({ w, set }) {
  const market = w.market || "India";
  const cards = useSignals({ market, minUsd: 5e8 });
  return (
    <>
      <div className="row between wrap" style={{ marginBottom: 6, gap: 6 }}><div className="seg">{["India", "US", "Global"].map((m) => <button key={m} className={market === m ? "on" : ""} onClick={() => set({ market: m })}>{m}</button>)}</div><span className="small muted">Companies above $500M</span></div>
      {!cards.length ? <div className="small muted">Nothing new in the latest data.</div> : <table className="mini-tbl"><tbody>{cards.slice(0, 9).map((c) => <tr key={c.key} title={c.rule}><td><b style={{ color: EDGE[c.tone] }}>{c.items.length}</b> {c.title}</td><td className="small">{c.items.slice(0, 3).map((i) => <a key={i.id} href={href(`stock/${i.id}`)} style={{ marginRight: 6 }}>{i.sec.symbol}</a>)}</td></tr>)}</tbody></table>}
      <div className="small" style={{ marginTop: 4 }}><a href={href("signals", { m: market })}>All signals →</a></div>
    </>
  );
}
