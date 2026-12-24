// One step of a demonstration, on the real page: find the thing, light it, Ray uses it, then it is the person's turn.
// Plain DOM only, no React: the heatmap dashboard (a frame inside XRayDar) carries the same file and runs its own steps.
//
// What a step can ask for (tours.js, 2nd column):
//   click  press a tab or button          toggle  press a switch that is pressed again to go back
//   pick   press something that opens a page or starts a job: Ray only points, the person presses
//   type   type into a box                try     change a setting: another option, a tick, a slider
//   sort   press a column heading         zoom    scroll or drag the chart
//   choose press any one item of a list   point   move the mouse over it
//   -      nothing said: worked out here from what the thing is
// Ray puts back whatever he changes, so the person always starts from the page as it was.
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** Ray never presses these by himself, whatever a step says. */
export const RISKY = /\b(save|delete|remove|send|buy|sell|generate|create|new|clear|place|reset|import|post|link|download|pdf|png|excel|csv|sign|pay|publish|share|revoke|approve|leave|upload|apply|register|logout|log out|allow|disconnect|export|submit|settle|record|issue)\b|✕|⬇|🗑/i;
const shown = (e) => { if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 2 && r.height > 2 && getComputedStyle(e).visibility !== "hidden"; };
const text = (e) => String(e?.innerText || e?.textContent || e?.getAttribute?.("aria-label") || "").replace(/ⓘ/g, "").replace(/\s+/g, " ").trim();
const usable = (e) => shown(e) && !e.disabled && e.getAttribute("aria-disabled") !== "true";
const isOn = (b) => b.classList.contains("on") || b.classList.contains("active") || ["true", "page"].includes(b.getAttribute("aria-pressed")) || ["true", "page"].includes(b.getAttribute("aria-selected")) || ["true", "page"].includes(b.getAttribute("aria-current"));
const BTN = "button, [role=button], [role=tab], a.btn, .itree-row";
const inner = (el, css) => (el.matches(css) ? [el] : [...el.querySelectorAll(css)]).filter(usable);
const group = (el) => el.closest(".tabs, .seg, .scanner-tabs, .layout-toggle, .fx-seg, .fx-nav, .fx-fin-toggle, [role=tablist], [role=group]");
const heads = (el) => inner(el, "th").filter((t) => t.querySelector(".col-resize") || /^Sort by/.test(t.title)); // only headings that really sort

export function kindOf(el, act) {
  if (act?.startsWith("type ")) return "type";
  if (act === "try" && el.querySelector("select")?.options.length === 1) return "point"; // one choice only: nothing to change
  if (el.disabled && /^(click|toggle|pick)$/.test(act || "")) return "point"; // nothing for it to do right now
  if (act) return act;
  if (el.matches("input[type=file]")) return "point";
  if (el.matches("input:not([type]), input[type=text], input[type=search], textarea")) return "type";
  if (heads(el).length > 1) return "sort";
  if (el.matches(".tvwrap, .chartbox, .fx-chart") && el.querySelector("canvas")) return "zoom";
  const r = el.getBoundingClientRect(), small = r.height < 190;
  if (small && inner(el, "select, input[type=checkbox], input[type=radio], input[type=range]").some((f) => f.tagName !== "SELECT" || f.options.length > 1)) return "try";
  if (small && el.matches(".seg, .tabs, .scanner-tabs, .layout-toggle, .fx-seg, [role=group], [role=tablist]") && inner(el, BTN).filter((b) => !RISKY.test(text(b))).length > 1) return "try";
  return "point";
}
export function press(el) {
  const r = el.getBoundingClientRect(), at = { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + Math.min(r.height / 2, 14), button: 0 };
  el.dispatchEvent(new MouseEvent("mousedown", at)); el.dispatchEvent(new MouseEvent("mouseup", at)); el.click();
}
function put(el, v, ev) {
  const P = el.tagName === "SELECT" ? HTMLSelectElement : el.tagName === "TEXTAREA" ? HTMLTextAreaElement : HTMLInputElement;
  Object.getOwnPropertyDescriptor(P.prototype, "value").set.call(el, v); el.dispatchEvent(new Event(ev, { bubbles: true }));
}
export function typeInto(el, t) { el.focus({ preventScroll: true }); put(el, t, "input"); }

