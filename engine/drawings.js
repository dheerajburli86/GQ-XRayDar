// Chart drawing geometry (owner's additional feature list, item 2): Fibonacci retracement,
// extension, fan, arcs and time zones, Andrews pitchfork (standard, Schiff, modified Schiff),
// Gann fan and grid, risk / reward box and the price / percent / bar range measure.
// Points are {i, price} in bar-index space (i = candle number); the chart turns i into a date.
// Every function returns { lines: [{pts:[[i, price], ...], color, title, dash}], levels:
// [{price, color, title}], marks: [{i, text}], info } and never draws past `last` (the last bar):
// lines that run "to the right" stop at the latest candle.

export const FIB_RETRACE = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
export const FIB_EXT = [0.618, 1, 1.272, 1.618, 2, 2.618];
export const FIB_FAN = [0.382, 0.5, 0.618];
export const FIB_TIME = [1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144];
export const GANN = [[1, 8], [1, 4], [1, 3], [1, 2], [1, 1], [2, 1], [3, 1], [4, 1], [8, 1]]; // time x price

const C = { fib: "#38bdf8", ext: "#a78bfa", fork: "#f59e0b", gann: "#22c55e", rr: { stop: "#dc2626", target: "#16a34a", entry: "#e5e7eb" }, measure: "#facc15" };
const pct = (x) => `${(x * 100).toFixed(1)}%`;

/** A ray from p through q, cut at bar `last`. */
function ray(p, q, last) {
  if (q.i === p.i) return [[p.i, p.price], [q.i, q.price]];
  const slope = (q.price - p.price) / (q.i - p.i);
  const end = Math.max(q.i, last);
  return [[p.i, p.price], [end, p.price + slope * (end - p.i)]];
}

