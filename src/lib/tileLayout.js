// Pure helpers for the multi-chart screens (improvements list, point 44h): moving, removing and replacing tiles while every
// other tile keeps its own instrument, period and indicators. The per-tile maps (tileTf, tileStudies) are keyed by position,
// so each change of position moves the entries with the tile. Tests: tests/tileLayout.test.mjs.
const remap = (o, f) => { const out = {}; for (const [k, v] of Object.entries(o || {})) { const j = f(+k); if (j != null && j >= 0) out[j] = v; } return out; };
const permute = (s, order) => { // order[newIndex] = oldIndex
  const to = new Map(order.map((old, i) => [old, i])), f = (i) => to.get(i);
  return { refs: order.map((i) => s.refs[i]), tileTf: remap(s.tileTf, f), tileStudies: remap(s.tileStudies, f),
    ...(s.ownRefs ? { ownRefs: order.map((i) => s.ownRefs[i] ?? s.refs[i]) } : {}) };
};
/** Swap tile i with its neighbour (dir -1 / +1). Returns the patch, or null when it cannot move. */
export function moveTile(s, i, dir) {
  const j = i + dir, n = s.refs.length;
  if (i < 0 || i >= n || j < 0 || j >= n) return null;
  const order = s.refs.map((_, k) => k); [order[i], order[j]] = [order[j], order[i]];
  return permute(s, order);
}
export const removeTile = (s, i) => permute(s, s.refs.map((_, k) => k).filter((k) => k !== i));
/** Where index `x` is after tiles i and j changed places. */
export const swapIndex = (x, i, j) => (x === i ? j : x === j ? i : x);

/** Scrip synchronisation shows one instrument on every tile. The arranged instruments are remembered (ownRefs) and come back when it is
 *  switched off; before, switching it on replaced them for good. */
export function setSync(s, mode) {
  if (mode === "stock") {
    if (s.syncMode === "stock" || !s.refs.length) return { syncMode: mode };
    return { syncMode: mode, ownRefs: s.refs, refs: s.refs.map(() => s.refs[0]) };
  }
  if (s.ownRefs) return { syncMode: mode, refs: s.refs.map((r, i) => s.ownRefs[i] ?? r), ownRefs: null };
  return { syncMode: mode };
}

// how a screen looks, apart from which instruments it holds
const LOOK = ["format", "relative", "bench", "price", "log", "rsi", "syncMode"];
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));

/** One stock on every tile as a plain candle chart (Alok Sir, 23 Dec 2026): no peers, no MMA / ACC, no comparison. Each tile's stock and
 *  period can then be changed on its own, so nothing is synchronised. `from` marks the view. */
export const oneStockTiles = (s, ref, { n, cols, tf, title }) => replaceTiles({ ...s, refs: s.refs || [] }, { refs: Array.from({ length: n }, () => ref), from: ref, title,
  cols, rows: 0, tf: tf || s.tf, tileTf: {}, tileStudies: {}, plainStudies: {}, format: "PLAIN", relative: false, bench: null, price: "candles", log: false, rsi: false, syncMode: "none" });

/** The one-stock view with exactly n tiles: more copies of the stock are added; only untouched copies at the end are taken away. */
export function fitTiles(s, n) {
  const refs = [...s.refs];
  while (refs.length < n) refs.push(s.from);
  while (refs.length > n) { const i = refs.length - 1; if (refs[i] !== s.from || s.tileTf?.[i] || s.tileStudies?.[i]) break; refs.pop(); }
  return { refs };
}

/** A whole new list of tiles. Settings given to single tiles belonged to the old list, which is kept as `prev` so it can be brought back. */
export function replaceTiles(s, patch) {
  const look = s.from && !patch.from && s.prev ? pick(s.prev, LOOK) : {}; // leaving the one-stock view: the look used before it comes back
  const same = JSON.stringify(s.refs) === JSON.stringify(patch.refs);
  if (same) return { from: null, ...look, ...patch };
  const { refs, tileTf, tileStudies, title, cols, rows, tf, ownRefs } = s;
  return { tileTf: {}, tileStudies: {}, ownRefs: null, from: null, ...look, ...patch, ...(refs.length ? { prev: { refs: ownRefs || refs, tileTf: tileTf || {}, tileStudies: tileStudies || {}, title: title || "", cols, rows: rows || 0, tf, ...pick(s, LOOK), ...(s.syncMode === "stock" ? { syncMode: "time" } : {}), ...(s.from ? { from: s.from, plainStudies: s.plainStudies || {} } : {}) } } : {}) };
}

/** Stable React keys: the instrument plus how many times it has come before, so moving or removing one tile never rebuilds the others. */
export function tileKeys(refs) {
  const seen = {};
  return refs.map((r) => { seen[r] = (seen[r] || 0) + 1; return `${r}#${seen[r]}`; });
}

/** Tiles on a page: columns x rows when a number of rows is chosen, else 12. */
export const perPage = (cols, rows) => (rows > 0 ? Math.max(1, cols * rows) : 12);

/** Height of a tile. rowsN = rows on the page, avail = window height left for the grid, w = tile width. */
export function tileHeight({ avail, rowsN, w, rows = 0, max = false }) {
  const fit = Math.floor(avail / Math.max(1, rowsN)) - 6;
  if (max) return Math.max(300, fit);
  if (fit >= (rows > 0 ? 220 : 300)) return fit;                       // fills the window
  return Math.min(560, Math.max(240, Math.round(w * 0.68)));          // else in proportion to its width, and the page scrolls
}
/** Least height that keeps every pane of a tile readable (title bar 20 px, price 130, each further pane 64). */
export const neededHeight = (nMain, nExtra) => 20 + 130 + 64 * (Math.max(0, nMain - 1) + nExtra) + 6 * (nMain + nExtra);
