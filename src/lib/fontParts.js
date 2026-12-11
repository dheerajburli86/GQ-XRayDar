// Text size for ONE part of the dashboard (owner, 2026-12-11): pick a box (a home widget, a card, a table) and the
// top-bar text-size control then changes only that box. Every font-size in styles.css is calc(Npx * var(--fs)), so
// setting --fs on the box scales its text and nothing outside it. Kept in this browser, per part.
const KEY = "gqta.fontParts";
const CANDIDATES = ".home-w, .card, .tbl-wrap, .agent-panel, .ticker";
export const PART_STEPS = [0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.35, 1.5, 1.75, 2];

let parts = (() => { try { return JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch { return {}; } })();
let selected = null; // key of the part being sized, or null = whole dashboard
const subs = new Set();
const emit = () => { subs.forEach((f) => f()); };
export const onPartsChange = (f) => { subs.add(f); return () => subs.delete(f); };
export const getSelectedPart = () => selected;
export const getPartScale = (k) => parts[k] || 1;

const page = () => (window.location.hash.replace(/^#\/?/, "").split(/[?/]/)[0] || "home");
const clean = (t) => String(t || "").replace(/ⓘ/g, "").replace(/\s+/g, " ").trim().slice(0, 60);
/** A stable name for a box: the home widget id, else the page plus the box's heading, else its position. */
export function partKey(el) {
  if (el.dataset.hw) return `hw:${el.dataset.hw}`;
  if (el.classList.contains("agent-panel")) return "agent";
  const h = el.querySelector(":scope > h1, :scope > h2, :scope > h3, :scope > .tbl-title, :scope > .row h3, :scope > .tk-label, h3, h2");
  if (h && clean(h.textContent)) return `${page()}|${clean(h.textContent)}`;
  const all = [...document.querySelectorAll(CANDIDATES)];
  return `${page()}|#${all.indexOf(el)}`;
}
export function partLabel(k) {
  if (!k) return "";
  if (k.startsWith("hw:")) { const el = document.querySelector(`[data-hw="${CSS.escape(k.slice(3))}"] .home-w-title`); return clean(el?.textContent) || "Home widget"; }
  if (k === "agent") return "GQ Agent";
  return k.split("|")[1]?.replace(/^#\d+$/, "Selected box") || k;
}

/** Apply every saved part size to the boxes on screen (called after renders and when the whole-app size changes). */
export function applyParts() {
  const root = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--fs")) || 1;
  const keys = Object.keys(parts);
  for (const el of document.querySelectorAll(CANDIDATES)) {
    const k = keys.length || selected ? partKey(el) : null;
    const s = k ? parts[k] : null;
    if (s && s !== 1) { el.style.setProperty("--fs", String(Math.round(root * s * 1000) / 1000)); el.dataset.fsPart = "1"; }
    else if (el.dataset.fsPart) { el.style.removeProperty("--fs"); delete el.dataset.fsPart; }
    el.classList.toggle("fs-selected", !!selected && k === selected);
  }
}
let raf = 0, obs = null;
const schedule = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; applyParts(); }); };
export function startPartWatcher() {
  if (obs) return;
  obs = new MutationObserver(() => { if (Object.keys(parts).length || selected) schedule(); });
  obs.observe(document.body, { childList: true, subtree: true });
  window.addEventListener("gqta-font-size", schedule);
  window.addEventListener("hashchange", schedule);
  schedule();
}

export function setPartScale(k, s) {
  if (s === 1) delete parts[k]; else parts[k] = s;
  try { localStorage.setItem(KEY, JSON.stringify(parts)); } catch { /* private mode */ }
  applyParts(); emit();
}
export function selectPart(k) { selected = k; applyParts(); emit(); }

/** Pick mode: the next click on a box selects it (Esc cancels). */
export function startPicking() {
  document.body.classList.add("fs-picking");
  let hover = null;
  const over = (e) => { const el = e.target.closest?.(CANDIDATES); if (hover && hover !== el) hover.classList.remove("fs-hover"); hover = el; el?.classList.add("fs-hover"); };
  const done = () => { document.body.classList.remove("fs-picking"); hover?.classList.remove("fs-hover"); window.removeEventListener("mouseover", over, true); window.removeEventListener("click", click, true); window.removeEventListener("keydown", key, true); };
  const click = (e) => {
    if (e.target.closest?.(".fs-pick")) return;
    const el = e.target.closest?.(CANDIDATES);
    e.preventDefault(); e.stopPropagation(); done();
    if (el) selectPart(partKey(el));
  };
  const key = (e) => { if (e.key === "Escape") done(); };
  window.addEventListener("mouseover", over, true);
  window.addEventListener("click", click, true);
  window.addEventListener("keydown", key, true);
}
