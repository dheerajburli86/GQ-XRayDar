// Chart transforms on column bars {time[], open[], high[], low[], close[], volume[]}:
// Heikin-Ashi candles, support / resistance levels, Renko, Kagi, Point & Figure
// and the volume profile. Descriptive only: these show where the series has
// traded and turned, never a forecast.

export function heikinAshi(b) {
  const n = b.time.length, out = { time: b.time, open: new Array(n), high: new Array(n), low: new Array(n), close: new Array(n), volume: b.volume };
  for (let i = 0; i < n; i++) {
    const c = (b.open[i] + b.high[i] + b.low[i] + b.close[i]) / 4;
    const o = i === 0 ? (b.open[i] + b.close[i]) / 2 : (out.open[i - 1] + out.close[i - 1]) / 2;
    out.open[i] = o; out.close[i] = c; out.high[i] = Math.max(b.high[i], o, c); out.low[i] = Math.min(b.low[i], o, c);
  }
  return out;
}

/** Swing-pivot levels clustered within tolPct; strength = number of pivots in a level. */
export function supportResistance(b, { win = 5, tolPct = 1.5, lookback = 300, max = 3 } = {}) {
  const n = b.time.length;
  if (n < win * 2 + 3) return [];
  const piv = [];
  for (let i = Math.max(win, n - lookback); i < n - win; i++) {
    let isH = true, isL = true;
    for (let j = i - win; j <= i + win; j++) { if (j === i) continue; if (b.high[j] >= b.high[i]) isH = false; if (b.low[j] <= b.low[i]) isL = false; }
    if (isH) piv.push({ price: b.high[i], time: b.time[i] });
    if (isL) piv.push({ price: b.low[i], time: b.time[i] });
  }
  piv.sort((x, y) => x.price - y.price);
  const cl = [];
  for (const p of piv) { const c = cl[cl.length - 1]; if (c && ((p.price - c.lo) / c.lo) * 100 <= tolPct) { c.pts.push(p); } else cl.push({ lo: p.price, pts: [p] }); }
  const last = b.close[n - 1];
  const lv = cl.filter((c) => c.pts.length >= 2).map((c) => ({ price: c.pts.reduce((s, p) => s + p.price, 0) / c.pts.length, touches: c.pts.length, last: c.pts.reduce((m, p) => (p.time > m ? p.time : m), "") }));
  const sup = lv.filter((l) => l.price < last).sort((a, c) => c.touches - a.touches || c.price - a.price).slice(0, max).map((l) => ({ ...l, kind: "support" }));
  const res = lv.filter((l) => l.price >= last).sort((a, c) => c.touches - a.touches || a.price - c.price).slice(0, max).map((l) => ({ ...l, kind: "resistance" }));
  return [...res, ...sup];
}

/** Brick size default: 14-period ATR-ish = median absolute daily move x 2, rounded. */
export function defaultBox(b) {
  const moves = [];
  for (let i = Math.max(1, b.close.length - 250); i < b.close.length; i++) moves.push(Math.abs(b.close[i] - b.close[i - 1]));
  moves.sort((x, y) => x - y);
  const m = moves[Math.floor(moves.length / 2)] || b.close[b.close.length - 1] * 0.01;
  const raw = m * 2, mag = 10 ** Math.floor(Math.log10(raw));
  return Math.max(mag, Math.round(raw / mag) * mag);
}

/** Renko on closes: a brick each time price moves a full box beyond the last brick;
 *  a reversal needs a two-box move (one box to clear the last brick, one to draw). */
export function renko(b, box = defaultBox(b)) {
  const bricks = [];
  if (!b.close.length) return { box, bricks };
  let lo = Math.floor(b.close[0] / box) * box, hi = lo + box; // edges of the virtual last brick
  for (let i = 1; i < b.close.length; i++) {
    const c = b.close[i];
    while (c >= hi + box) { bricks.push({ time: b.time[i], open: hi, close: hi + box, high: hi + box, low: hi, up: true }); lo = hi; hi += box; }
    while (c <= lo - box) { bricks.push({ time: b.time[i], open: lo, close: lo - box, high: lo, low: lo - box, up: false }); hi = lo; lo -= box; }
  }
  return { box, bricks };
}

