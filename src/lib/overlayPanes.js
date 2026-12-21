// One chart for everything (owner, 20 Dec 2026): every indicator that has a pane of its own (RSI, RSI of RSI, MACD, stochastic ...)
// can instead be drawn ON the price chart. Each one keeps its own invisible price scale, stretched over the whole height, so its
// SHAPE and crossings are exact and several can overlap the candles at once; its readings show on hover, as for any other line.
// Pure helpers + one hook; no maths here (the studies are computed as before).
import { usePersistent } from "./storage.js";

/** margins of an overlay scale: a line uses the whole height, a histogram stays in the bottom quarter so it does not hide candles */
export function overlayScale(type) {
  return { visible: false, scaleMargins: type === "histogram" ? { top: 0.75, bottom: 0 } : { top: 0.08, bottom: 0.08 } };
}

/** panes: [{ key, title, specs: [{ type, data, options, priceLines }] }] -> series specs for the PRICE chart (TvChart `series` format). */
export function overlaySpecs(panes) {
  const out = [];
  for (const pn of panes || []) {
    const sid = `ov:${pn.key}`;
    (pn.specs || []).forEach((sp, j) => {
      if (!sp?.data?.length) return;
      const t = sp.options?.title;
      out.push({
        ...sp,
        id: `${pn.key}:${j}`,
        name: j === 0 ? pn.title : `${pn.title} · ${t || j + 1}`,
        options: { ...(sp.options || {}), priceScaleId: sid, lastValueVisible: false, priceLineVisible: false },
        scale: overlayScale(sp.type),
      });
    });
  }
  return out;
}

/** Panes split into those drawn over the candles and those in a panel of their own. A pane goes over the price when its indicator was
 *  set to "On the price chart" (pane.overlay) or when the whole-chart switch is on. */
export function splitOverlay(panes, all = false) {
  const over = [], rest = [];
  for (const p of panes || []) (all || p.overlay ? over : rest).push(p);
  return { over, rest };
}

/** const [overlay, setOverlay] = useOverlayAll();  the "everything on one chart" switch: OFF by default (Alok Sir, 21 Dec 2026: RSI and MACD
 *  belong in panels BELOW the price). Each indicator also has its own choice (New panel / Existing panel / On the price chart). */
// The whole-chart switch is gone (Alok Sir, 21 Dec 2026: RSI, MACD and the rest always sit in panels below the price). It stays
// as a hook that is always off, so a switch ticked earlier in a browser can never bring the overlapping chart back. An
// indicator goes over the price only when its own "Show in" is set to "On the price chart".
export function useOverlayAll() {
  return [false, () => {}];
}

/** How indicator panels are laid out below the price (owner, 21 Dec 2026, Technical Specification §8):
 *  "shared" (default) = ONE indicator panel under the price where RSI, RSI of RSI, MACD, RSC ... overlap, each on its own scale;
 *  "separate" = a panel per indicator. Either way the price panel stays clean, and an indicator's own "Show in" choice
 *  (its own panel / another indicator's panel / on the price chart) always wins. */
export function usePanelMode() {
  const [v, set] = usePersistent("chart.panelMode", "shared");
  return [v === "separate" ? "separate" : "shared", (x) => set(x === "separate" ? "separate" : "shared")];
}

const lineMargins = { top: 0.08, bottom: 0.08 };
/** panes (already arranged: joined panes merged, price overlays split off) -> the panes to draw.
 *  In "shared" mode every pane that was not given a panel of its own goes into ONE pane: the first indicator keeps the visible
 *  right-hand scale, each further indicator gets its own hidden scale over the full height, so shapes and crossings are exact. */
export function mergePanes(panes, mode = "shared") {
  const list = panes || [];
  if (mode === "separate") return list;
  const own = [], pool = [];
  for (const p of list) (p.own ? own : pool).push(p);
  if (pool.length < 2) return list;
  const specs = [];
  pool.forEach((pn, k) => {
    for (const sp of pn.specs || []) {
      if (k === 0) { specs.push(sp); continue; }
      specs.push({ ...sp, options: { ...(sp.options || {}), priceScaleId: `ov:${pn.key}`, lastValueVisible: false, priceLineVisible: false }, scale: { visible: false, scaleMargins: lineMargins } });
    }
  });
  const shared = { key: "ind-shared", title: pool.map((p) => p.title).join(" · "), specs, shared: true, members: pool.map((p) => p.key) };
  // the shared panel sits where its first member stood among the panes
  const at = list.indexOf(pool[0]);
  const out = [];
  list.forEach((p, i) => { if (i === at) out.push(shared); if (!pool.includes(p)) out.push(p); });
  return out;
}
