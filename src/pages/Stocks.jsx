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
