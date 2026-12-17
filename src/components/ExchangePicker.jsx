// Exchange chooser for an Indian stock's chart (owner's list 44g). Always names the exchange the chart is on; for a stock listed on both,
// the first time it is opened it asks which one to use, then remembers the answer for that stock.
import { Seg, Badge } from "./ui.jsx";

export function ExchangePicker({ sec, ex, inst = null }) {
  if (!ex?.india || !ex.chosen) return null;
  const err = inst?.exchangeError;
  const meta = ex.opt?.altMeta;
  return (
    <div className="stack" style={{ gap: 4 }}>
      <div className="row small" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <span className="muted">Price history from</span>
        {ex.dual
          ? <Seg value={ex.chosen} options={["NSE", "BSE"].map((v) => ({ value: v, label: v }))} onChange={ex.choose} />
          : <Badge kind="g" title="This stock is listed on one exchange in our records">{ex.chosen}</Badge>}
        {ex.dual && ex.pref && <span className="muted" title="Your choice for this stock is remembered">remembered for {sec.symbol}</span>}
        {ex.dual && ex.chosen !== ex.stored && meta && !err && <span className="muted">{meta.source}{meta.first ? ` · ${meta.first} to ${meta.last}` : ""}</span>}
        {err && <Badge kind="r" title={err}>{ex.chosen} history not available: showing {ex.stored}</Badge>}
      </div>
      {ex.needsPrompt && (
        <div className="note small row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <b>{sec.symbol} trades on NSE and BSE.</b> Which exchange's history should its charts use? Some stocks have a short or thin history on one of them.
          <button className="btn sm primary" onClick={() => ex.choose("NSE")}>NSE</button>
          <button className="btn sm primary" onClick={() => ex.choose("BSE")}>BSE</button>
          <span className="muted">Until you choose, {ex.stored} is shown. Your choice is remembered for this stock.</span>
        </div>)}
    </div>
  );
}