/** onBox(rect|null) follows the thing; onHand({x, y, tap}); onState(state, {kind, label}): seek, missing, show, you, done.
 *  show: Ray does it first. solo: Ray does everything and nobody has to press. Returns a function that stops the step. */
export function runStep({ el: el0 = null, find, act = null, show = true, solo = false, calm = false, sample = "", onBox, onHand, onState }) {
  let on = true, el = null, kind = null, state = "seek", mine = false, busy = false, raf = 0, last = "", hover = 0, down = null;
  const part = () => { const f = kind === "try" && el && inner(el, "select, input[type=checkbox], input[type=radio], input[type=range]")[0]; return f ? (f.tagName === "SELECT" ? "list" : f.type === "range" ? "slider" : "tick") : null; };
  const set = (s, info) => { state = s; onState(s, info || { kind, part: part(), label: el ? text(el).slice(0, 60) : "" }); };
  const cur = () => { if (!el?.isConnected) el = (el0?.isConnected && el0) || find() || el; return el; };
  const finish = () => { if (!on || state === "done") return; mine = true; set("done"); if (kind === "try") setTimeout(() => { if (on) putBack(); }, 850); };
  const pause = async (ms) => { for (let t = 0; t < ms && on && !mine; t += 60) await wait(60); return on && !mine; };
  const hand = async (target, tap) => { const r = target.getBoundingClientRect(); onHand({ x: r.left + Math.min(r.width * 0.6, r.width - 8, 200), y: r.top + Math.min(r.height * 0.62, 40), tap: false }); if (!await pause(calm ? 60 : 640)) return false; if (tap) { onHand({ x: r.left + Math.min(r.width * 0.6, r.width - 8, 200), y: r.top + Math.min(r.height * 0.62, 40), tap: true }); await pause(160); } return on && !mine; };

  // what a setting was before the step: whatever the person tries, the next steps find the page as the script expects it
  let was = null;
  const remember = () => { const e = cur(), f = inner(e, "select, input[type=checkbox], input[type=radio], input[type=range]")[0]; was = f ? { f, v: f.type === "checkbox" ? f.checked : f.value } : { t: text(inner(e, BTN).find(isOn)) }; };
  const putBack = () => {
    const e = cur(); if (!was || !e?.isConnected) return;
    if (was.f) { const f = was.f.isConnected ? was.f : inner(e, was.f.tagName.toLowerCase())[0]; if (!f) return; if (f.type === "checkbox") { if (f.checked !== was.v) f.click(); } else if (f.value !== was.v) put(f, was.v, f.type === "range" ? "input" : "change"); return; }
    const bs = inner(e, BTN), now = bs.find(isOn); if (was.t ? text(now) === was.t : !now) return;
    const b = was.t ? bs.find((x) => text(x) === was.t) : now; if (b && !RISKY.test(text(b))) press(b);
  };

  // ---------- Ray does it, and puts it back
  async function demo() {
    const e = cur(), hold = calm ? 250 : solo ? 1900 : 1500;
    if ((kind === "click" && (solo || group(e))) || kind === "toggle" || (kind === "pick" && solo) || (kind === "choose" && solo)) {
      const list = kind === "choose" ? inner(e, BTN).filter((b) => !isOn(b) && !b.classList.contains("star") && !RISKY.test(text(b))) : [e], b = list[0];
      if (!b) return;
      const g = group(b), was = g && [...g.querySelectorAll(BTN)].find((x) => x !== b && isOn(x)), wasT = was && text(was);
      if (!await hand(b, true) || (kind !== "pick" && RISKY.test(text(b)) && !solo)) return;
      busy = true; press(b); busy = false;
      if (!await pause(hold) || solo) return;
      if (kind === "toggle") { const x = cur(); if (x?.isConnected) { busy = true; press(x); busy = false; } }
      else if (g) { const back = was?.isConnected ? was : [...document.querySelectorAll(BTN)].find((x) => wasT && text(x) === wasT && group(x)); if (back) { busy = true; press(back); busy = false; } }
      await pause(300); return;
    }
    if (kind === "click" && !solo && !group(e)) { await hand(e, true); return; } // no neighbour to go back to: Ray points, the person presses
    if (kind === "pick" || kind === "choose") { await hand(kind === "choose" ? inner(e, BTN)[0] || e : e, true); return; }
    if (kind === "type") {
      const box = e.matches("input, textarea") ? e : e.querySelector("input, textarea"); if (!box) return;
      const words = act ? act.slice(5) : sample || "RELIANCE", before = box.value;
      if (!await hand(box, true)) return;
      for (let k = 1; k <= words.length; k++) { typeInto(box, words.slice(0, k)); if (!await pause(calm ? 0 : 70)) return; }
      if (solo && act) return;
      if (await pause(hold)) { typeInto(box, before); box.blur(); }
      return;
    }
    if (kind === "try") {
      const f = inner(e, "select, input[type=checkbox], input[type=radio], input[type=range]")[0];
      if (f?.tagName === "SELECT") {
        const o = [...f.options].filter((x) => !x.disabled && x.value !== f.value), before = f.value; if (!o.length || !await hand(f, true)) return;
        put(f, o[0].value, "change"); await pause(hold); if (f.isConnected && !mine) put(f, before, "change"); return;
      }
      if (f?.type === "checkbox") { if (!await hand(f, true)) return; f.click(); await pause(hold); if (f.isConnected && !mine) f.click(); return; }
      if (f?.type === "range") {
        const lo = +f.min || 0, hi = +f.max || 100, before = f.value; if (!await hand(f, true)) return;
        const to = +before > (lo + hi) / 2 ? lo + (hi - lo) * 0.3 : lo + (hi - lo) * 0.7;
        for (let k = 1; k <= 8; k++) { put(f, String(+before + ((to - before) * k) / 8), "input"); if (!await pause(calm ? 0 : 70)) return; }
        await pause(hold); if (f.isConnected && !mine) put(f, before, "input"); return;
      }
      const bs = inner(e, BTN).filter((b) => !RISKY.test(text(b))), wasI = bs.findIndex(isOn), b = bs[(wasI + 1) % bs.length];
      if (!b || !await hand(b, true)) return;
      press(b); if (!await pause(hold)) return;
      const again = inner(cur(), BTN).filter((x) => !RISKY.test(text(x)));
      if (wasI >= 0) { if (again[wasI]) press(again[wasI]); } else { const x = again.find(isOn); if (x) press(x); }
      await pause(200); return;
    }
    if (kind === "sort") { const h = heads(e); const t = h[Math.min(2, h.length - 1)]; if (!t || !await hand(t, true)) return; press(t); await pause(hold); return; }
    if (kind === "zoom") {
      const c = e.querySelector("canvas") || e, r = c.getBoundingClientRect(), x = r.left + r.width * 0.55, y = r.top + Math.min(r.height * 0.4, 160);
      onHand({ x, y, tap: false }); if (!await pause(calm ? 60 : 640)) return;
      const wheel = (d) => c.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: d, clientX: x, clientY: y }));
      for (let k = 0; k < 8; k++) { wheel(-60); if (!await pause(calm ? 0 : 90)) return; }
      await pause(hold / 2); for (let k = 0; k < 8; k++) { wheel(60); if (!await pause(calm ? 0 : 60)) return; }
      return;
    }
    const r = e.getBoundingClientRect(), y = Math.min(r.top + r.height * 0.5, innerHeight - 60); // point: the hand passes over it
    for (const f of [0.15, 0.5, 0.85]) { onHand({ x: r.left + r.width * f, y, tap: false }); if (!await pause(calm ? 30 : 620)) return; }
  }

  // ---------- the person does it: only real events count, not the ones Ray makes
  const inside = (e) => { const t = cur(); return !!t && (e.composedPath().includes(t) || (kind === "try" && e.target.closest?.("label") === t)); };
  const has = (e, css) => e.composedPath().some((n) => n.matches?.(css));
  const click = (e) => {
    if (!e.isTrusted || !kind || !inside(e)) return;
    if (kind === "click" || kind === "toggle" || kind === "pick") finish();
    else if ((kind === "choose" || kind === "try") && has(e, BTN)) finish();
    else if (kind === "sort" && has(e, "th")) finish();
    else if (kind === "point") finish();
  };
  const change = (e) => { if (e.isTrusted && kind === "try" && inside(e)) finish(); };
  let typed = 0;
  const input = (e) => {
    if (!e.isTrusted || !inside(e)) return;
    if (kind === "try" && e.target.type === "range") finish();
    if (kind === "type") { mine = true; clearTimeout(typed); if (String(e.target.value).trim().length >= 2) typed = setTimeout(() => { if (state !== "done") { set("done"); } }, 700); }
  };
  const wheel = (e) => { if (e.isTrusted && kind === "zoom" && inside(e)) finish(); };
  const pdown = (e) => { if (!e.isTrusted || !kind || !inside(e)) return; down = { x: e.clientX, y: e.clientY }; if (kind === "pick" && has(e, ".it, [role=option]")) setTimeout(finish, 60); };
  const move = (e) => {
    if (!e.isTrusted || !kind) return;
    if (kind === "zoom" && down && Math.abs(e.clientX - down.x) + Math.abs(e.clientY - down.y) > 18) finish();
    if (kind !== "point" || state !== "you") return;
    const b = cur()?.getBoundingClientRect();
    if (b && e.clientX >= b.left - 2 && e.clientX <= b.right + 2 && e.clientY >= b.top - 2 && e.clientY <= b.bottom + 2) { if (!hover) hover = setTimeout(finish, 550); } else { clearTimeout(hover); hover = 0; }
  };
  const up = () => { down = null; };
  const L = [["click", click], ["change", change], ["input", input], ["wheel", wheel], ["pointerdown", pdown], ["pointermove", move], ["pointerup", up]];
  for (const [n, f] of L) document.addEventListener(n, f, { capture: true, passive: true });

  // ---------- the light follows it
  const loop = () => {
    const e = el?.isConnected ? el : null;
    if (e) { const r = e.getBoundingClientRect(), k = [r.left, r.top, r.width, r.height].map(Math.round).join(); if (k !== last) { last = k; onBox(r.width > 1 ? { x: r.left, y: r.top, w: r.width, h: r.height } : null); } }
    else if (last) { last = ""; onBox(null); }
    if (!e && el && state !== "done") { const n = find(); if (n) el = n; }
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);

  (async () => {
    for (let k = 0; on; k++) { // look for it; once it is called missing, keep looking quietly
      el = el0?.isConnected ? el0 : find();
      if (el) break;
      if (k === 40) set("missing");
      await wait(k < 40 ? 170 : 600);
    }
    if (!on) return;
    const r0 = el.getBoundingClientRect();
    el.style.scrollMarginTop = "96px"; // clear of the bar that stays at the top of the page
    if (r0.top < 110 || r0.bottom > innerHeight - 40) el.scrollIntoView({ block: r0.height > innerHeight * 0.6 ? "start" : "center", behavior: calm ? "auto" : "smooth" });
    await wait(calm ? 30 : 420);
    if (!on || !cur()) return;
    kind = kindOf(el, act);
    if (kind === "type" && !el.matches("input, textarea") && !el.querySelector("input, textarea")) kind = "point";
    if (kind === "try") remember();
    if (show || solo) { set("show"); if (!solo) await pause(calm ? 60 : 700); if (on && !mine) await demo(); }
    if (!on || state === "done" || (mine && kind !== "type")) return;
    if (solo) { set("done"); return; }
    if (!mine) { const e = cur(); if (e?.isConnected) await hand(e, false); }
    if (on && state !== "done") set("you");
  })();

  return () => {
    on = false; cancelAnimationFrame(raf); clearTimeout(hover); clearTimeout(typed);
    const a = document.activeElement; if (kind === "type" && a && cur()?.contains(a)) a.blur(); // its list would lie over the next step
    for (const [n, f] of L) document.removeEventListener(n, f, { capture: true });
    void busy;
  };
}
/** What the person is asked to do, in words. */
export function askFor(kind, label, words, part) {
  const l = label && label.length < 34 ? ` "${label}"` : "";
  const touch = typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches;
  return { click: `Press${l || " it"}.`, toggle: `Press${l || " it"}.`, pick: `Press${l || " it"}.`, choose: "Press any one of these.", type: words ? `Type ${words} in the box.` : "Type something in the box.", try: { slider: "Drag the slider.", tick: "Tick or untick it.", list: "Choose something else from the list." }[part] || "Pick any other one.", sort: "Press any column heading.", zoom: touch ? "Drag the chart." : "Scroll over the chart, or drag it.", point: touch ? "Tap it." : "Move your mouse over it." }[kind] || "Try it.";
}
