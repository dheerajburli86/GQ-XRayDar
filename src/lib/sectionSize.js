// Resize any section on any page (owner, 24 Dec 2026: "an option to resize every section that we open"). A section is a
// card, a table or a chart. Drag its right edge, its bottom edge or its corner; click the corner for full width, full
// screen or the normal size. Sizes are kept per page and section, and follow the account ("ui.sizes").
// Home has its own free board (react-grid-layout), so its widgets are left to that.
import { load, save } from "./storage.js";

const SEL = ".content .card, .content .tbl-wrap, .content .tvwrap, .content .anl-col, .content .chain-box";
const NOT = ".home-board, .home-w, .view-menu, .dropdown, .g-tour, .help-pop, .agent-panel, .wa, [data-nosize], .react-grid-item";
const STRETCH = ".chartbox, .tbl-wrap, .chain-box, .stretch-y, iframe, textarea";
export const SIZES_KEY = "ui.sizes";
const clean = (t) => String(t || "").replace(/ⓘ/g, "").replace(/\d[\d,.:%-]*/g, "").replace(/\s+/g, " ").trim().slice(0, 50);
export const pageOf = () => { const [p, a] = window.location.hash.replace(/^#\/?/, "").split("?")[0].split("/"); return p === "screens" ? `${p}/${a || ""}` : p || "home"; };

/** The sections on screen: the outermost card, a table or chart that is in no card, and a chart inside a card (height only). */
export function sectionOf(node) {
  let el = node?.closest?.(SEL);
  if (!el || el.closest(NOT)) return null;
  for (let up = el.parentElement?.closest(SEL); up; up = up.parentElement?.closest(SEL)) el = up;
  return el;
}
function sections() { const out = new Set(); for (const e of document.querySelectorAll(SEL)) { const s = sectionOf(e); if (s) out.add(s); } return [...out]; }
function keysOf(list) {
  const n = {}, m = new Map();
  for (const el of list) {
    const h = el.querySelector("h1, h2, h3, h4, .tbl-title, .h3") || el.parentElement?.querySelector(":scope > h2, :scope > h3, :scope > .tbl-title");
    const base = clean(h?.textContent) || (el.matches(".tvwrap") ? "chart" : el.matches(".tbl-wrap") ? "table" : "section");
    n[base] = (n[base] || 0) + 1; m.set(el, n[base] > 1 ? `${base}#${n[base]}` : base);
  }
  return m;
}
export const keyOf = (el) => keysOf(sections()).get(el);

/** The part inside that should take the extra height: a chart, a scrolling table. None: the section itself scrolls. */
function inner(el) {
  if (el.matches(".tbl-wrap, .chain-box")) return el;
  const c = [...el.querySelectorAll(STRETCH)].filter((x) => x.offsetHeight > 60);
  return c.sort((a, b) => b.offsetHeight - a.offsetHeight)[0] || null;
}
const imp = (el, k, v) => el.style.setProperty(k, v, "important");
export function setHeight(el, h) {
  const t = inner(el);
  if (!t) { imp(el, "height", `${h}px`); imp(el, "overflow", "auto"); return; }
  const rest = t === el ? 0 : el.offsetHeight - t.offsetHeight;
  if (t !== el && el.style.height && !el.style.getPropertyPriority("height")) el.dataset.szH = el.style.height;
  if (t !== el && el.style.height) imp(el, "height", `${h}px`); // a box with a height of its own (the multi-chart tiles)
  imp(t, "height", `${Math.max(80, h - rest)}px`); imp(t, "max-height", "none"); t.dataset.szIn = "1";
  const off = el.offsetHeight - h; if (t !== el && Math.abs(off) > 3) imp(t, "height", `${Math.max(80, t.offsetHeight - off)}px`);
}
/** Width: inside a row of columns the neighbour gives way; on its own, a share of the page. */
export function columnsOf(el) {
  const p = el.parentElement; if (!p || innerWidth <= 760) return null;
  const cs = getComputedStyle(p); if (cs.display !== "grid") return null;
  const cols = cs.gridTemplateColumns.split(" ").map(parseFloat).filter((x) => x > 0);
  if (cols.length < 2 || getComputedStyle(el).gridColumnStart.includes("span") || el.offsetWidth > Math.max(...cols) + 2) return null;
  const at = Math.round(cols.reduce((best, _, i) => { const x = p.getBoundingClientRect().left + parseFloat(cs.paddingLeft || 0) + cols.slice(0, i).reduce((a, b) => a + b, 0) + i * (parseFloat(cs.columnGap) || 0); const d = Math.abs(x - el.getBoundingClientRect().left); return d < best.d ? { d, i } : best; }, { d: 1e9, i: 0 }).i);
  return { p, cols, at };
}
export function setColumns(p, fr) { imp(p, "grid-template-columns", fr.map((f) => `minmax(0, ${f.toFixed(3)}fr)`).join(" ")); p.dataset.szCols = String(fr.length); }
export function setWidth(el, pct) { imp(el, "width", `${pct}%`); imp(el, "max-width", "100%"); if (getComputedStyle(el.parentElement).display === "grid") imp(el, "justify-self", "start"); }

const all = () => load(SIZES_KEY, {}) || {};
let quiet = false;
export function remember(el, patch) {
  const k = keyOf(el); if (!k) return;
  const v = all(), pg = pageOf(), cur = { ...(v[pg]?.[k] || {}), ...patch };
  for (const x of Object.keys(cur)) if (cur[x] == null) delete cur[x];
  const page = { ...(v[pg] || {}) }; if (Object.keys(cur).length) page[k] = cur; else delete page[k];
  const next = { ...v }; if (Object.keys(page).length) next[pg] = page; else delete next[pg];
  save(SIZES_KEY, next);
}
const PROPS = ["width", "max-width", "height", "max-height", "overflow", "justify-self", "grid-column", "grid-template-columns"];
function wipe(el) {
  for (const x of [el, ...el.querySelectorAll("[data-sz-in]")]) { const own = x === el ? PROPS : ["max-height"]; for (const k of own) if (x.style.getPropertyPriority(k)) x.style.removeProperty(k); if (x.dataset.szIn) { if (x.dataset.szWas) x.style.height = x.dataset.szWas; delete x.dataset.szIn; } }
  if (el.dataset.szH) { el.style.height = el.dataset.szH; delete el.dataset.szH; }
  delete el.dataset.sz;
}
export const isSized = (el) => { const k = keyOf(el); return !!(k && all()[pageOf()]?.[k]); };
export function resetSection(el) { const c = el.parentElement; remember(el, { h: null, w: null, cols: null, span: null }); wipe(el); if (c?.dataset.szCols) { c.style.removeProperty("grid-template-columns"); delete c.dataset.szCols; } refresh(); }
export function resetSizes(page) {
  const v = { ...all() }; if (page) delete v[page]; else for (const k of Object.keys(v)) delete v[k];
  save(SIZES_KEY, v);
  for (const el of document.querySelectorAll("[data-sz]")) wipe(el);
  for (const p of document.querySelectorAll("[data-sz-cols]")) { p.style.removeProperty("grid-template-columns"); delete p.dataset.szCols; }
  refresh();
}
/** React sets a chart's own height on its element; once ours is off, a redraw brings the normal one back. */
const refresh = () => window.dispatchEvent(new Event("resize"));

/** Put saved sizes on whatever is on screen now. */
export function applySizes() {
  const saved = all()[pageOf()]; if (!saved || quiet) return;
  const m = keysOf(sections());
  for (const [el, k] of m) {
    const s = saved[k]; if (!s) continue;
    const t = s.h ? inner(el) : null, stamp = JSON.stringify(s) + (t && t !== el ? (t.dataset.szIn || "0") : "");
    // the section may have filled in since (its data arrived): its height is checked every time, the rest once
    if (el.dataset.sz === stamp && !(s.h && t && Math.abs(el.offsetHeight - s.h) > 6 && (el.__szTry = (el.__szTry || 0) + 1) < 12)) continue;
    if (s.h) { if (t && !t.dataset.szIn) t.dataset.szWas = t.style.height; setHeight(el, s.h); }
    if (s.span) imp(el, "grid-column", "1 / -1");
    if (s.w && innerWidth > 760) setWidth(el, s.w);
    if (s.cols && innerWidth > 760) { const c = columnsOf(el); if (c && c.cols.length === s.cols.length) setColumns(c.p, s.cols); }
    el.dataset.sz = JSON.stringify(s) + (t && t !== el ? "1" : "");
  }
}
let obs = null, raf = 0;
export function startSizeWatcher() {
  if (obs) return;
  const go = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; applySizes(); }); };
  obs = new MutationObserver(go); obs.observe(document.body, { childList: true, subtree: true });
  window.addEventListener("hashchange", go); window.addEventListener("gqta-store", (e) => { if (e.detail === SIZES_KEY) go(); }); go();
}
export function holdSizes(v) { quiet = v; }
export { inner as stretchOf };
