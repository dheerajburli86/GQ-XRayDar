// GRIR chart renderer (canvas 2D). Draws ONE GRIR chart: Price moving averages + RSI 14 averages, "Averages Only" (no raw
// candles, no raw RSI line), full history, 818 px wide. The Weekly chart also gets the annotation layer (spec section 4).
// Works on any 2D context (browser canvas or @napi-rs/canvas on the server), so every GRIR picture comes from this file.
import { aggregate, rsi, emaStrict } from "./indicators.js";
import { MMA_SHORT, MMA_LONG } from "./analyst.js";
import { barIndexAt, GRIR_COLOURS } from "./grir.js";

export const GRIR_W = 818;
export const GRIR_H_ANNOTATED = 868;
export const GRIR_H_CLEAN = 520;
export const GRIR_H_RSC = 348;
const G0 = { x0: 4, x1: 776, pTop: 48, pBot: 324, rTop: 334, rBot: 488, axisY: 503, band: 516 };
// the compact pane (RSC charts): same look, shorter panels
const GC = { x0: 4, x1: 776, pTop: 44, pBot: 212, rTop: 222, rBot: 322, axisY: 337, band: 346 };
export const GRIR_GEOMETRY = G0;
const BIG_LABEL = 35.6; // THE IPT label: DejaVu Sans Bold, measured to the approved Coforge label (5,144)-(371,199)
export const ROCKET = { w: 28.5, gap: 6 }; // one rocket icon's advance, and the gap before a run of them
const BOX = { font: 19, border: 3, padX: 8, padY: 3, lh: 19, lhStar: 19, lhBig: 30, starScale: 1.35, big: 27 };
const C = { bg: "#000000", head: "#ececec", sub: "#9a9a9a", yellow: "#FFD400", red: "#FF2A2A", grid: "#3a3a3a", level: "#8a8a8a", axis: "#b5b5b5" };
const TF_NAME = { D: "Daily", W: "Weekly", M: "Monthly", Q: "Quarterly", H: "Half-yearly", HY: "Half-yearly", Y: "Yearly" };
const TF_SHORT = { W: "W", M: "M", Q: "Q", H: "HY", HY: "HY", Y: "Y" };
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dmy = (d) => (d ? `${d.slice(8, 10)}-${MON[+d.slice(5, 7) - 1]}-${d.slice(0, 4)}` : "");
const fmtP = (v) => (!Number.isFinite(v) ? "—" : v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

/** The numbers one chart is drawn from (aggregated candles, the 12 price EMAs, RSI 14 and its 12 EMAs). */
export function grirSeries(daily, tf, { asOf = null, rsiPeriod = 14 } = {}) {
  let b = daily;
  if (asOf) {
    let k = b.time.length; while (k > 0 && b.time[k - 1] > asOf) k--;
    const cut = (a) => (Array.isArray(a) ? a.slice(0, k) : a);
    b = { ...b, time: cut(b.time), open: cut(b.open), high: cut(b.high), low: cut(b.low), close: cut(b.close), volume: cut(b.volume) };
  }
  const t = tf === "HY" ? "H" : tf;
  const agg = aggregate({ ...b, volume: b.volume || b.close.map(() => 0) }, t);
  const r = rsi(agg.close, rsiPeriod, "house");
  const lines = (base) => [...MMA_LONG.map((p) => ({ p, g: "long", v: emaStrict(base, p) })), ...MMA_SHORT.map((p) => ({ p, g: "short", v: emaStrict(base, p) }))];
  return { tf: t, agg, price: lines(agg.close), rsi: lines(r), rsiRaw: r };
}

/** n ticks equally spaced in log space, rounded to 2 significant figures (the reference axes: 10K 4000 1600 600 200 80 30 13 5.50). */
function evenLogTicks(lo, hi, n) {
  const a = Math.log(hi), b = Math.log(lo), out = [];
  for (let i = 0; i < n; i++) { const v = Math.exp(a - ((a - b) * (i + 0.3)) / n); out.push(+v.toPrecision(2)); }
  return [...new Set(out)];
}
const axisLabel = (v) => (v >= 100000 ? `${+(v / 100000).toFixed(1)}L` : v >= 10000 ? `${+(v / 1000).toFixed(1)}K` : v >= 100 ? String(Math.round(v)) : v >= 10 ? String(Math.round(v)) : v.toFixed(2));

/**
 * Draw one chart. opts: { tf, symbol, name, asOf, fonts: {text, star}, annotate: boxes from engine/grir.js boxContents
 * (Weekly only), marks: { iptDate, rbpStrongDate, ipots: [{filed, ...}] } }. The canvas must be GRIR_W wide and
 * GRIR_H_ANNOTATED (annotated) or GRIR_H_CLEAN high. Returns { placed: {box: [x0,y0,x1,y1]}, iptBar, ... } for audits.
 */
export function drawGrirChart(ctx, series, opts = {}) {
  const fonts = { text: "Asap Condensed", star: "DejaVu Sans", mono: "DejaVu Sans Mono", ...(opts.fonts || {}) };
  const G = opts.compact ? GC : G0;
  const H = opts.compact ? GRIR_H_RSC : opts.annotate ? GRIR_H_ANNOTATED : GRIR_H_CLEAN;
  ctx.save();
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, GRIR_W, H);
  const { agg } = series, n = agg.time.length;
  const tfName = TF_NAME[opts.tf || series.tf] || series.tf;
  // ---- header (like the RSIMMA screen) ----
  ctx.textBaseline = "alphabetic";
  ctx.font = `bold 12px ${fonts.text}`; ctx.fillStyle = C.head;
  ctx.fillText(opts.rscSeries ? `${opts.symbol || ""} · ${opts.name || opts.symbol || ""} · RSCMMA` : `${opts.symbol || ""} · ${opts.name || opts.symbol || ""} · RSIMMA`, 6, 14);
  ctx.font = `11px ${fonts.text}`; ctx.fillStyle = C.sub;
  ctx.fillText(`${tfName} | ${tfName} · ${opts.rscSeries ? `RSC = price ÷ ${opts.rscOf || "index"}` : "RSI 14"} · data to ${dmy(agg.time[n - 1])} · GQ XRayDar · Averages only`, 6, 28);
  if (n) {
    const i = n - 1, chg = i > 0 && agg.close[i - 1] ? (agg.close[i] / agg.close[i - 1] - 1) * 100 : null;
    ctx.fillStyle = C.head;
    ctx.fillText(`${tfName}  ${fmtP(agg.open[i])}  ${fmtP(agg.high[i])}  ${fmtP(agg.low[i])}  ${fmtP(agg.close[i])}  | ${chg == null ? "" : `${chg >= 0 ? "+" : ""}${chg.toFixed(2)}%`} | ${dmy(agg.time[i])}`, 6, 42);
  }
  const step = (G.x1 - G.x0) / Math.max(1, n), x = (i) => G.x0 + step * (i + 0.5);
  // ---- price panel (log) ----
  let lo = Infinity, hi = -Infinity;
  for (const l of series.price) for (const v of l.v) if (v > 0) { if (v < lo) lo = v; if (v > hi) hi = v; }
  if (!Number.isFinite(lo)) for (const v of agg.close) if (v > 0) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  if (!Number.isFinite(lo)) { lo = 1; hi = 10; }
  if (hi / lo < 1.05) { lo /= 1.03; hi *= 1.03; }
  const pad = (Math.log(hi) - Math.log(lo)) * 0.04;
  const llo = Math.log(lo) - pad, lhi = Math.log(hi) + pad;
  const yP = (v) => G.pBot - ((Math.log(v) - llo) / (lhi - llo)) * (G.pBot - G.pTop);
  ctx.font = `10px ${fonts.text}`; ctx.fillStyle = C.axis; ctx.textAlign = "left";
  for (const t of evenLogTicks(Math.exp(llo), Math.exp(lhi), 9)) { const y = yP(t); if (y > G.pTop + 4 && y < G.pBot - 2) ctx.fillText(axisLabel(t), G.x1 + 6, y + 3); }
  ctx.font = `10px ${fonts.text}`; ctx.fillStyle = C.sub; ctx.fillText("Price", 6, G.pTop + 10);
  const line = (vals, y, colour, w) => {
    ctx.beginPath(); let on = false;
    for (let i = 0; i < n; i++) { const v = vals[i]; if (v == null || !(Number.isFinite(v))) { on = false; continue; } const yy = y(v); if (!Number.isFinite(yy)) { on = false; continue; } if (on) ctx.lineTo(x(i), yy); else { ctx.moveTo(x(i), yy); on = true; } }
    ctx.strokeStyle = colour; ctx.lineWidth = w; ctx.stroke();
  };
  ctx.save(); ctx.beginPath(); ctx.rect(G.x0, G.pTop, G.x1 - G.x0, G.pBot - G.pTop); ctx.clip();
  for (const l of series.price) line(l.v, (v) => (v > 0 ? yP(v) : NaN), l.g === "short" ? C.yellow : C.red, 1.2);
  ctx.restore();
  // ---- RSI panel (0-100, averages of RSI 14 only) ----
  ctx.strokeStyle = C.grid; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(G.x0, G.rTop - 5); ctx.lineTo(G.x1, G.rTop - 5); ctx.stroke();
  // RSI panel is on a log scale like every pane of the RSIMMA screens (reference: 5 ... 200, lines at 30 / 50 / 70)
  const lower = opts.rscSeries ? opts.rscSeries.price : series.rsi;   // RSCMMA screen: the lower pane is the RSC line with its own MMA ribbon (no RSI)
  let rlo = opts.rscSeries ? Infinity : 30, rhi = opts.rscSeries ? -Infinity : 70;
  for (const l of lower) for (const v of l.v) if (v > 0) { if (v < rlo) rlo = v; if (v > rhi) rhi = v; }
  if (!Number.isFinite(rlo)) { rlo = 1; rhi = 10; }
  const rpad = (Math.log(rhi) - Math.log(rlo)) * 0.06, rl0 = Math.log(rlo) - rpad, rl1 = Math.log(rhi) + rpad;
  const yR = (v) => G.rBot - ((Math.log(Math.max(v, 1e-6)) - rl0) / (rl1 - rl0)) * (G.rBot - G.rTop);
  ctx.font = `10px ${fonts.text}`; ctx.textAlign = "left";
  for (const t of evenLogTicks(Math.exp(rl0), Math.exp(rl1), 6)) { const y = yR(t); if (y > G.rTop + 3 && y < G.rBot - 2) { ctx.fillStyle = C.axis; ctx.fillText(axisLabel(t), G.x1 + 6, y + 3); } }
  for (const lv of opts.rscSeries ? [] : [30, 50, 70]) { ctx.strokeStyle = lv === 50 ? C.grid : C.level; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(G.x0, yR(lv)); ctx.lineTo(G.x1, yR(lv)); ctx.stroke(); }
  ctx.fillStyle = C.sub; ctx.fillText(opts.rscSeries ? `RSC vs ${opts.rscOf || "index"}` : `RSI 14${TF_SHORT[series.tf] || series.tf} of Close`, 6, G.rTop + 9);
  ctx.save(); ctx.beginPath(); ctx.rect(G.x0, G.rTop, G.x1 - G.x0, G.rBot - G.rTop); ctx.clip();
  for (const l of lower) line(l.v, yR, l.g === "short" ? C.yellow : C.red, 1.1);
  ctx.restore();
  // ---- time axis ----
  if (n) {
    const y0 = +agg.time[0].slice(0, 4), y1 = +agg.time[n - 1].slice(0, 4), span = y1 - y0 + 1;
    ctx.fillStyle = C.axis; ctx.font = `10px ${fonts.text}`; ctx.textAlign = "center";
    if (span >= 3) {
      const every = Math.max(1, Math.ceil(span / 9));
      let last = null;
      for (let i = 0; i < n; i++) { const yr = +agg.time[i].slice(0, 4); if (yr !== last && (yr - y0) % every === 0) { ctx.fillText(String(yr), Math.max(14, Math.min(G.x1 - 14, x(i))), G.axisY); last = yr; } else if (yr !== last) last = yr; }
    } else {
      const every = Math.max(1, Math.ceil(n / 9)); let lastM = null;
      for (let i = 0; i < n; i += 1) { const m = agg.time[i].slice(0, 7); if (m !== lastM && i % every === 0) { ctx.fillText(`${MON[+m.slice(5, 7) - 1]} ${m.slice(2, 4)}`, Math.max(18, Math.min(G.x1 - 18, x(i))), G.axisY); } lastM = m; }
    }
    ctx.textAlign = "left";
  }
  const out = { placed: {}, bars: n };
  if (opts.annotate) Object.assign(out, annotate(ctx, series, opts, { x, yP, fonts }));
  ctx.restore();
  return out;
}

