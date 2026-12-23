// Daily Signals: what turned up in the latest data, as cards (tracker 3.6-01). Rules: engine/signalCards.js.
import { useState } from "react";
import { useData } from "../data/store.jsx";
import { usePersistent } from "../lib/storage.js";
import { PageHead, MarketBar, Select, Empty } from "../components/ui.jsx";
import { SignalCard, useSignals } from "../components/SignalCards.jsx";
import { navigate } from "../lib/router.js";

const SIZES = [["0", "Any size"], ["100000000", "$100M and above"], ["500000000", "$500M and above"], ["2000000000", "$2B and above"], ["10000000000", "$10B and above"]];

export default function Signals({ route }) {
  const d = useData();
  const m = ["India", "US", "Global"].includes(route.query.m) ? route.query.m : ["India", "US", "Global"].includes(d.settings.market) ? d.settings.market : "India";
  const [min, setMin] = useState("500000000");
  const [wl, setWl] = useState("");
  const [wls] = usePersistent("watchlists", {});
  const cards = useSignals({ market: m, minUsd: wl ? 0 : +min, wl });
  return (
    <div className="page">
      <MarketBar value={m} options={["India", "US", "Global"].map((v) => ({ value: v, label: v }))} onChange={(v) => navigate("signals", { m: v })} />
      <PageHead title="Daily Signals" sub={`What turned up in the latest data (${d.info?.asOf || "—"}): new highs, breakouts, oversold names${m === "India" ? ", strong results, high delivery, large deals and special filings" : ""}.`}>
        <Select label="Company size" value={min} onChange={(v) => setMin(v || "0")} options={SIZES.map(([value, label]) => ({ value, label }))} />
        <Select label="Only my stocks" value={wl} onChange={(v) => setWl(v || "")} allowEmpty="Every company" options={[{ value: "*", label: "All my watchlists" }, ...Object.entries(wls || {}).map(([k, l]) => ({ value: k, label: l.name }))]} />
      </PageHead>
      {!cards.length ? <Empty>{wl ? "Nothing new for the stocks on your watchlists today." : "Nothing matched in the latest data."}</Empty>
        : <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(min(100%,calc(330px * var(--fs, 1))),1fr))", gap: 10, marginTop: 10 }}>{cards.map((c) => <SignalCard key={c.key} c={c} />)}</div>}
      <p className="legend-note">Each card is one fixed rule on the stored data, printed under its title. A signal says what happened, not what will happen, and is not advice. The largest companies come first.</p>
    </div>
  );
}
