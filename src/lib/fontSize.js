// Text size for the whole app (owner, 2026-12-07): the person picks a body size in px in the top bar; every
// font-size in styles.css is calc(Npx * var(--fs)), and the charts read --fs too. Kept in this browser.
export const FONT_SIZES = [12, 13, 14, 15, 16, 17, 18, 20, 22];
export const DEFAULT_FONT_SIZE = 15;
const KEY = "gqta.fontSize";
const BASE = 13.5; // the size every px value in styles.css was written for
const first = () => (typeof window !== "undefined" && window.__SS_CHAT ? 16 : DEFAULT_FONT_SIZE);
export function getFontSize() { try { const v = +localStorage.getItem(KEY); return FONT_SIZES.includes(v) ? v : first(); } catch { return first(); } }
export function applyFontSize(px = getFontSize()) {
  document.documentElement.style.setProperty("--fs", String(Math.round((px / BASE) * 1000) / 1000));
}
export function setFontSize(px) {
  try { localStorage.setItem(KEY, String(px)); } catch { /* private mode */ }
  applyFontSize(px);
  window.dispatchEvent(new Event("gqta-font-size"));
}
