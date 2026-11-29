// Watchlists (Shankar Sir, 2026-11-29: "best in class"). A list stays {name, ids, weights} so the alerts, the
// backtest and the server's findWatchlist keep working; everything new is optional and sits beside it:
//   meta:     {id: {addedAt, addedPrice, note, target, stop, flag, section}}
//   sections: ["Core", "Breakouts", ...]   (order of the groups; an id with no section sits in the first group)
//   cols:     field keys shown as extra columns
// Pure functions only (tests/watchlist.test.mjs); the page keeps the list in the synced "watchlists" document.

export const FLAGS = { red: "#dc2626", orange: "#ea580c", yellow: "#ca8a04", green: "#16a34a", blue: "#2563eb", purple: "#7c3aed" };
export const DEFAULT_COLS = ["ret1W", "ret1M", "ret3M", "retYTD", "pctFromHigh52", "glocom", "rsiD", "mmaW", "score"];
const num = (v) => (v == null || v === "" || !Number.isFinite(+v) ? null : +v);

/** Fills the optional parts of a list without changing what is there. */
export function normaliseList(wl) {
  const w = wl && typeof wl === "object" ? wl : {};
  const ids = [...new Set((Array.isArray(w.ids) ? w.ids : []).filter(Boolean).map(String))];
  const meta = w.meta && typeof w.meta === "object" ? w.meta : {};
  const sections = [...new Set((Array.isArray(w.sections) ? w.sections : []).map((s) => String(s).trim()).filter(Boolean))];
  return { ...w, name: w.name || "Watchlist", ids, weights: w.weights && typeof w.weights === "object" ? w.weights : {}, meta, sections, cols: Array.isArray(w.cols) && w.cols.length ? w.cols : DEFAULT_COLS };
}

/** Adds ids that are not on the list yet, recording when and at what price each was added. */
export function addToList(wl, ids, { date, priceOf = () => null, section = null } = {}) {
  const l = normaliseList(wl);
  const have = new Set(l.ids), meta = { ...l.meta };
  const added = [];
  for (const id0 of ids || []) {
    const id = String(id0);
    if (!id || have.has(id)) continue;
    have.add(id); added.push(id);
    meta[id] = { ...(meta[id] || {}), addedAt: date || null, addedPrice: num(priceOf(id)), ...(section ? { section } : {}) };
  }
  return { list: { ...l, ids: [...l.ids, ...added], meta }, added };
}

export function removeFromList(wl, ids) {
  const l = normaliseList(wl), gone = new Set((ids || []).map(String));
  const meta = { ...l.meta }, weights = { ...l.weights };
  for (const id of gone) { delete meta[id]; delete weights[id]; }
  return { ...l, ids: l.ids.filter((x) => !gone.has(x)), meta, weights };
}

/** Moves an id one place up (-1) or down (+1) inside the list's order. */
export function moveInList(wl, id, dir) {
  const l = normaliseList(wl);
  const i = l.ids.indexOf(String(id)), j = i + (dir < 0 ? -1 : 1);
  if (i < 0 || j < 0 || j >= l.ids.length) return l;
  const ids = [...l.ids];
  [ids[i], ids[j]] = [ids[j], ids[i]];
  return { ...l, ids };
}

export function setMeta(wl, id, patch) {
  const l = normaliseList(wl);
  const cur = l.meta[id] || {};
  const next = { ...cur, ...patch };
  for (const k of ["target", "stop", "addedPrice"]) if (k in patch) next[k] = num(patch[k]);
  for (const k of Object.keys(next)) if (next[k] === "" || next[k] === undefined || next[k] === null) delete next[k];
  return { ...l, meta: { ...l.meta, [id]: next } };
}

/** Price-based reading of one row: since-added return, room to the target, distance to the stop, hits. */
export function readRow(meta = {}, price) {
  const p = num(price), a = num(meta.addedPrice), t = num(meta.target), s = num(meta.stop);
  return {
    sinceAdded: p != null && a ? p / a - 1 : null,
    toTarget: p != null && t ? t / p - 1 : null,
    toStop: p != null && s ? s / p - 1 : null,
    // a target above the price it was added at is reached from below (and one below it from above); no added price = long idea
    targetHit: p != null && t != null ? (a == null || t >= a ? p >= t : p <= t) : false,
    stopHit: p != null && s != null ? (a == null || s <= a ? p <= s : p >= s) : false,
  };
}

/** Advancers / decliners and the spread of the day's moves (changes as fractions). */
export function listSummary(changes) {
  const v = (changes || []).filter((x) => x != null && Number.isFinite(x));
  if (!v.length) return { n: 0, up: 0, down: 0, flat: 0, avg: null, median: null, best: null, worst: null };
  const s = [...v].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return {
    n: v.length, up: v.filter((x) => x > 0).length, down: v.filter((x) => x < 0).length, flat: v.filter((x) => x === 0).length,
    avg: v.reduce((a, b) => a + b, 0) / v.length, median: s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2, best: s[s.length - 1], worst: s[0],
  };
}

/** Groups ids by section in the list's own section order; ids with an unknown / no section go to the first group. */
export function groupBySection(l0) {
  const l = normaliseList(l0);
  const names = l.sections.length ? l.sections : ["List"];
  const groups = names.map((name) => ({ name, ids: [] }));
  const at = new Map(names.map((n, i) => [n, i]));
  for (const id of l.ids) groups[at.get(l.meta[id]?.section) ?? 0].ids.push(id);
  return groups;
}

/**
 * Symbols / CSV text to ids. Takes the first column of each line (or a column named symbol / ticker / tradingsymbol)
 * and, when given, the "target", "stop" and "note" columns. Several matches for a symbol: the resolver decides.
 */
export function parseListText(text, resolve) {
  const lines = String(text || "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  if (!lines.length) return { items: [], missing: [] };
  const split = (s) => s.split(/[,;\t]/).map((x) => x.trim().replace(/^"|"$/g, ""));
  const head = split(lines[0]).map((h) => h.toLowerCase());
  const symCol = head.findIndex((h) => ["symbol", "ticker", "tradingsymbol", "scrip", "instrument"].includes(h));
  const hasHead = symCol >= 0;
  const col = (n) => head.indexOf(n);
  // no header: every token with a letter in it is a symbol ("TCS, INFY 3500" -> TCS, INFY)
  const rows = hasHead ? lines.slice(1).map(split) : lines.flatMap((ln) => ln.split(/[\s,;\t]+/).filter((t) => /[A-Za-z]/.test(t)).map((t) => [t]));
  const items = [], missing = [], seen = new Set();
  for (const r of rows) {
    const sym = String(r[hasHead ? symCol : 0] || "").toUpperCase().replace(/^(NSE|BSE|NASDAQ|NYSE):/, "").trim();
    if (!sym || seen.has(sym)) continue;
    seen.add(sym);
    const id = resolve(sym);
    if (!id) { missing.push(sym); continue; }
    const extra = {};
    if (hasHead && col("target") >= 0) extra.target = num(r[col("target")]);
    if (hasHead && col("stop") >= 0) extra.stop = num(r[col("stop")]);
    if (hasHead && col("note") >= 0 && r[col("note")]) extra.note = r[col("note")];
    items.push({ id, symbol: sym, ...extra });
  }
  return { items, missing };
}