export function geometry(dw, last) {
  const out = { lines: [], levels: [], marks: [], info: null };
  const [a, b, c] = [dw.a, dw.b, dw.c];
  const right = Math.max(last, a?.i ?? 0, b?.i ?? 0);
  switch (dw.type) {
    case "fib": { // retracement of the move a -> b
      const r = b.price - a.price;
      for (const k of FIB_RETRACE) { const p = b.price - k * r; out.lines.push({ pts: [[Math.min(a.i, b.i), p], [right, p]], color: C.fib, title: `${pct(k)} ${p.toFixed(2)}`, dash: k !== 0 && k !== 1 }); }
      out.info = `Retracement of ${a.price.toFixed(2)} → ${b.price.toFixed(2)}`;
      break;
    }
    case "fibext": { // extension of a -> b projected from c
      if (!c) break;
      const r = b.price - a.price;
      for (const k of FIB_EXT) { const p = c.price + k * r; out.lines.push({ pts: [[c.i, p], [right, p]], color: C.ext, title: `${pct(k)} ${p.toFixed(2)}`, dash: true }); }
      out.lines.push({ pts: [[a.i, a.price], [b.i, b.price], [c.i, c.price]], color: C.ext });
      out.info = `Extension of ${a.price.toFixed(2)} → ${b.price.toFixed(2)} from ${c.price.toFixed(2)}`;
      break;
    }
    case "fibfan": {
      const r = b.price - a.price;
      for (const k of FIB_FAN) out.lines.push({ pts: ray(a, { i: b.i, price: b.price - k * r }, last), color: C.fib, title: pct(k), dash: true });
      out.lines.push({ pts: [[a.i, a.price], [b.i, b.price]], color: C.fib });
      break;
    }
    case "fibarc": { // arcs around b with radii = fib x |a-b|, drawn in bar / price units scaled by the move
      const di = b.i - a.i, dp = b.price - a.price;
      if (!di) break;
      for (const k of [0.382, 0.5, 0.618]) {
        const pts = [];
        for (let s = 0; s <= 24; s++) {
          const th = (Math.PI * s) / 24; // half circle on the far side of b
          const x = b.i + Math.sign(di) * Math.sin(th) * k * Math.abs(di);
          const y = b.price - Math.sign(dp || 1) * Math.cos(th) * k * Math.abs(dp);
          if (x <= right + 0.001) pts.push([x, y]);
        }
        if (pts.length > 1) out.lines.push({ pts: pts.map(([x, y]) => [Math.round(x), y]).filter((p, j, all) => j === 0 || p[0] !== all[j - 1][0]), color: C.fib, title: pct(k) });
      }
      break;
    }
    case "fibtime": { // time zones: Fibonacci counts of the a -> b bar distance from a
      const unit = Math.max(1, Math.abs(b.i - a.i));
      for (const k of FIB_TIME) { const i = a.i + k * unit; if (i <= last) out.marks.push({ i, text: `TZ ${k}` }); }
      break;
    }
    case "pitchfork": case "schiff": case "modschiff": {
      if (!c) break;
      // handle: a (standard), a moved halfway to b in price (Schiff), or halfway in both (modified)
      const h = dw.type === "pitchfork" ? a : dw.type === "schiff" ? { i: a.i, price: (a.price + b.price) / 2 } : { i: (a.i + b.i) / 2, price: (a.price + b.price) / 2 };
      const mid = { i: (b.i + c.i) / 2, price: (b.price + c.price) / 2 };
      const slope = mid.i === h.i ? 0 : (mid.price - h.price) / (mid.i - h.i);
      const at = (p0, i) => p0.price + slope * (i - p0.i);
      out.lines.push({ pts: [[Math.round(h.i), h.price], [right, at(h, right)]], color: C.fork, title: "median" });
      for (const p of [b, c]) out.lines.push({ pts: [[p.i, p.price], [right, at(p, right)]], color: C.fork, dash: true });
      out.lines.push({ pts: [[b.i, b.price], [c.i, c.price]], color: C.fork, dash: true });
      break;
    }
    case "gannfan": { // a = origin; b sets the 1x1 (one price unit per bar)
      const unit = b.i === a.i ? 0 : (b.price - a.price) / (b.i - a.i);
      // t x p: t bars for p price units, so the slope is p / t times the 1x1
      for (const [t, p] of GANN) out.lines.push({ pts: ray(a, { i: a.i + t, price: a.price + unit * p }, last), color: C.gann, title: `${t}x${p}`, dash: !(t === 1 && p === 1) });
      break;
    }
    case "ganngrid": { // 1x1 lines up and down from every multiple of the a -> b span
      const span = Math.max(1, Math.abs(b.i - a.i)), unit = (b.price - a.price) / (b.i - a.i || 1);
      for (let k = 0; a.i + k * span <= last && k < 30; k++) {
        const o = { i: a.i + k * span, price: a.price };
        out.lines.push({ pts: ray(o, { i: o.i + 1, price: o.price + Math.abs(unit) }, last), color: C.gann, dash: true });
        out.lines.push({ pts: ray(o, { i: o.i + 1, price: o.price - Math.abs(unit) }, last), color: C.gann, dash: true });
      }
      break;
    }
    case "rr": { // a = entry, b = stop, c = target
      if (!c) break;
      const risk = Math.abs(a.price - b.price), reward = Math.abs(c.price - a.price);
      const x0 = a.i, x1 = right;
      out.lines.push({ pts: [[x0, a.price], [x1, a.price]], color: C.rr.entry, title: `entry ${a.price.toFixed(2)}` });
      out.lines.push({ pts: [[x0, b.price], [x1, b.price]], color: C.rr.stop, title: `stop ${b.price.toFixed(2)} (${pct(-risk / a.price)})` });
      out.lines.push({ pts: [[x0, c.price], [x1, c.price]], color: C.rr.target, title: `target ${c.price.toFixed(2)} (${pct(reward / a.price)})` });
      out.info = `Reward / risk ${risk > 0 ? (reward / risk).toFixed(2) : "—"} : 1 · risk ${risk.toFixed(2)} · reward ${reward.toFixed(2)}`;
      break;
    }
    case "measure": {
      const d = b.price - a.price;
      out.lines.push({ pts: [[a.i, a.price], [b.i, b.price]], color: C.measure, dash: true });
      out.marks.push({ i: b.i, text: `${d >= 0 ? "+" : ""}${d.toFixed(2)} (${pct(d / a.price)}) · ${Math.abs(b.i - a.i)} bars` });
      out.info = `${d >= 0 ? "+" : ""}${d.toFixed(2)} (${pct(d / a.price)}) over ${Math.abs(b.i - a.i)} bars`;
      break;
    }
    default: break;
  }
  return out;
}

/**
 * Return and CAGR between two points on the chart (owner's list 43, 17 Dec 2026).
 * bars = { time: ISO dates, close }. Each point snaps to the close of the bar on (or just before) its date, so the figures are
 * real closes, not wherever the click landed. Either order of the two points works. CAGR = (end / start)^(365.25 / days) - 1;
 * under 30 calendar days it is only an annualised figure and says so (`short`).
 */
export function measureStats(bars, dw) {
  const t = bars?.time, c = bars?.close;
  if (!t?.length || !dw?.a?.time || !dw?.b?.time) return null;
  const at = (time) => { let k = -1; for (let i = 0; i < t.length; i++) { if (t[i] <= time) k = i; else break; } return k < 0 ? 0 : k; };
  let i = at(dw.a.time), j = at(dw.b.time);
  if (i > j) [i, j] = [j, i];
  const p0 = c[i], p1 = c[j];
  if (!Number.isFinite(p0) || !Number.isFinite(p1) || p0 <= 0) return null;
  const days = Math.round((Date.parse(t[j]) - Date.parse(t[i])) / 86400000);
  const total = p1 / p0 - 1;
  const cagr = days > 0 && p1 > 0 ? Math.pow(p1 / p0, 365.25 / days) - 1 : null;
  return { startDate: t[i], endDate: t[j], startPrice: p0, endPrice: p1, change: p1 - p0, totalReturn: total, cagr, days, years: days / 365.25, bars: j - i, short: days > 0 && days < 30, startIndex: i, endIndex: j };
}

