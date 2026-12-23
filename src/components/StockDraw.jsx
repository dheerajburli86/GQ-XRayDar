// Drawing tools on the Stock page price chart (Alok Sir, 23 Dec 2026). Same tools and same saved drawings as the Chart lab.
import { useEffect, useMemo, useRef, useState } from "react";
import { usePersistent, uid } from "../lib/storage.js";
import { DRAW_TOOLS } from "../../engine/drawings.js";
import { undoLast, clearUnlocked, alertsFor, dropAlertsFor } from "../../engine/drawingList.js";
import { drawClickHandler, DRAW_HINTS } from "../lib/drawClick.js";
import { confirmTwice } from "../lib/confirmTwice.js";
import { Ic } from "./Ic.jsx";

export function useStockDraw(id) {
  const [all, setAll] = usePersistent("drawings", {});
  const [rules, setRules] = usePersistent("alerts.rules", null);
  const [tool, setTool] = useState("none");
  const list = useMemo(() => all[id] || [], [all, id]);
  const chartRef = useRef(null), seriesGet = useRef(null), toolRef = useRef("none"), pending = useRef([]), onDrawRef = useRef(null);
  useEffect(() => { toolRef.current = tool; pending.current = []; }, [tool]);
  useEffect(() => { setTool("none"); }, [id]);
  useEffect(() => { onDrawRef.current = (dw) => setAll({ ...all, [id]: [...list, { id: uid(), ...dw }] }); });
  // removing a drawing also removes the alert made from it
  const keep = (next) => {
    const gone = list.filter((x) => !next.includes(x) && alertsFor(rules, x.id).length);
    setAll({ ...all, [id]: next });
    if (gone.length) setRules(gone.reduce((r, g) => dropAlertsFor(r, g.id), rules || []));
  };
  const [ready, setReady] = useState(0);
  const onReady = (chart, getSeries) => {
    chartRef.current = chart; seriesGet.current = getSeries; setReady((n) => n + 1);
    const h = drawClickHandler({ toolRef, onDrawRef, pending, getSeries: () => seriesGet.current?.() });
    chart.subscribeClick(h); chart.subscribeDblClick(h); // a quick second click arrives as a double-click
  };
  return { list, tool, setTool, keep, onReady, ready, getChart: () => chartRef.current, getSeries: () => seriesGet.current?.() || null };
}

export function StockDrawBar({ draw }) {
  const { list, tool, setTool, keep } = draw;
  return (
    <span className="row" style={{ gap: 6, alignItems: "center" }}>
      <span className="small muted"><Ic n="pen" /> Draw</span>
      <select className="input sm" value={tool} onChange={(e) => setTool(e.target.value)} title="Drawing tools. Drawings are saved for this stock and show in the Chart Lab too">
        <option value="none">Off</option>
        {DRAW_TOOLS.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
      </select>
      {list.length > 0 && <button className="btn sm ghost" onClick={() => keep(undoLast(list))} title="Undo last drawing (locked ones stay)">↶</button>}
      {list.length > 0 && <button className="btn sm ghost" onClick={() => { if (confirmTwice("Remove every drawing on this chart that is not locked?")) keep(clearUnlocked(list)); }} title="Remove every drawing that is not locked">Clear</button>}
      {tool !== "none" && <span className="small muted">{DRAW_HINTS[tool] || ""}</span>}
    </span>
  );
}