// ---------------- annotation layer (Weekly only) ----------------
function segFont(seg, fonts) {
  if (seg.k === "star") return `bold ${Math.round(BOX.font * BOX.starScale * 100) / 100}px ${fonts.star}`;
  if (seg.k === "big") return `bold ${BOX.big}px ${fonts.text}`;
  return `bold ${BOX.font}px ${fonts.text}`;
}
const segW = (ctx, s) => (s.k === "rocket" ? ROCKET.gap + s.n * ROCKET.w : ctx.measureText(s.t).width);
/** A small vector rocket (so it looks the same on every machine, no emoji font needed): body, nose, fins, window, flame. */
function drawRocket(ctx, x, base) {
  const cx = x + 13.5, cy = base - 8;
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(Math.PI / 4);
  ctx.fillStyle = "#FF8C1A"; ctx.beginPath(); ctx.moveTo(-3, 9); ctx.lineTo(0, 15); ctx.lineTo(3, 9); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#E23B2E"; ctx.beginPath(); ctx.moveTo(-4, 4); ctx.lineTo(-9, 11); ctx.lineTo(-4, 9); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(4, 4); ctx.lineTo(9, 11); ctx.lineTo(4, 9); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#E9EDF2"; ctx.beginPath(); ctx.moveTo(0, -12); ctx.quadraticCurveTo(6, -5, 4.5, 9); ctx.lineTo(-4.5, 9); ctx.quadraticCurveTo(-6, -5, 0, -12); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#E23B2E"; ctx.beginPath(); ctx.moveTo(0, -12); ctx.quadraticCurveTo(3.5, -9, 4, -6); ctx.lineTo(-4, -6); ctx.quadraticCurveTo(-3.5, -9, 0, -12); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#3FA9F5"; ctx.beginPath(); ctx.arc(0, -1, 2.4, 0, 6.2832); ctx.fill();
  ctx.restore();
}
function lineMetrics(ctx, line, fonts, lh = BOX.lh) {
  let w = 0, h = lh;
  for (const s of line) { if (s.k === "rocket") { w += segW(ctx, s); h = Math.max(h, 24); continue; } ctx.font = segFont(s, fonts); w += ctx.measureText(s.t).width; if (s.k === "star") h = Math.max(h, BOX.lhStar, lh); if (s.k === "big") h = Math.max(h, BOX.lhBig); }
  return { w, h };
}
function drawLine(ctx, line, x, top, h, colour, fonts) {
  const base = top + h - Math.round(h * 0.22);
  for (const s of line) {
    if (s.k === "rocket") { x += ROCKET.gap; for (let i = 0; i < s.n; i++) { drawRocket(ctx, x, base + 3); x += ROCKET.w; } continue; }
    ctx.font = segFont(s, fonts);
    ctx.fillStyle = s.k === "star" ? GRIR_COLOURS.gold : s.c || colour;
    ctx.fillText(s.t, x, s.k === "star" ? base + 1 : base);
    x += ctx.measureText(s.t).width;
  }
}
/** Size of a box; columns = [[lines], [lines]] side by side, footer = lines under both. */
function measureBox(ctx, box, fonts, bigText = false) {
  const colGap = 26;
  if (bigText) {
    const s = box.lines[0][0]; ctx.font = `bold ${BIG_LABEL}px ${fonts.mono}`;
    return { w: Math.ceil(ctx.measureText(s.t).width + 2 * BOX.padX + 2 * BOX.border), h: 43 + 2 * BOX.padY + 2 * BOX.border };
  }
  const cols = box.columns || [box.lines];
  const cm = cols.map((ls) => ls.map((l) => lineMetrics(ctx, l, fonts, box.lh)));
  const cw = cm.map((ms) => Math.max(0, ...ms.map((m) => m.w)));
  const ch = cm.map((ms) => ms.reduce((a, m) => a + m.h, 0));
  const fm = (box.footer || []).map((l) => lineMetrics(ctx, l, fonts, box.lh));
  const inner = Math.max(cw.reduce((a, w) => a + w, 0) + colGap * (cols.length - 1), ...fm.map((m) => m.w));
  const innerH = Math.max(...ch) + (fm.length ? 4 + fm.reduce((a, m) => a + m.h, 0) : 0);
  return { w: Math.ceil(inner + 2 * BOX.padX + 2 * BOX.border), h: Math.ceil(innerH + 2 * BOX.padY + 2 * BOX.border), cm, cw, fm, colGap };
}
function drawBox(ctx, box, x0, y0, fonts, bigText = false) {
  const m = measureBox(ctx, box, fonts, bigText);
  ctx.fillStyle = "#000"; ctx.fillRect(x0, y0, m.w, m.h);
  ctx.strokeStyle = box.colour; ctx.lineWidth = BOX.border; ctx.strokeRect(x0 + BOX.border / 2, y0 + BOX.border / 2, m.w - BOX.border, m.h - BOX.border);
  const ix = x0 + BOX.border + BOX.padX, iy = y0 + BOX.border + BOX.padY;
  if (bigText) {
    ctx.font = `bold ${BIG_LABEL}px ${fonts.mono}`; ctx.fillStyle = box.colour; ctx.fillText(box.lines[0][0].t, ix, iy + 43 - 8);
  } else {
    const cols = box.columns || [box.lines];
    let cx = ix;
    cols.forEach((ls, c) => { let y = iy; ls.forEach((l, k) => { const h = m.cm[c][k].h; drawLine(ctx, l, cx, y, h, box.colour, fonts); y += h; }); cx += m.cw[c] + m.colGap; });
    if (m.fm.length) { let y = iy + Math.max(...m.cm.map((ms) => ms.reduce((a, q) => a + q.h, 0))) + 4; (box.footer || []).forEach((l, k) => { drawLine(ctx, l, ix, y, m.fm[k].h, box.colour, fonts); y += m.fm[k].h; }); }
  }
  return [x0, y0, x0 + m.w, y0 + m.h];
}
/**
 * The IPT details as a stand-alone panel (tight / rsc sheet layouts): the green THE IPT block, the IPOTS blocks, the
 * return block, TORD* and PFRF stacked in one column, scaled down if a block is wider than `w`. Returns { h, scale }.
 * Pass draw = false to measure only.
 */
