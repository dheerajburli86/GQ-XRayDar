// What a page is for, in one plain sentence under its title, with "How to read this page" one click away. The words are the page's own ⓘ
// explanation (lib/help/pages.js), which few people opened; the page's technical description moves inside. Settings -> Features turns it off.
import { useState } from "react";
import { useRoute, href } from "../lib/router.js";
import { PAGE_HELP } from "../lib/help/pages.js";
import { glocomHidden } from "../lib/audience.js";
import { TOURS, tourKeyFor } from "../lib/guide/tours.js";
import { startTour } from "../lib/guide/bus.js";
import { useFeatures } from "../lib/uiPrefs.js";
import { NEXT, shortWhat, stepsOf } from "../lib/nextSteps.js";
import { NAV, NAV_TREE, navPage } from "../lib/nav.js";
import { isHidden } from "../lib/features.js";
import { NavIcon } from "./NavIcon.jsx";

// outside members never read a sentence that names GLOCOM / LOCOM (in-house only), as in HelpLayer
const clean = (t) => (glocomHidden() && t ? t.split(/(?<=[.!?])\s+/).filter((x) => !/\b(GLOCOM|LOCOM)\b/i.test(x)).join(" ") : t);
const helpFor = (route) => { const h = PAGE_HELP[TOURS[tourKeyFor(route)]?.help] || PAGE_HELP[route.page]; return h ? { what: clean(h.what), why: clean(h.why), how: clean(h.how) } : null; };
export function PlainIntro({ sub }) {
  const route = useRoute(), on = useFeatures().plainWords !== false, [open, setOpen] = useState(false), h = on ? helpFor(route) : null, line = shortWhat(h?.what);
  if (!line) return sub ? <div className="sub">{sub}</div> : null;
  const technical = typeof sub === "string" && sub.length > 90; // a long description in market terms goes inside; a short or live one stays in sight
  return (
    <div className="plain-intro" data-nohelp>
      <p className="pi-line">{line} <button type="button" className="pi-more" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Close" : "How to read this page"}</button></p>
      {sub && !technical && <div className="sub">{sub}</div>}
      {open && <div className="pi-box">
        <div><b>How to use it</b><ol>{stepsOf(h.how).map((s, i) => <li key={i}>{s}</li>)}</ol></div>
        <div><b>Why people use it</b><p>{h.why}</p>{technical && <><b>In exact terms</b><p className="muted">{sub}</p></>}
          <button type="button" className="btn sm" onClick={() => { setOpen(false); startTour(null); }}>Show me on the page</button></div>
      </div>}
    </div>);
}
const LABEL = new Map(NAV.flatMap(([, l]) => l.map(([k, , t]) => [k, t])));
/** Two or three pages that answer the next question. */
export function NextSteps({ route }) {
  const list = (NEXT[route.page] || []).filter(([k]) => !isHidden(navPage(k)));
  if (!list.length) return null;
  return <nav className="next-steps" aria-label="Where to go next" data-nohelp><b>Where to go next</b><div>{list.map(([k, q]) => <a key={k} href={href(k)}><NavIcon k={k} size={18} /><span>{q}<small>{LABEL.get(k) || k}</small></span></a>)}</div></nav>;
}
/** The menu section this page sits in, as a list to jump from: the menu's dropdowns start closed, so the neighbours were out of sight. */
export function SectionJump({ pageKey }) {
  const [open, setOpen] = useState(false), par = NAV_TREE.flatMap(([, l]) => l).find(([p, , , kids]) => (kids || []).some(([k]) => k === pageKey) || (kids && p === pageKey));
  const kids = (par?.[3] || []).filter(([k]) => !isHidden(navPage(k)) && k !== "newstv"); if (kids.length < 2) return null;
  return (
    <span className="sec-jump" onKeyDown={(e) => e.key === "Escape" && setOpen(false)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} title={`All pages of ${par[2]}`}>{par[2]} <span aria-hidden>▾</span></button>
      {open && <div className="sj-list">{kids.map(([k, , l]) => <a key={k} href={href(k)} aria-current={k === pageKey ? "page" : undefined} onClick={() => setOpen(false)}><NavIcon k={k} size={16} /> {l}</a>)}</div>}
    </span>);
}
/** A page's figures in plain sentences (engine/plainReading.js). */
export function InWords({ reading, asOf }) {
  const on = useFeatures().plainWords !== false; if (!on || !reading?.lines?.length) return null;
  return <div className={`in-words ${reading.tone || ""}`} data-nohelp><b>In plain words{reading.word ? `: ${reading.word.toLowerCase()}` : ""}</b><p>{reading.lines.join(" ")}</p>{asOf && <small className="muted">From the figures of {asOf}. It describes what happened; it is not a forecast or advice.</small>}</div>;
}