/** Kagi: line reverses when price moves `rev` percent against the current direction. */
export function kagi(b, revPct = 4) {
  const pts = [];
  if (!b.close.length) return pts;
  let dir = 0, ext = b.close[0], extTime = b.time[0];
  pts.push({ time: b.time[0], price: b.close[0] });
  for (let i = 1; i < b.close.length; i++) {
    const c = b.close[i];
    if (dir >= 0 && c > ext) { ext = c; extTime = b.time[i]; if (dir === 0) dir = 1; }
    else if (dir <= 0 && c < ext) { ext = c; extTime = b.time[i]; if (dir === 0) dir = -1; }
    const moved = dir > 0 ? (ext - c) / ext * 100 : (c - ext) / ext * 100;
    if (dir !== 0 && moved >= revPct) {
      pts.push({ time: extTime, price: ext });
      dir = -dir; ext = c; extTime = b.time[i];
    }
  }
  pts.push({ time: extTime, price: ext });
  // thick (yang) when the line breaks above the previous shoulder, thin (yin) when below the previous waist
  return pts.map((p, i) => ({ ...p, yang: i >= 2 ? p.price > pts[i - 2].price : null }));
}

/** Point & Figure (close method): X columns rise, O columns fall; reversal = `rev` boxes. */
export function pointFigure(b, box = defaultBox(b), rev = 3) {
  const cols = [];
  if (!b.close.length) return { box, rev, cols };
  const q = (v) => Math.floor(v / box) * box;
  let cur = null;
  for (let i = 0; i < b.close.length; i++) {
    const c = b.close[i];
    if (!cur) { cur = { kind: "X", from: q(c), to: q(c), start: b.time[i], end: b.time[i] }; continue; }
    if (cur.kind === "X") {
      if (c >= cur.to + box) { cur.to = q(c); cur.end = b.time[i]; }
      else if (c <= cur.to - rev * box) { cols.push(cur); cur = { kind: "O", from: cur.to - box, to: q(c) + box, start: b.time[i], end: b.time[i] }; }
    } else if (c <= cur.to - box) { cur.to = q(c) + box; cur.end = b.time[i]; }
    else if (c >= cur.to + rev * box) { cols.push(cur); cur = { kind: "X", from: cur.to + box, to: q(c), start: b.time[i], end: b.time[i] }; }
  }
  if (cur) cols.push(cur);
  return { box, rev, cols };
}

/** Volume traded at each price band over the window; also the point of control (busiest band). */
export function volumeProfile(b, { bins = 24, from = 0 } = {}) {
  let lo = Infinity, hi = -Infinity;
  for (let i = from; i < b.close.length; i++) { if (b.low[i] < lo) lo = b.low[i]; if (b.high[i] > hi) hi = b.high[i]; }
  if (!(hi > lo)) return { bins: [], poc: null };
  const w = (hi - lo) / bins, vol = new Array(bins).fill(0);
  for (let i = from; i < b.close.length; i++) {
    const v = b.volume ? b.volume[i] || 0 : 0;
    const a = Math.max(0, Math.floor((b.low[i] - lo) / w)), z = Math.min(bins - 1, Math.floor((b.high[i] - lo) / w));
    for (let k = a; k <= z; k++) vol[k] += v / (z - a + 1);
  }
  const out = vol.map((v, k) => ({ lo: lo + k * w, hi: lo + (k + 1) * w, volume: v }));
  const poc = out.reduce((m, x) => (x.volume > m.volume ? x : m), out[0]);
  return { bins: out, poc };
}

/**
 * Fibonacci retracement and extension levels between the highest high and
 * lowest low of the last `lookback` bars. Direction follows which extreme came
 * last: after a rise, retracements are measured down from the high.
 */
export const FIB_RATIOS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.272, 1.618];
export function fibonacci(b, { lookback = 250, ratios = FIB_RATIOS } = {}) {
  const n = b.close.length;
  if (n < 10) return null;
  let hi = -Infinity, lo = Infinity, hiI = -1, loI = -1;
  for (let i = Math.max(0, n - lookback); i < n; i++) { if (b.high[i] > hi) { hi = b.high[i]; hiI = i; } if (b.low[i] < lo) { lo = b.low[i]; loI = i; } }
  const up = hiI > loI, range = hi - lo;
  const levels = ratios.map((r) => ({ ratio: r, price: up ? hi - r * range : lo + r * range, kind: r > 1 ? "extension" : "retracement" }));
  return { up, high: hi, low: lo, highTime: b.time[hiI], lowTime: b.time[loI], levels, note: `Measured ${up ? "down from the high after the rise" : "up from the low after the fall"} over the last ${Math.min(lookback, n)} candles.` };
}

/**
 * Value area of a volume profile (owner's feature list, item 6): starting at the point of
 * control, add the busier neighbouring band until `share` (70%) of the volume is covered.
 * Also the high / low volume nodes: bands that are local maxima / minima of volume.
 */
