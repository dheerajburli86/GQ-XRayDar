import { useEffect, useState } from "react";
import { FONT_SIZES, getFontSize, setFontSize } from "../lib/fontSize.js";
import { PART_STEPS, getSelectedPart, getPartScale, setPartScale, selectPart, startPicking, startPartWatcher, onPartsChange, partLabel } from "../lib/fontParts.js";
import { Ic } from "./Ic.jsx";

/**
 * Top-bar text-size picker: A- / size / A+. "🎯 Part" picks one box (a widget, card or table); while a box is picked
 * the same control sizes only that box (shown in %). "Whole" goes back to sizing the whole dashboard.
 */
export function FontSizer({ part: canPart = true } = {}) {
  const [px, setPx] = useState(getFontSize);
  const [, bump] = useState(0);
  useEffect(() => { startPartWatcher(); const off = onPartsChange(() => bump((n) => n + 1)); const h = () => setPx(getFontSize()); window.addEventListener("gqta-font-size", h); return () => { off(); window.removeEventListener("gqta-font-size", h); }; }, []);
  const part = getSelectedPart();
  if (part && canPart) {
    const s = getPartScale(part);
    const i = PART_STEPS.indexOf(PART_STEPS.reduce((a, b) => (Math.abs(b - s) < Math.abs(a - s) ? b : a)));
    return (
      <span className="fs-pick fs-part" title={`Text size of "${partLabel(part)}" only`}>
        <span className="fs-part-name"><Ic n="target" /> {partLabel(part).slice(0, 22)}</span>
        <button className="btn sm ghost" disabled={i <= 0} onClick={() => setPartScale(part, PART_STEPS[i - 1])} aria-label="Smaller text in this part" style={{ fontSize: 11 }}>A−</button>
        <select value={PART_STEPS[i]} onChange={(e) => setPartScale(part, +e.target.value)} aria-label="Text size of this part">{PART_STEPS.map((x) => <option key={x} value={x}>{Math.round(x * 100)}%</option>)}</select>
        <button className="btn sm ghost" disabled={i >= PART_STEPS.length - 1} onClick={() => setPartScale(part, PART_STEPS[i + 1])} aria-label="Larger text in this part" style={{ fontSize: 15 }}>A+</button>
        {s !== 1 && <button className="btn sm ghost" onClick={() => setPartScale(part, 1)} title="Back to the normal size for this part">↺</button>}
        <button className="btn sm ghost" onClick={() => selectPart(null)} title="Stop sizing this part; the control sizes the whole dashboard again">Whole</button>
      </span>
    );
  }
  const i = FONT_SIZES.indexOf(px);
  const go = (v) => { setFontSize(v); setPx(v); };
  return (
    <span className="fs-pick" title="Text size across the app">
      <button className="btn sm ghost" disabled={i <= 0} onClick={() => go(FONT_SIZES[i - 1])} aria-label="Smaller text" style={{ fontSize: 11 }}>A−</button>
      <select value={px} onChange={(e) => go(+e.target.value)} aria-label="Text size">{FONT_SIZES.map((x) => <option key={x} value={x}>{x}</option>)}</select>
      <button className="btn sm ghost" disabled={i >= FONT_SIZES.length - 1} onClick={() => go(FONT_SIZES[i + 1])} aria-label="Larger text" style={{ fontSize: 15 }}>A+</button>
      {canPart && <button className="btn sm ghost fs-part-btn" onClick={startPicking} title="Size the text of one part only: click this, then click a widget, card or table"><Ic n="target" /> Part</button>}
    </span>
  );
}
