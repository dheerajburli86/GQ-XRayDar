// Finds the thing a demonstration step talks about, by what the person reads on screen, so a page can be rearranged or
// restyled without breaking its demonstration:
//   tab:Risk  opt:Weekly (one option button)  seg:Daily (the whole group)  btn:Save  lab:Sector (a labelled control)
//   h:Sector strength (the card under that heading)  in:Search company (an input, by its placeholder)
//   nav:portfolio (a menu entry)  table  chart  kpis  tabs  title    anything else = a CSS selector
// "a || b" tries a first, then b.
const norm = (t) => String(t || "").replace(/ⓘ/g, "").replace(/\s+/g, " ").trim().toLowerCase();
const seen = (e) => { if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 2 && r.height > 2 && getComputedStyle(e).visibility !== "hidden"; };
const own = (e) => norm(e.innerText || e.textContent);
const starts = (list, text) => { const t = norm(text); const L = [...list].filter(seen); return L.find((e) => own(e) === t) || L.find((e) => own(e).startsWith(t)) || L.find((e) => own(e).includes(t)) || null; };

function one(sel, root) {
  const m = /^(tab|opt|seg|btn|lab|h|in|nav):(.+)$/.exec(sel);
  const q = (s) => root.querySelectorAll(s);
  if (!m) {
    const css = { table: ".tbl-wrap, table.tbl, .mini-tbl", chart: ".tvwrap, .chartbox, svg[role=img]", kpis: ".kpis, .kpi", tabs: ".tabs", title: ".page-head h1, h1" }[sel] || sel;
    const all = [...(css.startsWith("^") ? document.querySelectorAll(css.slice(1)) : q(css))].filter(seen);
    const e = all[0] || null;
    return sel === "kpis" && e?.classList.contains("kpi") ? e.closest(".grid, .kpis, .row, .card") || e : e;
  }
  const [, kind, text] = m;
  if (kind === "tab") return starts(q(".tabs button, [role=tab]"), text);
  if (kind === "opt") return starts(q(".seg button, .scanner-tabs button, .chip, .ac-mode, .layout-toggle button"), text);
  if (kind === "seg") { const b = starts(q(".seg button"), text); return b?.closest(".seg") || null; }
  if (kind === "btn") return starts(q("button, a.btn, .btn"), text);
  if (kind === "lab") return starts(q("label, .lbl-ctl, .set-row"), text);
  if (kind === "in") { const t = norm(text); return [...q("input, textarea")].filter(seen).find((e) => norm(e.placeholder).startsWith(t) || e.type === t) || null; }
  if (kind === "nav") return [...document.querySelectorAll(".side [data-nav]")].find((e) => e.dataset.nav === text) || null;
  const h = starts(q("h2, h3, h4, h5, .h3, .tbl-title, .launch-head, .home-w-title"), text);
  if (!h) return null;
  const card = h.closest(".card, .tbl-wrap");
  return card && card.getBoundingClientRect().height < innerHeight * 0.8 ? card : h;
}
export function findTarget(sel, root = document.querySelector(".content") || document.body) {
  if (!sel || sel === "-") return null;
  for (const s of sel.split("||")) { const e = one(s.trim(), root); if (e) return e; }
  return null;
}
/** Type into a React input as a person would. */
export function typeInto(el, text) {
  const set = Object.getOwnPropertyDescriptor(el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, "value").set;
  el.focus({ preventScroll: true }); set.call(el, text); el.dispatchEvent(new Event("input", { bubbles: true }));
}
/** Press: the pickers listen to mousedown, everything else to click. */
export function press(el) {
  const r = el.getBoundingClientRect(), at = { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + Math.min(r.height / 2, 14), button: 0 };
  el.dispatchEvent(new MouseEvent("mousedown", at)); el.dispatchEvent(new MouseEvent("mouseup", at)); el.click();
}
