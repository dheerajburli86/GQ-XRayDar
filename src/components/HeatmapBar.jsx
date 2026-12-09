// The row of heatmap buttons at the top of every heatmap: drag a button to reorder, "Customise" to hide / show.
// Order and hidden set are saved per person (useHeatmapCats); the menu's Heatmaps dropdown follows the same order.
import { useState } from "react";
import { navigate } from "../lib/router.js";
import { HEATMAP_CATS, useHeatmapCats, moveKey } from "../lib/heatmapCats.js";

export function HeatmapBar({ active, extra }) {
  const { visible, order, setOrder, hidden, setHidden } = useHeatmapCats();
  const [edit, setEdit] = useState(false);
  const [drag, setDrag] = useState(null);
  const [over, setOver] = useState(null);
  const open = (c) => navigate(...c.route);
  const list = edit ? order.map((k) => HEATMAP_CATS.find((c) => c.key === k)) : visible;
  const drop = (before) => { if (drag) setOrder(moveKey(order, drag, before)); setDrag(null); setOver(null); };
  const nudge = (k, dir) => { const i = order.indexOf(k), j = i + dir; if (j < 0 || j >= order.length) return; const o = [...order]; [o[i], o[j]] = [o[j], o[i]]; setOrder(o); };
  return (
    <div className={`hm-bar ${edit ? "editing" : ""}`} data-nohelp>
      <div className="hm-chips" onDragOver={(e) => e.preventDefault()} onDrop={() => drop(null)}>
        {list.map((c) => (
          <div key={c.key} className={`hm-chip ${active === c.key ? "on" : ""} ${hidden.has(c.key) ? "off" : ""} ${over === c.key ? "over" : ""}`}
            draggable onDragStart={(e) => { setDrag(c.key); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", c.key); }}
            onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); if (over !== c.key) setOver(c.key); }} onDragLeave={() => setOver(null)}
            onDrop={(e) => { e.preventDefault(); e.stopPropagation(); drop(c.key); }} onDragEnd={() => { setDrag(null); setOver(null); }}
            title={`${c.what}${edit ? "" : " · drag to reorder"}`}>
            {edit && <input type="checkbox" checked={!hidden.has(c.key)} onChange={(e) => { const h = new Set(hidden); if (e.target.checked) h.delete(c.key); else h.add(c.key); setHidden(h); }} aria-label={`Show ${c.label}`} />}
            <button className="hm-chip-btn" onClick={() => (edit ? null : open(c))}><span className="grip" aria-hidden>⋮⋮</span><span>{c.icon}</span> {c.label}</button>
            {edit && <span className="hm-nudge"><button onClick={() => nudge(c.key, -1)} aria-label="Move left">◀</button><button onClick={() => nudge(c.key, 1)} aria-label="Move right">▶</button></span>}
          </div>
        ))}
      </div>
      <div className="row" style={{ gap: 6 }}>
        {extra}
        <button className={`btn sm ${edit ? "primary" : ""}`} onClick={() => setEdit(!edit)} title="Choose which Heatmaps you see and in what order">{edit ? "Done" : "⚙ Customise"}</button>
      </div>
      {edit && <div className="small muted hm-help">Drag a button (or use ◀ ▶) to change the order; untick to hide it. The first one opens when you click Heatmaps in the menu, and the menu's list follows this order.</div>}
    </div>
  );
}
