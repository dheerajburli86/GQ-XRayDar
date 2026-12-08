// Stocks: a search page. Type a stock, ETF or index name or symbol, pick it, and its stock page opens.
// Keeps the last few you opened so they are one click away.
import { useState } from "react";
import { useData } from "../data/store.jsx";
import { navigate } from "../lib/router.js";
import { usePersistent } from "../lib/storage.js";
import { PageHead, Empty } from "../components/ui.jsx";
import { InstrumentPicker } from "../components/pickers.jsx";

export default function Stocks() {
  const d = useData();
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
      <PageHead title="Stock Analysis" sub="Search any stock by name or symbol, then open its page: chart, indicators, financials, peers, technicals and score. Type at least one letter; the list narrows as you type.">
        <InstrumentPicker value={pick} onChange={open} placeholder="Search a stock by name or symbol…" secOnly width={420} category />
      </PageHead>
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
