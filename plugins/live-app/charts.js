// The lines XRDinvesting draws: a big one to touch and a small one beside a stock. Plain SVG; the figures come from the server.
const NS = "http://www.w3.org/2000/svg", svg = (tag, a) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); return e; };
const el = (cls, text) => { const e = document.createElement("span"); e.className = cls; if (text != null) e.textContent = text; return e; };
const path = (v, w, h, lo, hi, pad) => v.map((y, i) => `${i ? "L" : "M"}${((i * w) / Math.max(1, v.length - 1)).toFixed(1)} ${(pad + (1 - (y - lo) / (hi - lo || 1)) * (h - 2 * pad)).toFixed(1)}`).join("");

/** One month of closes, as wide as a word. */
export function spark(v) {
  const l = (v || []).filter((x) => x != null), up = l.length ? l.at(-1) - l[0] : 0, s = svg("svg", { viewBox: "0 0 72 26", width: 72, height: 26, class: `spark ${up > 0 ? "up" : up < 0 ? "down" : ""}`, "aria-hidden": "true" }); if (l.length < 3) return s;
  s.append(svg("path", { d: path(l, 72, 26, Math.min(...l), Math.max(...l), 3), fill: "none", stroke: "currentColor", "stroke-width": 1.6, "stroke-linejoin": "round", "stroke-linecap": "round" })); return s;
}
/** dates, vals: the whole span shown. base: the level the line is measured against (dashed). read(i | null): told which point is under the finger. */
export function bigLine({ dates, vals, base, other, label, read, dateText }) { // other: a second line on the same scale (the index it is measured against)
  const W = 600, H = 200, box = document.createElement("div"), up = vals.at(-1) - (base ?? vals[0]); box.className = `chart ${up > 0 ? "up" : up < 0 ? "down" : ""}`; box.setAttribute("role", "img"); box.setAttribute("aria-label", label); box.tabIndex = 0;
  const all = [...vals, ...(base == null ? [] : [base]), ...(other || [])], lo = Math.min(...all), hi = Math.max(...all), d = path(vals, W, H, lo, hi, 10), s = svg("svg", { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: "none", "aria-hidden": "true" }), yOf = (v) => 10 + (1 - (v - lo) / (hi - lo || 1)) * (H - 20);
  s.append(svg("path", { d: `${d}L${W} ${H}L0 ${H}Z`, fill: "currentColor", class: "area" })); if (base != null) s.append(svg("path", { d: `M0 ${yOf(base)}H${W}`, class: "base", fill: "none", "vector-effect": "non-scaling-stroke" }));
  if (other) s.append(svg("path", { d: path(other, W, H, lo, hi, 10), class: "other", fill: "none", "stroke-linejoin": "round", "vector-effect": "non-scaling-stroke" }));
  s.append(svg("path", { d, fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linejoin": "round", "vector-effect": "non-scaling-stroke" }));
  const plot = document.createElement("div"); plot.className = "plot"; const cur = el("cur"), pin = el("pin"); cur.hidden = pin.hidden = true; plot.append(s, cur, pin); box.append(plot); let at = null;
  const show = (i) => { at = i; cur.hidden = pin.hidden = i == null; if (i != null) { const x = `${(i * 100) / Math.max(1, vals.length - 1)}%`; cur.style.left = pin.style.left = x; pin.style.top = `${(yOf(vals[i]) * 100) / H}%`; } read(i); };
  const from = (e) => { const r = plot.getBoundingClientRect(); show(Math.max(0, Math.min(vals.length - 1, Math.round(((e.clientX - r.left) / r.width) * (vals.length - 1))))); };
  plot.addEventListener("pointermove", from); plot.addEventListener("pointerdown", from); for (const n of ["pointerleave", "pointercancel"]) plot.addEventListener(n, () => show(null)); plot.addEventListener("pointerup", (e) => { if (e.pointerType !== "mouse") show(null); });
  box.addEventListener("keydown", (e) => { const k = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (k) { e.preventDefault(); show(Math.max(0, Math.min(vals.length - 1, (at ?? vals.length - 1) + k))); } else if (e.key === "Escape" && at != null) { e.stopPropagation(); show(null); } }); box.addEventListener("blur", () => show(null));
  const foot = document.createElement("div"); foot.className = "ends"; foot.append(el("", dateText(dates[0])), el("", dateText(dates.at(-1)))); box.append(foot); return box;
}
/** Where a price stands between a low and a high. */
export function rangeBar(lo, hi, v) { const b = document.createElement("div"); b.className = "range"; const i = el("mark"); i.style.left = `${Math.max(0, Math.min(100, ((v - lo) / (hi - lo || 1)) * 100))}%`; b.append(i); b.setAttribute("aria-hidden", "true"); return b; }
