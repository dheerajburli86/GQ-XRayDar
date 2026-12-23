// The ⓘ explainers everywhere (owner, 2026-12-06: "make our complicated dashboard extremely simple to understand").
// Mounted once in App. It never edits React's DOM tree: it only sets a data-help attribute on headings, table columns,
// figure labels, chosen tabs / buttons and picker labels whose text matches the glossary (src/lib/help/terms.js) or,
// for the page title, the page's entry (src/lib/help/pages.js). CSS draws the ⓘ after the element; a click on that
// ⓘ (found from where the element's own text ends) opens a plain-English card instead of the element's own action.
import { useEffect, useRef, useState } from "react";
import { TERMS } from "../lib/help/terms.js";
import { UI_TERMS } from "../lib/help/uiTerms.js";
import { PAGE_HELP } from "../lib/help/pages.js";
import { load, save } from "../lib/storage.js";
import { parseHash } from "../lib/router.js";
import { openAgent } from "./AgentPanel.jsx";
import { startTour } from "../lib/guide/bus.js";
import { titleCase } from "../lib/titleCase.js";
import { glocomHidden } from "../lib/audience.js";

const ALL_TERMS = [...TERMS, ...UI_TERMS]; // finance meanings first, everyday labels after
const TERM = new Map(ALL_TERMS.map((t) => [t.key, t]));
// Every heading, column, figure label, tab, option button and labelled control (owner: "literally each and every thing").
const SEL = ".page-head h1, .main h2, .main h3, .main h4, .main h5, .main th, .main .kpi .l, .main .tabs button, .main .seg button, .main label, .main legend, .main .btn, .main .chip, .main .badge, .main .pill, .main .tbl-title, .main .sub-head, .main summary";
// these always get an ⓘ, with a card built from the page's own explanation when the label is not in the glossary
// (owner, 9 Dec 2026: "every member of the dashboard, however small", so buttons, chips and badges are in it too)
const ALWAYS = ".page-head h1, .main h2, .main h3, .main h4, .main h5, .main th, .main .kpi .l, .main .tabs button, .main .seg button, .main label, .main legend, .main .btn, .main .chip, .main .badge, .main .pill, .main .tbl-title, .main .sub-head, .main summary";
const SKIP = ".topbar, .nav, .agent-panel, .help-pop, .navitem, [data-nohelp], .g-tour, .g-welcome, tbody, .backbar, .launch-card, .home-w-title, .start-row .grow, .nav-i";
const SKIP_TAGS = new Set(["SELECT", "OPTION", "INPUT", "TEXTAREA", "SCRIPT", "STYLE", "svg", "SVG", "BUTTON"]);

/** The element's own words (not the options of a select inside a label, not a nested button). */
function ownText(el) {
  let s = "";
  const walk = (n) => { for (const c of n.childNodes) { if (c.nodeType === 3) s += c.nodeValue; else if (c.nodeType === 1 && !SKIP_TAGS.has(c.tagName)) walk(c); } };
  walk(el);
  return s;
}
export function normalise(t) {
  return String(t || "").replace(/[▲▼↑↓⇅]/g, "").replace(/\s+/g, " ").replace(/\s+·.*$/, "").replace(/\s*\(\d[\d,.]*\)\s*$/, "").replace(/[:：]\s*$/, "").trim().toLowerCase();
}
/** The glossary term for a piece of text, or null. Long sentences are not labels: they get no icon. */
export function termFor(text) {
  const t = normalise(text);
  if (!t || t.length > 60) return null;
  for (const term of ALL_TERMS) if (term.m.some((r) => r.test(t))) return glocomHidden() && /glocom|locom/.test(term.key) ? null : term;
  return null;
}
const pageKey = () => { const r = parseHash(); return r.page === "screens" && r.args[0] ? `screens/${r.args[0]}` : r.page; };

// Names start with a capital letter everywhere (Dec 9 2026 meeting): headings, table columns, figure labels, tabs and
// option buttons are put in Title Case as they appear, so no page has to remember to. Only the element's own text
// nodes change, and only their first letters: React keeps owning the nodes and rewrites them when the text changes.
const TITLE_SEL = ".main h1, .main h2, .main h3, .main h4, .main h5, .main th, .main .kpi .l, .main .tabs button, .main .seg button, .main legend, .main .tbl-title, .main .home-w-title, .main .launch-head, .main .launch-card b, .main .btn, .main label, .main label > span, .main .chip, .main .start-row b, .side .lbl, .side .g, .main .home-w-body .btn";
const TITLE_SKIP = ".g-tour, .g-welcome, .agent-panel, .help-pop, [data-notitle], .md, .msg, .chat-msg, tbody, .brief p";
function titleText(root = document) {
  for (const el of root.querySelectorAll(TITLE_SEL)) {
    if (el.closest(TITLE_SKIP)) continue;
    for (const n of el.childNodes) {
      if (n.nodeType !== 3 || !/[a-z]/.test(n.nodeValue)) continue;
      const lead = n.nodeValue.match(/^\s*/)[0];
      const body = n.nodeValue.slice(lead.length);
      if (!body || body.length > 80) continue; // a sentence, not a name
      const t = titleCase(body);
      if (t !== body) n.nodeValue = lead + t;
    }
  }
}

