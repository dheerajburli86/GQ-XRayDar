// Typeface of the whole app (owner, 24 Dec 2026). The faces are part of the app's own files (@fontsource), so no page
// waits for an outside font server. Archivo is the house face: one family that runs from condensed (tables, so more
// columns fit) to expanded (headings). The others load only when somebody picks them in Settings -> Appearance.
import "@fontsource-variable/archivo/wdth.css";

export const FONTS = [
  { key: "archivo", label: "Archivo", note: "House style: wide headings, narrow tables", body: '"Archivo Variable"', head: '"Archivo Variable"', num: '"Archivo Variable"', load: null },
  { key: "geist", label: "Geist", note: "The heatmap's typeface", body: '"Geist Variable"', head: '"Geist Variable"', num: '"Geist Mono Variable"', load: () => Promise.all([import("@fontsource-variable/geist/wght.css"), import("@fontsource-variable/geist-mono/wght.css")]) },
  { key: "instrument", label: "Instrument Sans", note: "Softer and rounder", body: '"Instrument Sans Variable"', head: '"Instrument Sans Variable"', num: '"Archivo Variable"', load: () => import("@fontsource-variable/instrument-sans/wdth.css") },
  { key: "editorial", label: "Editorial", note: "Newspaper headings, plain text below", body: '"Archivo Variable"', head: '"Newsreader Variable"', num: '"Archivo Variable"', load: () => import("@fontsource-variable/newsreader/wght.css") },
  { key: "terminal", label: "Terminal", note: "Every character the same width", body: '"JetBrains Mono Variable"', head: '"JetBrains Mono Variable"', num: '"JetBrains Mono Variable"', load: () => import("@fontsource-variable/jetbrains-mono/wght.css") },
  { key: "easy", label: "Easy reading", note: "Atkinson Hyperlegible, made for low vision", body: '"Atkinson Hyperlegible"', head: '"Atkinson Hyperlegible"', num: '"Atkinson Hyperlegible"', load: () => Promise.all([import("@fontsource/atkinson-hyperlegible/400.css"), import("@fontsource/atkinson-hyperlegible/700.css")]) },
];
export const DEFAULT_FONT = "archivo";
const FALL = ', system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
export const fontOf = (key) => FONTS.find((f) => f.key === key) || FONTS[0];

/** Put a typeface on the page. Setting the root style also tells every open chart to redraw its axis text (TvChart watches it). */
export function applyFont(key) {
  const f = fontOf(key), r = document.documentElement;
  const put = () => {
    r.style.setProperty("--font", f.body + FALL);
    r.style.setProperty("--font-head", f.head + (f.key === "editorial" ? ', Georgia, "Times New Roman", serif' : FALL));
    r.style.setProperty("--mono", f.num + FALL);
    r.dataset.font = f.key;
  };
  put();
  if (f.load) f.load().then(() => document.fonts?.ready).then(put).catch(() => { /* offline: the fallback face stays */ });
}
export const savedFont = () => { try { return JSON.parse(localStorage.getItem("gqta.v1.ui.font")) || DEFAULT_FONT; } catch { return DEFAULT_FONT; } };
