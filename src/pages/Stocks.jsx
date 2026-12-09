// Analysis Centre (was "Stock Analysis"; it covers stocks, ETFs and indices). Choose a mode first: Fundamental,
// Technical or Techno-Fundamental (Shankar Sir, Dec 2026); the stock page opens in that mode (stock.view).
// A search page. Type a stock, ETF or index name or symbol, pick it, and its stock page opens.
// Keeps the last few you opened so they are one click away.
import { useEffect, useState } from "react";
import { useData } from "../data/store.jsx";
import { navigate, href } from "../lib/router.js";
import { usePersistent } from "../lib/storage.js";
import { PageHead, Empty } from "../components/ui.jsx";
import { InstrumentPicker } from "../components/pickers.jsx";

/** Technical analysis as several charts at once (meeting 2026-12-09): pick the instruments and how many charts a row. */
function MultiTile({ recent }) {
  const [list, setList] = usePersistent("analysis.tiles", []);
  const [cols, setCols] = usePersistent("analysis.tilesCols", 2);
  const [pick, setPick] = useState(null);
  const items = list.length ? list : recent.slice(0, 4).map((r) => ({ ref: `s:${r.id}`, label: r.label }));
  const open = () => items.length && navigate("tiles", { refs: items.map((x) => x.ref).join(","), cols, title: "Technical analysis" });
  return (
    <div className="card" style={{ maxWidth: 980 }}>
      <h3>Multi-Tile Charts</h3>
      <div className="small muted" style={{ marginBottom: 8 }}>Several charts side by side, each with its own period and indicators. Add the instruments, choose how many charts a row, then open.</div>
      <div className="row wrap" style={{ gap: 8, alignItems: "center" }}>
        <InstrumentPicker value={pick} onChange={(r) => { if (r?.kind === "sec" && r.id && !items.some((x) => x.ref === `s:${r.id}`)) setList([...items, { ref: `s:${r.id}`, label: r.label }].slice(0, 24)); setPick(null); }} placeholder="Add a stock, ETF or index…" secOnly width={320} />
        <div className="seg" title="Charts per row">{[1, 2, 3, 4].map((n) => <button key={n} className={cols === n ? "on" : ""} onClick={() => setCols(n)}>{n} per row</button>)}</div>
        <button className="btn primary" disabled={!items.length} onClick={open}>▦ Open {items.length || ""} charts</button>
      </div>
      {items.length > 0 && <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
        {items.map((x) => <span key={x.ref} className="badge">{x.label}<a href="#" style={{ marginLeft: 6 }} onClick={(e) => { e.preventDefault(); setList(items.filter((y) => y.ref !== x.ref)); }} title="Remove">✕</a></span>)}
        {!list.length && <span className="small muted">(your recently opened stocks; add or remove to make your own list)</span>}
      </div>}
    </div>
  );
}

const MODES = [
  ["fa", "Fundamental", "Company, financial statements (profit & loss, balance sheet, cash flow), valuation and peers. No chart."],
  ["ta", "Technical", "Charts, indicators, technical rating, relative strength and inflections."],
  ["tf", "Techno-Fundamental", "The chart and the financial results side by side."],
];

export default function Stocks({ route }) {
  const d = useData();
  const [view, setView] = usePersistent("stock.view", "tf");
  const qv = route?.query?.view;
  useEffect(() => { if (["fa", "ta", "tf"].includes(qv) && qv !== view) setView(qv); }, [qv]); // eslint-disable-line react-hooks/exhaustive-deps
  const mode = MODES.find(([k]) => k === (["fa", "ta", "tf"].includes(qv) ? qv : view)) || MODES[2];
  const pickMode = (k) => { setView(k); navigate("analysis", { view: k }); };
  const [recent, setRecent] = usePersistent("stocks.recent", []);
  const [pick, setPick] = useState(null);
  const open = (r) => {
    if (!r || r.kind !== "sec" || !r.id) return;
    setRecent([{ id: r.id, label: r.label, sub: r.sub || "" }, ...recent.filter((x) => x.id !== r.id)].slice(0, 12));
    setPick(null);
    navigate(`stock/${r.id}`);
  };
  return (
    <div className="stack">
      <PageHead title={`Analysis Centre · ${mode[1]}`} sub="Stocks, ETFs and indices. Pick how you want to read them, then search a name or symbol. Type at least one letter; the list narrows as you type.">
        <InstrumentPicker value={pick} onChange={open} placeholder="Search a stock, ETF or index…" secOnly width={420} category />
      </PageHead>
      <div className="ac-modes" role="tablist" aria-label="Analysis mode">
        {MODES.map(([k, l, what]) => (
          <button key={k} role="tab" aria-selected={mode[0] === k} className={`ac-mode ${mode[0] === k ? "on" : ""}`} onClick={() => pickMode(k)}>
            <b>{l}</b><span className="small muted">{what}</span>
          </button>
        ))}
        <a className="ac-mode" href={href("sectors")}><b>Market Cap Weighted Sector Performance</b><span className="small muted">Every sector of India, the US or the world: market-cap weighted returns, trend breadth and the leading stocks.</span></a>
      </div>
      {mode[0] === "ta" && <MultiTile recent={recent} />}
      <div className="card" style={{ maxWidth: 760 }}>
        <h3>Recently Opened</h3>
        {recent.length === 0 ? <Empty>No stocks opened yet. Search above to start.</Empty> : (
          <div className="stack" style={{ gap: 4 }}>
            {recent.map((r) => (
              <div key={r.id} className="row between" style={{ padding: "4px 0", borderBottom: "1px solid var(--line, #e5e7eb)" }}>
                <a href={`#/stock/${r.id}`} onClick={(e) => { e.preventDefault(); open({ kind: "sec", id: r.id, label: r.label, sub: r.sub }); }}>{r.label}</a>
                <span className="small muted">{r.sub}</span>
              </div>
            ))}
            <button className="btn sm ghost" style={{ alignSelf: "flex-start", marginTop: 6 }} onClick={() => setRecent([])}>Clear list</button>
          </div>
        )}
      </div>
      {d.secs.length === 0 && <Empty>Loading the stock list…</Empty>}
    </div>
  );
}