export function drawIptPanel(ctx, boxes, fonts, w, draw = true) {
  const list = [boxes?.ipt, ...(boxes?.ipots || []), boxes?.ret, boxes?.tord, boxes?.pfrf].filter(Boolean);
  const gap = 12, ms = list.map((b) => measureBox(ctx, b, fonts));
  const maxW = Math.max(1, ...ms.map((m) => m.w)), sc = Math.min(1, w / maxW);
  const h = Math.ceil((ms.reduce((a, m) => a + m.h, 0) + gap * Math.max(0, list.length - 1)) * sc);
  if (draw) {
    ctx.save(); ctx.scale(sc, sc);
    let y = 0; list.forEach((b, i) => { drawBox(ctx, b, 0, y, fonts); y += ms[i].h + gap; });
    ctx.restore();
  }
  return { h, scale: sc };
}
function arrow(ctx, from, to, colour, width) {
  const [fx, fy] = from, [tx, ty] = to;
  ctx.strokeStyle = colour; ctx.fillStyle = colour; ctx.lineWidth = width;
  ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(tx, ty); ctx.stroke();
  const a = Math.atan2(ty - fy, tx - fx), L = 6 + width * 2;
  ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(tx - L * Math.cos(a - 0.4), ty - L * Math.sin(a - 0.4)); ctx.lineTo(tx - L * Math.cos(a + 0.4), ty - L * Math.sin(a + 0.4)); ctx.closePath(); ctx.fill();
}
/** First blank spot in the price panel for a w x h box, at least `clear` px from every drawn pixel, scanning from x0. */
export function findBlank(ctx, w, h, { x0, y0 = 50, x1 = G0.x1, y1 = G0.pBot, clear = 8 }) {
  const W = x1 - x0, H = y1 - y0;
  if (W < w || H < h) return null;
  const img = ctx.getImageData(x0, y0, W, H).data;
  // summed-area table of "drawn" pixels (anything not near-black)
  const S = new Int32Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) {
    let row = 0;
    for (let x = 0; x < W; x++) { const o = (y * W + x) * 4; if (img[o] + img[o + 1] + img[o + 2] > 60) row++; S[(y + 1) * (W + 1) + x + 1] = S[y * (W + 1) + x + 1] + row; }
  }
  const sum = (ax, ay, bx, by) => S[by * (W + 1) + bx] - S[ay * (W + 1) + bx] - S[by * (W + 1) + ax] + S[ay * (W + 1) + ax];
  for (let x = clear; x + w + clear <= W; x += 2) {
    for (let y = 0; y + h + clear <= H; y += 2) {
      if (sum(Math.max(0, x - clear), Math.max(0, y - clear), x + w + clear, y + h + clear) === 0) return { x: x0 + x, y: y0 + y };
    }
  }
  return null;
}
function annotate(ctx, series, opts, { x, yP, fonts }) {
  const boxes = opts.annotate, marks = opts.marks || {}, placed = {}, warnings = [];
  const agg = series.agg, short3 = series.price.find((l) => l.p === 3)?.v || agg.close;
  const pointAt = (date) => {
    const k = barIndexAt(agg, date, series.tf);
    if (k < 0) return null;
    const v = short3[k] ?? agg.close[k];
    return { k, x: x(k), y: Math.max(G0.pTop + 2, Math.min(G0.pBot - 2, yP(v))) };
  };
  // 4.3 positions. The band boxes are measured first, the arrows drawn, then the boxes on top: an arrow that passes
  // behind a box above it is hidden by that box's black fill, so no arrow ever crosses box text.
  if (boxes.tord) placed.tord = drawBox(ctx, boxes.tord, 5, 50, fonts);
  if (boxes.iptLabel) placed.iptLabel = drawBox(ctx, boxes.iptLabel, 5, placed.tord ? placed.tord[3] + 6 : 144, fonts, true);
  const at = {}; let y = G0.band;
  const put = (b) => { const m = measureBox(ctx, b, fonts); return [m.w, m.h]; };
  if (boxes.ipt) { const [w, h] = put(boxes.ipt); at.ipt = [3, y, 3 + w, y + h]; y += h + 6; }
  if (boxes.ret) { const [w, h] = put(boxes.ret); at.ret = [3, y, 3 + w, y + h]; y += h + 6; }
  at.ipots = []; let ix = 3, rowBottom = y;
  for (const b of boxes.ipots || []) {
    const [w, h] = put(b);
    if (ix + w > GRIR_W - 2 && at.ipots.length) { ix = 3; y = rowBottom + 6; }
    at.ipots.push([ix, y, ix + w, y + h]); ix += w + 10; rowBottom = Math.max(rowBottom, y + h);
  }
  if (rowBottom > GRIR_H_ANNOTATED) warnings.push("IPOTS labels run past the bottom of the Weekly chart");
  const from = (box) => [box[2] - 14, box[1] + 2];
  const iptP = pointAt(marks.iptDate), rbpP = pointAt(marks.rbpStrongDate);
  if (iptP && at.ipt) arrow(ctx, from(at.ipt), [iptP.x, iptP.y], GRIR_COLOURS.green, 3);
  else if (!iptP) warnings.push("THE IPT date is outside the price history: no IPT arrow");
  (boxes.ipots || []).forEach((b, i) => { const p = pointAt(b.filed); if (p && at.ipots[i]) arrow(ctx, from(at.ipots[i]), [p.x, p.y], GRIR_COLOURS.green, 2); });
  if (boxes.ipt) placed.ipt = drawBox(ctx, boxes.ipt, at.ipt[0], at.ipt[1], fonts);
  if (boxes.ret) placed.ret = drawBox(ctx, boxes.ret, at.ret[0], at.ret[1], fonts);
  placed.ipots = (boxes.ipots || []).map((b, i) => drawBox(ctx, b, at.ipots[i][0], at.ipots[i][1], fonts));
  if (rbpP) { ctx.fillStyle = GRIR_COLOURS.blue; ctx.beginPath(); ctx.arc(rbpP.x, rbpP.y, 4, 0, 6.2832); ctx.fill(); }
  if (rbpP) { ctx.font = `bold 11px ${fonts.text}`; ctx.fillStyle = GRIR_COLOURS.blue; ctx.textAlign = "right"; ctx.fillText("RBP Strong", Math.max(60, rbpP.x - 6), Math.max(G0.pTop + 10, rbpP.y - 8)); ctx.textAlign = "left"; }
  // PFRF: first blank area of the price panel right of the TORD box, 8 px clear of every drawn pixel (lines, arrows, boxes)
  if (boxes.pfrf) {
    const tryBox = (b) => { const m = measureBox(ctx, b, fonts); const p = findBlank(ctx, m.w, m.h, { x0: (placed.tord ? placed.tord[2] : 5) + 6 }); return p ? drawBox(ctx, b, p.x, p.y, fonts) : null; };
    let p = tryBox(boxes.pfrf);
    if (!p && boxes.pfrf.lines.length > (boxes.pfrf.optionalFrom || 99)) p = tryBox({ ...boxes.pfrf, lines: boxes.pfrf.lines.slice(0, boxes.pfrf.optionalFrom) });
    if (!p) { warnings.push("no blank area in the price panel for the PFRF box; placed under THE IPT label"); p = drawBox(ctx, boxes.pfrf, 5, (placed.iptLabel || placed.tord || [0, 0, 0, 200])[3] + 6, fonts); }
    placed.pfrf = p;
  }
  if (boxes.tord) { ctx.font = `bold 11px ${fonts.text}`; ctx.fillStyle = GRIR_COLOURS.lavender; ctx.textAlign = "right"; ctx.fillText("* TORD* basis: 30% CAGR 5-year target (3.71293 × IPT price)", GRIR_W - 6, GRIR_H_ANNOTATED - 6); ctx.textAlign = "left"; }
  return { placed, iptBar: iptP?.k ?? null, warnings };
}