/** One-line reading of measureStats for the chart label and the notes. */
export function measureText(m) {
  if (!m) return "";
  const sg = (x) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(2)}%`;
  return `${m.startDate} ${m.startPrice.toFixed(2)} → ${m.endDate} ${m.endPrice.toFixed(2)} · total return ${sg(m.totalReturn)} · CAGR ${m.cagr == null ? "—" : sg(m.cagr)}${m.short ? " (window under 30 days: annualised, read with care)" : ""} · ${m.days} days`;
}

/** Price levels a drawing defines on the latest bar (used to set alerts from a drawing). */
export function alertLevels(dw, last) {
  if (dw.type === "hline") return [{ price: dw.a.price, label: "horizontal line" }];
  const g = geometry(dw, last);
  if (["fib", "fibext", "rr"].includes(dw.type)) return g.lines.filter((l) => l.pts.length === 2 && l.pts[0][1] === l.pts[1][1]).map((l) => ({ price: l.pts[0][1], label: l.title }));
  return [];
}

/** Clicks each drawing type needs. */
export const DRAW_TOOLS = [
  { value: "trend", label: "Trend line", clicks: 2 }, { value: "hline", label: "Horizontal", clicks: 1 }, { value: "channel", label: "Channel", clicks: 3 },
  { value: "fib", label: "Fib retracement", clicks: 2 }, { value: "fibext", label: "Fib extension", clicks: 3 }, { value: "fibfan", label: "Fib fan", clicks: 2 },
  { value: "fibarc", label: "Fib arcs", clicks: 2 }, { value: "fibtime", label: "Fib time zones", clicks: 2 },
  { value: "pitchfork", label: "Pitchfork", clicks: 3 }, { value: "schiff", label: "Schiff pitchfork", clicks: 3 }, { value: "modschiff", label: "Modified Schiff", clicks: 3 },
  { value: "gannfan", label: "Gann fan", clicks: 2 }, { value: "ganngrid", label: "Gann grid", clicks: 2 },
  { value: "rr", label: "Risk / reward", clicks: 3 }, { value: "measure", label: "Measure return and CAGR", clicks: 2 }, { value: "note", label: "Note", clicks: 1 }, { value: "callout", label: "Callout (text box)", clicks: 1 },
  { value: "rect", label: "Box (shaded)", clicks: 2 }, { value: "ellipse", label: "Ellipse (shaded)", clicks: 2 }, { value: "arrow", label: "Arrow", clicks: 2 }, { value: "timeband", label: "Vertical band (period)", clicks: 2 },
  { value: "avwap", label: "Anchored VWAP", clicks: 1 }, { value: "avp", label: "Anchored volume profile", clicks: 1 },
];

/** Annotation types: drawn by the chart lab as an overlay in screen pixels, not as chart lines. */
export const ANNOTATIONS = ["rect", "ellipse", "arrow", "timeband"];

/** A CSS colour the viewer typed, or the fallback. Only names and hex are accepted (the value ends up in an attribute). */
export function safeColor(c, fallback) {
  const t = String(c ?? "").trim();
  return /^#[0-9a-fA-F]{3,8}$/.test(t) || /^[a-zA-Z]{3,20}$/.test(t) ? t : fallback;
}

/** Shading as a 0..1 opacity from what a viewer typed (0-100 %, or a fraction). */
export function shade(v, fallback = 0.25) {
  const n = parseFloat(String(v ?? "").replace("%", ""));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(1, Math.max(0, n > 1 ? n / 100 : n));
}

/**
 * Screen shape of an annotation. `x(time)` and `y(price)` give pixels (or null when off-screen / unknown).
 * Returns null when a corner cannot be placed. Box, ellipse and band are normalised so either corner order works.
 */
export function annotationShape(d, x, y) {
  const ax = x(d.a?.time), bx = x(d.b?.time), ay = y(d.a?.price), by = y(d.b?.price);
  if (ax == null || bx == null) return null;
  const color = safeColor(d.color, "#16a34a"), fill = safeColor(d.fill, color), op = shade(d.opacity);
  if (d.type === "timeband") return { kind: "band", x: Math.min(ax, bx), w: Math.abs(bx - ax), fill, op, color, text: d.text || "" };
  if (ay == null || by == null) return null;
  if (d.type === "rect") return { kind: "rect", x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax), h: Math.abs(by - ay), color, fill, op, text: d.text || "" };
  if (d.type === "ellipse") return { kind: "ellipse", cx: (ax + bx) / 2, cy: (ay + by) / 2, rx: Math.abs(bx - ax) / 2, ry: Math.abs(by - ay) / 2, color, fill, op, text: d.text || "" };
  if (d.type === "arrow") {
    const width = Math.min(8, Math.max(1, Number(d.width) || 2)), ang = Math.atan2(by - ay, bx - ax), L = 9 + width * 2, sp = Math.PI / 7;
    const head = [[bx, by], [bx - L * Math.cos(ang - sp), by - L * Math.sin(ang - sp)], [bx - L * Math.cos(ang + sp), by - L * Math.sin(ang + sp)]];
    return { kind: "arrow", x1: ax, y1: ay, x2: bx, y2: by, head, width, color, text: d.text || "" };
  }
  return null;
}
