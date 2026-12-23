// Placing a drawing by clicking on a chart: shared by the Chart lab and the Stock page, so both offer the same tools and save the same
// shapes (synced doc "drawings", per instrument).
import { DRAW_TOOLS, ANNOTATIONS, safeColor, shade } from "../../engine/drawings.js";

/** What to click, per tool. */
export const DRAW_HINTS = { trend: "Click two points.", hline: "Click a price.", channel: "Click two points for the line, then a third for the parallel.", note: "Click where the note goes.", rect: "Click two opposite corners; you then pick the colour, shading and an optional label.", ellipse: "Click two opposite corners of the oval.", arrow: "Click the tail, then the point the arrow aims at.", timeband: "Click the start and the end candle of the period to shade (e.g. a milestone or event).", callout: "Click where the callout goes; you then pick its text, background and text colour.",
          fib: "Click the start and the end of the move.", fibext: "Click the start and end of the move, then the point to project from.", fibfan: "Click the start and end of the move.", fibarc: "Click the start and end of the move.", fibtime: "Click two candles: their distance is the time unit.",
          pitchfork: "Click the handle, then the two reaction points.", schiff: "Click the handle, then the two reaction points.", modschiff: "Click the handle, then the two reaction points.",
          gannfan: "Click the origin, then a point that sets the 1x1.", ganngrid: "Click two points: span and slope of the grid.", rr: "Click entry, then stop, then target.", measure: "Click the start and the end: return, CAGR, dates and prices appear on the chart and under Drawings (change either date there).",
          avwap: "Click the candle to anchor the VWAP on.", avp: "Click the candle the volume profile starts from." };

/** Click handler for a chart. toolRef / onDrawRef / pending are refs ({current}); getSeries() returns the price series. */
export function drawClickHandler({ toolRef, onDrawRef, pending, getSeries, ask = (q, d) => prompt(q, d) }) {
  return (p) => {
    const t = toolRef.current, main = getSeries();
    if (t === "none" || !p.point || p.time == null || !main) return undefined;
    if (p.paneIndex) return undefined; // a click on an indicator panel has no price
    const price = main.coordinateToPrice(p.point.y);
    if (price == null) return undefined;
    const pt = { time: p.time, price: +price.toFixed(4) };
    if (t === "hline") return onDrawRef.current({ type: "hline", a: pt });
    if (t === "note") { const text = ask("Note text"); if (text) onDrawRef.current({ type: "note", a: pt, text: text.slice(0, 60) }); return undefined; }
    if (t === "callout") {
      const text = ask("Callout text"); if (!text) return undefined;
      const bg = safeColor(ask("Background colour (name or #hex)", "#facc15"), "#facc15"), fg = safeColor(ask("Text colour (name or #hex)", "#111827"), "#111827");
      return onDrawRef.current({ type: "callout", a: pt, text: text.slice(0, 120), bg, fg });
    }
    const need = DRAW_TOOLS.find((x) => x.value === t)?.clicks || 2;
    if (need === 1) return onDrawRef.current({ type: t, a: pt });
    pending.current.push(pt);
    if (pending.current.length < need) return undefined;
    const [a, b, c] = pending.current; pending.current = [];
    if (ANNOTATIONS.includes(t)) {
      if (t !== "arrow" && a.time === b.time) return undefined;
      const def = { rect: "#16a34a", ellipse: "#2563eb", arrow: "#dc2626", timeband: "#f59e0b" }[t];
      const color = safeColor(ask("Colour (name or #hex)", def), def);
      const o = { type: t, a, b, color };
      if (t === "arrow") { o.width = Math.min(8, Math.max(1, parseInt(ask("Thickness 1-8", "2"), 10) || 2)); const tx = ask("Label (optional)", ""); if (tx) o.text = tx.slice(0, 60); }
      else {
        o.fill = safeColor(ask("Shading colour (name or #hex)", color), color); o.opacity = shade(ask("Shading strength 0-100 %", "25"), 0.25);
        const tx = ask(t === "timeband" ? "Label, e.g. the event (optional)" : "Label (optional)", ""); if (tx) o.text = tx.slice(0, 60);
      }
      return onDrawRef.current(o);
    }
    if (a.time !== b.time || need === 3) onDrawRef.current({ type: t, a, b, c });
    return undefined;
  };
}