function tag(root = document) {
  titleText(root);
  for (const el of root.querySelectorAll(SEL)) {
    if (el.closest(SKIP)) continue;
    let help = null, text;
    if (el.tagName === "H1" && el.closest(".page-head")) { const k = pageKey(); if (PAGE_HELP[k]) help = `page:${k}`; text = k; }
    else {
      text = ownText(el);
      let term = termFor(text);
      if (!term && el.matches("label.lbl-ctl")) { const s = el.querySelector("select"); const o = s?.selectedOptions?.[0]; if (o) term = termFor(o.textContent); }
      if (term) help = `term:${term.key}`;
      else if (el.matches(ALWAYS) && /\p{L}/u.test(text) && normalise(text).length <= 100) help = `fb:${pageKey()}`;
      if (help?.startsWith("fb:")) { const l = normalise(text) ? text.replace(/[▲▼▴▾↑↓⇅]/g, "").replace(/\s+/g, " ").trim().slice(0, 100) : ""; if (el.dataset.helpLabel !== l) el.dataset.helpLabel = l; }
    }
    if (help) { if (el.dataset.help !== help) el.dataset.help = help; }
    else if (el.dataset.help) delete el.dataset.help;
  }
}

/** Was the click on the ⓘ drawn after the element's text? (the ⓘ is a ::after, so measure where the text ends) */
function onIcon(el, x, y) {
  const r = document.createRange();
  r.selectNodeContents(el);
  const rects = [...r.getClientRects()].filter((q) => q.width > 0 || q.height > 0);
  const last = rects[rects.length - 1] || el.getBoundingClientRect();
  return x >= last.right - 2 && x <= last.right + 24 && y >= last.top - 6 && y <= last.bottom + 6;
}

/** For outside members, sentences about GLOCOM / LOCOM (in-house only) are left out of every explainer. */
const GLOCOM_RX = /\b(GLOCOM|LOCOM)\b/i;
function dropGlocom(e) {
  if (!e || !glocomHidden()) return e;
  const clean = (t) => (typeof t === "string" ? t.split(/(?<=[.!?])\s+/).filter((x) => !GLOCOM_RX.test(x)).join(" ") : t);
  return { ...e, what: clean(e.what), why: clean(e.why), how: clean(e.how), full: GLOCOM_RX.test(e.full || "") ? null : e.full };
}
export function helpEntry(id, label = "") {
  return dropGlocom(helpEntryRaw(id, label));
}
function helpEntryRaw(id, label = "") {
  if (!id) return null;
  const [kind, key] = [id.slice(0, id.indexOf(":")), id.slice(id.indexOf(":") + 1)];
  if (kind === "page") return PAGE_HELP[key] || null;
  if (kind === "fb") { // a label that is not in the glossary: say where it sits and what that page is for
    const p = PAGE_HELP[key];
    return { title: label || "This item", fallback: true,
      what: `"${label}" is part of the ${p ? p.title : "current"} page.${p ? " " + p.what : ""}`,
      why: p ? p.why : "It is one of the controls or figures of this page.",
      how: `${p ? p.how + " " : ""}For a simple explanation of exactly this item, tap "Ask the GQ Agent for more" below.` };
  }
  return TERM.get(key) || null;
}

