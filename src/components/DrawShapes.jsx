// Boxes, ellipses, arrows, period bands and callouts: pinned to a candle and a price, kept in place while the chart moves.
// Shared by the Chart lab and the Stock page. A drawing made on another period sits on the candle that holds its date.
import { useEffect, useState } from "react";
import { ANNOTATIONS, annotationShape } from "../../engine/drawings.js";
import { indexAt } from "../lib/chartOverlays.js";

export function DrawShapes({ getChart, getSeries, drawings, time, dep = "" }) {
  const [boxes, setBoxes] = useState([]);
  const [shapes, setShapes] = useState([]);
  useEffect(() => {
    const chart = getChart(), vis = (drawings || []).filter((d) => !d.hidden);
    const notes = vis.filter((d) => d.type === "callout"), list = vis.filter((d) => ANNOTATIONS.includes(d.type));
    if (!chart || !time?.length || !(notes.length + list.length)) { setBoxes([]); setShapes([]); return undefined; }
    const x = (t) => chart.timeScale().timeToCoordinate(time[indexAt(time, t)]), y = (p) => getSeries()?.priceToCoordinate(p);
    const place = () => {
      try {
        setBoxes(notes.map((d) => { const a = x(d.a.time), b = y(d.a.price); return a == null || b == null ? null : { id: d.id, x: a, y: b, text: d.text, bg: d.bg, fg: d.fg }; }).filter(Boolean));
        setShapes(list.map((d) => { const sh = annotationShape(d, x, y); return sh && { id: d.id, ...sh }; }).filter(Boolean));
      } catch { setBoxes([]); setShapes([]); }
    };
    place();
    const later = setTimeout(place, 150); // the first view is set just after the series
    chart.timeScale().subscribeVisibleLogicalRangeChange(place);
    chart.subscribeCrosshairMove(place);
    return () => { clearTimeout(later); try { chart.timeScale().unsubscribeVisibleLogicalRangeChange(place); chart.unsubscribeCrosshairMove(place); } catch { /* removed */ } };
  }, [drawings, time, dep]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      {shapes.length > 0 && (
        <svg style={{ position: "absolute", left: 0, top: 0, width: "100%", height: "100%", pointerEvents: "none", zIndex: 4, overflow: "hidden" }}>
          {shapes.map((s) => (
            <g key={s.id}>
              {s.kind === "rect" && <rect x={s.x} y={s.y} width={s.w} height={s.h} fill={s.fill} fillOpacity={s.op} stroke={s.color} strokeWidth="1.5" />}
              {s.kind === "ellipse" && <ellipse cx={s.cx} cy={s.cy} rx={s.rx} ry={s.ry} fill={s.fill} fillOpacity={s.op} stroke={s.color} strokeWidth="1.5" />}
              {s.kind === "band" && <rect x={s.x} y="0" width={s.w} height="100%" fill={s.fill} fillOpacity={s.op} stroke={s.color} strokeWidth="1" strokeDasharray="4 3" />}
              {s.kind === "arrow" && <><line x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} stroke={s.color} strokeWidth={s.width} strokeLinecap="round" /><polygon points={s.head.map((p) => p.join(",")).join(" ")} fill={s.color} /></>}
              {s.text && <text x={s.kind === "rect" || s.kind === "band" ? s.x + 4 : s.kind === "ellipse" ? s.cx : s.x1} y={s.kind === "rect" ? s.y + 14 : s.kind === "band" ? 14 : s.kind === "ellipse" ? s.cy : s.y1 - 6} textAnchor={s.kind === "ellipse" ? "middle" : "start"} fontSize="11" fontWeight="600" fill={s.color} stroke="var(--bg, #fff)" strokeWidth="3" paintOrder="stroke">{s.text}</text>}
            </g>
          ))}
        </svg>
      )}
      {boxes.map((b) => <div key={b.id} style={{ position: "absolute", left: b.x, top: b.y, transform: "translate(-50%, -100%)", background: b.bg, color: b.fg, padding: "2px 6px", borderRadius: 4, fontSize: 11, fontWeight: 600, pointerEvents: "none", zIndex: 5, whiteSpace: "nowrap", boxShadow: "0 1px 3px rgba(0,0,0,.4)" }}>{b.text}</div>)}
    </>
  );
}
