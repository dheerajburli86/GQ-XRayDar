// Free-form home layout (meeting 2026-12-09): every home widget, the shortcut sections and the page guide sit on one
// 12-column grid and carry their own position and size, g = {x, y, w, h} in grid units. A widget can be any width from
// 1/6 of the screen to the full width and any height, so a tall tile can sit beside two or three short ones (a collage)
// without the others jumping. Pure functions only; the page (components/HomeBoard.jsx) draws them with react-grid-layout.

export const GRID_COLS = 12;
export const ROW_H = 20;     // px per grid row
export const GAP = 10;       // px between widgets (both directions)
export const MIN_W = 2, MIN_H = 3;

/** Grid rows for a height in px, and back (a widget h rows tall is h*ROW_H + (h-1)*GAP px). */
export const rowsFor = (px) => Math.max(MIN_H, Math.round((+px + GAP) / (ROW_H + GAP)));
export const pxFor = (h) => h * ROW_H + (h - 1) * GAP;

// Starting size of each kind of widget [w, h] in grid units
export const DEFAULT_SIZE = {
  launch: [12, 3], guide: [12, 22], levels: [12, 7], charts: [12, 10], shortcuts: [12, 5],
  news: [6, 12], watchlist: [6, 12], movers: [6, 12], signals: [6, 13], interviews: [6, 13], finxray: [6, 13], scorescans: [6, 13], portfolio: [6, 15], pfperf: [5, 24], chat: [6, 12], xasset: [6, 12], heatmap: [6, 14], funds: [6, 12],
};
export const FULL_WIDTH = new Set(["launch", "guide"]);
export const sizeOf = (type) => DEFAULT_SIZE[type] || [6, 12];

const clampW = (w) => Math.max(MIN_W, Math.min(GRID_COLS, Math.round(w)));
const okG = (g) => g && [g.x, g.y, g.w, g.h].every((v) => Number.isFinite(v)) && g.w >= 1 && g.h >= 1;

/** Width in grid units of a widget saved by the old 2 / 3 / 4-column home (span or w: full | half). */
export function legacyWidth(w, oldCols = 4) {
  const cols = [2, 3, 4].includes(oldCols) ? oldCols : 4;
  const span = w.span ? Math.min(Math.round(w.span), cols) : w.w === "full" ? cols : cols === 4 ? 2 : 1;
  return clampW((span / cols) * GRID_COLS);
}

/** Place widgets that have no position yet, in reading order after the ones that do (left to right, then down). */
export function placeMissing(widgets) {
  const placed = widgets.filter((w) => okG(w.g));
  let bottom = placed.reduce((m, w) => Math.max(m, w.g.y + w.g.h), 0);
  let x = 0, y = bottom, rowH = 0;
  return widgets.map((w) => {
    if (okG(w.g)) return w;
    const [w0, h0] = sizeOf(w.type);
    const gw = clampW(w.gw || w0), gh = Math.max(MIN_H, Math.round(w.gh || h0));
    if (x + gw > GRID_COLS) { x = 0; y += rowH; rowH = 0; }
    const g = { x, y, w: gw, h: gh };
    x += gw; rowH = Math.max(rowH, gh);
    return { ...w, g };
  });
}

/** Lay every widget out again at one width (n per row), in their current reading order. */
export function reflow(widgets, perRow) {
  const w = clampW(GRID_COLS / Math.max(1, Math.min(6, perRow)));
  // shortcut sections first, the guide last, the widgets between them in their reading order (no half-empty rows)
  const rank = (x) => (x.type === "launch" ? 0 : x.type === "guide" ? 2 : 1);
  const order = [...widgets].sort((a, b) => rank(a) - rank(b) || (a.g?.y ?? 1e9) - (b.g?.y ?? 1e9) || (a.g?.x ?? 0) - (b.g?.x ?? 0));
  // the shortcut sections and the guide are bars across the page: they stay full width
  return placeMissing(order.map((x) => ({ ...x, g: null, gw: FULL_WIDTH.has(x.type) ? GRID_COLS : w, gh: x.g?.h })));
}

/**
 * Bring a saved home (any version) onto the free grid: widgets of the old 2 / 3 / 4-column home keep their order, width
 * and height; the shortcut sections and the page guide (which used to sit outside the widgets) become widgets too, so
 * they can be moved and resized like the rest. Returns null when nothing needs to change.
 */
export function upgradeLayout(lay, { launch = { cc: true, ac: true, ue: true }, guide = true } = {}) {
  if (!lay || lay.v === 2) return null;
  const oldCols = lay.cols;
  const ws = (lay.widgets || []).map((w) => ({ ...w, gw: legacyWidth(w, oldCols), gh: w.h && Number.isFinite(+w.h) ? rowsFor(+w.h) : undefined, g: null }));
  const head = [["cc", "Central Command"], ["ac", "Analysis Centre"], ["ue", "User Essentials"]].filter(([k]) => launch[k] !== false)
    .map(([k]) => ({ id: `launch-${k}`, type: "launch", section: k, gw: 12 }));
  const tail = guide ? [{ id: "guide", type: "guide" }] : [];
  return { ...lay, v: 2, pack: lay.pack || "up", widgets: placeMissing([...head, ...ws, ...tail]) };
}

/** Same positions? (react-grid-layout reports a layout on every render; only a real change is saved.) */
export function sameGeometry(a, b) {
  if (a.length !== b.length) return false;
  const m = new Map(a.map((x) => [x.i ?? x.id, x.g || x]));
  return b.every((x) => { const p = m.get(x.i ?? x.id), q = x.g || x; return p && p.x === q.x && p.y === q.y && p.w === q.w && p.h === q.h; });
}