export function valueArea(vp, share = 0.7) {
  const bins = vp?.bins || [];
  if (!bins.length) return null;
  const total = bins.reduce((s, x) => s + x.volume, 0);
  let k = bins.indexOf(vp.poc), lo = k, hi = k, got = bins[k].volume;
  while (got < share * total && (lo > 0 || hi < bins.length - 1)) {
    const up = hi < bins.length - 1 ? bins[hi + 1].volume : -1, dn = lo > 0 ? bins[lo - 1].volume : -1;
    if (up >= dn) { hi++; got += up; } else { lo--; got += dn; }
  }
  const hvn = [], lvn = [];
  for (let i = 1; i < bins.length - 1; i++) {
    if (bins[i].volume > bins[i - 1].volume && bins[i].volume > bins[i + 1].volume && i !== k) hvn.push(bins[i]);
    if (bins[i].volume < bins[i - 1].volume && bins[i].volume < bins[i + 1].volume) lvn.push(bins[i]);
  }
  return { vah: bins[hi].hi, val: bins[lo].lo, poc: (vp.poc.lo + vp.poc.hi) / 2, share: total ? got / total : 0, hvn, lvn };
}

/**
 * Market profile (TPO) from end-of-day candles (feature list, item 7). There are no intraday
 * prices here, so each CANDLE is one time period ("letter") and the profile covers a block of
 * candles: a week, a month or a quarter of daily candles, or any fixed number of candles.
 * For every block: price rows of `tick`, the letters that traded at each row, point of control
 * (most letters), the 70% value area and single prints (rows touched by one letter only).
 */
export function tpoProfiles(b, { block = "M", rows = 30, from = 0, tick = null } = {}) {
  const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
  const keyOf = (t, i) => (typeof block === "number" ? Math.floor((i - from) / block) : block === "W" ? weekKey(t) : block === "Q" ? `${t.slice(0, 4)}Q${Math.floor((+t.slice(5, 7) - 1) / 3) + 1}` : t.slice(0, 7));
  const groups = [];
  for (let i = from; i < b.time.length; i++) {
    const k = keyOf(b.time[i], i);
    if (!groups.length || groups[groups.length - 1].key !== k) groups.push({ key: k, idx: [] });
    groups[groups.length - 1].idx.push(i);
  }
  return groups.map((g) => {
    let lo = Infinity, hi = -Infinity;
    for (const i of g.idx) { lo = Math.min(lo, b.low[i]); hi = Math.max(hi, b.high[i]); }
    // a fixed price step (shared by every profile on one chart) or `rows` rows per profile
    const step = tick > 0 ? tick : hi > lo ? (hi - lo) / rows : 1;
    const base = tick > 0 ? Math.floor(lo / step) * step : lo;
    const nRows = hi > lo ? Math.max(1, Math.ceil((hi - base) / step - 1e-9)) : 1;
    const prof = Array.from({ length: nRows }, (_, r) => ({ lo: base + r * step, hi: base + (r + 1) * step, letters: "" }));
    g.idx.forEach((i, j) => {
      const L = LETTERS[j % LETTERS.length];
      for (const row of prof) if ((b.low[i] < row.hi && b.high[i] > row.lo) || (b.low[i] === b.high[i] && b.low[i] >= row.lo && b.low[i] <= row.hi)) row.letters += L;
    });
    const vp = { bins: prof.map((r) => ({ lo: r.lo, hi: r.hi, volume: r.letters.length })), poc: null };
    vp.poc = vp.bins.reduce((m, x) => (x.volume > m.volume ? x : m), vp.bins[0]);
    const va = valueArea(vp);
    return { key: g.key, from: b.time[g.idx[0]], to: b.time[g.idx[g.idx.length - 1]], periods: g.idx.length, rows: prof,
      poc: va?.poc, vah: va?.vah, val: va?.val, singles: prof.filter((r) => r.letters.length === 1).map((r) => [r.lo, r.hi]),
      open: b.open[g.idx[0]], close: b.close[g.idx[g.idx.length - 1]] };
  });
}
function weekKey(t) {
  const d = new Date(`${t}T00:00:00Z`); const day = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - day);
  return d.toISOString().slice(0, 10);
}

/** Line Break chart (three-line break by default): a new line forms when the close goes past the high / low of the last n lines; a reversal must clear all n. */
export function lineBreak(b, n = 3) {
  const lines = []; n = Math.max(1, Math.round(n));
  for (let i = 0; i < b.close.length; i++) {
    const c = b.close[i];
    if (!lines.length) { if (i) lines.push({ time: b.time[i], open: b.close[0], close: c, up: c >= b.close[0] }); continue; }
    const last = lines.at(-1), recent = lines.slice(-n), top = Math.max(...recent.map((x) => Math.max(x.open, x.close))), bot = Math.min(...recent.map((x) => Math.min(x.open, x.close)));
    if (last.up && c > last.close) lines.push({ time: b.time[i], open: last.close, close: c, up: true });
    else if (!last.up && c < last.close) lines.push({ time: b.time[i], open: last.close, close: c, up: false });
    else if (last.up && c < bot) lines.push({ time: b.time[i], open: last.open, close: c, up: false });
    else if (!last.up && c > top) lines.push({ time: b.time[i], open: last.open, close: c, up: true });
  }
  return lines;
}

