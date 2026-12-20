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

/** const [overlay, setOverlay] = useOverlayAll();  default ON, remembered per account. */
export function useOverlayAll() {
  const [v, set] = usePersistent("chart.overlayAll", true);
  return [v !== false, (x) => set(!!x)];
}