export default function HelpLayer() {
  const [pop, setPop] = useState(null); // {id, x, y}
  const [on, setOn] = useState(() => load("help.icons", true) !== false);

  useEffect(() => { document.body.classList.toggle("help-off", !on); save("help.icons", on); }, [on]);
  useEffect(() => {
    const t = () => setOn((v) => !v);
    const o = (ev) => { const d = ev.detail || {}; setPop({ id: d.id || "entry:x", entry: d.entry || null, label: d.label || "", x: d.x ?? 200, y: d.y ?? 200, hover: !!d.hover, side: d.side || null }); };
    window.addEventListener("gqta-help-toggle", t);
    window.addEventListener("gqta-help-open", o);
    return () => { window.removeEventListener("gqta-help-toggle", t); window.removeEventListener("gqta-help-open", o); };
  }, []);

  useEffect(() => {
    let timer = null;
    const soon = () => { clearTimeout(timer); timer = setTimeout(() => tag(), 250); };
    soon();
    const root = document.getElementById("root") || document.body;
    const mo = new MutationObserver(soon);
    mo.observe(root, { childList: true, subtree: true, characterData: true });
    window.addEventListener("hashchange", soon);
    document.addEventListener("change", soon, true);
    const click = (e) => {
      if (document.body.classList.contains("help-off")) return;
      const el = e.target.closest?.("[data-help]");
      if (!el || !onIcon(el, e.clientX, e.clientY)) return;
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      setPop({ id: el.dataset.help, label: el.dataset.helpLabel || "", x: e.clientX, y: e.clientY });
    };
    window.addEventListener("click", click, true);
    return () => { clearTimeout(timer); mo.disconnect(); window.removeEventListener("hashchange", soon); document.removeEventListener("change", soon, true); window.removeEventListener("click", click, true); };
  }, []);

  // Hovering an ⓘ is enough to open its card (owner, 9 Dec 2026); a card opened by hover closes when the pointer leaves
  // both the ⓘ and the card. A click still opens it and keeps it open.
  const popRef = useRef(null);
  useEffect(() => { popRef.current = pop; }, [pop]);
  useEffect(() => {
    let openT = null, closeT = null, last = null;
    const move = (e) => {
      if (document.body.classList.contains("help-off")) return;
      const t = e.target;
      if (t?.closest?.(".help-pop, .nav-i")) { clearTimeout(closeT); closeT = null; clearTimeout(openT); return; }
      const el = t?.closest?.("[data-help]");
      if (el && !el.closest(SKIP) && onIcon(el, e.clientX, e.clientY)) {
        clearTimeout(closeT); closeT = null;
        if (last === el && popRef.current) return;
        clearTimeout(openT);
        const x = e.clientX, y = e.clientY;
        openT = setTimeout(() => { last = el; setPop({ id: el.dataset.help, label: el.dataset.helpLabel || "", x, y, hover: true }); }, 150);
        return;
      }
      clearTimeout(openT);
      if (popRef.current?.hover && !closeT) closeT = setTimeout(() => { closeT = null; last = null; if (popRef.current?.hover) setPop(null); }, 350);
    };
    window.addEventListener("pointermove", move, { passive: true });
    return () => { window.removeEventListener("pointermove", move); clearTimeout(openT); clearTimeout(closeT); };
  }, []);

  useEffect(() => {
    if (!pop) return;
    const esc = (e) => { if (e.key === "Escape") setPop(null); };
    const away = (e) => { if (!e.target.closest?.(".help-pop, .nav-i")) setPop(null); };
    window.addEventListener("keydown", esc);
    const t = setTimeout(() => window.addEventListener("pointerdown", away), 0);
    return () => { window.removeEventListener("keydown", esc); window.removeEventListener("pointerdown", away); clearTimeout(t); };
  }, [pop]);

  const e = pop && (pop.entry ? dropGlocom(pop.entry) : helpEntry(pop.id, pop.label));
  if (!e) return null;
  const phone = window.innerWidth <= 760;
  const w = 380, left = Math.max(8, Math.min(pop.x - 20, window.innerWidth - w - 8));
  const below = pop.y < window.innerHeight * 0.55;
  const style = phone ? { left: 8, right: 8, bottom: 8, maxHeight: "70vh" }
    : pop.side === "right" ? { left: Math.min(pop.x + 10, window.innerWidth - w - 8), width: w, maxHeight: "70vh", top: Math.max(8, Math.min(pop.y - 30, window.innerHeight * 0.3)) }
    : { left, width: w, maxHeight: "70vh", ...(below ? { top: pop.y + 14 } : { bottom: window.innerHeight - pop.y + 14 }) };
  return (
    <div className="help-pop card" role="dialog" aria-label={e.title} style={style}>
      <div className="row between" style={{ alignItems: "flex-start", gap: 8 }}>
        <b style={{ fontSize: 15 }}>{e.title}</b>
        <button className="btn sm ghost" onClick={() => setPop(null)} aria-label="Close">✕</button>
      </div>
      {e.full && <p className="help-full">{e.full}</p>}
      <h5>What it means</h5><p>{e.what}</p>
      <h5>Why people use it</h5><p>{e.why}</p>
      <h5>How to use it here</h5><p>{e.how}</p>
      {(pop.id?.startsWith("page:") || pop.id?.startsWith("fb:")) && <button className="btn sm" style={{ marginTop: 12 }} onClick={() => { setPop(null); startTour(null); }}>Show me how this page works</button>}
      <div className="row between small" style={{ marginTop: 10 }}>
        <a href="#" onClick={(ev) => { ev.preventDefault(); openAgent(e.fallback ? `On the XRayDar ${pageKey()} page, what does "${e.title}" mean? Explain very simply, with an everyday example, and how I use it.` : `Explain "${e.title}" to me very simply, with an everyday example, and how I use it on this dashboard.`); setPop(null); }}>Ask the GQ Agent for more ›</a>
        <a href="#" className="muted" onClick={(ev) => { ev.preventDefault(); setOn(false); setPop(null); }}>Hide all ⓘ</a>
      </div>
    </div>
  );
}