/**
 * Range bars from daily candles: every bar spans exactly `range` between its high and low; a new bar starts when price
 * travels a full range. Each day is walked open -> (low then high on an up day, high then low on a down day) -> close.
 * Built from daily data, so it is an approximation of tick range bars. Transformed prices: never treated as traded OHLC.
 */
export function rangeBars(b, range = defaultBox(b)) {
  const out = [];
  if (!b.close.length || !(range > 0)) return { range, bars: out };
  let o = b.open?.[0] ?? b.close[0], hi = o, lo = o;
  const walk = (p, time) => {
    while (true) {
      if (p > hi) hi = p;
      if (p < lo) lo = p;
      if (hi - lo < range) return;
      // close the bar at the edge reached and start the next one from there
      const up = p >= o;
      const close = up ? lo + range : hi - range;
      out.push({ time, open: o, high: up ? close : hi, low: up ? lo : close, close, up });
      o = close; hi = close; lo = close;
      if ((up && p <= close) || (!up && p >= close)) return;
    }
  };
  for (let i = 0; i < b.close.length; i++) {
    const op = b.open?.[i] ?? b.close[i], h = b.high?.[i] ?? b.close[i], l = b.low?.[i] ?? b.close[i], c = b.close[i];
    const path = c >= op ? [op, l, h, c] : [op, h, l, c];
    for (const p of path) walk(p, b.time[i]);
  }
  return { range, bars: out };
}

/** Previous day / week / month high and low from daily candles (the last COMPLETE period before the newest candle). */
export function prevPeriodLevels(b) {
  const n = b?.time?.length || 0;
  if (n < 2) return [];
  const last = b.time[n - 1];
  const wk = (d) => { const t = Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)); const dow = (new Date(t).getUTCDay() + 6) % 7; return new Date(t - dow * 86400000).toISOString().slice(0, 10); };
  const out = [];
  const span = (key, label) => {
    const cur = key(last);
    let i = n - 1; while (i >= 0 && key(b.time[i]) === cur) i--;
    if (i < 0) return;
    const prev = key(b.time[i]); let hi = -Infinity, lo = Infinity;
    for (; i >= 0 && key(b.time[i]) === prev; i--) { hi = Math.max(hi, b.high?.[i] ?? b.close[i]); lo = Math.min(lo, b.low?.[i] ?? b.close[i]); }
    out.push({ key: `${label}H`, label: `Prev ${label} high`, price: hi }, { key: `${label}L`, label: `Prev ${label} low`, price: lo });
  };
  span((d) => d, "day"); span(wk, "week"); span((d) => d.slice(0, 7), "month");
  return out;
}

/**
 * Data checks on daily candles (Chart Lab spec, data and calculation engine): missing or impossible prices, high below
 * low, open / close outside the day's range, negative volume, duplicate or out-of-order dates, stale runs and abnormal
 * gaps. Flags only: nothing is changed.
 */
export function dataQuality(b, { gapPct = 0.4, staleRun = 10 } = {}) {
  const issues = [];
  const n = b?.time?.length || 0;
  const add = (kind, date, text) => { if (issues.length < 200) issues.push({ kind, date, text }); };
  let run = 1;
  for (let i = 0; i < n; i++) {
    const t = b.time[i], o = b.open?.[i], h = b.high?.[i], l = b.low?.[i], c = b.close[i], v = b.volume?.[i];
    if (i && t <= b.time[i - 1]) add(t === b.time[i - 1] ? "duplicate" : "order", t, t === b.time[i - 1] ? "duplicate date" : "date out of order");
    if (!Number.isFinite(c) || c <= 0) { add("missing", t, "missing or non-positive close"); continue; }
    if (h != null && l != null && h < l) add("range", t, `high ${h} below low ${l}`);
    if (h != null && l != null && ((o != null && (o > h * 1.0001 || o < l * 0.9999)) || c > h * 1.0001 || c < l * 0.9999)) add("range", t, "open or close outside the day's high-low range");
    if (v != null && v < 0) add("volume", t, "negative volume");
    if (i) {
      const p = b.close[i - 1];
      if (p > 0 && Math.abs(c / p - 1) >= gapPct) add("gap", t, `${c > p ? "+" : ""}${((c / p - 1) * 100).toFixed(1)}% in one session (split, bad print or real move?)`);
      run = c === p ? run + 1 : 1;
      if (run === staleRun) add("stale", t, `same close for ${staleRun} sessions in a row`);
    }
  }
  const counts = {};
  for (const x of issues) counts[x.kind] = (counts[x.kind] || 0) + 1;
  return { ok: !issues.length, issues, counts };
}
