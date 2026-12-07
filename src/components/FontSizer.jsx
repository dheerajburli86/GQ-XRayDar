import { useEffect, useState } from "react";
import { FONT_SIZES, getFontSize, setFontSize } from "../lib/fontSize.js";

/** Top-bar text-size picker: A- / size / A+. */
export function FontSizer() {
  const [px, setPx] = useState(getFontSize);
  useEffect(() => { const h = () => setPx(getFontSize()); window.addEventListener("gqta-font-size", h); return () => window.removeEventListener("gqta-font-size", h); }, []);
  const i = FONT_SIZES.indexOf(px);
  const go = (v) => { setFontSize(v); setPx(v); };
  return (
    <span className="fs-pick" title="Text size across the app">
      <button className="btn sm ghost" disabled={i <= 0} onClick={() => go(FONT_SIZES[i - 1])} aria-label="Smaller text" style={{ fontSize: 11 }}>A−</button>
      <select value={px} onChange={(e) => go(+e.target.value)} aria-label="Text size">{FONT_SIZES.map((x) => <option key={x} value={x}>{x}</option>)}</select>
      <button className="btn sm ghost" disabled={i >= FONT_SIZES.length - 1} onClick={() => go(FONT_SIZES[i + 1])} aria-label="Larger text" style={{ fontSize: 15 }}>A+</button>
    </span>
  );
}
