// Portfolio momentum map: every holding sized by its weight and coloured by its momentum score, with the weight sitting in weak names. A reading of prices, not advice.
import { useMemo } from "react";
import { useData } from "../data/store.jsx";
import { Treemap } from "./Treemap.jsx";
import { navigate } from "../lib/router.js";
import { momentumScore } from "../../engine/pillars.js";
export function MomentumMap({ openRows }) {
  const d = useData();
  const rows = useMemo(() => openRows.filter((r) => r.weight > 0 && r.sec).map((r) => { const f = d.rowById.get(r.sec.id)?.flat; return { r, m: f ? momentumScore((k) => f[k]) : { score: null, band: null } }; }), [openRows, d.rowById]);
  if (!rows.length) return null;
  const wt = (b) => rows.filter((x) => x.m.band === b).reduce((s, x) => s + x.r.weight, 0), pc = (v) => `${(v * 100).toFixed(0)}%`;
  const col = (s) => (s == null ? "#6b7280" : s >= 65 ? "#15803d" : s >= 50 ? "#3f7d58" : s > 35 ? "#a16207" : s > 20 ? "#b45309" : "#b91c1c");
  return <div className="card"><h3>Momentum Map</h3><div className="small" style={{ marginBottom: 6 }}><b>{pc(wt("Bullish"))}</b> of the portfolio is in stocks with strong price momentum, <b>{pc(wt("Neutral"))}</b> in the middle and <b>{pc(wt("Bearish"))}</b> in weak ones.</div>
    <Treemap height={320} items={rows.map(({ r, m }) => ({ key: r.ref, label: r.sec.symbol, size: r.weight, color: col(m.score), fg: "#fff", sub: m.score == null ? "no score" : `${m.score}`, title: r.sec.name, tip: [["Weight", `${(r.weight * 100).toFixed(1)}%`], ["Momentum", m.score == null ? "—" : `${m.score} (${m.band})`]], onClick: () => navigate(`stock/${r.sec.id}`) }))} />
    <div className="small muted">Size = weight. Colour and number = momentum score, 0 to 100, from stored price signals: green is strong, red is weak. It describes recent prices and does not say what comes next.</div></div>;
}
