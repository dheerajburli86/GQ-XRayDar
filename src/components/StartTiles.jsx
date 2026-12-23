// What an "open a stock" page shows before a stock is chosen: the ones you opened last, then the biggest of your market.
// The line is seven real closes (1Y, 6M, 3M, 1M, 1W, 1D ago and now, worked back from the stored returns), so nothing is loaded for it.
import { useMemo } from "react";
import { useData } from "../data/store.jsx";
import { usePersistent } from "../lib/storage.js";
import { secRankCmp } from "../../engine/turnover.js";
import { fmtNum, fmtPct } from "../../engine/format.js";

const AT = [["ret12M", 0], ["ret6M", 50], ["ret3M", 75], ["ret1M", 91.7], ["ret1W", 98], ["ret1D", 99.6]];
function pathOf(f) {
  const pts = AT.filter(([k]) => Number.isFinite(f?.[k]) && f[k] > -100).map(([k, x]) => [x, 100 / (1 + f[k] / 100)]);
  if (pts.length < 4) return null;
  pts.push([100, 100]);
  const lo = Math.min(...pts.map((p) => p[1])), hi = Math.max(...pts.map((p) => p[1]));
  return pts.map(([x, v]) => `${x},${(4 + (1 - (v - lo) / (hi - lo || 1)) * 32).toFixed(1)}`).join(" ");
}

export function StartTiles({ onPick, count = 12 }) {
  const d = useData();
  const [recent] = usePersistent("stocks.recent", []);
  const { mine, big } = useMemo(() => {
    const m = d.settings?.market, want = m === "US" ? "United States" : m === "Global" ? null : "India";
    const stocks = (d.secs || []).filter((s) => s.assetClass === "Stock" && !s.dormant);
    const mineIds = (recent || []).map((r) => r.id).slice(0, 6);
    return { mine: mineIds.map((id) => d.secs?.find((s) => s.id === id)).filter(Boolean), big: stocks.filter((s) => (!want || s.country === want) && !mineIds.includes(s.id)).sort(secRankCmp).slice(0, count) };
  }, [d.secs, d.settings?.market, recent, count]);
  const flat = useMemo(() => new Map((d.rows || []).map((r) => [r.sec.id, r.flat])), [d.rows]);
  const tile = (s) => {
    const f = flat.get(s.id) || {}, line = pathOf(f);
    return (
      <button key={s.id} className="st-tile" onClick={() => onPick(s)}>
        <span className="st-top"><b>{s.symbol}</b><span className={f.ret1D > 0 ? "pos" : f.ret1D < 0 ? "neg" : "muted"}>{fmtPct(f.ret1D, 2)}</span></span>
        <span className="st-name">{s.name}</span>
        {line && <svg className={f.ret12M >= 0 ? "pos" : "neg"} viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden><polyline points={line} /></svg>}
        <span className="st-top"><span className="st-px">{fmtNum(f.close, 2)}</span><span className="muted small">{fmtPct(f.ret12M, 0)} in a year</span></span>
      </button>);
  };
  if (!mine.length && !big.length) return null;
  return (
    <div className="stack" data-nohelp>
      {mine.length > 0 && <><h3 className="st-h">Opened last</h3><div className="st-grid">{mine.map(tile)}</div></>}
      <h3 className="st-h">Biggest companies</h3><div className="st-grid">{big.map(tile)}</div>
    </div>);
}
